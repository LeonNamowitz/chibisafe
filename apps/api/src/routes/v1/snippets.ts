import { and, count, desc, eq, or, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { snippets } from '@/db/schema/snippets.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import {
	badRequestSchema,
	forbiddenSchema,
	internalServerErrorSchema,
	notFoundSchema,
	unauthorizedSchema,
} from '@/schemas/error.ts';
import {
	snippetParamsSchema,
	snippetPatchBodySchema,
	snippetSchema,
	snippetTooLargeSchema,
	snippetsGetQuerySchema,
	snippetsGetResponseSchema,
	snippetsPostBodySchema,
} from '@/schemas/snippets.ts';
import { generateIdentifier } from '@/util/generateIdentifier.ts';
import { getSetting } from '@/util/settings.ts';
import { isSnippetTooLarge, SNIPPET_BODY_LIMIT, SNIPPET_TOO_LARGE, snippetSelection } from '@/util/snippets.ts';

const { content: _content, ...summarySelection } = snippetSelection;

function accessible(
	uuid: string,
	{ userId, permissions }: { userId?: number | undefined; permissions?: { canManageFiles: boolean } | undefined },
) {
	return and(eq(snippets.uuid, uuid), permissions?.canManageFiles ? undefined : eq(snippets.user_id, userId!));
}

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);
	app.addHook('onRequest', async (_request, reply) => {
		reply.header('Cache-Control', 'private, no-store');
	});

	app.get(
		'/api/v1/snippets',
		{
			schema: {
				querystring: snippetsGetQuerySchema,
				response: {
					200: snippetsGetResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Snippets'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request) => {
			const { limit = 50, offset = 0, query } = request.query;
			const contains = (column: typeof snippets.name | typeof snippets.description) =>
				sql`instr(files_casefold(${column}), files_casefold(${query})) > 0`;
			const condition = and(
				eq(snippets.user_id, request.userId!),
				query ? or(contains(snippets.name), contains(snippets.description)) : undefined,
			);
			const results = db
				.select({
					...summarySelection,
					size: sql<number>`length(CAST(${snippets.content} AS BLOB))`,
				})
				.from(snippets)
				.where(condition)
				.orderBy(desc(snippets.created_at), desc(snippets.id))
				.limit(limit)
				.offset(offset)
				.all();
			const total = db.select({ count: count() }).from(snippets).where(condition).get();
			return { count: total?.count ?? 0, results };
		},
	);

	app.post(
		'/api/v1/snippets',
		{
			bodyLimit: SNIPPET_BODY_LIMIT,
			schema: {
				body: snippetsPostBodySchema,
				response: {
					200: snippetSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					413: snippetTooLargeSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Snippets'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			if (!request.permissions?.canUploadFiles)
				return reply.status(403).send({ message: 'Upload permission is required.' });
			const { name, description, content, language } = request.body;
			if (isSnippetTooLarge(content)) return reply.status(413).send({ message: SNIPPET_TOO_LARGE });

			const length = await getSetting('fileIdentifierLength');
			const now = new Date();
			for (let attempt = 0; attempt < 5; attempt++) {
				const snippet = db
					.insert(snippets)
					.values({
						uuid: ulid(),
						user_id: request.userId!,
						identifier: generateIdentifier({ length }),
						name,
						description: description === '' ? null : description,
						content,
						language: language ?? 'text',
						created_at: now,
						updated_at: now,
					})
					.onConflictDoNothing()
					.returning(snippetSelection)
					.get();
				if (snippet) return reply.send(snippet);
			}
			return reply.status(500).send({ message: 'Failed to create snippet' });
		},
	);

	app.get(
		'/api/v1/snippets/:uuid',
		{
			schema: {
				params: snippetParamsSchema,
				response: {
					200: snippetSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Snippets'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const snippet = db.select(snippetSelection).from(snippets).where(accessible(request.params.uuid, request)).get();
			if (!snippet) return reply.status(404).send({ message: 'Snippet not found' });
			return reply.send(snippet);
		},
	);

	app.patch(
		'/api/v1/snippets/:uuid',
		{
			bodyLimit: SNIPPET_BODY_LIMIT,
			schema: {
				params: snippetParamsSchema,
				body: snippetPatchBodySchema,
				response: {
					200: snippetSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					413: snippetTooLargeSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Snippets'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { name, description, content, language } = request.body;
			if (content !== undefined && isSnippetTooLarge(content))
				return reply.status(413).send({ message: SNIPPET_TOO_LARGE });
			const updates = {
				...(name === undefined ? {} : { name }),
				...(description === undefined ? {} : { description: description === '' ? null : description }),
				...(content === undefined ? {} : { content }),
				...(language === undefined ? {} : { language }),
			};
			if (Object.keys(updates).length === 0)
				return reply.status(400).send({ message: 'At least one snippet field is required' });
			const snippet = db
				.update(snippets)
				.set(updates)
				.where(accessible(request.params.uuid, request))
				.returning(snippetSelection)
				.get();
			if (!snippet) return reply.status(404).send({ message: 'Snippet not found' });
			return reply.send(snippet);
		},
	);

	app.delete(
		'/api/v1/snippets/:uuid',
		{
			schema: {
				params: snippetParamsSchema,
				response: {
					204: { description: 'No content' },
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Snippets'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const deleted = db
				.delete(snippets)
				.where(accessible(request.params.uuid, request))
				.returning({ id: snippets.id })
				.get();
			if (!deleted) return reply.status(404).send({ message: 'Snippet not found' });
			return reply.status(204).send();
		},
	);
};

export default route;

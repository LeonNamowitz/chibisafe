import { and, count, desc, eq, or, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { shortLinks } from '@/db/schema/shortLinks.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import {
	badRequestSchema,
	conflictSchema,
	forbiddenSchema,
	internalServerErrorSchema,
	notFoundSchema,
	unauthorizedSchema,
} from '@/schemas/error.ts';
import {
	shortLinkParamsSchema,
	shortLinkPatchBodySchema,
	shortLinkSchema,
	shortLinksGetQuerySchema,
	shortLinksGetResponseSchema,
	shortLinksPostBodySchema,
} from '@/schemas/shortLinks.ts';
import { generateIdentifier } from '@/util/generateIdentifier.ts';
import { getSetting } from '@/util/settings.ts';
import { InvalidDestinationError, parseDestination } from '@/util/shortLinks.ts';

const selection = {
	uuid: shortLinks.uuid,
	identifier: shortLinks.identifier,
	destination: shortLinks.destination,
	views: shortLinks.views,
	createdAt: shortLinks.created_at,
	updatedAt: shortLinks.updated_at,
};

function accessible(
	uuid: string,
	{ userId, permissions }: { userId?: number | undefined; permissions?: { canManageFiles: boolean } | undefined },
) {
	return and(eq(shortLinks.uuid, uuid), permissions?.canManageFiles ? undefined : eq(shortLinks.user_id, userId!));
}

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);
	app.addHook('onRequest', async (_request, reply) => {
		reply.header('Cache-Control', 'private, no-store');
	});

	app.get(
		'/api/v1/links',
		{
			schema: {
				querystring: shortLinksGetQuerySchema,
				response: {
					200: shortLinksGetResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Links'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request) => {
			const { limit = 50, offset = 0, query } = request.query;
			const contains = (column: typeof shortLinks.destination) =>
				sql`instr(files_casefold(${column}), files_casefold(${query})) > 0`;
			const condition = and(
				eq(shortLinks.user_id, request.userId!),
				query ? or(contains(shortLinks.identifier), contains(shortLinks.destination)) : undefined,
			);
			const results = db
				.select(selection)
				.from(shortLinks)
				.where(condition)
				.orderBy(desc(shortLinks.created_at), desc(shortLinks.id))
				.limit(limit)
				.offset(offset)
				.all();
			const total = db.select({ count: count() }).from(shortLinks).where(condition).get();
			return { count: total?.count ?? 0, results };
		},
	);

	app.post(
		'/api/v1/links',
		{
			schema: {
				body: shortLinksPostBodySchema,
				response: {
					200: shortLinkSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					409: conflictSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Links'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			if (!request.permissions?.canUploadFiles)
				return reply.status(403).send({ message: 'Upload permission is required.' });
			let destination: string;
			try {
				destination = await parseDestination(request.body.destination);
			} catch (error) {
				if (error instanceof InvalidDestinationError) return reply.status(400).send({ message: error.message });
				throw error;
			}

			const { identifier } = request.body;
			const length = await getSetting('fileIdentifierLength');
			const now = new Date();
			for (let attempt = 0; attempt < (identifier ? 1 : 5); attempt++) {
				const link = db
					.insert(shortLinks)
					.values({
						uuid: ulid(),
						user_id: request.userId!,
						identifier: identifier ?? generateIdentifier({ length }),
						destination,
						created_at: now,
						updated_at: now,
					})
					.onConflictDoNothing()
					.returning(selection)
					.get();
				if (link) return reply.send(link);
			}
			if (identifier) return reply.status(409).send({ message: 'This name is already taken' });
			return reply.status(500).send({ message: 'Failed to create link' });
		},
	);

	app.patch(
		'/api/v1/links/:uuid',
		{
			schema: {
				params: shortLinkParamsSchema,
				body: shortLinkPatchBodySchema,
				response: {
					200: shortLinkSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Links'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			let destination: string;
			try {
				destination = await parseDestination(request.body.destination);
			} catch (error) {
				if (error instanceof InvalidDestinationError) return reply.status(400).send({ message: error.message });
				throw error;
			}
			const link = db
				.update(shortLinks)
				.set({ destination, updated_at: new Date() })
				.where(accessible(request.params.uuid, request))
				.returning(selection)
				.get();
			if (!link) return reply.status(404).send({ message: 'Link not found' });
			return reply.send(link);
		},
	);

	app.delete(
		'/api/v1/links/:uuid',
		{
			schema: {
				params: shortLinkParamsSchema,
				response: {
					204: { description: 'No content' },
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Links'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const deleted = db
				.delete(shortLinks)
				.where(accessible(request.params.uuid, request))
				.returning({ id: shortLinks.id })
				.get();
			if (!deleted) return reply.status(404).send({ message: 'Link not found' });
			return reply.status(204).send();
		},
	);
};

export default route;

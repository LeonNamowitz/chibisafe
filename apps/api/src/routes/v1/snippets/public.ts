import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { snippets } from '@/db/schema/snippets.ts';
import { internalServerErrorSchema, notFoundSchema } from '@/schemas/error.ts';
import { publicSnippetSchema, rawSnippetResponse, snippetIdentifierParamsSchema } from '@/schemas/snippets.ts';
import { snippetSelection } from '@/util/snippets.ts';

const { uuid: _uuid, ...publicSelection } = snippetSelection;

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	app.addHook('onRequest', async (_request, reply) => {
		reply.header('Cache-Control', 'no-store');
	});

	app.get(
		'/api/v1/snippets/public/:identifier',
		{
			schema: {
				params: snippetIdentifierParamsSchema,
				response: { 200: publicSnippetSchema, 404: notFoundSchema, 500: internalServerErrorSchema },
				tags: ['Snippets'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const snippet = db
				.select(publicSelection)
				.from(snippets)
				.where(eq(snippets.identifier, request.params.identifier))
				.get();
			if (!snippet) return reply.status(404).send({ message: 'Snippet not found' });
			return reply.send(snippet);
		},
	);

	// v6 served raw snippets here. Existing links depend on this path.
	app.get(
		'/api/snippet/:identifier/raw',
		{
			schema: {
				params: snippetIdentifierParamsSchema,
				response: { 200: rawSnippetResponse, 404: notFoundSchema, 500: internalServerErrorSchema },
				tags: ['Snippets'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const snippet = db
				.select({ content: snippets.content })
				.from(snippets)
				.where(eq(snippets.identifier, request.params.identifier))
				.get();
			if (!snippet) return reply.status(404).send({ message: 'Snippet not found' });
			// Snippets are untrusted. Browsers must never treat them as a page of this site.
			return reply
				.header('X-Content-Type-Options', 'nosniff')
				.header('Content-Security-Policy', 'sandbox')
				.type('text/plain; charset=utf-8')
				.send(snippet.content);
		},
	);
};

export default route;

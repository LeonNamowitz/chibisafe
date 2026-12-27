import { eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { shortLinks } from '@/db/schema/shortLinks.ts';
import { internalServerErrorSchema, notFoundSchema } from '@/schemas/error.ts';
import { shortLinkIdentifierParamsSchema } from '@/schemas/shortLinks.ts';
import { isPreviewBot } from '@/util/shortLinks.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	app.addHook('onRequest', async (_request, reply) => {
		// Every visit must reach the server, so edits apply at once and views are counted.
		reply.header('Cache-Control', 'no-store');
	});

	// Same path as v6. The website serves it as /l/:identifier.
	app.get(
		'/api/link/:identifier',
		{
			schema: {
				params: shortLinkIdentifierParamsSchema,
				response: {
					302: { description: 'Redirect to the destination' },
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Links'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const condition = eq(shortLinks.identifier, request.params.identifier);
			const returned = { destination: shortLinks.destination };
			// Fastify also runs this handler for HEAD requests.
			const link =
				request.method === 'GET' && !isPreviewBot(request.headers['user-agent'])
					? db
							.update(shortLinks)
							.set({ views: sql`${shortLinks.views} + 1` })
							.where(condition)
							.returning(returned)
							.get()
					: db.select(returned).from(shortLinks).where(condition).get();
			if (!link) return reply.status(404).send({ message: 'Link not found' });
			return reply.redirect(link.destination, 302);
		},
	);
};

export default route;

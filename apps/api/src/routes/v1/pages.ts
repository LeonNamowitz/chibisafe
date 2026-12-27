import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { internalServerErrorSchema, notFoundSchema } from '@/schemas/error.ts';
import { sitePageParamsSchema, sitePageSchema } from '@/schemas/sitePages.ts';
import { getSetting } from '@/util/settings.ts';
import { SITE_PAGE_SETTINGS } from '@/util/sitePages.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	app.get(
		'/api/v1/pages/:page',
		{
			schema: {
				summary: 'Get a text page such as the privacy policy',
				params: sitePageParamsSchema,
				response: { 200: sitePageSchema, 404: notFoundSchema, 500: internalServerErrorSchema },
				tags: ['Settings'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			reply.header('Cache-Control', 'no-store');
			const content = await getSetting(SITE_PAGE_SETTINGS[request.params.page]);
			if (!content.trim()) return reply.status(404).send({ message: 'Page not found' });
			return reply.send({ content });
		},
	);
};

export default route;

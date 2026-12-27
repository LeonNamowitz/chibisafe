import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { authMiddleware } from '@/middlewares/auth.ts';
import { internalServerErrorSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { folderGetPublicParamsSchema } from '@/schemas/folders.ts';
import { countShareView } from '@/util/folderShares.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware, { passThrough: true });

	app.post(
		'/api/v1/folders/public/:shareIdentifier/view',
		{
			schema: {
				description: 'Sent by the share page when a visitor opens it',
				params: folderGetPublicParamsSchema,
				response: {
					204: { description: 'No content' },
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Folders'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			countShareView(request.params.shareIdentifier, request.userId);
			// The answer is the same for unknown links, so it reveals nothing.
			return reply.header('Cache-Control', 'no-store').status(204).send();
		},
	);
};

export default route;

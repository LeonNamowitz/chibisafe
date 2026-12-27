import type { FastifyPluginAsyncZodOpenApi } from 'fastify-zod-openapi';
import { authMiddleware } from '@/middlewares/auth.ts';
import {
	anonymousFilesSchema,
	purgeAnonymousBodySchema,
	purgeAnonymousResponseSchema,
} from '@/schemas/anonymousFiles.ts';
import {
	badRequestSchema,
	conflictSchema,
	forbiddenSchema,
	internalServerErrorSchema,
	unauthorizedSchema,
} from '@/schemas/error.ts';
import { getAnonymousFiles, purgeAnonymousFiles } from '@/util/anonymousFiles.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';

const forbidden = { message: 'Manage all files permission is required.' };
const errors = { 401: unauthorizedSchema, 403: forbiddenSchema, 500: internalServerErrorSchema };

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.get(
		'/api/v1/admin/files/anonymous',
		{
			schema: {
				summary: 'Count the files that have no owner',
				description:
					'Requires Manage files permission. Files lose their owner when an account is deleted, so those are included.',
				tags: ['Files'],
				response: { 200: anonymousFilesSchema, ...errors },
			},
		},
		async (request, reply) => {
			if (!request.permissions?.canManageFiles) return reply.status(403).send(forbidden);
			return reply.header('Cache-Control', 'no-store').send(getAnonymousFiles());
		},
	);

	app.post(
		'/api/v1/admin/files/purge-anonymous',
		{
			schema: {
				summary: 'Permanently delete every file that has no owner',
				description:
					'Requires Manage files permission. Includes quarantined files and files of deleted accounts. Fails when the count has changed.',
				tags: ['Files'],
				body: purgeAnonymousBodySchema,
				response: { 200: purgeAnonymousResponseSchema, 400: badRequestSchema, 409: conflictSchema, ...errors },
			},
		},
		async (request, reply) => {
			if (!request.permissions?.canManageFiles) return reply.status(403).send(forbidden);
			const deleted = await purgeAnonymousFiles(request.body.count, (filesCount) =>
				recordAuditLogFromRequest(request, {
					// Upstream rejects audit actions it does not know, which would break its audit log after a rollback.
					action: AUDIT_ACTIONS.USER_CONTENT_PURGED,
					targetType: 'file',
					metadata: { anonymous: true, filesCount },
				}),
			);
			if (deleted === undefined)
				return reply.status(409).send({ message: 'The number of files has changed. Check it and confirm again.' });
			return reply.send({ deleted });
		},
	);
};

export default route;

import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { folderShare, folders } from '@/db/schema/folders.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import {
	badRequestSchema,
	conflictSchema,
	internalServerErrorSchema,
	notFoundSchema,
	unauthorizedSchema,
} from '@/schemas/error.ts';
import {
	folderDeleteShareParamsSchema,
	folderGetShareParamsSchema,
	folderGetShareResponseSchema,
	folderPatchShareBodySchema,
	folderPatchShareParamsSchema,
	folderPatchShareResponseSchema,
	folderPostShareBodySchema,
	folderPostShareParamsSchema,
	folderPostShareResponseSchema,
} from '@/schemas/folders.ts';
import { getFolderShare, isShareNameTaken, listFolderShares, updateFolderShare } from '@/util/folderShares.ts';
import { generateIdentifier } from '@/util/generateIdentifier.ts';
import { lowercaseUrlAlphabet } from '@/util/nanoidLowercaseUrlAlphabet.ts';
import { getSetting } from '@/util/settings.ts';

const NAME_TAKEN = 'This name is already taken';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.post(
		'/api/v1/folders/:uuid/share',
		{
			schema: {
				params: folderPostShareParamsSchema,
				body: folderPostShareBodySchema,
				response: {
					200: folderPostShareResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					409: conflictSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Folders'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { expiresAt, allowZipDownload, identifier: name } = request.body;
			const { userId, permissions } = request;
			const expiresAtDate = expiresAt ? new Date(expiresAt) : null;

			if (!permissions?.canCreateFolderLinks) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const dbFolder = db
				.select({ id: folders.id })
				.from(folders)
				.where(and(eq(folders.user_id, userId!), eq(folders.uuid, uuid)))
				.get();

			if (!dbFolder) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			if (name && isShareNameTaken(name)) return reply.status(409).send({ message: NAME_TAKEN });
			const identifierLength = await getSetting('folderIdentifierLength');

			const identifier =
				name ??
				(process.platform === 'win32'
					? generateIdentifier({ length: identifierLength, customAlphabet: lowercaseUrlAlphabet })
					: generateIdentifier({ length: identifierLength }));

			const shareInsert: typeof folderShare.$inferInsert = {
				folder_id: dbFolder.id,
				uuid: ulid(),
				identifier,
				expires_at: expiresAtDate,
				allow_zip_download: allowZipDownload ?? false,
			};

			db.insert(folderShare).values(shareInsert).onConflictDoNothing().run();
			const result = getFolderShare(shareInsert.uuid);

			if (!result) return reply.status(500).send({ message: 'Failed to create share' });

			return reply.send(result);
		},
	);

	app.get(
		'/api/v1/folders/:uuid/share',
		{
			schema: {
				params: folderGetShareParamsSchema,
				response: {
					200: folderGetShareResponseSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Folders'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { userId } = request;

			const dbFolder = db
				.select({ id: folders.id })
				.from(folders)
				.where(and(eq(folders.user_id, userId!), eq(folders.uuid, uuid)))
				.get();

			if (!dbFolder) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			return reply.send(listFolderShares(dbFolder.id));
		},
	);

	app.patch(
		'/api/v1/folders/:uuid/share/:shareUuid',
		{
			schema: {
				params: folderPatchShareParamsSchema,
				body: folderPatchShareBodySchema,
				response: {
					200: folderPatchShareResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					409: conflictSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Folders'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid, shareUuid } = request.params;
			const { expiresAt, allowZipDownload, enabled, identifier } = request.body;
			const { userId, permissions } = request;
			if (!permissions?.canCreateFolderLinks) return reply.status(401).send({ message: 'Unauthorized' });
			const expiresAtDate = expiresAt ? new Date(expiresAt) : null;

			const dbFolder = db
				.select({ id: folders.id })
				.from(folders)
				.where(and(eq(folders.user_id, userId!), eq(folders.uuid, uuid)))
				.get();

			if (!dbFolder) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			const dbShare = db
				.select({ id: folderShare.id })
				.from(folderShare)
				.where(and(eq(folderShare.folder_id, dbFolder.id), eq(folderShare.uuid, shareUuid)))
				.get();

			if (!dbShare) {
				return reply.status(404).send({ message: 'Share not found' });
			}

			if (identifier && isShareNameTaken(identifier, shareUuid)) return reply.status(409).send({ message: NAME_TAKEN });
			updateFolderShare(dbShare.id, {
				identifier,
				expiresAt: expiresAt === undefined ? undefined : expiresAtDate,
				allowZipDownload,
				enabled,
			});
			const result = getFolderShare(shareUuid);

			if (!result) return reply.status(404).send({ message: 'Share not found' });

			return reply.send(result);
		},
	);

	app.delete(
		'/api/v1/folders/:uuid/share/:shareUuid',
		{
			schema: {
				params: folderDeleteShareParamsSchema,
				response: {
					204: { description: 'No content' },
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Folders'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid, shareUuid } = request.params;
			const { userId } = request;

			const dbFolder = db
				.select({ id: folders.id })
				.from(folders)
				.where(and(eq(folders.user_id, userId!), eq(folders.uuid, uuid)))
				.get();

			if (!dbFolder) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			const dbShare = db
				.select({ id: folderShare.id })
				.from(folderShare)
				.where(and(eq(folderShare.folder_id, dbFolder.id), eq(folderShare.uuid, shareUuid)))
				.get();

			if (!dbShare) {
				return reply.status(404).send({ message: 'Share not found' });
			}

			db.delete(folderShare).where(eq(folderShare.id, dbShare.id)).run();

			return reply.status(204).send();
		},
	);
};

export default route;

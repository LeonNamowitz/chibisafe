import { strictObject, z } from '@/schemas/zod.ts';

export const anonymousFilesSchema = strictObject({
	count: z.number().int().meta({ description: 'Files without an owner, including quarantined files' }),
	totalSize: z.number().meta({ description: 'Total size in bytes' }),
}).meta({ id: 'AnonymousFiles', description: 'Files uploaded without an account or whose owner was deleted' });

export const purgeAnonymousBodySchema = strictObject({
	count: z.number().int().positive().meta({ description: 'The file count shown to the person who confirmed' }),
});

export const purgeAnonymousResponseSchema = strictObject({ deleted: z.number().int() });

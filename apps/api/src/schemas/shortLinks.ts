import { countResultsSchema, uuidParamSchema } from '@/schemas/common.ts';
import { paginationQuerySchema } from '@/schemas/query.ts';
import { dateTimeSchema, strictObject, z } from '@/schemas/zod.ts';

export const MAX_DESTINATION_LENGTH = 4_096;

const destination = z
	.string()
	.trim()
	.min(1)
	.max(MAX_DESTINATION_LENGTH)
	.meta({ description: 'HTTP or HTTPS address that the link opens' });

export const shortLinkSchema = strictObject({
	uuid: z.string().meta({ description: 'UUID of the link' }),
	identifier: z.string().meta({ description: 'Name used in the short URL' }),
	destination: z.string().meta({ description: 'Address that the link opens' }),
	views: z.number().meta({ description: 'How often the link was opened' }),
	createdAt: dateTimeSchema.meta({ description: 'When the link was created' }),
	updatedAt: dateTimeSchema.meta({ description: 'When the link was last changed' }),
}).meta({ id: 'ShortLink', description: 'Short link' });

export const shortLinksGetQuerySchema = paginationQuerySchema.extend({
	query: z.string().trim().max(200).optional().meta({ description: 'Text to find in names and destinations' }),
});

export const shortLinksGetResponseSchema = countResultsSchema(shortLinkSchema, 'List of short links').meta({
	description: 'Response for listing short links',
});

export const shortLinksPostBodySchema = strictObject({
	destination,
	identifier: z
		.string()
		.trim()
		.regex(/^[A-Za-z0-9_-]{1,64}$/, 'Names can have up to 64 letters, digits, hyphens and underscores')
		.optional()
		.meta({ description: 'Custom name. A random one is used when it is left out' }),
}).meta({ description: 'Body for creating a short link' });

export const shortLinkPatchBodySchema = strictObject({ destination }).meta({
	description: 'Body for updating a short link',
});

export const shortLinkParamsSchema = uuidParamSchema.meta({ description: 'Params for a short link' });

export const shortLinkIdentifierParamsSchema = strictObject({
	identifier: z.string().min(1).max(128),
}).meta({ description: 'Params for opening a short link' });

import { countResultsSchema, uuidParamSchema } from '@/schemas/common.ts';
import { paginationQuerySchema } from '@/schemas/query.ts';
import { dateTimeSchema, strictObject, z } from '@/schemas/zod.ts';

export const MAX_SNIPPET_BYTES = 512 * 1_024;

const fields = {
	name: z.string().trim().min(1).max(200).meta({ description: 'Name of the snippet' }),
	description: z.string().trim().max(1_000).nullable().meta({ description: 'Description of the snippet' }),
	content: z.string().min(1).meta({ description: 'Text of the snippet, up to 512 KiB of UTF-8' }),
	// Any well-formed name is stored. Viewers fall back to plain text for languages they do not know.
	language: z
		.string()
		.trim()
		.toLowerCase()
		.regex(/^[a-z0-9][a-z0-9+#._-]{0,63}$/, 'Enter a valid language name')
		.meta({ description: 'Language used for highlighting' }),
};

const snippetSummaryShape = {
	uuid: z.string().meta({ description: 'UUID of the snippet' }),
	identifier: z.string().meta({ description: 'Identifier used in public links' }),
	name: z.string().meta({ description: 'Name of the snippet' }),
	description: z.string().nullable().meta({ description: 'Description of the snippet' }),
	language: z.string().meta({ description: 'Language used for highlighting' }),
	createdAt: dateTimeSchema.meta({ description: 'When the snippet was created' }),
	updatedAt: dateTimeSchema.meta({ description: 'When the snippet was last changed' }),
};

export const snippetSchema = strictObject({
	...snippetSummaryShape,
	content: z.string().meta({ description: 'Text of the snippet' }),
}).meta({ id: 'Snippet', description: 'Snippet' });

export const publicSnippetSchema = snippetSchema
	.omit({ uuid: true })
	.meta({ id: 'PublicSnippet', description: 'Snippet as seen by anyone with the link' });

export const snippetsGetQuerySchema = paginationQuerySchema.extend({
	query: z.string().trim().max(200).optional().meta({ description: 'Text to find in names and descriptions' }),
});

export const snippetsGetResponseSchema = countResultsSchema(
	strictObject({
		...snippetSummaryShape,
		size: z.number().meta({ description: 'Size of the content in bytes' }),
	}),
	'List of snippets, without their content',
).meta({ description: 'Response for listing snippets' });

export const snippetsPostBodySchema = strictObject({
	name: fields.name,
	description: fields.description.optional(),
	content: fields.content,
	language: fields.language.optional(),
}).meta({ description: 'Body for creating a snippet' });

export const snippetPatchBodySchema = strictObject({
	name: fields.name.optional(),
	description: fields.description.optional(),
	content: fields.content.optional(),
	language: fields.language.optional(),
}).meta({ description: 'Body for updating a snippet' });

export const snippetParamsSchema = uuidParamSchema.meta({ description: 'Params for a snippet' });

export const snippetIdentifierParamsSchema = strictObject({
	identifier: z.string().min(1).max(128),
}).meta({ description: 'Params for a public snippet' });

export const snippetTooLargeSchema = strictObject({ message: z.string() }).meta({
	id: 'SnippetTooLarge',
	description: 'The snippet is too large',
});

export const rawSnippetResponse = {
	content: { 'text/plain': { schema: z.string() } },
	description: 'Text of the snippet',
} as const;

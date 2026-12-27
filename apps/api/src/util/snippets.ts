import { snippets } from '@/db/schema/snippets.ts';
import { MAX_SNIPPET_BYTES } from '@/schemas/snippets.ts';

// JSON escapes line breaks and quotes, so an allowed snippet can take twice its size in a request.
export const SNIPPET_BODY_LIMIT = MAX_SNIPPET_BYTES * 2 + 64 * 1_024;
export const SNIPPET_TOO_LARGE = `Snippets are limited to ${MAX_SNIPPET_BYTES / 1_024} KiB. Upload a file instead.`;

export const snippetSelection = {
	uuid: snippets.uuid,
	identifier: snippets.identifier,
	name: snippets.name,
	description: snippets.description,
	content: snippets.content,
	language: snippets.language,
	createdAt: snippets.created_at,
	updatedAt: snippets.updated_at,
};

export function isSnippetTooLarge(content: string) {
	return Buffer.byteLength(content) > MAX_SNIPPET_BYTES;
}

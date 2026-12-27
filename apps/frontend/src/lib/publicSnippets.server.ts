import { createServerClient } from '@/lib/openAPIServer';

export async function loadPublicSnippet(identifier: string) {
	// As with shared folders, never forward the visitor's session.
	const client = createServerClient({ sessionToken: '', acceptCookies: false });
	const { data, error, response } = await client.GET('/api/v1/snippets/public/{identifier}', {
		params: { path: { identifier } }
	});
	if (response.status === 404) return null;
	if (error || !data) throw new Error('Unable to load this snippet. Please try again.');
	return data;
}

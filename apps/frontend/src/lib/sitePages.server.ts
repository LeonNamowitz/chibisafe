import { createServerClient } from '@/lib/openAPIServer';
import type { SitePage } from '@/utils/sitePages';

export async function loadSitePageContent(page: SitePage) {
	const client = createServerClient({ sessionToken: '', acceptCookies: false });
	const { data, error, response } = await client.GET('/api/v1/pages/{page}', { params: { path: { page } } });
	if (response.status === 404) return null;
	if (error || !data) throw new Error('Unable to load this page. Please try again.');
	return data.content;
}

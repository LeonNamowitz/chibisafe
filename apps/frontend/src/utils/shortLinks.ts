import { getLibraryClient } from '@/lib/libraryClient';
import { LIBRARY_PAGE_SIZE } from '@/utils/libraryPagination';
import type { paths } from '@/utils/openapiSchema';
import { retryApiQuery } from '@/utils/sessionQueries';
import { queryOptions } from '@tanstack/react-query';

export type ShortLink =
	paths['/api/v1/links']['get']['responses'][200]['content']['application/json']['results'][number];

export const SHORT_LINK_NAME = /^[A-Za-z0-9_-]{1,64}$/;

export const shortLinkPath = (identifier: string) => `/l/${encodeURIComponent(identifier)}`;

/** Addresses are often typed without their scheme. The API checks the result. */
export function completeDestination(value: string): string {
	const text = value.trim();
	if (!text || /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text) || text.startsWith('/')) return text;
	return `https://${text}`;
}

export function shortLinksQueryOptions(owner: string, page: number, search = '') {
	return queryOptions({
		queryKey: ['library', 'links', owner, { page, search }],
		queryFn: async ({ signal }) => {
			const { data, error } = await getLibraryClient().GET('/api/v1/links', {
				params: {
					query: { limit: LIBRARY_PAGE_SIZE, offset: page * LIBRARY_PAGE_SIZE, query: search || undefined }
				},
				signal
			});
			if (error || !data) throw new Error(error?.message ?? 'Unable to load links.');
			return data;
		},
		retry: (count, error) => retryApiQuery(count, error, 1)
	});
}

import { publicAPIClient } from '@/lib/openAPIClient';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import type { FileSort } from '@/utils/filesBrowser';
import { apiFileSort } from '@/utils/folderSort';
import { LIBRARY_PAGE_SIZE } from '@/utils/libraryPagination';
import type { paths } from '@/utils/openapiSchema';
import { queryOptions } from '@tanstack/react-query';

type PublicFilesResponse =
	paths['/api/v1/folders/public/{shareIdentifier}/files']['get']['responses'][200]['content']['application/json'];
export type PublicFile = PublicFilesResponse['results'][number];

export function publicFilesQueryOptions(shareIdentifier: string, page: number, sort?: FileSort) {
	return queryOptions({
		queryKey: ['library', 'public-files', shareIdentifier, page, sort ?? 'default'],
		queryFn: async ({ signal }): Promise<PublicFilesResponse> => {
			const { data, error } = await publicAPIClient.GET('/api/v1/folders/public/{shareIdentifier}/files', {
				params: {
					path: { shareIdentifier },
					query: {
						limit: LIBRARY_PAGE_SIZE,
						offset: page * LIBRARY_PAGE_SIZE,
						sort: sort && apiFileSort(sort)
					}
				},
				signal
			});
			if (error || !data) throw new Error(error?.message ?? 'Unable to load shared files.');
			return data;
		}
	});
}

/** Load the page that currently holds a file. Returns null when the file is not in the shared folder. */
export async function locatePublicFile(
	shareIdentifier: string,
	identifier: string,
	sort?: FileSort,
	signal?: AbortSignal
) {
	const { data, error, response } = await publicAPIClient.GET('/api/v1/folders/public/{shareIdentifier}/files', {
		params: {
			path: { shareIdentifier },
			query: { limit: LIBRARY_PAGE_SIZE, around: identifier, sort: sort && apiFileSort(sort) }
		},
		signal
	});
	if (response.status === 404) return null;
	if (error || !data) throw new Error(error?.message ?? 'Unable to load the shared file.');
	return data;
}

/** The router parses numeric identifiers in handwritten links as numbers. */
export function parsePublicFileSearch(value: unknown): string | undefined {
	const identifier = typeof value === 'number' ? String(value) : value;
	return typeof identifier === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(identifier) ? identifier : undefined;
}

export function publicFileURL(file: { filename: string }): string {
	return `${import.meta.env.VITE_BASE_API_URL}/${file.filename}`;
}

/** The public API withholds private fields. Fill them with empty values for the shared preview components. */
export function publicPreviewFile(file: PublicFile): FileWithFileMetadata {
	return {
		...file,
		user: null,
		quarantineFile: null,
		fileMetadata: file.fileMetadata && {
			...file.fileMetadata,
			originalFilename: '',
			ip: null,
			source: null,
			sourceCreator: null,
			sourceCreatorUrl: null,
			sourceTitle: null,
			sourceNotes: null,
			sourcePublishedDate: null
		}
	};
}

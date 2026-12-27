import { LibraryError } from '@/components/library/LibraryError';
import { Pagination } from '@/components/library/Pagination';
import { PublicFilesMasonry } from '@/components/library/PublicFilesMasonry';
import { PublicViewer } from '@/components/library/PublicViewer';
import { ShareSortMenu } from '@/components/library/ShareSortMenu';
import { Button } from '@/components/ui/Button';
import { DownloadLink } from '@/components/ui/DownloadLink';
import { useGallerySearch } from '@/hooks/useGallerySearch';
import { usePublicViewer } from '@/hooks/usePublicViewer';
import { useShareView } from '@/hooks/useShareView';
import { PUBLIC_INDEX } from '@/utils/crawling';
import type { FileSort } from '@/utils/filesBrowser';
import { menuFileSort, parseFileSort } from '@/utils/folderSort';
import { parseLibraryPage } from '@/utils/libraryPagination';
import { parsePublicFileSearch, publicFilesQueryOptions } from '@/utils/publicFiles';
import { publicFolderQueryOptions } from '@/utils/publicFolderQuery';
import { folderSharingImage, sharingMetadata } from '@/utils/sharingMetadata';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, notFound } from '@tanstack/react-router';
import { EyeOff } from 'lucide-react';
import { useCallback, useState } from 'react';

export const Route = createFileRoute('/_default/share/$shareIdentifier')({
	validateSearch: (search: Record<string, unknown>) => ({
		page: parseLibraryPage(search.page),
		file: parsePublicFileSearch(search.file),
		sort: parseFileSort(search.sort)
	}),
	// Moving between files in the viewer must not reload the folder. The file requests still enforce expiry.
	shouldReload: ({ cause, location }) =>
		cause === 'stay' && 'file' in location.search && location.search.file ? false : undefined,
	loader: async ({ params, context }) => {
		if (!/^[A-Za-z0-9_-]{1,128}$/.test(params.shareIdentifier)) throw notFound();
		const folder = await context.queryClient.fetchQuery(publicFolderQueryOptions(params.shareIdentifier));
		if (!folder) throw notFound();
		return folder;
	},
	head: ({ loaderData: folder, match, params }) => {
		if (!folder) return { meta: [{ name: 'robots', content: 'noindex, nofollow' }] };
		const {
			siteOrigin,
			siteSettings: { siteName, sharingImageVersion, siteDescription }
		} = match.context;
		const metadata = sharingMetadata({
			siteName,
			title: `${folder.isNSFW ? '[nsfw] ' : ''}${folder.name} | ${siteName}`,
			description:
				folder.description?.trim() || siteDescription || `Browse files in this shared ${siteName} folder.`,
			url: new URL(`/share/${encodeURIComponent(params.shareIdentifier)}`, siteOrigin).href,
			image: folderSharingImage(folder, params.shareIdentifier, siteOrigin, sharingImageVersion)
		});
		return { ...metadata, meta: [...metadata.meta, { name: 'robots', content: PUBLIC_INDEX }] };
	},
	notFoundComponent: () => <UnavailableFolder />,
	component: Page
});

function UnavailableFolder() {
	return (
		<main className="p-8">
			<h1 className="text-lg">Shared folder unavailable</h1>
			<p className="mt-2 text-sm text-default">This link is unavailable or expired.</p>
		</main>
	);
}

function Page() {
	const { shareIdentifier } = Route.useParams();
	return <SharedFolder key={shareIdentifier} shareIdentifier={shareIdentifier} />;
}

function SharedFolder({ shareIdentifier }: { shareIdentifier: string }) {
	const { page, updateSearch } = useGallerySearch();
	const { file: identifier, sort } = Route.useSearch();
	const [acknowledged, setAcknowledged] = useState(false);
	const folder = useQuery(publicFolderQueryOptions(shareIdentifier));
	const files = useQuery({ ...publicFilesQueryOptions(shareIdentifier, page, sort), enabled: !!folder.data });
	const concealed = Boolean(folder.data?.isNSFW && !acknowledged);
	const viewer = usePublicViewer({
		shareIdentifier,
		page,
		sort,
		identifier,
		enabled: Boolean(folder.data) && !concealed
	});
	// Choosing another page drops a linked file. Correcting an out-of-range page keeps it.
	const setPage = useCallback(
		(target: number, { replace = false }: { replace?: boolean } = {}) => {
			const patch = { page: target > 0 ? target + 1 : undefined, ...(replace ? {} : { file: undefined }) };
			updateSearch(patch, replace, !replace);
		},
		[updateSearch]
	);
	const setSort = (next: FileSort | undefined) => {
		const patch = { sort: next, file: undefined };
		updateSearch(patch);
	};
	useShareView(shareIdentifier, Boolean(folder.data));
	if (folder.data === null) return <UnavailableFolder />;
	return (
		<main className="min-w-0 p-4">
			<header className="px-4 py-3">
				<h1 className="text-sm font-normal text-default">{folder.data?.name ?? 'Shared folder'}</h1>
				{folder.data?.description && <p className="mt-2 text-sm text-default">{folder.data.description}</p>}
				{folder.data?.canDownloadZip && !concealed && (
					<DownloadLink href={`/api/v1/folders/public/${encodeURIComponent(shareIdentifier)}/zip`} />
				)}
				{folder.data && !concealed && (
					<ShareSortMenu
						sort={sort}
						defaultSort={menuFileSort(folder.data.effectiveSort)}
						onChange={setSort}
					/>
				)}
			</header>
			<PublicViewer viewer={viewer} />
			<LibraryError error={folder.error} retry={() => void folder.refetch()} />
			{folder.isPending && <output>Loading folder…</output>}
			{folder.data && (
				<>
					<LibraryError error={files.error} retry={() => void files.refetch()} />
					<Pagination
						label="Top pagination"
						page={page}
						count={files.data?.count ?? 0}
						onChange={setPage}
						disabled={files.isFetching || files.isError}
					/>
					{files.isPending && <output>Loading files…</output>}
					{files.data && (
						<div
							className={
								concealed
									? 'relative isolate min-h-80 max-h-[min(65vh,36rem)] overflow-hidden'
									: 'relative'
							}
						>
							<div
								inert={concealed}
								aria-hidden={concealed || undefined}
								className={concealed ? 'pointer-events-none select-none blur-xl' : undefined}
							>
								{files.data.results.length ? (
									<PublicFilesMasonry
										files={files.data.results}
										onOpen={viewer.open}
										focusRequest={viewer.focusRequest}
										onFocused={viewer.clearFocusRequest}
									/>
								) : (
									<p className="p-4 text-sm text-default">No files found.</p>
								)}
							</div>
							{concealed && (
								<div className="absolute inset-0 z-10 flex items-center justify-center bg-background/70 p-6">
									<div className="flex max-w-sm flex-col items-center gap-4 text-center">
										<EyeOff aria-hidden className="text-default" size={28} />
										<h2 className="text-lg font-medium text-highlight text-balance">
											This folder is marked NSFW
										</h2>
										<p className="text-sm text-default text-pretty">
											Its files may contain sensitive content. Acknowledge to reveal the previews
											and open files.
										</p>
										<Button variant="filled" onPress={() => setAcknowledged(true)}>
											Acknowledge and show files
										</Button>
									</div>
								</div>
							)}
						</div>
					)}
					<Pagination
						label="Bottom pagination"
						page={page}
						count={files.data?.count ?? 0}
						onChange={setPage}
						disabled={files.isFetching || files.isError}
					/>
				</>
			)}
		</main>
	);
}

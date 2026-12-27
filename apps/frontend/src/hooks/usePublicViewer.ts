import type { FileSort } from '@/utils/filesBrowser';
import { LIBRARY_PAGE_SIZE } from '@/utils/libraryPagination';
import { type PublicFile, locatePublicFile, publicFilesQueryOptions } from '@/utils/publicFiles';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

declare module '@tanstack/react-router' {
	interface HistoryState {
		/** The viewer pushed this entry, so closing it can go back to the gallery. */
		publicViewer?: boolean;
	}
}

type Viewed = { readonly file: PublicFile; readonly page: number; readonly position: number };

/** Keeps the public viewer in the URL. The open file is always `?file=`, on the gallery page that holds it. */
export function usePublicViewer({
	shareIdentifier,
	page,
	sort,
	identifier,
	enabled
}: {
	readonly shareIdentifier: string;
	readonly page: number;
	readonly sort: FileSort | undefined;
	readonly identifier: string | undefined;
	readonly enabled: boolean;
}) {
	const navigate = useNavigate();
	const router = useRouter();
	const queryClient = useQueryClient();
	const pushed = useLocation({ select: location => location.state.publicViewer === true });
	const active = enabled ? identifier : undefined;
	const files = useQuery({ ...publicFilesQueryOptions(shareIdentifier, page, sort), enabled });
	const results = files.data?.results ?? [];
	const count = files.data?.count ?? 0;
	const pages = Math.ceil(count / LIBRARY_PAGE_SIZE);
	const index = active === undefined ? -1 : results.findIndex(file => file.identifier === active);
	const file = results[index];
	const [viewed, setViewed] = useState<Viewed | null>(null);
	const [loading, setLoading] = useState(false);
	const [focusRequest, setFocusRequest] = useState<string | null>(null);
	const closing = useRef(false);
	const request = useRef(0);
	const mounted = useRef(false);

	const current: Viewed | null = file
		? { file, page, position: page * LIBRARY_PAGE_SIZE + index + 1 }
		: // Keep the open file on screen while a shifted page is located again.
			viewed && viewed.file.identifier === active
			? viewed
			: null;

	// Neighbouring pages load early, so the last file of a page can preload the first of the next.
	const previousPage = useQuery({
		...publicFilesQueryOptions(shareIdentifier, page - 1, sort),
		enabled: index >= 0 && index < 3 && page > 0
	});
	const nextPage = useQuery({
		...publicFilesQueryOptions(shareIdentifier, page + 1, sort),
		enabled: index >= 0 && index >= results.length - 3 && page + 1 < pages
	});

	const show = useCallback(
		(target: string | undefined, targetPage: number, replace: boolean) =>
			void navigate({
				to: '.',
				search: previous => ({
					...previous,
					page: targetPage > 0 ? targetPage + 1 : undefined,
					file: target
				}),
				state: previous => (replace ? previous : { ...previous, publicViewer: true }),
				replace,
				resetScroll: false
			}),
		[navigate]
	);

	useEffect(() => {
		if (file) setViewed({ file, page, position: page * LIBRARY_PAGE_SIZE + index + 1 });
	}, [file, page, index]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: A new file ends the previous transition.
	useEffect(() => {
		closing.current = false;
		return () => {
			request.current += 1;
			setLoading(false);
		};
	}, [active]);

	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);

	// Links omit the page, and uploads or deletions can move a file to another one.
	const missing = active !== undefined && files.isSuccess && !files.isFetching && index < 0;
	const located = useQuery({
		queryKey: ['library', 'public-file-page', shareIdentifier, active, page, sort, files.dataUpdatedAt],
		enabled: missing,
		gcTime: 0,
		queryFn: ({ signal }) => locatePublicFile(shareIdentifier, active ?? '', sort, signal)
	});
	useEffect(() => {
		if (!missing || located.isPending) return;
		if (located.data) {
			const targetPage = Math.floor((located.data.offset ?? 0) / LIBRARY_PAGE_SIZE);
			queryClient.setQueryData(publicFilesQueryOptions(shareIdentifier, targetPage, sort).queryKey, located.data);
			if (targetPage !== page) show(active, targetPage, true);
			return;
		}
		toast.error(
			located.error ? 'Unable to load the shared file.' : 'This file is no longer in the shared folder.',
			{ id: 'public-viewer-missing' }
		);
		show(undefined, page, true);
	}, [
		missing,
		located.isPending,
		located.data,
		located.error,
		queryClient,
		shareIdentifier,
		active,
		page,
		sort,
		show
	]);

	const open = useCallback(
		(target: string) => {
			setFocusRequest(null);
			show(target, page, false);
		},
		[page, show]
	);

	const close = () => {
		if (closing.current) return;
		closing.current = true;
		if (pushed) router.history.back();
		else show(undefined, page, true);
	};

	const step = async (direction: -1 | 1) => {
		if (closing.current || loading || !file) return;
		const target = results[index + direction];
		if (target) return show(target.identifier, page, true);
		const targetPage = page + direction;
		if (targetPage < 0 || targetPage >= pages) return;
		request.current += 1;
		const token = request.current;
		setLoading(true);
		try {
			const data = await queryClient.ensureQueryData(publicFilesQueryOptions(shareIdentifier, targetPage, sort));
			if (token !== request.current) return;
			// The pages can overlap when files were added since the current one loaded.
			const overlap = data.results.findIndex(item => item.identifier === file.identifier);
			const next = overlap < 0 ? data.results.at(direction > 0 ? 0 : -1) : data.results[overlap + direction];
			if (next) show(next.identifier, targetPage, true);
		} catch {
			if (token === request.current) toast.error('Unable to load more files. Try again.');
		} finally {
			if (token === request.current) setLoading(false);
		}
	};

	// Browser Back can return to the page where the viewer was opened, not the one viewed last.
	const onClosed = () => {
		if (!mounted.current || !viewed) return;
		if (viewed.page !== page) show(undefined, viewed.page, true);
		setFocusRequest(viewed.file.uuid);
	};

	return {
		current,
		count,
		loading,
		canPrevious: (current?.position ?? 1) > 1,
		canNext: (current?.position ?? count) < count,
		previousFile: file && (results[index - 1] ?? previousPage.data?.results.at(-1)),
		nextFile: file && (results[index + 1] ?? nextPage.data?.results[0]),
		open,
		close,
		step,
		onClosed,
		focusRequest,
		clearFocusRequest: useCallback(() => setFocusRequest(null), [])
	};
}

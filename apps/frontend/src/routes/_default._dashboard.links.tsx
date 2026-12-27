import { LinkBrowser } from '@/components/links/LinkBrowser';
import { parseLibraryPage } from '@/utils/libraryPagination';
import { prepareRouteQuery } from '@/utils/navigationQueries';
import { shortLinksQueryOptions } from '@/utils/shortLinks';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard/links')({
	validateSearch: (search: Record<string, unknown>): { page?: number; search?: string } => ({
		page: parseLibraryPage(search.page),
		search: typeof search.search === 'string' ? search.search.trim().slice(0, 200) || undefined : undefined
	}),
	loaderDeps: ({ search }) => ({ page: search.page, search: search.search }),
	loader: ({ context, location, deps }) =>
		prepareRouteQuery(
			context.queryClient,
			shortLinksQueryOptions(context.viewer!.uuid, (deps.page ?? 1) - 1, deps.search),
			location.href
		),
	head: ({ match }) => ({ meta: [{ title: `Links | ${match.context.siteSettings.siteName}` }] }),
	component: LinkBrowser
});

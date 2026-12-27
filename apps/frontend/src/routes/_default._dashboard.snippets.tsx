import { SnippetBrowser } from '@/components/snippets/SnippetBrowser';
import { parseLibraryPage } from '@/utils/libraryPagination';
import { prepareRouteQuery } from '@/utils/navigationQueries';
import { snippetsQueryOptions } from '@/utils/snippets';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard/snippets')({
	validateSearch: (search: Record<string, unknown>): { page?: number; search?: string } => ({
		page: parseLibraryPage(search.page),
		search: typeof search.search === 'string' ? search.search.trim().slice(0, 200) || undefined : undefined
	}),
	loaderDeps: ({ search }) => ({ page: search.page, search: search.search }),
	loader: ({ context, location, deps }) =>
		prepareRouteQuery(
			context.queryClient,
			snippetsQueryOptions(context.viewer!.uuid, (deps.page ?? 1) - 1, deps.search),
			location.href
		),
	head: ({ match }) => ({ meta: [{ title: `Snippets | ${match.context.siteSettings.siteName}` }] }),
	component: SnippetBrowser
});

import { CompareImages } from '@/components/compare/CompareImages';
import { type CompareSearch, isCompareFilename, parseCompareSearch } from '@/utils/compare';
import { NO_INDEX } from '@/utils/crawling';
import { createFileRoute, notFound } from '@tanstack/react-router';

// Same path as v6. Outside the default layout, so it works without an account.
export const Route = createFileRoute('/compare/$a/$b')({
	validateSearch: (search: Record<string, unknown>): CompareSearch => parseCompareSearch(search),
	loader: ({ params }) => {
		if (!isCompareFilename(params.a) || !isCompareFilename(params.b)) throw notFound();
	},
	head: ({ match }) => ({
		meta: [
			{ title: `Compare images | ${match.context.siteSettings.siteName}` },
			{ name: 'robots', content: NO_INDEX }
		]
	}),
	notFoundComponent: () => (
		<main className="p-8">
			<h1 className="text-lg">Nothing to compare</h1>
			<p className="mt-2 text-sm text-default">This link does not name two stored images.</p>
		</main>
	),
	component: Compare
});

function Compare() {
	const { a, b } = Route.useParams();
	const search = Route.useSearch();
	const navigate = Route.useNavigate();
	return (
		<CompareImages
			a={a}
			b={b}
			search={search}
			onSearchChange={patch =>
				void navigate({ search: previous => ({ ...previous, ...patch }), replace: true, resetScroll: false })
			}
			onSwap={() =>
				void navigate({
					to: '/compare/$a/$b',
					params: { a: b, b: a },
					search: previous => previous,
					replace: true,
					resetScroll: false
				})
			}
		/>
	);
}

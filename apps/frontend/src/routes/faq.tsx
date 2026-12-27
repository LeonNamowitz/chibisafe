import { MissingSitePage, SitePageView } from '@/components/site/SitePageView';
import { loadSitePage, sitePageHead } from '@/utils/sitePageRoute';
import { createFileRoute } from '@tanstack/react-router';

// Same path as v6. Outside the default layout, so it works without an account.
export const Route = createFileRoute('/faq')({
	loader: () => loadSitePage('faq'),
	head: ({ loaderData, match }) => sitePageHead('faq', loaderData, match.context),
	notFoundComponent: MissingSitePage,
	component: Page
});

function Page() {
	return <SitePageView page="faq" content={Route.useLoaderData()} />;
}

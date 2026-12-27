import { MissingSitePage, SitePageView } from '@/components/site/SitePageView';
import { loadSitePage, sitePageHead } from '@/utils/sitePageRoute';
import { createFileRoute } from '@tanstack/react-router';

// Same path as v6. Outside the default layout, so it works without an account.
export const Route = createFileRoute('/privacy-policy')({
	loader: () => loadSitePage('privacy-policy'),
	head: ({ loaderData, match }) => sitePageHead('privacy-policy', loaderData, match.context),
	notFoundComponent: MissingSitePage,
	component: Page
});

function Page() {
	return <SitePageView page="privacy-policy" content={Route.useLoaderData()} />;
}

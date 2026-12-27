import { MissingSitePage, SitePageView } from '@/components/site/SitePageView';
import { loadSitePage, sitePageHead } from '@/utils/sitePageRoute';
import { createFileRoute } from '@tanstack/react-router';

// Same path as v6. Outside the default layout, so it works without an account.
export const Route = createFileRoute('/terms-of-service')({
	loader: () => loadSitePage('terms-of-service'),
	head: ({ loaderData, match }) => sitePageHead('terms-of-service', loaderData, match.context),
	notFoundComponent: MissingSitePage,
	component: Page
});

function Page() {
	return <SitePageView page="terms-of-service" content={Route.useLoaderData()} />;
}

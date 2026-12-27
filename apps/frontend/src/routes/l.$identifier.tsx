import { NO_INDEX } from '@/utils/crawling';
import { createFileRoute, notFound } from '@tanstack/react-router';

// Same path as v6. The server answers with a redirect, so the page below shows only for unknown links.
export const Route = createFileRoute('/l/$identifier')({
	server: {
		handlers: {
			GET: async ({ request, params, next }) => {
				const { openShortLink } = await import('@/lib/shortLinkRedirect.server');
				const response = await openShortLink(request, params.identifier);
				if (response.status !== 404) return response;
				await response.body?.cancel();
				return next();
			},
			HEAD: async ({ request, params }) => {
				const { openShortLink } = await import('@/lib/shortLinkRedirect.server');
				return openShortLink(request, params.identifier);
			}
		}
	},
	loader: () => {
		throw notFound();
	},
	head: ({ match }) => ({
		meta: [
			{ title: `Link unavailable | ${match.context.siteSettings.siteName}` },
			{ name: 'robots', content: NO_INDEX }
		]
	}),
	notFoundComponent: LinkUnavailable,
	// The handler above may continue to this page only if the route has a component.
	component: LinkUnavailable
});

function LinkUnavailable() {
	return (
		<main className="p-8">
			<h1 className="text-lg">Link unavailable</h1>
			<p className="mt-2 text-sm text-default">This short link is wrong or was deleted.</p>
		</main>
	);
}

import { SiteLogo } from '@/components/SiteLogo';
import { Markdown } from '@/components/site/Markdown';
import { SitePageLinks } from '@/components/site/SitePageLinks';
import { Link } from '@/components/ui/Link';
import { SITE_PAGES, type SitePage, hasMarkdownTitle } from '@/utils/sitePages';
import { getRouteApi } from '@tanstack/react-router';

const root = getRouteApi('__root__');

export function SitePageView({ page, content }: { readonly page: SitePage; readonly content: string }) {
	const { siteName, publishedPages } = root.useRouteContext({ select: context => context.siteSettings });
	return (
		<div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col px-5 sm:px-8">
			<header className="py-6">
				<Link
					href="/"
					variant="unset"
					aria-label={`${siteName} home`}
					className="inline-flex min-h-11 min-w-0 max-w-full items-center gap-3"
				>
					<SiteLogo className="size-9 shrink-0" />
					<span className="wrap-anywhere text-lg font-semibold tracking-tight">{siteName}</span>
				</Link>
			</header>
			<main className="flex-1 py-6">
				{!hasMarkdownTitle(content) && (
					<h1 className="mb-6 text-balance text-3xl font-semibold tracking-tight text-highlight">
						{SITE_PAGES[page]}
					</h1>
				)}
				<Markdown content={content} />
			</main>
			<footer className="mt-8 border-t border-white/10 py-5 text-xs">
				<SitePageLinks pages={publishedPages} />
			</footer>
		</div>
	);
}

export function MissingSitePage() {
	return (
		<main className="p-8">
			<h1 className="text-lg">Page unavailable</h1>
			<p className="mt-2 text-sm text-default">This site has no such page.</p>
		</main>
	);
}

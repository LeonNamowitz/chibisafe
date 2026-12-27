import { Link } from '@/components/ui/Link';
import { SITE_PAGES, type SitePage } from '@/utils/sitePages';

/** Footer links to the text pages that have content. */
export function SitePageLinks({ pages }: { readonly pages: readonly SitePage[] }) {
	if (!pages.length) return null;
	return (
		<nav aria-label="Information" className="flex flex-wrap gap-x-6">
			{pages.map(page => (
				<Link
					key={page}
					href={`/${page}`}
					variant="unset"
					className="flex min-h-11 items-center text-default hover:text-highlight"
				>
					{SITE_PAGES[page]}
				</Link>
			))}
		</nav>
	);
}

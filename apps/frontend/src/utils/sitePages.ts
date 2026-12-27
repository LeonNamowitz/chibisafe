// Vite loads this through crawling.ts before its source alias is configured, so keep it free of imports.

/** Text pages written by the site managers, at the addresses v6 used. */
export const SITE_PAGES = {
	'privacy-policy': 'Privacy policy',
	'terms-of-service': 'Terms of service',
	rules: 'Rules',
	faq: 'FAQ'
} as const;
export type SitePage = keyof typeof SITE_PAGES;
export const SITE_PAGE_PATHS = Object.keys(SITE_PAGES) as SitePage[];

/** The texts usually start with their own title. Only add one when they do not. */
export function hasMarkdownTitle(content: string): boolean {
	return /^ {0,3}#[ \t]+\S/m.test(content);
}

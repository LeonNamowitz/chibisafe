/** Text pages that managers write in Markdown, by path, with the setting that holds each text. */
export const SITE_PAGE_SETTINGS = {
	'privacy-policy': 'privacyPolicyPageContent',
	'terms-of-service': 'termsOfServicePageContent',
	rules: 'rulesPageContent',
	faq: 'faqPageContent',
} as const;

export type SitePage = keyof typeof SITE_PAGE_SETTINGS;
export type SitePageSetting = (typeof SITE_PAGE_SETTINGS)[SitePage];
export const SITE_PAGES = Object.keys(SITE_PAGE_SETTINGS) as [SitePage, ...SitePage[]];

export function publishedSitePages(settings: Record<SitePageSetting, { value: unknown }>): SitePage[] {
	return SITE_PAGES.filter((page) => {
		const { value } = settings[SITE_PAGE_SETTINGS[page]];
		return typeof value === 'string' && value.trim() !== '';
	});
}

/** Audit entries record that a page changed, not its whole text. */
export function summarizeSitePages(body: Record<string, unknown>): Record<string, unknown> {
	const summary = { ...body };
	for (const key of Object.values(SITE_PAGE_SETTINGS)) {
		const setting = summary[key] as { value: string } | undefined;
		if (setting) summary[key] = { characters: setting.value.length };
	}
	return summary;
}

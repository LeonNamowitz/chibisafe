import { getSitePageContent } from '@/lib/sitePages.functions';
import { NO_INDEX, PUBLIC_INDEX } from '@/utils/crawling';
import { sharingMetadata, siteSharingImage } from '@/utils/sharingMetadata';
import { SITE_PAGES, type SitePage } from '@/utils/sitePages';
import { notFound } from '@tanstack/react-router';

export async function loadSitePage(page: SitePage): Promise<string> {
	const content = await getSitePageContent({ data: page });
	if (content === null) throw notFound();
	return content;
}

type SiteContext = {
	siteOrigin: string;
	siteSettings: {
		siteName: string;
		sharingImageVersion: string;
		siteDescription?: string;
		siteKeywords?: string;
	};
};

export function sitePageHead(page: SitePage, content: string | undefined, { siteOrigin, siteSettings }: SiteContext) {
	if (content === undefined) return { meta: [{ name: 'robots', content: NO_INDEX }] };
	const { siteName, sharingImageVersion, siteDescription, siteKeywords } = siteSettings;
	const metadata = sharingMetadata({
		siteName,
		title: `${SITE_PAGES[page]} | ${siteName}`,
		description: siteDescription,
		keywords: siteKeywords,
		url: new URL(`/${page}`, siteOrigin).href,
		image: siteSharingImage(siteOrigin, siteName, sharingImageVersion)
	});
	return { ...metadata, meta: [...metadata.meta, { name: 'robots', content: PUBLIC_INDEX }] };
}

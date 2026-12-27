import { loadSitePageContent } from '@/lib/sitePages.server';
import { SITE_PAGE_PATHS } from '@/utils/sitePages';
import { createServerFn } from '@tanstack/react-start';
import * as v from 'valibot';

export const getSitePageContent = createServerFn()
	.validator(v.picklist(SITE_PAGE_PATHS))
	.handler(({ data: page }) => loadSitePageContent(page));

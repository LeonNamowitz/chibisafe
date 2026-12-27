import { strictObject, z } from '@/schemas/zod.ts';
import { SITE_PAGES } from '@/util/sitePages.ts';

export const sitePageParamsSchema = strictObject({ page: z.enum(SITE_PAGES) });

export const sitePageSchema = strictObject({
	content: z.string().meta({ description: 'Markdown source. Render it without raw HTML.' }),
}).meta({ id: 'SitePage', description: 'A text page written by the site managers' });

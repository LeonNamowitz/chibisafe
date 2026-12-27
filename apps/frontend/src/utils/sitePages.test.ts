import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PUBLIC_INDEX, ROBOTS_TXT, crawlHeaders, denyCrawler } from './crawling';
import { sharingMetadata } from './sharingMetadata';
import { SITE_PAGE_PATHS, hasMarkdownTitle } from './sitePages';

test('search engines and previews may read the text pages, AI crawlers may not', () => {
	for (const page of SITE_PAGE_PATHS) {
		for (const path of [`/${page}`, `/${page}/`]) {
			for (const agent of ['Googlebot/2.1', 'Discordbot/2.0'])
				assert.equal(denyCrawler(path, agent), false, path);
			assert.equal(denyCrawler(path, 'GPTBot'), true);
			assert.equal(crawlHeaders(path, 200)['X-Robots-Tag'], PUBLIC_INDEX);
			assert.notEqual(crawlHeaders(path, 404)['X-Robots-Tag'], PUBLIC_INDEX);
		}
		assert.ok(ROBOTS_TXT.split('\n').includes(`Allow: /${page}`));
		assert.equal(denyCrawler(`/${page}/more`, 'Googlebot/2.1'), true);
	}
});

test('a page only gets a title when its text has none', () => {
	assert.equal(hasMarkdownTitle('# Rules\n\ntext'), true);
	assert.equal(hasMarkdownTitle('intro\n\n# Rules'), true);
	assert.equal(hasMarkdownTitle('## Section\n#hashtag'), false);
});

test('an empty description and empty keywords keep the upstream metadata', () => {
	const image = { url: 'https://vault.test/og/site.png', type: 'image/png', alt: 'card' };
	const contents = (values: { description?: string; keywords?: string }) =>
		sharingMetadata({
			siteName: 'Vault',
			title: 'Vault',
			url: 'https://vault.test/',
			image,
			...values
		}).meta.flatMap(meta =>
			'name' in meta && meta.name && ['description', 'keywords', 'twitter:description'].includes(meta.name)
				? [`${meta.name}: ${meta.content}`]
				: []
		);
	const description = contents({})[0] ?? '';
	assert.match(description, /^description: Your files, in a place of your own\./);
	assert.equal(contents({}).length, 2);
	assert.deepEqual(contents({ description: 'Mine', keywords: 'a, b' }), [
		'description: Mine',
		'keywords: a, b',
		'twitter:description: Mine'
	]);
});

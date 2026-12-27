import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

// Run only against the isolated navigation fixture and a production frontend.
const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const fixtureURL = process.env.NAVIGATION_FIXTURE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;
const options = { skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 60_000 };

async function withPage(run, { signedIn = false, ...contextOptions } = {}) {
	const { chromium } = await import(playwrightModule);
	const browser = await chromium.launch();
	try {
		await fetch(`${fixtureURL}/__fixture/snippets`, { method: 'POST' });
		const context = await browser.newContext({
			viewport: { width: 1280, height: 900 },
			permissions: ['clipboard-read', 'clipboard-write'],
			...contextOptions
		});
		if (signedIn) await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
		const page = await context.newPage();
		page.setDefaultTimeout(10_000);
		const errors = [];
		page.on('pageerror', error => errors.push(error.message));
		// React reports hydration mismatches through the console in production builds.
		page.on('console', message => message.type() === 'error' && errors.push(message.text()));
		await run({ page, context, errors });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
}

const clipboard = page => page.evaluate(() => navigator.clipboard.readText());
const highlighted = page =>
	page.locator('[data-highlighted]').evaluateAll(lines => lines.map(line => Number(line.dataset.line)));
const waitForLines = (page, first, last) =>
	page.waitForFunction(
		([first, last]) => {
			const lines = [...document.querySelectorAll('[data-highlighted]')].map(line => Number(line.dataset.line));
			return lines.length === last - first + 1 && lines[0] === first && lines.at(-1) === last;
		},
		[first, last]
	);

test('anyone can read, copy, open raw and download a snippet', options, () =>
	withPage(async ({ page, context }) => {
		const response = await page.goto(`${baseURL}/s/LongOne`);
		assert.match(response.headers()['x-robots-tag'], /noindex/);
		const html = await response.text();
		assert.ok(html.includes('const value60 = 60;'), 'The text is rendered on the server');
		assert.match(html, /<meta property="og:title" content="Long example \| /);
		assert.match(html, /<meta name="robots" content="noindex/);
		await page.getByRole('heading', { name: 'Long example' }).waitFor();
		await page.getByText('TypeScript · 60 lines').waitFor();
		await page.waitForFunction(() => document.querySelector('[data-line="1"] span[style*="color"]'));

		await page.getByRole('button', { name: 'Copy', exact: true }).click();
		await page.getByText('Snippet copied.').waitFor();
		assert.equal((await clipboard(page)).split('\n').length, 60);
		const downloading = page.waitForEvent('download');
		await page.getByRole('link', { name: 'Download' }).click();
		const download = await downloading;
		assert.equal(download.suggestedFilename(), 'Long example.ts');
		assert.equal((await readFile(await download.path(), 'utf8')).split('\n').length, 60);
		// Selecting the code by hand must leave the line numbers out.
		const selected = await page.evaluate(() => {
			getSelection().selectAllChildren(document.querySelector('[data-line="2"]'));
			return getSelection().toString().trim();
		});
		assert.equal(selected, 'const value2 = 2;');

		await page.mouse.wheel(0, 700);
		await page.waitForFunction(() => window.scrollY > 300);
		assert.ok(
			(await page.getByRole('button', { name: 'Copy', exact: true }).boundingBox()).y < 60,
			'stays in view'
		);

		await page.getByRole('link', { name: 'Raw' }).click();
		await page.waitForURL('**/api/snippet/LongOne/raw');
		await page.getByText('const value60 = 60;').waitFor();
		const raw = await context.request.get(`${baseURL}/api/snippet/LongOne/raw`);
		assert.equal(raw.headers()['content-type'], 'text/plain; charset=utf-8');
		assert.equal(raw.headers()['content-security-policy'], 'sandbox');
		assert.equal(raw.headers()['x-content-type-options'], 'nosniff');
	})
);

test('line links highlight and scroll to their lines, and line numbers create them', options, () =>
	withPage(async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 500 });
		await page.goto(`${baseURL}/s/LongOne#L40-L42`);
		await waitForLines(page, 40, 42);
		await page.waitForFunction(() => {
			const { top, bottom } = document.querySelector('[data-line="40"]').getBoundingClientRect();
			return top >= 0 && bottom <= window.innerHeight;
		});
		const scroll = await page.evaluate(() => window.scrollY);
		assert.ok(scroll > 0);
		const number = line => page.locator(`[data-line-number="${line}"]`);
		await number(38).click();
		await waitForLines(page, 38, 38);
		assert.equal(new URL(page.url()).hash, '#L38');
		await number(41).click({ modifiers: ['Shift'] });
		await waitForLines(page, 38, 41);
		assert.equal(new URL(page.url()).hash, '#L38-L41');
		assert.equal(await page.evaluate(() => window.scrollY), scroll, 'Clicking a line keeps the page still');
		await page.reload();
		await waitForLines(page, 38, 41);
		await page.goto(`${baseURL}/s/LongOne#L99`);
		await page.getByRole('heading', { name: 'Long example' }).waitFor();
		assert.deepEqual(await highlighted(page), []);
	})
);

test('unknown languages stay plain text, scripts stay inert, and missing snippets say so', options, () =>
	withPage(async ({ page, errors }) => {
		await page.goto(`${baseURL}/s/Old1`);
		await page.getByText('cobol · 2 lines').waitFor();
		await page.getByText('<script>window.injected = true</script>').waitFor();
		assert.equal(await page.evaluate(() => window.injected), undefined);
		assert.equal(await page.locator('[data-line] span[style*="color"]').count(), 0);
		// Identifiers are case-sensitive.
		const missing = await page.goto(`${baseURL}/s/old1`);
		assert.equal(missing.status(), 404);
		await page.getByRole('heading', { name: 'Snippet unavailable' }).waitFor();
		errors.length = 0;
		for (const [agent, status] of [
			['Discordbot/2.0', 200],
			['Googlebot/2.1', 403],
			['GPTBot/1.0', 403]
		]) {
			const response = await fetch(`${baseURL}/s/LongOne`, { headers: { 'User-Agent': agent } });
			assert.equal(response.status, status, agent);
			assert.match(response.headers.get('x-robots-tag'), /noindex/);
		}
	})
);

test('the public page fits a phone', options, () =>
	withPage(
		async ({ page }) => {
			await page.goto(`${baseURL}/s/LongOne`);
			await page.getByRole('link', { name: 'Download' }).waitFor();
			assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
		},
		{ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
	)
);

test('the dashboard creates, finds, edits and deletes snippets', options, () =>
	withPage(
		async ({ page }) => {
			await page.goto(`${baseURL}/dashboard`);
			await page
				.getByRole('navigation', { name: 'Dashboard navigation' })
				.getByRole('link', { name: 'Snippets' })
				.click();
			const list = page.getByRole('list', { name: 'Snippets' });
			await list.getByRole('listitem').nth(1).waitFor();
			assert.equal(await list.getByRole('listitem').count(), 2);

			await page.getByRole('button', { name: 'New snippet' }).click();
			const editor = name => page.getByRole('dialog', { name });
			const creating = editor('New snippet');
			const create = creating.getByRole('button', { name: 'Create snippet' });
			assert.equal(await create.isDisabled(), true);
			await creating.getByLabel('Name').fill('Deploy script');
			await creating.getByRole('button', { name: /Language/ }).click();
			await page.getByRole('option', { name: 'Shell' }).click();
			const content = creating.getByLabel('Content');
			await content.fill('ä'.repeat(300_000));
			await creating.getByText('Snippets are limited to 512 KiB.').waitFor();
			assert.equal(await create.isDisabled(), true);
			await content.fill('echo "hello"\nexit 0\n');
			// Typed text survives a stray Escape.
			await page.keyboard.press('Escape');
			await create.click();
			await creating.waitFor({ state: 'hidden' });
			await page.getByText('Snippet created.').waitFor();
			const row = name => list.getByRole('listitem').filter({ hasText: name });
			await row('Deploy script').getByText('Shell · 20 Bytes').waitFor();

			await page.getByRole('button', { name: 'Copy link to Deploy script' }).click();
			await page.getByText('Link copied.').waitFor();
			const link = await clipboard(page);
			assert.match(link, new RegExp(`^${baseURL}/s/Created\\d+$`));
			assert.equal(await row('Deploy script').getByRole('link').getAttribute('href'), new URL(link).pathname);

			const search = page.getByRole('searchbox', { name: 'Search snippets' });
			await search.fill('REPORT');
			await row('Deploy script').waitFor({ state: 'hidden' });
			await row('Old report').waitFor();
			assert.equal(await list.getByRole('listitem').count(), 1);
			assert.equal(new URL(page.url()).searchParams.get('search'), 'REPORT');

			// Editing one field leaves the others alone, including line endings and an unknown language.
			await page.getByRole('button', { name: 'Edit Old report' }).click();
			const editing = editor('Edit snippet');
			const save = editing.getByRole('button', { name: 'Save changes' });
			await editing.getByRole('button', { name: /cobol/ }).waitFor();
			assert.equal(await save.isDisabled(), true);
			await editing.getByLabel('Name').fill('Annual report');
			const patch = page.waitForRequest(request => request.method() === 'PATCH');
			await save.click();
			assert.deepEqual((await patch).postDataJSON(), { name: 'Annual report' });
			await editing.waitFor({ state: 'hidden' });
			await row('Annual report').waitFor();

			await page.getByRole('button', { name: 'Edit Annual report' }).click();
			await editing.getByLabel('Content').fill('changed');
			await save.click();
			await editing.waitFor({ state: 'hidden' });
			await row('Annual report').getByText('7 Bytes').waitFor();

			await page.getByRole('button', { name: 'Delete Annual report' }).click();
			await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
			await page.getByText('No snippets match your search.').waitFor();
			assert.equal((await fetch(`${baseURL}/s/Old1`)).status, 404);
			await search.fill('');
			await row('Deploy script').waitFor();
			assert.equal(await list.getByRole('listitem').count(), 2);
		},
		{ signedIn: true }
	)
);

test('accounts without the upload permission cannot create snippets', options, () =>
	withPage(async ({ page, context }) => {
		await context.addCookies([{ name: 'files.session_token', value: 'fixture-read-only', url: baseURL }]);
		await page.goto(`${baseURL}/snippets?search=long`);
		await page.getByRole('link', { name: 'Long example' }).waitFor();
		assert.equal(await page.getByRole('button', { name: 'New snippet' }).count(), 0);
		assert.equal(await page.getByRole('searchbox', { name: 'Search snippets' }).inputValue(), 'long');
	})
);

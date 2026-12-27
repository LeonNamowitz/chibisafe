import assert from 'node:assert/strict';
import { test } from 'node:test';

// Run only against the isolated navigation fixture and a production frontend.
const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const fixtureURL = process.env.NAVIGATION_FIXTURE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;
const options = { skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 60_000 };

async function withPage(run) {
	const { chromium } = await import(playwrightModule);
	const browser = await chromium.launch();
	try {
		await fetch(`${fixtureURL}/__fixture?siteName=Fork`, { method: 'POST' });
		await fetch(`${fixtureURL}/__fixture/site-settings`, { method: 'POST' });
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
		await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
		const page = await context.newPage();
		page.setDefaultTimeout(10_000);
		const errors = [];
		page.on('pageerror', error => errors.push(error.message));
		await run(page);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
}

const received = async (method, path) =>
	(await (await fetch(`${fixtureURL}/__fixture`)).json()).requests.filter(
		request => request.method === method && request.path === path
	);

test('managers write a page with a preview, and visitors read it without its scripts', options, () =>
	withPage(async page => {
		assert.equal((await page.request.get(`${baseURL}/rules`)).status(), 404);
		await page.goto(`${baseURL}/dashboard?admin=settings`);
		const text =
			'# House rules\n\nBe *kind*.\n\n<script>window.hacked = true</script>\n\n[bad](javascript:alert(1))';
		await page.getByRole('textbox', { name: 'Rules', exact: true }).fill(text);
		await page.getByRole('button', { name: 'Preview Rules' }).click();
		const preview = page.getByRole('region', { name: 'Rules preview' });
		await preview.getByRole('heading', { name: 'House rules' }).waitFor();
		await page.getByRole('textbox', { name: 'Rate limit: requests' }).fill('500');
		await page.getByRole('textbox', { name: 'Site description' }).fill('Files of the fork');
		await page.getByRole('textbox', { name: 'Site keywords' }).fill('files, fork');
		await page.getByText('Original name in file links').scrollIntoViewIfNeeded();
		await page.locator('label', { has: page.locator('input[name=includeOriginalFilename]') }).click();
		await page.getByRole('button', { name: 'Save changes' }).click();
		await page.getByText('Settings saved.').waitFor();
		const { body } = (await received('PATCH', '/api/v1/settings')).at(-1);
		assert.equal(body.rulesPageContent.value, text);
		assert.equal(body.faqPageContent.value, '');
		assert.deepEqual(body.rateLimitMax, { value: 500 });
		assert.deepEqual(body.rateLimitWindowSeconds, { value: 60 });
		assert.deepEqual(body.includeOriginalFilename, { value: true });

		await page.goto(baseURL);
		assert.equal(await page.locator('meta[name=description]').getAttribute('content'), 'Files of the fork');
		assert.equal(await page.locator('meta[name=keywords]').getAttribute('content'), 'files, fork');
		const links = page.getByRole('navigation', { name: 'Information' }).getByRole('link');
		assert.deepEqual(await links.allTextContents(), ['Rules']);
		await links.click();
		await page.waitForURL(`${baseURL}/rules`);
		// Once through the router, and once from the server.
		for (const load of [async () => {}, () => page.reload()]) {
			await load();
			await page.getByRole('heading', { name: 'House rules', level: 1 }).waitFor();
			assert.equal(await page.getByRole('heading', { level: 1 }).count(), 1);
			await page.getByText('<script>window.hacked = true</script>').waitFor();
			assert.equal(await page.evaluate(() => window.hacked), undefined);
			assert.doesNotMatch((await page.locator('main a').getAttribute('href')) ?? '', /javascript/);
			assert.equal(await page.title(), 'Rules | Fork');
		}
	})
);

test('the purge needs the current count, and asks again when it changed', options, () =>
	withPage(async page => {
		await page.goto(`${baseURL}/admin/files`);
		await page.getByRole('button', { name: 'Purge anonymous files' }).click();
		const dialog = page.getByRole('dialog', { name: 'Purge anonymous files' });
		await dialog.getByText('12 files, ').waitFor();
		await dialog.getByText(/account is deleted/).waitFor();
		const confirm = dialog.getByRole('button', { name: 'Delete files' });
		const field = dialog.getByRole('textbox');
		assert.equal(await confirm.isDisabled(), true);
		await field.fill('13');
		assert.equal(await confirm.isDisabled(), true);
		await field.fill('12');
		await confirm.click();
		await dialog.getByRole('alert').getByText('The number of files has changed.').waitFor();
		await dialog.getByText('13 files, ').waitFor();
		assert.equal(await field.inputValue(), '');
		assert.equal(await confirm.isDisabled(), true);
		await field.fill('13');
		await confirm.click();
		await dialog.waitFor({ state: 'hidden' });
		await page.getByText('13 files deleted.').waitFor();
		assert.deepEqual(
			(await received('POST', '/api/v1/admin/files/purge-anonymous')).map(({ body }) => body),
			[{ count: 12 }, { count: 13 }]
		);
		await page.getByRole('button', { name: 'Purge anonymous files' }).click();
		await dialog.getByText('There are no files without an owner.').waitFor();
		assert.equal(await confirm.isDisabled(), true);
	})
);

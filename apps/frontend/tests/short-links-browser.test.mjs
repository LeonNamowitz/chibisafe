import assert from 'node:assert/strict';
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
		await fetch(`${fixtureURL}/__fixture/links`, { method: 'POST' });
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

const site = `${fixtureURL}/__fixture/destination`;
const clipboard = page => page.evaluate(() => navigator.clipboard.readText());
const visits = async () => (await fetch(`${fixtureURL}/__fixture/links`)).json();

test('short links pass the redirect through unchanged, without the session', options, () =>
	withPage(
		async ({ page, errors }) => {
			await page.goto(`${baseURL}/l/docs`);
			await page.getByRole('heading', { name: 'Destination' }).waitFor();
			assert.equal(page.url(), `${site}/docs?q=%C3%A4#part`);
			const opened = await visits();
			assert.equal(opened.length, 1);
			assert.deepEqual(
				{ ...opened[0], agent: undefined },
				{
					method: 'GET',
					identifier: 'docs',
					agent: undefined,
					private: false
				}
			);

			for (const [method, agent, status] of [
				['GET', 'Mozilla/5.0', 302],
				['HEAD', 'Mozilla/5.0', 302],
				['GET', 'Discordbot/2.0', 302],
				['GET', 'Googlebot/2.1', 403]
			]) {
				const response = await fetch(`${baseURL}/l/docs`, {
					method,
					redirect: 'manual',
					headers: { 'User-Agent': agent }
				});
				assert.equal(response.status, status, `${method} ${agent}`);
				assert.match(response.headers.get('x-robots-tag'), /noindex/);
				if (status !== 302) continue;
				assert.equal(response.headers.get('location'), `${site}/docs?q=%C3%A4#part`);
				assert.match(response.headers.get('cache-control'), /no-store/);
				// The backend decides what to count, so it must see the method and the client.
				const { method: seen, agent: client } = (await visits()).at(-1);
				assert.deepEqual([seen, client], [method, agent]);
			}

			for (const path of ['/l/DOCS', '/l/..%2Ffiles']) {
				const missing = await page.goto(`${baseURL}${path}`);
				assert.equal(missing.status(), 404, path);
				await page.getByRole('heading', { name: 'Link unavailable' }).waitFor();
			}
			errors.length = 0;
		},
		{ signedIn: true }
	)
);

test('the dashboard creates, finds, edits, shows and deletes links', options, () =>
	withPage(
		async ({ page, context, errors }) => {
			await page.goto(`${baseURL}/dashboard`);
			await page
				.getByRole('navigation', { name: 'Dashboard navigation' })
				.getByRole('link', { name: 'Links' })
				.click();
			const list = page.getByRole('list', { name: 'Links' });
			const row = name => list.getByRole('listitem').filter({ hasText: name });
			await row('/l/docs').getByText('1,234 views').waitFor();
			await row('/l/Old_1').getByText('1 view ·').waitFor();

			await page.getByRole('button', { name: 'New link' }).click();
			const creating = page.getByRole('dialog', { name: 'New link' });
			const create = creating.getByRole('button', { name: 'Create link' });
			assert.equal(await create.isDisabled(), true);
			await creating.getByLabel('Destination').fill(` ${site}/new `);
			const name = creating.getByLabel('Custom name');
			await name.fill('not a name');
			await creating.getByText('Use letters, digits, hyphens and underscores.').waitFor();
			assert.equal(await create.isDisabled(), true);
			// A taken name keeps the form open with its text.
			await name.fill('docs');
			await create.click();
			await creating.getByText('This name is already taken').waitFor();
			errors.length = 0;
			await name.fill('new-link');
			await name.press('Enter');
			await creating.waitFor({ state: 'hidden' });
			await row('/l/new-link').getByText(`${site}/new`).waitFor();

			await page.getByRole('button', { name: 'Copy link new-link' }).click();
			await page.getByText('Link copied.').waitFor();
			assert.equal(await clipboard(page), `${baseURL}/l/new-link`);
			const popup = context.waitForEvent('page');
			await row('/l/new-link').getByRole('link').click();
			const opened = await popup;
			await opened.waitForURL(`${site}/new`);
			await opened.close();

			await page.getByRole('button', { name: 'Show QR code for new-link' }).click();
			const code = page.getByRole('dialog', { name: 'QR code' });
			await code.getByRole('img', { name: `QR code for ${baseURL}/l/new-link` }).waitFor();
			await code.getByRole('button', { name: 'Close' }).first().click();
			await code.waitFor({ state: 'hidden' });

			const search = page.getByRole('searchbox', { name: 'Search links' });
			await search.fill('OLD');
			await row('/l/docs').waitFor({ state: 'hidden' });
			await row('/l/Old_1').waitFor();
			assert.equal(await list.getByRole('listitem').count(), 1);
			await page.getByRole('button', { name: 'Edit Old_1' }).click();
			const editing = page.getByRole('dialog', { name: 'Edit link' });
			const save = editing.getByRole('button', { name: 'Save changes' });
			assert.equal(await save.isDisabled(), true);
			assert.equal(await editing.getByLabel('Custom name').count(), 0);
			await editing.getByLabel('Destination').fill(`${site}/changed`);
			await save.click();
			await editing.waitFor({ state: 'hidden' });
			await row('/l/Old_1').getByText(`${site}/changed`).waitFor();

			await page.getByRole('button', { name: 'Delete Old_1' }).click();
			await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
			await page.getByText('No links match your search.').waitFor();
			assert.equal((await fetch(`${baseURL}/l/Old_1`)).status, 404);
		},
		{ signedIn: true }
	)
);

test('the links page fits a phone and hides creation without the upload permission', options, () =>
	withPage(
		async ({ page, context }) => {
			await context.addCookies([{ name: 'files.session_token', value: 'fixture-read-only', url: baseURL }]);
			await page.goto(`${baseURL}/links`);
			await page.getByRole('link', { name: '/l/docs' }).waitFor();
			assert.equal(await page.getByRole('button', { name: 'New link' }).count(), 0);
			assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
		},
		{ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
	)
);

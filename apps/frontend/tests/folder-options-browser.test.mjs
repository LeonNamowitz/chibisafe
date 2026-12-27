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
		await fetch(`${fixtureURL}/__fixture`, { method: 'POST' });
		await fetch(`${fixtureURL}/__fixture/folder-options`, { method: 'POST' });
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...contextOptions });
		if (signedIn) await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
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
const search = page => Object.fromEntries(new URL(page.url()).searchParams);
const card = (page, name) => page.getByRole('link', { name: `Preview ${name}`, exact: true });
const counter = (page, position) => page.getByText(`${position} / 120`, { exact: true }).waitFor();
const sortBy = async (page, from, to) => {
	await page.getByRole('button', { name: `Sort files: ${from}` }).click();
	await page.getByRole('menuitemradio', { name: to }).click();
	await page.getByRole('button', { name: `Sort files: ${to}` }).waitFor();
};

test('visitors sort a share for themselves, and the viewer follows the order across pages', options, () =>
	withPage(async page => {
		await page.goto(`${baseURL}/share/viewer-oldest`);
		await page.getByRole('button', { name: 'Sort files: Oldest first' }).waitFor();
		await card(page, 'viewer-120.webp').click();
		await counter(page, 1);
		await page.keyboard.press('Escape');
		await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));

		await page.goto(`${baseURL}/share/viewer-oldest?page=2`);
		await sortBy(page, 'Oldest first', 'Newest first');
		assert.deepEqual(search(page), { sort: 'newest' });
		await card(page, 'viewer-1.webp').click();
		await counter(page, 1);
		await page.goto(`${baseURL}/share/viewer-oldest?sort=newest&file=viewer-50`);
		await counter(page, 50);
		await page.keyboard.press('ArrowRight');
		await page.getByRole('dialog', { name: 'viewer-51.webp', exact: true }).waitFor();
		assert.deepEqual(search(page), { sort: 'newest', page: '2', file: 'viewer-51' });
		await page.reload();
		await counter(page, 51);
		await page.goto(`${baseURL}/share/viewer-oldest?sort=newest&file=viewer-51`);
		await counter(page, 51);
		await page.goto(`${baseURL}/share/viewer-oldest?file=viewer-51`);
		await counter(page, 70);
		await page.goto(`${baseURL}/share/viewer-oldest?sort=newest`);
		await sortBy(page, 'Newest first', 'Oldest first');
		assert.deepEqual(search(page), {});
	})
);

test('opening a share counts one view, but paging, sorting, HEAD and preview bots do not', options, async () => {
	const path = '/api/v1/folders/public/viewer/view';
	await withPage(async page => {
		await fetch(`${baseURL}/share/viewer`, { method: 'HEAD' });
		await fetch(`${baseURL}/share/viewer`, { headers: { 'user-agent': 'Discordbot/2.0' } });
		assert.equal((await received('POST', path)).length, 0);
		await page.goto(`${baseURL}/share/viewer`);
		await card(page, 'viewer-1.webp').waitFor();
		await sortBy(page, 'Newest first', 'Oldest first');
		await page.getByRole('button', { name: 'Next', exact: true }).first().click();
		await card(page, 'viewer-70.webp').waitFor();
		assert.equal((await received('POST', path)).length, 1);
		await page.reload();
		await card(page, 'viewer-70.webp').waitFor();
		await page.waitForLoadState('networkidle');
		assert.equal((await received('POST', path)).length, 2);
	});
	await withPage(
		async page => {
			await page.goto(`${baseURL}/share/viewer`);
			await page.getByRole('heading', { name: 'Viewer album' }).waitFor();
			await page.waitForLoadState('networkidle');
			assert.equal((await received('POST', path)).length, 0);
		},
		{ userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }
	);
});

test('a folder opens in its own order, and its settings change that order', options, () =>
	withPage(
		async page => {
			await page.goto(`${baseURL}/folders/album`);
			await page.getByRole('button', { name: 'Sort files: Oldest first' }).waitFor();
			await sortBy(page, 'Oldest first', 'Newest first');
			assert.deepEqual(search(page), { sort: 'newest' });
			await sortBy(page, 'Newest first', 'Oldest first');
			assert.deepEqual(search(page), {});
			const sorts = (await received('POST', '/api/v1/search')).map(({ body }) => body.sort);
			assert.equal(sorts[0], undefined);
			assert.ok(sorts.includes('newest'));

			await page.getByRole('button', { name: 'Settings', exact: true }).last().click();
			const dialog = page.getByRole('dialog', { name: 'Folder Settings' });
			await dialog.getByRole('button', { name: /Use default.*Sort order/ }).click();
			await page.getByRole('option', { name: 'Largest first' }).click();
			await dialog.getByRole('button', { name: 'Save', exact: true }).click();
			await page.getByRole('button', { name: 'Sort files: Largest first' }).waitFor();
			assert.deepEqual(search(page), {});
			const [saved] = await received('PATCH', '/api/v1/folders/album');
			assert.equal(saved.body.sortOrder, 'largest');
		},
		{ signedIn: true }
	)
);

test('the owner switches a link off and on without touching its expiry, and sees its views', options, () =>
	withPage(
		async page => {
			await page.goto(`${baseURL}/folders/album`);
			await page.getByRole('button', { name: 'Settings', exact: true }).last().click();
			await page.getByRole('button', { name: 'Sharing and collaborators' }).click();
			const dialog = page.getByRole('dialog', { name: 'Sharing and collaborators' });
			await dialog.getByText(/^Expires .* · 7 views$/).waitFor();
			const toggle = dialog.getByRole('switch', { name: 'Link album-link' });
			assert.equal(await toggle.isChecked(), true);
			await dialog.getByText('On', { exact: true }).click();
			await dialog.getByText(/^Off · Expires .* · 7 views$/).waitFor();
			assert.equal(await toggle.isChecked(), false);
			await dialog.getByText('Off', { exact: true }).click();
			await dialog.getByText(/^Expires .* · 7 views$/).waitFor();
			assert.deepEqual(
				(await received('PATCH', '/api/v1/folders/album/share/album-share')).map(({ body }) => body),
				[{ enabled: false }, { enabled: true }]
			);
		},
		{ signedIn: true }
	)
);

test('the owner renames a link', options, () =>
	withPage(
		async page => {
			await page.goto(`${baseURL}/folders/album`);
			await page.getByRole('button', { name: 'Settings', exact: true }).last().click();
			await page.getByRole('button', { name: 'Sharing and collaborators' }).click();
			const dialog = page.getByRole('dialog', { name: 'Sharing and collaborators' });
			await dialog.getByRole('button', { name: 'Edit link' }).click();
			const name = dialog.getByLabel('Name in the link');
			const save = dialog.getByRole('button', { name: 'Save link' });
			assert.equal(await name.inputValue(), 'album-link');
			await name.fill('not/allowed');
			assert.equal(await save.isDisabled(), true);
			await name.fill('summer-2026');
			await save.click();
			await dialog.getByRole('link', { name: 'summer-2026' }).waitFor();
			const { body } = (await received('PATCH', '/api/v1/folders/album/share/album-share')).at(-1);
			assert.equal(body.identifier, 'summer-2026');
		},
		{ signedIn: true }
	)
);

test('the fork settings have their own section and are saved', options, () =>
	withPage(
		async page => {
			await fetch(`${fixtureURL}/__fixture?siteName=Fork`, { method: 'POST' });
			await page.goto(`${baseURL}/dashboard?admin=settings`);
			await page.getByRole('heading', { name: 'Fork', exact: true }).waitFor();
			await page.getByRole('button', { name: /Default folder sort order/ }).click();
			await page.getByRole('option', { name: 'Name A–Z' }).click();
			await page.getByRole('button', { name: 'Save changes' }).click();
			await page.getByText('Settings saved.').waitFor();
			const { body } = (await received('PATCH', '/api/v1/settings')).at(-1);
			assert.deepEqual(body.defaultFolderSort, { value: 'name-asc' });
			assert.deepEqual(body.addDuplicatesToFolder, { value: true });
		},
		{ signedIn: true }
	)
);

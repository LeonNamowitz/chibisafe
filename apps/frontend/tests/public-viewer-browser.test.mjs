import assert from 'node:assert/strict';
import { test } from 'node:test';

// Run only against the isolated navigation fixture and a production frontend.
const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const fixtureURL = process.env.NAVIGATION_FIXTURE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;
const options = { skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 60_000 };

async function withPage(run, contextOptions = {}, signedIn = false) {
	const { chromium } = await import(playwrightModule);
	const browser = await chromium.launch();
	try {
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...contextOptions });
		if (signedIn) await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
		const page = await context.newPage();
		page.setDefaultTimeout(10_000);
		const errors = [];
		const requests = [];
		page.on('pageerror', error => errors.push(error.message));
		page.on('request', request => {
			const url = new URL(request.url());
			requests.push(`${url.pathname}${url.search}`);
		});
		await run({ page, context, requests });
		assert.deepEqual(errors, []);
		// Anonymous visitors have no access to the account download endpoint.
		assert.deepEqual(
			requests.filter(path => path.startsWith('/api/v1/files')),
			[]
		);
	} finally {
		await browser.close();
	}
}

const card = (page, name) => page.getByRole('link', { name: `Preview ${name}`, exact: true });
const viewer = (page, name) => page.getByRole('dialog', { name, exact: true });
const counter = (page, position) => page.getByText(`${position} / 120`, { exact: true }).waitFor();
const search = page => Object.fromEntries(new URL(page.url()).searchParams);
const closed = page => page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
const focused = (page, uuid) =>
	page.waitForFunction(value => {
		const bounds = document.activeElement?.getBoundingClientRect();
		return (
			document.activeElement?.getAttribute('data-public-file') === value &&
			bounds.top >= 0 &&
			bounds.bottom <= window.innerHeight
		);
	}, uuid);

for (const signedIn of [false, true])
	test(`keyboard navigation crosses pages and Back closes the viewer (signed in: ${signedIn})`, options, () =>
		withPage(
			async ({ page, requests }) => {
				await page.goto(`${baseURL}/share/viewer`);
				await card(page, 'viewer-1.webp').click();
				await viewer(page, 'viewer-1.webp').waitFor();
				assert.equal(await page.getByRole('dialog').count(), 1);
				await counter(page, 1);
				assert.deepEqual(search(page), { file: 'viewer-1' });
				assert.equal(await page.getByRole('button', { name: 'Previous file' }).isDisabled(), true);
				for (const name of ['Delete file', 'Regenerate thumbnail', 'Quarantine file', 'Show file information'])
					assert.equal(await page.getByRole('button', { name }).count(), 0);
				await page.waitForFunction(() =>
					performance.getEntriesByType('resource').some(({ name }) => name.endsWith('/viewer-2.webp'))
				);

				for (let position = 2; position <= 51; position++) {
					await page.keyboard.press('ArrowRight');
					await counter(page, position);
				}
				await viewer(page, 'viewer-51.webp').waitFor();
				assert.deepEqual(search(page), { page: '2', file: 'viewer-51' });
				await page.keyboard.press('ArrowLeft');
				await counter(page, 50);
				assert.deepEqual(search(page), { file: 'viewer-50' });
				await page.keyboard.press('ArrowRight');
				await counter(page, 51);
				assert.ok(
					requests.filter(path => path.startsWith('/_serverFn')).length < 10,
					'Steps reload the folder'
				);

				// Back leaves the viewer in one step and stays with the file viewed last.
				await page.goBack();
				await closed(page);
				await focused(page, 'viewer-uuid-51');
				assert.deepEqual(search(page), { page: '2' });
			},
			{},
			signedIn
		)
	);

test('Escape and the close button return focus to the last viewed file', options, () =>
	withPage(async ({ page }) => {
		await page.goto(`${baseURL}/share/viewer`);
		await card(page, 'viewer-1.webp').click();
		await counter(page, 1);
		// Jump far enough that the masonry must render and scroll to the card.
		for (let position = 2; position <= 45; position++) {
			await page.keyboard.press('ArrowRight');
			await counter(page, position);
		}
		await page.keyboard.press('Escape');
		await closed(page);
		await focused(page, 'viewer-uuid-45');
		assert.deepEqual(search(page), {});
		await page.keyboard.press('Enter');
		await counter(page, 45);
		await page.getByRole('button', { name: 'Close preview' }).click();
		await closed(page);
		await focused(page, 'viewer-uuid-45');
		assert.deepEqual(search(page), {});
	})
);

test('a file link finds its page, survives reload and copies without the page', options, () =>
	withPage(
		async ({ page }) => {
			await page.goto(`${baseURL}/share/viewer?file=viewer-75`);
			for (let visit = 0; visit < 2; visit++) {
				await viewer(page, 'viewer-75.webp').waitFor();
				await counter(page, 75);
				assert.deepEqual(search(page), { page: '2', file: 'viewer-75' });
				if (visit === 0) await page.reload();
			}
			await page.getByRole('button', { name: 'Copy link' }).click();
			await page.getByText('Link copied.').waitFor();
			assert.equal(
				await page.evaluate(() => navigator.clipboard.readText()),
				`${baseURL}/share/viewer?file=viewer-75`
			);
			const download = page.getByRole('link', { name: 'Download', exact: true });
			assert.equal(await download.getAttribute('href'), '/viewer-75.webp');
			assert.notEqual(await download.getAttribute('download'), null);
			assert.equal(
				await page.getByRole('link', { name: 'Open original' }).getAttribute('href'),
				'/viewer-75.webp'
			);
			// A linked viewer has no gallery entry behind it, so closing stays on the share.
			await page.keyboard.press('Escape');
			await closed(page);
			await focused(page, 'viewer-uuid-75');
			assert.deepEqual(search(page), { page: '2' });

			await page.goto(`${baseURL}/share/viewer?file=removed`);
			await page.getByText('This file is no longer in the shared folder.').waitFor();
			assert.deepEqual(search(page), {});
			assert.equal(await page.getByRole('dialog').count(), 0);
		},
		{ permissions: ['clipboard-read', 'clipboard-write'] }
	)
);

test('modified and middle clicks open the original in a new tab', options, () =>
	withPage(async ({ page, context }) => {
		await page.goto(`${baseURL}/share/viewer`);
		for (const click of [{ modifiers: ['ControlOrMeta'] }, { button: 'middle' }]) {
			const opened = context.waitForEvent('page');
			await card(page, 'viewer-2.webp').click(click);
			const tab = await opened;
			await tab.waitForURL('**/viewer-2.webp');
			await tab.close();
			assert.equal(await page.getByRole('dialog').count(), 0);
		}
	})
);

test('a file link in an NSFW share stays concealed until acknowledged', options, () =>
	withPage(async ({ page, requests }) => {
		await page.goto(`${baseURL}/share/viewer-nsfw?file=viewer-3`);
		const acknowledge = page.getByRole('button', { name: 'Acknowledge and show files' });
		await acknowledge.waitFor();
		await page.waitForLoadState('networkidle');
		assert.equal(await page.getByRole('dialog').count(), 0);
		assert.ok(!requests.includes('/viewer-3.webp'), 'The original loaded before acknowledgement');
		await acknowledge.click();
		await viewer(page, 'viewer-3.webp').waitFor();
		await counter(page, 3);
	})
);

test('document previews and fallbacks work without an account', options, () =>
	withPage(async ({ page }) => {
		await page.goto(`${baseURL}/share/viewer?file=notes`);
		await viewer(page, 'notes.js').waitFor();
		await page.getByText('public text preview').waitFor();
		await page.getByRole('button', { name: 'Next file' }).click();
		// The headless shell has no PDF viewer. Either result must use the public media address.
		await viewer(page, 'manual.pdf').waitFor();
		await page
			.locator('iframe[title="manual.pdf"], [role="dialog"] a[href="/manual.pdf"][download]')
			.first()
			.waitFor();
		for (const [file, reason] of [
			['broken.docx', 'This DOCX file could not be previewed.'],
			['archive.zip', null]
		]) {
			await page.getByRole('button', { name: 'Next file' }).click();
			const dialog = viewer(page, file);
			await dialog.waitFor();
			if (reason) await dialog.getByText(reason).waitFor();
			await dialog.getByRole('heading', { name: file }).waitFor();
			const hrefs = await dialog
				.getByRole('link')
				.evaluateAll(links => links.map(link => link.getAttribute('href')));
			assert.ok(hrefs.length >= 2);
			assert.ok(
				hrefs.every(href => href === `/${file}`),
				hrefs.join()
			);
			assert.equal(await dialog.getByText('IP address').count(), 0);
		}
	})
);

test('swiping changes the file on a phone and the controls fit the screen', options, () =>
	withPage(
		async ({ page, context }) => {
			await page.goto(`${baseURL}/share/viewer?file=viewer-10`);
			await counter(page, 10);
			const session = await context.newCDPSession(page);
			const image = await viewer(page, 'viewer-10.webp').getByRole('img').boundingBox();
			const y = image.y + image.height / 2;
			const swipe = async (from, to) => {
				const touch = (type, x) =>
					session.send('Input.dispatchTouchEvent', { type, touchPoints: x === null ? [] : [{ x, y }] });
				await touch('touchStart', from);
				for (let step = 1; step <= 5; step++) await touch('touchMove', from + ((to - from) * step) / 5);
				await touch('touchEnd', null);
			};
			await swipe(320, 80);
			await counter(page, 11);
			await swipe(80, 320);
			await counter(page, 10);
			// Dragging a zoomed image pans it.
			const zoomed = viewer(page, 'viewer-10.webp').getByRole('img');
			const pinch = (type, spread) =>
				session.send('Input.dispatchTouchEvent', {
					type,
					touchPoints: [
						{ x: 195 - spread, y, id: 0 },
						{ x: 195 + spread, y, id: 1 }
					]
				});
			await pinch('touchStart', 20);
			for (const spread of [40, 60, 80, 100]) await pinch('touchMove', spread);
			await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
			await page.waitForFunction(
				([element, width]) => element.getBoundingClientRect().width > width * 1.05,
				[await zoomed.elementHandle(), image.width]
			);
			await swipe(320, 80);
			await page.waitForTimeout(300);
			await counter(page, 10);
			for (const name of ['Close preview', 'Copy link', 'Previous file', 'Next file']) {
				const bounds = await page.getByRole('button', { name }).boundingBox();
				assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390, name);
				assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 844, name);
			}
		},
		{ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
	)
);

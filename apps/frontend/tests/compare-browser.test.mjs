import assert from 'node:assert/strict';
import { test } from 'node:test';

// Run only against the isolated navigation fixture and a production frontend.
const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const fixtureURL = process.env.NAVIGATION_FIXTURE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;
const options = { skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 60_000 };
const RED = [200, 0, 0];
const GREEN = [0, 200, 0];

async function withPage(run, contextOptions = {}) {
	const { chromium } = await import(playwrightModule);
	const browser = await chromium.launch();
	try {
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...contextOptions });
		const page = await context.newPage();
		page.setDefaultTimeout(10_000);
		const errors = [];
		page.on('pageerror', error => errors.push(error.message));
		await run({ page, context });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
}

const stage = page => page.getByRole('group', { name: 'Image comparison' });
const divider = page => page.getByRole('slider', { name: 'Comparison divider' });
const zoom = page => page.getByLabel('Zoom', { exact: true }).textContent();
const search = page => Object.fromEntries(new URL(page.url()).searchParams);
const mode = (page, value) => page.locator(`[data-mode="${value}"]`).waitFor();

async function open(page, a = 'compare-red.png', b = 'compare-green.png', query = '') {
	await page.goto(`${baseURL}/compare/${a}/${b}${query}`);
	await stage(page).getByRole('img').first().waitFor();
	await page.getByText('Loading images…').waitFor({ state: 'hidden' });
}

/** Read one screen pixel by decoding a screenshot in a blank page. */
async function pixel(page, x, y) {
	const shot = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } });
	const reader = await page.context().newPage();
	try {
		return await reader.evaluate(
			async source => {
				const image = new Image();
				image.src = source;
				await image.decode();
				const canvas = document.createElement('canvas');
				const context = canvas.getContext('2d');
				context.drawImage(image, 0, 0);
				return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
			},
			`data:image/png;base64,${shot.toString('base64')}`
		);
	} finally {
		await reader.close();
	}
}
/** The colour at a fraction of the stage. */
async function colour(page, x, y = 0.3) {
	const bounds = await stage(page).boundingBox();
	return pixel(page, bounds.x + bounds.width * x, bounds.y + bounds.height * y);
}
function near(actual, expected, message) {
	assert.ok(
		actual.every((value, index) => Math.abs(value - expected[index]) <= 4),
		`${message ?? 'colour'}: ${actual} is not ${expected}`
	);
}

test('all five modes draw both images and keep the zoom', options, () =>
	withPage(async ({ page }) => {
		await open(page);
		near(await colour(page, 0.4), RED, 'slider A');
		near(await colour(page, 0.6), GREEN, 'slider B');

		const bounds = await stage(page).boundingBox();
		await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
		await page.mouse.wheel(0, -500);
		await page.waitForFunction(() => document.querySelector('output[aria-label="Zoom"]').textContent !== '75%');
		const zoomed = await zoom(page);

		await page.keyboard.press('2');
		await mode(page, 'side');
		assert.deepEqual(search(page), { mode: 'side' });
		assert.equal(await zoom(page), zoomed);
		near(await colour(page, 0.25), RED, 'side A');
		near(await colour(page, 0.75), GREEN, 'side B');
		const boxes = async () =>
			Promise.all([0, 1].map(index => stage(page).getByRole('img').nth(index).boundingBox()));
		const before = await boxes();
		await page.mouse.move(bounds.x + 200, bounds.y + 200);
		await page.mouse.down();
		await page.mouse.move(bounds.x + 260, bounds.y + 230, { steps: 3 });
		await page.mouse.up();
		const after = await boxes();
		for (const index of [0, 1]) {
			assert.ok(Math.abs(after[index].x - before[index].x - 60) < 1, `pane ${index} pans horizontally`);
			assert.ok(Math.abs(after[index].y - before[index].y - 30) < 1, `pane ${index} pans vertically`);
		}

		await page.keyboard.press('3');
		await mode(page, 'overlay');
		assert.equal(await zoom(page), zoomed);
		near(await colour(page, 0.5), [100, 100, 0], 'overlay at 50%');
		await page.getByRole('slider', { name: 'B opacity' }).focus();
		await page.keyboard.press('End');
		near(await colour(page, 0.5), GREEN, 'overlay at 100%');

		await page.keyboard.press('4');
		await mode(page, 'difference');
		near(await colour(page, 0.5), [200, 200, 0], 'difference');

		await page.keyboard.press('5');
		await mode(page, 'blink');
		assert.equal(await zoom(page), zoomed);
		near(await colour(page, 0.5), RED, 'blink A');
		await page.keyboard.down('Space');
		await page.getByText('Showing B.').waitFor();
		near(await colour(page, 0.5), GREEN, 'blink B');
		await page.keyboard.up('Space');
		await page.getByText('Showing A.').waitFor();
		near(await colour(page, 0.5), RED, 'blink released');
		assert.equal(await page.evaluate(() => window.scrollY), 0);
	})
);

test('the brightness control reveals small differences', options, () =>
	withPage(async ({ page }) => {
		await open(page, 'compare-red.png', 'compare-dark.png', '?mode=difference');
		near(await colour(page, 0.5), [10, 0, 0]);
		await page.getByRole('slider', { name: 'Brightness' }).focus();
		await page.keyboard.press('End');
		near(await colour(page, 0.5), [200, 0, 0]);
	})
);

test('the divider works by keyboard and pointer in both orientations', options, () =>
	withPage(async ({ page }) => {
		await open(page);
		const value = () => divider(page).getAttribute('aria-valuenow');
		await divider(page).focus();
		await page.keyboard.press('ArrowRight');
		assert.equal(await value(), '51');
		await page.keyboard.press('Shift+ArrowLeft');
		assert.equal(await value(), '41');
		await page.keyboard.press('Home');
		assert.equal(await value(), '0');
		near(await colour(page, 0.4), GREEN);
		await page.keyboard.press('End');
		assert.equal(await value(), '100');
		near(await colour(page, 0.6), RED);

		const bounds = await stage(page).boundingBox();
		const y = bounds.y + bounds.height / 2;
		await page.mouse.move(bounds.x + bounds.width - 5, y);
		await page.mouse.down();
		await page.mouse.move(bounds.x + bounds.width * 0.25, y, { steps: 4 });
		await page.mouse.up();
		assert.equal(await value(), '25');

		await page.getByRole('button', { name: 'Vertical layout' }).click();
		await page.waitForURL(/orientation=vertical/);
		await divider(page).focus();
		await page.keyboard.press('Home');
		for (let step = 0; step < 5; step++) await page.keyboard.press('PageDown');
		assert.equal(await value(), '50');
		near(await colour(page, 0.5, 0.3), RED, 'top is A');
		near(await colour(page, 0.5, 0.7), GREEN, 'bottom is B');
		await page.reload();
		assert.equal(await divider(page).getAttribute('aria-orientation'), 'vertical');
	})
);

test('different resolutions share a box, with actual pixels, swap and zoom buttons', options, () =>
	withPage(async ({ page }) => {
		await open(page, undefined, undefined, '?mode=side');
		const size = async index => {
			const { width, height } = await stage(page).getByRole('img').nth(index).boundingBox();
			return [Math.round(width), Math.round(height)];
		};
		assert.deepEqual(await size(0), await size(1));
		await page.getByRole('region', { name: 'Image A' }).getByText('1600 × 1200').waitFor();
		await page.getByRole('region', { name: 'Image B' }).getByText('400 × 300').waitFor();
		await page
			.getByRole('region', { name: 'Image A' })
			.getByText(/\d (B|KB|KiB)/)
			.waitFor();
		assert.equal(await page.getByText('different aspect ratios').count(), 0);

		await page.getByRole('button', { name: 'Actual pixels' }).click();
		await page.waitForURL(/size=actual/);
		// Rounded sizes, so four times the small one may be two pixels off.
		assert.ok(Math.abs((await size(0))[0] - (await size(1))[0] * 4) <= 2);
		await page.getByRole('button', { name: '100%', exact: true }).click();
		assert.equal(await zoom(page), '100%');
		assert.deepEqual(await size(1), [400, 300]);
		await page.getByRole('button', { name: 'Fit', exact: true }).click();
		assert.notEqual(await zoom(page), '100%');

		await page.keyboard.press('x');
		await page.waitForURL(/\/compare\/compare-green\.png\/compare-red\.png\?/);
		await page.getByRole('region', { name: 'Image A' }).getByText('compare-green.png').waitFor();
		assert.deepEqual(search(page), { mode: 'side', size: 'actual' });
	})
);

test('different aspect ratios are aligned at the centre and never stretched', options, () =>
	withPage(async ({ page }) => {
		await open(page, 'compare-red.png', 'compare-tall.png', '?mode=overlay');
		await page.getByText('different aspect ratios').waitFor();
		const [a, b] = await Promise.all([0, 1].map(index => stage(page).getByRole('img').nth(index).boundingBox()));
		assert.ok(Math.abs(b.height / b.width - 2) < 0.01);
		assert.ok(Math.abs(a.x + a.width / 2 - b.x - b.width / 2) < 1);
		assert.ok(Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < 1);
	})
);

test('a broken image is reported and the other one still shows', options, () =>
	withPage(async ({ page }) => {
		await open(page, 'compare-red.png', 'compare-broken.png');
		await page.getByRole('alert').getByText('Image B could not be loaded').waitFor();
		await page.getByRole('region', { name: 'Image B' }).getByText('Failed to load').waitFor();
		near(await colour(page, 0.4), RED);
		await page.getByRole('button', { name: 'Try again' }).click();
		await page.getByRole('alert').getByText('Image B could not be loaded').waitFor();
	})
);

test('the page accepts only stored filenames and is not indexed', options, () =>
	withPage(async ({ page }) => {
		const external = [];
		page.on('request', request => {
			if (new URL(request.url()).origin !== new URL(baseURL).origin) external.push(request.url());
		});
		const link = encodeURIComponent('https://example.com/a.png');
		const response = await page.goto(`${baseURL}/compare/${link}/compare-red.png`);
		assert.equal(response.status(), 404);
		await page.getByRole('heading', { name: 'Nothing to compare' }).waitFor();
		assert.deepEqual(external, []);
		await open(page);
		const robots = await page.locator('meta[name="robots"]').evaluateAll(tags => tags.map(tag => tag.content));
		assert.ok(robots.length > 0 && robots.every(value => value.includes('noindex')), String(robots));
	})
);

test('pinch, pan and the controls work on a phone', options, () =>
	withPage(
		async ({ page, context }) => {
			await open(page);
			assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
			for (const button of await page.getByRole('button').all()) {
				const { x, y, width, height } = await button.boundingBox();
				assert.ok(x >= 0 && y >= 0 && x + width <= 390 && y + height <= 844);
			}
			const session = await context.newCDPSession(page);
			const bounds = await stage(page).boundingBox();
			const x = bounds.x + bounds.width / 2;
			const y = bounds.y + bounds.height * 0.25;
			const touch = (type, points) =>
				session.send('Input.dispatchTouchEvent', {
					type,
					touchPoints: points.map(([dx, dy], id) => ({ x: x + dx, y: y + dy, id }))
				});
			const before = await zoom(page);
			await touch('touchStart', [
				[-60, 0],
				[60, 0]
			]);
			for (const spread of [90, 120, 150])
				await touch('touchMove', [
					[-spread, 0],
					[spread, 0]
				]);
			await touch('touchEnd', []);
			await page.waitForFunction(
				value => document.querySelector('output[aria-label="Zoom"]').textContent !== value,
				before
			);
			assert.ok(Number.parseInt(await zoom(page)) >= Number.parseInt(before) * 2);

			const image = () => stage(page).getByRole('img').first().boundingBox();
			const start = await image();
			await touch('touchStart', [[80, 0]]);
			for (const dx of [70, 60, 50]) await touch('touchMove', [[dx, 0]]);
			await touch('touchEnd', []);
			assert.ok(Math.abs((await image()).x - start.x + 30) < 1);

			await page.getByRole('button', { name: 'Blink' }).tap();
			await mode(page, 'blink');
			assert.equal(await page.getByRole('button', { name: 'Hold to show B' }).isVisible(), true);
		},
		{ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
	)
);

test('the share viewer compares with the next image and with a marked one', options, () =>
	withPage(async ({ page, context }) => {
		const openMenu = () => page.getByRole('button', { name: 'Compare', exact: true }).click();
		const follow = async name => {
			const popup = context.waitForEvent('page');
			await page.getByRole('menuitem', { name }).click();
			const compare = await popup;
			await compare.waitForURL(/\/compare\//);
			const path = new URL(compare.url()).pathname;
			await compare.close();
			return path;
		};
		await page.goto(`${baseURL}/share/viewer?file=viewer-1`);
		await page.getByRole('dialog', { name: 'viewer-1.webp' }).waitFor();
		await openMenu();
		assert.equal(await follow('Compare with next'), '/compare/viewer-1.webp/viewer-2.webp');
		await openMenu();
		await page.getByRole('menuitem', { name: 'Mark for compare' }).click();
		await page.getByRole('menu').waitFor({ state: 'hidden' });
		for (const position of [2, 3]) {
			await page.keyboard.press('ArrowRight');
			await page.getByRole('dialog', { name: `viewer-${position}.webp` }).waitFor();
		}
		await openMenu();
		assert.equal(await follow(/^Compare with marked image/), '/compare/viewer-1.webp/viewer-3.webp');
		// A document next to the image cannot be compared.
		await page.goto(`${baseURL}/share/viewer?file=viewer-100`);
		await page.getByRole('dialog', { name: 'viewer-100.webp' }).waitFor();
		await openMenu();
		assert.equal(
			await page.getByRole('menuitem', { name: /the next file is not an image/ }).getAttribute('aria-disabled'),
			'true'
		);
	})
);

test('the selection bar compares exactly two images', options, () =>
	withPage(async ({ page, context }) => {
		await fetch(`${fixtureURL}/__fixture?count=50&thumbnailFiles=true`, { method: 'POST' });
		try {
			await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
			await page.goto(`${baseURL}/uploads?view=list`);
			await page.waitForFunction(
				() => document.querySelector('button[aria-label="Upload files"]')?.disabled === false
			);
			const bar = page.getByRole('region', { name: 'Selection actions' });
			const select = index =>
				page
					.getByRole('row')
					.filter({ has: page.getByRole('button', { name: `Preview Gallery file ${index}`, exact: true }) })
					.getByRole('checkbox')
					.locator('xpath=ancestor::label[1]')
					.click();
			const menu = async () => {
				await bar.getByRole('button', { name: 'Actions' }).click();
				return page.getByRole('menuitem', { name: /^Compare images/ });
			};
			await select(1);
			await bar.getByText('1 selected').waitFor();
			const disabled = await menu();
			assert.equal(await disabled.getAttribute('aria-disabled'), 'true');
			assert.equal(await disabled.textContent(), 'Compare images (select exactly two images)');
			await page.keyboard.press('Escape');
			await select(5);
			await bar.getByText('2 selected').waitFor();
			const enabled = await menu();
			const popup = context.waitForEvent('page');
			await enabled.click();
			const compare = await popup;
			await compare.waitForURL(/\/compare\//);
			assert.equal(new URL(compare.url()).pathname, '/compare/gallery-1.webp/gallery-5.webp');
		} finally {
			await fetch(`${fixtureURL}/__fixture`, { method: 'POST' });
		}
	})
);

test('the images fill a wide window and move with the pointer, never as a dragged file', options, () =>
	withPage(
		async ({ page }) => {
			await open(page, undefined, undefined, '?mode=side');
			const { x, y, width, height } = await stage(page).boundingBox();
			assert.deepEqual([x, y, width, height], [0, 0, 2200, 1200]);
			await page.evaluate(() => {
				window.dragged = 0;
				window.addEventListener('dragstart', event => {
					if (!event.defaultPrevented) window.dragged++;
				});
			});
			const left = async () => (await stage(page).getByRole('img').first().boundingBox()).x;
			const before = await left();
			// Selected images are what the browser would drag out of the window.
			await page.keyboard.press('Control+a');
			await page.mouse.move(500, 600);
			await page.mouse.down();
			await page.mouse.move(560, 600, { steps: 6 });
			await page.mouse.up();
			assert.equal(await page.evaluate(() => window.dragged), 0);
			assert.ok(Math.abs((await left()) - before - 60) < 1);
			await page.mouse.dblclick(500, 600);
			await page.waitForFunction(() =>
				[...document.querySelectorAll('button')].some(
					button => button.textContent === 'Fit' && button.getAttribute('aria-pressed') === 'true'
				)
			);

			const mode = page.getByRole('button', { name: 'Slider' });
			await page.keyboard.press('h');
			await mode.waitFor({ state: 'hidden' });
			await page.mouse.move(600, 500);
			assert.equal(await mode.isVisible(), false);
			await page.mouse.click(600, 500);
			await mode.waitFor();
		},
		{ viewport: { width: 2200, height: 1200 } }
	)
);

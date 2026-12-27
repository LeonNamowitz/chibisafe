import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	compareBox,
	compareHref,
	hasDifferentAspect,
	isCompareFilename,
	isVerticalLayout,
	panView,
	parseCompareSearch,
	placeView,
	sizeInBox,
	zoomView
} from './compare';

test('compare accepts only stored filenames', () => {
	for (const name of ['abc.png', 'A_b-1.JPG']) assert.equal(isCompareFilename(name), true, name);
	for (const name of [
		'',
		'abc',
		'../abc.png',
		'thumbnails/abc.webp',
		'https://example.com/abc.png',
		'//example.com',
		'a.b.png',
		'abc.png?x=1',
		'javascript:alert(1)',
		'abc.png\n'
	])
		assert.equal(isCompareFilename(name), false, name);
	assert.equal(compareHref('a.png', 'b.png'), '/compare/a.png/b.png');
});

test('compare search keeps known values and drops defaults', () => {
	assert.deepEqual(parseCompareSearch({ mode: 'blink', orientation: 'vertical', size: 'actual' }), {
		mode: 'blink',
		orientation: 'vertical',
		size: 'actual'
	});
	assert.deepEqual(parseCompareSearch({ mode: 'slider', orientation: 'x', size: 1 }), {
		mode: undefined,
		orientation: undefined,
		size: undefined
	});
});

test('images share one box without stretching', () => {
	const small = { width: 400, height: 300 };
	const large = { width: 1600, height: 1200 };
	const tall = { width: 300, height: 600 };
	assert.deepEqual(sizeInBox(small, compareBox([small, large]), false), large);
	assert.deepEqual(sizeInBox(small, compareBox([small, large]), true), small);
	const fitted = sizeInBox(tall, compareBox([tall, large]), false);
	assert.equal(fitted.width / fitted.height, 0.5);
	assert.equal(hasDifferentAspect(small, large), false);
	assert.equal(hasDifferentAspect({ width: 333, height: 250 }, large), false);
	assert.equal(hasDifferentAspect(tall, large), true);
});

test('zoom keeps the point under the cursor and pan keeps the images in reach', () => {
	const pane = { width: 800, height: 600 };
	const box = { width: 1600, height: 1200 };
	const point = { x: 100, y: -50 };
	const zoomed = zoomView('fit', 4, point, pane, box);
	assert.notEqual(zoomed, 'fit');
	const { scale, x, y } = placeView(zoomed, pane, box);
	assert.equal(scale, 2);
	// The image point started at 100 / 0.5 from the centre.
	assert.equal(x + 200 * scale, point.x);
	assert.equal(y - 100 * scale, point.y);
	assert.equal(zoomView(zoomed, 0.01, point, pane, box), 'fit');
	assert.equal(panView('fit', 0, 0, pane, box), 'fit');
	assert.deepEqual(panView('fit', 50, 50, pane, box), { scale: 0.5, x: 50, y: 50 });
	assert.deepEqual(panView({ scale: 1, x: 0, y: 0 }, 9999, -9999, pane, box), { scale: 1, x: 800, y: -600 });
});

test('side by side picks the larger layout unless one is chosen', () => {
	const stage = { width: 1920, height: 1080 };
	const landscape = { width: 3200, height: 900 };
	const portrait = { width: 900, height: 1600 };
	assert.equal(isVerticalLayout({ mode: 'side' }, stage, landscape), true);
	assert.equal(isVerticalLayout({ mode: 'side' }, stage, portrait), false);
	assert.equal(isVerticalLayout({ mode: 'side', orientation: 'horizontal' }, stage, landscape), false);
	assert.equal(isVerticalLayout({}, stage, landscape), false);
	assert.equal(isVerticalLayout({ orientation: 'vertical' }, null, portrait), true);
});

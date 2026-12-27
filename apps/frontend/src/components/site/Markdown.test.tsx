import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Markdown } from './Markdown';

const render = (content: string) => renderToStaticMarkup(<Markdown content={content} />);

test('Markdown is formatted, including tables', () => {
	const html = render('# Title\n\n**bold** [link](https://example.com)\n\n| a |\n| - |\n| b |');
	assert.match(html, /<h1>Title<\/h1>/);
	assert.match(html, /<strong>bold<\/strong> <a href="https:\/\/example\.com">link<\/a>/);
	assert.match(html, /<td>b<\/td>/);
});

test('raw HTML and script addresses never reach the page', () => {
	const html = render(
		[
			'<script>alert(1)</script>',
			'text <img src=x onerror=alert(1)> text',
			'<iframe src="https://example.com"></iframe>',
			'[a](javascript:alert(1)) [b](JaVaScRiPt:alert(1)) [c](data:text/html,x) ![d](javascript:alert(1))',
			'<javascript:alert(1)>'
		].join('\n\n')
	);
	assert.doesNotMatch(html, /<(?:script|iframe)|<img[^>]*onerror/i);
	assert.doesNotMatch(html, /(?:href|src)="(?:javascript|data):/i);
	assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

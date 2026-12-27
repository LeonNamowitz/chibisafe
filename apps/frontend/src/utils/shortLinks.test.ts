import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completeDestination, shortLinkPath } from './shortLinks';

test('addresses without a scheme become https, and nothing else changes', () => {
	for (const [value, expected] of [
		[' example.com/a?b=1 ', 'https://example.com/a?b=1'],
		['example.com:8080/a', 'https://example.com:8080/a'],
		['localhost:3000', 'https://localhost:3000'],
		['http://example.com', 'http://example.com'],
		['HTTPS://example.com', 'HTTPS://example.com'],
		['javascript:alert(1)', 'javascript:alert(1)'],
		['mailto:a@example.com', 'mailto:a@example.com'],
		['/uploads', '/uploads'],
		['', '']
	])
		assert.equal(completeDestination(value), expected);
	assert.equal(shortLinkPath('a_B-1'), '/l/a_B-1');
});

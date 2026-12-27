import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePublicFileSearch } from './publicFiles';

test('viewer links accept only stored identifiers', () => {
	assert.equal(parsePublicFileSearch('abc_DEF-123'), 'abc_DEF-123');
	assert.equal(parsePublicFileSearch(12345678), '12345678');
	for (const value of [
		undefined,
		null,
		true,
		'',
		'../secret',
		'a/b',
		'https://example.com',
		'a'.repeat(257),
		{},
		1.5
	])
		assert.equal(parsePublicFileSearch(value), undefined);
});

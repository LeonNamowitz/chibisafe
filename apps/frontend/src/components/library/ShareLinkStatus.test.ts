import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shareLinkStatus } from './ShareLinkStatus';

test('a link that is off says so and still shows its expiry', () => {
	const now = Date.parse('2026-10-02T00:00:00Z');
	const past = '2026-10-01T00:00:00Z';
	const future = '2026-10-03T00:00:00Z';
	assert.equal(shareLinkStatus({ enabled: true, expiresAt: null }, now), 'Never expires');
	assert.equal(shareLinkStatus({ enabled: false, expiresAt: null }, now), 'Off · Never expires');
	assert.match(shareLinkStatus({ enabled: true, expiresAt: past }, now), /^Expired /);
	assert.match(shareLinkStatus({ enabled: false, expiresAt: future }, now), /^Off · Expires /);
});

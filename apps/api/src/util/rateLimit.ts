import { logger } from '@/logger.ts';
import { DEFAULT_SETTINGS } from '@/schemas/settings.ts';
import { getSetting } from '@/util/settings.ts';

async function readLimit(key: 'rateLimitMax' | 'rateLimitWindowSeconds') {
	try {
		return await getSetting(key);
	} catch (error) {
		// Health checks must keep answering when the database does not.
		logger.error({ err: error }, 'Using the default rate limit');
		return DEFAULT_SETTINGS[key].value;
	}
}

/** Read for every request, so changes apply without a restart. Routes with their own limit do not use these. */
export const globalRateLimit = {
	max: async () => readLimit('rateLimitMax'),
	timeWindow: async () => (await readLimit('rateLimitWindowSeconds')) * 1_000,
};

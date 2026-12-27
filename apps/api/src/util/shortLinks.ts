import { MAX_DESTINATION_LENGTH } from '@/schemas/shortLinks.ts';
import { getSetting } from '@/util/settings.ts';

// Keep in step with PREVIEW_CRAWLERS in the frontend's utils/crawling.ts.
const previewBot =
	/discordbot|twitterbot|facebookexternalhit|facebot|slackbot|slack-imgproxy|linkedinbot|telegrambot|whatsapp/i;

export function isPreviewBot(userAgent: string | undefined) {
	return userAgent !== undefined && previewBot.test(userAgent);
}

export class InvalidDestinationError extends Error {}

// A trailing dot names the same host.
function host(url: URL) {
	return url.host.replace(/\.(?=:|$)/, '');
}

function decodePath(path: string) {
	try {
		return decodeURIComponent(path);
	} catch {
		return path;
	}
}

/** Returns the address to store, already encoded for a Location header. */
export async function parseDestination(value: string): Promise<string> {
	if (!URL.canParse(value)) throw new InvalidDestinationError('Enter a full address, such as https://example.com');
	const url = new URL(value);
	if (url.protocol !== 'http:' && url.protocol !== 'https:')
		throw new InvalidDestinationError('Only http and https addresses can be shortened');
	if (url.username || url.password)
		throw new InvalidDestinationError('Addresses cannot contain a username or password');
	if (url.href.length > MAX_DESTINATION_LENGTH) throw new InvalidDestinationError('This address is too long');

	// Ignore the scheme: a site behind TLS often answers on both. The setting still names the site if both are set.
	const sites = [process.env.PUBLIC_ORIGIN, await getSetting('siteUrl')].filter(
		(site): site is string => site !== undefined && URL.canParse(site),
	);
	if (
		sites.some((site) => host(new URL(site)) === host(url)) &&
		/^\/+(?:l|api\/+link)(?:\/|$)/i.test(decodePath(url.pathname))
	)
		throw new InvalidDestinationError('A short link cannot point to another short link on this site');
	return url.href;
}

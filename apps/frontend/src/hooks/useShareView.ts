import { publicAPIClient } from '@/lib/openAPIClient';
import { isCrawler } from '@/utils/crawling';
import { useEffect } from 'react';

const counted = new Set<string>();

/**
 * Reports an opened share page once per page load. The browser sends it, so requests for the HTML alone, such as
 * link previews and HEAD, never count. The API leaves out the owner.
 */
export function useShareView(shareIdentifier: string, opened: boolean) {
	useEffect(() => {
		if (!opened || counted.has(shareIdentifier) || isCrawler(navigator.userAgent)) return;
		counted.add(shareIdentifier);
		void publicAPIClient
			.POST('/api/v1/folders/public/{shareIdentifier}/view', { params: { path: { shareIdentifier } } })
			.catch(() => undefined);
	}, [shareIdentifier, opened]);
}

import { proxyBackend } from '@/lib/backendProxy.server';

/** Pass the backend's redirect through. The visitor's session is not needed, so it is not sent. */
export function openShortLink(request: Request, identifier: string): Promise<Response> {
	const headers = new Headers(request.headers);
	for (const name of ['cookie', 'authorization', 'origin']) headers.delete(name);
	return proxyBackend(request, `/api/link/${encodeURIComponent(identifier)}`, { headers });
}

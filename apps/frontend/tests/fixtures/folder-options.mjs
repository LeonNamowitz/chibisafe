const DAY = 86_400_000;
let folder;
let share;

function reset() {
	folder = {
		uuid: 'album',
		name: 'Sorted album',
		description: null,
		createdAt: '2026-09-29T12:00:00Z',
		updatedAt: '2026-09-29T12:00:00Z',
		filesCount: 1,
		isNSFW: false,
		isOwner: true,
		coverImage: null,
		sortOrder: null,
		effectiveSort: 'oldest'
	};
	share = {
		uuid: 'album-share',
		identifier: 'album-link',
		allowZipDownload: false,
		expiresAt: new Date(Date.now() + DAY).toISOString(),
		enabled: true,
		views: 7,
		createdAt: folder.createdAt,
		updatedAt: folder.createdAt
	};
}
reset();

/** Serves the folder `album`, its settings and one share link. Records PATCH bodies on the request entry. */
export async function serveFolderOptions(request, url, response, entry) {
	const send = value => {
		response.end(JSON.stringify(value));
		return true;
	};
	if (url.pathname === '/__fixture/folder-options') {
		reset();
		return send({});
	}
	if (!url.pathname.startsWith('/api/v1/folders/album')) return false;
	if (request.method === 'PATCH') {
		let body = '';
		for await (const chunk of request) body += chunk;
		entry.body = JSON.parse(body);
	}
	if (url.pathname === '/api/v1/folders/album') {
		if (entry.body) {
			folder = { ...folder, ...entry.body };
			folder.effectiveSort = folder.sortOrder ?? 'oldest';
		}
		return send(folder);
	}
	if (url.pathname === '/api/v1/folders/album/share') return send([share]);
	if (url.pathname === '/api/v1/folders/album/collaborators') return send([]);
	if (url.pathname === '/api/v1/folders/album/share/album-share') {
		share = { ...share, ...entry.body };
		return send(share);
	}
	return false;
}

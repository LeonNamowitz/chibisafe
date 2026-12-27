const createdAt = '2026-10-02T00:00:00.000Z';
// Playwright cannot answer a redirected request itself, so this server is the destination too.
const site = `http://127.0.0.1:${process.env.NAVIGATION_FIXTURE_PORT}/__fixture/destination`;
const seed = () => [
	{ uuid: 'link-docs', identifier: 'docs', destination: `${site}/docs?q=%C3%A4#part`, views: 1234 },
	{ uuid: 'link-old', identifier: 'Old_1', destination: `${site}/old`, views: 1 }
];
let links = seed();
let created = 0;
let visits = [];

async function readBody(request) {
	let body = '';
	for await (const chunk of request) body += chunk;
	return JSON.parse(body);
}

/** An in-memory short link API. Returns false for every other request. */
export async function serveShortLinks(request, url, response) {
	const send = (value, status = 200) => {
		response.statusCode = status;
		response.end(status === 204 ? undefined : JSON.stringify(value));
		return true;
	};
	const path = url.pathname;
	const present = link => ({ ...link, createdAt, updatedAt: createdAt });
	if (path.startsWith('/__fixture/destination/')) {
		response.setHeader('Content-Type', 'text/html');
		response.end('<link rel="icon" href="data:,"><h1>Destination</h1>');
		return true;
	}
	if (path === '/__fixture/links') {
		const seen = visits;
		if (request.method === 'POST') {
			links = seed();
			visits = [];
		}
		return send(seen);
	}
	const opened = /^\/api\/link\/([^/]+)$/.exec(path)?.[1];
	if (opened) {
		const { cookie, authorization, 'user-agent': agent } = request.headers;
		visits.push({ method: request.method, identifier: opened, agent, private: Boolean(cookie || authorization) });
		response.setHeader('Cache-Control', 'no-store');
		const link = links.find(({ identifier }) => identifier === opened);
		if (!link) return send({ message: 'Link not found' }, 404);
		response.statusCode = 302;
		response.setHeader('Location', link.destination);
		response.end();
		return true;
	}
	if (path === '/api/v1/links') {
		if (request.method === 'POST') {
			const { destination, identifier } = await readBody(request);
			if (links.some(link => link.identifier === identifier))
				return send({ message: 'This name is already taken' }, 409);
			created += 1;
			const link = {
				uuid: `created-link-${created}`,
				identifier: identifier ?? `Created${created}`,
				destination,
				views: 0
			};
			links.unshift(link);
			return send(present(link));
		}
		const query = url.searchParams.get('query')?.toLowerCase() ?? '';
		const found = links.filter(link => `${link.identifier}\n${link.destination}`.toLowerCase().includes(query));
		return send({ count: found.length, results: found.map(present) });
	}
	const uuid = /^\/api\/v1\/links\/([^/]+)$/.exec(path)?.[1];
	if (!uuid) return false;
	const link = links.find(item => item.uuid === uuid);
	if (!link) return send({ message: 'Link not found' }, 404);
	if (request.method === 'DELETE') {
		links = links.filter(item => item !== link);
		return send(null, 204);
	}
	Object.assign(link, await readBody(request));
	return send(present(link));
}

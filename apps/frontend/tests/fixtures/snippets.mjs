const createdAt = '2026-10-02T00:00:00.000Z';
const seed = () => [
	{
		uuid: 'snippet-long',
		identifier: 'LongOne',
		name: 'Long example',
		description: 'Sixty lines <script>alert(1)</script>',
		content: Array.from({ length: 60 }, (_, index) => `const value${index + 1} = ${index + 1};`).join('\n'),
		language: 'typescript',
		createdAt,
		updatedAt: createdAt
	},
	{
		uuid: 'snippet-old',
		identifier: 'Old1',
		name: 'Old report',
		description: null,
		content: '<script>window.injected = true</script>\r\nDISPLAY "HELLO".',
		language: 'cobol',
		createdAt,
		updatedAt: createdAt
	}
];
let snippets = seed();
let created = 0;

async function readBody(request) {
	let body = '';
	for await (const chunk of request) body += chunk;
	return JSON.parse(body);
}

/** An in-memory snippet API. Returns false for every other request. */
export async function serveSnippets(request, url, response) {
	const send = (value, status = 200) => {
		response.statusCode = status;
		response.end(status === 204 ? undefined : JSON.stringify(value));
		return true;
	};
	const path = url.pathname;
	if (path === '/__fixture/snippets') {
		snippets = seed();
		return send({});
	}
	const raw = /^\/api\/snippet\/([^/]+)\/raw$/.exec(path);
	const shared = /^\/api\/v1\/snippets\/public\/([^/]+)$/.exec(path);
	if (raw || shared) {
		const snippet = snippets.find(({ identifier }) => identifier === (raw ?? shared)[1]);
		if (!snippet) return send({ message: 'Snippet not found' }, 404);
		if (shared) return send({ ...snippet, uuid: undefined });
		response.setHeader('Content-Type', 'text/plain; charset=utf-8');
		response.setHeader('X-Content-Type-Options', 'nosniff');
		response.setHeader('Content-Security-Policy', 'sandbox');
		response.end(snippet.content);
		return true;
	}
	if (path === '/api/v1/snippets') {
		if (request.method === 'POST') {
			const body = await readBody(request);
			created += 1;
			const snippet = {
				uuid: `created-${created}`,
				identifier: `Created${created}`,
				...body,
				description: body.description || null,
				createdAt,
				updatedAt: createdAt
			};
			snippets.unshift(snippet);
			return send(snippet);
		}
		const query = url.searchParams.get('query')?.toLowerCase() ?? '';
		const found = snippets.filter(({ name, description }) =>
			`${name}\n${description ?? ''}`.toLowerCase().includes(query)
		);
		return send({
			count: found.length,
			results: found.map(({ content, ...snippet }) => ({ ...snippet, size: Buffer.byteLength(content) }))
		});
	}
	const uuid = /^\/api\/v1\/snippets\/([^/]+)$/.exec(path)?.[1];
	if (!uuid) return false;
	const snippet = snippets.find(item => item.uuid === uuid);
	if (!snippet) return send({ message: 'Snippet not found' }, 404);
	if (request.method === 'DELETE') {
		snippets = snippets.filter(item => item !== snippet);
		return send(null, 204);
	}
	if (request.method === 'PATCH') {
		const body = await readBody(request);
		Object.assign(snippet, body);
	}
	return send(snippet);
}

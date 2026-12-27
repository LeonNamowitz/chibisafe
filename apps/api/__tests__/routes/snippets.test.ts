import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import { eq } from 'drizzle-orm';
import fastify, { type FastifyInstance } from 'fastify';
import { fastifyZodOpenApiPlugin, serializerCompiler, validatorCompiler } from 'fastify-zod-openapi';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';

const directory = mkdtempSync(join(tmpdir(), 'files-snippets-'));
const path = '/api/v1/snippets';
type Snippet = {
	uuid: string;
	identifier: string;
	name: string;
	description: string | null;
	content: string;
	language: string;
	createdAt: string;
	updatedAt: string;
};
let app: FastifyInstance;
let db: (typeof import('@/db/db.ts'))['db'];
let snippets: (typeof import('@/db/schema/snippets.ts'))['snippets'];
let ownerId: number;
const cookies = { owner: '', other: '', admin: '', reader: '' };

beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	({ snippets } = await import('@/db/schema/snippets.ts'));
	const { users } = await import('@/db/schema/users.ts');
	const { roles } = await import('@/db/schema/roles.ts');
	const { createSession } = await import('@/services/session.ts');
	const { assignAppRoleToUser } = await import('@/services/role.ts');
	const uploader = db
		.insert(roles)
		.values({ uuid: 'uploader', name: 'uploader', can_upload_files: true })
		.returning()
		.get()!;
	const manager = db
		.insert(roles)
		.values({
			uuid: 'manager',
			name: 'manager',
			can_upload_files: true,
			can_manage_files: true,
			can_manage_users: true,
		})
		.returning()
		.get()!;
	const reader = db
		.insert(roles)
		.values({ uuid: 'reader', name: 'reader', can_upload_files: false })
		.returning()
		.get()!;
	for (const [name, role] of Object.entries({ owner: uploader, other: uploader, admin: manager, reader })) {
		const user = db.insert(users).values({ uuid: name, username: name, password: 'hash' }).returning().get()!;
		assignAppRoleToUser(user.id, role.id);
		cookies[name as keyof typeof cookies] = `${SESSION_COOKIE_NAME}=${createSession(user.id, null, null)!.token}`;
		if (name === 'owner') ownerId = user.id;
	}
	app = fastify();
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	app.setErrorHandler((error, _request, reply) => {
		const { statusCode = 500, message } = error as { statusCode?: number; message: string };
		return reply.status(statusCode).send({ message });
	});
	await app.register(cookie);
	await app.register(fastifyZodOpenApiPlugin);
	for (const route of await Promise.all([
		import('@/routes/v1/snippets.ts'),
		import('@/routes/v1/snippets/public.ts'),
		import('@/routes/v1/users/purge.ts'),
	]))
		await app.register(route.default);
	await app.ready();
});
afterAll(async () => {
	await app?.close();
	db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	delete process.env.DATABASE_FILE;
});

const request = (
	method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
	url: string,
	payload?: object,
	headers: Record<string, string> = { cookie: cookies.owner },
) => app.inject({ method, url, payload, headers });
async function create(body: object = {}, headers?: Record<string, string>) {
	const response = await request('POST', path, { name: 'Example', content: 'const a = 1;\n', ...body }, headers);
	expect(response.statusCode, response.body).toBe(200);
	return response.json<Snippet>();
}

test('owners create, list, search, edit and delete their own snippets', async () => {
	const first = await create({ name: 'Größe 100%', language: 'TypeScript', description: '' });
	expect(first).toMatchObject({ content: 'const a = 1;\n', language: 'typescript', description: null });
	expect(first.updatedAt).toBe(first.createdAt);
	const second = await create({ name: 'Deploy', description: 'Notes for größe' });
	expect(second.language).toBe('text');

	const list = await request('GET', path);
	expect(list.headers['cache-control']).toBe('private, no-store');
	expect(list.json()).toMatchObject({ count: 2, results: [{ uuid: second.uuid, size: 13 }, { uuid: first.uuid }] });
	expect(list.json().results[0]).not.toHaveProperty('content');
	const page = await request('GET', `${path}?limit=1&offset=1`);
	expect(page.json()).toMatchObject({ count: 2, results: [{ uuid: first.uuid }] });
	for (const [query, uuids] of [
		['GRÖSSE', []],
		['GRÖßE', [second.uuid, first.uuid]],
		['100%', [first.uuid]],
		['%', [first.uuid]],
		['deploy', [second.uuid]],
	] as const) {
		const found = await request('GET', `${path}?query=${encodeURIComponent(query)}`);
		expect(
			found.json<{ results: Snippet[] }>().results.map((item) => item.uuid),
			query,
		).toEqual(uuids);
	}

	const url = `${path}/${first.uuid}`;
	const edited = await request('PATCH', url, { content: 'changed', description: 'New' });
	expect(edited.json()).toMatchObject({
		identifier: first.identifier,
		name: 'Größe 100%',
		content: 'changed',
		description: 'New',
	});
	expect(Date.parse(edited.json<Snippet>().updatedAt)).toBeGreaterThanOrEqual(Date.parse(first.updatedAt));
	expect((await request('PATCH', url, { description: null })).json().description).toBeNull();
	expect((await request('GET', url)).json().content).toBe('changed');
	for (const body of [{}, { name: ' ' }, { content: '' }, { language: '<b>' }, { user_id: 1 }])
		expect((await request('PATCH', url, body)).statusCode, JSON.stringify(body)).toBe(400);
	expect((await request('DELETE', url)).statusCode).toBe(204);
	expect((await request('GET', url)).statusCode).toBe(404);
	expect((await request('DELETE', url)).statusCode).toBe(404);
	expect((await request('GET', `/api/snippet/${first.identifier}/raw`, undefined, {})).statusCode).toBe(404);
	await request('DELETE', `${path}/${second.uuid}`);
});

test('other users cannot reach a snippet by UUID, and file managers can', async () => {
	const snippet = await create();
	const url = `${path}/${snippet.uuid}`;
	const other = { cookie: cookies.other };
	const admin = { cookie: cookies.admin };
	expect((await request('GET', path, undefined, other)).json().count).toBe(0);
	expect((await request('GET', url, undefined, other)).statusCode).toBe(404);
	expect((await request('PATCH', url, { content: 'taken' }, other)).statusCode).toBe(404);
	expect((await request('DELETE', url, undefined, other)).statusCode).toBe(404);
	expect((await request('GET', url)).json().content).toBe(snippet.content);

	expect((await request('GET', path, undefined, admin)).json().count).toBe(0);
	expect((await request('GET', url, undefined, admin)).statusCode).toBe(200);
	expect((await request('PATCH', url, { name: 'Reviewed' }, admin)).json().name).toBe('Reviewed');
	expect((await request('GET', path)).json()).toMatchObject({ count: 1, results: [{ name: 'Reviewed' }] });
	expect((await request('DELETE', url, undefined, admin)).statusCode).toBe(204);
});

test('creating needs an account with the upload permission', async () => {
	const body = { name: 'Example', content: 'text' };
	expect((await request('POST', path, body, { cookie: cookies.reader })).statusCode).toBe(403);
	expect((await request('GET', path, undefined, { cookie: cookies.reader })).statusCode).toBe(200);
	for (const [method, url] of [
		['GET', path],
		['POST', path],
		['GET', `${path}/any`],
		['PATCH', `${path}/any`],
		['DELETE', `${path}/any`],
	] as const)
		expect((await request(method, url, method === 'GET' ? undefined : body, {})).statusCode, `${method} ${url}`).toBe(
			401,
		);
});

test('API keys are limited to their scope', async () => {
	const { createApiKey } = await import('@/services/apiKey.ts');
	const { users } = await import('@/db/schema/users.ts');
	const { toApiKeyPermissions } = await import('@/util/authz.ts');
	const adminId = db.select().from(users).where(eq(users.uuid, 'admin')).get()!.id;
	const key = (userId: number, scope: Parameters<typeof toApiKeyPermissions>[0]) =>
		({
			'x-api-key': createApiKey(userId, { name: 'Test', permissions: JSON.stringify(toApiKeyPermissions(scope)) })
				.plainText,
		}) as Record<string, string>;
	const body = { name: 'From a key', content: 'text' };
	expect((await request('POST', path, body, key(ownerId, ['canCreateFolders']))).statusCode).toBe(403);
	const snippet = await create(body, key(ownerId, ['canUploadFiles']));
	const url = `${path}/${snippet.uuid}`;
	// The manager's key reaches other people's snippets only with the matching scope.
	expect((await request('GET', url, undefined, key(adminId, ['canUploadFiles']))).statusCode).toBe(404);
	expect((await request('DELETE', url, undefined, key(adminId, ['canUploadFiles']))).statusCode).toBe(404);
	expect((await request('GET', url, undefined, key(adminId, ['canManageFiles']))).statusCode).toBe(200);
	expect((await request('DELETE', url, undefined, key(ownerId, ['canUploadFiles']))).statusCode).toBe(204);
});

test('anyone with the link can read a snippet and a script stays inert text', async () => {
	const content = '<script>alert(document.cookie)</script>\r\n\u00e4 \u{1f600}';
	const { uuid, identifier } = await create({ name: '<b>Name</b>', content, language: 'html' });
	const shared = await request('GET', `${path}/public/${identifier}`, undefined, {});
	expect(shared.statusCode, shared.body).toBe(200);
	expect(Object.keys(shared.json()).sort()).toEqual(
		['content', 'createdAt', 'description', 'identifier', 'language', 'name', 'updatedAt'].sort(),
	);
	expect(shared.json().content).toBe(content);
	expect(shared.body).not.toContain(uuid);

	const raw = await request('GET', `/api/snippet/${identifier}/raw`, undefined, {});
	expect(raw.statusCode).toBe(200);
	expect(raw.body).toBe(content);
	expect(raw.headers['content-type']).toBe('text/plain; charset=utf-8');
	expect(raw.headers['x-content-type-options']).toBe('nosniff');
	expect(raw.headers['content-security-policy']).toBe('sandbox');

	// A changed letter case must not find the same snippet.
	db.insert(snippets).values({ uuid: 'case', identifier: 'AbCdEf', name: 'Case', content: 'case' }).run();
	expect((await request('GET', '/api/snippet/AbCdEf/raw', undefined, {})).body).toBe('case');
	for (const url of ['/api/snippet/abcdef/raw', `${path}/public/abcdef`, `${path}/public/${uuid}`])
		expect((await request('GET', url, undefined, {})).statusCode, url).toBe(404);
});

test('the size limit counts bytes and explains itself', async () => {
	const { MAX_SNIPPET_BYTES } = await import('@/schemas/snippets.ts');
	// Every line break takes two bytes in JSON, so this request is larger than Fastify's default limit.
	const largest = await create({ content: '\n'.repeat(MAX_SNIPPET_BYTES) });
	for (const content of ['a'.repeat(MAX_SNIPPET_BYTES + 1), 'ä'.repeat(MAX_SNIPPET_BYTES / 2 + 1)]) {
		for (const response of [
			await request('POST', path, { name: 'Large', content }),
			await request('PATCH', `${path}/${largest.uuid}`, { content }),
		]) {
			expect(response.statusCode).toBe(413);
			expect(response.json().message).toContain('512 KiB');
		}
	}
	expect((await request('PATCH', `${path}/${largest.uuid}`, { content: 'small' })).statusCode).toBe(200);
});

test('purging a user removes their snippets only', async () => {
	await create();
	const kept = await create({}, { cookie: cookies.other });
	const purge = await request('POST', '/api/v1/users/owner/purge', undefined, { cookie: cookies.admin });
	expect(purge.statusCode, purge.body).toBe(204);
	expect((await request('GET', path)).json().count).toBe(0);
	expect((await request('GET', `/api/snippet/${kept.identifier}/raw`, undefined, {})).statusCode).toBe(200);
});

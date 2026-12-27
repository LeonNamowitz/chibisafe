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

const directory = mkdtempSync(join(tmpdir(), 'files-links-'));
const path = '/api/v1/links';
const target = 'https://example.com/page?q=1#part';
type Link = {
	uuid: string;
	identifier: string;
	destination: string;
	views: number;
	createdAt: string;
	updatedAt: string;
};
let app: FastifyInstance;
let db: (typeof import('@/db/db.ts'))['db'];
let shortLinks: (typeof import('@/db/schema/shortLinks.ts'))['shortLinks'];
let ownerId: number;
const cookies = { owner: '', other: '', admin: '', reader: '' };

beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	process.env.PUBLIC_ORIGIN = 'https://files.example';
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	({ shortLinks } = await import('@/db/schema/shortLinks.ts'));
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
		import('@/routes/v1/links.ts'),
		import('@/routes/v1/links/public.ts'),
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
	delete process.env.PUBLIC_ORIGIN;
});

const request = (
	method: 'GET' | 'HEAD' | 'POST' | 'PATCH' | 'DELETE',
	url: string,
	payload?: object,
	headers: Record<string, string> = { cookie: cookies.owner },
) => app.inject({ method, url, payload, headers });
async function create(body: object = {}, headers?: Record<string, string>) {
	const response = await request('POST', path, { destination: target, ...body }, headers);
	expect(response.statusCode, response.body).toBe(200);
	return response.json<Link>();
}
const visit = (identifier: string, method: 'GET' | 'HEAD' = 'GET', headers: Record<string, string> = {}) =>
	request(method, `/api/link/${identifier}`, undefined, headers);
const views = (uuid: string) => db.select().from(shortLinks).where(eq(shortLinks.uuid, uuid)).get()!.views;

test('owners create, list, search, edit and delete their own links', async () => {
	const first = await create({ identifier: 'Docs_1-a' });
	expect(first).toMatchObject({ identifier: 'Docs_1-a', destination: target, views: 0 });
	const second = await create({ destination: 'https://example.org/Größe' });
	expect(second.identifier).toMatch(/^[A-Za-z0-9_-]{6,}$/);
	// Stored in the form that a Location header can carry.
	expect(second.destination).toBe('https://example.org/Gr%C3%B6%C3%9Fe');

	const list = await request('GET', path);
	expect(list.headers['cache-control']).toBe('private, no-store');
	expect(list.json()).toMatchObject({ count: 2, results: [{ uuid: second.uuid }, { uuid: first.uuid }] });
	expect((await request('GET', `${path}?limit=1&offset=1`)).json()).toMatchObject({
		count: 2,
		results: [{ uuid: first.uuid }],
	});
	for (const [query, uuid] of [
		['docs_', first.uuid],
		['EXAMPLE.ORG', second.uuid],
	])
		expect((await request('GET', `${path}?query=${query}`)).json(), query).toMatchObject({
			count: 1,
			results: [{ uuid }],
		});

	const url = `${path}/${first.uuid}`;
	const edited = await request('PATCH', url, { destination: 'http://example.net' });
	expect(edited.json()).toMatchObject({ identifier: 'Docs_1-a', destination: 'http://example.net/' });
	expect((await visit('Docs_1-a')).headers.location).toBe('http://example.net/');
	for (const body of [{}, { destination: '' }, { destination: target, identifier: 'other' }])
		expect((await request('PATCH', url, body)).statusCode, JSON.stringify(body)).toBe(400);
	expect((await request('DELETE', url)).statusCode).toBe(204);
	expect((await request('DELETE', url)).statusCode).toBe(404);
	expect((await visit('Docs_1-a')).statusCode).toBe(404);
	await request('DELETE', `${path}/${second.uuid}`);
});

test('only plain web addresses outside /l/ are accepted, when creating and when editing', async () => {
	const { uuid } = await create();
	for (const destination of [
		'javascript:alert(1)',
		' JavaScript:alert(1)',
		'java\nscript:alert(1)',
		'data:text/html,<script>alert(1)</script>',
		'file:///etc/passwd',
		'ftp://example.com/',
		'example.com',
		'/uploads',
		'//example.com',
		'https://',
		'https://user:pass@example.com/',
		'https://user@example.com/',
		`https://example.com/${'a'.repeat(4_100)}`,
		`https://example.com/${'ä'.repeat(1_000)}`,
		// This site, however it is written.
		'https://files.example/l/abc',
		'http://files.example/l/abc',
		'https://FILES.example.:443//l/abc?x=1',
		'https://files.example/a/../l/abc',
		'https://files.example/%6C/abc',
		'https://files.example/api/link/abc',
		'http://localhost:3001/l/abc',
	]) {
		expect((await request('POST', path, { destination })).statusCode, destination).toBe(400);
		expect((await request('PATCH', `${path}/${uuid}`, { destination })).statusCode, destination).toBe(400);
	}
	expect((await visit((await create()).identifier)).headers.location).toBe(target);
	for (const destination of [
		'https://files.example/share/abc',
		'https://files.example/library',
		'https://other.example/l/abc',
		'https://files.example.org/l/abc',
	])
		expect((await create({ destination })).destination).toBe(destination);
	db.delete(shortLinks).run();
});

test('a taken name is refused instead of replaced', async () => {
	const { uuid } = await create({ identifier: 'taken' });
	const conflict = await request('POST', path, { destination: 'https://example.org/', identifier: 'taken' });
	expect(conflict.statusCode).toBe(409);
	expect(conflict.json().message).toBe('This name is already taken');
	expect((await request('GET', path)).json()).toMatchObject({ count: 1, results: [{ uuid, destination: target }] });
	for (const identifier of ['', 'a b', 'a/b', 'ä', 'a.b', 'a'.repeat(65)])
		expect((await request('POST', path, { destination: target, identifier })).statusCode, identifier).toBe(400);
	await create({ identifier: 'a'.repeat(64) });
	// Names differ by letter case.
	expect((await visit('TAKEN')).statusCode).toBe(404);
	db.delete(shortLinks).run();
});

test('visits redirect without caching and only people opening the link are counted', async () => {
	const { uuid, identifier, updatedAt } = await create();
	const opened = await visit(identifier);
	expect(opened.statusCode).toBe(302);
	expect(opened.headers).toMatchObject({ location: target, 'cache-control': 'no-store' });
	await Promise.all(Array.from({ length: 5 }, () => visit(identifier, 'GET', { 'user-agent': 'Mozilla/5.0' })));
	expect(views(uuid)).toBe(6);
	expect((await visit(identifier, 'HEAD')).statusCode).toBe(302);
	const { PREVIEW_CRAWLERS } = await import('../../../frontend/src/utils/crawling.ts');
	for (const agent of PREVIEW_CRAWLERS)
		expect((await visit(identifier, 'GET', { 'user-agent': `${agent}/1.0` })).headers.location, agent).toBe(target);
	expect(views(uuid)).toBe(6);
	expect((await request('GET', path)).json().results[0]).toMatchObject({ views: 6, updatedAt });
	await request('PATCH', `${path}/${uuid}`, { destination: 'https://example.org/' });
	expect(views(uuid)).toBe(6);
	await request('DELETE', `${path}/${uuid}`);
});

test('only the owner and file managers can change a link', async () => {
	const link = await create();
	const url = `${path}/${link.uuid}`;
	const body = { destination: 'https://example.org/' };
	const other = { cookie: cookies.other };
	const admin = { cookie: cookies.admin };
	expect((await request('GET', path, undefined, other)).json().count).toBe(0);
	expect((await request('PATCH', url, body, other)).statusCode).toBe(404);
	expect((await request('DELETE', url, undefined, other)).statusCode).toBe(404);
	expect((await request('PATCH', url, body, admin)).statusCode).toBe(200);
	expect((await request('DELETE', url, undefined, admin)).statusCode).toBe(204);
	expect((await request('POST', path, body, { cookie: cookies.reader })).statusCode).toBe(403);
	for (const [method, target] of [
		['GET', path],
		['POST', path],
		['PATCH', url],
		['DELETE', url],
	] as const)
		expect((await request(method, target, method === 'GET' ? undefined : body, {})).statusCode, method).toBe(401);
});

test('API keys are limited to their scope', async () => {
	const { createApiKey } = await import('@/services/apiKey.ts');
	const { toApiKeyPermissions } = await import('@/util/authz.ts');
	const key = (scope: Parameters<typeof toApiKeyPermissions>[0]) =>
		({
			'x-api-key': createApiKey(ownerId, { name: 'Test', permissions: JSON.stringify(toApiKeyPermissions(scope)) })
				.plainText,
		}) as Record<string, string>;
	expect((await request('POST', path, { destination: target }, key(['canCreateFolders']))).statusCode).toBe(403);
	await create({}, key(['canUploadFiles']));
});

test('purging a user removes their links only', async () => {
	const kept = await create({}, { cookie: cookies.other });
	const purge = await request('POST', '/api/v1/users/owner/purge', undefined, { cookie: cookies.admin });
	expect(purge.statusCode, purge.body).toBe(204);
	expect(
		db
			.select()
			.from(shortLinks)
			.all()
			.map((link) => link.uuid),
	).toEqual([kept.uuid]);
});

import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
	CompleteMultipartUploadCommand,
	CreateMultipartUploadCommand,
	GetObjectCommand,
	ListPartsCommand,
	S3Client,
} from '@aws-sdk/client-s3';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { execa } from 'execa';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';

const directory = mkdtempSync(join(tmpdir(), 'fork-site-settings-'));
let app: Awaited<ReturnType<(typeof import('@/app.ts'))['buildApp']>>;
let db: (typeof import('@/db/db.ts'))['db'];
let files: typeof import('@/db/schema/files.ts');
let folders: typeof import('@/db/schema/folders.ts');
let auditLogs: (typeof import('@/db/schema/auditLogs.ts'))['auditLogs'];
let users: (typeof import('@/db/schema/users.ts'))['users'];
let adminId: number;
let adminCookie: string;
let memberCookie: string;

beforeAll(async () => {
	vi.stubEnv('DATABASE_FILE', join(directory, 'test.db'));
	vi.stubEnv('API_CACHE_BACKEND', 'memory');
	vi.stubEnv('UPLOAD_STORAGE', 'local');
	vi.stubEnv('TRUST_PROXY', 'loopback');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	files = await import('@/db/schema/files.ts');
	folders = await import('@/db/schema/folders.ts');
	({ auditLogs } = await import('@/db/schema/auditLogs.ts'));
	({ users } = await import('@/db/schema/users.ts'));
	const { createSession } = await import('@/services/session.ts');
	const { ensureAdminAppRole, assignAppRoleToUser } = await import('@/services/role.ts');
	const cookies = [];
	for (const username of ['admin', 'member']) {
		const user = db.insert(users).values({ uuid: username, username, password: 'unused' }).returning().get()!;
		if (username === 'admin') {
			adminId = user.id;
			assignAppRoleToUser(user.id, (await ensureAdminAppRole()).id);
		}
		cookies.push(`${SESSION_COOKIE_NAME}=${createSession(user.id, null, null).token}`);
	}
	[adminCookie, memberCookie] = cookies as [string, string];
	for (const folder of ['tmp', 'thumbnails', 'quarantine']) mkdirSync(`../../uploads/${folder}`, { recursive: true });
	app = await (await import('@/app.ts')).buildApp();
	await app.ready();
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
	for (const file of db.select().from(files.files).all()) {
		rmSync(`../../uploads/${file.filename}`, { force: true });
		for (const extension of ['webp', 'webm'])
			rmSync(`../../uploads/thumbnails/${file.identifier}.${extension}`, { force: true });
	}
	for (const path of copies) rmSync(path, { force: true });
	for (const session of db.select({ uuid: files.uploadSessions.uuid }).from(files.uploadSessions).all())
		rmSync(`../../uploads/chunks/${session.uuid}`, { recursive: true, force: true });
	await app?.close();
	db?.$client.close();
	vi.unstubAllEnvs();
	rmSync(directory, { recursive: true, force: true });
});

const request = (
	method: 'GET' | 'PATCH' | 'POST',
	url: string,
	payload?: object,
	cookie = adminCookie,
	headers: Record<string, string> = {},
) =>
	app.inject({ method, url, ...(payload ? { payload } : {}), headers: { ...(cookie ? { cookie } : {}), ...headers } });

async function patchSettings(values: Record<string, unknown>) {
	const payload = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value }]));
	const response = await request('PATCH', '/api/v1/settings', payload);
	expect(response.statusCode, response.body).toBe(204);
}

const multipart = (contents: readonly (readonly [string, Buffer | string])[]) =>
	Buffer.concat([
		...contents.flatMap(([filename, content]) => [
			Buffer.from(
				`--fork\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
			),
			Buffer.from(content),
			Buffer.from('\r\n'),
		]),
		Buffer.from('--fork--\r\n'),
	]);
const multipartHeaders = () => ({ cookie: adminCookie, 'content-type': 'multipart/form-data; boundary=fork' });

async function upload(filename: string, content: Buffer | string) {
	const response = await app.inject({
		method: 'POST',
		url: '/api/v1/upload',
		headers: multipartHeaders(),
		payload: multipart([[filename, content]]),
	});
	expect(response.statusCode, response.body).toBe(201);
	return db.select().from(files.files).where(eq(files.files.uuid, response.json().uuid)).get()!;
}

/** Uploads go to a folder below the working directory, media is read from the repository. They differ in a full run. */
const copies: string[] = [];
function readMedia(path: string, url = `/api/media/${path}`) {
	const target = fileURLToPath(new URL(`../../../../uploads/${path}`, import.meta.url));
	if (resolve('../../uploads', path) !== target && !copies.includes(target)) {
		mkdirSync(dirname(target), { recursive: true });
		copyFileSync(`../../uploads/${path}`, target);
		copies.push(target);
	}
	return request('GET', url, undefined, '');
}

const latest = () => db.select().from(files.files).orderBy(desc(files.files.id)).limit(1).get()!;

async function session(filename: string, content: string, send: (sessionUuid: string) => Promise<unknown>) {
	const created = await request('POST', '/api/v1/upload-sessions', {
		filename,
		totalSize: content.length,
		chunkSize: content.length,
	});
	const { sessionUuid } = created.json();
	await send(sessionUuid);
	await vi.waitFor(() =>
		expect(db.select().from(files.uploadSessions).where(eq(files.uploadSessions.uuid, sessionUuid)).get()?.status).toBe(
			'completed',
		),
	);
	return latest();
}

test('every upload path names new files after the original when the setting is on', async () => {
	const before = await upload('Before the change.txt', 'before the change');
	expect(before.identifier).toMatch(/^[A-Za-z0-9_-]{26}$/);
	expect(before.filename).toBe(`${before.identifier}.txt`);

	await patchSettings({ includeOriginalFilename: true });
	const expectName = (file: { identifier: string; filename: string }, slug: string) => {
		expect(file.identifier).toMatch(new RegExp(`^${slug}-[A-Za-z0-9_-]{26}$`));
		expect(file.filename).toBe(`${file.identifier}.txt`);
	};
	const single = await upload('Grüße aus Köln.txt', 'single upload');
	expectName(single, 'Gruesse_aus_Koeln');
	expect((await readMedia(single.filename)).body).toBe('single upload');
	expect((await upload('🎉🎉.txt', 'emoji upload')).identifier).toMatch(/^[A-Za-z0-9_-]{26}$/);

	const bulk = await app.inject({
		method: 'POST',
		url: '/api/v1/bulk-upload',
		headers: multipartHeaders(),
		payload: multipart([['Bulk file.txt', 'bulk upload']]),
	});
	expect(bulk.statusCode, bulk.body).toBeLessThan(300);
	expectName(latest(), 'Bulk_file');

	expectName(
		await session('Chunked file.txt', 'chunked upload', async (sessionUuid) => {
			const response = await app.inject({
				method: 'PUT',
				url: `/api/v1/upload-sessions/${sessionUuid}/chunks/0`,
				headers: multipartHeaders(),
				payload: multipart([['chunk', 'chunked upload']]),
			});
			expect(response.statusCode, response.body).toBe(204);
		}),
		'Chunked_file',
	);

	const { patchUploadStorageSettings } = await import('@/util/uploadStorageSettings.ts');
	const credentials = { accessKeyId: 'test-key', secretAccessKey: 'test-secret' };
	patchUploadStorageSettings({
		mode: 's3',
		s3: { bucket: 'test', endpoint: 'http://127.0.0.1:1', forcePathStyle: true, credentials },
	});
	const content = 'direct upload';
	vi.spyOn(S3Client.prototype, 'send').mockImplementation(async (command) => {
		const $metadata = {};
		if (command instanceof CreateMultipartUploadCommand) return { $metadata, UploadId: 'upload' };
		if (command instanceof ListPartsCommand)
			return { $metadata, IsTruncated: false, Parts: [{ PartNumber: 1, ETag: '"1"', Size: content.length }] };
		if (command instanceof CompleteMultipartUploadCommand) return { $metadata };
		if (command instanceof GetObjectCommand) return { $metadata, Body: Readable.from([Buffer.from(content)]) };
		return { $metadata };
	});
	try {
		const direct = await session('Direct file.txt', content, async (sessionUuid) =>
			request('POST', `/api/v1/upload-sessions/${sessionUuid}/complete`),
		);
		expectName(direct, 'Direct_file');
		expect(direct.path).toMatch(/^s3\//);
		expect((await request('GET', `/api/media/${direct.filename}`, undefined, '')).body).toBe(content);
	} finally {
		patchUploadStorageSettings({ mode: 'local' });
	}

	expect(db.select().from(files.files).where(eq(files.files.uuid, before.uuid)).get()).toEqual(before);
	await patchSettings({ includeOriginalFilename: false });
});

test('a video with a very long name keeps its thumbnail and link preview', async () => {
	const video = join(directory, 'video.mp4');
	await execa('ffmpeg', ['-f', 'lavfi', '-i', 'testsrc=duration=1:size=64x64:rate=10', '-pix_fmt', 'yuv420p', video]);
	await patchSettings({ includeOriginalFilename: true, fileIdentifierLength: 64 });
	try {
		const file = await upload(`${'Sehr schöner Urlaub '.repeat(9)}.mp4`, readFileSync(video));
		expect(file.identifier.length).toBeGreaterThan(128);
		expect(file.filename).toBe(`${file.identifier}.mp4`);
		await vi.waitFor(() => expect(existsSync(`../../uploads/thumbnails/${file.identifier}.webp`)).toBe(true), 20_000);
		await readMedia(file.filename);
		const thumbnail = `thumbnails/${file.identifier}.webp`;
		for (const response of [
			await readMedia(thumbnail),
			await readMedia(thumbnail, `/api/media/video-previews/${file.filename}`),
		]) {
			expect(response.statusCode, response.body).toBe(200);
			expect(response.headers['content-type']).toBe('image/webp');
		}

		const row = db.insert(folders.folders).values({ uuid: 'long', name: 'long', user_id: adminId }).returning().get()!;
		db.insert(folders.usersToFolders).values({ folder_id: row.id, user_id: adminId }).run();
		db.insert(folders.filesToFolders).values({ folder_id: row.id, file_id: file.id }).run();
		const share = (await request('POST', '/api/v1/folders/long/share', { expiresAt: null })).json();
		const around = await request(
			'GET',
			`/api/v1/folders/public/${share.identifier}/files?around=${file.identifier}`,
			undefined,
			'',
		);
		expect(around.json().results[0].identifier).toBe(file.identifier);
	} finally {
		await patchSettings({ includeOriginalFilename: false, fileIdentifierLength: 26 });
	}
}, 30_000);

test('the rate limit starts at the upstream values, changes without a restart, and counts each visitor', async () => {
	const from = (ip: string, url = '/api/v1/settings') => request('GET', url, undefined, '', { 'x-forwarded-for': ip });
	const first = await from('203.0.113.1');
	expect(first.headers).toMatchObject({ 'x-ratelimit-limit': '1000', 'x-ratelimit-reset': '60' });

	await patchSettings({ rateLimitMax: 100, rateLimitWindowSeconds: 300 });
	const changed = await from('203.0.113.2');
	expect(changed.headers).toMatchObject({ 'x-ratelimit-limit': '100', 'x-ratelimit-reset': '300' });
	for (let count = 1; count < 100; count++) expect((await from('203.0.113.2')).statusCode).toBe(200);
	const blocked = await from('203.0.113.2');
	expect([blocked.statusCode, blocked.json()]).toEqual([429, { message: 'Too many requests' }]);
	expect((await from('203.0.113.3')).statusCode).toBe(200);

	await patchSettings({ rateLimitMax: 200 });
	expect((await from('203.0.113.2')).statusCode).toBe(200);

	// Routes with their own, stricter limit keep it.
	const strict = await request('POST', '/api/v1/upload-from-url', {}, adminCookie, {
		'x-forwarded-for': '203.0.113.4',
	});
	expect(strict.headers['x-ratelimit-limit']).toBe('10');

	for (const body of [
		{ rateLimitMax: { value: 99 } },
		{ rateLimitMax: { value: 0 } },
		{ rateLimitWindowSeconds: { value: 0 } },
		{ rateLimitWindowSeconds: { value: 601 } },
	])
		expect((await request('PATCH', '/api/v1/settings', body)).statusCode).toBe(400);
	await patchSettings({ rateLimitMax: 1_000, rateLimitWindowSeconds: 60 });
});

test('page texts are served on their own route only, and visitors just learn which pages exist', async () => {
	const readPublic = async () => (await request('GET', '/api/v1/settings', undefined, '')).json();
	expect(await readPublic()).toMatchObject({
		siteDescription: { value: '' },
		siteKeywords: { value: '' },
		publishedPages: { value: [] },
	});
	expect((await request('GET', '/api/v1/pages/rules', undefined, '')).statusCode).toBe(404);
	expect((await request('GET', '/api/v1/pages/secret', undefined, '')).statusCode).toBe(400);

	const rules = '# Rules\n\n<script>alert(1)</script>';
	await patchSettings({
		siteDescription: '  Our files  ',
		siteKeywords: 'files, sharing',
		rulesPageContent: rules,
		faqPageContent: ' \n ',
		privacyPolicyPageContent: 'We keep nothing.',
	});
	const audit = db.select().from(auditLogs).orderBy(desc(auditLogs.id)).limit(1).get()!;
	expect(audit.metadata).not.toContain('Rules');
	expect(JSON.parse(audit.metadata!)).toMatchObject({ rulesPageContent: { characters: rules.length } });

	const visible = await readPublic();
	expect(visible).toMatchObject({
		siteDescription: { value: 'Our files' },
		siteKeywords: { value: 'files, sharing' },
		publishedPages: { value: ['privacy-policy', 'rules'] },
	});
	expect(JSON.stringify(visible)).not.toMatch(/PageContent|keep nothing|alert/);
	const member = await request('GET', '/api/v1/settings', undefined, memberCookie);
	expect(member.body).not.toMatch(/PageContent|rateLimit|keep nothing/);
	expect((await request('GET', '/api/v1/settings')).json()).toMatchObject({ rulesPageContent: { value: rules } });

	const page = await request('GET', '/api/v1/pages/rules', undefined, '');
	expect(page.json()).toEqual({ content: rules });
	expect(page.headers['content-type']).toMatch(/^application\/json/);
	expect((await request('GET', '/api/v1/pages/faq', undefined, '')).statusCode).toBe(404);

	for (const body of [
		{ publishedPages: { value: ['faq'] } },
		{ rulesPageContent: { value: 'x'.repeat(50_001) } },
		{ siteDescription: { value: 'x'.repeat(501) } },
	])
		expect((await request('PATCH', '/api/v1/settings', body)).statusCode).toBe(400);
	await patchSettings({ rulesPageContent: '' });
	expect((await request('GET', '/api/v1/pages/rules', undefined, '')).statusCode).toBe(404);
	expect((await readPublic()).publishedPages.value).toEqual(['privacy-policy']);
});

test('purging anonymous files needs the exact count and leaves owned files alone', async () => {
	const size = 10;
	const run = process.pid;
	const add = (name: string, userId: number | null, quarantined = false) => {
		const identifier = `${name}-${run}`;
		const row = db
			.insert(files.files)
			.values({
				uuid: identifier,
				identifier,
				filename: `${identifier}.txt`,
				path: `uploads/${identifier}.txt`,
				user_id: userId,
			})
			.returning()
			.get()!;
		db.insert(files.fileMetadata)
			.values({
				uuid: `${identifier}-metadata`,
				file_id: row.id,
				size,
				original_filename: identifier,
				hash: identifier,
			})
			.run();
		const path = quarantined ? `uploads/quarantine/${identifier}.txt` : row.path;
		if (quarantined)
			db.insert(files.quarantineFiles)
				.values({
					uuid: `${identifier}-q`,
					identifier: `${identifier}-q`,
					filename: `${identifier}.txt`,
					path,
					file_id: row.id,
				})
				.run();
		const paths = [`../../${path}`, `../../uploads/thumbnails/${identifier}.webp`];
		for (const target of paths) writeFileSync(target, 'content');
		return { id: row.id, paths };
	};

	const deletedUser = db
		.insert(users)
		.values({ uuid: 'gone', username: 'gone', password: 'unused' })
		.returning()
		.get()!;
	// More than two batches, one quarantined file, and one that lost its owner.
	const anonymous = Array.from({ length: 203 }, (_, index) => add(`purge-anonymous-${index}`, null));
	anonymous.push(add('purge-quarantined', null, true), add('purge-orphan', deletedUser.id));
	const owned = add('purge-owned', adminId);
	const row = db.insert(folders.folders).values({ uuid: 'mixed', name: 'mixed', user_id: adminId }).returning().get()!;
	db.insert(folders.usersToFolders).values({ folder_id: row.id, user_id: adminId }).run();
	for (const { id } of [owned, anonymous[0]!, anonymous[204]!])
		db.insert(folders.filesToFolders).values({ folder_id: row.id, file_id: id }).run();
	db.delete(users).where(eq(users.id, deletedUser.id)).run();

	const summary = '/api/v1/admin/files/anonymous';
	const purge = '/api/v1/admin/files/purge-anonymous';
	for (const [cookie, status] of [
		['', 401],
		[memberCookie, 403],
	] as const) {
		expect((await request('GET', summary, undefined, cookie)).statusCode).toBe(status);
		expect((await request('POST', purge, { count: 205 }, cookie)).statusCode).toBe(status);
	}
	expect((await request('GET', summary)).json()).toEqual({ count: 205, totalSize: 205 * size });
	const mixed = await request('GET', '/api/v1/folders/mixed/files');
	expect(mixed.json().count, mixed.body).toBe(3);
	expect((await request('POST', purge, { count: 204 })).statusCode).toBe(409);
	expect((await request('POST', purge, { count: 0 })).statusCode).toBe(400);
	expect((await request('GET', summary)).json().count).toBe(205);

	const pending = request('POST', purge, { count: 205 });
	// A second confirmation of the same number must not run beside the first one.
	const [done, again] = await Promise.all([pending, request('POST', purge, { count: 205 })]);
	expect([done.statusCode, again.statusCode].sort()).toEqual([200, 409]);
	expect((done.statusCode === 200 ? done : again).json()).toEqual({ deleted: 205 });

	expect(db.select().from(files.files).where(isNull(files.files.user_id)).all()).toEqual([]);
	for (const path of anonymous.flatMap(({ paths }) => paths)) expect(existsSync(path), path).toBe(false);
	for (const path of owned.paths) expect(existsSync(path), path).toBe(true);
	expect((await request('GET', '/api/v1/folders/mixed/files')).json()).toMatchObject({
		count: 1,
		results: [{ uuid: `purge-owned-${run}` }],
	});
	const entries = db
		.select()
		.from(auditLogs)
		.where(and(eq(auditLogs.action, 'user.content.purged'), eq(auditLogs.target_type, 'file')))
		.all();
	expect(entries.map(({ metadata }) => JSON.parse(metadata!))).toEqual([{ anonymous: true, filesCount: 205 }]);
	expect((await request('GET', summary)).json()).toEqual({ count: 0, totalSize: 0 });
});

test('managers can search files without an owner', async () => {
	const add = (uuid: string, user_id: number | null) =>
		db
			.insert(files.files)
			.values({ uuid, identifier: uuid, filename: `${uuid}.png`, path: uuid, user_id })
			.run();
	add('search-owned', adminId);
	add('search-anonymous', null);
	const search = async (kind: string, cookie: string) =>
		app.inject({ method: 'POST', url: '/api/v1/search', payload: { scope: { kind } }, headers: { cookie } });
	const uuids = (await search('anonymous', adminCookie)).json().results.map(({ uuid }: { uuid: string }) => uuid);
	expect(uuids).toContain('search-anonymous');
	expect(uuids).not.toContain('search-owned');
	expect((await search('anonymous', memberCookie)).statusCode).toBe(403);
});

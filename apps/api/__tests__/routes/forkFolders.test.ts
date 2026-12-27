import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
	CompleteMultipartUploadCommand,
	CreateMultipartUploadCommand,
	GetObjectCommand,
	ListPartsCommand,
	S3Client,
} from '@aws-sdk/client-s3';
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';

const directory = mkdtempSync(join(tmpdir(), 'fork-folders-'));
let app: Awaited<ReturnType<(typeof import('@/app.ts'))['buildApp']>>;
let db: (typeof import('@/db/db.ts'))['db'];
let files: typeof import('@/db/schema/files.ts');
let folders: typeof import('@/db/schema/folders.ts');
let fork: typeof import('@/db/schema/forkFolders.ts');
let tags: typeof import('@/db/schema/tags.ts');
let ownerId: number;
let ownerCookie: string;
let otherCookie: string;

beforeAll(async () => {
	vi.stubEnv('DATABASE_FILE', join(directory, 'test.db'));
	vi.stubEnv('API_CACHE_BACKEND', 'memory');
	vi.stubEnv('UPLOAD_STORAGE', 'local');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	files = await import('@/db/schema/files.ts');
	folders = await import('@/db/schema/folders.ts');
	fork = await import('@/db/schema/forkFolders.ts');
	tags = await import('@/db/schema/tags.ts');
	const { users } = await import('@/db/schema/users.ts');
	const { createSession } = await import('@/services/session.ts');
	const { ensureAdminAppRole, assignAppRoleToUser } = await import('@/services/role.ts');
	const cookies = [];
	for (const username of ['owner', 'other']) {
		const user = db.insert(users).values({ uuid: username, username, password: 'unused' }).returning().get()!;
		if (username === 'owner') {
			ownerId = user.id;
			assignAppRoleToUser(user.id, (await ensureAdminAppRole()).id);
		}
		cookies.push(`${SESSION_COOKIE_NAME}=${createSession(user.id, null, null).token}`);
	}
	[ownerCookie, otherCookie] = cookies as [string, string];
	mkdirSync('../../uploads/tmp', { recursive: true });
	mkdirSync('../../uploads/thumbnails', { recursive: true });
	app = await (await import('@/app.ts')).buildApp();
	await app.ready();
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
	for (const file of db.select({ filename: files.files.filename }).from(files.files).all())
		rmSync(`../../uploads/${file.filename}`, { force: true });
	for (const session of db.select({ uuid: files.uploadSessions.uuid }).from(files.uploadSessions).all())
		rmSync(`../../uploads/chunks/${session.uuid}`, { recursive: true, force: true });
	await app?.close();
	db?.$client.close();
	vi.unstubAllEnvs();
	rmSync(directory, { recursive: true, force: true });
});

const request = (
	method: 'DELETE' | 'GET' | 'HEAD' | 'PATCH' | 'POST',
	url: string,
	payload?: object,
	cookie = ownerCookie,
) => app.inject({ method, url, ...(payload ? { payload } : {}), headers: cookie ? { cookie } : {} });

async function ok(...args: Parameters<typeof request>) {
	const response = await request(...args);
	expect(response.statusCode, response.body).toBe(200);
	return response.json();
}

function folder(uuid: string) {
	const row = db.insert(folders.folders).values({ uuid, name: uuid, user_id: ownerId }).returning().get()!;
	db.insert(folders.usersToFolders).values({ folder_id: row.id, user_id: ownerId }).run();
	return row;
}

/** Files named so that every sort order gives a different first file. */
function fill(folderId: number, prefix: string) {
	for (const [name, size, createdAt] of [
		['b-old', 20, 1_000],
		['c-mid', 30, 2_000],
		['a-new', 10, 3_000],
	] as const) {
		const identifier = `${prefix}-${name}`;
		const file = db
			.insert(files.files)
			.values({
				uuid: identifier,
				identifier,
				filename: `${identifier}.png`,
				path: `uploads/${identifier}.png`,
				user_id: ownerId,
				created_at: new Date(createdAt),
			})
			.returning()
			.get()!;
		db.insert(folders.filesToFolders).values({ folder_id: folderId, file_id: file.id }).run();
		db.insert(files.fileMetadata)
			.values({
				uuid: `${identifier}-metadata`,
				file_id: file.id,
				original_filename: `${identifier}.png`,
				mime_type: 'image/png',
				size,
				hash: identifier,
			})
			.run();
	}
}

test('a folder uses the requested order, then its own, then the instance default, and never a stale page', async () => {
	const row = folder('sorted');
	fill(row.id, 'sorted');
	const share = await ok('POST', '/api/v1/folders/sorted/share', { expiresAt: null });
	const publicFolder = `/api/v1/folders/public/${share.identifier}`;
	const names = (body: { results: { uuid: string }[] }) => body.results.map(({ uuid }) => uuid.slice(7));
	const readPublic = async (query = '') => names(await ok('GET', `${publicFolder}/files${query}`, undefined, ''));
	const readDashboard = async (sort?: string) =>
		names(await ok('POST', '/api/v1/search', { scope: { kind: 'all' }, folderUuid: 'sorted', sort }));
	const expectOrder = async (order: string[], effectiveSort: string, sortOrder: string | null) => {
		// Read twice, so that the second answer comes from the cache.
		for (let read = 0; read < 2; read++) {
			expect(await readPublic()).toEqual(order);
			expect(await readDashboard()).toEqual(order);
		}
		expect(await ok('GET', publicFolder, undefined, '')).toMatchObject({ effectiveSort });
		expect(await ok('GET', '/api/v1/folders/sorted')).toMatchObject({ effectiveSort, sortOrder });
	};
	const newest = ['a-new', 'c-mid', 'b-old'];
	const oldest = ['b-old', 'c-mid', 'a-new'];
	const largest = ['c-mid', 'b-old', 'a-new'];

	await expectOrder(newest, 'newest', null);
	expect((await request('PATCH', '/api/v1/settings', { defaultFolderSort: { value: 'oldest' } })).statusCode).toBe(204);
	await expectOrder(oldest, 'oldest', null);
	expect(await ok('PATCH', '/api/v1/folders/sorted', { sortOrder: 'largest' })).toMatchObject({
		effectiveSort: 'largest',
		name: 'sorted',
		sortOrder: 'largest',
	});
	await expectOrder(largest, 'largest', 'largest');
	expect(await readPublic('?sort=newest')).toEqual(newest);
	expect(await readDashboard('newest')).toEqual(newest);
	expect(await readPublic('?limit=1&offset=1')).toEqual(['b-old']);
	expect(await readPublic('?limit=1&around=sorted-a-new')).toEqual(['a-new']);

	expect((await request('PATCH', '/api/v1/folders/sorted', { sortOrder: 'random' })).statusCode).toBe(400);
	expect((await request('PATCH', '/api/v1/folders/sorted', { sortOrder: 'oldest' }, otherCookie)).statusCode).toBe(404);
	await ok('PATCH', '/api/v1/folders/sorted', { name: 'Renamed' });
	await expectOrder(largest, 'largest', 'largest');
	await ok('PATCH', '/api/v1/folders/sorted', { sortOrder: null });
	await expectOrder(oldest, 'oldest', null);

	expect((await request('PATCH', '/api/v1/settings', { defaultFolderSort: { value: 'random' } })).statusCode).toBe(400);
	expect((await request('PATCH', '/api/v1/settings', { defaultFolderSort: { value: 'newest' } })).statusCode).toBe(204);
	await ok('PATCH', '/api/v1/folders/sorted', { sortOrder: 'oldest' });
	expect(names(await ok('POST', '/api/v1/search', { scope: { kind: 'personal' } }))[0]).toBe('a-new');
	db.delete(folders.folders).where(eq(folders.folders.id, row.id)).run();
	expect(db.select().from(fork.forkFolderOptions).all()).toEqual([]);
});

test('a switched-off link serves nothing, stays off for upstream, and returns with its own address and expiry', async () => {
	folder('switched');
	await upload('/api/v1/upload', ['a stored file for the archive'], { 'chibi-folder-uuid': 'switched' });
	expect(
		(
			await request('PATCH', '/api/v1/settings', {
				zippingEnabled: { value: true },
				publicZipDownloadsEnabled: { value: true },
			})
		).statusCode,
	).toBe(204);
	const expiresAt = new Date(Date.now() + 86_400_000).toISOString();
	const share = await ok('POST', '/api/v1/folders/switched/share', { expiresAt, allowZipDownload: true });
	expect(share).toMatchObject({ enabled: true, expiresAt, views: 0 });
	const publicFolder = `/api/v1/folders/public/${share.identifier}`;
	const manage = `/api/v1/folders/switched/share/${share.uuid}`;
	const statuses = async () => {
		const result = [];
		for (const path of ['', '/files', '/zip'])
			result.push((await request('GET', `${publicFolder}${path}`, undefined, '')).statusCode);
		return result;
	};
	const stored = () =>
		db.select().from(folders.folderShare).where(eq(folders.folderShare.uuid, share.uuid)).get()!.expires_at;
	expect(await statuses()).toEqual([200, 200, 200]);

	expect((await request('PATCH', manage, { enabled: false }, otherCookie)).statusCode).not.toBe(200);
	expect(await ok('PATCH', manage, { enabled: false })).toMatchObject({
		enabled: false,
		expiresAt,
		identifier: share.identifier,
		allowZipDownload: true,
	});
	expect(await statuses()).toEqual([404, 404, 404]);
	expect(stored()).toEqual(new Date(0));
	const disabledAt = db.select().from(fork.forkShareOptions).get()!.disabled_at;
	expect(disabledAt).toBeInstanceOf(Date);

	await ok('PATCH', manage, { enabled: false });
	expect(await ok('GET', '/api/v1/folders/switched/share')).toMatchObject([{ enabled: false, expiresAt }]);
	const later = new Date(Date.now() + 172_800_000).toISOString();
	expect(await ok('PATCH', manage, { expiresAt: later })).toMatchObject({ enabled: false, expiresAt: later });
	expect(stored()).toEqual(new Date(0));
	expect(await statuses()).toEqual([404, 404, 404]);
	expect(await ok('PATCH', manage, { enabled: true })).toMatchObject({ enabled: true, expiresAt: later });
	expect(stored()).toEqual(new Date(later));
	expect(await statuses()).toEqual([200, 200, 200]);

	await ok('PATCH', manage, { enabled: false });
	expect(await ok('PATCH', manage, { enabled: true, expiresAt: null })).toMatchObject({
		enabled: true,
		expiresAt: null,
	});
	await ok('PATCH', manage, { enabled: false });
	expect(await ok('PATCH', manage, { enabled: true })).toMatchObject({ enabled: true, expiresAt: null });

	// The upstream image does not know the switch. A new expiry set there wins.
	await ok('PATCH', manage, { enabled: false });
	db.update(folders.folderShare)
		.set({ expires_at: new Date(later) })
		.where(eq(folders.folderShare.uuid, share.uuid))
		.run();
	expect(await ok('GET', '/api/v1/folders/switched/share')).toMatchObject([{ enabled: true, expiresAt: later }]);
	expect((await request('PATCH', manage, {})).statusCode).toBe(400);

	// Expired and off are different states.
	const past = new Date(Date.now() - 1_000);
	db.update(folders.folderShare).set({ expires_at: past }).where(eq(folders.folderShare.uuid, share.uuid)).run();
	expect(await ok('GET', '/api/v1/folders/switched/share')).toMatchObject([
		{ enabled: true, expiresAt: past.toISOString() },
	]);
	expect((await request('DELETE', manage)).statusCode).toBeLessThan(300);
	expect(db.select().from(fork.forkShareOptions).all()).toEqual([]);
});

test('views count visitors who open the page, not the owner, API reads, or unavailable links', async () => {
	const row = folder('viewed');
	fill(row.id, 'viewed');
	const share = await ok('POST', '/api/v1/folders/viewed/share', { expiresAt: null });
	const publicFolder = `/api/v1/folders/public/${share.identifier}`;
	const manage = `/api/v1/folders/viewed/share/${share.uuid}`;
	const views = async () => (await ok('GET', '/api/v1/folders/viewed/share'))[0].views;
	const open = async (cookie: string, identifier = share.identifier) =>
		expect((await request('POST', `/api/v1/folders/public/${identifier}/view`, undefined, cookie)).statusCode).toBe(
			204,
		);

	await ok('GET', publicFolder, undefined, '');
	await ok('GET', `${publicFolder}/files?offset=1`, undefined, '');
	await request('HEAD', publicFolder, undefined, '');
	await open(ownerCookie);
	expect(await views()).toBe(0);
	await Promise.all([open(''), open(otherCookie), open('')]);
	expect(await views()).toBe(3);
	expect(await ok('PATCH', manage, { enabled: false })).toMatchObject({ views: 3 });
	await open('');
	expect(await ok('PATCH', manage, { enabled: true })).toMatchObject({ views: 3 });
	await open('');
	expect(await views()).toBe(4);
	await open('', 'unknown');
	db.update(folders.folderShare)
		.set({ expires_at: new Date(Date.now() - 1_000) })
		.where(eq(folders.folderShare.uuid, share.uuid))
		.run();
	await open('');
	expect(await views()).toBe(4);
	expect(await ok('GET', publicFolder, undefined, '').catch(() => 'closed')).toBe('closed');
});

const multipart = (...contents: string[]) =>
	`${contents
		.map(
			(content, index) =>
				`--fork\r\nContent-Disposition: form-data; name="file"; filename="copy-${index}.txt"\r\nContent-Type: text/plain\r\n\r\n${content}\r\n`,
		)
		.join('')}--fork--\r\n`;
const multipartHeaders = () => ({ cookie: ownerCookie, 'content-type': 'multipart/form-data; boundary=fork' });

async function upload(url: string, contents: string[], targets: Record<string, string> = {}) {
	const response = await app.inject({
		method: 'POST',
		url,
		headers: { ...multipartHeaders(), ...targets },
		payload: multipart(...contents),
	});
	expect([200, 201], response.body).toContain(response.statusCode);
	return response.json();
}

async function completed(sessionUuid: string) {
	await vi.waitFor(() =>
		expect(db.select().from(files.uploadSessions).where(eq(files.uploadSessions.uuid, sessionUuid)).get()?.status).toBe(
			'completed',
		),
	);
}

async function chunked(content: string, folderUuid: string) {
	const { sessionUuid } = (
		await request('POST', '/api/v1/upload-sessions', {
			filename: 'chunked.txt',
			totalSize: content.length,
			chunkSize: content.length,
			folderUuid,
		})
	).json();
	const response = await app.inject({
		method: 'PUT',
		url: `/api/v1/upload-sessions/${sessionUuid}/chunks/0`,
		headers: multipartHeaders(),
		payload: multipart(content),
	});
	expect(response.statusCode, response.body).toBe(204);
	await completed(sessionUuid);
}

/** The same upload with the browser writing straight to S3, against a fake client. */
async function direct(content: string, folderUuid: string) {
	const { patchUploadStorageSettings } = await import('@/util/uploadStorageSettings.ts');
	const credentials = { accessKeyId: 'test-key', secretAccessKey: 'test-secret' };
	patchUploadStorageSettings({
		mode: 's3',
		s3: { bucket: 'test', endpoint: 'http://127.0.0.1:1', forcePathStyle: true, credentials },
	});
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
		const created = await request('POST', '/api/v1/upload-sessions', {
			filename: 'direct.txt',
			totalSize: content.length,
			chunkSize: content.length,
			folderUuid,
		});
		const { sessionUuid, transport } = created.json();
		expect(transport, created.body).toBe('s3');
		expect((await request('POST', `/api/v1/upload-sessions/${sessionUuid}/complete`)).statusCode).toBe(204);
		await completed(sessionUuid);
	} finally {
		patchUploadStorageSettings({ mode: 'local' });
	}
}

test('a duplicate joins the requested folder on every upload path and keeps its other folders', async () => {
	folder('first');
	const content = 'the same file';
	const original = await upload('/api/v1/upload', [content], { 'chibi-folder-uuid': 'first' });
	const paths: Record<string, (target: string) => Promise<unknown>> = {
		single: (target) => upload('/api/v1/upload', [content], { 'chibi-folder-uuid': target }),
		bulk: (target) => upload('/api/v1/bulk-upload', [content, content], { 'chibi-folder-uuid': target }),
		chunked: (target) => chunked(content, target),
		direct: (target) => direct(content, target),
	};
	for (const [name, send] of Object.entries(paths)) {
		const target = `target-${name}`;
		const row = folder(target);
		const { identifier } = await ok('POST', `/api/v1/folders/${target}/share`, { expiresAt: null });
		const reads = () =>
			Promise.all([
				ok('GET', `/api/v1/folders/${target}/files`),
				ok('POST', '/api/v1/search', { scope: { kind: 'personal' }, folderUuid: target }),
				ok('GET', `/api/v1/folders/public/${identifier}/files`, undefined, ''),
			]);
		// Fill the caches first, so that a missed invalidation shows.
		expect(
			(await reads()).map(({ count }) => count),
			name,
		).toEqual([0, 0, 0]);
		const result = await send(target);
		if (name === 'single') expect(result).toEqual(original);
		if (name === 'bulk') expect(result).toMatchObject([original, original]);
		for (const body of await reads()) {
			expect(body.count, name).toBe(1);
			expect(body.results[0].uuid, name).toBe(original.uuid);
		}
		// Sending it again changes nothing.
		if (name !== 'direct') await send(target);
		expect(
			db.select().from(folders.filesToFolders).where(eq(folders.filesToFolders.folder_id, row.id)).all(),
			name,
		).toHaveLength(1);
	}
	expect(db.select().from(files.fileMetadata).where(eq(files.fileMetadata.size, content.length)).all()).toHaveLength(1);
	expect(await ok('GET', '/api/v1/folders/first/files')).toMatchObject({ count: 1 });
});

test('a duplicate joins the requested tag, and stays where it is when the setting is off', async () => {
	const row = folder('setting');
	const tag = db.insert(tags.tags).values({ uuid: 'tag', name: 'tag', user_id: ownerId }).returning().get()!;
	const original = await upload('/api/v1/upload', ['setting file']);
	const fileId = db.select().from(files.files).where(eq(files.files.uuid, original.uuid)).get()!.id;
	const inFolder = () =>
		db
			.select()
			.from(folders.filesToFolders)
			.where(and(eq(folders.filesToFolders.folder_id, row.id), eq(folders.filesToFolders.file_id, fileId)))
			.all().length;
	const setSetting = async (value: boolean) =>
		expect((await request('PATCH', '/api/v1/settings', { addDuplicatesToFolder: { value } })).statusCode).toBe(204);

	await setSetting(false);
	expect(await upload('/api/v1/upload', ['setting file'], { 'chibi-folder-uuid': 'setting' })).toEqual(original);
	expect(inFolder()).toBe(0);
	await setSetting(true);
	await upload('/api/v1/upload', ['setting file'], { 'chibi-tag-uuid': 'tag' });
	expect(inFolder()).toBe(0);
	expect(db.select().from(tags.filesToTags).where(eq(tags.filesToTags.tag_id, tag.id)).all()).toMatchObject([
		{ file_id: fileId },
	]);
	await upload('/api/v1/upload', ['setting file'], { 'chibi-folder-uuid': 'setting' });
	expect(inFolder()).toBe(1);
	db.delete(folders.usersToFolders).where(eq(folders.usersToFolders.folder_id, row.id)).run();
	const refused = await app.inject({
		method: 'POST',
		url: '/api/v1/upload',
		headers: { ...multipartHeaders(), 'chibi-folder-uuid': 'setting' },
		payload: multipart('setting file'),
	});
	expect(refused.statusCode).toBe(404);
});

test('a link can take a free name of its own, and the old address stops working', async () => {
	folder('renamed');
	const publicStatus = async (name: string) =>
		(await request('GET', `/api/v1/folders/public/${name}`, undefined, '')).statusCode;
	const first = await ok('POST', '/api/v1/folders/renamed/share', { expiresAt: null, identifier: 'summer-2026' });
	expect(first.identifier).toBe('summer-2026');
	expect(await publicStatus('summer-2026')).toBe(200);
	const second = await ok('POST', '/api/v1/folders/renamed/share', { expiresAt: null });
	const url = `/api/v1/folders/renamed/share/${second.uuid}`;
	expect((await request('PATCH', url, { identifier: 'summer-2026' })).statusCode).toBe(409);
	expect(
		(await request('POST', '/api/v1/folders/renamed/share', { expiresAt: null, identifier: 'summer-2026' })).statusCode,
	).toBe(409);
	expect((await request('PATCH', url, { identifier: 'no/slash' })).statusCode).toBe(400);

	const expiresAt = new Date(Date.now() + 60_000).toISOString();
	await ok('PATCH', url, { expiresAt });
	expect(await publicStatus(second.identifier)).toBe(200);
	expect(await ok('PATCH', url, { identifier: 'winter' })).toMatchObject({ identifier: 'winter', expiresAt });
	expect(await publicStatus('winter')).toBe(200);
	expect(await publicStatus(second.identifier)).toBe(404);
	// Its own name is not a conflict, and a switched-off link stays off.
	await ok('PATCH', url, { enabled: false });
	expect(await ok('PATCH', url, { identifier: 'winter' })).toMatchObject({ enabled: false });
	expect(await publicStatus('winter')).toBe(404);
});

test('a folder keeps its newest file as cover when something else changes', async () => {
	const row = folder('covered');
	fill(row.id, 'covered');
	// An owner who is gone must not hide the folder.
	db.update(files.files).set({ user_id: null }).where(eq(files.files.uuid, 'covered-a-new')).run();
	const share = await ok('POST', '/api/v1/folders/covered/share', { expiresAt: null });
	for (let round = 0; round < 6; round++) {
		await ok('POST', '/api/v1/folders/covered/share', { expiresAt: null });
		const list = await ok('GET', '/api/v1/folders?limit=100');
		const listed = list.results.find(({ uuid }: { uuid: string }) => uuid === 'covered');
		expect(listed.coverImage.uuid).toBe('covered-a-new');
		const shared = await ok('GET', `/api/v1/folders/public/${share.identifier}`, undefined, '');
		expect(shared.coverImage.uuid).toBe('covered-a-new');
	}
});

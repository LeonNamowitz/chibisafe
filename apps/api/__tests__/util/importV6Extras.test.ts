import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';

const directory = mkdtempSync(join(tmpdir(), 'fork-import-v6-'));
const sourceDatabase = join(directory, 'v6.sqlite');
let db: (typeof import('@/db/db.ts'))['db'];
let tables: { snippets: typeof import('@/db/schema/snippets.ts'); links: typeof import('@/db/schema/shortLinks.ts') };
let importV6Extras: (typeof import('@/importV6Extras.ts'))['importV6Extras'];
let userId: number;

beforeAll(async () => {
	vi.stubEnv('DATABASE_FILE', join(directory, 'v7.db'));
	vi.stubEnv('PUBLIC_ORIGIN', 'https://vault.example.com');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	tables = {
		snippets: await import('@/db/schema/snippets.ts'),
		links: await import('@/db/schema/shortLinks.ts'),
	};
	const { users } = await import('@/db/schema/users.ts');
	// The migration renamed this user.
	userId = db.insert(users).values({ uuid: 'user-1', username: 'leo', password: 'unused' }).returning().get()!.id;
	({ importV6Extras } = await import('@/importV6Extras.ts'));

	const source = new Database(sourceDatabase);
	source.exec(`
		CREATE TABLE users (id INTEGER PRIMARY KEY, uuid TEXT, username TEXT);
		CREATE TABLE snippets (id INTEGER PRIMARY KEY, uuid TEXT, userId INTEGER, identifier TEXT, name TEXT,
			description TEXT, content TEXT, language TEXT, parentUuid TEXT, createdAt DATETIME, editedAt DATETIME);
		CREATE TABLE shortenedLinks (id INTEGER PRIMARY KEY, uuid TEXT, userId INTEGER, identifier TEXT,
			destination TEXT, views INTEGER, createdAt DATETIME);
		INSERT INTO users VALUES (7, 'user-1', 'Leo'), (8, 'gone', 'gone');
		INSERT INTO snippets VALUES
			(1, 's1', 7, 'first', 'First', NULL, 'const a = 1;', 'JavaScript', NULL, 1700000000000, 1700000005000),
			(2, 's2', 8, 'second', 'Second', 'About', 'text', 'not a language!', NULL, '2023-11-14 22:13:20', NULL);
		INSERT INTO shortenedLinks VALUES
			(1, 'l1', 7, 'docs', 'example.com/docs', 12, 1700000000000),
			(2, 'l2', 7, 'port', 'localhost:8080/x', 0, 1700000000000),
			(3, 'l3', 7, 'mail', 'mailto:a@example.com', 0, 1700000000000),
			(4, 'l4', 7, 'loop', 'https://vault.example.com/l/docs', 0, 1700000000000);
	`);
	source.close();
});

afterAll(() => {
	vi.unstubAllEnvs();
	db.$client.close();
	rmSync(directory, { recursive: true, force: true });
});

test('a dry run reports the import without writing', async () => {
	const report = await importV6Extras({ sourceDatabase, dryRun: true });
	expect(report.snippets).toMatchObject({ found: 2, imported: 2, skipped: [] });
	expect(db.select().from(tables.snippets.snippets).all()).toEqual([]);
	expect(db.select().from(tables.links.shortLinks).all()).toEqual([]);
});

test('snippets and links keep their address, dates, views and owner, and a second run changes nothing', async () => {
	const report = await importV6Extras({ sourceDatabase });
	expect(report.snippets.withoutOwner).toEqual(['/s/second "Second"']);
	expect(report.links).toMatchObject({ found: 4, imported: 2 });
	expect(report.links.skipped).toHaveLength(2);

	const snippets = db.select().from(tables.snippets.snippets).all();
	expect(snippets).toMatchObject([
		{ uuid: 's1', user_id: userId, identifier: 'first', content: 'const a = 1;', language: 'javascript' },
		{ uuid: 's2', user_id: null, identifier: 'second', description: 'About', language: 'text' },
	]);
	expect(snippets.map((row) => row.created_at.getTime())).toEqual([1_700_000_000_000, 1_700_000_000_000]);
	expect(snippets[0]!.updated_at.getTime()).toBe(1_700_000_005_000);
	const links = db.select().from(tables.links.shortLinks).all();
	expect(links).toMatchObject([
		{ identifier: 'docs', destination: 'http://example.com/docs', views: 12, user_id: userId },
		{ identifier: 'port', destination: 'http://localhost:8080/x' },
	]);

	const again = await importV6Extras({ sourceDatabase });
	expect(again.snippets).toMatchObject({ imported: 0 });
	expect(again.links).toMatchObject({ imported: 0 });
	expect(db.select().from(tables.snippets.snippets).all()).toEqual(snippets);
	expect(db.select().from(tables.links.shortLinks).all()).toEqual(links);
});

test('a chosen owner receives rows without one, and wrong files are refused', async () => {
	db.delete(tables.snippets.snippets).run();
	const report = await importV6Extras({ sourceDatabase, owner: 'leo' });
	expect(report.snippets.withoutOwner).toEqual([]);
	expect(
		db
			.select()
			.from(tables.snippets.snippets)
			.all()
			.map((row) => row.user_id),
	).toEqual([userId, userId]);
	await expect(importV6Extras({ sourceDatabase, owner: 'nobody' })).rejects.toThrow('no user');
	await expect(importV6Extras({ sourceDatabase: process.env.DATABASE_FILE! })).rejects.toThrow('current database');
	await expect(importV6Extras({ sourceDatabase: join(directory, 'none') })).rejects.toThrow('No file');
});

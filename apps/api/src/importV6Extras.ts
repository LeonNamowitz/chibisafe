import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import Database from 'better-sqlite3';
import { eq, TransactionRollbackError } from 'drizzle-orm';
import { databaseFile } from '@/db/databasePath.ts';
import { db } from '@/db/db.ts';
import { shortLinks } from '@/db/schema/shortLinks.ts';
import { snippets } from '@/db/schema/snippets.ts';
import { users } from '@/db/schema/users.ts';
import { InvalidDestinationError, parseDestination } from '@/util/shortLinks.ts';

// Imports the snippets and short links that the v6 migration leaves behind. Rows that exist are skipped, so it can
// run again:
// node --import=tsx src/importV6Extras.ts --source-db /app/database/v6.sqlite --dry-run

type V6Date = number | string;
type V6Snippet = {
	uuid: string;
	userId: number | null;
	identifier: string;
	name: string;
	description: string | null;
	content: string;
	language: string;
	createdAt: V6Date;
	editedAt: V6Date | null;
};
type V6Link = {
	uuid: string;
	userId: number | null;
	identifier: string;
	destination: string;
	views: number;
	createdAt: V6Date;
};
type Section = { found: number; imported: number; skipped: string[]; withoutOwner: string[] };

const IDENTIFIER = /^[A-Za-z0-9_-]{1,128}$/;
const LANGUAGE = /^[a-z0-9][a-z0-9+#._-]{0,63}$/;

function date(value: V6Date): Date {
	// Text without a time zone was written by CURRENT_TIMESTAMP, which is UTC.
	const text = typeof value === 'string' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value);
	const result = new Date(text ? `${(value as string).replace(' ', 'T')}Z` : value);
	return Number.isNaN(result.getTime()) ? new Date() : result;
}

function findUser(column: 'username' | 'uuid', value: string) {
	return db.select({ id: users.id }).from(users).where(eq(users[column], value)).get()?.id;
}

export async function importV6Extras(options: {
	readonly sourceDatabase: string;
	/** Username that receives rows whose v6 owner does not exist here. */
	readonly owner?: string | undefined;
	readonly dryRun?: boolean | undefined;
}) {
	if (!existsSync(options.sourceDatabase)) throw new Error(`No file at ${options.sourceDatabase}`);
	if (existsSync(databaseFile) && realpathSync(options.sourceDatabase) === realpathSync(databaseFile))
		throw new Error('This is the current database. Choose the old v6 database file.');
	const source = new Database(options.sourceDatabase, { readonly: true, fileMustExist: true });
	try {
		const tables = new Set(source.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all());
		for (const table of ['users', 'snippets', 'shortenedLinks'])
			if (!tables.has(table)) throw new Error(`This is not a v6 database: it has no "${table}" table.`);

		const fallback = options.owner ? findUser('username', options.owner) : undefined;
		if (options.owner && fallback === undefined) throw new Error(`There is no user named "${options.owner}".`);
		// The migration can rename users, but it keeps their UUID.
		const owners = new Map(
			(source.prepare('SELECT id, uuid FROM users').all() as { id: number; uuid: string }[]).map((user) => [
				user.id,
				findUser('uuid', user.uuid),
			]),
		);
		const oldSnippets = source.prepare('SELECT * FROM snippets ORDER BY id').all() as V6Snippet[];
		const oldLinks = source.prepare('SELECT * FROM shortenedLinks ORDER BY id').all() as V6Link[];
		const destinations = new Map<string, string | InvalidDestinationError>();
		for (const { uuid, destination } of oldLinks) {
			// v6 added the scheme when it redirected.
			const address = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(destination) ? destination : `http://${destination}`;
			try {
				destinations.set(uuid, await parseDestination(address));
			} catch (error) {
				if (!(error instanceof InvalidDestinationError)) throw error;
				destinations.set(uuid, error);
			}
		}

		const report = {
			snippets: { found: oldSnippets.length, imported: 0, skipped: [], withoutOwner: [] } as Section,
			links: { found: oldLinks.length, imported: 0, skipped: [], withoutOwner: [] } as Section,
		};
		const run = () =>
			db.transaction(
				(tx) => {
					const add = (
						section: Section,
						table: typeof snippets | typeof shortLinks,
						row: V6Snippet | V6Link,
						label: string,
						insert: (owner: number | null) => void,
					) => {
						if (!IDENTIFIER.test(row.identifier)) {
							section.skipped.push(`${label}: its address is not valid`);
							return;
						}
						if (tx.select({ id: table.id }).from(table).where(eq(table.uuid, row.uuid)).get()) {
							section.skipped.push(`${label}: already imported`);
							return;
						}
						if (tx.select({ id: table.id }).from(table).where(eq(table.identifier, row.identifier)).get()) {
							section.skipped.push(`${label}: something else here already uses this address`);
							return;
						}
						const owner = (row.userId === null ? undefined : owners.get(row.userId)) ?? fallback ?? null;
						if (owner === null) section.withoutOwner.push(label);
						insert(owner);
						section.imported++;
					};
					for (const row of oldSnippets) {
						const language = row.language.trim().toLowerCase();
						add(report.snippets, snippets, row, `/s/${row.identifier} "${row.name}"`, (user_id) =>
							tx
								.insert(snippets)
								.values({
									uuid: row.uuid,
									user_id,
									identifier: row.identifier,
									name: row.name.trim() || row.identifier,
									description: row.description === '' ? null : row.description,
									content: row.content,
									language: LANGUAGE.test(language) ? language : 'text',
									created_at: date(row.createdAt),
									updated_at: date(row.editedAt ?? row.createdAt),
								})
								.run(),
						);
					}
					for (const row of oldLinks) {
						const label = `/l/${row.identifier} to ${row.destination}`;
						const destination = destinations.get(row.uuid)!;
						if (typeof destination !== 'string') {
							report.links.skipped.push(`${label}: ${destination.message}`);
							continue;
						}
						add(report.links, shortLinks, row, label, (user_id) =>
							tx
								.insert(shortLinks)
								.values({
									uuid: row.uuid,
									user_id,
									identifier: row.identifier,
									destination,
									views: row.views,
									created_at: date(row.createdAt),
									updated_at: date(row.createdAt),
								})
								.run(),
						);
					}
					if (options.dryRun) tx.rollback();
				},
				{ behavior: 'immediate' },
			);
		try {
			run();
		} catch (error) {
			if (!options.dryRun || !(error instanceof TransactionRollbackError)) throw error;
		}
		return report;
	} finally {
		source.close();
	}
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
	try {
		const { values } = parseArgs({
			options: {
				'source-db': { type: 'string' },
				owner: { type: 'string' },
				'dry-run': { type: 'boolean', default: false },
			},
		});
		if (!values['source-db']) throw new Error('Name the old database with --source-db <file>.');
		const dryRun = values['dry-run'];
		const report = await importV6Extras({ sourceDatabase: values['source-db'], owner: values.owner, dryRun });
		for (const [name, section] of [
			['Snippets', report.snippets],
			['Short links', report.links],
		] as const) {
			console.log(
				`${name}: ${section.found} found, ${section.imported} ${dryRun ? 'would be imported' : 'imported'}, ${section.skipped.length} skipped`,
			);
			for (const line of section.skipped) console.log(`  skipped ${line}`);
			for (const line of section.withoutOwner)
				console.log(
					`  no owner here for ${line}. The link works, but nobody sees it in a list. Use --owner <username>`,
				);
		}
		if (dryRun) console.log('This was a dry run. Nothing was written.');
	} catch (error) {
		console.error(error instanceof Error ? error.message : error);
		process.exitCode = 1;
	}
}

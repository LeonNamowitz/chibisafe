import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { users } from '@/db/schema/users.ts';

export const shortLinks = sqliteTable(
	'short_links',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		uuid: text('uuid').notNull().unique(),
		user_id: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
		identifier: text('identifier').notNull().unique(),
		destination: text('destination').notNull(),
		views: integer('views').notNull().default(0),
		created_at: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`),
		// Set by edits only. An automatic update would also run when a view is counted.
		updated_at: integer('updated_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql<number>`0`),
	},
	(table) => [index('short_links_idx_user_created_at').on(table.user_id, table.created_at)],
);

import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { users } from '@/db/schema/users.ts';

export const snippets = sqliteTable(
	'snippets',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		uuid: text('uuid').notNull().unique(),
		user_id: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
		identifier: text('identifier').notNull().unique(),
		name: text('name').notNull(),
		description: text('description'),
		content: text('content').notNull(),
		language: text('language').notNull().default('text'),
		created_at: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`),
		updated_at: integer('updated_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql<number>`0`)
			.$onUpdate(() => new Date()),
	},
	(table) => [index('snippets_idx_user_created_at').on(table.user_id, table.created_at)],
);

import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { folderShare, folders } from '@/db/schema/folders.ts';
import type { FileSort } from '@/schemas/query.ts';

// Fork data lives beside the upstream tables, because upstream migrations can rebuild those without unknown columns.
export const forkFolderOptions = sqliteTable('fork_folder_options', {
	folder_id: integer('folder_id')
		.primaryKey()
		.references(() => folders.id, { onDelete: 'cascade' }),
	sort_order: text('sort_order').$type<FileSort>(),
});

export const forkShareOptions = sqliteTable('fork_share_options', {
	share_id: integer('share_id')
		.primaryKey()
		.references(() => folderShare.id, { onDelete: 'cascade' }),
	views: integer('views').notNull().default(0),
	disabled_at: integer('disabled_at', { mode: 'timestamp_ms' }),
	previous_expires_at: integer('previous_expires_at', { mode: 'timestamp_ms' }),
	views_imported_at: integer('views_imported_at', { mode: 'timestamp_ms' }),
});

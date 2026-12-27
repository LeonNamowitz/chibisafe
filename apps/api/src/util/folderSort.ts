import { eq } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { forkFolderOptions } from '@/db/schema/forkFolders.ts';
import type { FileSort } from '@/schemas/query.ts';
import { getSetting } from '@/util/settings.ts';

export function getFolderSortOrder(folderId: number): FileSort | null {
	return (
		db
			.select({ sortOrder: forkFolderOptions.sort_order })
			.from(forkFolderOptions)
			.where(eq(forkFolderOptions.folder_id, folderId))
			.get()?.sortOrder ?? null
	);
}

/** The order of a folder when the request names none: its own, then the instance default. */
export async function resolveFolderSort(folderId: number): Promise<FileSort> {
	return getFolderSortOrder(folderId) ?? (await getSetting('defaultFolderSort'));
}

export function setFolderSortOrder(folderId: number, sortOrder: FileSort | null) {
	db.insert(forkFolderOptions)
		.values({ folder_id: folderId, sort_order: sortOrder })
		.onConflictDoUpdate({ target: forkFolderOptions.folder_id, set: { sort_order: sortOrder } })
		.run();
}

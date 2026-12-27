import { setImmediate as nextTurn } from 'node:timers/promises';
import { and, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { fileMetadata, files, quarantineFiles } from '@/db/schema/files.ts';
import { filesToFolders, folders } from '@/db/schema/folders.ts';
import { filesToTags, tags } from '@/db/schema/tags.ts';
import { removeDeletedFiles } from '@/util/fileStorage.ts';
import { invalidateQuarantineViews } from '@/util/quarantine.ts';

const BATCH_SIZE = 100;
// Deleting an account also sets user_id to NULL, so this includes files of deleted users.
const isAnonymous = isNull(files.user_id);

export function getAnonymousFiles() {
	return db
		.select({ count: count(files.id), totalSize: sql<number>`coalesce(sum(${fileMetadata.size}), 0)` })
		.from(files)
		.leftJoin(fileMetadata, eq(fileMetadata.file_id, files.id))
		.where(isAnonymous)
		.get()!;
}

function deleteBatch(ids: number[]) {
	return db.transaction((tx) => {
		const matching = and(inArray(files.id, ids), isAnonymous);
		const matchingIds = tx.select({ id: files.id }).from(files).where(matching);
		const affectedFolders = tx
			.selectDistinct({ uuid: folders.uuid })
			.from(folders)
			.innerJoin(filesToFolders, eq(folders.id, filesToFolders.folder_id))
			.where(inArray(filesToFolders.file_id, matchingIds))
			.all();
		const affectedTags = tx
			.selectDistinct({ uuid: tags.uuid })
			.from(tags)
			.innerJoin(filesToTags, eq(tags.id, filesToTags.tag_id))
			.where(inArray(filesToTags.file_id, matchingIds))
			.all();
		const quarantined = tx
			.select({ path: quarantineFiles.path })
			.from(quarantineFiles)
			.where(inArray(quarantineFiles.file_id, matchingIds))
			.all();
		const deleted = tx
			.delete(files)
			.where(matching)
			.returning({ identifier: files.identifier, path: files.path })
			.all();
		return { affectedFolders, affectedTags, quarantined, deleted };
	});
}

/**
 * Delete every file that has no owner. Returns nothing when their number is not the confirmed one.
 * `onFinish` also runs after a failure, with the number of files that are already gone.
 */
export async function purgeAnonymousFiles(confirmedCount: number, onFinish: (deleted: number) => void) {
	// Later uploads are not part of what was confirmed.
	const ids = db
		.select({ id: files.id })
		.from(files)
		.where(isAnonymous)
		.all()
		.map(({ id }) => id);
	if (ids.length !== confirmedCount) return undefined;

	let deleted = 0;
	const affectedFolders = new Set<string>();
	const affectedTags = new Set<string>();
	try {
		for (let index = 0; index < ids.length; index += BATCH_SIZE) {
			const batch = deleteBatch(ids.slice(index, index + BATCH_SIZE));
			deleted += batch.deleted.length;
			for (const { uuid } of batch.affectedFolders) affectedFolders.add(uuid);
			for (const { uuid } of batch.affectedTags) affectedTags.add(uuid);
			await removeDeletedFiles(batch.deleted, batch.quarantined);
			await nextTurn();
		}
	} finally {
		onFinish(deleted);
		await invalidateQuarantineViews(
			[],
			[...affectedFolders].map((uuid) => ({ uuid })),
			[...affectedTags].map((uuid) => ({ uuid })),
		);
	}
	return deleted;
}

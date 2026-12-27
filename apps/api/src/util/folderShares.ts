import { desc, eq, type SQL, sql } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { folderShare, folders } from '@/db/schema/folders.ts';
import { forkShareOptions } from '@/db/schema/forkFolders.ts';

/**
 * A link is switched off by an upstream expiry in 1970, so every existing expiry check blocks it, and it stays
 * blocked on the upstream image. Another expiry means that the link was changed there, which switches it on again.
 */
const OFF_EXPIRY = new Date(0);
const isOff = sql`(${forkShareOptions.disabled_at} IS NOT NULL AND ${folderShare.expires_at} IS 0)`;

function selectShares(where: SQL) {
	return db
		.select({
			uuid: folderShare.uuid,
			identifier: folderShare.identifier,
			allowZipDownload: folderShare.allow_zip_download,
			expiresAt:
				sql<Date | null>`CASE WHEN ${isOff} THEN ${forkShareOptions.previous_expires_at} ELSE ${folderShare.expires_at} END`.mapWith(
					folderShare.expires_at,
				),
			enabled: sql<boolean>`NOT ${isOff}`.mapWith(Boolean),
			views: sql<number>`COALESCE(${forkShareOptions.views}, 0)`,
			createdAt: folderShare.created_at,
			updatedAt: folderShare.updated_at,
		})
		.from(folderShare)
		.leftJoin(forkShareOptions, eq(forkShareOptions.share_id, folderShare.id))
		.where(where);
}

export function listFolderShares(folderId: number) {
	return selectShares(eq(folderShare.folder_id, folderId)).orderBy(desc(folderShare.created_at)).all();
}

export function getFolderShare(shareUuid: string) {
	return selectShares(eq(folderShare.uuid, shareUuid)).get();
}

export function isShareNameTaken(identifier: string, exceptShareUuid?: string) {
	const share = db
		.select({ uuid: folderShare.uuid })
		.from(folderShare)
		.where(eq(folderShare.identifier, identifier))
		.get();
	return share !== undefined && share.uuid !== exceptShareUuid;
}

export function updateFolderShare(
	shareId: number,
	changes: {
		readonly allowZipDownload?: boolean | undefined;
		readonly enabled?: boolean | undefined;
		readonly expiresAt?: Date | null | undefined;
		readonly identifier?: string | undefined;
	},
) {
	db.transaction(
		(tx) => {
			const current = tx
				.select({
					off: sql<boolean>`${isOff}`.mapWith(Boolean),
					expiresAt: folderShare.expires_at,
					previousExpiresAt: forkShareOptions.previous_expires_at,
					disabledAt: forkShareOptions.disabled_at,
				})
				.from(folderShare)
				.leftJoin(forkShareOptions, eq(forkShareOptions.share_id, folderShare.id))
				.where(eq(folderShare.id, shareId))
				.get();
			if (!current) return;
			const off = changes.enabled === undefined ? current.off : !changes.enabled;
			const stored = current.off ? current.previousExpiresAt : current.expiresAt;
			const expiresAt = changes.expiresAt === undefined ? stored : changes.expiresAt;
			tx.update(folderShare)
				.set({
					expires_at: off ? OFF_EXPIRY : expiresAt,
					...(changes.identifier === undefined ? {} : { identifier: changes.identifier }),
					...(changes.allowZipDownload === undefined ? {} : { allow_zip_download: changes.allowZipDownload }),
				})
				.where(eq(folderShare.id, shareId))
				.run();
			if (!off && !current.disabledAt) return;
			const options = {
				disabled_at: off ? (current.off && current.disabledAt) || new Date() : null,
				previous_expires_at: off ? expiresAt : null,
			};
			tx.insert(forkShareOptions)
				.values({ share_id: shareId, ...options })
				.onConflictDoUpdate({ target: forkShareOptions.share_id, set: options })
				.run();
		},
		{ behavior: 'immediate' },
	);
}

/** Count one opened share page, unless the link is unavailable or the visitor owns the folder. */
export function countShareView(identifier: string, userId: number | undefined) {
	db.run(sql`
		INSERT INTO ${forkShareOptions} (share_id, views)
		SELECT ${folderShare.id}, 1 FROM ${folderShare}
		INNER JOIN ${folders} ON ${folders.id} = ${folderShare.folder_id}
		WHERE ${folderShare.identifier} = ${identifier}
			AND (${folderShare.expires_at} IS NULL OR ${folderShare.expires_at} > ${Date.now()})
			AND ${folders.user_id} IS NOT ${userId ?? -1}
		ON CONFLICT (share_id) DO UPDATE SET views = views + 1
	`);
}

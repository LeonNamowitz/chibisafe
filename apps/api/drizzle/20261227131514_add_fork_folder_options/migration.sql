CREATE TABLE `fork_folder_options` (
	`folder_id` integer PRIMARY KEY,
	`sort_order` text,
	CONSTRAINT `fk_fork_folder_options_folder_id_folders_id_fk` FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `fork_share_options` (
	`share_id` integer PRIMARY KEY,
	`views` integer DEFAULT 0 NOT NULL,
	`disabled_at` integer,
	`previous_expires_at` integer,
	`views_imported_at` integer,
	CONSTRAINT `fk_fork_share_options_share_id_folder_share_id_fk` FOREIGN KEY (`share_id`) REFERENCES `folder_share`(`id`) ON DELETE CASCADE
);

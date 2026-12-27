CREATE TABLE `short_links` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`uuid` text NOT NULL UNIQUE,
	`user_id` integer,
	`identifier` text NOT NULL UNIQUE,
	`destination` text NOT NULL,
	`views` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `fk_short_links_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `short_links_idx_user_created_at` ON `short_links` (`user_id`,`created_at`);
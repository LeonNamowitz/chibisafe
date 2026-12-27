CREATE TABLE `snippets` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`uuid` text NOT NULL UNIQUE,
	`user_id` integer,
	`identifier` text NOT NULL UNIQUE,
	`name` text NOT NULL,
	`description` text,
	`content` text NOT NULL,
	`language` text DEFAULT 'text' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `fk_snippets_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `snippets_idx_user_created_at` ON `snippets` (`user_id`,`created_at`);
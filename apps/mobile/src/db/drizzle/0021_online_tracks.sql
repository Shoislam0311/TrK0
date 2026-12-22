ALTER TABLE `tracks` ADD `source` text DEFAULT 'local' NOT NULL;--> statement-breakpoint
ALTER TABLE `tracks` ADD `external_id` text;--> statement-breakpoint
ALTER TABLE `tracks` ADD `online_artist` text;--> statement-breakpoint
ALTER TABLE `tracks` ADD `online_album` text;--> statement-breakpoint
ALTER TABLE `tracks` ADD `download_path` text;--> statement-breakpoint
CREATE TABLE `online_list` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`track_ids` text NOT NULL,
	`updated_at` integer NOT NULL
);

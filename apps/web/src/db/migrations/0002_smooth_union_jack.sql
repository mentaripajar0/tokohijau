CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`recipient_scope` text NOT NULL,
	`user_id` text,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`message` text NOT NULL,
	`link_url` text,
	`reference_id` text,
	`is_read` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_notifications_buyer` ON `notifications` (`recipient_scope`,`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_notifications_admin` ON `notifications` (`recipient_scope`,`created_at`);
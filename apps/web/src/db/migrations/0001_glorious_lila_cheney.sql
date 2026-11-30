CREATE TABLE `support_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`ticket_id` text NOT NULL,
	`sender_role` text NOT NULL,
	`sender_name` text NOT NULL,
	`sender_email` text NOT NULL,
	`message` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`ticket_id`) REFERENCES `support_tickets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_support_messages_ticket_created` ON `support_messages` (`ticket_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `support_tickets` (
	`id` text PRIMARY KEY NOT NULL,
	`ticket_code` text NOT NULL,
	`user_id` text NOT NULL,
	`user_email` text NOT NULL,
	`user_name` text NOT NULL,
	`subject` text NOT NULL,
	`category` text DEFAULT 'lainnya' NOT NULL,
	`invoice_code` text,
	`status` text DEFAULT 'open' NOT NULL,
	`last_message_preview` text DEFAULT '' NOT NULL,
	`last_message_at` integer NOT NULL,
	`unread_by_user` integer DEFAULT 0 NOT NULL,
	`unread_by_admin` integer DEFAULT 0 NOT NULL,
	`closed_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `support_tickets_ticket_code_unique` ON `support_tickets` (`ticket_code`);--> statement-breakpoint
CREATE INDEX `idx_support_tickets_user_updated` ON `support_tickets` (`user_id`,`last_message_at`);--> statement-breakpoint
CREATE INDEX `idx_support_tickets_status_updated` ON `support_tickets` (`status`,`last_message_at`);
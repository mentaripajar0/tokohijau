ALTER TABLE `products` ADD `use_manual_sold_count` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `manual_sold_count` integer DEFAULT 0 NOT NULL;
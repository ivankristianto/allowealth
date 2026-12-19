CREATE TABLE `account_cashflows` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`account_id` text NOT NULL,
	`created_by_user_id` text,
	`type` text NOT NULL,
	`amount` text NOT NULL,
	`currency` text NOT NULL,
	`flow_date` text NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `account_cashflows_ws_account_date_idx` ON `account_cashflows` (`workspace_id`,`account_id`,`flow_date`);--> statement-breakpoint
CREATE INDEX `account_cashflows_account_id_idx` ON `account_cashflows` (`account_id`);--> statement-breakpoint
CREATE INDEX `account_cashflows_created_by_user_id_idx` ON `account_cashflows` (`created_by_user_id`);--> statement-breakpoint
CREATE TABLE `exchange_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`created_by_user_id` text,
	`base_currency` text NOT NULL,
	`quote_currency` text NOT NULL,
	`month` text NOT NULL,
	`rate` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `exchange_rates_created_by_user_id_idx` ON `exchange_rates` (`created_by_user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `exchange_rates_ws_pair_month_unique` ON `exchange_rates` (`workspace_id`,`base_currency`,`quote_currency`,`month`);--> statement-breakpoint
CREATE TABLE `sinking_funds` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`created_by_user_id` text NOT NULL,
	`name` text NOT NULL,
	`target_amount` text NOT NULL,
	`monthly_allocation` text NOT NULL,
	`currency` text NOT NULL,
	`linked_category_id` text,
	`start_month` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`linked_category_id`) REFERENCES `budget_categories`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `sinking_funds_workspace_id_idx` ON `sinking_funds` (`workspace_id`);--> statement-breakpoint
CREATE INDEX `sinking_funds_created_by_user_id_idx` ON `sinking_funds` (`created_by_user_id`);--> statement-breakpoint
CREATE INDEX `sinking_funds_linked_category_id_idx` ON `sinking_funds` (`linked_category_id`);--> statement-breakpoint
ALTER TABLE `budget_categories` ADD `intent` text DEFAULT 'consumption' NOT NULL;
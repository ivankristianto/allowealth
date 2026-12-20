CREATE TABLE `account_rate_steps` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`account_id` text NOT NULL,
	`effective_from` text NOT NULL,
	`rate_pct` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `account_rate_steps_workspace_id_idx` ON `account_rate_steps` (`workspace_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `account_rate_steps_account_effective_unique` ON `account_rate_steps` (`account_id`,`effective_from`);--> statement-breakpoint
CREATE TABLE `account_schedule_overrides` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`account_id` text NOT NULL,
	`created_by_user_id` text,
	`month` text NOT NULL,
	`amount` text NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `account_schedule_overrides_ws_month_idx` ON `account_schedule_overrides` (`workspace_id`,`month`);--> statement-breakpoint
CREATE INDEX `account_schedule_overrides_created_by_user_id_idx` ON `account_schedule_overrides` (`created_by_user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `account_schedule_overrides_account_month_unique` ON `account_schedule_overrides` (`account_id`,`month`);--> statement-breakpoint
CREATE TABLE `account_schedules` (
	`account_id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`created_by_user_id` text,
	`instrument_group` text NOT NULL,
	`principal` text NOT NULL,
	`coupon_rate_pct` text,
	`frequency` text NOT NULL,
	`first_payment_date` text,
	`purchase_date` text NOT NULL,
	`maturity_date` text,
	`disposed_on` text,
	`purchase_price` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `account_schedules_workspace_id_idx` ON `account_schedules` (`workspace_id`);--> statement-breakpoint
CREATE INDEX `account_schedules_created_by_user_id_idx` ON `account_schedules` (`created_by_user_id`);--> statement-breakpoint
CREATE TABLE `schedule_receipts` (
	`transaction_id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`workspace_id` text NOT NULL,
	`created_by_user_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `schedule_receipts_ws_account_idx` ON `schedule_receipts` (`workspace_id`,`account_id`);--> statement-breakpoint
CREATE INDEX `schedule_receipts_account_id_idx` ON `schedule_receipts` (`account_id`);--> statement-breakpoint
CREATE INDEX `schedule_receipts_created_by_user_id_idx` ON `schedule_receipts` (`created_by_user_id`);
ALTER TABLE `accounts` ADD `statement_day` integer;--> statement-breakpoint
ALTER TABLE `accounts` ADD `due_day` integer;--> statement-breakpoint
ALTER TABLE `accounts` ADD `card_bills_from` text;--> statement-breakpoint
ALTER TABLE `transactions` ADD `card_statement_date` text;
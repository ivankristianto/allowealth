UPDATE `account_categories`
SET `sort_order` = `sort_order` + 1
WHERE `is_system` = 1
  AND `sort_order` >= 2
  AND NOT EXISTS (
    SELECT 1 FROM `account_categories` td
    WHERE td.`workspace_id` = `account_categories`.`workspace_id`
      AND td.`name` = 'Time Deposit'
      AND td.`is_system` = 1
  );
--> statement-breakpoint
UPDATE `account_categories`
SET `name` = 'Time Deposit', `is_system` = 1, `sort_order` = 2, `updated_at` = unixepoch()
WHERE `rowid` = (
    SELECT c.`rowid` FROM `account_categories` c
    WHERE c.`workspace_id` = `account_categories`.`workspace_id`
      AND c.`is_system` = 0
      AND c.`is_liability` = 0
      AND lower(trim(c.`name`)) IN ('time deposit', 'time deposits')
    ORDER BY c.`name` = 'Time Deposit' DESC, c.`rowid`
    LIMIT 1
  )
  AND NOT EXISTS (
    SELECT 1 FROM `account_categories` td
    WHERE td.`workspace_id` = `account_categories`.`workspace_id`
      AND td.`name` = 'Time Deposit'
      AND td.`rowid` <> `account_categories`.`rowid`
  );
--> statement-breakpoint
INSERT INTO `account_categories`
  (`id`, `workspace_id`, `created_by_user_id`, `name`, `description`, `is_liability`, `is_system`, `sort_order`, `created_at`, `updated_at`)
SELECT
  substr(lower(hex(randomblob(11))), 1, 21),
  first.`workspace_id`,
  first.`created_by_user_id`,
  'Time Deposit',
  'Fixed-term bank deposits',
  0,
  1,
  2,
  unixepoch(),
  unixepoch()
FROM `account_categories` first
WHERE first.`is_system` = 1
  AND first.`rowid` = (
    SELECT MIN(c.`rowid`) FROM `account_categories` c
    WHERE c.`workspace_id` = first.`workspace_id` AND c.`is_system` = 1
  )
  AND NOT EXISTS (
    SELECT 1 FROM `account_categories` td
    WHERE td.`workspace_id` = first.`workspace_id` AND td.`name` = 'Time Deposit'
  );
--> statement-breakpoint
UPDATE `accounts`
SET
  `type` = 'time_deposit',
  `account_class` = 'non_liquid',
  `category_id` = (
    SELECT td.`id` FROM `account_categories` td
    WHERE td.`workspace_id` = `accounts`.`workspace_id`
      AND td.`name` = 'Time Deposit'
      AND td.`is_system` = 1
  ),
  `updated_at` = unixepoch()
WHERE `type` = 'other'
  AND EXISTS (
    SELECT 1 FROM `account_categories` td
    WHERE td.`workspace_id` = `accounts`.`workspace_id`
      AND td.`name` = 'Time Deposit'
      AND td.`is_system` = 1
  )
  AND (
    EXISTS (
      SELECT 1 FROM `account_schedules` s
      WHERE s.`account_id` = `accounts`.`id` AND s.`instrument_group` = 'time_deposit'
    )
    OR EXISTS (
      SELECT 1 FROM `account_categories` c
      WHERE c.`id` = `accounts`.`category_id`
        AND lower(trim(c.`name`)) IN ('time deposit', 'time deposits')
    )
  );

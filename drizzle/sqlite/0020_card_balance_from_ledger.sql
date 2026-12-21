UPDATE `accounts`
SET
  `initial_balance` = (
    SELECT h.`balance` FROM `account_history` h
    WHERE h.`account_id` = `accounts`.`id`
      AND (h.`notes` IS NULL OR (h.`notes` NOT LIKE 'Transfer from %' AND h.`notes` NOT LIKE 'Transfer to %'))
      AND NOT (
        CAST(ROUND(h.`balance` * 100) AS INTEGER) = 0
        AND h.`recorded_at` = (SELECT MIN(f.`recorded_at`) FROM `account_history` f WHERE f.`account_id` = `accounts`.`id`)
      )
    ORDER BY h.`recorded_at` DESC, h.`rowid` DESC
    LIMIT 1
  ),
  `card_balance_as_of` = (
    SELECT date(h.`recorded_at`, 'unixepoch') FROM `account_history` h
    WHERE h.`account_id` = `accounts`.`id`
      AND (h.`notes` IS NULL OR (h.`notes` NOT LIKE 'Transfer from %' AND h.`notes` NOT LIKE 'Transfer to %'))
      AND NOT (
        CAST(ROUND(h.`balance` * 100) AS INTEGER) = 0
        AND h.`recorded_at` = (SELECT MIN(f.`recorded_at`) FROM `account_history` f WHERE f.`account_id` = `accounts`.`id`)
      )
    ORDER BY h.`recorded_at` DESC, h.`rowid` DESC
    LIMIT 1
  )
WHERE `type` = 'credit_card' AND `deleted_at` IS NULL
  AND EXISTS (
    SELECT 1 FROM `account_history` h
    WHERE h.`account_id` = `accounts`.`id`
      AND (h.`notes` IS NULL OR (h.`notes` NOT LIKE 'Transfer from %' AND h.`notes` NOT LIKE 'Transfer to %'))
      AND NOT (
        CAST(ROUND(h.`balance` * 100) AS INTEGER) = 0
        AND h.`recorded_at` = (SELECT MIN(f.`recorded_at`) FROM `account_history` f WHERE f.`account_id` = `accounts`.`id`)
      )
  );
--> statement-breakpoint
UPDATE `accounts`
SET `balance` = (
  SELECT CASE WHEN owed < 0 THEN '-' ELSE '' END || (ABS(owed) / 100) || '.' || printf('%02d', ABS(owed) % 100)
  FROM (
    SELECT CAST(ROUND(COALESCE(`accounts`.`initial_balance`, '0') * 100) AS INTEGER) + COALESCE((
      SELECT SUM(
        CASE
          WHEN t.`account_id` = `accounts`.`id` AND t.`to_account_id` IS `accounts`.`id` THEN 0
          WHEN t.`account_id` = `accounts`.`id` AND t.`type` = 'income' THEN -CAST(ROUND(t.`amount` * 100) AS INTEGER)
          WHEN t.`account_id` = `accounts`.`id` THEN CAST(ROUND(t.`amount` * 100) AS INTEGER)
          WHEN t.`to_account_id` = `accounts`.`id` AND t.`type` = 'transfer' THEN -CAST(ROUND(t.`amount` * 100) AS INTEGER)
          ELSE 0
        END
      )
      FROM `transactions` t
      WHERE t.`workspace_id` = `accounts`.`workspace_id`
        AND t.`deleted_at` IS NULL
        AND (t.`account_id` = `accounts`.`id` OR t.`to_account_id` = `accounts`.`id`)
        AND (`accounts`.`card_balance_as_of` IS NULL OR date(t.`transaction_date`, 'unixepoch') > `accounts`.`card_balance_as_of`)
    ), 0) AS owed
  )
)
WHERE `type` = 'credit_card' AND `deleted_at` IS NULL;

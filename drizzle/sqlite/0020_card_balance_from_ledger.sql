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
    ), 0) AS owed
  )
)
WHERE `type` = 'credit_card' AND `deleted_at` IS NULL;

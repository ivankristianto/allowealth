ALTER TABLE `account_history` ADD `transaction_id` text REFERENCES transactions(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `account_history` ADD `balance_change` text;--> statement-breakpoint
CREATE INDEX `account_history_transaction_id_idx` ON `account_history` (`transaction_id`);--> statement-breakpoint
WITH moved AS (
  SELECT t.`id`, t.`created_at`, t.`rowid` AS entry_order,
    COALESCE((
      SELECT json_extract(a.`old_value`, '$.amount') FROM `audit_logs` a
      WHERE a.`entity_type` = 'transaction' AND a.`entity_id` = t.`id` AND a.`action` = 'update'
        AND json_extract(a.`old_value`, '$.amount') IS NOT NULL
      ORDER BY a.`created_at`, a.`rowid` LIMIT 1
    ), t.`amount`) AS sent,
    t.`to_amount` AS received,
    COALESCE((
      SELECT json_extract(a.`old_value`, '$.account_id') FROM `audit_logs` a
      WHERE a.`entity_type` = 'transaction' AND a.`entity_id` = t.`id` AND a.`action` = 'update'
        AND json_extract(a.`old_value`, '$.account_id') IS NOT NULL
      ORDER BY a.`created_at`, a.`rowid` LIMIT 1
    ), t.`account_id`) AS from_id,
    COALESCE((
      SELECT json_extract(a.`old_value`, '$.to_account_id') FROM `audit_logs` a
      WHERE a.`entity_type` = 'transaction' AND a.`entity_id` = t.`id` AND a.`action` = 'update'
        AND json_extract(a.`old_value`, '$.to_account_id') IS NOT NULL
      ORDER BY a.`created_at`, a.`rowid` LIMIT 1
    ), t.`to_account_id`) AS to_id
  FROM `transactions` t
  WHERE t.`type` = 'transfer' AND t.`to_account_id` IS NOT NULL
    AND (t.`to_amount` IS NULL OR NOT EXISTS (
      SELECT 1 FROM `audit_logs` a
      WHERE a.`entity_type` = 'transaction' AND a.`entity_id` = t.`id` AND a.`action` = 'update'
        AND (json_extract(a.`old_value`, '$.amount') IS NOT NULL
          OR json_extract(a.`old_value`, '$.to_amount') IS NOT NULL
          OR json_extract(a.`old_value`, '$.account_id') IS NOT NULL
          OR json_extract(a.`old_value`, '$.to_account_id') IS NOT NULL)
    ))
),
neighbours AS (
  SELECT f.`id` AS from_row, g.`id` AS to_row, f.`account_id` AS from_id, g.`account_id` AS to_id,
    f.`recorded_at` AS at,
    DENSE_RANK() OVER (PARTITION BY f.`account_id`, g.`account_id`, f.`recorded_at` ORDER BY f.`rowid`) AS from_order,
    DENSE_RANK() OVER (PARTITION BY f.`account_id`, g.`account_id`, f.`recorded_at` ORDER BY g.`rowid`) AS to_order
  FROM `account_history` f
  JOIN `account_history` g ON g.`rowid` IN (f.`rowid` - 1, f.`rowid` + 1)
    AND g.`recorded_at` = f.`recorded_at` AND g.`notes` LIKE 'Transfer from %'
  WHERE f.`notes` LIKE 'Transfer to %'
),
pairs AS (
  SELECT * FROM neighbours WHERE from_order = to_order
),
candidates AS (
  SELECT m.*, p.from_row, p.to_row,
    DENSE_RANK() OVER (PARTITION BY m.from_id, m.to_id, m.`created_at` ORDER BY m.entry_order) AS transfer_order,
    DENSE_RANK() OVER (PARTITION BY m.`id` ORDER BY p.from_order) AS pair_order
  FROM moved m
  JOIN pairs p ON p.from_id = m.from_id AND p.to_id = m.to_id
    AND p.at BETWEEN m.`created_at` - 2 AND m.`created_at`
    AND p.at = (
      SELECT MAX(q.at) FROM pairs q
      WHERE q.from_id = m.from_id AND q.to_id = m.to_id AND q.at BETWEEN m.`created_at` - 2 AND m.`created_at`
    )
),
links AS (
  SELECT c.`id` AS transfer_id, c.from_row AS row_id, c.from_id AS account_id, c.sent AS amount, 1 AS leaving
  FROM candidates c WHERE c.transfer_order = c.pair_order
  UNION ALL
  SELECT c.`id`, c.to_row, c.to_id, COALESCE(c.received, c.sent), 0
  FROM candidates c WHERE c.transfer_order = c.pair_order
)
UPDATE `account_history`
SET `transaction_id` = l.transfer_id,
  `balance_change` = CASE WHEN l.leaving = (x.`account_class` <> 'debt') THEN '-' ELSE '' END || l.amount
FROM links l JOIN `accounts` x ON x.`id` = l.account_id
WHERE `account_history`.`id` = l.row_id;

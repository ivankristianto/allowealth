ALTER TABLE `account_history` ADD `transaction_id` text REFERENCES transactions(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `account_history` ADD `balance_change` text;--> statement-breakpoint
ALTER TABLE `account_history` ADD `transfer_side` text;--> statement-breakpoint
CREATE INDEX `account_history_transaction_id_idx` ON `account_history` (`transaction_id`);--> statement-breakpoint
WITH first_edits AS MATERIALIZED (
  SELECT `entity_id`, field, value,
    ROW_NUMBER() OVER (PARTITION BY `entity_id`, field ORDER BY `created_at`, position) AS edit_order
  FROM (
    SELECT a.`entity_id`, a.`created_at`, a.`rowid` AS position, f.`key` AS field, f.`value` AS value
    FROM `audit_logs` a, json_each(CASE WHEN json_valid(a.`old_value`) THEN a.`old_value` ELSE '{}' END) f
    WHERE a.`entity_type` = 'transaction' AND a.`action` = 'update'
      AND f.`key` IN ('amount', 'to_amount', 'account_id', 'to_account_id') AND f.`value` IS NOT NULL
  )
),
original_terms AS MATERIALIZED (
  SELECT `entity_id`,
    MAX(CASE WHEN field = 'amount' THEN value END) AS amount,
    MAX(CASE WHEN field = 'account_id' THEN value END) AS from_id,
    MAX(CASE WHEN field = 'to_account_id' THEN value END) AS to_id
  FROM first_edits WHERE edit_order = 1 GROUP BY `entity_id`
),
transfers AS MATERIALIZED (
  SELECT t.`id`, t.`created_at`, t.`rowid` AS entry_order,
    COALESCE(o.from_id, t.`account_id`) AS from_id,
    COALESCE(o.to_id, t.`to_account_id`) AS to_id,
    COALESCE(o.amount, t.`amount`) AS sent,
    COALESCE(t.`to_amount`, o.amount, t.`amount`) AS received
  FROM `transactions` t LEFT JOIN original_terms o ON o.`entity_id` = t.`id`
  WHERE t.`type` = 'transfer' AND t.`to_account_id` IS NOT NULL
    AND (t.`to_amount` IS NULL OR o.`entity_id` IS NULL)
),
history AS MATERIALIZED (
  SELECT `id`, `account_id`, `notes`, `recorded_at`, `rowid` AS position,
    CAST(ROUND(`balance` * 100) AS INTEGER)
      - LAG(CAST(ROUND(`balance` * 100) AS INTEGER)) OVER (PARTITION BY `account_id` ORDER BY `rowid`) AS change
  FROM `account_history`
),
neighbours AS (
  SELECT f.`id` AS from_row, g.`id` AS to_row, f.`account_id` AS from_id, g.`account_id` AS to_id,
    f.`recorded_at` AS at, f.position, f.change AS from_change, g.change AS to_change,
    DENSE_RANK() OVER (PARTITION BY f.`account_id`, g.`account_id`, f.`recorded_at` ORDER BY f.position) AS from_order,
    DENSE_RANK() OVER (PARTITION BY f.`account_id`, g.`account_id`, f.`recorded_at` ORDER BY g.position) AS to_order
  FROM history f
  JOIN history g ON g.position IN (f.position - 1, f.position + 1)
    AND g.`recorded_at` = f.`recorded_at` AND g.`notes` LIKE 'Transfer from %'
  WHERE f.`notes` LIKE 'Transfer to %'
),
pairs AS MATERIALIZED (
  SELECT *, ROW_NUMBER() OVER (
    PARTITION BY from_id, to_id, at, from_change, to_change ORDER BY position
  ) AS repeat_order
  FROM neighbours WHERE from_order = to_order
),
numbered_transfers AS MATERIALIZED (
  SELECT *, ROW_NUMBER() OVER (
    PARTITION BY from_id, to_id, `created_at`, sent, received ORDER BY entry_order
  ) AS repeat_order
  FROM transfers
),
candidates AS (
  SELECT t.*, p.from_row, p.to_row, p.from_change, p.to_change, p.position, t.`created_at` - p.at AS gap,
    COALESCE(
      ABS(p.from_change) = CAST(ROUND(t.sent * 100) AS INTEGER)
        AND ABS(p.to_change) = CAST(ROUND(t.received * 100) AS INTEGER),
      0
    ) AS amounts_match
  FROM pairs p
  JOIN numbered_transfers t ON t.from_id = p.from_id AND t.to_id = p.to_id
    AND t.`created_at` BETWEEN p.at AND p.at + 2 AND t.repeat_order = p.repeat_order
),
choices AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY from_row ORDER BY amounts_match DESC, gap, entry_order) AS for_pair,
    ROW_NUMBER() OVER (PARTITION BY `id` ORDER BY amounts_match DESC, gap, position) AS for_transfer
  FROM candidates
),
links AS (
  SELECT `id` AS transfer_id, from_row AS row_id, from_id AS account_id, sent AS amount, 1 AS leaving,
    from_change AS change, amounts_match OR ABS(from_change) = ABS(to_change) AS proven
  FROM choices WHERE for_pair = 1 AND for_transfer = 1
  UNION ALL
  SELECT `id`, to_row, to_id, received, 0, to_change, amounts_match OR ABS(from_change) = ABS(to_change)
  FROM choices WHERE for_pair = 1 AND for_transfer = 1
)
UPDATE `account_history`
SET `transaction_id` = l.transfer_id,
  `transfer_side` = CASE WHEN l.leaving THEN 'from' ELSE 'to' END,
  `balance_change` = CASE
    WHEN l.proven AND l.change <> 0 THEN
      CASE WHEN l.change < 0 THEN '-' ELSE '' END || (ABS(l.change) / 100) || '.' || printf('%02d', ABS(l.change) % 100)
    ELSE CASE WHEN l.leaving = (x.`account_class` <> 'debt') THEN '-' ELSE '' END || l.amount
  END
FROM links l JOIN `accounts` x ON x.`id` = l.account_id
WHERE `account_history`.`id` = l.row_id;

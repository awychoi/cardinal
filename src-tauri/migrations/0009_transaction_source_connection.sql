-- Migration 9: record which connection produced each provider transaction so
-- a re-linked Item can reuse preserved account history without duplicating it.
-- Backfill from the account's source mapping; an existing account normally has
-- one source, or an active source plus older unlinked ones.
ALTER TABLE transactions ADD COLUMN source_connection_id TEXT
    REFERENCES connections(id) ON DELETE SET NULL;

UPDATE transactions
SET source_connection_id = (
    SELECT s.connection_id
    FROM account_sources s
    WHERE s.account_id = transactions.account_id
    ORDER BY (s.unlinked_at IS NULL) DESC, s.linked_at DESC
    LIMIT 1
)
WHERE source_kind = 'provider' AND source_connection_id IS NULL;

CREATE INDEX transactions_source_connection_idx
    ON transactions (source_connection_id);

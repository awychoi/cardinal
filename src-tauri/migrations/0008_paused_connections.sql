-- Migration 8: pause a Plaid connection without removing its Item. SQLite
-- cannot widen the status CHECK in place, so rebuild the table and recreate
-- its index. The migration runner disables foreign-key actions for the rebuild.
CREATE TABLE connections_next (
    id TEXT PRIMARY KEY CHECK (length(id) = 36),
    provider TEXT NOT NULL CHECK (provider IN ('plaid', 'mock')),
    environment TEXT NOT NULL CHECK (environment IN ('sandbox', 'production', 'demo')),
    institution_id TEXT CHECK (institution_id IS NULL OR length(institution_id) BETWEEN 1 AND 64),
    institution_name TEXT CHECK (institution_name IS NULL OR length(institution_name) BETWEEN 1 AND 120),
    credential_ref TEXT NOT NULL CHECK (length(credential_ref) = 36),
    status TEXT NOT NULL CHECK (status IN (
        'healthy',
        'reconnect_required',
        'error',
        'disconnected',
        'paused'
    )),
    last_attempt_at TEXT CHECK (last_attempt_at IS NULL OR length(last_attempt_at) = 20),
    last_success_at TEXT CHECK (last_success_at IS NULL OR length(last_success_at) = 20),
    cursor TEXT CHECK (cursor IS NULL OR length(cursor) <= 4096),
    sanitized_error TEXT CHECK (sanitized_error IS NULL OR length(sanitized_error) <= 256),
    last_remote_revocation_at TEXT CHECK (last_remote_revocation_at IS NULL OR length(last_remote_revocation_at) = 20),
    created_at TEXT NOT NULL CHECK (length(created_at) = 20),
    updated_at TEXT NOT NULL CHECK (length(updated_at) = 20)
) STRICT;

INSERT INTO connections_next (
    id,
    provider,
    environment,
    institution_id,
    institution_name,
    credential_ref,
    status,
    last_attempt_at,
    last_success_at,
    cursor,
    sanitized_error,
    last_remote_revocation_at,
    created_at,
    updated_at
)
SELECT
    id,
    provider,
    environment,
    institution_id,
    institution_name,
    credential_ref,
    status,
    last_attempt_at,
    last_success_at,
    cursor,
    sanitized_error,
    last_remote_revocation_at,
    created_at,
    updated_at
FROM connections;

DROP TABLE connections;

ALTER TABLE connections_next RENAME TO connections;

CREATE INDEX connections_status_idx ON connections (status);

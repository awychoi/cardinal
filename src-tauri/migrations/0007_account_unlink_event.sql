-- Migration 7: allow account unlink security events. SQLite cannot widen a
-- CHECK constraint in place, so rebuild the table and recreate its indexes.
CREATE TABLE security_events_next (
    id TEXT PRIMARY KEY CHECK (length(id) = 36),
    event_type TEXT NOT NULL CHECK (event_type IN (
        'vault_created', 'unlock_success', 'unlock_failure', 'lock',
        'backup_created', 'backup_verified', 'backup_failed',
        'restore_started', 'restore_succeeded', 'restore_failed',
        'export', 'rekey', 'credential_added', 'credential_removed',
        'account_unlinked',
        'integrity_failure', 'single_instance_rejected',
        'migration_applied', 'migration_failed', 'demo_reset', 'delete_all',
        'sync_started', 'sync_finished', 'settings_changed'
    )),
    outcome TEXT NOT NULL CHECK (outcome IN ('success', 'failure', 'info')),
    created_at TEXT NOT NULL CHECK (length(created_at) = 20),
    metadata_json TEXT CHECK (metadata_json IS NULL OR length(metadata_json) <= 1024)
) STRICT;

INSERT INTO security_events_next (id, event_type, outcome, created_at, metadata_json)
SELECT id, event_type, outcome, created_at, metadata_json FROM security_events;

DROP TABLE security_events;

ALTER TABLE security_events_next RENAME TO security_events;

CREATE INDEX security_events_created_idx ON security_events (created_at DESC);
CREATE INDEX security_events_type_idx ON security_events (event_type, created_at DESC);

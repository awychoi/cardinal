/**
 * User-facing labels for security-event slugs. Unknown future events still get
 * readable text instead of raw snake_case.
 */
const EVENT_LABELS: Record<string, string> = {
  vault_created: "Vault created",
  unlock_success: "Vault unlocked",
  unlock_failure: "Unlock failed",
  lock: "Vault locked",
  backup_created: "Backup created",
  backup_verified: "Backup verified",
  backup_failed: "Backup failed",
  restore_started: "Restore started",
  restore_succeeded: "Restore completed",
  restore_failed: "Restore failed",
  export: "Ledger exported",
  rekey: "Passphrase changed",
  credential_added: "Bank credentials added",
  credential_removed: "Bank credentials removed",
  account_unlinked: "Bank account unlinked",
  integrity_failure: "Integrity check failed",
  single_instance_rejected: "Second launch blocked",
  migration_applied: "Ledger upgraded",
  migration_failed: "Ledger upgrade failed",
  demo_reset: "Demo data reset",
  delete_all: "All data erased",
  sync_started: "Sync started",
  sync_finished: "Sync finished",
  settings_changed: "Settings changed",
};

export function securityEventLabel(eventType: string): string {
  const known = EVENT_LABELS[eventType];
  if (known) return known;
  const words = eventType
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
  if (words.length === 0) return "Security event";
  const [first, ...rest] = words;
  return [first.charAt(0).toUpperCase() + first.slice(1), ...rest].join(" ");
}

const OUTCOME_LABELS: Record<string, string> = {
  success: "Success",
  failure: "Failure",
  info: "Info",
};

export function securityOutcomeLabel(outcome: string): string {
  const known = OUTCOME_LABELS[outcome];
  if (known) return known;
  return outcome.length > 0 ? `${outcome[0].toUpperCase()}${outcome.slice(1)}` : outcome;
}

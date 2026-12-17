//! Provider sync engine. Cursor advancement is transactional with page writes;
//! provider errors and vault locks stop without inventing or deleting data.

use std::time::Instant;

use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;
use uuid::Uuid;

use crate::domain::dates::{choose_reporting_date, format_date, parse_date, DateSource};
use crate::domain::text::{
    clean_text, normalize_merchant, MAX_CATEGORY_CHARS, MAX_DESCRIPTION_CHARS,
};
use crate::error::{AppError, AppResult};
use crate::providers::mock::MockProvider;
use crate::providers::plaid::{
    load_access_token, load_credentials, PlaidClient, PlaidEnvironment, PlaidProvider,
};
use crate::providers::{
    Capability, ProviderAccount, ProviderBalance, ProviderClient, ProviderErrorKind,
    ProviderLiability, ProviderTransaction,
};
use crate::state::AppState;
use crate::storage::events::record_event;
use crate::storage::ledger::LedgerQuery;
use crate::storage::time::now_rfc3339;

const MAX_PAGES: usize = 100;

#[derive(Debug, Clone)]
pub struct ConnectionRow {
    id: String,
    provider: String,
    environment: String,
    institution_id: Option<String>,
    institution_name: Option<String>,
    cursor: Option<String>,
    status: String,
    #[allow(dead_code)]
    credential_ref: String,
}

#[derive(Debug, Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncRuntimeStatus {
    pub running: bool,
    pub last_result: Option<String>,
    pub last_skip_reason: Option<String>,
    pub last_attempt_at: Option<String>,
    pub last_finished_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionSyncResult {
    pub connection_id: String,
    pub institution: String,
    pub status: String,
    pub transactions_added: i64,
    pub transactions_modified: i64,
    pub transactions_removed: i64,
    pub balances_written: i64,
    pub liabilities_status: String,
    pub error_code: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncSummary {
    pub accepted: bool,
    pub skip_reason: Option<String>,
    pub results: Vec<ConnectionSyncResult>,
    pub started_at: String,
    pub finished_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionAccountView {
    pub account_id: String,
    pub display_name: String,
    pub issuer: String,
    pub last_four: Option<String>,
    pub account_type: String,
    pub currency: String,
    pub archived: bool,
    pub transaction_count: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionView {
    pub id: String,
    pub provider: String,
    pub environment: String,
    pub institution_name: Option<String>,
    pub status: String,
    pub last_attempt_at: Option<String>,
    pub last_success_at: Option<String>,
    pub sanitized_error: Option<String>,
    pub has_cursor: bool,
    pub account_count: i64,
    /// True when a provider access token is present for this connection. A
    /// cross-vault/fresh restore deliberately resets the reference and deletes
    /// the old token, so the UI must offer a new link instead of update mode.
    pub has_token: bool,
    /// Accounts still linked to this connection. Unlinked accounts keep their
    /// history but disappear from this list and are skipped by sync.
    pub accounts: Vec<ConnectionAccountView>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStepView {
    pub stream: String,
    pub status: String,
    pub items_added: i64,
    pub items_modified: i64,
    pub items_removed: i64,
    pub sanitized_error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncRunView {
    pub id: String,
    pub connection_id: String,
    pub institution_name: Option<String>,
    pub trigger: String,
    pub status: String,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub error_code: Option<String>,
    pub steps: Vec<SyncStepView>,
}

pub fn sync_now(state: &AppState, trigger: &str) -> AppResult<SyncSummary> {
    let started_at = now_rfc3339();
    let _guard = match state.sync_gate.try_lock() {
        Ok(guard) => guard,
        Err(_) => {
            let mut runtime = state.sync_runtime.lock().map_err(|_| AppError::Internal)?;
            runtime.last_skip_reason = Some("already_running".into());
            return Ok(SyncSummary {
                accepted: false,
                skip_reason: Some("already_running".into()),
                results: vec![],
                started_at: started_at.clone(),
                finished_at: started_at,
            });
        }
    };
    {
        let mut runtime = state.sync_runtime.lock().map_err(|_| AppError::Internal)?;
        runtime.running = true;
        runtime.last_attempt_at = Some(now_rfc3339());
        runtime.last_skip_reason = None;
    }
    let result = sync_all_inner(state, trigger);
    {
        let mut runtime = state.sync_runtime.lock().map_err(|_| AppError::Internal)?;
        runtime.running = false;
        runtime.last_finished_at = Some(now_rfc3339());
        match &result {
            Ok(summary) => {
                runtime.last_result = Some(
                    if summary.accepted {
                        "completed"
                    } else {
                        "skipped"
                    }
                    .into(),
                );
                if let Some(reason) = &summary.skip_reason {
                    runtime.last_skip_reason = Some(reason.clone());
                }
            }
            Err(_) => runtime.last_result = Some("failed".into()),
        }
    }
    result
}

fn sync_all_inner(state: &AppState, trigger: &str) -> AppResult<SyncSummary> {
    let started_at = now_rfc3339();
    let connections = match state.with_db(|conn, _h, _s| load_connections(conn)) {
        Ok(connections) => connections,
        Err(AppError::Locked) => {
            return Ok(SyncSummary {
                accepted: false,
                skip_reason: Some("vault_locked".into()),
                results: vec![],
                started_at: started_at.clone(),
                finished_at: now_rfc3339(),
            });
        }
        Err(error) => return Err(error),
    };
    if connections.is_empty() {
        return Ok(SyncSummary {
            accepted: true,
            skip_reason: Some("no_connections".into()),
            results: vec![],
            started_at: started_at.clone(),
            finished_at: now_rfc3339(),
        });
    }
    let mut results = Vec::new();
    for connection in connections {
        // A restored connection must be re-authorised before any provider call.
        // It is not a failure of the connection itself: no network request is
        // made and no sync run is recorded.
        if connection.status == "reconnect_required" {
            results.push(ConnectionSyncResult {
                connection_id: connection.id,
                institution: connection
                    .institution_name
                    .unwrap_or_else(|| "Provider".into()),
                status: "failed".into(),
                transactions_added: 0,
                transactions_modified: 0,
                transactions_removed: 0,
                balances_written: 0,
                liabilities_status: "skipped".into(),
                error_code: Some("reconnect_required".into()),
            });
            continue;
        }
        match sync_connection(state, &connection, trigger) {
            Ok(result) => results.push(result),
            Err(AppError::Locked) => {
                return Ok(SyncSummary {
                    accepted: false,
                    skip_reason: Some("vault_locked".into()),
                    results,
                    started_at: started_at.clone(),
                    finished_at: now_rfc3339(),
                });
            }
            Err(_) => {
                results.push(ConnectionSyncResult {
                    connection_id: connection.id,
                    institution: connection
                        .institution_name
                        .unwrap_or_else(|| "Provider".into()),
                    status: "failed".into(),
                    transactions_added: 0,
                    transactions_modified: 0,
                    transactions_removed: 0,
                    balances_written: 0,
                    liabilities_status: "skipped".into(),
                    error_code: Some("sync_failed".into()),
                });
            }
        }
    }
    Ok(SyncSummary {
        accepted: true,
        skip_reason: None,
        results,
        started_at,
        finished_at: now_rfc3339(),
    })
}

fn load_connections(conn: &Connection) -> AppResult<Vec<ConnectionRow>> {
    let mut stmt = conn.prepare(
        "SELECT id, provider, environment, institution_id, institution_name, cursor, status, credential_ref \
         FROM connections WHERE status NOT IN ('disconnected', 'paused') \
         ORDER BY institution_name, id",
    )?;
    let rows = stmt
        .query_map([], |row| {
            Ok(ConnectionRow {
                id: row.get(0)?,
                provider: row.get(1)?,
                environment: row.get(2)?,
                institution_id: row.get(3)?,
                institution_name: row.get(4)?,
                cursor: row.get(5)?,
                status: row.get(6)?,
                credential_ref: row.get(7)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

fn provider_for(
    state: &AppState,
    connection: &ConnectionRow,
) -> AppResult<Box<dyn ProviderClient>> {
    match connection.provider.as_str() {
        "mock" => Ok(Box::new(MockProvider::default())),
        "plaid" => {
            let environment = PlaidEnvironment::parse(&connection.environment)
                .ok_or(AppError::Blocked("unsupported Plaid environment"))?;
            let credentials = load_credentials(state.credentials.as_ref(), environment)?
                .ok_or(AppError::ProviderNotConfigured)?;
            let token = load_access_token(state.credentials.as_ref(), &connection.credential_ref)?
                .ok_or(AppError::ProviderNotConfigured)?;
            let client = PlaidClient::new(credentials, Some(token))
                .map_err(|_| AppError::ProviderNotConfigured)?;
            Ok(Box::new(PlaidProvider::new(client)))
        }
        _ => Err(AppError::Blocked("unsupported provider")),
    }
}

fn sync_connection(
    state: &AppState,
    connection: &ConnectionRow,
    trigger: &str,
) -> AppResult<ConnectionSyncResult> {
    if connection.status == "reconnect_required" {
        return Err(AppError::Blocked(
            "this connection must be reconnected before it can sync",
        ));
    }
    if connection.status == "paused" {
        return Err(AppError::Blocked("this connection is paused"));
    }
    let client = provider_for(state, connection)?;
    let result = sync_connection_with_client(state, connection, client.as_ref(), trigger);
    result
}

pub fn sync_connection_now(
    state: &AppState,
    connection_id: &str,
    trigger: &str,
) -> AppResult<ConnectionSyncResult> {
    let _guard = state
        .sync_gate
        .try_lock()
        .map_err(|_| AppError::Blocked("a sync is already running"))?;
    let connection = connection_by_id(state, connection_id)?;
    sync_connection(state, &connection, trigger)
}

struct RunTracker {
    run_id: String,
    steps: Vec<(String, String, i64, i64, i64, Option<String>)>,
}

fn start_run(state: &AppState, connection: &ConnectionRow, trigger: &str) -> AppResult<RunTracker> {
    state.with_db(|conn, _h, _s| {
        let run_id = Uuid::new_v4().to_string();
        let now = now_rfc3339();
        conn.execute(
            "INSERT INTO sync_runs (id, connection_id, trigger, started_at, finished_at, status, error_code, skip_reason) \
             VALUES (?1, ?2, ?3, ?4, NULL, 'running', NULL, NULL)",
            rusqlite::params![run_id, connection.id, trigger, now],
        )?;
        conn.execute(
            "UPDATE sync_runs SET status = 'failed', finished_at = ?1, error_code = 'interrupted' \
             WHERE connection_id = ?2 AND status = 'running' AND id <> ?3",
            rusqlite::params![now, connection.id, run_id],
        )?;
        conn.execute(
            "UPDATE connections SET last_attempt_at = ?2, updated_at = ?2 WHERE id = ?1",
            rusqlite::params![connection.id, now],
        )?;
        for stream in ["transactions", "balances", "liabilities"] {
            conn.execute(
                "INSERT OR IGNORE INTO sync_steps (id, run_id, stream, status, items_added, items_modified, items_removed, provider_as_of, sanitized_error, started_at, finished_at) \
                 VALUES (?1, ?2, ?3, 'pending', 0, 0, 0, NULL, NULL, ?4, NULL)",
                rusqlite::params![Uuid::new_v4().to_string(), run_id, stream, now],
            )?;
        }
        let _ = record_event(
            conn,
            "sync_started",
            "info",
            Some(serde_json::json!({ "trigger": trigger })),
        );
        Ok(RunTracker { run_id, steps: Vec::new() })
    })
}

#[allow(clippy::too_many_arguments)]
fn finish_step(
    state: &AppState,
    run: &mut RunTracker,
    stream: &str,
    status: &str,
    added: i64,
    modified: i64,
    removed: i64,
    error: Option<&str>,
) -> AppResult<()> {
    state.with_db(|conn, _h, _s| {
        conn.execute(
            "UPDATE sync_steps SET status = ?2, items_added = ?3, items_modified = ?4, \
                items_removed = ?5, sanitized_error = ?6, finished_at = ?7 \
             WHERE run_id = ?1 AND stream = ?8",
            rusqlite::params![
                run.run_id,
                status,
                added,
                modified,
                removed,
                error,
                now_rfc3339(),
                stream
            ],
        )?;
        Ok(())
    })?;
    run.steps.push((
        stream.to_string(),
        status.to_string(),
        added,
        modified,
        removed,
        error.map(str::to_string),
    ));
    Ok(())
}

#[derive(Default)]
struct AccountLinks {
    linked: std::collections::HashMap<String, String>,
    /// Provider account IDs the user deliberately unlinked. Sync must neither
    /// recreate them nor write transactions, balances, or liabilities for them.
    unlinked: std::collections::HashSet<String>,
}

fn account_last_four(mask: &str) -> Option<String> {
    let digits = mask
        .chars()
        .filter(|c| c.is_ascii_digit())
        .collect::<String>();
    if digits.len() >= 4 {
        Some(digits[digits.len() - 4..].to_string())
    } else {
        None
    }
}

fn normalized_account_type(value: &str) -> &str {
    match value {
        "credit_card" | "charge_card" | "line_of_credit" | "checking" | "savings"
        | "depository" => value,
        _ => "other",
    }
}

/// Accounts preserved from a removed connection that look like the provider
/// account being linked again. Reusing one keeps its local history instead of
/// creating a duplicate account next to it.
fn legacy_account_candidates(
    conn: &Connection,
    connection: &ConnectionRow,
    account: &ProviderAccount,
) -> AppResult<Vec<String>> {
    let display_name =
        clean_text(&account.name, 120, false).unwrap_or_else(|_| "Provider account".into());
    let last_four = account_last_four(&account.mask);
    let account_type = normalized_account_type(&account.account_type);
    let mut stmt = conn.prepare(
        "SELECT s.account_id \
         FROM account_sources s \
         JOIN connections c ON c.id = s.connection_id \
         JOIN accounts a ON a.id = s.account_id \
         WHERE c.provider = ?1 \
           AND c.environment = ?2 \
           AND c.status = 'disconnected' \
           AND c.id <> ?3 \
           AND a.source_kind = 'provider' \
           AND NOT EXISTS ( \
             SELECT 1 FROM account_sources active \
             JOIN connections active_connection ON active_connection.id = active.connection_id \
             WHERE active.account_id = a.id AND active_connection.status <> 'disconnected' \
           ) \
           AND ( \
             (?4 IS NOT NULL AND c.institution_id IS NOT NULL AND c.institution_id = ?4) \
             OR (c.institution_name IS NOT NULL AND ?5 IS NOT NULL \
                 AND lower(c.institution_name) = lower(?5) \
                 AND (c.institution_id IS NULL OR ?4 IS NULL)) \
           ) \
           AND ( \
             s.provider_account_id = ?6 \
             OR (?7 IS NOT NULL AND (s.provider_mask = ?7 OR a.last_four = ?7) \
                 AND a.account_type = ?8 AND a.currency = ?9) \
             OR (lower(a.display_name) = lower(?10) \
                 AND a.account_type = ?8 AND a.currency = ?9) \
           ) \
           AND (a.archived = 0 OR EXISTS ( \
             SELECT 1 FROM transactions t WHERE t.account_id = a.id AND t.removed = 0)) \
         ORDER BY \
           CASE WHEN s.provider_account_id = ?6 THEN 0 ELSE 1 END, \
           CASE WHEN ?7 IS NOT NULL AND (s.provider_mask = ?7 OR a.last_four = ?7) \
                THEN 0 ELSE 1 END, \
           s.unlinked_at DESC, s.linked_at DESC",
    )?;
    let rows = stmt.query_map(
        rusqlite::params![
            connection.provider,
            connection.environment,
            connection.id,
            connection.institution_id,
            connection.institution_name,
            account.provider_account_id,
            last_four,
            account_type,
            account.currency,
            display_name
        ],
        |row| row.get::<_, String>(0),
    )?;
    let mut ids = Vec::new();
    for row in rows {
        let id = row?;
        if !ids.contains(&id) {
            ids.push(id);
        }
    }
    Ok(ids)
}

type OverrideFields = (
    Option<String>,
    Option<String>,
    Option<String>,
    Option<i64>,
    Option<String>,
);

fn merge_legacy_override(conn: &Connection, old_id: &str, new_id: &str) -> AppResult<()> {
    let old: Option<OverrideFields> = conn
        .query_row(
            "SELECT merchant_alias, category, type_correction, excluded, notes \
             FROM transaction_overrides WHERE transaction_id = ?1",
            [old_id],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ))
            },
        )
        .optional()?;
    let Some((merchant_alias, category, type_correction, excluded, notes)) = old else {
        return Ok(());
    };
    let existing: Option<String> = conn
        .query_row(
            "SELECT transaction_id FROM transaction_overrides WHERE transaction_id = ?1",
            [new_id],
            |row| row.get(0),
        )
        .optional()?;
    if existing.is_some() {
        conn.execute(
            "UPDATE transaction_overrides SET \
                merchant_alias = COALESCE(merchant_alias, ?2), \
                category = COALESCE(category, ?3), \
                type_correction = COALESCE(type_correction, ?4), \
                excluded = COALESCE(excluded, ?5), \
                notes = COALESCE(notes, ?6) \
             WHERE transaction_id = ?1",
            rusqlite::params![
                new_id,
                merchant_alias,
                category,
                type_correction,
                excluded,
                notes
            ],
        )?;
    } else {
        conn.execute(
            "UPDATE transaction_overrides SET transaction_id = ?2 WHERE transaction_id = ?1",
            rusqlite::params![old_id, new_id],
        )?;
    }
    Ok(())
}

type TransactionContentKey = (String, i64, String, String);

fn merge_legacy_account(
    conn: &Connection,
    current_account_id: &str,
    legacy_account_id: &str,
    now: &str,
) -> AppResult<()> {
    let mut exact = std::collections::HashMap::new();
    let mut by_content: std::collections::HashMap<TransactionContentKey, Vec<(String, bool)>> =
        std::collections::HashMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, provider_transaction_id, reporting_date, amount_minor, currency, \
                merchant_normalized, pending \
             FROM transactions \
             WHERE account_id = ?1 AND source_kind = 'provider' AND removed = 0 \
               AND provider_transaction_id IS NOT NULL",
        )?;
        let rows = stmt.query_map([current_account_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
                row.get::<_, i64>(6)? != 0,
            ))
        })?;
        for row in rows {
            let (id, provider_id, date, amount, currency, merchant, pending) = row?;
            exact.insert(provider_id, id.clone());
            by_content
                .entry((date, amount, currency, merchant))
                .or_default()
                .push((id, pending));
        }
    }

    let legacy = {
        let mut stmt = conn.prepare(
            "SELECT id, provider_transaction_id, reporting_date, amount_minor, currency, \
                merchant_normalized, pending \
             FROM transactions \
             WHERE account_id = ?1 AND source_kind = 'provider' AND removed = 0 \
               AND provider_transaction_id IS NOT NULL",
        )?;
        let rows = stmt.query_map([legacy_account_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
                row.get::<_, bool>(6)?,
            ))
        })?;
        rows.collect::<Result<Vec<_>, _>>()?
    };

    for (old_id, old_provider_id, date, amount, currency, merchant, pending) in legacy {
        let key = (date, amount, currency, merchant);
        let matched = if let Some(new_id) = exact.get(&old_provider_id).cloned() {
            if let Some(candidates) = by_content.get_mut(&key) {
                candidates.retain(|(candidate, _)| candidate != &new_id);
            }
            Some(new_id)
        } else {
            let candidates = by_content.get_mut(&key);
            candidates.and_then(|candidates| {
                let position = candidates
                    .iter()
                    .position(|(_, candidate_pending)| *candidate_pending == pending)
                    .or_else(|| (!candidates.is_empty()).then_some(0))?;
                Some(candidates.remove(position).0)
            })
        };
        if let Some(new_id) = matched {
            merge_legacy_override(conn, &old_id, &new_id)?;
            conn.execute("DELETE FROM transactions WHERE id = ?1", [&old_id])?;
        } else {
            conn.execute(
                "UPDATE transactions SET account_id = ?2 WHERE id = ?1",
                rusqlite::params![old_id, current_account_id],
            )?;
        }
    }
    conn.execute(
        "UPDATE transactions SET account_id = ?2 \
         WHERE account_id = ?1 AND source_kind <> 'provider'",
        rusqlite::params![legacy_account_id, current_account_id],
    )?;
    conn.execute(
        "UPDATE accounts SET archived = 1, updated_at = ?2 WHERE id = ?1",
        rusqlite::params![legacy_account_id, now],
    )?;
    Ok(())
}

fn ensure_accounts(
    conn: &Connection,
    connection: &ConnectionRow,
    accounts: &[ProviderAccount],
) -> AppResult<AccountLinks> {
    let now = now_rfc3339();
    let mut links = AccountLinks::default();
    let mut claimed = std::collections::HashSet::new();
    for account in accounts {
        let existing: Option<(String, Option<String>)> = conn
            .query_row(
                "SELECT account_id, unlinked_at FROM account_sources \
                 WHERE connection_id = ?1 AND provider_account_id = ?2",
                rusqlite::params![connection.id, account.provider_account_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .ok();
        if let Some((id, unlinked_at)) = existing {
            if unlinked_at.is_none() {
                while let Some(legacy_id) = legacy_account_candidates(conn, connection, account)?
                    .into_iter()
                    .find(|candidate| !claimed.contains(candidate))
                {
                    claimed.insert(legacy_id.clone());
                    merge_legacy_account(conn, &id, &legacy_id, &now)?;
                }
                links.linked.insert(account.provider_account_id.clone(), id);
            } else {
                links.unlinked.insert(account.provider_account_id.clone());
            }
            continue;
        }

        if let Some(legacy_id) = legacy_account_candidates(conn, connection, account)?
            .into_iter()
            .find(|candidate| !claimed.contains(candidate))
        {
            claimed.insert(legacy_id.clone());
            conn.execute(
                "INSERT INTO account_sources (id, account_id, connection_id, provider_account_id, provider_mask, linked_at, unlinked_at) \
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL)",
                rusqlite::params![
                    Uuid::new_v4().to_string(),
                    legacy_id,
                    connection.id,
                    account.provider_account_id,
                    account.mask,
                    now
                ],
            )?;
            links
                .linked
                .insert(account.provider_account_id.clone(), legacy_id);
            continue;
        }

        let id = Uuid::new_v4().to_string();
        let issuer = connection
            .institution_name
            .clone()
            .unwrap_or_else(|| "Provider".to_string());
        let last_four = account_last_four(&account.mask);
        let account_type = normalized_account_type(&account.account_type);
        conn.execute(
            "INSERT INTO accounts (id, issuer, display_name, last_four, account_type, currency, \
                credit_limit_minor, include_in_overview, archived, source_kind, created_at, updated_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, 1, 0, 'provider', ?7, ?7)",
            rusqlite::params![
                id,
                issuer,
                clean_text(&account.name, 120, false).unwrap_or_else(|_| "Provider account".into()),
                last_four,
                account_type,
                account.currency,
                now
            ],
        )?;
        conn.execute(
            "INSERT INTO account_sources (id, account_id, connection_id, provider_account_id, provider_mask, linked_at, unlinked_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL)",
            rusqlite::params![
                Uuid::new_v4().to_string(),
                id,
                connection.id,
                account.provider_account_id,
                account.mask,
                now
            ],
        )?;
        links.linked.insert(account.provider_account_id.clone(), id);
    }
    Ok(links)
}

fn apply_page(
    conn: &Connection,
    connection: &ConnectionRow,
    accounts: &AccountLinks,
    changes: &[ProviderTransaction],
    next_cursor: Option<&str>,
) -> AppResult<(i64, i64, i64)> {
    let now = now_rfc3339();
    let tx = conn.unchecked_transaction()?;
    let mut added = 0;
    let mut modified = 0;
    let mut removed = 0;
    for change in changes {
        if change.removed {
            // An unlinked account's history is no longer provider-owned.
            if accounts.unlinked.contains(&change.provider_account_id) {
                continue;
            }
            if let Ok(id) = tx.query_row(
                "SELECT id FROM transactions WHERE provider_transaction_id = ?1 AND removed = 0",
                [&change.provider_transaction_id],
                |row| row.get::<_, String>(0),
            ) {
                tx.execute(
                    "UPDATE transactions SET removed = 1, updated_at = ?2 WHERE id = ?1",
                    rusqlite::params![id, now],
                )?;
                removed += 1;
            }
            continue;
        }
        let Some(account_id) = accounts.linked.get(&change.provider_account_id) else {
            continue;
        };
        let exact_existing: Option<String> = tx
            .query_row(
                "SELECT id FROM transactions WHERE account_id = ?1 AND provider_transaction_id = ?2",
                rusqlite::params![account_id, change.provider_transaction_id],
                |row| row.get(0),
            )
            .ok();
        let authorized = change
            .authorized_date
            .as_deref()
            .and_then(|v| parse_date(v).ok());
        let posted = change
            .posted_date
            .as_deref()
            .and_then(|v| parse_date(v).ok());
        let (reporting, source) = choose_reporting_date(authorized, posted, None)
            .map_err(|_| AppError::InvalidInput("provider transaction date"))?;
        let tx_type = if matches!(
            change.tx_type.as_str(),
            "purchase" | "refund" | "fee" | "interest" | "payment" | "transfer" | "other"
        ) {
            change.tx_type.clone()
        } else if change.amount_minor < 0 {
            "refund".to_string()
        } else {
            "purchase".to_string()
        };
        let description = clean_text(&change.description, MAX_DESCRIPTION_CHARS, false)
            .unwrap_or_else(|_| "Provider transaction".to_string());
        let normalized =
            normalize_merchant(&description).unwrap_or_else(|_| "provider transaction".to_string());
        let category = change
            .category
            .as_deref()
            .and_then(|value| clean_text(value, MAX_CATEGORY_CHARS, false).ok());
        let existing = if exact_existing.is_some() {
            exact_existing
        } else {
            tx.query_row(
                "SELECT id FROM transactions \
                 WHERE account_id = ?1 AND source_kind = 'provider' \
                   AND provider_transaction_id IS NOT NULL \
                   AND source_connection_id IS NOT NULL AND source_connection_id <> ?2 \
                   AND removed = 0 AND reporting_date = ?3 AND amount_minor = ?4 \
                   AND currency = ?5 AND merchant_normalized = ?6 \
                 ORDER BY (pending = ?7) DESC, id LIMIT 1",
                rusqlite::params![
                    account_id,
                    connection.id,
                    format_date(reporting),
                    change.amount_minor,
                    change.currency,
                    &normalized,
                    i64::from(change.pending)
                ],
                |row| row.get(0),
            )
            .optional()?
        };
        if let Some(id) = existing {
            tx.execute(
                "UPDATE transactions SET provider_transaction_id = ?2, source_connection_id = ?3, \
                    amount_minor = ?4, currency = ?5, authorized_date = ?6, posted_date = ?7, \
                    reporting_date = ?8, reporting_date_source = ?9, pending = ?10, \
                    raw_description = ?11, merchant_normalized = ?12, merchant_display = ?13, \
                    category = ?14, tx_type = ?15, removed = 0, source_updated_at = ?16, \
                    updated_at = ?16 \
                 WHERE id = ?1",
                rusqlite::params![
                    id,
                    change.provider_transaction_id,
                    connection.id,
                    change.amount_minor,
                    change.currency,
                    change.authorized_date,
                    change.posted_date,
                    format_date(reporting),
                    source.as_str(),
                    i64::from(change.pending),
                    description,
                    normalized,
                    description.chars().take(200).collect::<String>(),
                    category,
                    tx_type,
                    now
                ],
            )?;
            modified += 1;
            if !change.pending {
                link_pending(
                    &tx,
                    account_id,
                    &id,
                    change.pending_transaction_id.as_deref(),
                    &now,
                )?;
            }
        } else {
            let id = Uuid::new_v4().to_string();
            tx.execute(
                "INSERT INTO transactions (id, account_id, source_kind, provider_transaction_id, \
                    source_connection_id, pending, authorized_date, posted_date, reporting_date, \
                    reporting_date_source, amount_minor, currency, raw_description, \
                    merchant_normalized, merchant_display, category, tx_type, excluded, removed, \
                    source_updated_at, created_at, updated_at) \
                 VALUES (?1, ?2, 'provider', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, 0, 0, ?17, ?17, ?17)",
                rusqlite::params![
                    id,
                    account_id,
                    change.provider_transaction_id,
                    connection.id,
                    i64::from(change.pending),
                    change.authorized_date,
                    change.posted_date,
                    format_date(reporting),
                    source.as_str(),
                    change.amount_minor,
                    change.currency,
                    description,
                    normalized,
                    description.chars().take(200).collect::<String>(),
                    category,
                    tx_type,
                    now
                ],
            )?;
            added += 1;
            if !change.pending {
                link_pending(
                    &tx,
                    account_id,
                    &id,
                    change.pending_transaction_id.as_deref(),
                    &now,
                )?;
            }
        }
    }
    tx.execute(
        "UPDATE connections SET status = 'healthy', last_success_at = ?2, sanitized_error = NULL,             cursor = COALESCE(?3, cursor), updated_at = ?2 WHERE id = ?1",
        rusqlite::params![connection.id, now, next_cursor],
    )?;
    tx.commit()?;
    Ok((added, modified, removed))
}

fn link_pending(
    tx: &rusqlite::Transaction<'_>,
    account_id: &str,
    posted_id: &str,
    pending_provider_id: Option<&str>,
    now: &str,
) -> AppResult<()> {
    let Some(pending_provider_id) = pending_provider_id else {
        return Ok(());
    };
    let existing: Option<String> = tx
        .query_row(
            "SELECT id FROM transactions WHERE account_id = ?1 AND provider_transaction_id = ?2 AND pending = 1",
            rusqlite::params![account_id, pending_provider_id],
            |row| row.get(0),
        )
        .ok();
    if let Some(pending_id) = existing {
        tx.execute(
            "UPDATE transactions SET pending_link_id = ?2 WHERE id = ?1",
            rusqlite::params![posted_id, pending_id],
        )?;
        tx.execute(
            "UPDATE transactions SET removed = 1, updated_at = ?2 WHERE id = ?1",
            rusqlite::params![pending_id, now],
        )?;
    }
    Ok(())
}

fn apply_balances(
    conn: &Connection,
    connection: &ConnectionRow,
    accounts: &std::collections::HashMap<String, String>,
    balances: &[ProviderBalance],
) -> AppResult<i64> {
    let now = now_rfc3339();
    let mut written = 0;
    for balance in balances {
        let Some(account_id) = accounts.get(&balance.provider_account_id) else {
            continue;
        };
        if let Some(limit) = balance.credit_limit_minor {
            conn.execute(
                "UPDATE accounts SET credit_limit_minor = ?2, updated_at = ?3 WHERE id = ?1",
                rusqlite::params![account_id, limit, now],
            )?;
        }
        conn.execute(
            "INSERT INTO balance_snapshots (id, account_id, current_balance_minor, available_credit_minor, \
                credit_limit_minor, currency, retrieved_at, provider_as_of, provenance, source_connection_id) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'provider', ?9)",
            rusqlite::params![
                Uuid::new_v4().to_string(),
                account_id,
                balance.current_balance_minor,
                balance.available_credit_minor,
                balance.credit_limit_minor,
                balance.currency,
                now,
                balance.as_of,
                connection.id
            ],
        )?;
        written += 1;
    }
    Ok(written)
}

fn apply_liabilities(
    conn: &Connection,
    connection: &ConnectionRow,
    accounts: &std::collections::HashMap<String, String>,
    rows: &[ProviderLiability],
) -> AppResult<i64> {
    let now = now_rfc3339();
    let mut written = 0;
    for row in rows {
        let Some(account_id) = accounts.get(&row.provider_account_id) else {
            continue;
        };
        conn.execute(
            "INSERT INTO payment_snapshots (id, account_id, next_due_date, minimum_due_minor, \
                statement_balance_minor, last_statement_issue_date, next_closing_date, retrieved_at, provenance, source_connection_id) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'provider', ?9)",
            rusqlite::params![
                Uuid::new_v4().to_string(),
                account_id,
                row.next_due_date,
                row.minimum_due_minor,
                row.statement_balance_minor,
                row.last_statement_issue_date,
                row.next_closing_date,
                now,
                connection.id
            ],
        )?;
        written += 1;
    }
    Ok(written)
}

fn finish_run(
    state: &AppState,
    run: &RunTracker,
    _connection: &ConnectionRow,
    status: &str,
    error_code: Option<&str>,
    results: &ConnectionSyncResult,
    trigger: &str,
) -> AppResult<()> {
    state.with_db(|conn, _h, _s| {
        conn.execute(
            "UPDATE sync_runs SET status = ?2, finished_at = ?3, error_code = ?4 WHERE id = ?1",
            rusqlite::params![run.run_id, status, now_rfc3339(), error_code],
        )?;
        let _ = record_event(
            conn,
            "sync_finished",
            if status == "success" {
                "success"
            } else {
                "failure"
            },
            Some(serde_json::json!({
                "trigger": trigger,
                "added": results.transactions_added,
                "modified": results.transactions_modified,
                "removed": results.transactions_removed,
            })),
        );
        Ok(())
    })
}

fn mark_connection_error(
    state: &AppState,
    connection: &ConnectionRow,
    kind: ProviderErrorKind,
    message: &str,
) -> AppResult<()> {
    state.with_db(|conn, _h, _s| {
        let status = match kind {
            ProviderErrorKind::ReauthRequired => "reconnect_required",
            _ => "error",
        };
        conn.execute(
            "UPDATE connections SET status = ?2, sanitized_error = ?3, last_attempt_at = ?4, updated_at = ?4 WHERE id = ?1",
            rusqlite::params![connection.id, status, message, now_rfc3339()],
        )?;
        Ok(())
    })
}

pub fn sync_connection_with_client(
    state: &AppState,
    connection: &ConnectionRow,
    client: &dyn ProviderClient,
    trigger: &str,
) -> AppResult<ConnectionSyncResult> {
    if connection.status == "reconnect_required" {
        return Err(AppError::Blocked(
            "this connection must be reconnected before it can sync",
        ));
    }
    if connection.status == "paused" {
        return Err(AppError::Blocked("this connection is paused"));
    }
    let mut run = start_run(state, connection, trigger)?;
    let mut result = ConnectionSyncResult {
        connection_id: connection.id.clone(),
        institution: connection
            .institution_name
            .clone()
            .unwrap_or_else(|| "Provider".into()),
        status: "success".into(),
        transactions_added: 0,
        transactions_modified: 0,
        transactions_removed: 0,
        balances_written: 0,
        liabilities_status: "skipped".into(),
        error_code: None,
    };
    let accounts = match client.accounts() {
        Ok(accounts) => accounts,
        Err(error) => {
            mark_connection_error(state, connection, error.kind, error.safe_message)?;
            finish_step(
                state,
                &mut run,
                "transactions",
                "failed",
                0,
                0,
                0,
                Some(error.safe_message),
            )?;
            finish_run(
                state,
                &run,
                connection,
                "failed",
                Some("provider_accounts"),
                &result,
                trigger,
            )?;
            return Ok(ConnectionSyncResult {
                status: "failed".into(),
                error_code: Some("provider_accounts".into()),
                ..result
            });
        }
    };
    let account_links =
        state.with_db(|conn, _h, _s| ensure_accounts(conn, connection, &accounts))?;
    let capabilities = client.capabilities();

    if capabilities.transactions == Capability::Supported {
        let mut cursor = connection.cursor.clone();
        let mut page_count = 0usize;
        loop {
            page_count += 1;
            if page_count > MAX_PAGES {
                result.status = "partial".into();
                finish_step(
                    state,
                    &mut run,
                    "transactions",
                    "partial",
                    result.transactions_added,
                    result.transactions_modified,
                    result.transactions_removed,
                    Some("page limit"),
                )?;
                break;
            }
            let page = match client.transactions_page(cursor.as_deref()) {
                Ok(page) => page,
                Err(error) => {
                    mark_connection_error(state, connection, error.kind, error.safe_message)?;
                    finish_step(
                        state,
                        &mut run,
                        "transactions",
                        "failed",
                        result.transactions_added,
                        result.transactions_modified,
                        result.transactions_removed,
                        Some(error.safe_message),
                    )?;
                    finish_run(
                        state,
                        &run,
                        connection,
                        "failed",
                        Some("transactions"),
                        &result,
                        trigger,
                    )?;
                    return Ok(ConnectionSyncResult {
                        status: "failed".into(),
                        error_code: Some("transactions".into()),
                        ..result
                    });
                }
            };
            let page_counts = match state.with_db(|conn, _h, _s| {
                apply_page(
                    conn,
                    connection,
                    &account_links,
                    &page.changes,
                    page.next_cursor.as_deref(),
                )
            }) {
                Ok(counts) => counts,
                Err(AppError::Locked) => {
                    // Cannot write the run/step while the database is locked;
                    // the next sync marks the running run interrupted.
                    return Err(AppError::Locked);
                }
                Err(error) => {
                    finish_step(
                        state,
                        &mut run,
                        "transactions",
                        "failed",
                        result.transactions_added,
                        result.transactions_modified,
                        result.transactions_removed,
                        Some("database write failed"),
                    )?;
                    finish_run(
                        state,
                        &run,
                        connection,
                        "failed",
                        Some("database"),
                        &result,
                        trigger,
                    )?;
                    return Err(error);
                }
            };
            result.transactions_added += page_counts.0;
            result.transactions_modified += page_counts.1;
            result.transactions_removed += page_counts.2;
            if let Some(next) = page.next_cursor {
                cursor = Some(next);
            }
            if !page.has_more {
                break;
            }
        }
        finish_step(
            state,
            &mut run,
            "transactions",
            "success",
            result.transactions_added,
            result.transactions_modified,
            result.transactions_removed,
            None,
        )?;
        state.with_db(|conn, _h, _s| crate::storage::edits::apply_rules(conn))?;
    } else {
        finish_step(
            state,
            &mut run,
            "transactions",
            "unavailable",
            0,
            0,
            0,
            Some("unsupported"),
        )?;
        result.status = "partial".into();
    }

    // Balances
    match client.balances() {
        Ok(balances) if capabilities.balances == Capability::Supported => {
            match state.with_db(|conn, _h, _s| {
                apply_balances(conn, connection, &account_links.linked, &balances)
            }) {
                Ok(count) => {
                    result.balances_written = count;
                    finish_step(state, &mut run, "balances", "success", count, 0, 0, None)?;
                }
                Err(AppError::Locked) => return Err(AppError::Locked),
                Err(_) => {
                    finish_step(
                        state,
                        &mut run,
                        "balances",
                        "failed",
                        0,
                        0,
                        0,
                        Some("database write failed"),
                    )?;
                    result.status = "partial".into();
                }
            }
        }
        Ok(_) => {
            finish_step(
                state,
                &mut run,
                "balances",
                "unavailable",
                0,
                0,
                0,
                Some("unsupported"),
            )?;
            result.status = "partial".into();
        }
        Err(error) => {
            mark_connection_error(state, connection, error.kind, error.safe_message)?;
            finish_step(
                state,
                &mut run,
                "balances",
                "failed",
                0,
                0,
                0,
                Some(error.safe_message),
            )?;
            result.status = "partial".into();
        }
    }

    // Liabilities: never delete previously reported values on a partial failure.
    match client.liabilities() {
        Ok(liabilities) => match liabilities.capability {
            Capability::Supported => match state.with_db(|conn, _h, _s| {
                apply_liabilities(conn, connection, &account_links.linked, &liabilities.rows)
            }) {
                Ok(count) => {
                    result.liabilities_status = "success".into();
                    finish_step(state, &mut run, "liabilities", "success", count, 0, 0, None)?;
                }
                Err(AppError::Locked) => return Err(AppError::Locked),
                Err(_) => {
                    result.liabilities_status = "failed".into();
                    finish_step(
                        state,
                        &mut run,
                        "liabilities",
                        "failed",
                        0,
                        0,
                        0,
                        Some("database write failed"),
                    )?;
                    result.status = "partial".into();
                }
            },
            other => {
                result.liabilities_status = match other {
                    Capability::AvailableButNull => "available_but_null",
                    Capability::TemporarilyUnavailable => "temporarily_unavailable",
                    _ => "unsupported",
                }
                .into();
                let step_status = if other == Capability::Unsupported {
                    "unavailable"
                } else {
                    "partial"
                };
                finish_step(
                    state,
                    &mut run,
                    "liabilities",
                    step_status,
                    0,
                    0,
                    0,
                    Some(result.liabilities_status.as_str()),
                )?;
                result.status = "partial".into();
            }
        },
        Err(error) => {
            result.liabilities_status = "unavailable".into();
            finish_step(
                state,
                &mut run,
                "liabilities",
                "failed",
                0,
                0,
                0,
                Some(error.safe_message),
            )?;
            result.status = "partial".into();
        }
    }

    finish_run(
        state,
        &run,
        connection,
        &result.status,
        None,
        &result,
        trigger,
    )?;
    Ok(result)
}

pub fn sync_connection_by_id_with_client(
    state: &AppState,
    connection_id: &str,
    client: &dyn ProviderClient,
    trigger: &str,
) -> AppResult<ConnectionSyncResult> {
    let connection = connection_by_id(state, connection_id)?;
    sync_connection_with_client(state, &connection, client, trigger)
}

pub fn list_connections(state: &AppState) -> AppResult<Vec<ConnectionView>> {
    state.with_db(|conn, _h, _s| {
        let mut stmt = conn.prepare(
            "SELECT c.id, c.provider, c.environment, c.institution_name, c.status, c.last_attempt_at, \
                c.last_success_at, c.sanitized_error, c.cursor IS NOT NULL, \
                (SELECT count(*) FROM account_sources s WHERE s.connection_id = c.id AND s.unlinked_at IS NULL), \
                c.credential_ref \
             FROM connections c WHERE c.status <> 'disconnected' ORDER BY c.institution_name, c.id",
        )?;
        let rows = stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, Option<String>>(5)?,
                    row.get::<_, Option<String>>(6)?,
                    row.get::<_, Option<String>>(7)?,
                    row.get::<_, i64>(8)? != 0,
                    row.get::<_, i64>(9)?,
                    row.get::<_, String>(10)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);

        let mut connections = Vec::with_capacity(rows.len());
        for (
            id,
            provider,
            environment,
            institution_name,
            status,
            last_attempt_at,
            last_success_at,
            sanitized_error,
            has_cursor,
            account_count,
            credential_ref,
        ) in rows
        {
                // A reference reset by a restore has no Keychain token. A
                // healthy connection is already proven to have one; for every
                // other state probe the Keychain so the UI can offer "link
                // again" instead of a reconnect that would fail. Best effort:
                // a Keychain error makes the token look absent.
                let has_token = if provider != "plaid" {
                    true
                } else if credential_ref
                    .starts_with(crate::providers::plaid::NEW_LINK_CREDENTIAL_PREFIX)
                {
                    false
                } else if status == "healthy" {
                    true
                } else {
                    crate::providers::plaid::load_access_token(
                        state.credentials.as_ref(),
                        &credential_ref,
                    )
                    .map(|token| token.is_some())
                    .unwrap_or(false)
                };
            connections.push(ConnectionView {
                id: id.clone(),
                provider,
                environment,
                institution_name,
                status,
                last_attempt_at,
                last_success_at,
                sanitized_error,
                has_cursor,
                account_count,
                has_token,
                accounts: connection_accounts(conn, &id)?,
            });
        }
        Ok(connections)
    })
}

fn connection_accounts(
    conn: &Connection,
    connection_id: &str,
) -> AppResult<Vec<ConnectionAccountView>> {
    let mut stmt = conn.prepare(
        "SELECT a.id, a.display_name, a.issuer, a.last_four, a.account_type, a.currency, a.archived, \
            (SELECT count(*) FROM transactions t WHERE t.account_id = a.id) \
         FROM account_sources s JOIN accounts a ON a.id = s.account_id \
         WHERE s.connection_id = ?1 AND s.unlinked_at IS NULL \
         ORDER BY a.display_name COLLATE NOCASE, a.id",
    )?;
    let rows = stmt.query_map([connection_id], |row| {
        Ok(ConnectionAccountView {
            account_id: row.get(0)?,
            display_name: row.get(1)?,
            issuer: row.get(2)?,
            last_four: row.get(3)?,
            account_type: row.get(4)?,
            currency: row.get(5)?,
            archived: row.get::<_, i64>(6)? != 0,
            transaction_count: row.get(7)?,
        })
    })?;
    rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
}

/// True when a restore left a healthy connection without a cursor: it can
/// resync with its existing Item. The unlock path uses this to resume syncing
/// as soon as the vault opens.
pub fn has_pending_resync(state: &AppState) -> bool {
    state
        .with_db(|conn, _h, _s| {
            Ok(conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM connections \
                 WHERE provider = 'plaid' AND status = 'healthy' AND cursor IS NULL)",
                [],
                |row| row.get::<_, i64>(0),
            )? != 0)
        })
        .unwrap_or(false)
}

pub fn recent_runs(state: &AppState, limit: u32) -> AppResult<Vec<SyncRunView>> {
    state.with_db(|conn, _h, _s| {
        let limit = limit.clamp(1, 50);
        let mut stmt = conn.prepare(
            "SELECT r.id, r.connection_id, c.institution_name, r.trigger, r.status, r.started_at, \
                r.finished_at, r.error_code \
             FROM sync_runs r JOIN connections c ON c.id = r.connection_id \
             ORDER BY r.started_at DESC, r.id DESC LIMIT ?1",
        )?;
        let base = stmt
            .query_map([i64::from(limit)], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, Option<String>>(6)?,
                    row.get::<_, Option<String>>(7)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        let mut runs = Vec::new();
        for (id, connection_id, institution, trigger, status, started, finished, error) in base {
            let mut steps_stmt = conn.prepare(
                "SELECT stream, status, items_added, items_modified, items_removed, sanitized_error \
                 FROM sync_steps WHERE run_id = ?1 ORDER BY stream",
            )?;
            let steps = steps_stmt
                .query_map([&id], |row| {
                    Ok(SyncStepView {
                        stream: row.get(0)?,
                        status: row.get(1)?,
                        items_added: row.get(2)?,
                        items_modified: row.get(3)?,
                        items_removed: row.get(4)?,
                        sanitized_error: row.get(5)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            runs.push(SyncRunView {
                id,
                connection_id,
                institution_name: institution,
                trigger,
                status,
                started_at: started,
                finished_at: finished,
                error_code: error,
                steps,
            });
        }
        Ok(runs)
    })
}

pub fn runtime_status(state: &AppState) -> AppResult<SyncRuntimeStatus> {
    let mut runtime = state.sync_runtime.lock().map_err(|_| AppError::Internal)?;
    runtime.running = state.sync_gate.try_lock().is_err();
    Ok(runtime.clone())
}

pub fn connection_by_id(state: &AppState, id: &str) -> AppResult<ConnectionRow> {
    state.with_db(|conn, _h, _s| {
        conn.query_row(
            "SELECT id, provider, environment, institution_id, institution_name, cursor, status, credential_ref \
             FROM connections WHERE id = ?1",
            [id],
            |row| {
                Ok(ConnectionRow {
                    id: row.get(0)?,
                    provider: row.get(1)?,
                    environment: row.get(2)?,
                    institution_id: row.get(3)?,
                    institution_name: row.get(4)?,
                    cursor: row.get(5)?,
                    status: row.get(6)?,
                    credential_ref: row.get(7)?,
                })
            },
        )
        .map_err(|error| match error {
            rusqlite::Error::QueryReturnedNoRows => AppError::NotFound,
            other => AppError::from(other),
        })
    })
}

pub fn disconnect(
    state: &AppState,
    connection_id: &str,
    delete_transactions: bool,
) -> AppResult<i64> {
    let connection = connection_by_id(state, connection_id)?;
    if connection.provider == "plaid" {
        if let Ok(client) = provider_for(state, &connection) {
            // Best-effort remote revoke; local disconnect always proceeds.
            let _ = client.revoke();
        }
        let _ = state
            .credentials
            .delete(&crate::providers::plaid::access_token_account(
                &connection.credential_ref,
            ));
    }
    state.with_db(|conn, _h, _s| {
        let tx = conn.unchecked_transaction()?;
        let now = now_rfc3339();
        tx.execute(
            "UPDATE connections SET status = 'disconnected', cursor = NULL, updated_at = ?2 WHERE id = ?1",
            rusqlite::params![connection_id, now],
        )?;
        let deleted = if delete_transactions {
            tx.execute(
                "DELETE FROM transactions WHERE account_id IN (\
                    SELECT account_id FROM account_sources \
                    WHERE connection_id = ?1 AND unlinked_at IS NULL)",
                [connection_id],
            )?
        } else {
            0
        };
        tx.execute(
            "UPDATE account_sources SET unlinked_at = ?2 \
             WHERE connection_id = ?1 AND unlinked_at IS NULL",
            rusqlite::params![connection_id, now],
        )?;
        let _ = record_event(
            &tx,
            "credential_removed",
            "success",
            Some(serde_json::json!({
                "provider": connection.provider,
                "deleted_transactions": deleted as i64,
            })),
        );
        tx.commit()?;
        Ok(deleted as i64)
    })
}

/// Stops sync without removing the Plaid Item or its token. The cursor and
/// account mappings stay, so resuming with update mode reuses the same Item
/// instead of consuming another Trial slot.
pub fn pause(state: &AppState, connection_id: &str, delete_transactions: bool) -> AppResult<i64> {
    let connection = connection_by_id(state, connection_id)?;
    if connection.provider != "plaid" {
        return Err(AppError::Blocked("only Plaid connections can be paused"));
    }
    if connection.status == "disconnected" {
        return Err(AppError::Blocked("this connection is disconnected"));
    }
    load_access_token(state.credentials.as_ref(), &connection.credential_ref)?.ok_or(
        AppError::Blocked("this connection has no stored Plaid token to resume"),
    )?;
    state.with_db(|conn, _h, _s| {
        let tx = conn.unchecked_transaction()?;
        tx.execute(
            "UPDATE connections SET status = 'paused', sanitized_error = NULL, updated_at = ?2 \
             WHERE id = ?1",
            rusqlite::params![connection_id, now_rfc3339()],
        )?;
        let deleted = if delete_transactions {
            tx.execute(
                "DELETE FROM transactions WHERE account_id IN (\
                    SELECT account_id FROM account_sources \
                    WHERE connection_id = ?1 AND unlinked_at IS NULL)",
                [connection_id],
            )?
        } else {
            0
        };
        tx.commit()?;
        Ok(deleted as i64)
    })
}

/// Re-enables a paused connection. The stored token and Item are still valid;
/// no browser update flow or new Item is needed.
pub fn resume(state: &AppState, connection_id: &str) -> AppResult<()> {
    let connection = connection_by_id(state, connection_id)?;
    if connection.provider != "plaid" {
        return Err(AppError::Blocked("only Plaid connections can be resumed"));
    }
    if connection.status != "paused" {
        return Err(AppError::Blocked("this connection is not paused"));
    }
    load_access_token(state.credentials.as_ref(), &connection.credential_ref)?.ok_or(
        AppError::Blocked("this connection has no stored Plaid token to resume"),
    )?;
    state.with_db(|conn, _h, _s| {
        conn.execute(
            "UPDATE connections SET status = 'healthy', sanitized_error = NULL, updated_at = ?2 \
             WHERE id = ?1 AND status = 'paused'",
            rusqlite::params![connection_id, now_rfc3339()],
        )?;
        Ok(())
    })
}

/// Stops syncing one provider account while keeping the account and its
/// history. The mapping stays in place so a later sync recognizes the
/// provider account and does not create a duplicate.
pub fn unlink_account(
    state: &AppState,
    connection_id: &str,
    account_id: &str,
    delete_transactions: bool,
) -> AppResult<i64> {
    let connection = connection_by_id(state, connection_id)?;
    if connection.status == "disconnected" {
        return Err(AppError::Blocked("this connection is disconnected"));
    }
    state.with_db(|conn, _h, _s| {
        let tx = conn.unchecked_transaction()?;
        let changed = tx.execute(
            "UPDATE account_sources SET unlinked_at = ?3 \
             WHERE connection_id = ?1 AND account_id = ?2 AND unlinked_at IS NULL",
            rusqlite::params![connection_id, account_id, now_rfc3339()],
        )?;
        if changed == 0 {
            return Err(AppError::NotFound);
        }
        let deleted = if delete_transactions {
            tx.execute(
                "DELETE FROM transactions WHERE account_id = ?1",
                [account_id],
            )?
        } else {
            0
        };
        let _ = record_event(
            &tx,
            "account_unlinked",
            "info",
            Some(serde_json::json!({
                "provider": connection.provider,
                "deleted_transactions": deleted as i64,
            })),
        );
        tx.commit()?;
        Ok(deleted as i64)
    })
}

#[allow(dead_code)]
fn _unused(_: Instant, _: &LedgerQuery, _: &DateSource) {}

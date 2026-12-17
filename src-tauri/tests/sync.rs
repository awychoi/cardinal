//! Sync engine: pagination/idempotency, cursor safety, pending replacement,
//! removals, partial streams, lock-during-sync, and connection isolation.

use cardinal_lib::providers::mock::MockProvider;
use cardinal_lib::providers::plaid::{load_access_token, store_access_token};
use cardinal_lib::providers::{
    Capability, LiabilitiesResult, ProviderAccount, ProviderBalance, ProviderCapabilities,
    ProviderClient, ProviderResult, ProviderTransaction, TransactionsPage,
};
use cardinal_lib::security::crypto::SecretString;
use cardinal_lib::security::keychain::MemoryStore;
use cardinal_lib::services::dashboard;
use cardinal_lib::services::sync::{self, sync_connection_by_id_with_client};
use cardinal_lib::services::vault;
use cardinal_lib::state::AppState;
use chrono::NaiveDate;

const PASS: &str = "correct horse battery staple sync";

fn setup() -> (tempfile::TempDir, AppState, String) {
    let tmp = tempfile::tempdir().unwrap();
    let mut state = AppState::new(tmp.path().to_path_buf()).unwrap();
    // Never touch the login Keychain from an automated test. The sandboxed
    // test runner blocks that access and would otherwise hang here.
    state.credentials = std::sync::Arc::new(MemoryStore::default());
    vault::create(&state, SecretString::new(PASS.into())).unwrap();
    let connection = state
        .with_db(|conn, _h, _s| {
            let id = uuid::Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO connections (id, provider, environment, institution_name, credential_ref, status, created_at, updated_at) \
                 VALUES (?1, 'mock', 'sandbox', 'Synthetic Bank', ?2, 'healthy', '2026-10-23T12:00:00Z', '2026-10-23T12:00:00Z')",
                rusqlite::params![id, uuid::Uuid::new_v4().to_string()],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            Ok(id)
        })
        .unwrap();
    (tmp, state, connection)
}

fn count(state: &AppState, sql: &str) -> i64 {
    state
        .with_db(|conn, _h, _s| {
            conn.query_row(sql, [], |row| row.get(0))
                .map_err(|_| cardinal_lib::error::AppError::Database)
        })
        .unwrap()
}

#[test]
fn mock_sync_pages_accounts_transactions_balances_and_is_idempotent() {
    let (_tmp, state, connection) = setup();
    let provider = MockProvider::new(NaiveDate::from_ymd_opt(2026, 10, 23).unwrap());
    let result =
        sync_connection_by_id_with_client(&state, &connection, &provider, "manual").unwrap();
    assert_eq!(result.transactions_added, 3);
    assert_eq!(result.transactions_removed, 0);
    assert_eq!(result.balances_written, 2);
    assert_eq!(result.status, "partial", "liabilities are unsupported");

    assert_eq!(
        count(
            &state,
            "SELECT count(*) FROM accounts WHERE source_kind = 'provider'"
        ),
        2
    );
    assert_eq!(count(&state, "SELECT count(*) FROM transactions"), 3);
    assert_eq!(count(&state, "SELECT count(*) FROM balance_snapshots"), 2);
    let cursor: String = state
        .with_db(|conn, _h, _s| {
            conn.query_row(
                "SELECT cursor FROM connections WHERE id = ?1",
                [&connection],
                |row| row.get(0),
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)
        })
        .unwrap();
    assert_eq!(cursor, "done");

    // Replaying from the saved cursor is a no-op.
    let again =
        sync_connection_by_id_with_client(&state, &connection, &provider, "manual").unwrap();
    assert_eq!(again.transactions_added, 0);
    assert_eq!(count(&state, "SELECT count(*) FROM transactions"), 3);

    // Provider balance changes are append-only snapshots.
    let updated = MockProviderWithBalance { inner: provider };
    let third = sync_connection_by_id_with_client(&state, &connection, &updated, "manual").unwrap();
    assert_eq!(third.balances_written, 2);
    assert_eq!(count(&state, "SELECT count(*) FROM balance_snapshots"), 6);
}

struct MockProviderWithBalance {
    inner: MockProvider,
}

impl ProviderClient for MockProviderWithBalance {
    fn capabilities(&self) -> ProviderCapabilities {
        self.inner.capabilities()
    }
    fn accounts(&self) -> ProviderResult<Vec<ProviderAccount>> {
        self.inner.accounts()
    }
    fn transactions_page(&self, cursor: Option<&str>) -> ProviderResult<TransactionsPage> {
        self.inner.transactions_page(cursor)
    }
    fn balances(&self) -> ProviderResult<Vec<ProviderBalance>> {
        let mut balances = self.inner.balances()?;
        balances[0].current_balance_minor += 100;
        Ok(balances)
    }
    fn liabilities(&self) -> ProviderResult<LiabilitiesResult> {
        self.inner.liabilities()
    }
}

#[test]
fn provider_failure_does_not_advance_past_the_committed_page() {
    let (_tmp, state, connection) = setup();
    let failing =
        MockProvider::with_failure(NaiveDate::from_ymd_opt(2026, 10, 23).unwrap(), "page-2");
    let result =
        sync_connection_by_id_with_client(&state, &connection, &failing, "manual").unwrap();
    assert_eq!(result.status, "failed");
    assert_eq!(result.transactions_added, 1);
    let cursor: String = state
        .with_db(|conn, _h, _s| {
            conn.query_row(
                "SELECT cursor FROM connections WHERE id = ?1",
                [&connection],
                |row| row.get(0),
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)
        })
        .unwrap();
    assert_eq!(cursor, "page-2", "only the committed page advanced");
    assert_eq!(count(&state, "SELECT count(*) FROM transactions"), 1);

    // A healthy retry continues from the committed cursor without duplicates.
    let healthy = MockProvider::new(NaiveDate::from_ymd_opt(2026, 10, 23).unwrap());
    sync_connection_by_id_with_client(&state, &connection, &healthy, "manual").unwrap();
    assert_eq!(count(&state, "SELECT count(*) FROM transactions"), 3);
}

struct LockingProvider<'a> {
    state: &'a AppState,
    inner: MockProvider,
    calls: std::cell::Cell<usize>,
}

impl<'a> ProviderClient for LockingProvider<'a> {
    fn capabilities(&self) -> ProviderCapabilities {
        self.inner.capabilities()
    }
    fn accounts(&self) -> ProviderResult<Vec<ProviderAccount>> {
        self.inner.accounts()
    }
    fn transactions_page(&self, cursor: Option<&str>) -> ProviderResult<TransactionsPage> {
        let calls = self.calls.get() + 1;
        self.calls.set(calls);
        if calls == 2 {
            self.state.session.lock().unwrap().clear();
        }
        self.inner.transactions_page(cursor)
    }
    fn balances(&self) -> ProviderResult<Vec<ProviderBalance>> {
        self.inner.balances()
    }
    fn liabilities(&self) -> ProviderResult<LiabilitiesResult> {
        self.inner.liabilities()
    }
}

#[test]
fn vault_lock_mid_sync_stops_without_advancing_and_can_resume() {
    let (_tmp, state, connection) = setup();
    let locking = LockingProvider {
        state: &state,
        inner: MockProvider::new(NaiveDate::from_ymd_opt(2026, 10, 23).unwrap()),
        calls: std::cell::Cell::new(0),
    };
    let result = sync_connection_by_id_with_client(&state, &connection, &locking, "manual");
    assert!(result.is_err());
    vault::unlock(&state, SecretString::new(PASS.into())).unwrap();
    let cursor: String = state
        .with_db(|conn, _h, _s| {
            conn.query_row(
                "SELECT cursor FROM connections WHERE id = ?1",
                [&connection],
                |row| row.get(0),
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)
        })
        .unwrap();
    assert_eq!(cursor, "page-2");
    assert_eq!(count(&state, "SELECT count(*) FROM transactions"), 1);

    let healthy = MockProvider::new(NaiveDate::from_ymd_opt(2026, 10, 23).unwrap());
    sync_connection_by_id_with_client(&state, &connection, &healthy, "manual").unwrap();
    assert_eq!(count(&state, "SELECT count(*) FROM transactions"), 3);
}

#[derive(Clone)]
struct PendingThenPosted {
    calls: std::cell::Cell<usize>,
}

impl ProviderClient for PendingThenPosted {
    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            transactions: Capability::Supported,
            balances: Capability::Unsupported,
            liabilities: Capability::Unsupported,
        }
    }
    fn accounts(&self) -> ProviderResult<Vec<ProviderAccount>> {
        Ok(vec![ProviderAccount {
            provider_account_id: "acct-1".into(),
            name: "Pending Card".into(),
            mask: "0042".into(),
            currency: "USD".into(),
            account_type: "credit_card".into(),
        }])
    }
    fn transactions_page(&self, cursor: Option<&str>) -> ProviderResult<TransactionsPage> {
        let calls = self.calls.get() + 1;
        self.calls.set(calls);
        match cursor {
            None => Ok(TransactionsPage {
                changes: vec![tx("pending-1", 500, true, None)],
                next_cursor: Some("posted".into()),
                has_more: true,
            }),
            Some("posted") => Ok(TransactionsPage {
                changes: vec![tx("posted-1", 500, false, Some("pending-1"))],
                next_cursor: Some("done".into()),
                has_more: false,
            }),
            _ => Ok(TransactionsPage {
                changes: vec![],
                next_cursor: Some("done".into()),
                has_more: false,
            }),
        }
    }
    fn balances(&self) -> ProviderResult<Vec<ProviderBalance>> {
        Ok(vec![])
    }
    fn liabilities(&self) -> ProviderResult<LiabilitiesResult> {
        Ok(LiabilitiesResult {
            capability: Capability::Unsupported,
            rows: vec![],
        })
    }
}

fn tx(id: &str, amount: i64, pending: bool, pending_id: Option<&str>) -> ProviderTransaction {
    ProviderTransaction {
        provider_transaction_id: id.into(),
        provider_account_id: "acct-1".into(),
        amount_minor: amount,
        currency: "USD".into(),
        description: "Synthetic Pending".into(),
        authorized_date: Some("2026-10-20".into()),
        posted_date: if pending {
            None
        } else {
            Some("2026-10-22".into())
        },
        pending,
        removed: false,
        pending_transaction_id: pending_id.map(str::to_string),
        tx_type: "purchase".into(),
        category: Some("Test".into()),
    }
}

#[test]
fn pending_to_posted_does_not_double_count() {
    let (_tmp, state, connection) = setup();
    let provider = PendingThenPosted {
        calls: std::cell::Cell::new(0),
    };
    sync_connection_by_id_with_client(&state, &connection, &provider, "manual").unwrap();
    sync_connection_by_id_with_client(&state, &connection, &provider, "manual").unwrap();
    assert_eq!(count(&state, "SELECT count(*) FROM transactions"), 2);
    assert_eq!(
        count(
            &state,
            "SELECT count(*) FROM transactions WHERE removed = 1"
        ),
        1
    );
    assert_eq!(
        count(&state, "SELECT count(*) FROM transactions WHERE provider_transaction_id = 'posted-1' AND pending_link_id IS NOT NULL"),
        1
    );
    // Ledger excludes the retired pending row from totals.
    let summary = state
        .with_db(|conn, _h, _s| {
            cardinal_lib::storage::ledger::month_summary(
                conn,
                cardinal_lib::domain::dates::Month::new(2026, 10).unwrap(),
                "USD",
            )
        })
        .unwrap();
    assert_eq!(summary.gross_purchases_minor, 500);
}

#[test]
fn liabilities_available_but_null_preserves_previous_values() {
    let (_tmp, state, connection) = setup();
    let provider = MockProvider::with_liabilities(
        NaiveDate::from_ymd_opt(2026, 10, 23).unwrap(),
        Capability::AvailableButNull,
    );
    // Seed a previous provider liability snapshot for the account created by sync.
    sync_connection_by_id_with_client(&state, &connection, &provider, "manual").unwrap();
    let account_id: String = state
        .with_db(|conn, _h, _s| {
            conn.query_row("SELECT id FROM accounts LIMIT 1", [], |row| row.get(0))
                .map_err(|_| cardinal_lib::error::AppError::Database)
        })
        .unwrap();
    state
        .with_db(|conn, _h, _s| {
            conn.execute(
                "INSERT INTO payment_snapshots (id, account_id, next_due_date, minimum_due_minor, statement_balance_minor, retrieved_at, provenance, source_connection_id) \
                 VALUES (?1, ?2, '2026-10-30', 3000, 42000, '2026-10-20T12:00:00Z', 'provider', ?3)",
                rusqlite::params![uuid::Uuid::new_v4().to_string(), account_id, connection],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            Ok(())
        })
        .unwrap();
    let result =
        sync_connection_by_id_with_client(&state, &connection, &provider, "manual").unwrap();
    assert_eq!(result.liabilities_status, "available_but_null");
    assert_eq!(
        count(&state, "SELECT count(*) FROM payment_snapshots"),
        1,
        "prior value preserved"
    );
}

#[test]
fn concurrent_trigger_is_skipped_without_network_or_writes() {
    let (_tmp, state, _connection) = setup();
    let guard = state.sync_gate.lock().unwrap();
    let summary = sync::sync_now(&state, "manual").unwrap();
    assert!(!summary.accepted);
    assert_eq!(summary.skip_reason.as_deref(), Some("already_running"));
    drop(guard);
}

#[test]
fn locked_sync_is_skipped() {
    let (_tmp, state, _connection) = setup();
    state.session.lock().unwrap().clear();
    let summary = sync::sync_now(&state, "scheduled").unwrap();
    assert!(!summary.accepted);
    assert_eq!(summary.skip_reason.as_deref(), Some("vault_locked"));
}

#[test]
fn one_failed_connection_does_not_block_another() {
    let (_tmp, state, mock_connection) = setup();
    let plaid_connection = state
        .with_db(|conn, _h, _s| {
            let id = uuid::Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO connections (id, provider, environment, institution_name, credential_ref, status, created_at, updated_at) \
                 VALUES (?1, 'plaid', 'sandbox', 'Live Bank', ?2, 'healthy', '2026-10-23T12:00:00Z', '2026-10-23T12:00:00Z')",
                rusqlite::params![id, uuid::Uuid::new_v4().to_string()],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            Ok(id)
        })
        .unwrap();
    let summary = sync::sync_now(&state, "manual").unwrap();
    assert!(summary.accepted);
    assert_eq!(summary.results.len(), 2);
    assert!(summary
        .results
        .iter()
        .any(|r| r.connection_id == mock_connection && r.transactions_added == 3));
    assert!(summary
        .results
        .iter()
        .any(|r| r.connection_id == plaid_connection && r.status == "failed"));
}

struct DepositoryProvider;

impl ProviderClient for DepositoryProvider {
    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            transactions: Capability::Supported,
            balances: Capability::Supported,
            liabilities: Capability::Unsupported,
        }
    }
    fn accounts(&self) -> ProviderResult<Vec<ProviderAccount>> {
        Ok(vec![ProviderAccount {
            provider_account_id: "checking-1".into(),
            name: "Everyday Checking".into(),
            mask: "1201".into(),
            currency: "USD".into(),
            account_type: "checking".into(),
        }])
    }
    fn transactions_page(&self, cursor: Option<&str>) -> ProviderResult<TransactionsPage> {
        if cursor.is_some() {
            return Ok(TransactionsPage {
                changes: vec![],
                next_cursor: Some("done".into()),
                has_more: false,
            });
        }
        Ok(TransactionsPage {
            changes: vec![
                ProviderTransaction {
                    provider_transaction_id: "bank-tx-purchase".into(),
                    provider_account_id: "checking-1".into(),
                    amount_minor: 8_240,
                    currency: "USD".into(),
                    description: "Whole Foods".into(),
                    authorized_date: Some("2026-10-14".into()),
                    posted_date: Some("2026-10-14".into()),
                    pending: false,
                    removed: false,
                    pending_transaction_id: None,
                    tx_type: "purchase".into(),
                    category: Some("Groceries".into()),
                },
                ProviderTransaction {
                    provider_transaction_id: "bank-tx-payment".into(),
                    provider_account_id: "checking-1".into(),
                    amount_minor: 100_000,
                    currency: "USD".into(),
                    description: "Card Payment".into(),
                    authorized_date: Some("2026-10-15".into()),
                    posted_date: Some("2026-10-15".into()),
                    pending: false,
                    removed: false,
                    pending_transaction_id: None,
                    tx_type: "transfer".into(),
                    category: None,
                },
            ],
            next_cursor: Some("done".into()),
            has_more: false,
        })
    }
    fn balances(&self) -> ProviderResult<Vec<ProviderBalance>> {
        Ok(vec![ProviderBalance {
            provider_account_id: "checking-1".into(),
            current_balance_minor: 512_300,
            available_credit_minor: None,
            credit_limit_minor: None,
            currency: "USD".into(),
            as_of: None,
        }])
    }
    fn liabilities(&self) -> ProviderResult<LiabilitiesResult> {
        Ok(LiabilitiesResult {
            capability: Capability::Unsupported,
            rows: vec![],
        })
    }
}

#[test]
fn provider_depository_accounts_sync_without_credit_metadata() {
    let (_tmp, state, connection) = setup();
    let result =
        sync_connection_by_id_with_client(&state, &connection, &DepositoryProvider, "manual")
            .unwrap();
    assert_eq!(result.transactions_added, 2);
    assert_eq!(result.balances_written, 1);

    let (account_type, credit_limit): (String, Option<i64>) = state
        .with_db(|conn, _h, _s| {
            Ok(conn.query_row(
                "SELECT account_type, credit_limit_minor FROM accounts WHERE source_kind = 'provider'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?)
        })
        .unwrap();
    assert_eq!(account_type, "checking");
    assert_eq!(credit_limit, None);
    let (current, available, limit): (i64, Option<i64>, Option<i64>) = state
        .with_db(|conn, _h, _s| {
            Ok(conn.query_row(
                "SELECT current_balance_minor, available_credit_minor, credit_limit_minor \
                 FROM balance_snapshots WHERE provenance = 'provider'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )?)
        })
        .unwrap();
    assert_eq!(current, 512_300);
    assert_eq!(available, None);
    assert_eq!(limit, None);
    // Both rows exist so the ledger can exclude the transfer from spending.
    assert_eq!(count(&state, "SELECT count(*) FROM transactions"), 2);
}

#[test]
fn unlinking_one_account_stops_sync_for_that_account_only() {
    let (_tmp, state, connection) = setup();
    let provider = MockProvider::new(NaiveDate::from_ymd_opt(2026, 10, 23).unwrap());
    sync_connection_by_id_with_client(&state, &connection, &provider, "manual").unwrap();

    let (savings_id, checking_id): (String, String) = state
        .with_db(|conn, _h, _s| {
            let savings = conn.query_row(
                "SELECT account_id FROM account_sources WHERE provider_account_id = 'mock-savings-1'",
                [],
                |row| row.get(0),
            )?;
            let checking = conn.query_row(
                "SELECT account_id FROM account_sources WHERE provider_account_id = 'mock-checking-1'",
                [],
                |row| row.get(0),
            )?;
            Ok((savings, checking))
        })
        .unwrap();

    sync::unlink_account(&state, &connection, &savings_id, false).unwrap();
    assert_eq!(count(&state, "SELECT count(*) FROM transactions"), 3);
    assert_eq!(
        count(
            &state,
            "SELECT count(*) FROM account_sources WHERE unlinked_at IS NOT NULL"
        ),
        1
    );
    let connections = sync::list_connections(&state).unwrap();
    assert_eq!(connections.len(), 1);
    assert_eq!(connections[0].account_count, 1);
    assert_eq!(connections[0].accounts.len(), 1);
    assert_eq!(connections[0].accounts[0].account_id, checking_id);

    let dashboard = dashboard::get(&state, Some("2026-10".into())).unwrap();
    let unlinked = dashboard
        .overview
        .accounts
        .iter()
        .find(|account| account.account_id == savings_id)
        .expect("unlinked account stays visible");
    assert_eq!(unlinked.connection_status.as_deref(), Some("unlinked"));
    assert!(sync::unlink_account(&state, &connection, "missing-account", false).is_err());

    // A later sync must recognize the unlinked source instead of creating a
    // duplicate account, and must not write balances for it.
    let updated = MockProviderWithBalance { inner: provider };
    let result =
        sync_connection_by_id_with_client(&state, &connection, &updated, "manual").unwrap();
    assert_eq!(result.balances_written, 1);
    assert_eq!(
        count(
            &state,
            "SELECT count(*) FROM accounts WHERE source_kind = 'provider'"
        ),
        2
    );
    assert_eq!(count(&state, "SELECT count(*) FROM account_sources"), 2);
    assert_eq!(
        count(
            &state,
            "SELECT count(*) FROM account_sources WHERE unlinked_at IS NOT NULL"
        ),
        1
    );
}

struct UnlinkedAccountActivity;

impl ProviderClient for UnlinkedAccountActivity {
    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            transactions: Capability::Supported,
            balances: Capability::Supported,
            liabilities: Capability::Unsupported,
        }
    }
    fn accounts(&self) -> ProviderResult<Vec<ProviderAccount>> {
        Ok(vec![
            ProviderAccount {
                provider_account_id: "mock-checking-1".into(),
                name: "Demo Everyday".into(),
                mask: "4101".into(),
                currency: "USD".into(),
                account_type: "credit_card".into(),
            },
            ProviderAccount {
                provider_account_id: "mock-savings-1".into(),
                name: "Demo Travel".into(),
                mask: "5501".into(),
                currency: "USD".into(),
                account_type: "credit_card".into(),
            },
        ])
    }
    fn transactions_page(&self, _cursor: Option<&str>) -> ProviderResult<TransactionsPage> {
        Ok(TransactionsPage {
            changes: vec![ProviderTransaction {
                provider_transaction_id: "mock-tx-2".into(),
                provider_account_id: "mock-savings-1".into(),
                amount_minor: 7_500,
                currency: "USD".into(),
                description: "Synthetic Hotel".into(),
                authorized_date: Some("2026-10-23".into()),
                posted_date: None,
                pending: true,
                removed: true,
                pending_transaction_id: None,
                tx_type: "purchase".into(),
                category: Some("Travel".into()),
            }],
            next_cursor: Some("done".into()),
            has_more: false,
        })
    }
    fn balances(&self) -> ProviderResult<Vec<ProviderBalance>> {
        Ok(vec![ProviderBalance {
            provider_account_id: "mock-savings-1".into(),
            current_balance_minor: 75_000,
            available_credit_minor: None,
            credit_limit_minor: None,
            currency: "USD".into(),
            as_of: None,
        }])
    }
    fn liabilities(&self) -> ProviderResult<LiabilitiesResult> {
        Ok(LiabilitiesResult {
            capability: Capability::Unsupported,
            rows: vec![],
        })
    }
}

#[test]
fn unlinked_account_history_is_not_changed_by_later_provider_events() {
    let (_tmp, state, connection) = setup();
    let provider = MockProvider::new(NaiveDate::from_ymd_opt(2026, 10, 23).unwrap());
    sync_connection_by_id_with_client(&state, &connection, &provider, "manual").unwrap();
    let savings_id: String = state
        .with_db(|conn, _h, _s| {
            conn.query_row(
                "SELECT account_id FROM account_sources WHERE provider_account_id = 'mock-savings-1'",
                [],
                |row| row.get(0),
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)
        })
        .unwrap();
    sync::unlink_account(&state, &connection, &savings_id, false).unwrap();

    let result =
        sync_connection_by_id_with_client(&state, &connection, &UnlinkedAccountActivity, "manual")
            .unwrap();
    assert_eq!(result.transactions_removed, 0);
    assert_eq!(result.balances_written, 0);
    assert_eq!(
        count(
            &state,
            "SELECT count(*) FROM transactions WHERE provider_transaction_id = 'mock-tx-2' AND removed = 1"
        ),
        0
    );
    assert_eq!(count(&state, "SELECT count(*) FROM transactions"), 3);
}

#[test]
fn disconnecting_institution_unlinks_every_account_and_stops_sync() {
    let (_tmp, state, connection) = setup();
    let provider = MockProvider::new(NaiveDate::from_ymd_opt(2026, 10, 23).unwrap());
    sync_connection_by_id_with_client(&state, &connection, &provider, "manual").unwrap();

    let deleted = sync::disconnect(&state, &connection, false).unwrap();
    assert_eq!(deleted, 0);
    assert_eq!(count(&state, "SELECT count(*) FROM transactions"), 3);
    assert_eq!(
        count(
            &state,
            "SELECT count(*) FROM connections WHERE status = 'disconnected'"
        ),
        1
    );
    assert_eq!(
        count(
            &state,
            "SELECT count(*) FROM account_sources WHERE unlinked_at IS NOT NULL"
        ),
        2
    );
    assert!(sync::list_connections(&state).unwrap().is_empty());
    let dashboard = dashboard::get(&state, Some("2026-10".into())).unwrap();
    assert!(dashboard
        .overview
        .accounts
        .iter()
        .all(|account| account.connection_status.as_deref() == Some("unlinked")));

    let summary = sync::sync_now(&state, "manual").unwrap();
    assert_eq!(summary.skip_reason.as_deref(), Some("no_connections"));
}

#[test]
fn unlinking_account_can_delete_its_transactions() {
    let (_tmp, state, connection) = setup();
    let provider = MockProvider::new(NaiveDate::from_ymd_opt(2026, 10, 23).unwrap());
    sync_connection_by_id_with_client(&state, &connection, &provider, "manual").unwrap();
    let savings_id: String = state
        .with_db(|conn, _h, _s| {
            conn.query_row(
                "SELECT account_id FROM account_sources WHERE provider_account_id = 'mock-savings-1'",
                [],
                |row| row.get(0),
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)
        })
        .unwrap();

    let deleted = sync::unlink_account(&state, &connection, &savings_id, true).unwrap();
    assert_eq!(deleted, 1);
    assert_eq!(count(&state, "SELECT count(*) FROM transactions"), 2);
    let remaining: i64 = state
        .with_db(|conn, _h, _s| {
            Ok(conn.query_row(
                "SELECT count(*) FROM transactions WHERE account_id = ?1",
                [&savings_id],
                |row| row.get(0),
            )?)
        })
        .unwrap();
    assert_eq!(remaining, 0);
    assert_eq!(
        count(
            &state,
            "SELECT count(*) FROM accounts WHERE source_kind = 'provider'"
        ),
        2,
        "the account and its unlinked source stay"
    );
    assert_eq!(
        count(
            &state,
            "SELECT count(*) FROM security_events WHERE event_type = 'account_unlinked'"
        ),
        1
    );
}

#[test]
fn disconnecting_institution_can_delete_linked_account_transactions() {
    let (_tmp, state, connection) = setup();
    let provider = MockProvider::new(NaiveDate::from_ymd_opt(2026, 10, 23).unwrap());
    sync_connection_by_id_with_client(&state, &connection, &provider, "manual").unwrap();

    let deleted = sync::disconnect(&state, &connection, true).unwrap();
    assert_eq!(deleted, 3);
    assert_eq!(count(&state, "SELECT count(*) FROM transactions"), 0);
    assert_eq!(
        count(
            &state,
            "SELECT count(*) FROM accounts WHERE source_kind = 'provider'"
        ),
        2,
        "accounts and balance history stay"
    );
    assert_eq!(count(&state, "SELECT count(*) FROM balance_snapshots"), 2);
}

#[test]
fn pausing_plaid_connection_keeps_token_and_skips_sync() {
    let (_tmp, state, mock_connection) = setup();
    state
        .with_db(|conn, _h, _s| {
            conn.execute("DELETE FROM connections WHERE id = ?1", [&mock_connection])?;
            Ok(())
        })
        .unwrap();
    let credential_ref = uuid::Uuid::new_v4().to_string();
    store_access_token(
        state.credentials.as_ref(),
        &credential_ref,
        SecretString::new("test-only-plaid-token".into()),
    )
    .unwrap();
    let connection_id = uuid::Uuid::new_v4().to_string();
    state
        .with_db(|conn, _h, _s| {
            conn.execute(
                "INSERT INTO connections (id, provider, environment, institution_name, credential_ref, status, created_at, updated_at) \
                 VALUES (?1, 'plaid', 'sandbox', 'Sandbox Bank', ?2, 'healthy', '2026-10-23T12:00:00Z', '2026-10-23T12:00:00Z')",
                rusqlite::params![connection_id, credential_ref],
            )?;
            Ok(())
        })
        .unwrap();

    sync::pause(&state, &connection_id, false).unwrap();
    let status: String = state
        .with_db(|conn, _h, _s| {
            Ok(conn.query_row(
                "SELECT status FROM connections WHERE id = ?1",
                [&connection_id],
                |row| row.get(0),
            )?)
        })
        .unwrap();
    assert_eq!(status, "paused");
    assert!(
        load_access_token(state.credentials.as_ref(), &credential_ref)
            .unwrap()
            .is_some()
    );
    let connections = sync::list_connections(&state).unwrap();
    assert_eq!(connections.len(), 1);
    assert_eq!(connections[0].status, "paused");
    assert!(sync_connection_by_id_with_client(
        &state,
        &connection_id,
        &MockProvider::default(),
        "manual"
    )
    .is_err());
    let summary = sync::sync_now(&state, "manual").unwrap();
    assert_eq!(summary.skip_reason.as_deref(), Some("no_connections"));
    sync::resume(&state, &connection_id).unwrap();
    let status: String = state
        .with_db(|conn, _h, _s| {
            Ok(conn.query_row(
                "SELECT status FROM connections WHERE id = ?1",
                [&connection_id],
                |row| row.get(0),
            )?)
        })
        .unwrap();
    assert_eq!(status, "healthy");
    assert!(
        load_access_token(state.credentials.as_ref(), &credential_ref)
            .unwrap()
            .is_some()
    );
}

#[test]
fn pausing_can_delete_linked_account_transactions() {
    let (_tmp, state, connection) = setup();
    let provider = MockProvider::new(NaiveDate::from_ymd_opt(2026, 10, 23).unwrap());
    sync_connection_by_id_with_client(&state, &connection, &provider, "manual").unwrap();
    let credential_ref = uuid::Uuid::new_v4().to_string();
    store_access_token(
        state.credentials.as_ref(),
        &credential_ref,
        SecretString::new("test-only-plaid-token".into()),
    )
    .unwrap();
    state
        .with_db(|conn, _h, _s| {
            conn.execute(
                "UPDATE connections SET provider = 'plaid', credential_ref = ?2 WHERE id = ?1",
                rusqlite::params![connection, credential_ref],
            )?;
            Ok(())
        })
        .unwrap();

    let kept = sync::pause(&state, &connection, false).unwrap();
    assert_eq!(kept, 0);
    assert_eq!(count(&state, "SELECT count(*) FROM transactions"), 3);
    let deleted = sync::pause(&state, &connection, true).unwrap();
    assert_eq!(deleted, 3);
    assert_eq!(count(&state, "SELECT count(*) FROM transactions"), 0);
    assert_eq!(count(&state, "SELECT count(*) FROM account_sources"), 2);
    let status: String = state
        .with_db(|conn, _h, _s| {
            Ok(conn.query_row(
                "SELECT status FROM connections WHERE id = ?1",
                [&connection],
                |row| row.get(0),
            )?)
        })
        .unwrap();
    assert_eq!(status, "paused");
}

#[test]
fn paused_connection_hides_account_balances_until_resume() {
    let (_tmp, state, connection) = setup();
    let provider = MockProvider::new(NaiveDate::from_ymd_opt(2026, 10, 23).unwrap());
    sync_connection_by_id_with_client(&state, &connection, &provider, "manual").unwrap();
    let credential_ref = uuid::Uuid::new_v4().to_string();
    store_access_token(
        state.credentials.as_ref(),
        &credential_ref,
        SecretString::new("test-only-plaid-token".into()),
    )
    .unwrap();
    state
        .with_db(|conn, _h, _s| {
            conn.execute(
                "UPDATE connections SET provider = 'plaid', credential_ref = ?2 WHERE id = ?1",
                rusqlite::params![connection, credential_ref],
            )?;
            Ok(())
        })
        .unwrap();

    sync::pause(&state, &connection, false).unwrap();
    let hidden = dashboard::get(&state, Some("2026-10".into())).unwrap();
    assert_eq!(hidden.overview.accounts.len(), 2);
    assert!(hidden
        .overview
        .accounts
        .iter()
        .all(
            |account| account.connection_status.as_deref() == Some("paused")
                && account.current_balance_minor.is_none()
                && account.available_credit_minor.is_none()
                && account.balance_retrieved_at.is_none()
        ));

    sync::resume(&state, &connection).unwrap();
    let visible = dashboard::get(&state, Some("2026-10".into())).unwrap();
    assert!(visible
        .overview
        .accounts
        .iter()
        .all(|account| account.current_balance_minor.is_some()));
}

struct RelinkedProvider {
    accounts: Vec<ProviderAccount>,
    changes: Vec<ProviderTransaction>,
}

impl ProviderClient for RelinkedProvider {
    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            transactions: Capability::Supported,
            balances: Capability::Unsupported,
            liabilities: Capability::Unsupported,
        }
    }
    fn accounts(&self) -> ProviderResult<Vec<ProviderAccount>> {
        Ok(self.accounts.clone())
    }
    fn transactions_page(&self, cursor: Option<&str>) -> ProviderResult<TransactionsPage> {
        if cursor.is_some() {
            return Ok(TransactionsPage {
                changes: vec![],
                next_cursor: Some("done".into()),
                has_more: false,
            });
        }
        Ok(TransactionsPage {
            changes: self.changes.clone(),
            next_cursor: Some("done".into()),
            has_more: false,
        })
    }
    fn balances(&self) -> ProviderResult<Vec<ProviderBalance>> {
        Ok(vec![])
    }
    fn liabilities(&self) -> ProviderResult<LiabilitiesResult> {
        Ok(LiabilitiesResult {
            capability: Capability::Unsupported,
            rows: vec![],
        })
    }
}

fn insert_new_connection(state: &AppState) -> String {
    let id = uuid::Uuid::new_v4().to_string();
    state
        .with_db(|conn, _h, _s| {
            conn.execute(
                "INSERT INTO connections (id, provider, environment, institution_name, credential_ref, status, created_at, updated_at) \
                 VALUES (?1, 'mock', 'sandbox', 'Synthetic Bank', ?2, 'healthy', '2026-10-23T12:00:00Z', '2026-10-23T12:00:00Z')",
                rusqlite::params![id, uuid::Uuid::new_v4().to_string()],
            )?;
            Ok(())
        })
        .unwrap();
    id
}

#[test]
fn relinking_reuses_preserved_accounts_and_does_not_duplicate_transactions() {
    let (_tmp, state, first_connection) = setup();
    let provider = MockProvider::new(NaiveDate::from_ymd_opt(2026, 10, 23).unwrap());
    sync_connection_by_id_with_client(&state, &first_connection, &provider, "manual").unwrap();
    sync::disconnect(&state, &first_connection, false).unwrap();
    assert_eq!(count(&state, "SELECT count(*) FROM transactions"), 3);
    let second_connection = insert_new_connection(&state);

    let relinked = RelinkedProvider {
        accounts: vec![
            ProviderAccount {
                provider_account_id: "relinked-checking-1".into(),
                name: "Demo Everyday".into(),
                mask: "4101".into(),
                currency: "USD".into(),
                account_type: "credit_card".into(),
            },
            ProviderAccount {
                provider_account_id: "relinked-savings-1".into(),
                name: "Demo Travel".into(),
                mask: "5501".into(),
                currency: "USD".into(),
                account_type: "credit_card".into(),
            },
        ],
        changes: vec![
            ProviderTransaction {
                provider_transaction_id: "relinked-tx-1".into(),
                provider_account_id: "relinked-checking-1".into(),
                amount_minor: 2_450,
                currency: "USD".into(),
                description: "Synthetic Coffee".into(),
                authorized_date: Some("2026-10-23".into()),
                posted_date: Some("2026-10-23".into()),
                pending: false,
                removed: false,
                pending_transaction_id: None,
                tx_type: "purchase".into(),
                category: Some("Dining".into()),
            },
            ProviderTransaction {
                provider_transaction_id: "relinked-tx-2".into(),
                provider_account_id: "relinked-savings-1".into(),
                amount_minor: 7_500,
                currency: "USD".into(),
                description: "Synthetic Hotel".into(),
                authorized_date: Some("2026-10-23".into()),
                posted_date: None,
                pending: true,
                removed: false,
                pending_transaction_id: None,
                tx_type: "purchase".into(),
                category: Some("Travel".into()),
            },
            ProviderTransaction {
                provider_transaction_id: "relinked-tx-3".into(),
                provider_account_id: "relinked-checking-1".into(),
                amount_minor: 1_200,
                currency: "USD".into(),
                description: "Synthetic Refund".into(),
                authorized_date: Some("2026-10-23".into()),
                posted_date: Some("2026-10-23".into()),
                pending: false,
                removed: false,
                pending_transaction_id: None,
                tx_type: "refund".into(),
                category: Some("Dining".into()),
            },
        ],
    };
    let result =
        sync_connection_by_id_with_client(&state, &second_connection, &relinked, "manual").unwrap();
    assert_eq!(result.transactions_added, 0);
    assert_eq!(
        count(
            &state,
            "SELECT count(*) FROM accounts WHERE source_kind = 'provider'"
        ),
        2,
        "the old accounts are reused instead of duplicated"
    );
    assert_eq!(count(&state, "SELECT count(*) FROM transactions"), 3);
    assert_eq!(
        count(
            &state,
            "SELECT count(*) FROM transactions WHERE provider_transaction_id LIKE 'relinked-tx-%'"
        ),
        3
    );
    assert_eq!(
        count(
            &state,
            &format!(
                "SELECT count(*) FROM transactions WHERE source_connection_id = '{second_connection}'"
            )
        ),
        3
    );
    let active_sources: i64 = state
        .with_db(|conn, _h, _s| {
            Ok(conn.query_row(
                "SELECT count(*) FROM account_sources WHERE connection_id = ?1 AND unlinked_at IS NULL",
                [&second_connection],
                |row| row.get(0),
            )?)
        })
        .unwrap();
    assert_eq!(active_sources, 2);
}

#[test]
fn syncing_an_existing_duplicate_reuses_legacy_history() {
    let (_tmp, state, first_connection) = setup();
    let provider = MockProvider::new(NaiveDate::from_ymd_opt(2026, 10, 23).unwrap());
    sync_connection_by_id_with_client(&state, &first_connection, &provider, "manual").unwrap();
    sync::disconnect(&state, &first_connection, false).unwrap();
    let second_connection = insert_new_connection(&state);

    type LegacyAccountRow = (
        String,
        String,
        String,
        String,
        Option<String>,
        String,
        String,
    );
    let legacy_accounts: Vec<LegacyAccountRow> = state
        .with_db(|conn, _h, _s| {
            let mut stmt = conn.prepare(
                "SELECT s.provider_account_id, s.account_id, a.issuer, a.display_name, a.last_four, a.account_type, a.currency \
                 FROM account_sources s JOIN accounts a ON a.id = s.account_id \
                 WHERE s.connection_id = ?1",
            )?;
            let rows = stmt.query_map([&first_connection], |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                    row.get(6)?,
                ))
            })?;
            rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
        })
        .unwrap();

    let mut duplicate_accounts = std::collections::HashMap::new();
    let mut provider_accounts = Vec::new();
    for (
        provider_account_id,
        account_id,
        issuer,
        display_name,
        last_four,
        account_type,
        currency,
    ) in &legacy_accounts
    {
        let duplicate_id = uuid::Uuid::new_v4().to_string();
        let relinked_provider_id = format!("relinked-{provider_account_id}");
        duplicate_accounts.insert(account_id.clone(), duplicate_id.clone());
        state
            .with_db(|conn, _h, _s| {
                conn.execute(
                    "INSERT INTO accounts (id, issuer, display_name, last_four, account_type, currency, \
                        credit_limit_minor, include_in_overview, archived, source_kind, created_at, updated_at) \
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, 500000, 1, 0, 'provider', \
                        '2026-10-23T12:00:00Z', '2026-10-23T12:00:00Z')",
                    rusqlite::params![
                        duplicate_id,
                        issuer,
                        display_name,
                        last_four,
                        account_type,
                        currency
                    ],
                )?;
                conn.execute(
                    "INSERT INTO account_sources (id, account_id, connection_id, provider_account_id, \
                        provider_mask, linked_at) \
                     VALUES (?1, ?2, ?3, ?4, ?5, '2026-10-23T12:00:00Z')",
                    rusqlite::params![
                        uuid::Uuid::new_v4().to_string(),
                        duplicate_id,
                        second_connection,
                        relinked_provider_id,
                        last_four
                    ],
                )?;
                Ok(())
            })
            .unwrap();
        provider_accounts.push(ProviderAccount {
            provider_account_id: relinked_provider_id,
            name: display_name.clone(),
            mask: last_four.clone().unwrap_or_default(),
            currency: currency.clone(),
            account_type: account_type.clone(),
        });
    }

    let legacy_transactions: Vec<(String, String, String)> = state
        .with_db(|conn, _h, _s| {
            let mut stmt = conn.prepare(
                "SELECT id, provider_transaction_id, account_id FROM transactions \
                 WHERE source_kind = 'provider' ORDER BY id",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })?;
            rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
        })
        .unwrap();
    state
        .with_db(|conn, _h, _s| {
            conn.execute(
                "INSERT INTO transaction_overrides (transaction_id, notes, edited_at) \
                 VALUES (?1, 'kept note', '2026-10-23T12:00:00Z')",
                [&legacy_transactions[0].0],
            )?;
            for (old_id, old_provider_id, old_account_id) in &legacy_transactions {
                let duplicate_account_id = &duplicate_accounts[old_account_id];
                conn.execute(
                    "INSERT INTO transactions (id, account_id, source_kind, provider_transaction_id, \
                        source_connection_id, pending, authorized_date, posted_date, reporting_date, \
                        reporting_date_source, amount_minor, currency, raw_description, \
                        merchant_normalized, merchant_display, category, tx_type, excluded, removed, \
                        source_updated_at, created_at, updated_at) \
                     SELECT ?1, ?2, source_kind, ?3, ?4, pending, authorized_date, posted_date, \
                        reporting_date, reporting_date_source, amount_minor, currency, \
                        raw_description, merchant_normalized, merchant_display, category, tx_type, \
                        excluded, removed, source_updated_at, created_at, updated_at \
                     FROM transactions WHERE id = ?5",
                    rusqlite::params![
                        uuid::Uuid::new_v4().to_string(),
                        duplicate_account_id,
                        format!("duplicate-{old_provider_id}"),
                        second_connection,
                        old_id
                    ],
                )?;
            }
            Ok(())
        })
        .unwrap();

    let relinked = RelinkedProvider {
        accounts: provider_accounts,
        changes: vec![],
    };
    sync_connection_by_id_with_client(&state, &second_connection, &relinked, "manual").unwrap();
    assert_eq!(
        count(&state, "SELECT count(*) FROM transactions"),
        3,
        "legacy duplicates collapse into the current rows"
    );
    assert_eq!(
        count(
            &state,
            "SELECT count(*) FROM accounts WHERE archived = 1 AND source_kind = 'provider'"
        ),
        2,
        "the old duplicate accounts are archived"
    );
    assert_eq!(
        count(
            &state,
            "SELECT count(*) FROM transaction_overrides WHERE notes = 'kept note'"
        ),
        1
    );
}

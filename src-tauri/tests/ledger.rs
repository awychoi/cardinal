//! Financial-domain integration tests against a real encrypted SQLCipher vault.

use chrono::NaiveDate;

use cardinal_lib::domain::dates::Month;
use cardinal_lib::security::crypto::SecretString;
use cardinal_lib::services::{dashboard, vault};
use cardinal_lib::state::AppState;
use cardinal_lib::storage::accounts::{create_manual, set_archived, AccountInput, AccountType};
use cardinal_lib::storage::categories;
use cardinal_lib::storage::edits::{
    create_rule, get_detail, list_rules, set_override, MerchantRuleInput, OverrideInput,
};
use cardinal_lib::storage::ledger::{
    latest_activity, month_summary, query_ledger, search_ledger, spend_history, LedgerQuery,
    LedgerSearchRequest,
};
use cardinal_lib::storage::overview::{card_cycles, overview};

const PASS: &str = "correct horse battery staple ledger";

fn setup() -> (tempfile::TempDir, AppState) {
    let tmp = tempfile::tempdir().unwrap();
    let state = AppState::new(tmp.path().to_path_buf()).unwrap();
    vault::create(&state, SecretString::new(PASS.to_string())).unwrap();
    (tmp, state)
}

fn account(state: &AppState, name: &str, currency: &str) -> String {
    state
        .with_db(|conn, _header, _settings| {
            create_manual(
                conn,
                &AccountInput {
                    issuer: "Test Bank".into(),
                    display_name: name.into(),
                    last_four: Some("4242".into()),
                    account_type: AccountType::CreditCard,
                    currency: currency.into(),
                    credit_limit_minor: Some(500_000),
                    include_in_overview: true,
                    current_balance_minor: None,
                },
            )
            .map(|account| account.id)
        })
        .unwrap()
}

fn depository_account(
    state: &AppState,
    name: &str,
    account_type: AccountType,
    current_balance_minor: Option<i64>,
) -> String {
    state
        .with_db(|conn, _header, _settings| {
            create_manual(
                conn,
                &AccountInput {
                    issuer: "Test Bank".into(),
                    display_name: name.into(),
                    last_four: Some("1201".into()),
                    account_type,
                    currency: "USD".into(),
                    credit_limit_minor: None,
                    include_in_overview: true,
                    current_balance_minor,
                },
            )
            .map(|account| account.id)
        })
        .unwrap()
}

#[allow(clippy::too_many_arguments)]
fn tx(
    state: &AppState,
    account_id: &str,
    reporting_date: &str,
    amount_minor: i64,
    tx_type: &str,
    merchant: &str,
    category: Option<&str>,
    pending: bool,
    excluded: bool,
    currency: &str,
    authorized: Option<&str>,
    posted: Option<&str>,
) -> String {
    let id = uuid::Uuid::new_v4().to_string();
    let source = if authorized.is_some() {
        "authorized"
    } else if posted.is_some() {
        "posted"
    } else {
        "manual"
    };
    state
        .with_db(|conn, _header, _settings| {
            conn.execute(
                "INSERT INTO transactions (id, account_id, source_kind, provider_transaction_id, \
                    pending, authorized_date, posted_date, reporting_date, reporting_date_source, \
                    amount_minor, currency, raw_description, merchant_normalized, merchant_display, \
                    category, tx_type, excluded, removed, created_at, updated_at) \
                 VALUES (?1, ?2, 'demo', NULL, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 0, ?16, ?16)",
                rusqlite::params![
                    id,
                    account_id,
                    i64::from(pending),
                    authorized,
                    posted,
                    reporting_date,
                    source,
                    amount_minor,
                    currency,
                    format!("{merchant} raw description"),
                    merchant.to_lowercase(),
                    merchant,
                    category,
                    tx_type,
                    i64::from(excluded),
                    "2026-10-23T12:00:00Z"
                ],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            Ok(())
        })
        .unwrap();
    id
}

fn balance(state: &AppState, account_id: &str, minor: i64) {
    state
        .with_db(|conn, _header, _settings| {
            conn.execute(
                "INSERT INTO balance_snapshots (id, account_id, current_balance_minor, available_credit_minor, \
                    credit_limit_minor, currency, retrieved_at, provider_as_of, provenance, source_connection_id) \
                 VALUES (?1, ?2, ?3, ?4, ?5, 'USD', '2026-10-23T10:00:00Z', NULL, 'manual', NULL)",
                rusqlite::params![uuid::Uuid::new_v4().to_string(), account_id, minor, 300_000i64, 500_000i64],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            Ok(())
        })
        .unwrap();
}

fn provider_payment(
    state: &AppState,
    account_id: &str,
    due: Option<&str>,
    minimum: Option<i64>,
    statement: Option<i64>,
) {
    state
        .with_db(|conn, _header, _settings| {
            conn.execute(
                "INSERT INTO payment_snapshots (id, account_id, next_due_date, minimum_due_minor, \
                    statement_balance_minor, last_statement_issue_date, next_closing_date, retrieved_at, provenance, source_connection_id) \
                 VALUES (?1, ?2, ?3, ?4, ?5, '2026-10-05', NULL, '2026-10-23T10:00:00Z', 'provider', NULL)",
                rusqlite::params![uuid::Uuid::new_v4().to_string(), account_id, due, minimum, statement],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            Ok(())
        })
        .unwrap();
}

fn manual_payment(
    state: &AppState,
    account_id: &str,
    due: Option<&str>,
    minimum: Option<i64>,
    statement: Option<i64>,
    valid_through: Option<&str>,
) {
    state
        .with_db(|conn, _header, _settings| {
            conn.execute(
                "INSERT INTO manual_payment_metadata (account_id, statement_balance_minor, minimum_due_minor, \
                    next_due_date, valid_through_date, created_at, updated_at) \
                 VALUES (?1, ?2, ?3, ?4, ?5, '2026-10-23T10:00:00Z', '2026-10-23T10:00:00Z')",
                rusqlite::params![account_id, statement, minimum, due, valid_through],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            Ok(())
        })
        .unwrap();
}

fn october_fixture(state: &AppState) -> String {
    let account = account(state, "Everyday Card", "USD");
    tx(
        state,
        &account,
        "2026-10-02",
        10_000,
        "purchase",
        "Acme Market",
        Some("Groceries"),
        false,
        false,
        "USD",
        None,
        None,
    );
    tx(
        state,
        &account,
        "2026-10-31",
        5_000,
        "purchase",
        "Bilt",
        Some("Travel"),
        false,
        false,
        "USD",
        Some("2026-10-31"),
        Some("2026-11-02"),
    );
    tx(
        state,
        &account,
        "2026-10-20",
        -2_500,
        "refund",
        "Acme Market",
        Some("Groceries"),
        false,
        false,
        "USD",
        None,
        None,
    );
    tx(
        state,
        &account,
        "2026-10-10",
        500,
        "fee",
        "Acme Market",
        Some("Fees"),
        false,
        false,
        "USD",
        None,
        None,
    );
    tx(
        state,
        &account,
        "2026-10-11",
        200,
        "interest",
        "Citi",
        Some("Interest"),
        false,
        false,
        "USD",
        None,
        None,
    );
    tx(
        state,
        &account,
        "2026-10-05",
        -20_000,
        "payment",
        "Payment Thank You",
        None,
        false,
        false,
        "USD",
        None,
        None,
    );
    tx(
        state,
        &account,
        "2026-10-06",
        7_000,
        "transfer",
        "Transfer",
        None,
        false,
        false,
        "USD",
        None,
        None,
    );
    tx(
        state,
        &account,
        "2026-10-12",
        4_000,
        "purchase",
        "Acme Market",
        Some("Groceries"),
        false,
        true,
        "USD",
        None,
        None,
    );
    tx(
        state,
        &account,
        "2026-10-18",
        7_500,
        "purchase",
        "Pending Shop",
        Some("Shopping"),
        true,
        false,
        "USD",
        None,
        None,
    );
    tx(
        state,
        &account,
        "2026-10-15",
        2_000,
        "purchase",
        "Corner Cafe",
        Some("Dining"),
        false,
        false,
        "USD",
        None,
        None,
    );
    tx(
        state,
        &account,
        "2026-10-15",
        2_000,
        "purchase",
        "Corner Cafe",
        Some("Dining"),
        false,
        false,
        "USD",
        None,
        None,
    );
    tx(
        state,
        &account,
        "2026-10-15",
        5_000,
        "purchase",
        "Cafe Europe",
        Some("Dining"),
        false,
        false,
        "EUR",
        None,
        None,
    );
    tx(
        state,
        &account,
        "2026-11-01",
        9_999,
        "purchase",
        "November Shop",
        Some("Shopping"),
        false,
        false,
        "USD",
        None,
        Some("2026-11-01"),
    );
    account
}

#[test]
fn october_summary_components_reconcile_exactly() {
    let (_tmp, state) = setup();
    let _account = october_fixture(&state);
    let summary = state
        .with_db(|conn, _header, _settings| {
            month_summary(conn, Month::new(2026, 10).unwrap(), "USD")
        })
        .unwrap();

    assert_eq!(summary.gross_purchases_minor, 19_000);
    assert_eq!(summary.refunds_minor, -2_500);
    assert_eq!(summary.fees_interest_minor, 700);
    assert_eq!(summary.net_spending_minor, 17_200);
    assert_eq!(summary.pending_subtotal_minor, 7_500);
    assert_eq!(summary.pending_count, 1);
    assert_eq!(summary.eligible_count, 7);
    assert_eq!(summary.other_currency_row_count, 1);
    // October rows: 13 inserted; November row is outside the month.
    assert_eq!(summary.row_count, 12);
    assert!(summary.reconciliation.exact);
    assert_eq!(summary.reconciliation.eligible_net_minor, 17_200);
    assert_eq!(summary.reconciliation.supplier_net_minor, 17_200);
    assert_eq!(summary.reconciliation.category_net_minor, 17_200);

    let acme = summary
        .suppliers
        .iter()
        .find(|s| s.key == "Acme Market")
        .unwrap();
    assert_eq!(acme.gross_minor, 10_500);
    assert_eq!(acme.refunds_minor, -2_500);
    assert_eq!(acme.net_minor, 8_000);
    assert_eq!(acme.count, 3); // excluded purchase is not eligible
    let cafe = summary
        .suppliers
        .iter()
        .find(|s| s.key == "Corner Cafe")
        .unwrap();
    assert_eq!(
        cafe.count, 2,
        "identical legitimate purchases stay distinct"
    );
    assert_eq!(cafe.net_minor, 4_000);
    assert!(summary.suppliers.iter().all(|s| s.key != "Cafe Europe"));
    assert!(summary
        .suppliers
        .iter()
        .all(|s| s.key != "Payment Thank You"));

    let groceries = summary
        .categories
        .iter()
        .find(|c| c.key == "Groceries")
        .unwrap();
    assert_eq!(groceries.net_minor, 7_500);
}

#[test]
fn month_boundary_uses_authorization_date_and_historical_month_is_independent() {
    let (_tmp, state) = setup();
    let account = october_fixture(&state);
    balance(&state, &account, 123_456);
    let october = state
        .with_db(|conn, _h, _s| month_summary(conn, Month::new(2026, 10).unwrap(), "USD"))
        .unwrap();
    let september = state
        .with_db(|conn, _h, _s| month_summary(conn, Month::new(2026, 9).unwrap(), "USD"))
        .unwrap();
    assert_eq!(september.net_spending_minor, 0);
    assert_eq!(october.net_spending_minor, 17_200);
    let view = state
        .with_db(|conn, _h, _s| overview(conn, NaiveDate::from_ymd_opt(2026, 10, 23).unwrap()))
        .unwrap();
    assert_eq!(view.balances.card_known_total_minor, 123_456);
    assert!(view.balances.card_complete);
}

#[test]
fn manual_credit_limit_fills_a_missing_snapshot_limit() {
    let (_tmp, state) = setup();
    let card_id = account(&state, "Manual Limit Card", "USD");
    let today = NaiveDate::from_ymd_opt(2026, 10, 23).unwrap();

    // The account row already carries the manually entered limit even before
    // any balance snapshot exists.
    let view = state.with_db(|conn, _h, _s| overview(conn, today)).unwrap();
    let card = view
        .accounts
        .iter()
        .find(|account| account.account_id == card_id)
        .unwrap();
    assert_eq!(card.current_balance_minor, None);
    assert_eq!(card.credit_limit_minor, Some(500_000));

    // A snapshot with no limit of its own falls back to the account limit.
    state
        .with_db(|conn, _h, _s| {
            conn.execute(
                "INSERT INTO balance_snapshots (id, account_id, current_balance_minor, available_credit_minor, \
                    credit_limit_minor, currency, retrieved_at, provider_as_of, provenance, source_connection_id) \
                 VALUES (?1, ?2, 12_345, NULL, NULL, 'USD', '2026-10-23T10:00:00Z', NULL, 'manual', NULL)",
                rusqlite::params![uuid::Uuid::new_v4().to_string(), card_id],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            Ok(())
        })
        .unwrap();
    let view = state.with_db(|conn, _h, _s| overview(conn, today)).unwrap();
    let card = view
        .accounts
        .iter()
        .find(|account| account.account_id == card_id)
        .unwrap();
    assert_eq!(card.current_balance_minor, Some(12_345));
    assert_eq!(card.credit_limit_minor, Some(500_000));
    assert_eq!(card.available_credit_minor, None);

    // A provider-reported snapshot limit still wins over the account column;
    // sync owns that value.
    state
        .with_db(|conn, _h, _s| {
            conn.execute(
                "INSERT INTO balance_snapshots (id, account_id, current_balance_minor, available_credit_minor, \
                    credit_limit_minor, currency, retrieved_at, provider_as_of, provenance, source_connection_id) \
                 VALUES (?1, ?2, 100_000, 700_000, 800_000, 'USD', '2026-10-23T11:00:00Z', NULL, 'provider', NULL)",
                rusqlite::params![uuid::Uuid::new_v4().to_string(), card_id],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            Ok(())
        })
        .unwrap();
    let view = state.with_db(|conn, _h, _s| overview(conn, today)).unwrap();
    let card = view
        .accounts
        .iter()
        .find(|account| account.account_id == card_id)
        .unwrap();
    assert_eq!(card.credit_limit_minor, Some(800_000));
    assert_eq!(card.available_credit_minor, Some(700_000));
}

#[test]
fn pending_is_separate_and_posted_replacement_does_not_double_count() {
    let (_tmp, state) = setup();
    let account = account(&state, "Pending Card", "USD");
    let pending_id = tx(
        &state,
        &account,
        "2026-10-18",
        7_500,
        "purchase",
        "Pending Shop",
        Some("Shopping"),
        true,
        false,
        "USD",
        None,
        None,
    );
    let posted_id = tx(
        &state,
        &account,
        "2026-10-19",
        7_500,
        "purchase",
        "Pending Shop",
        Some("Shopping"),
        false,
        false,
        "USD",
        None,
        None,
    );
    state
        .with_db(|conn, _h, _s| {
            conn.execute(
                "UPDATE transactions SET pending_link_id = ?1 WHERE id = ?2",
                rusqlite::params![pending_id, posted_id],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            Ok(())
        })
        .unwrap();
    let summary = state
        .with_db(|conn, _h, _s| month_summary(conn, Month::new(2026, 10).unwrap(), "USD"))
        .unwrap();
    assert_eq!(summary.net_spending_minor, 7_500);
    assert_eq!(summary.pending_subtotal_minor, 7_500);
    assert_eq!(summary.eligible_count, 1);
}

#[test]
fn overrides_change_eligibility_and_display_without_changing_source_fields() {
    let (_tmp, state) = setup();
    let _account = october_fixture(&state);
    let first_id: String = state
        .with_db(|conn, _h, _s| {
            conn.query_row(
                "SELECT id FROM transactions WHERE merchant_display = 'Acme Market' AND amount_minor = 10000",
                [],
                |row| row.get(0),
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)
        })
        .unwrap();
    state
        .with_db(|conn, _h, _s| {
            conn.execute(
                "INSERT INTO transaction_overrides (transaction_id, merchant_alias, category, type_correction, excluded, notes, edited_at) \
                 VALUES (?1, 'Acme Market & Co', 'Household', NULL, 1, 'reviewed by owner', '2026-10-23T12:00:00Z')",
                [&first_id],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            Ok(())
        })
        .unwrap();

    let summary = state
        .with_db(|conn, _h, _s| month_summary(conn, Month::new(2026, 10).unwrap(), "USD"))
        .unwrap();
    assert_eq!(summary.gross_purchases_minor, 9_000);
    assert_eq!(summary.net_spending_minor, 7_200);

    let page = state
        .with_db(|conn, _h, _s| {
            query_ledger(
                conn,
                &LedgerQuery {
                    start_date: "2026-10-01".into(),
                    end_date_exclusive: "2026-11-01".into(),
                    account_ids: vec![],
                    category: None,
                    status: None,
                    tx_type: None,
                    search: Some("Acme Market & Co".into()),
                    sort: None,
                    page: None,
                    page_size: Some(50),
                },
            )
        })
        .unwrap();
    assert_eq!(page.rows.len(), 1);
    assert_eq!(page.rows[0].merchant, "Acme Market & Co");
    assert!(page.rows[0].excluded);
    assert_eq!(page.rows[0].notes.as_deref(), Some("reviewed by owner"));
    assert_eq!(page.rows[0].raw_description, "Acme Market raw description");
}

#[test]
fn ledger_search_filters_sort_and_pagination_are_parameterized() {
    let (_tmp, state) = setup();
    let first_account = october_fixture(&state);
    let other = account(&state, "Other Card", "USD");
    tx(
        &state,
        &other,
        "2026-10-03",
        1_234,
        "purchase",
        "Zeta Shop",
        Some("Other"),
        false,
        false,
        "USD",
        None,
        None,
    );

    let page = state
        .with_db(|conn, _h, _s| {
            query_ledger(
                conn,
                &LedgerQuery {
                    start_date: "2026-10-01".into(),
                    end_date_exclusive: "2026-11-01".into(),
                    account_ids: vec![],
                    category: Some("Groceries".into()),
                    status: None,
                    tx_type: None,
                    search: None,
                    sort: Some("amount_desc".into()),
                    page: None,
                    page_size: Some(2),
                },
            )
        })
        .unwrap();
    assert_eq!(page.row_count, 3);
    assert_eq!(page.page_size, 2);
    assert_eq!(page.rows.len(), 2);
    assert!(page.rows[0].amount_minor >= page.rows[1].amount_minor);
    assert_eq!(page.subtotals.len(), 1);
    assert_eq!(page.subtotals[0].currency, "USD");
    assert_eq!(page.subtotals[0].eligible_minor, 7_500);
    assert_eq!(page.subtotals[0].eligible_count, 2);

    // Escaped LIKE: a literal % in the search matches nothing here.
    let percent = state
        .with_db(|conn, _h, _s| {
            query_ledger(
                conn,
                &LedgerQuery {
                    start_date: "2026-10-01".into(),
                    end_date_exclusive: "2026-11-01".into(),
                    account_ids: vec![],
                    category: None,
                    status: None,
                    tx_type: None,
                    search: Some("%".into()),
                    sort: None,
                    page: None,
                    page_size: None,
                },
            )
        })
        .unwrap();
    assert_eq!(percent.rows.len(), 0);

    // Injection-shaped search is a parameter, not SQL.
    let injection = state
        .with_db(|conn, _h, _s| {
            query_ledger(
                conn,
                &LedgerQuery {
                    start_date: "2026-10-01".into(),
                    end_date_exclusive: "2026-11-01".into(),
                    account_ids: vec![],
                    category: None,
                    status: None,
                    tx_type: None,
                    search: Some("'; DROP TABLE accounts; --".into()),
                    sort: None,
                    page: None,
                    page_size: None,
                },
            )
        })
        .unwrap();
    assert_eq!(injection.rows.len(), 0);
    let account_count: i64 = state
        .with_db(|conn, _h, _s| {
            conn.query_row("SELECT count(*) FROM accounts", [], |row| row.get(0))
                .map_err(|_| cardinal_lib::error::AppError::Database)
        })
        .unwrap();
    assert_eq!(account_count, 2);

    // A SQL-shaped sort is rejected by the closed enum before query execution.
    let bad_sort = state.with_db(|conn, _h, _s| {
        query_ledger(
            conn,
            &LedgerQuery {
                start_date: "2026-10-01".into(),
                end_date_exclusive: "2026-11-01".into(),
                account_ids: vec![],
                category: None,
                status: None,
                tx_type: None,
                search: None,
                sort: Some("amount_minor DESC; DROP TABLE accounts".into()),
                page: None,
                page_size: None,
            },
        )
    });
    assert!(bad_sort.is_err());

    // Account filter.
    let filtered = state
        .with_db(|conn, _h, _s| {
            query_ledger(
                conn,
                &LedgerQuery {
                    start_date: "2026-10-01".into(),
                    end_date_exclusive: "2026-11-01".into(),
                    account_ids: vec![other.clone()],
                    category: None,
                    status: None,
                    tx_type: None,
                    search: None,
                    sort: None,
                    page: None,
                    page_size: None,
                },
            )
        })
        .unwrap();
    assert_eq!(filtered.rows.len(), 1);
    assert_eq!(filtered.rows[0].account_id, other);
    let _ = first_account;
}

#[test]
fn current_balances_and_payment_metadata_keep_missing_distinct_from_zero() {
    let (_tmp, state) = setup();
    let known = account(&state, "Known Balance", "USD");
    let missing = account(&state, "Missing Balance", "USD");
    let zero_due = account(&state, "Zero Due", "USD");
    balance(&state, &known, 50_000);
    provider_payment(&state, &known, Some("2026-10-30"), None, Some(120_000));
    provider_payment(&state, &zero_due, Some("2026-10-25"), Some(0), Some(80_000));
    // Missing account gets no balance snapshot at all.
    let _ = missing;

    let view = state
        .with_db(|conn, _h, _s| overview(conn, NaiveDate::from_ymd_opt(2026, 10, 23).unwrap()))
        .unwrap();
    assert_eq!(view.balances.card_known_total_minor, 50_000);
    assert_eq!(view.balances.card_accounts_with_balance, 1);
    assert_eq!(view.balances.card_accounts_missing_balance, 2);
    assert!(!view.balances.card_complete);

    let known_card = view
        .accounts
        .iter()
        .find(|a| a.display_name == "Known Balance")
        .unwrap();
    assert_eq!(
        known_card.payment.next_due_date.as_deref(),
        Some("2026-10-30")
    );
    assert_eq!(known_card.payment.due_amount_minor, None);
    assert_eq!(known_card.payment.due_amount_kind, "not_reported");
    assert_eq!(known_card.payment.statement_balance_minor, Some(120_000));
    assert_ne!(
        known_card.payment.due_amount_minor, known_card.payment.statement_balance_minor,
        "a statement balance must never become the amount due"
    );
    let zero_card = view
        .accounts
        .iter()
        .find(|a| a.display_name == "Zero Due")
        .unwrap();
    assert_eq!(zero_card.payment.due_amount_minor, Some(0));
    assert_eq!(zero_card.payment.due_amount_kind, "reported_zero");
    assert_eq!(view.upcoming.entries.len(), 2);
    // Known balance total excludes the missing accounts; upcoming sums only known amounts.
    assert_eq!(view.upcoming.known_total_minor, 0);
    assert_eq!(view.upcoming.unknown_amount_count, 1);
    assert!(!view.upcoming.complete);
}

#[test]
fn valid_manual_payment_metadata_is_independent_and_can_override_provider() {
    let (_tmp, state) = setup();
    let account = account(&state, "Manual Card", "USD");
    provider_payment(
        &state,
        &account,
        Some("2026-10-30"),
        Some(3_000),
        Some(90_000),
    );
    manual_payment(
        &state,
        &account,
        Some("2026-10-27"),
        Some(2_500),
        Some(88_000),
        Some("2026-10-31"),
    );
    let view = state
        .with_db(|conn, _h, _s| overview(conn, NaiveDate::from_ymd_opt(2026, 10, 23).unwrap()))
        .unwrap();
    let card = &view.accounts[0];
    assert_eq!(card.payment.next_due_date.as_deref(), Some("2026-10-27"));
    assert_eq!(card.payment.due_amount_minor, Some(2_500));
    assert_eq!(card.payment.due_source.as_deref(), Some("manual"));
    assert_eq!(card.payment.statement_balance_minor, Some(88_000));
    assert_eq!(
        card.payment.statement_balance_source.as_deref(),
        Some("manual")
    );

    // Expired manual facts fall back to the provider, with the expiry surfaced.
    state
        .with_db(|conn, _h, _s| {
            conn.execute(
                "UPDATE manual_payment_metadata SET valid_through_date = '2026-10-01' WHERE account_id = ?1",
                [&account],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            Ok(())
        })
        .unwrap();
    let view = state
        .with_db(|conn, _h, _s| overview(conn, NaiveDate::from_ymd_opt(2026, 10, 23).unwrap()))
        .unwrap();
    let card = &view.accounts[0];
    assert!(card.payment.manual_expired);
    assert_eq!(card.payment.next_due_date.as_deref(), Some("2026-10-30"));
    assert_eq!(card.payment.due_amount_minor, Some(3_000));
    assert_eq!(card.payment.due_source.as_deref(), Some("provider"));
}

#[test]
fn upcoming_window_and_non_usd_balances_are_separated() {
    let (_tmp, state) = setup();
    let within = account(&state, "Due Soon", "USD");
    let outside = account(&state, "Due Later", "USD");
    let eur = account(&state, "Euro Card", "EUR");
    balance(&state, &within, 10_000);
    balance(&state, &outside, 20_000);
    balance(&state, &eur, 30_000);
    provider_payment(
        &state,
        &within,
        Some("2026-10-25"),
        Some(1_000),
        Some(10_000),
    );
    provider_payment(
        &state,
        &outside,
        Some("2026-11-20"),
        Some(2_000),
        Some(20_000),
    );
    let view = state
        .with_db(|conn, _h, _s| overview(conn, NaiveDate::from_ymd_opt(2026, 10, 23).unwrap()))
        .unwrap();
    assert_eq!(view.upcoming.entries.len(), 1);
    assert_eq!(view.upcoming.entries[0].display_name, "Due Soon");
    assert_eq!(view.upcoming.known_total_minor, 1_000);
    assert!(view.upcoming.complete);
    assert_eq!(view.balances.card_known_total_minor, 30_000);
    assert_eq!(
        view.balances.other_currency,
        vec![("EUR".to_string(), 30_000)]
    );
    // USD accounts missing balances: none; EUR is counted separately, so complete is true.
    assert!(view.balances.card_complete);
}

#[test]
fn ledger_subtotals_never_sum_different_currencies() {
    let (_tmp, state) = setup();
    let usd = account(&state, "USD Card", "USD");
    let eur = account(&state, "EUR Card", "EUR");
    tx(
        &state,
        &usd,
        "2026-10-02",
        1_000,
        "purchase",
        "USD Shop",
        Some("Shopping"),
        false,
        false,
        "USD",
        None,
        None,
    );
    tx(
        &state,
        &usd,
        "2026-10-03",
        300,
        "purchase",
        "Pending USD",
        Some("Shopping"),
        true,
        false,
        "USD",
        Some("2026-10-03"),
        None,
    );
    tx(
        &state,
        &eur,
        "2026-10-04",
        2_000,
        "purchase",
        "EUR Shop",
        Some("Dining"),
        false,
        false,
        "EUR",
        None,
        None,
    );
    tx(
        &state,
        &eur,
        "2026-10-05",
        400,
        "purchase",
        "Pending EUR",
        Some("Dining"),
        true,
        false,
        "EUR",
        Some("2026-10-05"),
        None,
    );

    let page = state
        .with_db(|conn, _h, _s| {
            query_ledger(
                conn,
                &LedgerQuery {
                    start_date: "2026-10-01".into(),
                    end_date_exclusive: "2026-11-01".into(),
                    account_ids: vec![],
                    category: None,
                    status: None,
                    tx_type: None,
                    search: None,
                    sort: None,
                    page: None,
                    page_size: None,
                },
            )
        })
        .unwrap();

    assert_eq!(page.row_count, 4);
    assert_eq!(page.subtotals.len(), 2);
    assert_eq!(page.subtotals[0].currency, "USD");
    assert_eq!(page.subtotals[0].eligible_minor, 1_000);
    assert_eq!(page.subtotals[0].pending_minor, 300);
    assert_eq!(page.subtotals[0].eligible_count, 1);
    assert_eq!(page.subtotals[0].pending_count, 1);
    assert_eq!(page.subtotals[1].currency, "EUR");
    assert_eq!(page.subtotals[1].eligible_minor, 2_000);
    assert_eq!(page.subtotals[1].pending_minor, 400);

    // A foreign-currency filter must keep that currency's subtotal; a hardcoded
    // USD predicate would silently report zero here.
    let eur_only = state
        .with_db(|conn, _h, _s| {
            query_ledger(
                conn,
                &LedgerQuery {
                    start_date: "2026-10-01".into(),
                    end_date_exclusive: "2026-11-01".into(),
                    account_ids: vec![eur.clone()],
                    category: None,
                    status: None,
                    tx_type: None,
                    search: None,
                    sort: None,
                    page: None,
                    page_size: None,
                },
            )
        })
        .unwrap();
    assert_eq!(eur_only.subtotals.len(), 1);
    assert_eq!(eur_only.subtotals[0].currency, "EUR");
    assert_eq!(eur_only.subtotals[0].eligible_minor, 2_000);
    assert_eq!(eur_only.subtotals[0].eligible_count, 1);
}

#[test]
fn spend_history_reconciles_with_the_month_summary_and_zero_fills() {
    let (_tmp, state) = setup();
    let _account = october_fixture(&state);
    let history = state
        .with_db(|conn, _h, _s| {
            spend_history(
                conn,
                Month::new(2026, 10).unwrap(),
                12,
                Month::new(2026, 10).unwrap(),
                "USD",
            )
        })
        .unwrap();

    assert_eq!(history.currency, "USD");
    assert_eq!(history.start_month, "2025-11");
    assert_eq!(history.end_month, "2026-10");
    assert_eq!(history.months.len(), 12);
    assert_eq!(history.months[0].month, "2025-11");
    assert_eq!(history.months[0].net_minor, 0);
    assert!(history.months[0].complete);

    let october = &history.months[11];
    assert_eq!(october.month, "2026-10");
    assert_eq!(october.gross_minor, 19_700);
    assert_eq!(october.refunds_minor, 2_500);
    assert_eq!(october.net_minor, 17_200);
    assert_eq!(october.count, 7);
    assert!(!october.complete);
    assert_eq!(
        october.gross_minor - october.refunds_minor,
        october.net_minor
    );

    let summary = state
        .with_db(|conn, _h, _s| month_summary(conn, Month::new(2026, 10).unwrap(), "USD"))
        .unwrap();
    assert_eq!(october.net_minor, summary.net_spending_minor);
}

#[test]
fn spend_history_never_mixes_currencies() {
    let (_tmp, state) = setup();
    let _account = october_fixture(&state);
    let eur = account(&state, "Euro Card", "EUR");
    tx(
        &state,
        &eur,
        "2026-10-08",
        2_500,
        "purchase",
        "Paris Cafe",
        Some("Dining"),
        false,
        false,
        "EUR",
        None,
        None,
    );

    let (usd, eur_history) = state
        .with_db(|conn, _h, _s| {
            Ok((
                spend_history(
                    conn,
                    Month::new(2026, 10).unwrap(),
                    12,
                    Month::new(2026, 10).unwrap(),
                    "USD",
                )?,
                spend_history(
                    conn,
                    Month::new(2026, 10).unwrap(),
                    12,
                    Month::new(2026, 10).unwrap(),
                    "EUR",
                )?,
            ))
        })
        .unwrap();

    assert_eq!(usd.months[11].net_minor, 17_200);
    // october_fixture already has one EUR 5,000 purchase; add is 2,500.
    assert_eq!(eur_history.months[11].net_minor, 7_500);
    assert_eq!(eur_history.months[11].count, 2);
    // Every non-October month is zero for both currencies (the EUR row is not
    // duplicated into USD totals or into another month).
    assert!(usd.months[..11].iter().all(|m| m.net_minor == 0));
    assert!(eur_history.months[..11].iter().all(|m| m.net_minor == 0));
}

#[test]
fn spend_history_rejects_out_of_range_windows() {
    let (_tmp, state) = setup();
    for months in [0u32, 25u32] {
        let err = state
            .with_db(|conn, _h, _s| {
                spend_history(
                    conn,
                    Month::new(2026, 10).unwrap(),
                    months,
                    Month::new(2026, 10).unwrap(),
                    "USD",
                )
            })
            .unwrap_err();
        assert_eq!(err.code(), "invalid_input", "months={months}");
    }
}

#[test]
fn spend_history_marks_current_and_future_months_incomplete() {
    let (_tmp, state) = setup();
    let history = state
        .with_db(|conn, _h, _s| {
            spend_history(
                conn,
                Month::new(2026, 12).unwrap(),
                3,
                Month::new(2026, 10).unwrap(),
                "USD",
            )
        })
        .unwrap();
    assert_eq!(history.months.len(), 3);
    assert!(!history.months[0].complete); // October (current)
    assert!(!history.months[1].complete); // November (future)
    assert!(!history.months[2].complete); // December (future)
}

#[test]
fn spend_history_service_rejects_a_malformed_end_month() {
    let (_tmp, state) = setup();
    let err = dashboard::spend_history(&state, Some("2026-13".into()), Some(12)).unwrap_err();
    assert_eq!(err.code(), "invalid_input");
}

/// The ledger is month-scoped, so a fresh connection synced on the first days of
/// a month shows an empty current month while real rows sit one month back. The
/// dashboard must say where those rows are instead of leaving the view with no
/// evidence that anything synced.
#[test]
fn latest_activity_names_the_newest_month_with_visible_rows() {
    let (_tmp, state) = setup();
    assert_eq!(
        state.with_db(|conn, _h, _s| latest_activity(conn)).unwrap(),
        None,
        "an empty ledger reports no month rather than inventing one"
    );

    let card = account(&state, "Latest Card", "USD");
    let september = tx(
        &state,
        &card,
        "2026-09-14",
        3_000,
        "purchase",
        "September Shop",
        Some("Shopping"),
        false,
        false,
        "USD",
        None,
        None,
    );
    let october = tx(
        &state,
        &card,
        "2026-10-31",
        4_000,
        "purchase",
        "October Shop",
        Some("Shopping"),
        false,
        false,
        "USD",
        None,
        None,
    );
    // Pending rows are visible in the ledger, so they count.
    tx(
        &state,
        &card,
        "2026-10-18",
        1_500,
        "purchase",
        "Pending Shop",
        Some("Shopping"),
        true,
        false,
        "USD",
        None,
        None,
    );
    // A removed row is not visible anywhere; it must not move the pointer.
    let removed = tx(
        &state,
        &card,
        "2026-11-02",
        2_000,
        "purchase",
        "Removed Shop",
        Some("Shopping"),
        false,
        false,
        "USD",
        None,
        None,
    );
    state
        .with_db(|conn, _h, _s| {
            conn.execute(
                "UPDATE transactions SET removed = 1 WHERE id = ?1",
                rusqlite::params![removed],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            Ok(())
        })
        .unwrap();
    let _ = (september, october);

    let latest = state
        .with_db(|conn, _h, _s| latest_activity(conn))
        .unwrap()
        .expect("the ledger has visible rows");
    assert_eq!(latest.month, "2026-10");
    assert_eq!(latest.count, 2);

    // The user's case: November is selected (and empty), the rows are in October.
    let november = dashboard::get(&state, Some("2026-11".into())).unwrap();
    assert_eq!(november.summary.row_count, 0);
    let activity = november.latest_activity.expect("activity is reported");
    assert_eq!(activity.month, "2026-10");
    assert_eq!(activity.count, 2);

    let september_view = dashboard::get(&state, Some("2026-09".into())).unwrap();
    assert_eq!(september_view.summary.row_count, 1);
    assert_eq!(
        september_view
            .latest_activity
            .map(|activity| activity.month),
        Some("2026-10".to_string()),
        "the pointer stays on the newest month, not the selected one"
    );
}

#[test]
fn overview_separates_card_debt_from_cash() {
    let (_tmp, state) = setup();
    let card = account(&state, "Known Card", "USD");
    balance(&state, &card, 50_000);
    let checking = depository_account(&state, "Checking", AccountType::Checking, Some(512_300));
    let savings = depository_account(&state, "Savings", AccountType::Savings, None);

    // Debit purchases count; transfers and income do not.
    tx(
        &state,
        &checking,
        "2026-10-14",
        8_240,
        "purchase",
        "Whole Foods",
        Some("Groceries"),
        false,
        false,
        "USD",
        None,
        Some("2026-10-14"),
    );
    tx(
        &state,
        &checking,
        "2026-10-15",
        100_000,
        "transfer",
        "Card Payment",
        Some("Transfers"),
        false,
        false,
        "USD",
        None,
        Some("2026-10-15"),
    );
    tx(
        &state,
        &checking,
        "2026-10-15",
        -350_000,
        "other",
        "Payroll",
        Some("Income"),
        false,
        false,
        "USD",
        None,
        Some("2026-10-15"),
    );

    let summary = state
        .with_db(|conn, _h, _s| month_summary(conn, Month::new(2026, 10).unwrap(), "USD"))
        .unwrap();
    assert_eq!(summary.net_spending_minor, 8_240);

    let view = state
        .with_db(|conn, _h, _s| overview(conn, NaiveDate::from_ymd_opt(2026, 10, 23).unwrap()))
        .unwrap();
    assert_eq!(view.balances.card_known_total_minor, 50_000);
    assert_eq!(view.balances.card_accounts_with_balance, 1);
    assert_eq!(view.balances.card_accounts_missing_balance, 0);
    assert!(view.balances.card_complete);
    assert_eq!(view.balances.cash_known_total_minor, 512_300);
    assert_eq!(view.balances.cash_accounts_with_balance, 1);
    assert_eq!(view.balances.cash_accounts_missing_balance, 1);
    assert!(!view.balances.cash_complete);
    assert_eq!(view.balances.net_position_minor, 462_300);
    assert!(!view.balances.net_position_complete);

    let checking_card = view
        .accounts
        .iter()
        .find(|account| account.account_id == checking)
        .unwrap();
    assert_eq!(checking_card.account_type, "checking");
    assert_eq!(checking_card.current_balance_minor, Some(512_300));
    assert_eq!(checking_card.payment.due_amount_kind, "no_due_date");
    let savings_card = view
        .accounts
        .iter()
        .find(|account| account.account_id == savings)
        .unwrap();
    assert_eq!(savings_card.current_balance_minor, None);
}

#[test]
fn ledger_search_is_global_effective_and_stably_sorted() {
    let (_tmp, state) = setup();
    let first = account(&state, "Search Card", "USD");
    let other = account(&state, "Other Search Card", "USD");
    let older = tx(
        &state,
        &first,
        "2026-08-15",
        1_500,
        "purchase",
        "Corner Cafe",
        Some("Dining"),
        false,
        false,
        "USD",
        None,
        None,
    );
    let newer_a = tx(
        &state,
        &first,
        "2026-10-02",
        2_500,
        "purchase",
        "Corner Cafe",
        Some("Dining"),
        false,
        false,
        "USD",
        None,
        None,
    );
    let newer_b = tx(
        &state,
        &other,
        "2026-10-02",
        3_500,
        "purchase",
        "Corner Cafe",
        Some("Dining"),
        false,
        false,
        "USD",
        None,
        None,
    );
    let alias_id = tx(
        &state,
        &first,
        "2026-09-05",
        4_500,
        "purchase",
        "Original Name",
        Some("Shopping"),
        false,
        false,
        "USD",
        None,
        None,
    );
    let excluded_id = tx(
        &state,
        &first,
        "2026-09-06",
        5_500,
        "purchase",
        "Corner Cafe",
        Some("Dining"),
        false,
        false,
        "USD",
        None,
        None,
    );
    let removed_id = tx(
        &state,
        &first,
        "2026-10-03",
        6_500,
        "purchase",
        "Removed Corner",
        Some("Dining"),
        false,
        false,
        "USD",
        None,
        None,
    );
    state
        .with_db(|conn, _h, _s| {
            conn.execute(
                "INSERT INTO transaction_overrides (transaction_id, merchant_alias, category, type_correction, excluded, notes, edited_at) \
                 VALUES (?1, 'Hidden Merchant', NULL, NULL, NULL, NULL, '2026-10-23T12:00:00Z')",
                [&alias_id],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            conn.execute(
                "INSERT INTO transaction_overrides (transaction_id, merchant_alias, category, type_correction, excluded, notes, edited_at) \
                 VALUES (?1, NULL, NULL, NULL, 1, NULL, '2026-10-23T12:00:00Z')",
                [&excluded_id],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            conn.execute(
                "UPDATE transactions SET removed = 1 WHERE id = ?1",
                [&removed_id],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            Ok(())
        })
        .unwrap();

    let search = |query: &str, limit: Option<u32>| {
        state.with_db(|conn, _h, _s| {
            search_ledger(
                conn,
                &LedgerSearchRequest {
                    query: query.into(),
                    limit,
                },
            )
        })
    };
    let all = search("  CORNER  ", Some(50)).unwrap();
    assert_eq!(all.total, 4);
    assert_eq!(all.rows.len(), 4);
    assert!(all.rows.iter().any(|row| row.id == older));
    assert!(all.rows.iter().any(|row| row.id == newer_a));
    assert!(all.rows.iter().any(|row| row.id == newer_b));
    assert!(all.rows.iter().any(|row| row.id == excluded_id));
    assert!(all.rows.iter().all(|row| row.id != removed_id));
    assert!(all
        .rows
        .iter()
        .any(|row| row.id == excluded_id && row.excluded));
    for pair in all.rows.windows(2) {
        let ordered = pair[0].reporting_date > pair[1].reporting_date
            || (pair[0].reporting_date == pair[1].reporting_date && pair[0].id > pair[1].id);
        assert!(ordered, "search rows are not newest/id-desc: {pair:?}");
    }

    let limited = search("corner", Some(1)).unwrap();
    assert_eq!(limited.total, 4);
    assert_eq!(limited.rows.len(), 1);
    assert_eq!(limited.rows[0].id, all.rows[0].id);

    // The effective merchant alias matches even though the raw description
    // does not contain the alias.
    let alias = search("hidden merchant", None).unwrap();
    assert_eq!(alias.total, 1);
    assert_eq!(alias.rows[0].merchant, "Hidden Merchant");
    assert_eq!(
        alias.rows[0].raw_description,
        "Original Name raw description"
    );

    for bad in [
        LedgerSearchRequest {
            query: "   ".into(),
            limit: None,
        },
        LedgerSearchRequest {
            query: "x".repeat(121),
            limit: None,
        },
        LedgerSearchRequest {
            query: "corner".into(),
            limit: Some(0),
        },
        LedgerSearchRequest {
            query: "corner".into(),
            limit: Some(51),
        },
    ] {
        assert!(state
            .with_db(|conn, _h, _s| search_ledger(conn, &bad))
            .is_err());
    }
}

#[test]
fn card_cycles_compute_posted_spending_since_statement() {
    let (_tmp, state) = setup();
    let today = NaiveDate::from_ymd_opt(2026, 10, 23).unwrap();
    let card = account(&state, "Cycle Card", "USD");
    let no_statement = account(&state, "No Statement Card", "USD");
    let manual = account(&state, "Manual Cycle Card", "USD");
    let archived = account(&state, "Archived Cycle Card", "USD");
    let checking = depository_account(
        &state,
        "Cycle Checking",
        AccountType::Checking,
        Some(500_000),
    );

    // Equal to the issue date and earlier: outside the cycle.
    tx(
        &state,
        &card,
        "2026-10-05",
        100,
        "purchase",
        "On Issue Date",
        Some("Shopping"),
        false,
        false,
        "USD",
        None,
        None,
    );
    tx(
        &state,
        &card,
        "2026-09-20",
        200,
        "purchase",
        "Before Issue",
        Some("Shopping"),
        false,
        false,
        "USD",
        None,
        None,
    );
    tx(
        &state,
        &card,
        "2026-10-06",
        1_000,
        "purchase",
        "After Issue",
        Some("Shopping"),
        false,
        false,
        "USD",
        None,
        None,
    );
    tx(
        &state,
        &card,
        "2026-10-10",
        -300,
        "refund",
        "Cycle Refund",
        Some("Shopping"),
        false,
        false,
        "USD",
        None,
        None,
    );
    let effective_id = tx(
        &state,
        &card,
        "2026-10-07",
        500,
        "transfer",
        "Type Corrected",
        Some("Other"),
        false,
        false,
        "USD",
        None,
        None,
    );
    let excluded_id = tx(
        &state,
        &card,
        "2026-10-08",
        900,
        "purchase",
        "Excluded Row",
        Some("Shopping"),
        false,
        false,
        "USD",
        None,
        None,
    );
    tx(
        &state,
        &card,
        "2026-10-09",
        50,
        "fee",
        "Cycle Fee",
        Some("Fees"),
        false,
        false,
        "USD",
        None,
        None,
    );
    tx(
        &state,
        &card,
        "2026-10-13",
        25,
        "interest",
        "Cycle Interest",
        Some("Interest"),
        false,
        false,
        "USD",
        None,
        None,
    );
    tx(
        &state,
        &card,
        "2026-10-11",
        -2_000,
        "payment",
        "Cycle Payment",
        None,
        false,
        false,
        "USD",
        None,
        None,
    );
    tx(
        &state,
        &card,
        "2026-10-12",
        700,
        "purchase",
        "Pending Row",
        Some("Shopping"),
        true,
        false,
        "USD",
        None,
        None,
    );
    tx(
        &state,
        &card,
        "2026-10-24",
        1_100,
        "purchase",
        "After Today",
        Some("Shopping"),
        false,
        false,
        "USD",
        None,
        None,
    );
    tx(
        &state,
        &card,
        "2026-10-14",
        800,
        "purchase",
        "Foreign Currency Row",
        Some("Travel"),
        false,
        false,
        "EUR",
        None,
        None,
    );
    state
        .with_db(|conn, _h, _s| {
            conn.execute(
                "INSERT INTO transaction_overrides (transaction_id, merchant_alias, category, type_correction, excluded, notes, edited_at) \
                 VALUES (?1, NULL, NULL, 'purchase', NULL, NULL, '2026-10-23T12:00:00Z')",
                [&effective_id],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            conn.execute(
                "INSERT INTO transaction_overrides (transaction_id, merchant_alias, category, type_correction, excluded, notes, edited_at) \
                 VALUES (?1, NULL, NULL, NULL, 1, NULL, '2026-10-23T12:00:00Z')",
                [&excluded_id],
            )
            .map_err(|_| cardinal_lib::error::AppError::Database)?;
            Ok(())
        })
        .unwrap();

    let insert_provider_payment = |account_id: &str, issue: Option<&str>, closing: Option<&str>| {
        state
                .with_db(|conn, _h, _s| {
                    conn.execute(
                        "INSERT INTO payment_snapshots (id, account_id, next_due_date, minimum_due_minor, \
                            statement_balance_minor, last_statement_issue_date, next_closing_date, retrieved_at, \
                            provenance, source_connection_id) \
                         VALUES (?1, ?2, '2026-10-28', 2500, 123000, ?3, ?4, \
                            '2026-10-23T10:00:00Z', 'provider', NULL)",
                        rusqlite::params![
                            uuid::Uuid::new_v4().to_string(),
                            account_id,
                            issue,
                            closing
                        ],
                    )
                    .map_err(|_| cardinal_lib::error::AppError::Database)?;
                    Ok(())
                })
                .unwrap();
    };
    insert_provider_payment(&card, Some("2026-10-05"), Some("2026-11-05"));
    insert_provider_payment(&no_statement, None, Some("2026-11-20"));
    manual_payment(
        &state,
        &manual,
        Some("2026-10-28"),
        Some(2_500),
        Some(33_200),
        Some("2026-11-15"),
    );
    state
        .with_db(|conn, _h, _s| set_archived(conn, &archived, true))
        .unwrap();

    let view = state
        .with_db(|conn, _h, _s| card_cycles(conn, today))
        .unwrap();
    assert_eq!(view.as_of_date, "2026-10-23");
    assert!(view.cycles.iter().all(|cycle| cycle.account_id != checking));
    assert!(view.cycles.iter().all(|cycle| cycle.account_id != archived));

    let cycle = view
        .cycles
        .iter()
        .find(|cycle| cycle.account_id == card)
        .unwrap();
    assert_eq!(cycle.currency, "USD");
    assert_eq!(cycle.statement_issue_date.as_deref(), Some("2026-10-05"));
    assert_eq!(cycle.next_closing_date.as_deref(), Some("2026-11-05"));
    assert_eq!(cycle.spend_since_statement_minor, Some(1_275));
    assert_eq!(cycle.row_count, 5);

    let none = view
        .cycles
        .iter()
        .find(|cycle| cycle.account_id == no_statement)
        .unwrap();
    assert_eq!(none.statement_issue_date, None);
    assert_eq!(none.next_closing_date.as_deref(), Some("2026-11-20"));
    assert_eq!(none.spend_since_statement_minor, None);
    assert_eq!(none.row_count, 0);

    let manual_cycle = view
        .cycles
        .iter()
        .find(|cycle| cycle.account_id == manual)
        .unwrap();
    assert_eq!(manual_cycle.statement_issue_date, None);
    assert_eq!(manual_cycle.spend_since_statement_minor, None);
    assert_eq!(manual_cycle.row_count, 0);
}

#[test]
fn category_merge_maps_existing_and_future_rows_without_rewriting_sources() {
    let (_tmp, state) = setup();
    let card = account(&state, "Card", "USD");
    let dining = tx(
        &state,
        &card,
        "2026-10-02",
        1_100,
        "purchase",
        "Cafe",
        Some("Dining"),
        false,
        false,
        "USD",
        None,
        None,
    );
    let groceries = tx(
        &state,
        &card,
        "2026-10-03",
        2_200,
        "purchase",
        "Grocer",
        Some("Groceries"),
        false,
        false,
        "USD",
        None,
        None,
    );
    state
        .with_db(|conn, _h, _s| {
            set_override(
                conn,
                &groceries,
                OverrideInput {
                    merchant_alias: None,
                    category: Some("Dining".into()),
                    type_correction: None,
                    excluded: None,
                    notes: None,
                },
            )
        })
        .unwrap();
    let rule = state
        .with_db(|conn, _h, _s| {
            create_rule(
                conn,
                &MerchantRuleInput {
                    match_type: "contains".into(),
                    match_text: "cafe".into(),
                    canonical_merchant: "Cafe".into(),
                    category: Some("Dining".into()),
                    priority: 100,
                    enabled: true,
                },
            )
        })
        .unwrap();
    assert_eq!(rule.category.as_deref(), Some("Dining"));

    state
        .with_db(|conn, _h, _s| categories::merge(conn, "Dining", "Food"))
        .unwrap();

    let filtered = state
        .with_db(|conn, _h, _s| {
            query_ledger(
                conn,
                &LedgerQuery {
                    start_date: "2026-10-01".into(),
                    end_date_exclusive: "2026-11-01".into(),
                    account_ids: vec![],
                    category: Some("Food".into()),
                    status: None,
                    tx_type: None,
                    search: None,
                    sort: None,
                    page: None,
                    page_size: Some(50),
                },
            )
        })
        .unwrap();
    assert_eq!(filtered.rows.len(), 2);
    assert!(filtered
        .rows
        .iter()
        .all(|row| row.category.as_deref() == Some("Food")));
    assert!(filtered.rows.iter().any(|row| row.id == dining));

    let detail = state
        .with_db(|conn, _h, _s| get_detail(conn, &groceries))
        .unwrap();
    assert_eq!(detail.category.as_deref(), Some("Food"));
    assert_eq!(detail.source_category.as_deref(), Some("Groceries"));

    let rules = state.with_db(|conn, _h, _s| list_rules(conn)).unwrap();
    assert!(rules
        .iter()
        .all(|rule| rule.category.as_deref() == Some("Food")));

    // A row inserted after the merge still maps at read time.
    let future = tx(
        &state,
        &card,
        "2026-10-04",
        3_300,
        "purchase",
        "Diner",
        Some("Dining"),
        false,
        false,
        "USD",
        None,
        None,
    );
    let future_detail = state
        .with_db(|conn, _h, _s| get_detail(conn, &future))
        .unwrap();
    assert_eq!(future_detail.category.as_deref(), Some("Food"));
    assert_eq!(future_detail.source_category.as_deref(), Some("Dining"));

    let counts = state
        .with_db(|conn, _h, _s| categories::list(conn))
        .unwrap();
    let food = counts
        .iter()
        .find(|category| category.name == "Food")
        .unwrap();
    assert_eq!(food.count, 3);
    assert!(counts.iter().all(|category| category.name != "Dining"));

    let error = state
        .with_db(|conn, _h, _s| categories::merge(conn, "Food", "Food"))
        .unwrap_err();
    assert_eq!(error.code(), "invalid_input");
}

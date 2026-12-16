use cardinal_lib::error::AppError;
use cardinal_lib::security::crypto::SecretString;
use cardinal_lib::services::vault;
use cardinal_lib::state::AppState;
use cardinal_lib::storage::accounts::{
    create_manual, get, list, set_archived, update_manual, AccountInput, AccountType,
};

fn setup() -> (tempfile::TempDir, AppState) {
    let tmp = tempfile::tempdir().unwrap();
    let state = AppState::new(tmp.path().to_path_buf()).unwrap();
    vault::create(
        &state,
        SecretString::new("correct horse battery staple accounts".into()),
    )
    .unwrap();
    (tmp, state)
}

fn input(name: &str) -> AccountInput {
    AccountInput {
        issuer: "Chase".into(),
        display_name: name.into(),
        last_four: Some("1234".into()),
        account_type: AccountType::CreditCard,
        currency: "USD".into(),
        credit_limit_minor: Some(500_000),
        include_in_overview: true,
        current_balance_minor: None,
    }
}

#[test]
fn manual_accounts_create_update_archive_and_validate() {
    let (_tmp, state) = setup();
    let created = state
        .with_db(|conn, _h, _s| create_manual(conn, &input("Sapphire Reserve")))
        .unwrap();
    assert_eq!(created.issuer, "Chase");
    assert_eq!(created.source_kind, "manual");
    assert!(!created.archived);

    let listed = state.with_db(|conn, _h, _s| list(conn, false)).unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].id, created.id);

    let mut changed = input("Sapphire Preferred");
    changed.last_four = Some("9876".into());
    changed.credit_limit_minor = Some(1_000_000);
    let updated = state
        .with_db(|conn, _h, _s| update_manual(conn, &created.id, &changed))
        .unwrap();
    assert_eq!(updated.display_name, "Sapphire Preferred");
    assert_eq!(updated.last_four.as_deref(), Some("9876"));
    assert_eq!(updated.credit_limit_minor, Some(1_000_000));

    let archived = state
        .with_db(|conn, _h, _s| set_archived(conn, &created.id, true))
        .unwrap();
    assert!(archived.archived);
    assert_eq!(
        state
            .with_db(|conn, _h, _s| list(conn, false))
            .unwrap()
            .len(),
        0
    );
    assert_eq!(
        state
            .with_db(|conn, _h, _s| list(conn, true))
            .unwrap()
            .len(),
        1
    );

    // Archived accounts cannot be edited until restored.
    let err = state
        .with_db(|conn, _h, _s| update_manual(conn, &created.id, &changed))
        .unwrap_err();
    assert!(matches!(err, AppError::NotFound));
    state
        .with_db(|conn, _h, _s| set_archived(conn, &created.id, false))
        .unwrap();
    assert!(state.with_db(|conn, _h, _s| get(conn, &created.id)).is_ok());
}

#[test]
fn account_validation_rejects_bad_fields() {
    let (_tmp, state) = setup();
    let cases = [
        AccountInput {
            issuer: "".into(),
            ..input("X")
        },
        AccountInput {
            display_name: "".into(),
            ..input("X")
        },
        AccountInput {
            last_four: Some("12".into()),
            ..input("X")
        },
        AccountInput {
            last_four: Some("abcd".into()),
            ..input("X")
        },
        AccountInput {
            currency: "US".into(),
            ..input("X")
        },
        AccountInput {
            currency: "XYZ".into(),
            ..input("X")
        },
        AccountInput {
            credit_limit_minor: Some(0),
            ..input("X")
        },
        AccountInput {
            issuer: "a".repeat(81),
            ..input("X")
        },
    ];
    for case in cases {
        let result = state.with_db(|conn, _h, _s| create_manual(conn, &case));
        assert!(result.is_err(), "accepted invalid account: {case:?}");
    }
    let _ = input("valid");
}

#[test]
fn account_update_cannot_change_currency() {
    let (_tmp, state) = setup();
    let mut euro = input("Euro Card");
    euro.currency = "EUR".into();
    let created = state
        .with_db(|conn, _h, _s| create_manual(conn, &euro))
        .unwrap();
    assert_eq!(created.currency, "EUR");

    let mut re_denominated = input("Euro Card");
    re_denominated.currency = "USD".into();
    let error = state
        .with_db(|conn, _h, _s| update_manual(conn, &created.id, &re_denominated))
        .unwrap_err();
    assert!(matches!(error, AppError::InvalidInput("currency")));

    let stored = state
        .with_db(|conn, _h, _s| get(conn, &created.id))
        .unwrap();
    assert_eq!(stored.currency, "EUR");
}

#[test]
fn account_text_is_cleaned_and_bounded() {
    let (_tmp, state) = setup();
    let mut with_controls = input("Card\u{0007}Name");
    with_controls.display_name = "Card\u{0007}Name".into();
    assert!(state
        .with_db(|conn, _h, _s| create_manual(conn, &with_controls))
        .is_err());
    let mut with_bidi = input("Normal");
    with_bidi.display_name = "Card\u{202E}Name".into();
    assert!(state
        .with_db(|conn, _h, _s| create_manual(conn, &with_bidi))
        .is_err());
    let trimmed = input("  Spaced Card  ");
    let created = state
        .with_db(|conn, _h, _s| create_manual(conn, &trimmed))
        .unwrap();
    assert_eq!(created.display_name, "Spaced Card");
}

#[test]
fn depository_accounts_hold_manual_cash_balances() {
    let (_tmp, state) = setup();
    let checking = AccountInput {
        issuer: "Fixture Bank".into(),
        display_name: "Everyday Checking".into(),
        last_four: Some("4101".into()),
        account_type: AccountType::Checking,
        currency: "USD".into(),
        credit_limit_minor: None,
        current_balance_minor: Some(512_300),
        include_in_overview: true,
    };
    let account = state
        .with_db(|conn, _h, _s| create_manual(conn, &checking))
        .unwrap();
    assert_eq!(account.account_type, "checking");
    let snapshots: i64 = state
        .with_db(|conn, _h, _s| {
            Ok(conn.query_row(
                "SELECT count(*) FROM balance_snapshots WHERE account_id = ?1 AND provenance = 'manual'",
                [&account.id],
                |row| row.get(0),
            )?)
        })
        .unwrap();
    assert_eq!(snapshots, 1);

    // Saving the form without changing the balance must not pile up
    // indistinguishable point-in-time snapshots.
    state
        .with_db(|conn, _h, _s| update_manual(conn, &account.id, &checking))
        .unwrap();
    let snapshots: i64 = state
        .with_db(|conn, _h, _s| {
            Ok(conn.query_row(
                "SELECT count(*) FROM balance_snapshots WHERE account_id = ?1 AND provenance = 'manual'",
                [&account.id],
                |row| row.get(0),
            )?)
        })
        .unwrap();
    assert_eq!(snapshots, 1);

    let mut changed = checking.clone();
    changed.current_balance_minor = Some(-2_500);
    state
        .with_db(|conn, _h, _s| update_manual(conn, &account.id, &changed))
        .unwrap();
    let (count, latest): (i64, i64) = state
        .with_db(|conn, _h, _s| {
            Ok((
                conn.query_row(
                    "SELECT count(*) FROM balance_snapshots WHERE account_id = ?1 AND provenance = 'manual'",
                    [&account.id],
                    |row| row.get(0),
                )?,
                conn.query_row(
                    "SELECT current_balance_minor FROM balance_snapshots WHERE account_id = ?1 \
                     ORDER BY retrieved_at DESC, rowid DESC LIMIT 1",
                    [&account.id],
                    |row| row.get(0),
                )?,
            ))
        })
        .unwrap();
    assert_eq!(count, 2);
    assert_eq!(
        latest, -2_500,
        "an overdrawn account is not silently zeroed"
    );

    // Manual credit cards can carry a current balance too: the same signed
    // minor-unit amount becomes a manual snapshot, with the account's own
    // currency. Provider accounts remain sync-owned (covered separately).
    let mut with_balance = input("Bad Credit");
    with_balance.current_balance_minor = Some(431_100);
    let manual_card = state
        .with_db(|conn, _h, _s| create_manual(conn, &with_balance))
        .unwrap();
    let (count, snapshot): (i64, i64) = state
        .with_db(|conn, _h, _s| {
            Ok((
                conn.query_row(
                    "SELECT count(*) FROM balance_snapshots WHERE account_id = ?1 AND provenance = 'manual'",
                    [&manual_card.id],
                    |row| row.get(0),
                )?,
                conn.query_row(
                    "SELECT current_balance_minor FROM balance_snapshots WHERE account_id = ?1 \
                     ORDER BY retrieved_at DESC, rowid DESC LIMIT 1",
                    [&manual_card.id],
                    |row| row.get(0),
                )?,
            ))
        })
        .unwrap();
    assert_eq!(count, 1);
    assert_eq!(snapshot, 431_100);

    // Editing the balance records a new point-in-time manual snapshot.
    with_balance.current_balance_minor = Some(200_000);
    state
        .with_db(|conn, _h, _s| update_manual(conn, &manual_card.id, &with_balance))
        .unwrap();
    let snapshot: i64 = state
        .with_db(|conn, _h, _s| {
            Ok(conn.query_row(
                "SELECT current_balance_minor FROM balance_snapshots WHERE account_id = ?1 \
                 ORDER BY retrieved_at DESC, rowid DESC LIMIT 1",
                [&manual_card.id],
                |row| row.get(0),
            )?)
        })
        .unwrap();
    assert_eq!(snapshot, 200_000);

    let mut with_limit = checking.clone();
    with_limit.credit_limit_minor = Some(100_000);
    with_limit.current_balance_minor = None;
    assert!(state
        .with_db(|conn, _h, _s| create_manual(conn, &with_limit))
        .is_err());

    // A cash account cannot be turned into a card (or vice versa) in place:
    // the same positive number would flip from an asset to a liability.
    let mut cross_class = checking;
    cross_class.account_type = AccountType::CreditCard;
    cross_class.current_balance_minor = None;
    cross_class.credit_limit_minor = Some(100_000);
    assert!(state
        .with_db(|conn, _h, _s| update_manual(conn, &account.id, &cross_class))
        .is_err());
}

#[test]
fn provider_accounts_cannot_accept_typed_balances() {
    let (_tmp, state) = setup();
    let provider_id = uuid::Uuid::new_v4().to_string();
    state
        .with_db(|conn, _h, _s| {
            conn.execute(
                "INSERT INTO accounts (id, issuer, display_name, last_four, account_type, currency, \
                    credit_limit_minor, include_in_overview, archived, source_kind, created_at, updated_at) \
                 VALUES (?1, 'Plaid Bank', 'Linked Card', '4444', 'credit_card', 'USD', \
                    500000, 1, 0, 'provider', '2026-10-23T12:00:00Z', '2026-10-23T12:00:00Z')",
                [&provider_id],
            )
            .map_err(|_| AppError::Database)?;
            Ok(())
        })
        .unwrap();

    let mut typed = input("Linked Card");
    typed.current_balance_minor = Some(123_400);
    let error = state
        .with_db(|conn, _h, _s| update_manual(conn, &provider_id, &typed))
        .unwrap_err();
    assert!(matches!(error, AppError::InvalidInput("current balance")));
    let snapshots: i64 = state
        .with_db(|conn, _h, _s| {
            Ok(conn.query_row(
                "SELECT count(*) FROM balance_snapshots WHERE account_id = ?1",
                [&provider_id],
                |row| row.get(0),
            )?)
        })
        .unwrap();
    assert_eq!(snapshots, 0, "sync keeps ownership of provider balances");
}

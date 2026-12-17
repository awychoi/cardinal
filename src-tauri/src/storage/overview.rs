//! Current balances and upcoming reported payments.
//!
//! These facts are independent of the selected spending month. Missing values
//! remain `None`; they are never coerced to zero. A statement balance is never
//! treated as the remaining amount due.

use chrono::NaiveDate;
use rusqlite::Connection;
use serde::Serialize;

use crate::domain::dates::{advance_monthly_until, format_date, parse_date};
use crate::error::{AppError, AppResult};
use crate::storage::accounts::is_depository_type;
use crate::storage::ledger::{EFFECTIVE_EXCLUDED, EFFECTIVE_TYPE, SPEND_TYPES};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PaymentInfo {
    pub next_due_date: Option<String>,
    /// The reported due date rolled forward when it is already in the past.
    /// Estimated for display only: no reported minimum is attached to it, and
    /// the reported date is preserved above.
    pub estimated_next_due_date: Option<String>,
    pub due_amount_minor: Option<i64>,
    /// minimum_due | reported_zero | not_reported | no_due_date
    pub due_amount_kind: String,
    pub due_source: Option<String>,
    pub statement_balance_minor: Option<i64>,
    pub statement_balance_source: Option<String>,
    pub statement_issue_date: Option<String>,
    pub next_closing_date: Option<String>,
    pub valid_through_date: Option<String>,
    pub manual_expired: bool,
    pub retrieved_at: Option<String>,
}

impl Default for PaymentInfo {
    fn default() -> Self {
        Self {
            next_due_date: None,
            estimated_next_due_date: None,
            due_amount_minor: None,
            due_amount_kind: "no_due_date".to_string(),
            due_source: None,
            statement_balance_minor: None,
            statement_balance_source: None,
            statement_issue_date: None,
            next_closing_date: None,
            valid_through_date: None,
            manual_expired: false,
            retrieved_at: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AccountCard {
    pub account_id: String,
    pub issuer: String,
    pub display_name: String,
    pub last_four: Option<String>,
    pub account_type: String,
    pub currency: String,
    pub included: bool,
    pub source_kind: String,
    pub connection_status: Option<String>,
    pub current_balance_minor: Option<i64>,
    pub available_credit_minor: Option<i64>,
    pub credit_limit_minor: Option<i64>,
    pub balance_retrieved_at: Option<String>,
    pub balance_provenance: Option<String>,
    pub balance_age_days: Option<i64>,
    pub balance_stale: bool,
    pub payment: PaymentInfo,
}

/// Card debt and cash are reported separately. `net_position_minor` is cash
/// minus card debt across included USD accounts with a known balance; when any
/// included USD account is missing a balance, `net_position_complete` is false
/// and the figure is a subtotal, never a complete position.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BalanceTotals {
    pub card_known_total_minor: i64,
    pub card_accounts_with_balance: i64,
    pub card_accounts_missing_balance: i64,
    pub card_complete: bool,
    pub cash_known_total_minor: i64,
    pub cash_accounts_with_balance: i64,
    pub cash_accounts_missing_balance: i64,
    pub cash_complete: bool,
    pub net_position_minor: i64,
    pub net_position_complete: bool,
    pub other_currency: Vec<(String, i64)>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpcomingPayment {
    pub account_id: String,
    pub display_name: String,
    pub last_four: Option<String>,
    pub currency: String,
    pub due_date: String,
    pub amount_minor: Option<i64>,
    pub amount_kind: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Upcoming {
    pub as_of_date: String,
    pub window_days: u32,
    pub entries: Vec<UpcomingPayment>,
    pub known_total_minor: i64,
    pub unknown_amount_count: i64,
    pub non_usd_entry_count: i64,
    pub complete: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    pub accounts: Vec<AccountCard>,
    pub balances: BalanceTotals,
    pub upcoming: Upcoming,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CardCycle {
    pub account_id: String,
    pub currency: String,
    pub statement_issue_date: Option<String>,
    pub next_closing_date: Option<String>,
    pub spend_since_statement_minor: Option<i64>,
    pub row_count: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CardCycles {
    pub as_of_date: String,
    pub cycles: Vec<CardCycle>,
}

struct AccountRow {
    id: String,
    issuer: String,
    display_name: String,
    last_four: Option<String>,
    account_type: String,
    currency: String,
    credit_limit_minor: Option<i64>,
    included: bool,
    source_kind: String,
}

fn load_accounts(conn: &Connection, include_archived: bool) -> AppResult<Vec<AccountRow>> {
    let sql =
        format!(
        "SELECT id, issuer, display_name, last_four, account_type, currency, credit_limit_minor, include_in_overview, source_kind \
         FROM accounts {} ORDER BY issuer COLLATE NOCASE, display_name COLLATE NOCASE, id",
        if include_archived { "" } else { "WHERE archived = 0" }
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map([], |row| {
            Ok(AccountRow {
                id: row.get(0)?,
                issuer: row.get(1)?,
                display_name: row.get(2)?,
                last_four: row.get(3)?,
                account_type: row.get(4)?,
                currency: row.get(5)?,
                credit_limit_minor: row.get(6)?,
                included: row.get::<_, i64>(7)? != 0,
                source_kind: row.get(8)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

fn connection_status(conn: &Connection, account_id: &str) -> AppResult<Option<String>> {
    let active = conn
        .query_row(
            "SELECT c.status FROM account_sources s \
         JOIN connections c ON c.id = s.connection_id \
         WHERE s.account_id = ?1 AND s.unlinked_at IS NULL \
         ORDER BY s.linked_at DESC LIMIT 1",
            [account_id],
            |row| row.get::<_, String>(0),
        )
        .map(Some)
        .or_else(|error| match error {
            rusqlite::Error::QueryReturnedNoRows => Ok(None),
            other => Err(AppError::from(other)),
        })?;
    if active.is_some() {
        return Ok(active);
    }
    let unlinked = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM account_sources WHERE account_id = ?1 AND unlinked_at IS NOT NULL)",
        [account_id],
        |row| row.get::<_, i64>(0),
    )? != 0;
    Ok(unlinked.then(|| "unlinked".to_string()))
}

struct BalanceRow {
    current: i64,
    available: Option<i64>,
    limit: Option<i64>,
    retrieved_at: String,
    provenance: String,
}

fn latest_balance(conn: &Connection, account_id: &str) -> AppResult<Option<BalanceRow>> {
    conn.query_row(
        "SELECT current_balance_minor, available_credit_minor, credit_limit_minor, retrieved_at, provenance \
         FROM balance_snapshots WHERE account_id = ?1 AND (provenance <> 'provider' OR restored = 0) \
         ORDER BY retrieved_at DESC, rowid DESC LIMIT 1",
        [account_id],
        |row| {
            Ok(BalanceRow {
                current: row.get(0)?,
                available: row.get(1)?,
                limit: row.get(2)?,
                retrieved_at: row.get(3)?,
                provenance: row.get(4)?,
            })
        },
    )
    .map(Some)
    .or_else(|error| match error {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(AppError::from(other)),
    })
}

struct ProviderPayment {
    next_due_date: Option<String>,
    minimum_due: Option<i64>,
    statement_balance: Option<i64>,
    issue_date: Option<String>,
    closing_date: Option<String>,
    retrieved_at: String,
}

fn latest_provider_payment(
    conn: &Connection,
    account_id: &str,
) -> AppResult<Option<ProviderPayment>> {
    conn.query_row(
        "SELECT next_due_date, minimum_due_minor, statement_balance_minor, last_statement_issue_date, \
                next_closing_date, retrieved_at \
         FROM payment_snapshots WHERE account_id = ?1 AND provenance = 'provider' AND restored = 0 \
         ORDER BY retrieved_at DESC, rowid DESC LIMIT 1",
        [account_id],
        |row| {
            Ok(ProviderPayment {
                next_due_date: row.get(0)?,
                minimum_due: row.get(1)?,
                statement_balance: row.get(2)?,
                issue_date: row.get(3)?,
                closing_date: row.get(4)?,
                retrieved_at: row.get(5)?,
            })
        },
    )
    .map(Some)
    .or_else(|error| match error {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(AppError::from(other)),
    })
}

struct ManualPayment {
    statement_balance: Option<i64>,
    minimum_due: Option<i64>,
    next_due_date: Option<String>,
    valid_through_date: Option<String>,
    updated_at: String,
}

fn manual_payment(conn: &Connection, account_id: &str) -> AppResult<Option<ManualPayment>> {
    conn.query_row(
        "SELECT statement_balance_minor, minimum_due_minor, next_due_date, valid_through_date, updated_at \
         FROM manual_payment_metadata WHERE account_id = ?1",
        [account_id],
        |row| {
            Ok(ManualPayment {
                statement_balance: row.get(0)?,
                minimum_due: row.get(1)?,
                next_due_date: row.get(2)?,
                valid_through_date: row.get(3)?,
                updated_at: row.get(4)?,
            })
        },
    )
    .map(Some)
    .or_else(|error| match error {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(AppError::from(other)),
    })
}

fn payment_info(
    today: NaiveDate,
    provider: Option<&ProviderPayment>,
    manual: Option<&ManualPayment>,
) -> AppResult<PaymentInfo> {
    let mut info = PaymentInfo::default();
    let manual_valid = manual
        .map(|manual| {
            manual
                .valid_through_date
                .as_deref()
                .and_then(|value| parse_date(value).ok())
                .map(|valid_through| today <= valid_through)
                .unwrap_or(true)
        })
        .unwrap_or(false);
    if manual.is_some() && !manual_valid {
        info.manual_expired = true;
    }

    let manual_has_due = manual_valid
        && manual
            .map(|manual| manual.next_due_date.is_some() || manual.minimum_due.is_some())
            .unwrap_or(false);
    let provider_has_due = provider
        .map(|provider| provider.next_due_date.is_some() || provider.minimum_due.is_some())
        .unwrap_or(false);

    if manual_has_due {
        let manual = manual.expect("checked");
        info.next_due_date = manual.next_due_date.clone();
        info.due_amount_minor = manual.minimum_due;
        info.due_source = Some("manual".to_string());
        info.valid_through_date = manual.valid_through_date.clone();
        info.retrieved_at = Some(manual.updated_at.clone());
    } else if provider_has_due {
        let provider = provider.expect("checked");
        info.next_due_date = provider.next_due_date.clone();
        info.due_amount_minor = provider.minimum_due;
        info.due_source = Some("provider".to_string());
        info.retrieved_at = Some(provider.retrieved_at.clone());
    }

    info.due_amount_kind = match (&info.next_due_date, info.due_amount_minor) {
        (Some(_), Some(0)) => "reported_zero".to_string(),
        (Some(_), Some(_)) => "minimum_due".to_string(),
        (Some(_), None) => "not_reported".to_string(),
        (None, Some(0)) => "reported_zero".to_string(),
        (None, Some(_)) => "minimum_due".to_string(),
        (None, None) => "no_due_date".to_string(),
    };

    // A stale reported date is common: Plaid repeats the last statement's due
    // date until the issuer refreshes it. Due dates repeat monthly, so roll the
    // reported day forward and label it as an estimate.
    info.estimated_next_due_date = info
        .next_due_date
        .as_deref()
        .and_then(|value| parse_date(value).ok())
        .filter(|date| *date < today)
        .map(|date| format_date(advance_monthly_until(date, today)));

    if manual_valid {
        if let Some(manual) = manual {
            if manual.statement_balance.is_some() {
                info.statement_balance_minor = manual.statement_balance;
                info.statement_balance_source = Some("manual".to_string());
            }
        }
    }
    if info.statement_balance_minor.is_none() {
        if let Some(provider) = provider {
            info.statement_balance_minor = provider.statement_balance;
            info.statement_balance_source =
                provider.statement_balance.map(|_| "provider".to_string());
            info.statement_issue_date = provider.issue_date.clone();
            info.next_closing_date = provider.closing_date.clone();
            if info.retrieved_at.is_none() {
                info.retrieved_at = Some(provider.retrieved_at.clone());
            }
        }
    }
    Ok(info)
}

pub fn overview(conn: &Connection, today: NaiveDate) -> AppResult<Overview> {
    let account_rows = load_accounts(conn, false)?;
    let mut accounts = Vec::with_capacity(account_rows.len());
    let mut card_total = 0i64;
    let mut card_missing = 0i64;
    let mut card_with_balance = 0i64;
    let mut cash_total = 0i64;
    let mut cash_missing = 0i64;
    let mut cash_with_balance = 0i64;
    let mut other_currency: std::collections::BTreeMap<String, i64> =
        std::collections::BTreeMap::new();
    let mut upcoming_entries = Vec::new();
    let window_end = today + chrono::Duration::days(14);

    for row in account_rows {
        let depository = is_depository_type(&row.account_type);
        let status = connection_status(conn, &row.id)?;
        // Paused connections keep their Item for Resume, but their balances
        // are deliberately hidden until sync resumes.
        let balance = if status.as_deref() == Some("paused") {
            None
        } else {
            latest_balance(conn, &row.id)?
        };
        // Payment metadata belongs to credit products. A bank account has no
        // statement or minimum due, even if a legacy manual entry exists.
        let payment = if depository {
            PaymentInfo::default()
        } else {
            let provider = latest_provider_payment(conn, &row.id)?;
            let manual = manual_payment(conn, &row.id)?;
            payment_info(today, provider.as_ref(), manual.as_ref())?
        };
        let balance_age_days = balance.as_ref().and_then(|balance| {
            chrono::DateTime::parse_from_rfc3339(&balance.retrieved_at)
                .ok()
                .map(|retrieved| (today - retrieved.date_naive()).num_days().max(0))
        });
        let balance_stale = balance_age_days.map(|days| days > 7).unwrap_or(false);
        // A provider snapshot owns its reported limit. When it carries none,
        // fall back to the account's stored limit so a manually entered limit
        // is not invisible in the balance sheet.
        let credit_limit_minor = balance
            .as_ref()
            .and_then(|balance| balance.limit)
            .or(row.credit_limit_minor);

        if row.included {
            match (depository, &balance) {
                (true, Some(balance)) => {
                    cash_with_balance += 1;
                    if row.currency == "USD" {
                        cash_total += balance.current;
                    }
                }
                (false, Some(balance)) => {
                    card_with_balance += 1;
                    if row.currency == "USD" {
                        card_total += balance.current;
                    } else {
                        *other_currency.entry(row.currency.clone()).or_insert(0) += balance.current;
                    }
                }
                (true, None) => cash_missing += 1,
                (false, None) => card_missing += 1,
            }
        }

        let card = AccountCard {
            account_id: row.id.clone(),
            issuer: row.issuer.clone(),
            display_name: row.display_name.clone(),
            last_four: row.last_four.clone(),
            account_type: row.account_type.clone(),
            currency: row.currency.clone(),
            included: row.included,
            source_kind: row.source_kind.clone(),
            connection_status: status,
            current_balance_minor: balance.as_ref().map(|b| b.current),
            available_credit_minor: balance.as_ref().and_then(|b| b.available),
            credit_limit_minor,
            balance_retrieved_at: balance.as_ref().map(|b| b.retrieved_at.clone()),
            balance_provenance: balance.as_ref().map(|b| b.provenance.clone()),
            balance_age_days,
            balance_stale,
            payment: payment.clone(),
        };

        if row.included && !depository {
            if let Some(due_date) = &payment.next_due_date {
                if let Ok(date) = parse_date(due_date) {
                    if date >= today && date < window_end {
                        upcoming_entries.push(UpcomingPayment {
                            account_id: row.id.clone(),
                            display_name: row.display_name.clone(),
                            last_four: row.last_four.clone(),
                            currency: row.currency.clone(),
                            due_date: due_date.clone(),
                            amount_minor: payment.due_amount_minor,
                            amount_kind: payment.due_amount_kind.clone(),
                            source: payment.due_source.clone().unwrap_or_default(),
                        });
                    }
                }
            }
        }
        accounts.push(card);
    }

    upcoming_entries.sort_by(|a, b| {
        a.due_date
            .cmp(&b.due_date)
            .then(a.display_name.cmp(&b.display_name))
    });
    let known_upcoming: i64 = upcoming_entries
        .iter()
        .filter(|e| e.currency == "USD")
        .filter_map(|e| e.amount_minor)
        .sum();
    let unknown_amount_count = upcoming_entries
        .iter()
        .filter(|e| e.amount_minor.is_none())
        .count() as i64;
    let non_usd_entry_count = upcoming_entries
        .iter()
        .filter(|e| e.currency != "USD")
        .count() as i64;
    let upcoming = Upcoming {
        as_of_date: format_date(today),
        window_days: 14,
        complete: unknown_amount_count == 0,
        entries: upcoming_entries,
        known_total_minor: known_upcoming,
        unknown_amount_count,
        non_usd_entry_count,
    };

    let card_complete = card_missing == 0 && card_with_balance > 0;
    let cash_complete = cash_missing == 0 && cash_with_balance > 0;
    Ok(Overview {
        accounts,
        balances: BalanceTotals {
            card_known_total_minor: card_total,
            card_accounts_with_balance: card_with_balance,
            card_accounts_missing_balance: card_missing,
            card_complete,
            cash_known_total_minor: cash_total,
            cash_accounts_with_balance: cash_with_balance,
            cash_accounts_missing_balance: cash_missing,
            cash_complete,
            net_position_minor: cash_total - card_total,
            net_position_complete: card_complete && cash_complete,
            other_currency: other_currency.into_iter().collect(),
        },
        upcoming,
    })
}

fn spend_since_statement(
    conn: &Connection,
    account_id: &str,
    currency: &str,
    issue_date: NaiveDate,
    today: NaiveDate,
) -> AppResult<(i64, i64)> {
    let (net, count): (i64, i64) = conn.query_row(
        &format!(
            "SELECT COALESCE(SUM(t.amount_minor), 0), COUNT(*) \
             FROM transactions t LEFT JOIN transaction_overrides o ON o.transaction_id = t.id \
             WHERE t.removed = 0 AND t.account_id = ?1 AND t.currency = ?2 AND t.pending = 0 \
               AND {EFFECTIVE_EXCLUDED} = 0 AND {EFFECTIVE_TYPE} IN {SPEND_TYPES} \
               AND t.reporting_date > ?3 AND t.reporting_date <= ?4"
        ),
        rusqlite::params![
            account_id,
            currency,
            format_date(issue_date),
            format_date(today)
        ],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    Ok((net, count))
}

/// Per-card current-cycle progress for active non-depository accounts.
///
/// The statement issue and next closing dates come from the same payment
/// resolution as the overview (manual metadata can hold the due/statement
/// figures; provider snapshots carry the statement cycle dates). A card with
/// no statement issue date has an unknown cycle and returns null spend with a
/// zero row count. The sum is posted, non-excluded, effective-type spending
/// after the issue date through today, in the account's own currency.
pub fn card_cycles(conn: &Connection, today: NaiveDate) -> AppResult<CardCycles> {
    let accounts = load_accounts(conn, false)?;
    let mut cycles = Vec::new();
    for row in accounts {
        if is_depository_type(&row.account_type) {
            continue;
        }
        let provider = latest_provider_payment(conn, &row.id)?;
        let manual = manual_payment(conn, &row.id)?;
        let payment = payment_info(today, provider.as_ref(), manual.as_ref())?;
        let statement_issue_date = payment
            .statement_issue_date
            .filter(|value| parse_date(value).is_ok());
        let (spend_since_statement_minor, row_count) = match statement_issue_date.as_deref() {
            Some(issue) => {
                let issue = parse_date(issue)
                    .map_err(|_| AppError::InvalidInput("statement issue date"))?;
                let (net, count) =
                    spend_since_statement(conn, &row.id, &row.currency, issue, today)?;
                (Some(net), count)
            }
            None => (None, 0),
        };
        cycles.push(CardCycle {
            account_id: row.id,
            currency: row.currency,
            statement_issue_date,
            next_closing_date: payment.next_closing_date,
            spend_since_statement_minor,
            row_count,
        });
    }
    Ok(CardCycles {
        as_of_date: format_date(today),
        cycles,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn amount_kind_never_turns_unknown_into_zero() {
        let today = NaiveDate::from_ymd_opt(2026, 10, 23).unwrap();
        let provider = ProviderPayment {
            next_due_date: Some("2026-10-30".into()),
            minimum_due: None,
            statement_balance: Some(123_456),
            issue_date: Some("2026-10-01".into()),
            closing_date: None,
            retrieved_at: "2026-10-23T00:00:00Z".into(),
        };
        let info = payment_info(today, Some(&provider), None).unwrap();
        assert_eq!(info.next_due_date.as_deref(), Some("2026-10-30"));
        assert_eq!(info.due_amount_minor, None);
        assert_eq!(info.due_amount_kind, "not_reported");
        assert_eq!(info.statement_balance_minor, Some(123_456));

        let zero = ProviderPayment {
            minimum_due: Some(0),
            ..provider
        };
        let info = payment_info(today, Some(&zero), None).unwrap();
        assert_eq!(info.due_amount_minor, Some(0));
        assert_eq!(info.due_amount_kind, "reported_zero");
    }

    #[test]
    fn a_past_due_date_is_rolled_forward_as_an_estimate() {
        let today = NaiveDate::from_ymd_opt(2026, 11, 1).unwrap();
        let provider = ProviderPayment {
            next_due_date: Some("2026-10-26".into()),
            minimum_due: Some(2_500),
            statement_balance: Some(50_000),
            issue_date: Some("2026-10-01".into()),
            closing_date: None,
            retrieved_at: "2026-10-20T00:00:00Z".into(),
        };
        let info = payment_info(today, Some(&provider), None).unwrap();
        // The reported date and amount stay exactly as reported.
        assert_eq!(info.next_due_date.as_deref(), Some("2026-10-26"));
        assert_eq!(info.due_amount_minor, Some(2_500));
        // The estimate is the same day one month later, and it is not reported.
        assert_eq!(info.estimated_next_due_date.as_deref(), Some("2026-11-26"));

        // A future reported date needs no estimate.
        let future = ProviderPayment {
            next_due_date: Some("2026-11-09".into()),
            ..provider
        };
        let info = payment_info(today, Some(&future), None).unwrap();
        assert_eq!(info.estimated_next_due_date, None);
    }

    #[test]
    fn expired_manual_metadata_is_not_used() {
        let today = NaiveDate::from_ymd_opt(2026, 10, 23).unwrap();
        let manual = ManualPayment {
            statement_balance: Some(50_000),
            minimum_due: Some(2_500),
            next_due_date: Some("2026-10-25".into()),
            valid_through_date: Some("2026-10-20".into()),
            updated_at: "2026-10-19T00:00:00Z".into(),
        };
        let info = payment_info(today, None, Some(&manual)).unwrap();
        assert!(info.manual_expired);
        assert_eq!(info.next_due_date, None);
        assert_eq!(info.due_amount_minor, None);
        assert_eq!(info.statement_balance_minor, None);
    }
}

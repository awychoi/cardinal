//! Category rename/merge. Aliases are applied at read time to every effective
//! category expression, so future imports and provider rows follow the same
//! mapping as existing ones. Source categories stay untouched.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::domain::text::{clean_text, MAX_CATEGORY_CHARS};
use crate::error::{AppError, AppResult};
use crate::storage::ledger::EFFECTIVE_CATEGORY;
use crate::storage::time::now_rfc3339;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CategoryCount {
    pub name: String,
    pub count: i64,
}

fn resolve_alias(conn: &Connection, name: &str) -> AppResult<String> {
    let mut current = name.to_string();
    for _ in 0..32 {
        let next: Option<String> = conn
            .query_row(
                "SELECT to_category FROM category_aliases WHERE from_category = ?1",
                [&current],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| AppError::Database)?;
        match next {
            Some(next) if next != current => current = next,
            _ => return Ok(current),
        }
    }
    Err(AppError::InvalidInput("category"))
}

pub fn list(conn: &Connection) -> AppResult<Vec<CategoryCount>> {
    let sql = format!(
        "SELECT category_name, COUNT(*) AS category_count FROM ( \
            SELECT {EFFECTIVE_CATEGORY} AS category_name \
            FROM transactions t LEFT JOIN transaction_overrides o ON o.transaction_id = t.id \
            WHERE t.removed = 0 \
         ) GROUP BY category_name \
         ORDER BY category_count DESC, lower(category_name) ASC"
    );
    let mut stmt = conn.prepare(&sql).map_err(|_| AppError::Database)?;
    let rows = stmt
        .query_map([], |row| {
            Ok(CategoryCount {
                name: row.get(0)?,
                count: row.get(1)?,
            })
        })
        .map_err(|_| AppError::Database)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
}

pub fn merge(conn: &Connection, from: &str, to: &str) -> AppResult<()> {
    let from = clean_text(from, MAX_CATEGORY_CHARS, false)
        .map_err(|_| AppError::InvalidInput("category"))?;
    let to = clean_text(to, MAX_CATEGORY_CHARS, false)
        .map_err(|_| AppError::InvalidInput("category"))?;
    let target = resolve_alias(conn, &to)?;
    if target == from {
        return Err(AppError::InvalidInput("category"));
    }

    let now = now_rfc3339();
    let tx = conn.unchecked_transaction()?;
    // Keep every mapping one level deep. A later merge updates aliases that
    // pointed at the old name, and rule/override labels follow the new name.
    tx.execute(
        "UPDATE category_aliases SET to_category = ?1, updated_at = ?2 \
         WHERE to_category = ?3",
        params![target, now, from],
    )?;
    tx.execute(
        "DELETE FROM category_aliases WHERE from_category = ?1",
        params![from],
    )?;
    tx.execute(
        "INSERT INTO category_aliases (from_category, to_category, created_at, updated_at) \
         VALUES (?1, ?2, ?3, ?4)",
        params![from, target, now, now],
    )?;
    tx.execute(
        "UPDATE merchant_rules SET category = ?1, updated_at = ?2 WHERE category = ?3",
        params![target, now, from],
    )?;
    tx.execute(
        "UPDATE transaction_overrides SET category = ?1 WHERE category = ?2",
        params![target, from],
    )?;
    tx.commit()?;
    Ok(())
}

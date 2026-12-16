use std::collections::{BTreeMap, HashSet};

use chrono_tz::Tz;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::domain::dates::Month;
use crate::domain::text::{clean_text, TextError};
use crate::error::{AppError, AppResult};
use crate::storage::time::now_rfc3339;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    Light,
    Dark,
    System,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CloseBehavior {
    Unset,
    Hide,
    Quit,
}

/// How the main navigation is laid out. This is a user preference, not a theme
/// option: any theme can run with either layout.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NavigationStyle {
    Sidebar,
    Topbar,
}

/// One card on the overview grid. `kind` is a stable slug from the front-end
/// card catalogue, never a path or a style. Sizes are in twelve-column grid
/// units and vertical row units. Collapsing hides the body while preserving the
/// expanded size, so expanding restores the card as it was.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OverviewCard {
    pub kind: String,
    /// Zero-based column of the card's left edge. Version 1 layouts omitted
    /// this and flowed in order; the defaults keep those layouts readable.
    #[serde(default)]
    pub x: u8,
    /// Zero-based row of the card's top edge.
    #[serde(default)]
    pub y: u16,
    pub width: u8,
    pub height: u8,
    #[serde(default)]
    pub collapsed: bool,
}

/// The saved overview arrangement. Version 2 stores explicit snapped grid
/// positions; version 1 order-only layouts are still accepted and migrated by
/// the renderer. A missing layout (None on Settings) means the built-in default
/// cards, so a fresh vault writes nothing extra and a saved empty list still
/// means "no cards".
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OverviewLayout {
    pub version: u8,
    pub cards: Vec<OverviewCard>,
}

/// One closed calendar month remembered in Settings. It is a snapshot of the
/// month's totals at close time, so later edits or syncs do not rewrite it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClosedMonth {
    pub month: String,
    /// RFC3339 timestamp produced by the app when the month was closed.
    pub closed_at: String,
    pub gross_purchases_minor: i64,
    /// Negative, matching MonthSummary's signed refund total.
    pub refunds_minor: i64,
    pub fees_interest_minor: i64,
    pub net_spending_minor: i64,
    pub net_position_minor: Option<i64>,
    pub cash_minor: Option<i64>,
    pub card_debt_minor: Option<i64>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Settings {
    pub timezone: String,
    pub theme: Theme,
    /// Visual theme id. Unknown ids fall back to the default in the front end;
    /// this value is persisted but never trusted as a path or CSS.
    pub theme_id: String,
    /// Left source list or a tab strip under the toolbar. Independent of the
    /// visual theme so the two can be mixed and matched.
    pub navigation: NavigationStyle,
    pub close_behavior: CloseBehavior,
    pub onboarding_completed: bool,
    pub auto_lock_minutes: u32,
    pub lock_on_system_events: bool,
    pub content_protection: bool,
    pub sync_windows: Vec<String>,
    pub sync_on_launch: bool,
    pub backup_retention_daily: u32,
    pub last_backup_at: Option<String>,
    pub last_backup_status: Option<String>,
    /// Notice ids the user explicitly dismissed. Persisted in the encrypted
    /// settings table so a dismissal survives lock, unlock, and relaunch.
    pub dismissed_notices: Vec<String>,
    /// Saved overview card arrangement. None keeps the built-in default cards;
    /// Some(empty) means the user removed every card.
    pub overview_layout: Option<OverviewLayout>,
    /// Closed-month snapshots, oldest or newest first as the user saved them.
    pub closed_months: Vec<ClosedMonth>,
}

impl Settings {
    /// Demo settings are synthetic; no real preference is read or written.
    pub fn note_demo(&mut self) {
        self.onboarding_completed = true;
    }
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            timezone: "America/New_York".to_string(),
            theme: Theme::System,
            theme_id: "blueprint".to_string(),
            navigation: NavigationStyle::Sidebar,
            close_behavior: CloseBehavior::Unset,
            onboarding_completed: false,
            auto_lock_minutes: 15,
            lock_on_system_events: true,
            content_protection: true,
            sync_windows: vec!["08:00".to_string(), "20:00".to_string()],
            sync_on_launch: true,
            backup_retention_daily: 7,
            last_backup_at: None,
            last_backup_status: None,
            dismissed_notices: Vec::new(),
            overview_layout: None,
            closed_months: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SettingsPatch {
    pub timezone: Option<String>,
    pub theme: Option<Theme>,
    pub theme_id: Option<String>,
    pub navigation: Option<NavigationStyle>,
    pub close_behavior: Option<CloseBehavior>,
    pub onboarding_completed: Option<bool>,
    pub auto_lock_minutes: Option<u32>,
    pub sync_windows: Option<Vec<String>>,
    pub sync_on_launch: Option<bool>,
    pub backup_retention_daily: Option<u32>,
    pub dismissed_notices: Option<Vec<String>>,
    pub overview_layout: Option<OverviewLayout>,
    pub closed_months: Option<Vec<ClosedMonth>>,
}

const KEYS: &[&str] = &[
    "timezone",
    "theme",
    "themeId",
    "navigation",
    "closeBehavior",
    "onboardingCompleted",
    "autoLockMinutes",
    "lockOnSystemEvents",
    "contentProtection",
    "syncWindows",
    "syncOnLaunch",
    "backupRetentionDaily",
    "lastBackupAt",
    "lastBackupStatus",
    "dismissedNotices",
    "overviewLayout",
    "closedMonths",
];

/// Only notices the UI can actually ask to dismiss. Unknown ids are rejected so
/// the encrypted settings table cannot be used as arbitrary scratch storage.
const DISMISSIBLE_NOTICES: &[&str] = &["missing_balance"];

/// Card kinds the bundled catalogue can render. Unknown kinds are rejected so
/// the encrypted settings table cannot be used as arbitrary scratch storage;
/// a new card kind is added here and in the renderer together.
const OVERVIEW_CARD_KINDS: &[&str] = &[
    "net-position",
    "summary",
    "accounts",
    "upcoming",
    "composition",
    "trend",
    "attention",
    "utilization",
    "month-totals",
    "top-categories",
    "top-merchants",
    "pace",
    "currencies",
];
const MAX_OVERVIEW_CARDS: usize = 24;
const MAX_OVERVIEW_Y: u16 = 512;
const MAX_CLOSED_MONTHS: usize = 12;
const MAX_CLOSED_MONTH_NOTE_CHARS: usize = 280;
const MAX_MINOR: i64 = 1_000_000_000_000;
/// The settings table's CHECK constraint caps one JSON value at 8192
/// characters (SQLite length() counts characters, not UTF-8 bytes).
const MAX_SETTINGS_VALUE_CHARS: usize = 8192;

pub fn load_settings(conn: &Connection) -> AppResult<Settings> {
    let mut stmt = conn.prepare("SELECT key, value FROM settings")?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut map = BTreeMap::new();
    for row in rows {
        let (key, value) = row?;
        if KEYS.contains(&key.as_str()) {
            map.insert(key, value);
        }
    }
    let mut settings = Settings::default();
    macro_rules! take {
        ($key:literal) => {
            map.get($key).and_then(|v| serde_json::from_str(v).ok())
        };
    }
    if let Some(v) = take!("timezone") {
        settings.timezone = v;
    }
    if let Some(v) = take!("theme") {
        settings.theme = v;
    }
    if let Some(v) = take!("themeId") {
        settings.theme_id = v;
    }
    if let Some(v) = take!("navigation") {
        settings.navigation = v;
    }
    if let Some(v) = take!("closeBehavior") {
        settings.close_behavior = v;
    }
    if let Some(v) = take!("onboardingCompleted") {
        settings.onboarding_completed = v;
    }
    if let Some(v) = take!("autoLockMinutes") {
        settings.auto_lock_minutes = v;
    }
    if let Some(v) = take!("lockOnSystemEvents") {
        settings.lock_on_system_events = v;
    }
    if let Some(v) = take!("contentProtection") {
        settings.content_protection = v;
    }
    if let Some(v) = take!("syncWindows") {
        settings.sync_windows = v;
    }
    if let Some(v) = take!("syncOnLaunch") {
        settings.sync_on_launch = v;
    }
    if let Some(v) = take!("backupRetentionDaily") {
        settings.backup_retention_daily = v;
    }
    if let Some(v) = take!("lastBackupAt") {
        settings.last_backup_at = v;
    }
    if let Some(v) = take!("lastBackupStatus") {
        settings.last_backup_status = v;
    }
    if let Some(v) = take!("dismissedNotices") {
        settings.dismissed_notices = v;
    }
    if let Some(v) = take!("overviewLayout") {
        settings.overview_layout = v;
    }
    if let Some(v) = take!("closedMonths") {
        settings.closed_months = v;
    }
    normalize_closed_months(&mut settings.closed_months)?;
    // Values that must never be weakened are pinned here.
    settings.lock_on_system_events = true;
    settings.content_protection = true;
    validate_settings(&settings)?;
    Ok(settings)
}

/// Theme ids are lowercase slugs. They are stored, compared, and used as a
/// lookup key only — never interpolated into CSS, a path, or HTML.
fn valid_theme_id(id: &str) -> bool {
    if id.is_empty() || id.len() > 40 {
        return false;
    }
    let mut chars = id.chars();
    let first_ok = chars
        .next()
        .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit());
    first_ok && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

fn normalize_closed_note(note: Option<String>) -> AppResult<Option<String>> {
    match note {
        None => Ok(None),
        Some(value) => match clean_text(&value, MAX_CLOSED_MONTH_NOTE_CHARS, true) {
            Ok(cleaned) => Ok(Some(cleaned)),
            Err(TextError::Empty) => Ok(None),
            Err(_) => Err(AppError::InvalidInput("closed month note")),
        },
    }
}

/// Trim notes and turn an empty note into None before storage or validation.
fn normalize_closed_months(months: &mut [ClosedMonth]) -> AppResult<()> {
    for entry in months {
        entry.note = normalize_closed_note(entry.note.take())?;
    }
    Ok(())
}

fn valid_minor(value: i64) -> bool {
    (-MAX_MINOR..=MAX_MINOR).contains(&value)
}

fn validate_closed_months(months: &[ClosedMonth]) -> AppResult<()> {
    if months.len() > MAX_CLOSED_MONTHS {
        return Err(AppError::InvalidInput("closed month count"));
    }
    let mut seen = HashSet::new();
    for entry in months {
        Month::parse(&entry.month).map_err(|_| AppError::InvalidInput("closed month"))?;
        if !seen.insert(entry.month.as_str()) {
            return Err(AppError::InvalidInput("duplicate closed month"));
        }
        // chrono accepts a space in place of the RFC3339 `T`; require the
        // timestamp shape the contract and the renderer schema both use.
        if !matches!(
            entry.closed_at.as_bytes().get(10).copied(),
            Some(b'T') | Some(b't')
        ) {
            return Err(AppError::InvalidInput("closed month timestamp"));
        }
        chrono::DateTime::parse_from_rfc3339(&entry.closed_at)
            .map_err(|_| AppError::InvalidInput("closed month timestamp"))?;
        for amount in [
            entry.gross_purchases_minor,
            entry.refunds_minor,
            entry.fees_interest_minor,
            entry.net_spending_minor,
        ] {
            if !valid_minor(amount) {
                return Err(AppError::InvalidInput("closed month amount"));
            }
        }
        for amount in [
            entry.net_position_minor,
            entry.cash_minor,
            entry.card_debt_minor,
        ]
        .into_iter()
        .flatten()
        {
            if !valid_minor(amount) {
                return Err(AppError::InvalidInput("closed month amount"));
            }
        }
        // Notes are normalized before validation at every entry point. Reject a
        // raw value here so a direct Settings construction cannot bypass it.
        if normalize_closed_note(entry.note.clone())? != entry.note {
            return Err(AppError::InvalidInput("closed month note"));
        }
    }
    Ok(())
}

pub fn validate_settings(settings: &Settings) -> AppResult<()> {
    settings
        .timezone
        .parse::<Tz>()
        .map_err(|_| AppError::InvalidInput("timezone"))?;
    if !valid_theme_id(&settings.theme_id) {
        return Err(AppError::InvalidInput("theme id"));
    }
    if !(1..=240).contains(&settings.auto_lock_minutes) {
        return Err(AppError::InvalidInput("auto-lock minutes"));
    }
    if !(1..=30).contains(&settings.backup_retention_daily) {
        return Err(AppError::InvalidInput("backup retention"));
    }
    if settings.sync_windows.len() > 8 {
        return Err(AppError::InvalidInput("sync windows"));
    }
    for window in &settings.sync_windows {
        let (hour, minute) = window
            .split_once(':')
            .ok_or(AppError::InvalidInput("sync window"))?;
        if hour.len() != 2 || minute.len() != 2 {
            return Err(AppError::InvalidInput("sync window"));
        }
        let hour: u32 = hour
            .parse()
            .map_err(|_| AppError::InvalidInput("sync window"))?;
        let minute: u32 = minute
            .parse()
            .map_err(|_| AppError::InvalidInput("sync window"))?;
        if hour > 23 || minute > 59 {
            return Err(AppError::InvalidInput("sync window"));
        }
    }
    if settings.dismissed_notices.len() > 16
        || settings
            .dismissed_notices
            .iter()
            .any(|id| !DISMISSIBLE_NOTICES.contains(&id.as_str()))
    {
        return Err(AppError::InvalidInput("dismissed notices"));
    }
    if let Some(layout) = &settings.overview_layout {
        validate_overview_layout(layout)?;
    }
    validate_closed_months(&settings.closed_months)?;
    Ok(())
}

fn validate_overview_layout(layout: &OverviewLayout) -> AppResult<()> {
    if layout.version != 1 && layout.version != 2 {
        return Err(AppError::InvalidInput("overview layout version"));
    }
    if layout.cards.len() > MAX_OVERVIEW_CARDS {
        return Err(AppError::InvalidInput("overview card count"));
    }
    let mut seen = HashSet::new();
    for card in &layout.cards {
        if !OVERVIEW_CARD_KINDS.contains(&card.kind.as_str()) {
            return Err(AppError::InvalidInput("overview card kind"));
        }
        if !(1..=12).contains(&card.width) || !(1..=12).contains(&card.height) {
            return Err(AppError::InvalidInput("overview card size"));
        }
        if card.x >= 12 || u16::from(card.x) + u16::from(card.width) > 12 || card.y > MAX_OVERVIEW_Y
        {
            return Err(AppError::InvalidInput("overview card position"));
        }
        if !seen.insert(card.kind.as_str()) {
            return Err(AppError::InvalidInput("duplicate overview card"));
        }
    }
    Ok(())
}

pub fn apply_patch(current: &Settings, patch: SettingsPatch) -> AppResult<Settings> {
    let mut next = current.clone();
    if let Some(v) = patch.timezone {
        next.timezone = v;
    }
    if let Some(v) = patch.theme {
        next.theme = v;
    }
    if let Some(v) = patch.theme_id {
        next.theme_id = v;
    }
    if let Some(v) = patch.navigation {
        next.navigation = v;
    }
    if let Some(v) = patch.close_behavior {
        next.close_behavior = v;
    }
    if let Some(v) = patch.onboarding_completed {
        next.onboarding_completed = v;
    }
    if let Some(v) = patch.auto_lock_minutes {
        next.auto_lock_minutes = v;
    }
    if let Some(v) = patch.sync_windows {
        next.sync_windows = v;
    }
    if let Some(v) = patch.sync_on_launch {
        next.sync_on_launch = v;
    }
    if let Some(v) = patch.backup_retention_daily {
        next.backup_retention_daily = v;
    }
    if let Some(v) = patch.dismissed_notices {
        next.dismissed_notices = v;
    }
    if let Some(v) = patch.overview_layout {
        next.overview_layout = Some(v);
    }
    if let Some(v) = patch.closed_months {
        next.closed_months = v;
    }
    normalize_closed_months(&mut next.closed_months)?;
    validate_settings(&next)?;
    Ok(next)
}

pub fn save_settings(conn: &Connection, settings: &Settings) -> AppResult<()> {
    let mut normalized = settings.clone();
    normalize_closed_months(&mut normalized.closed_months)?;
    validate_settings(&normalized)?;
    let settings = &normalized;
    let closed_months_json =
        serde_json::to_string(&settings.closed_months).map_err(|_| AppError::Internal)?;
    if closed_months_json.chars().count() > MAX_SETTINGS_VALUE_CHARS {
        return Err(AppError::InvalidInput("closed months too large"));
    }
    let now = now_rfc3339();
    let pairs: [(&str, String); 17] = [
        (
            "timezone",
            serde_json::to_string(&settings.timezone).map_err(|_| AppError::Internal)?,
        ),
        (
            "theme",
            serde_json::to_string(&settings.theme).map_err(|_| AppError::Internal)?,
        ),
        (
            "themeId",
            serde_json::to_string(&settings.theme_id).map_err(|_| AppError::Internal)?,
        ),
        (
            "navigation",
            serde_json::to_string(&settings.navigation).map_err(|_| AppError::Internal)?,
        ),
        (
            "closeBehavior",
            serde_json::to_string(&settings.close_behavior).map_err(|_| AppError::Internal)?,
        ),
        (
            "onboardingCompleted",
            serde_json::to_string(&settings.onboarding_completed)
                .map_err(|_| AppError::Internal)?,
        ),
        (
            "autoLockMinutes",
            serde_json::to_string(&settings.auto_lock_minutes).map_err(|_| AppError::Internal)?,
        ),
        (
            "lockOnSystemEvents",
            serde_json::to_string(&settings.lock_on_system_events)
                .map_err(|_| AppError::Internal)?,
        ),
        (
            "contentProtection",
            serde_json::to_string(&settings.content_protection).map_err(|_| AppError::Internal)?,
        ),
        (
            "syncWindows",
            serde_json::to_string(&settings.sync_windows).map_err(|_| AppError::Internal)?,
        ),
        (
            "syncOnLaunch",
            serde_json::to_string(&settings.sync_on_launch).map_err(|_| AppError::Internal)?,
        ),
        (
            "backupRetentionDaily",
            serde_json::to_string(&settings.backup_retention_daily)
                .map_err(|_| AppError::Internal)?,
        ),
        (
            "lastBackupAt",
            serde_json::to_string(&settings.last_backup_at).map_err(|_| AppError::Internal)?,
        ),
        (
            "lastBackupStatus",
            serde_json::to_string(&settings.last_backup_status).map_err(|_| AppError::Internal)?,
        ),
        (
            "dismissedNotices",
            serde_json::to_string(&settings.dismissed_notices).map_err(|_| AppError::Internal)?,
        ),
        (
            "overviewLayout",
            serde_json::to_string(&settings.overview_layout).map_err(|_| AppError::Internal)?,
        ),
        ("closedMonths", closed_months_json),
    ];
    let tx = conn.unchecked_transaction()?;
    for (key, value) in pairs {
        tx.execute(
            "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            rusqlite::params![key, value, now],
        )?;
    }
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_are_safe_and_valid() {
        let s = Settings::default();
        validate_settings(&s).unwrap();
        assert_eq!(s.timezone, "America/New_York");
        assert_eq!(s.theme_id, "blueprint");
        assert_eq!(s.navigation, NavigationStyle::Sidebar);
        assert_eq!(s.auto_lock_minutes, 15);
        assert!(s.lock_on_system_events);
        assert!(s.content_protection);
    }

    #[test]
    fn patch_bounds_are_enforced() {
        let s = Settings::default();
        let too_low = apply_patch(
            &s,
            SettingsPatch {
                auto_lock_minutes: Some(0),
                ..Default::default()
            },
        );
        assert!(too_low.is_err());
        let too_high = apply_patch(
            &s,
            SettingsPatch {
                auto_lock_minutes: Some(241),
                ..Default::default()
            },
        );
        assert!(too_high.is_err());
        let bad_tz = apply_patch(
            &s,
            SettingsPatch {
                timezone: Some("Mars/Olympus".into()),
                ..Default::default()
            },
        );
        assert!(bad_tz.is_err());
        let ok = apply_patch(
            &s,
            SettingsPatch {
                theme: Some(Theme::Dark),
                auto_lock_minutes: Some(30),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(ok.theme, Theme::Dark);
        assert_eq!(ok.auto_lock_minutes, 30);
    }

    #[test]
    fn navigation_style_is_validated_and_patchable() {
        let s = Settings::default();
        let next = apply_patch(
            &s,
            SettingsPatch {
                navigation: Some(NavigationStyle::Topbar),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(next.navigation, NavigationStyle::Topbar);

        let bad = serde_json::from_value::<SettingsPatch>(serde_json::json!({
            "navigation": "diagonal"
        }));
        assert!(bad.is_err());
    }

    #[test]
    fn theme_ids_are_validated_as_slugs() {
        let s = Settings::default();
        let long = "a".repeat(41);
        for bad in [
            "",
            "Ledger",
            "../theme",
            "theme id",
            "ledger!",
            long.as_str(),
        ] {
            assert!(apply_patch(
                &s,
                SettingsPatch {
                    theme_id: Some(bad.to_string()),
                    ..Default::default()
                }
            )
            .is_err());
        }
        for good in ["ledger", "graphite-2", "editorial", "x"] {
            assert!(apply_patch(
                &s,
                SettingsPatch {
                    theme_id: Some(good.to_string()),
                    ..Default::default()
                }
            )
            .is_ok());
        }
    }

    #[test]
    fn dismissed_notices_are_bounded_and_patchable() {
        let s = Settings::default();
        let next = apply_patch(
            &s,
            SettingsPatch {
                dismissed_notices: Some(vec!["missing_balance".into()]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(next.dismissed_notices, vec!["missing_balance".to_string()]);

        for bad in [
            vec!["unknown_notice".to_string()],
            vec!["missing_balance".to_string(), "nope".to_string()],
            (0..17)
                .map(|_| "missing_balance".to_string())
                .collect::<Vec<_>>(),
        ] {
            assert!(apply_patch(
                &s,
                SettingsPatch {
                    dismissed_notices: Some(bad),
                    ..Default::default()
                }
            )
            .is_err());
        }
    }

    #[test]
    fn overview_layout_is_validated_and_patchable() {
        let s = Settings::default();
        assert!(s.overview_layout.is_none());

        let layout = OverviewLayout {
            version: 1,
            cards: vec![
                OverviewCard {
                    kind: "net-position".into(),
                    x: 0,
                    y: 0,
                    width: 7,
                    height: 7,
                    collapsed: false,
                },
                OverviewCard {
                    kind: "summary".into(),
                    x: 7,
                    y: 0,
                    width: 5,
                    height: 7,
                    collapsed: true,
                },
            ],
        };
        let next = apply_patch(
            &s,
            SettingsPatch {
                overview_layout: Some(layout.clone()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(next.overview_layout, Some(layout));

        // The saved JSON shape is camelCase and an omitted collapsed flag means
        // expanded, so an older saved card still loads.
        let parsed: OverviewLayout = serde_json::from_value(serde_json::json!({
            "version": 1,
            "cards": [{ "kind": "trend", "width": 7, "height": 5 }]
        }))
        .unwrap();
        assert!(!parsed.cards[0].collapsed);
        assert_eq!(parsed.cards[0].x, 0);
        assert_eq!(parsed.cards[0].y, 0);

        let positioned: SettingsPatch = serde_json::from_value(serde_json::json!({
            "overviewLayout": {
                "version": 2,
                "cards": [
                    { "kind": "trend", "x": 5, "y": 14, "width": 7, "height": 5, "collapsed": false }
                ]
            }
        }))
        .unwrap();
        assert!(apply_patch(&s, positioned).is_ok());

        for bad in [
            serde_json::json!({ "version": 3, "cards": [] }),
            serde_json::json!({
                "version": 1,
                "cards": [{ "kind": "mystery", "width": 5, "height": 5, "collapsed": false }]
            }),
            serde_json::json!({
                "version": 1,
                "cards": [{ "kind": "trend", "width": 0, "height": 5, "collapsed": false }]
            }),
            serde_json::json!({
                "version": 1,
                "cards": [{ "kind": "trend", "width": 5, "height": 13, "collapsed": false }]
            }),
            serde_json::json!({
                "version": 1,
                "cards": [
                    { "kind": "trend", "width": 5, "height": 5, "collapsed": false },
                    { "kind": "trend", "width": 6, "height": 5, "collapsed": false }
                ]
            }),
            serde_json::json!({
                "version": 2,
                "cards": [
                    {
                        "kind": "trend",
                        "x": 10,
                        "y": 0,
                        "width": 5,
                        "height": 5,
                        "collapsed": false
                    }
                ]
            }),
            serde_json::json!({
                "version": 2,
                "cards": [
                    {
                        "kind": "trend",
                        "x": 0,
                        "y": 513,
                        "width": 5,
                        "height": 5,
                        "collapsed": false
                    }
                ]
            }),
        ] {
            let patch: SettingsPatch =
                serde_json::from_value(serde_json::json!({ "overviewLayout": bad })).unwrap();
            assert!(apply_patch(&s, patch).is_err());
        }

        let unknown_field = serde_json::from_value::<SettingsPatch>(serde_json::json!({
            "overviewLayout": {
                "version": 2,
                "cards": [
                    {
                        "kind": "trend",
                        "x": 0,
                        "y": 0,
                        "width": 5,
                        "height": 5,
                        "collapsed": false,
                        "extra": 1
                    }
                ]
            }
        }));
        assert!(unknown_field.is_err());
    }

    #[test]
    fn invalid_sync_windows_are_rejected() {
        let s = Settings::default();
        for bad in [vec!["8:00"], vec!["24:00"], vec!["08:60"], vec!["nope"]] {
            assert!(apply_patch(
                &s,
                SettingsPatch {
                    sync_windows: Some(bad.into_iter().map(String::from).collect()),
                    ..Default::default()
                }
            )
            .is_err());
        }
    }

    fn closed_month(month: &str) -> ClosedMonth {
        ClosedMonth {
            month: month.to_string(),
            closed_at: "2026-11-01T12:00:00Z".to_string(),
            gross_purchases_minor: 100_000,
            refunds_minor: -5_000,
            fees_interest_minor: 1_200,
            net_spending_minor: 96_200,
            net_position_minor: Some(250_000),
            cash_minor: Some(400_000),
            card_debt_minor: Some(150_000),
            note: None,
        }
    }

    #[test]
    fn closed_months_round_trip_through_the_settings_table() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(include_str!("../../migrations/0001_initial.sql"))
            .unwrap();
        assert!(Settings::default().closed_months.is_empty());

        let mut entry = closed_month("2026-11");
        entry.note = Some("  November close \n".into());
        let next = apply_patch(
            &Settings::default(),
            SettingsPatch {
                closed_months: Some(vec![entry]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            next.closed_months[0].note.as_deref(),
            Some("November close")
        );

        save_settings(&conn, &next).unwrap();
        let loaded = load_settings(&conn).unwrap();
        assert_eq!(loaded.closed_months, next.closed_months);
        let raw: String = conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'closedMonths'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert!(raw.contains("\"month\":\"2026-11\""));
        assert!(raw.contains("\"closedAt\":\"2026-11-01T12:00:00Z\""));
        assert!(raw.contains("\"netPositionMinor\":250000"));

        // A replacement list replaces the saved list; an omitted patch field
        // leaves it untouched.
        let replaced = apply_patch(
            &next,
            SettingsPatch {
                closed_months: Some(vec![]),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(replaced.closed_months.is_empty());
        let untouched = apply_patch(&next, SettingsPatch::default()).unwrap();
        assert_eq!(untouched.closed_months, next.closed_months);
    }

    #[test]
    fn closed_month_notes_are_trimmed_and_empty_becomes_null() {
        let entry = ClosedMonth {
            note: Some("   \n\t ".into()),
            ..closed_month("2026-10")
        };
        let next = apply_patch(
            &Settings::default(),
            SettingsPatch {
                closed_months: Some(vec![entry]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(next.closed_months[0].note, None);

        let entry = ClosedMonth {
            note: Some("  note  ".into()),
            ..closed_month("2026-10")
        };
        let next = apply_patch(
            &Settings::default(),
            SettingsPatch {
                closed_months: Some(vec![entry]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(next.closed_months[0].note.as_deref(), Some("note"));
    }

    #[test]
    fn closed_months_are_unique_bounded_and_validated() {
        let s = Settings::default();
        let apply = |months: Vec<ClosedMonth>| {
            apply_patch(
                &s,
                SettingsPatch {
                    closed_months: Some(months),
                    ..Default::default()
                },
            )
        };

        // Duplicate month.
        assert!(apply(vec![closed_month("2026-10"), closed_month("2026-10")]).is_err());
        // Bad months.
        for month in ["2026-13", "2026-1", "October", "2026-00"] {
            assert!(apply(vec![closed_month(month)]).is_err(), "{month}");
        }
        // More than twelve entries.
        let many: Vec<ClosedMonth> = (0..13)
            .map(|index| {
                let year = 2025 + index / 12;
                let month = index % 12 + 1;
                closed_month(&format!("{year:04}-{month:02}"))
            })
            .collect();
        assert!(apply(many).is_err());
        // Twelve entries is accepted.
        let twelve: Vec<ClosedMonth> = (0..12)
            .map(|index| closed_month(&format!("2025-{:02}", index + 1)))
            .collect();
        assert!(apply(twelve).is_ok());
        // Bad note length.
        let long_note = ClosedMonth {
            note: Some("x".repeat(281)),
            ..closed_month("2026-10")
        };
        assert!(apply(vec![long_note]).is_err());
        // Notes at the cap are accepted.
        let capped_note = ClosedMonth {
            note: Some("x".repeat(280)),
            ..closed_month("2026-10")
        };
        assert!(apply(vec![capped_note]).is_ok());
        // Bad timestamps.
        for closed_at in ["not-a-time", "2026-11-01", "2026-11-01 12:00:00Z", ""] {
            let entry = ClosedMonth {
                closed_at: closed_at.to_string(),
                ..closed_month("2026-10")
            };
            assert!(apply(vec![entry]).is_err(), "{closed_at}");
        }
        // Out-of-bounds amounts (including nullable overview figures).
        let too_large = ClosedMonth {
            gross_purchases_minor: MAX_MINOR + 1,
            ..closed_month("2026-10")
        };
        assert!(apply(vec![too_large]).is_err());
        let too_small = ClosedMonth {
            net_position_minor: Some(-MAX_MINOR - 1),
            ..closed_month("2026-10")
        };
        assert!(apply(vec![too_small]).is_err());
        let at_limit = ClosedMonth {
            gross_purchases_minor: MAX_MINOR,
            net_position_minor: Some(-MAX_MINOR),
            ..closed_month("2026-10")
        };
        assert!(apply(vec![at_limit]).is_ok());
    }

    #[test]
    fn closed_month_serde_shape_is_camel_case() {
        let entry: ClosedMonth = serde_json::from_value(serde_json::json!({
            "month": "2026-10",
            "closedAt": "2026-11-01T12:00:00Z",
            "grossPurchasesMinor": 100,
            "refundsMinor": -20,
            "feesInterestMinor": 5,
            "netSpendingMinor": 85,
            "netPositionMinor": null,
            "cashMinor": null,
            "cardDebtMinor": 50,
            "note": null
        }))
        .unwrap();
        assert_eq!(entry.card_debt_minor, Some(50));
        assert_eq!(entry.net_position_minor, None);
        let unknown = serde_json::from_value::<ClosedMonth>(serde_json::json!({
            "month": "2026-10",
            "closedAt": "2026-11-01T12:00:00Z",
            "grossPurchasesMinor": 100,
            "refundsMinor": -20,
            "feesInterestMinor": 5,
            "netSpendingMinor": 85,
            "netPositionMinor": null,
            "cashMinor": null,
            "cardDebtMinor": 50,
            "note": null,
            "extra": true
        }));
        assert!(unknown.is_err());
    }
}

import { isDepositoryAccount, type AccountCard, type Dashboard } from "../../lib/bridge";

export const CARD_DESK_WINDOW_DAYS = 30;

export interface CardDueEntry {
  accountId: string;
  displayName: string;
  lastFour: string | null;
  currency: string;
  dueDate: string;
  amountMinor: number | null;
  included: boolean;
  dateKind: "reported" | "estimated";
  daysAway: number;
}

export interface CardDueRunway {
  asOfDate: string;
  windowDays: number;
  entries: CardDueEntry[];
  knownIncludedUsdMinor: number;
  unknownIncludedUsdCount: number;
  unknownAmountCount: number;
  estimatedDateCount: number;
  otherCurrencyEntryCount: number;
  excludedEntryCount: number;
  usdCashReportedCount: number;
  usdCashMissingCount: number;
  cashAfterKnownMinor: number | null;
}

export interface CardDueInfo {
  dueDate: string;
  dateKind: "reported" | "estimated";
  amountMinor: number | null;
  daysAway: number;
}

function parseDay(value: string | null | undefined): number | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(time) ? null : time;
}

/** Whole calendar days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number | null {
  const start = parseDay(from);
  const end = parseDay(to);
  if (start === null || end === null) return null;
  return Math.round((end - start) / 86_400_000);
}

/**
 * The next due date a card can honestly show: a reported future date, or the
 * rolled-forward estimate with no attached minimum from the previous cycle.
 */
export function nextCardDue(account: AccountCard, asOfDate: string): CardDueInfo | null {
  if (isDepositoryAccount(account.accountType)) return null;
  const payment = account.payment;
  const reportedAway = payment.nextDueDate ? daysBetween(asOfDate, payment.nextDueDate) : null;
  if (payment.nextDueDate && reportedAway !== null && reportedAway >= 0) {
    const reportedAmount =
      payment.dueAmountKind === "minimum_due" || payment.dueAmountKind === "reported_zero"
        ? payment.dueAmountMinor
        : null;
    return {
      dueDate: payment.nextDueDate,
      dateKind: "reported",
      amountMinor: reportedAmount,
      daysAway: reportedAway,
    };
  }
  const estimatedAway = payment.estimatedNextDueDate
    ? daysBetween(asOfDate, payment.estimatedNextDueDate)
    : null;
  if (payment.estimatedNextDueDate && estimatedAway !== null && estimatedAway >= 0) {
    return {
      dueDate: payment.estimatedNextDueDate,
      dateKind: "estimated",
      amountMinor: null,
      daysAway: estimatedAway,
    };
  }
  return null;
}

/**
 * The next 30 days of card payments, derived from the same payment fields the
 * Overview uses. A stale reported due date is rolled forward and marked
 * estimated; its old minimum is never carried onto the estimated date.
 */
export function buildDueRunway(dashboard: Dashboard): CardDueRunway {
  const asOfDate = dashboard.overview.upcoming.asOfDate;
  const accounts = dashboard.overview.accounts;
  const entries: CardDueEntry[] = [];
  for (const account of accounts) {
    if (isDepositoryAccount(account.accountType)) continue;
    const due = nextCardDue(account, asOfDate);
    if (!due || due.daysAway >= CARD_DESK_WINDOW_DAYS) continue;
    entries.push({
      accountId: account.accountId,
      displayName: account.displayName,
      lastFour: account.lastFour,
      currency: account.currency,
      dueDate: due.dueDate,
      amountMinor: due.amountMinor,
      included: account.included,
      dateKind: due.dateKind,
      daysAway: due.daysAway,
    });
  }
  entries.sort(
    (a, b) => a.dueDate.localeCompare(b.dueDate) || a.displayName.localeCompare(b.displayName),
  );

  const includedUsd = entries.filter((entry) => entry.included && entry.currency === "USD");
  const knownIncludedUsdMinor = includedUsd.reduce(
    (sum, entry) => sum + (entry.amountMinor ?? 0),
    0,
  );
  const includedCash = accounts.filter(
    (account) =>
      isDepositoryAccount(account.accountType) && account.included && account.currency === "USD",
  );
  const reportedCash = includedCash.filter((account) => account.currentBalanceMinor !== null);
  const cashKnownMinor = reportedCash.reduce(
    (sum, account) => sum + (account.currentBalanceMinor ?? 0),
    0,
  );

  return {
    asOfDate,
    windowDays: CARD_DESK_WINDOW_DAYS,
    entries,
    knownIncludedUsdMinor,
    unknownIncludedUsdCount: includedUsd.filter((entry) => entry.amountMinor === null).length,
    unknownAmountCount: entries.filter((entry) => entry.amountMinor === null).length,
    estimatedDateCount: entries.filter((entry) => entry.dateKind === "estimated").length,
    otherCurrencyEntryCount: entries.filter((entry) => entry.currency !== "USD").length,
    excludedEntryCount: entries.filter((entry) => !entry.included).length,
    usdCashReportedCount: reportedCash.length,
    usdCashMissingCount: includedCash.length - reportedCash.length,
    cashAfterKnownMinor: reportedCash.length > 0 ? cashKnownMinor - knownIncludedUsdMinor : null,
  };
}

/** A compact percent elapsed through a statement cycle, or null if the dates don't make one. */
export function cycleElapsedPercent(
  issueDate: string | null,
  closingDate: string | null,
  today: string,
): number | null {
  const start = parseDay(issueDate);
  const end = parseDay(closingDate);
  const now = parseDay(today);
  if (start === null || end === null || now === null || end <= start) return null;
  return Math.max(0, Math.min(100, Math.round(((now - start) / (end - start)) * 100)));
}

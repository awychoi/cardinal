import { useState } from "react";
import { formatDateShort, formatMoney, parseDateOnly } from "../../../lib/formatting";
import { estimatedCardBodyHeight } from "../overviewLayout";
import type { OverviewCardViewProps, UpcomingEntry } from "./types";
import { useFittedList, useMeasuredContentHeight } from "./useMeasuredHeight";

function addDays(date: string, days: number): string {
  const parsed = parseDateOnly(date);
  parsed.setDate(parsed.getDate() + days);
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(
    parsed.getDate(),
  ).padStart(2, "0")}`;
}

function dayNumber(date: string): string {
  return String(Number(date.slice(8)));
}

/**
 * Upcoming card payments. The saved height decides how many payments show
 * before "Show all"; expanding one row adds the next payment. The due calendar
 * and footer drop away on a short card so the payment list stays readable.
 */
export function UpcomingCard({ context, size }: OverviewCardViewProps) {
  const { dashboard, model } = context;
  const { overview } = dashboard;
  const [showAll, setShowAll] = useState(false);
  const [rootRef, contentHeight] = useMeasuredContentHeight<HTMLElement>(
    estimatedCardBodyHeight(size.rows) - 40,
  );

  const accountById = new Map(overview.accounts.map((account) => [account.accountId, account]));
  const entries = [...overview.upcoming.entries].sort(
    (a, b) => a.dueDate.localeCompare(b.dueDate) || a.displayName.localeCompare(b.displayName),
  );
  const compact = size.heightClass === "short";
  const showStrip = !compact && size.widthClass !== "narrow";
  const showColumns = !compact && contentHeight >= 340;
  // The list owns the flexible part of the card; the due-foot, disclaimer, and
  // disclosure stay outside it. A measured row capacity therefore shrinks the
  // list instead of ever pushing the footer below the card.
  const [listRef, autoVisible] = useFittedList<HTMLUListElement>({
    count: entries.length,
    fallbackListHeight: Math.max(0, estimatedCardBodyHeight(size.rows) - 260),
    fallbackRowHeight: 46,
    minRowHeight: 38,
  });
  const visibleEntries = showAll ? entries : entries.slice(0, autoVisible);
  const dueDays = Array.from({ length: overview.upcoming.windowDays }, (_, index) =>
    addDays(overview.upcoming.asOfDate, index),
  );
  const dueCounts = new Map<string, { count: number; unknown: boolean }>();
  for (const entry of entries) {
    const current = dueCounts.get(entry.dueDate) ?? { count: 0, unknown: false };
    current.count += 1;
    current.unknown = current.unknown || entry.amountMinor === null;
    dueCounts.set(entry.dueDate, current);
  }

  return (
    <section className="overview-due wealth-panel" aria-labelledby="due-title" ref={rootRef}>
      <header className="overview-panel-head">
        <div>
          <p className="eyebrow">Payments</p>
          <h2 id="due-title">Coming up</h2>
          {entries.length === 0 ? (
            <p className="fine-print due-subtitle">
              <span>No payments reported · next {overview.upcoming.windowDays} days</span>
            </p>
          ) : (
            <p className="fine-print due-subtitle">
              <span>Reported card payments · next {overview.upcoming.windowDays} days ·</span>
              <span className="due-subtitle-status">
                {overview.upcoming.unknownAmountCount > 0
                  ? `${overview.upcoming.unknownAmountCount} amount${
                      overview.upcoming.unknownAmountCount === 1 ? "" : "s"
                    } not reported`
                  : "all reported amounts known"}
              </span>
            </p>
          )}
        </div>
        {entries.length === 0 ? (
          <strong className="due-total due-total-empty">No payments</strong>
        ) : (
          <strong className="due-total">
            {formatMoney(overview.upcoming.knownTotalMinor)}
            <span className="due-total-currency">USD known minimums</span>
          </strong>
        )}
      </header>

      {showStrip ? (
        <ol className="due-strip" aria-hidden="true">
          {dueDays.map((day) => {
            const count = dueCounts.get(day);
            return (
              <li
                className={`due-day${count ? " due-day-active" : ""}${
                  day === overview.upcoming.asOfDate ? " due-day-today" : ""
                }`}
                key={day}
              >
                <span className="due-day-number">{dayNumber(day)}</span>
                {count ? (
                  <span
                    className={`due-pip${count.unknown ? " due-pip-unknown" : ""}`}
                    title={`${count.count} payment${count.count === 1 ? "" : "s"}`}
                  />
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : null}

      {entries.length > 0 ? (
        <>
          {showColumns ? (
            <p className="due-columns" aria-hidden="true">
              <span>Due</span>
              <span>Account</span>
              <span>Balance</span>
              <span>Min due</span>
            </p>
          ) : null}
          <ul
            className={`due-list${showAll ? " is-scrollable" : ""}`}
            id="upcoming-payment-list"
            aria-label="Upcoming payments"
            aria-describedby={showAll ? "upcoming-scroll-hint" : undefined}
            tabIndex={showAll ? 0 : undefined}
            ref={listRef}
          >
            {visibleEntries.map((entry: UpcomingEntry, index) => {
              const account = accountById.get(entry.accountId);
              const balance = account?.currentBalanceMinor ?? null;
              return (
                <li className="due-item" key={`${entry.accountId}-${entry.dueDate}-${index}`}>
                  <span className="due-item-date">{formatDateShort(entry.dueDate)}</span>
                  <span className="due-item-name">
                    {entry.displayName}
                    {entry.lastFour ? ` · •••• ${entry.lastFour}` : ""}
                  </span>
                  <span className={`due-item-balance${balance === null ? " due-unknown" : ""}`}>
                    <span className="sr-only">current balance </span>
                    {balance === null
                      ? "Not reported"
                      : formatMoney(balance, account?.currency ?? entry.currency)}
                  </span>
                  <span
                    className={`due-item-amount${entry.amountMinor === null ? " due-unknown" : ""}`}
                  >
                    <span className="sr-only">minimum due </span>
                    {entry.amountMinor === null ? (
                      "Not reported"
                    ) : (
                      <>
                        {formatMoney(entry.amountMinor, entry.currency)}
                        {entry.currency !== "USD" ? ` ${entry.currency}` : ""}
                      </>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          {showAll ? (
            <span className="sr-only" id="upcoming-scroll-hint">
              Scroll this list to reach every payment.
            </span>
          ) : null}
          {entries.length > autoVisible ? (
            <button
              type="button"
              className="link-button due-disclosure"
              aria-expanded={showAll}
              aria-controls="upcoming-payment-list"
              onClick={() => setShowAll((value) => !value)}
            >
              {showAll ? "Show fewer" : `Show all ${entries.length} payments`}
            </button>
          ) : null}
        </>
      ) : (
        <p className="chart-empty">
          No payments reported in the next {overview.upcoming.windowDays} days.
        </p>
      )}
      {!compact ? (
        <div className="due-foot">
          <span>
            {model.cashAfterUpcomingMinor === null
              ? "Cash after payments needs a reported cash balance."
              : `${
                  model.cashStatus === "partial" ? "Known cash" : "Cash"
                } after these USD known minimums: ${formatMoney(model.cashAfterUpcomingMinor)}`}
          </span>
          {entries.length > 0 ? (
            <span className="fine-print">
              Only USD amounts with a known minimum reduce the cash-after estimate; unknown,
              excluded, and other-currency values do not.
            </span>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

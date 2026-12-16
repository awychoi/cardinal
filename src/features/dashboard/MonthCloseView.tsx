import { useEffect, useRef, useState } from "react";
import {
  command,
  isDepositoryAccount,
  type ClosedMonth,
  type Dashboard,
  type Settings,
} from "../../lib/bridge";
import { friendlyError } from "../../lib/bridge/errors";
import { formatMoney, formatSignedMoney, monthLabel, monthName } from "../../lib/formatting";
import { buildWealthModel, topCategorySignal } from "./wealthModel";
import { Button } from "../../components/Button";
import "./close.css";

function closedDateLabel(closedAt: string): string {
  const date = new Date(closedAt);
  if (Number.isNaN(date.getTime())) return "an earlier close";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function currentPosition(dashboard: Dashboard) {
  const model = buildWealthModel(dashboard, null);
  const balances = dashboard.overview.balances;
  return {
    cashMinor: model.usdCashReportedCount > 0 ? balances.cashKnownTotalMinor : null,
    cardDebtMinor: model.usdCardReportedCount > 0 ? balances.cardKnownTotalMinor : null,
    netPositionMinor:
      model.netStatus === "complete" || model.netStatus === "partial"
        ? balances.netPositionMinor
        : null,
  };
}

function positionText(value: number | null): string {
  return value === null ? "Not reported" : formatMoney(value);
}

/**
 * The Close: one editorial page for the month, kept in encrypted Settings as a
 * small snapshot. Closing marks the month, it never locks the ledger; late
 * imports are compared against the close-time totals instead.
 */
export function MonthCloseView({
  dashboard,
  closedMonths,
  onSettingsChanged,
  onBack,
}: {
  dashboard: Dashboard;
  closedMonths: ClosedMonth[];
  onSettingsChanged: (settings: Settings) => void;
  onBack: () => void;
}) {
  const { summary, overview } = dashboard;
  const record = closedMonths.find((item) => item.month === dashboard.month) ?? null;
  const canClose = dashboard.month < dashboard.currentMonth;
  const closeDelta = record ? summary.netSpendingMinor - record.netSpendingMinor : 0;
  const changed =
    record !== null &&
    (summary.grossPurchasesMinor !== record.grossPurchasesMinor ||
      summary.refundsMinor !== record.refundsMinor ||
      summary.feesInterestMinor !== record.feesInterestMinor ||
      summary.netSpendingMinor !== record.netSpendingMinor);
  const now = currentPosition(dashboard);
  const position = record
    ? {
        cashMinor: record.cashMinor,
        cardDebtMinor: record.cardDebtMinor,
        netPositionMinor: record.netPositionMinor,
      }
    : now;
  const topCategory = topCategorySignal(summary.categories);
  const balanceMissing = overview.accounts.some(
    (account) =>
      account.included &&
      !isDepositoryAccount(account.accountType) &&
      account.currentBalanceMinor === null,
  );
  const [note, setNote] = useState(record?.note ?? "");
  const [busy, setBusy] = useState<"close" | "reopen" | "note" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [reopenConfirm, setReopenConfirm] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    setNote(record?.note ?? "");
    setReopenConfirm(false);
    setError(null);
    setMessage(null);
    // A month navigation is a page change; the close record resets with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dashboard.month]);

  async function closeMonth() {
    if (!canClose) return;
    setBusy("close");
    setError(null);
    setMessage(null);
    const entry: ClosedMonth = {
      month: dashboard.month,
      closedAt: new Date().toISOString(),
      grossPurchasesMinor: summary.grossPurchasesMinor,
      refundsMinor: summary.refundsMinor,
      feesInterestMinor: summary.feesInterestMinor,
      netSpendingMinor: summary.netSpendingMinor,
      netPositionMinor: now.netPositionMinor,
      cashMinor: now.cashMinor,
      cardDebtMinor: now.cardDebtMinor,
      note: note.trim() === "" ? null : note.trim(),
    };
    let next = [...closedMonths.filter((item) => item.month !== dashboard.month), entry].sort(
      (a, b) => a.month.localeCompare(b.month),
    );
    if (next.length > 12) next = next.slice(next.length - 12);
    try {
      const result = await command("settings_update", { closedMonths: next });
      onSettingsChanged(result.settings);
      setMessage(`${monthLabel(dashboard.month)} closed. Nothing was sent.`);
      setReopenConfirm(false);
      headingRef.current?.focus({ preventScroll: true });
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(null);
    }
  }

  async function reopenMonth() {
    if (!record) return;
    setBusy("reopen");
    setError(null);
    setMessage(null);
    try {
      const result = await command("settings_update", {
        closedMonths: closedMonths.filter((item) => item.month !== dashboard.month),
      });
      setReopenConfirm(false);
      setNote("");
      onSettingsChanged(result.settings);
      setMessage("Month reopened. The ledger was never locked.");
      headingRef.current?.focus({ preventScroll: true });
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(null);
    }
  }

  async function saveNote() {
    if (!record) return;
    setBusy("note");
    setError(null);
    setMessage(null);
    try {
      const result = await command("settings_update", {
        closedMonths: closedMonths.map((item) =>
          item.month === dashboard.month
            ? { ...item, note: note.trim() === "" ? null : note.trim() }
            : item,
        ),
      });
      onSettingsChanged(result.settings);
      setMessage("Margin note saved.");
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(null);
    }
  }

  const title = record
    ? `${monthLabel(dashboard.month)} is closed.`
    : canClose
      ? `${monthLabel(dashboard.month)} is ready to close.`
      : `${monthLabel(dashboard.month)} is still open.`;
  const deck = record
    ? `Closed ${closedDateLabel(record.closedAt)}. The ledger stayed editable.`
    : canClose
      ? "Review what moved, add a margin note, and give the month an ending."
      : "The Close becomes available when the month ends. Here is where things stand so far.";
  const noteDisabled = busy !== null || (!record && !canClose);
  const positionNote = record
    ? "Known balances when the month was closed."
    : "Known balances now. Missing balances stay unknown.";

  return (
    <section className="dashboard close-view" aria-labelledby="close-title">
      <header className="close-nav">
        <button type="button" className="link-button close-back" onClick={onBack}>
          ← Overview
        </button>
        <span className="close-edition">The Close · {monthLabel(dashboard.month)}</span>
      </header>

      <div className={`close-sheet${record ? " is-closed" : ""}`}>
        <div className="close-band" aria-hidden="true">
          <span className="close-band-ink" />
          <span className="close-band-hatch" />
        </div>

        <header className="close-head">
          <div className="close-head-copy">
            <p className="eyebrow">
              <span className="eyebrow-dot" aria-hidden="true" />
              The month in one place
            </p>
            <h1 id="close-title" tabIndex={-1} ref={headingRef}>
              {title}
            </h1>
            <p className="muted">{deck}</p>
          </div>
          <div className="close-actions">
            {record ? (
              <span className="close-stamp">
                <span>Closed</span>
                <strong>{closedDateLabel(record.closedAt)}</strong>
              </span>
            ) : null}
            {canClose && !record ? (
              <Button variant="primary" onClick={() => void closeMonth()} disabled={busy !== null}>
                {busy === "close" ? "Closing…" : `Close ${monthName(dashboard.month)}`}
              </Button>
            ) : null}
            {record ? (
              reopenConfirm ? (
                <span className="close-confirm" role="group" aria-label="Confirm reopening">
                  <span>Reopen {monthName(dashboard.month)}?</span>
                  <Button
                    variant="danger"
                    className="btn-small"
                    onClick={() => void reopenMonth()}
                    disabled={busy !== null}
                  >
                    Reopen
                  </Button>
                  <Button
                    variant="ghost"
                    className="btn-small"
                    onClick={() => setReopenConfirm(false)}
                    disabled={busy !== null}
                  >
                    Cancel
                  </Button>
                </span>
              ) : (
                <Button
                  variant="ghost"
                  onClick={() => setReopenConfirm(true)}
                  disabled={busy !== null}
                >
                  Reopen month
                </Button>
              )
            ) : null}
          </div>
        </header>

        {changed && record ? (
          <p className="close-changed" role="status">
            <strong>Changed since close.</strong> Late activity moved net spending{" "}
            {closeDelta === 0 ? "back to where it was" : formatSignedMoney(closeDelta)} against the
            closed total of {formatMoney(record.netSpendingMinor)}.
          </p>
        ) : null}
        {message ? (
          <p className="inline-notice" role="status">
            {message}
          </p>
        ) : null}
        {error ? (
          <p className="inline-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="close-spread">
          <section className="close-column close-moved" aria-labelledby="close-moved-title">
            <p className="eyebrow">What moved</p>
            <h2 id="close-moved-title">The month&apos;s spending</h2>
            <div className="close-hero-figure">
              <span>Net spending</span>
              <strong>{formatMoney(summary.netSpendingMinor)}</strong>
              <span className="fine-print">
                {summary.eligibleCount} eligible row{summary.eligibleCount === 1 ? "" : "s"} ·{" "}
                {summary.pendingCount} pending
              </span>
            </div>
            <dl className="close-figures">
              <div>
                <dt>Purchases</dt>
                <dd>{formatMoney(summary.grossPurchasesMinor)}</dd>
              </div>
              <div>
                <dt>Refunds</dt>
                <dd>
                  {summary.refundsMinor === 0
                    ? formatMoney(0)
                    : `−${formatMoney(Math.abs(summary.refundsMinor))}`}
                </dd>
              </div>
              <div>
                <dt>Fees &amp; interest</dt>
                <dd>{formatMoney(summary.feesInterestMinor)}</dd>
              </div>
              <div>
                <dt>Pending</dt>
                <dd>{formatMoney(summary.pendingSubtotalMinor)}</dd>
              </div>
              <div>
                <dt>Rows</dt>
                <dd>{summary.rowCount}</dd>
              </div>
              <div>
                <dt>Other currency rows</dt>
                <dd>{summary.otherCurrencyRowCount}</dd>
              </div>
            </dl>
          </section>

          <section className="close-column close-had" aria-labelledby="close-had-title">
            <p className="eyebrow">What you had</p>
            <h2 id="close-had-title">{record ? "Position at close" : "Position now"}</h2>
            <div className="close-position">
              <div className="close-position-main">
                <span>Net position</span>
                <strong
                  className={
                    position.netPositionMinor !== null && position.netPositionMinor < 0
                      ? "is-negative"
                      : undefined
                  }
                >
                  {position.netPositionMinor === null
                    ? "Not reported"
                    : formatSignedMoney(position.netPositionMinor)}
                </strong>
              </div>
              <div className="close-position-split">
                <div>
                  <span>Cash</span>
                  <strong>{positionText(position.cashMinor)}</strong>
                </div>
                <div>
                  <span>Card debt</span>
                  <strong>{positionText(position.cardDebtMinor)}</strong>
                </div>
              </div>
              <p className="fine-print">{positionNote}</p>
              {balanceMissing && record ? (
                <p className="fine-print">
                  Some cards did not report a balance at close; the recorded figures include only
                  what was known.
                </p>
              ) : null}
            </div>
          </section>

          <section className="close-column close-remember" aria-labelledby="close-remember-title">
            <p className="eyebrow">What to remember</p>
            <h2 id="close-remember-title">The margin</h2>
            {topCategory ? (
              <div className="close-top-category">
                <span>Top category</span>
                <strong>{topCategory.key}</strong>
                <span className="fine-print">
                  {formatMoney(topCategory.grossMinor)} · {topCategory.share}% of gross spending
                </span>
              </div>
            ) : (
              <p className="fine-print">No posted spending in {monthLabel(dashboard.month)}.</p>
            )}
            <label className="close-note">
              <span className="field-label">Margin note</span>
              <textarea
                value={note}
                onChange={(event) => {
                  setNote(event.target.value);
                  setMessage(null);
                }}
                maxLength={280}
                rows={4}
                disabled={noteDisabled}
                aria-label="Margin note"
                placeholder={
                  canClose || record
                    ? "One line you want to remember about this month."
                    : "Available when the month ends."
                }
              />
              <span className="fine-print">
                {note.length}/280 · Stored inside the encrypted ledger. Nothing is shared.
              </span>
            </label>
            {record ? (
              <Button
                variant="secondary"
                className="btn-small"
                onClick={() => void saveNote()}
                disabled={busy !== null || note.trim() === (record.note ?? "")}
              >
                {busy === "note" ? "Saving…" : "Save note"}
              </Button>
            ) : canClose ? (
              <p className="fine-print">This note is saved when you close the month.</p>
            ) : null}
          </section>
        </div>

        <footer className="close-foot">
          <span>
            {monthLabel(dashboard.month)} · {summary.rowCount} row
            {summary.rowCount === 1 ? "" : "s"} · {summary.eligibleCount} eligible
          </span>
          <span>Nothing was sent. The ledger stays editable.</span>
        </footer>
      </div>
    </section>
  );
}

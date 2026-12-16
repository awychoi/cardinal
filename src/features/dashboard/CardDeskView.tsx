import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import {
  accountTypeLabel,
  command,
  isDepositoryAccount,
  type AccountCard,
  type AccountPayload,
  type Dashboard,
} from "../../lib/bridge";
import { friendlyError } from "../../lib/bridge/errors";
import { currencyExponent, parseCurrencyAmount } from "../../lib/money";
import { connectionLabel, formatDateOnly, formatMoney } from "../../lib/formatting";
import { issuerVariables } from "../../theme/tokens";
import type { Theme } from "../../theme/schema";
import { Button } from "../../components/Button";
import {
  buildDueRunway,
  cycleElapsedPercent,
  nextCardDue,
  type CardDueInfo,
  type CardDueRunway,
} from "./cardDeskModel";
import "./cardDesk.css";

interface CardCycleRow {
  accountId: string;
  currency: string;
  statementIssueDate: string | null;
  nextClosingDate: string | null;
  spendSinceStatementMinor: number | null;
  rowCount: number;
}

type StatusTone = "ok" | "warn" | "fail" | "info";

function connectionTone(account: AccountCard): StatusTone {
  if (account.sourceKind === "manual") return "info";
  if (account.connectionStatus === "healthy") return "ok";
  if (account.connectionStatus === "error") return "fail";
  return "warn";
}

function decimalInput(minor: number, currency: string): string {
  const exponent = currencyExponent(currency) ?? 2;
  if (exponent === 0) return String(minor);
  const sign = minor < 0 ? "-" : "";
  const digits = String(Math.abs(minor)).padStart(exponent + 1, "0");
  return `${sign}${digits.slice(0, -exponent)}.${digits.slice(-exponent)}`;
}

function payloadForBalance(account: AccountCard, parsedMinor: number): AccountPayload {
  return {
    issuer: account.issuer,
    displayName: account.displayName,
    lastFour: account.lastFour,
    accountType: account.accountType as AccountPayload["accountType"],
    currency: account.currency,
    creditLimit:
      account.creditLimitMinor === null
        ? null
        : decimalInput(account.creditLimitMinor, account.currency),
    currentBalance: decimalInput(parsedMinor, account.currency),
    includeInOverview: account.included,
  };
}

function dueLabel(due: CardDueInfo | null): string {
  if (!due) return "No due date reported";
  const date = formatDateOnly(due.dueDate);
  return due.dateKind === "estimated" ? `Est. ${date}` : date;
}

function dueDistance(due: CardDueInfo | null): string {
  if (!due) return "No date";
  if (due.daysAway === 0) return "Due today";
  if (due.daysAway === 1) return "Due tomorrow";
  return `In ${due.daysAway} days`;
}

function statusPill(account: AccountCard) {
  return (
    <span className={`status-pill status-${connectionTone(account)}`}>
      <span className="status-dot" aria-hidden="true" />
      {connectionLabel(account.connectionStatus, account.sourceKind)}
    </span>
  );
}

function Runway({
  runway,
  selectedId,
  onSelect,
}: {
  runway: CardDueRunway;
  selectedId: string | null;
  onSelect: (accountId: string) => void;
}) {
  const markers = useMemo(() => {
    const map = new Map<number, CardDueRunway["entries"][number]>();
    for (const entry of runway.entries) map.set(entry.daysAway, entry);
    return map;
  }, [runway.entries]);

  const cashAfter =
    runway.cashAfterKnownMinor === null ? "—" : formatMoney(runway.cashAfterKnownMinor);
  const notes: string[] = [];
  if (runway.unknownIncludedUsdCount > 0) {
    notes.push(
      `${runway.unknownIncludedUsdCount} USD amount${
        runway.unknownIncludedUsdCount === 1 ? "" : "s"
      } not reported`,
    );
  }
  if (runway.otherCurrencyEntryCount > 0) {
    notes.push(
      `${runway.otherCurrencyEntryCount} other-currency payment${
        runway.otherCurrencyEntryCount === 1 ? "" : "s"
      }`,
    );
  }
  if (runway.excludedEntryCount > 0) {
    notes.push(
      `${runway.excludedEntryCount} excluded card${runway.excludedEntryCount === 1 ? "" : "s"}`,
    );
  }
  if (runway.estimatedDateCount > 0) {
    notes.push(
      `${runway.estimatedDateCount} estimated date${runway.estimatedDateCount === 1 ? "" : "s"}`,
    );
  }

  return (
    <section className="desk-panel desk-runway" aria-labelledby="desk-runway-title">
      <header className="desk-panel-head">
        <div>
          <p className="eyebrow">Payments</p>
          <h2 id="desk-runway-title">Next 30 days</h2>
          <p className="fine-print">Card minimums only. Everyday spending is not projected.</p>
        </div>
        <div className="desk-runway-total">
          <span>Known minimums · USD</span>
          <strong>{formatMoney(runway.knownIncludedUsdMinor)}</strong>
          <span className="fine-print">as of {formatDateOnly(runway.asOfDate)}</span>
        </div>
      </header>

      <div className="desk-runway-summary">
        <div>
          <span>Cash after known minimums</span>
          <strong>{cashAfter}</strong>
          {runway.usdCashMissingCount > 0 ? (
            <span className="fine-print">Partial cash · {runway.usdCashMissingCount} missing</span>
          ) : null}
        </div>
        <ul className="desk-runway-notes" aria-label="Coverage notes">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
          {notes.length === 0 ? <li>All included USD payments have reported amounts.</li> : null}
        </ul>
      </div>

      <div className="desk-runway-strip" aria-hidden="true">
        {Array.from({ length: runway.windowDays }, (_, index) => {
          const due = markers.get(index);
          return (
            <span
              className={`desk-runway-day${index === 0 ? " is-today" : ""}${due ? " has-due" : ""}`}
              key={index}
              title={due ? due.displayName : undefined}
            >
              <span className="desk-runway-line" />
              {due ? (
                <span
                  className={`desk-runway-pin${
                    due.dateKind === "estimated" ? " is-estimated" : ""
                  }${due.amountMinor === null ? " is-unknown" : ""}`}
                />
              ) : null}
              {index === 0 || index === 14 || index === 29 ? (
                <span className="desk-runway-tick">{index === 0 ? "Today" : `+${index}d`}</span>
              ) : null}
            </span>
          );
        })}
      </div>

      {runway.entries.length > 0 ? (
        <ul className="desk-due-list" aria-label="Payments in the next 30 days">
          {runway.entries.map((entry) => (
            <li key={`${entry.accountId}-${entry.dueDate}`}>
              <button
                type="button"
                className={`desk-due-item${selectedId === entry.accountId ? " is-selected" : ""}`}
                onClick={() => onSelect(entry.accountId)}
                aria-pressed={selectedId === entry.accountId}
              >
                <span className="desk-due-date">
                  {formatDateOnly(entry.dueDate)}
                  {entry.dateKind === "estimated" ? <span className="desk-tag">Est.</span> : null}
                </span>
                <span className="desk-due-name">
                  {entry.displayName}
                  {entry.lastFour ? ` · •••• ${entry.lastFour}` : ""}
                </span>
                <span className="desk-due-meta">
                  {entry.currency !== "USD" ? (
                    <span className="desk-tag">{entry.currency}</span>
                  ) : null}
                  {!entry.included ? <span className="desk-tag">Excluded</span> : null}
                  <span className="desk-due-amount">
                    {entry.amountMinor === null
                      ? "Not reported"
                      : formatMoney(entry.amountMinor, entry.currency)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="chart-empty">No card payments due in the next 30 days.</p>
      )}
    </section>
  );
}

function CardFace({
  account,
  theme,
  selected,
  asOfDate,
  onSelect,
}: {
  account: AccountCard;
  theme: Theme;
  selected: boolean;
  asOfDate: string;
  onSelect: () => void;
}) {
  const faces = theme.options.cardArt === "faces";
  const due = nextCardDue(account, asOfDate);
  const balance =
    account.currentBalanceMinor === null
      ? "Not reported"
      : formatMoney(account.currentBalanceMinor, account.currency);
  const style = faces ? (issuerVariables(theme, account.issuer) as CSSProperties) : undefined;
  return (
    <button
      type="button"
      className={`desk-card${faces ? " desk-card-face" : " desk-card-tile"}${
        selected ? " is-selected" : ""
      }${account.balanceStale ? " is-stale" : ""}`}
      style={style}
      aria-pressed={selected}
      onClick={onSelect}
    >
      <span className="desk-card-top">
        <span className="desk-card-issuer">{account.issuer}</span>
        <span className="desk-card-last">•••• {account.lastFour ?? "----"}</span>
      </span>
      <span className="desk-card-name">{account.displayName}</span>
      <span className="desk-card-balance">{balance}</span>
      <span className="desk-card-foot">
        <span>{due ? `Due ${dueLabel(due)}` : "No due date"}</span>
        {account.currency !== "USD" ? <span>{account.currency}</span> : null}
      </span>
    </button>
  );
}

function CardDetail({
  account,
  theme,
  asOfDate,
  cycle,
  cyclesLoading,
  cyclesError,
  readOnly,
  balanceMessage,
  balanceError,
  editingBalance,
  balanceInput,
  balanceBusy,
  onOpenBalance,
  onCancelBalance,
  onBalanceInput,
  onSaveBalance,
  onOpenAccount,
}: {
  account: AccountCard;
  theme: Theme;
  asOfDate: string;
  cycle: CardCycleRow | null;
  cyclesLoading: boolean;
  cyclesError: string | null;
  readOnly: boolean;
  balanceMessage: string | null;
  balanceError: string | null;
  editingBalance: boolean;
  balanceInput: string;
  balanceBusy: boolean;
  onOpenBalance: () => void;
  onCancelBalance: () => void;
  onBalanceInput: (value: string) => void;
  onSaveBalance: (event: FormEvent) => void;
  onOpenAccount: () => void;
}) {
  const due = nextCardDue(account, asOfDate);
  const payment = account.payment;
  const faces = theme.options.cardArt === "faces";
  const limit = account.creditLimitMinor;
  const balance = account.currentBalanceMinor;
  const limitKnown = limit !== null && limit > 0;
  const used =
    limitKnown && balance !== null
      ? Math.min(100, Math.max(0, Math.round((balance / limit) * 100)))
      : null;
  const available =
    account.availableCreditMinor ??
    (limitKnown && balance !== null ? Math.max(limit - balance, 0) : null);
  const cyclePercent = cycleElapsedPercent(
    cycle?.statementIssueDate ?? null,
    cycle?.nextClosingDate ?? null,
    asOfDate,
  );
  const manual = account.sourceKind === "manual";

  return (
    <aside
      className={`desk-panel desk-detail${faces ? " desk-detail-face" : ""}`}
      id="desk-detail"
      aria-labelledby="desk-detail-title"
    >
      <header className="desk-detail-head">
        <div>
          <p className="eyebrow">{accountTypeLabel(account.accountType)}</p>
          <h2 id="desk-detail-title">{account.displayName}</h2>
          <p className="fine-print">
            {account.issuer}
            {account.lastFour ? ` · •••• ${account.lastFour}` : ""}
          </p>
        </div>
        {statusPill(account)}
      </header>

      <div className="desk-detail-balance">
        <span>Current balance</span>
        <strong>
          {balance === null ? "Not reported" : formatMoney(balance, account.currency)}
        </strong>
        <span className="fine-print">
          {account.balanceRetrievedAt
            ? `as of ${formatDateOnly(account.balanceRetrievedAt.slice(0, 10))}${
                account.balanceStale ? " · may be stale" : ""
              }`
            : "No balance snapshot"}
        </span>
      </div>

      {balanceMessage ? (
        <p className="inline-notice" role="status">
          {balanceMessage}
        </p>
      ) : null}

      {editingBalance ? (
        <form className="desk-balance-form" onSubmit={onSaveBalance}>
          <label>
            <span className="field-label">Current balance · {account.currency}</span>
            <input
              autoFocus
              value={balanceInput}
              onChange={(event) => onBalanceInput(event.target.value)}
              inputMode="decimal"
              aria-label="Current balance"
              aria-invalid={Boolean(balanceError)}
              placeholder="0.00"
            />
          </label>
          {balanceError ? (
            <p className="field-error" role="alert">
              {balanceError}
            </p>
          ) : null}
          <p className="fine-print">
            Records a manual balance snapshot for this card. Statement balance, minimum, and due
            date stay under Payment details.
          </p>
          <div className="button-row">
            <Button variant="primary" type="submit" disabled={balanceBusy}>
              {balanceBusy ? "Saving…" : "Save balance"}
            </Button>
            <Button variant="ghost" type="button" onClick={onCancelBalance} disabled={balanceBusy}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      <div className="desk-cycle">
        <div className="desk-cycle-head">
          <span>Statement cycle</span>
          <span className="fine-print">
            {cyclesLoading
              ? "Loading…"
              : cyclesError
                ? "Unavailable"
                : cycle?.statementIssueDate
                  ? `Since ${formatDateOnly(cycle.statementIssueDate)}`
                  : "No cycle reported"}
          </span>
        </div>
        {cyclePercent !== null && cycle ? (
          <>
            <div
              className="desk-cycle-track"
              role="img"
              aria-label={`Statement cycle from ${formatDateOnly(
                cycle.statementIssueDate ?? "",
              )} to ${formatDateOnly(cycle.nextClosingDate ?? "")}`}
            >
              <span className="desk-cycle-fill" style={{ width: `${cyclePercent}%` }} />
              <span className="desk-cycle-mark" style={{ left: `${cyclePercent}%` }} />
            </div>
            <div className="desk-cycle-ends" aria-hidden="true">
              <span>Opened {formatDateOnly(cycle.statementIssueDate ?? "")}</span>
              <span>Closes {formatDateOnly(cycle.nextClosingDate ?? "")}</span>
            </div>
          </>
        ) : (
          <p className="fine-print">
            This card does not report both a statement date and a closing date.
          </p>
        )}
      </div>

      <dl className="desk-facts">
        <div>
          <dt>Statement balance</dt>
          <dd>
            {payment.statementBalanceMinor === null
              ? "Not reported"
              : formatMoney(payment.statementBalanceMinor, account.currency)}
          </dd>
        </div>
        <div>
          <dt>Minimum due</dt>
          <dd>
            {due?.amountMinor == null
              ? "Not reported"
              : formatMoney(due.amountMinor, account.currency)}
          </dd>
        </div>
        <div>
          <dt>Next due</dt>
          <dd>
            {dueLabel(due)}
            {due ? <span className="fine-print"> · {dueDistance(due)}</span> : null}
          </dd>
        </div>
        <div>
          <dt>Closes</dt>
          <dd>
            {payment.nextClosingDate ? formatDateOnly(payment.nextClosingDate) : "Not reported"}
          </dd>
        </div>
        <div>
          <dt>Spent since statement</dt>
          <dd>
            {cyclesError
              ? "Unavailable"
              : cyclesLoading
                ? "Loading…"
                : cycle?.spendSinceStatementMinor == null
                  ? "Not reported"
                  : formatMoney(cycle.spendSinceStatementMinor, account.currency)}
          </dd>
        </div>
        <div>
          <dt>Available credit</dt>
          <dd>{available === null ? "Not reported" : formatMoney(available, account.currency)}</dd>
        </div>
      </dl>

      <div className="desk-util">
        <div className="desk-util-head">
          <span>Utilization</span>
          <span>
            {used === null
              ? "Not reported"
              : `${used}% of ${formatMoney(limit ?? 0, account.currency)}`}
          </span>
        </div>
        <span className="desk-util-track" aria-hidden="true">
          <span style={{ width: `${used ?? 0}%` }} />
        </span>
      </div>

      <div className="desk-detail-actions">
        <Button variant="primary" onClick={onOpenAccount}>
          View activity
        </Button>
        {manual && !readOnly && !editingBalance ? (
          <Button variant="ghost" onClick={onOpenBalance}>
            {balance === null ? "Add current balance" : "Update balance"}
          </Button>
        ) : null}
      </div>
      {!manual ? (
        <p className="fine-print">The bank connection owns this balance. It is not typed here.</p>
      ) : null}
      {readOnly ? <p className="fine-print">Demo cards are read-only.</p> : null}
    </aside>
  );
}

export function CardDeskView({
  dashboard,
  theme,
  readOnly = false,
  onAddAccount,
  onManageAccounts,
  onOpenAccount,
  onChanged,
}: {
  dashboard: Dashboard;
  theme: Theme;
  readOnly?: boolean;
  onAddAccount: () => void;
  onManageAccounts: () => void;
  onOpenAccount: (accountId: string) => void;
  onChanged: () => void;
}) {
  const asOfDate = dashboard.overview.upcoming.asOfDate;
  const cardAccounts = useMemo(
    () =>
      dashboard.overview.accounts.filter((account) => !isDepositoryAccount(account.accountType)),
    [dashboard.overview.accounts],
  );
  const runway = useMemo(() => buildDueRunway(dashboard), [dashboard]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [cycles, setCycles] = useState<CardCycleRow[] | null>(null);
  const [cyclesError, setCyclesError] = useState<string | null>(null);
  const [cyclesLoading, setCyclesLoading] = useState(false);
  const [editingBalance, setEditingBalance] = useState(false);
  const [balanceInput, setBalanceInput] = useState("");
  const [balanceBusy, setBalanceBusy] = useState(false);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [balanceMessage, setBalanceMessage] = useState<string | null>(null);

  const selected = useMemo(
    () => cardAccounts.find((account) => account.accountId === selectedId) ?? cardAccounts[0],
    [cardAccounts, selectedId],
  );
  const selectedCycle = cycles?.find((cycle) => cycle.accountId === selected?.accountId) ?? null;

  useEffect(() => {
    let cancelled = false;
    setCyclesLoading(true);
    setCyclesError(null);
    (async () => {
      try {
        const result = await command("card_cycles", {});
        if (!cancelled) setCycles(result.cycles);
      } catch (caught) {
        if (!cancelled) {
          setCycles(null);
          setCyclesError(friendlyError(caught));
        }
      } finally {
        if (!cancelled) setCyclesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dashboard]);

  useEffect(() => {
    setEditingBalance(false);
    setBalanceInput("");
    setBalanceError(null);
    setBalanceMessage(null);
  }, [selected?.accountId]);

  function selectCard(accountId: string) {
    const account = cardAccounts.find((item) => item.accountId === accountId);
    if (!account) return;
    setSelectedId(accountId);
    setAnnouncement(`Showing ${account.displayName}.`);
  }

  function openBalanceForm() {
    if (!selected) return;
    setBalanceError(null);
    setBalanceMessage(null);
    setBalanceInput(
      selected.currentBalanceMinor === null
        ? ""
        : decimalInput(selected.currentBalanceMinor, selected.currency),
    );
    setEditingBalance(true);
  }

  async function saveBalance(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    const parsed = parseCurrencyAmount(balanceInput, selected.currency);
    if (!parsed.ok) {
      setBalanceError(
        parsed.reason === "precision"
          ? `Use at most ${currencyExponent(selected.currency) ?? 2} decimal places.`
          : parsed.reason === "range"
            ? "Enter an amount within the allowed range."
            : parsed.reason === "empty"
              ? "Enter a current balance."
              : "Enter a valid amount, for example 1,234.56.",
      );
      return;
    }
    setBalanceBusy(true);
    setBalanceError(null);
    try {
      await command("account_update", {
        id: selected.accountId,
        account: payloadForBalance(selected, parsed.minor),
      });
      setEditingBalance(false);
      setBalanceMessage("Balance updated.");
      onChanged();
    } catch (caught) {
      setBalanceError(friendlyError(caught));
    } finally {
      setBalanceBusy(false);
    }
  }

  useEffect(() => {
    if (selectedId === null && cardAccounts[0]) setSelectedId(cardAccounts[0].accountId);
  }, [cardAccounts, selectedId]);

  return (
    <section className="dashboard card-desk" aria-labelledby="card-desk-title">
      <header className="page-heading card-desk-heading">
        <div>
          <p className="eyebrow">Cards</p>
          <h1 id="card-desk-title" tabIndex={-1}>
            Card desk
          </h1>
          <p className="muted">
            Statement cycles, due dates, and the cash left after known minimums.
          </p>
        </div>
        <div className="heading-actions">
          {readOnly ? (
            <p className="fine-print">Demo cards are read-only.</p>
          ) : (
            <Button variant="primary" onClick={onAddAccount}>
              Add account
            </Button>
          )}
          <Button variant="secondary" onClick={onManageAccounts}>
            Manage accounts
          </Button>
        </div>
      </header>

      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>

      {cardAccounts.length === 0 ? (
        <div className="account-empty-card">
          <div>
            <strong>No cards yet.</strong>
            <p>Add a card to see its statement cycle, due date, and minimum due in one place.</p>
          </div>
          {readOnly ? null : (
            <Button variant="secondary" onClick={onAddAccount}>
              Add a card
            </Button>
          )}
        </div>
      ) : (
        <>
          <Runway runway={runway} selectedId={selected?.accountId ?? null} onSelect={selectCard} />
          <div className="desk-workspace">
            <section className="desk-wallet" aria-labelledby="desk-wallet-title">
              <div className="desk-wallet-head">
                <div>
                  <p className="eyebrow">Cards</p>
                  <h2 id="desk-wallet-title">Wallet</h2>
                </div>
                <span className="fine-print">
                  {cardAccounts.length} card{cardAccounts.length === 1 ? "" : "s"} · choose one to
                  read its statement desk
                </span>
              </div>
              <div className="desk-wallet-grid">
                {cardAccounts.map((account) => (
                  <CardFace
                    key={account.accountId}
                    account={account}
                    theme={theme}
                    selected={account.accountId === selected?.accountId}
                    asOfDate={asOfDate}
                    onSelect={() => selectCard(account.accountId)}
                  />
                ))}
              </div>
            </section>
            {selected ? (
              <CardDetail
                account={selected}
                theme={theme}
                asOfDate={asOfDate}
                cycle={selectedCycle}
                cyclesLoading={cyclesLoading}
                cyclesError={cyclesError}
                readOnly={readOnly}
                balanceMessage={balanceMessage}
                balanceError={balanceError}
                editingBalance={editingBalance}
                balanceInput={balanceInput}
                balanceBusy={balanceBusy}
                onOpenBalance={openBalanceForm}
                onCancelBalance={() => {
                  setEditingBalance(false);
                  setBalanceError(null);
                }}
                onBalanceInput={setBalanceInput}
                onSaveBalance={(event) => void saveBalance(event)}
                onOpenAccount={() => onOpenAccount(selected.accountId)}
              />
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}

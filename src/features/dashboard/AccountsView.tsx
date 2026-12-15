import type { CSSProperties } from "react";
import {
  accountTypeLabel,
  isDepositoryAccount,
  type AccountCard,
  type Dashboard,
} from "../../lib/bridge";
import {
  connectionLabel,
  formatDateOnly,
  formatMoney,
  formatSignedMoney,
} from "../../lib/formatting";
import { issuerVariables } from "../../theme/tokens";
import type { Theme } from "../../theme/schema";
import { AccountKindIcon } from "../../components/AccountKindIcon";
import { Button } from "../../components/Button";
import { dueText } from "./cardsPresentation";
import { buildWealthModel, totalReported } from "./wealthModel";
import "./accounts.css";

type CardStatus = "ok" | "warn" | "fail" | "info";

function statusFor(account: AccountCard): CardStatus {
  if (account.sourceKind === "manual") return "info";
  if (account.connectionStatus === "healthy") return "ok";
  if (account.connectionStatus === "error") return "fail";
  return "warn";
}

function statusClass(status: CardStatus): string {
  return `status-pill status-${status === "ok" ? "ok" : status === "fail" ? "fail" : status === "info" ? "info" : "warn"}`;
}

function balanceText(account: AccountCard): string {
  return account.currentBalanceMinor === null
    ? "Not reported"
    : formatMoney(account.currentBalanceMinor, account.currency);
}

function balanceAsOf(account: AccountCard): string {
  if (account.currentBalanceMinor === null) return "No balance snapshot · not reported";
  return `as of ${
    account.balanceRetrievedAt ? formatDateOnly(account.balanceRetrievedAt.slice(0, 10)) : "unknown"
  }${account.balanceStale ? " · stale" : ""}`;
}

/** Concise AT context for a bank tile, parallel to its visible numbers. */
function inclusionLabel(account: AccountCard): string {
  if (account.currency !== "USD") {
    return account.included
      ? "Other currency, outside USD totals"
      : "Other currency, excluded from USD totals";
  }
  return account.included ? "Included in totals" : "Excluded from totals";
}

function bankTileDescription(account: AccountCard, spend: number): string {
  const parts = [
    account.currentBalanceMinor === null
      ? "Balance not reported"
      : `${balanceText(account)} current balance reported, ${balanceAsOf(account)}`,
    `${formatMoney(spend, account.currency)} net spent this month`,
    connectionLabel(account.connectionStatus, account.sourceKind),
    inclusionLabel(account),
  ];
  return `${parts.join(". ")}.`;
}

/** Concise AT context for a card tile, parallel to its visible numbers. */
function cardTileDescription(account: AccountCard, spend: number): string {
  const parts = [
    account.currentBalanceMinor === null
      ? "Balance not reported"
      : `${balanceText(account)} current balance reported${
          account.balanceStale ? ", may be stale" : ""
        }`,
    `${formatMoney(spend, account.currency)} net spent this month`,
    dueText(account, true),
    connectionLabel(account.connectionStatus, account.sourceKind),
    inclusionLabel(account),
  ];
  return `${parts.join(". ")}.`;
}

/** A single compact row for the full details disclosure. */
function DetailRows({
  accounts,
  kind,
  spendFor,
  headingId,
}: {
  accounts: AccountCard[];
  kind: "cash" | "card";
  spendFor: (account: AccountCard) => number;
  headingId: string;
}) {
  return (
    <table className="detail-table" aria-labelledby={headingId}>
      <caption className="sr-only">
        {kind === "cash" ? "Cash accounts detail" : "Card accounts detail"}
      </caption>
      <thead>
        <tr>
          <th scope="col">{kind === "cash" ? "Account" : "Card"}</th>
          <th scope="col">Net spend</th>
          <th scope="col">Current balance</th>
          <th scope="col">As of</th>
          <th scope="col">Source</th>
          <th scope="col">{kind === "cash" ? "Type" : "Next due"}</th>
        </tr>
      </thead>
      <tbody>
        {accounts.map((account) => (
          <tr key={account.accountId}>
            <th scope="row" className="detail-card">
              {account.displayName}
              <span className="fine-print"> · •••• {account.lastFour ?? "----"}</span>
            </th>
            <td>{formatMoney(spendFor(account), account.currency)}</td>
            <td>{balanceText(account)}</td>
            <td>
              {account.balanceRetrievedAt
                ? formatDateOnly(account.balanceRetrievedAt.slice(0, 10))
                : "Unknown"}
              {account.balanceStale ? " · stale" : ""}
            </td>
            <td>{connectionLabel(account.connectionStatus, account.sourceKind)}</td>
            <td>{kind === "cash" ? accountTypeLabel(account.accountType) : dueText(account)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AccountsView({
  dashboard,
  theme,
  readOnly = false,
  onFilterAccount,
  onAddAccount,
}: {
  dashboard: Dashboard;
  theme: Theme;
  /** Demo ledgers are read-only, so add-account buttons are hidden. */
  readOnly?: boolean;
  onFilterAccount: (accountId: string) => void;
  onAddAccount: () => void;
}) {
  const accounts = dashboard.overview.accounts;
  const cashAccounts = accounts.filter((account) => isDepositoryAccount(account.accountType));
  const cardAccounts = accounts.filter((account) => !isDepositoryAccount(account.accountType));
  const { balances } = dashboard.overview;
  const model = buildWealthModel(dashboard, null);
  const usdPosition = model.usdScope === "usd";
  const cashScope = model.cashScope;
  const cardScope = model.cardScope;
  const excludedCashCount = cashAccounts.filter((account) => !account.included).length;
  const excludedCardCount = cardAccounts.filter((account) => !account.included).length;
  const nonUsdCashCount = cashAccounts.filter(
    (account) => account.included && account.currency !== "USD",
  ).length;
  const nonUsdCardCount = cardAccounts.filter(
    (account) => account.included && account.currency !== "USD",
  ).length;
  const sideCountable = (status: typeof model.cashStatus, scope: typeof model.cashScope): boolean =>
    usdPosition &&
    totalReported(status) &&
    scope !== "all_excluded" &&
    scope !== "other_currency_only";
  const cashCountable = sideCountable(model.cashStatus, cashScope);
  const cardCountable = sideCountable(model.cardStatus, cardScope);
  // An empty side usually means $0.00. When every account on that side is
  // excluded or in another currency, show "—" instead so it is not read as a
  // USD zero that was counted.
  const cashDisplay = cashCountable ? formatMoney(balances.cashKnownTotalMinor) : "—";
  const cardDisplay = cardCountable ? formatMoney(balances.cardKnownTotalMinor) : "—";
  const excludedSuffix = (count: number) => (count > 0 ? ` · ${count} not in totals` : "");
  const otherCurrencySuffix = (count: number) =>
    count > 0 ? ` · ${count} other currenc${count === 1 ? "y" : "ies"}` : "";
  const cashNote =
    cashScope === "all_excluded"
      ? `${excludedCashCount} account${excludedCashCount === 1 ? "" : "s"} · not in totals`
      : cashScope === "other_currency_only"
        ? `${nonUsdCashCount} account${nonUsdCashCount === 1 ? "" : "s"} · outside USD totals`
        : model.cashStatus === "not_reported"
          ? `${model.usdCashCount} USD account${model.usdCashCount === 1 ? "" : "s"} · Not reported`
          : cashScope === "empty"
            ? "No cash accounts yet"
            : `${model.usdCashCount} USD account${model.usdCashCount === 1 ? "" : "s"} · ${
                model.cashStatus === "complete"
                  ? "all reported"
                  : `${model.usdCashReportedCount} of ${model.usdCashCount} reported`
              }${excludedSuffix(excludedCashCount)}${otherCurrencySuffix(nonUsdCashCount)}`;
  const cardNote =
    cardScope === "all_excluded"
      ? `${excludedCardCount} account${excludedCardCount === 1 ? "" : "s"} · not in totals`
      : cardScope === "other_currency_only"
        ? `${nonUsdCardCount} account${nonUsdCardCount === 1 ? "" : "s"} · outside USD totals`
        : model.cardStatus === "not_reported"
          ? `${model.usdCardCount} card${model.usdCardCount === 1 ? "" : "s"} tracked · Not reported`
          : cardScope === "empty"
            ? "No cards tracked"
            : `${model.usdCardCount} USD card${model.usdCardCount === 1 ? "" : "s"} · ${
                model.cardStatus === "complete"
                  ? "all reported"
                  : `${model.usdCardReportedCount} of ${model.usdCardCount} reported`
              }${excludedSuffix(excludedCardCount)}${otherCurrencySuffix(nonUsdCardCount)}`;
  const netDisplay =
    model.netStatus === "not_reported" || model.netStatus === "empty" || !usdPosition
      ? "—"
      : formatSignedMoney(balances.netPositionMinor);
  const usdAccountCount = model.usdCashCount + model.usdCardCount;
  const netNote =
    model.usdScope === "all_excluded"
      ? "All accounts are excluded from totals"
      : model.usdScope === "other_currency_only"
        ? "Only other-currency accounts"
        : model.netStatus === "complete"
          ? `Complete · all ${usdAccountCount} balance${usdAccountCount === 1 ? "" : "s"} reported`
          : model.netStatus === "partial"
            ? `Partial · ${model.usdMissingBalances} of ${usdAccountCount} balances not reported`
            : model.netStatus === "empty"
              ? "No USD accounts in totals"
              : `Not reported · ${usdAccountCount} of ${usdAccountCount} balances missing`;
  const faces = theme.options.cardArt === "faces";
  const spendByAccount = new Map<string, number>(
    dashboard.accountSpend.map(
      (row) => [`${row.accountId}|${row.currency}`, row.netMinor] as const,
    ),
  );
  // No eligible row for this account this month is a known $0.00, not an
  // unknown amount. Missing balances stay unknown separately.
  const spendFor = (account: AccountCard): number =>
    spendByAccount.get(`${account.accountId}|${account.currency}`) ?? 0;

  if (accounts.length === 0) {
    return (
      <section className="dashboard accounts-view" aria-labelledby="accounts-title">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Balance sheet</p>
            <h1 id="accounts-title">Accounts</h1>
            <p className="muted">Bank accounts and credit cards.</p>
          </div>
        </header>
        <div className="accounts-empty">
          <h2>No accounts yet.</h2>
          <p className="muted">
            Add a bank account to track cash, or a card to track what you borrow.
          </p>
          {readOnly ? (
            <p className="fine-print">Demo accounts are read-only.</p>
          ) : (
            <Button variant="primary" onClick={onAddAccount}>
              Add account
            </Button>
          )}
        </div>
      </section>
    );
  }

  const net = balances.netPositionMinor;
  const cashShare = model.cashShare;

  return (
    <section className="dashboard accounts-view" aria-labelledby="accounts-title">
      <header className="page-heading accounts-heading">
        <div>
          <p className="eyebrow">Balance sheet</p>
          <h1 id="accounts-title">Accounts</h1>
          <p className="muted">
            Cash, cards, and this month&apos;s spending. Net spending after refunds is shown next to
            each account.
          </p>
        </div>
        <div className="heading-actions">
          {readOnly ? (
            <p className="fine-print accounts-readonly-note">Demo accounts are read-only.</p>
          ) : (
            <Button variant="primary" onClick={onAddAccount}>
              Add account
            </Button>
          )}
        </div>
      </header>

      <section className="sheet-summary" aria-label="Balance sheet summary">
        <div className="sheet-side sheet-side-cash">
          <span className="sheet-side-label">
            <AccountKindIcon kind="cash" /> Cash · USD
          </span>
          <strong className={`sheet-side-value${cashDisplay === "—" ? " is-unknown" : ""}`}>
            {cashDisplay}
            {cashDisplay === "—" ? (
              <span className="sr-only"> Not counted in USD totals</span>
            ) : null}
          </strong>
          <span className="sheet-side-note">{cashNote}</span>
        </div>

        <div className="sheet-net">
          <span className="eyebrow">Net position</span>
          <strong
            className={`sheet-net-value${net < 0 && netDisplay !== "—" ? " is-negative" : ""}${
              netDisplay === "—" ? " is-unknown" : ""
            }`}
          >
            {netDisplay}
            {netDisplay === "—" ? (
              <span className="sr-only"> Not counted in USD totals</span>
            ) : null}
          </strong>
          {cashShare !== null &&
          usdPosition &&
          balances.cashKnownTotalMinor + balances.cardKnownTotalMinor > 0 ? (
            <div
              className="sheet-net-bar"
              role="img"
              title={model.netStatus === "partial" ? "Share of known balances" : undefined}
              aria-label={`Cash ${cashDisplay} and card balances ${cardDisplay}${
                model.netStatus === "partial" ? ", share of known balances" : ""
              }`}
            >
              <span style={{ width: `${cashShare}%` }} />
              <span style={{ width: `${100 - cashShare}%` }} />
            </div>
          ) : null}
          <span className="sheet-side-note">{netNote}</span>
        </div>

        <div className="sheet-side sheet-side-debt">
          <span className="sheet-side-label">
            <AccountKindIcon kind="card" /> Card balances · USD
          </span>
          <strong className={`sheet-side-value${cardDisplay === "—" ? " is-unknown" : ""}`}>
            {cardDisplay}
            {cardDisplay === "—" ? (
              <span className="sr-only"> Not counted in USD totals</span>
            ) : null}
          </strong>
          <span className="sheet-side-note">{cardNote}</span>
        </div>
      </section>

      <section className="account-group" aria-labelledby="bank-accounts-title">
        <header className="account-group-head">
          <div>
            <p className="eyebrow">Cash</p>
            <h2 id="bank-accounts-title" className="account-group-title">
              Bank accounts
            </h2>
            <p className="fine-print">USD total · other currencies stay separate</p>
          </div>
          <strong className={`account-group-total${cashDisplay === "—" ? " is-unknown" : ""}`}>
            {cashDisplay}
            {cashDisplay === "—" ? (
              <span className="sr-only"> Not counted in USD totals</span>
            ) : null}
          </strong>
        </header>

        {cashAccounts.length > 0 ? (
          <div className="bank-grid">
            {cashAccounts.map((account) => {
              const spend = spendFor(account);
              return (
                <button
                  type="button"
                  key={account.accountId}
                  className="bank-card"
                  onClick={() => onFilterAccount(account.accountId)}
                  aria-label={`Filter transactions to ${account.displayName}`}
                  aria-describedby={`bank-account-desc-${account.accountId}`}
                >
                  <span className="bank-card-top">
                    <span className="bank-kind">
                      <AccountKindIcon kind="cash" />
                      {accountTypeLabel(account.accountType)}
                    </span>
                    <span className={statusClass(statusFor(account))}>
                      <span className="status-dot" aria-hidden="true" />
                      {connectionLabel(account.connectionStatus, account.sourceKind)}
                    </span>
                  </span>
                  <span className="bank-card-name">{account.displayName}</span>
                  <span className="bank-card-mask">
                    {account.issuer}
                    {account.lastFour ? ` · •••• ${account.lastFour}` : ""}
                  </span>
                  <span
                    className={`bank-card-balance${
                      account.currentBalanceMinor === null ? " is-unknown" : ""
                    }`}
                  >
                    {balanceText(account)}
                  </span>
                  <span className="bank-card-asof">{balanceAsOf(account)}</span>
                  <span className="bank-card-rule" aria-hidden="true" />
                  <span className="bank-card-stats">
                    <span>
                      <small>Net spent this month</small>
                      {formatMoney(spend, account.currency)}
                    </span>
                    <span>
                      <small>
                        {account.currency !== "USD"
                          ? "Outside USD totals"
                          : account.included
                            ? "In USD totals"
                            : "Not in totals"}
                      </small>
                      {account.currency !== "USD"
                        ? `${account.currency} · separate`
                        : account.included
                          ? "Yes"
                          : "Excluded"}
                    </span>
                  </span>
                  <span className="bank-card-note">
                    Cash, not an amount due. Transfers, payments, and income are excluded from
                    spending.
                  </span>
                  <span className="bank-card-cta">View activity →</span>
                  <span className="sr-only" id={`bank-account-desc-${account.accountId}`}>
                    {bankTileDescription(account, spend)}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="account-empty-card">
            <div>
              <strong>No bank accounts yet.</strong>
              <p>Add a checking or savings account to include cash in your totals.</p>
            </div>
            {readOnly ? null : (
              <Button variant="secondary" onClick={onAddAccount}>
                Add a bank account
              </Button>
            )}
          </div>
        )}

        <p className="fine-print account-group-note">
          Bank balances are cash. USD totals use USD accounts only; other currencies stay separate.
          A missing balance is unknown, never $0.00. Debit purchases count toward the month&apos;s
          spending; transfers, card payments, and income do not.
        </p>
      </section>

      <section className="account-group" aria-labelledby="credit-accounts-title">
        <header className="account-group-head">
          <div>
            <p className="eyebrow">Credit</p>
            <h2 id="credit-accounts-title" className="account-group-title">
              Credit cards
            </h2>
            <p className="fine-print">USD total · other currencies stay separate</p>
          </div>
          <strong className={`account-group-total${cardDisplay === "—" ? " is-unknown" : ""}`}>
            {cardDisplay}
            {cardDisplay === "—" ? (
              <span className="sr-only"> Not counted in USD totals</span>
            ) : null}
          </strong>
        </header>

        {cardAccounts.length > 0 ? (
          <div
            className={`card-accounts${faces ? " card-accounts-faces" : " card-accounts-tiles"}`}
          >
            {cardAccounts.map((account) => {
              const spend = spendFor(account);
              const limit = account.creditLimitMinor;
              const balance = account.currentBalanceMinor;
              const limitKnown = limit !== null && limit > 0;
              const used =
                limitKnown && balance !== null
                  ? Math.min(100, Math.max(0, Math.round((balance / limit) * 100)))
                  : null;
              // Provider-reported available credit wins; otherwise derive it
              // from the same reported limit and balance used above.
              const available =
                account.availableCreditMinor ??
                (limitKnown && balance !== null ? Math.max(limit - balance, 0) : null);
              return (
                <button
                  type="button"
                  key={account.accountId}
                  className="card-account"
                  style={issuerVariables(theme, account.issuer) as CSSProperties}
                  onClick={() => onFilterAccount(account.accountId)}
                  aria-label={`Filter transactions to ${account.displayName}`}
                  aria-describedby={`card-account-desc-${account.accountId}`}
                >
                  <span className="card-account-chip" aria-hidden="true">
                    <span className="card-account-chip-mark" />
                    <span className="card-account-chip-issuer">{account.issuer}</span>
                    <span className="card-account-chip-last">
                      •••• {account.lastFour ?? "----"}
                    </span>
                  </span>
                  <span className="card-account-body">
                    <span className="card-account-head">
                      <span>
                        <span className="card-account-name" title={account.displayName}>
                          {account.displayName}
                        </span>
                        <span className="card-account-issuer">
                          {account.issuer}
                          {account.lastFour ? ` · •••• ${account.lastFour}` : ""}
                        </span>
                      </span>
                      <span className={statusClass(statusFor(account))}>
                        <span className="status-dot" aria-hidden="true" />
                        {connectionLabel(account.connectionStatus, account.sourceKind)}
                      </span>
                    </span>

                    <span className="card-account-balance-row">
                      <span>
                        <small>Current balance</small>
                        <strong className={balance === null ? "is-unknown" : undefined}>
                          {balanceText(account)}
                        </strong>
                      </span>
                      <span>
                        <small>Net spent this month</small>
                        <strong>{formatMoney(spend, account.currency)}</strong>
                      </span>
                    </span>

                    <span className="card-account-util">
                      <span className="card-account-util-head">
                        <small>
                          {used === null
                            ? limitKnown
                              ? `${formatMoney(limit ?? 0, account.currency)} limit · balance not reported`
                              : "Limit not reported"
                            : `${used}% of ${formatMoney(limit ?? 0, account.currency)} limit`}
                        </small>
                        {available !== null ? (
                          <small>{formatMoney(available, account.currency)} available</small>
                        ) : null}
                      </span>
                      <span className="card-account-track" aria-hidden="true">
                        <span style={{ width: `${used ?? 0}%` }} />
                      </span>
                    </span>

                    <span className="card-account-foot">
                      <span>{dueText(account, true)}</span>
                      {!account.included ? (
                        <span className="fine-print card-excluded">
                          Not in totals
                          {account.currency !== "USD" ? ` · ${account.currency}` : ""}
                        </span>
                      ) : account.currency !== "USD" ? (
                        <span className="fine-print card-excluded">
                          {account.currency} · outside USD totals
                        </span>
                      ) : null}
                      {account.payment.dueSource === "manual" ? (
                        <span className="fine-print card-manual-source">
                          Due source: manual
                          {account.payment.manualExpired ? " · expired" : ""}
                        </span>
                      ) : (
                        <span
                          className={account.balanceStale ? "fine-print card-stale" : "fine-print"}
                        >
                          {account.balanceStale ? "Balance may be stale" : balanceAsOf(account)}
                        </span>
                      )}
                    </span>
                    <span className="sr-only" id={`card-account-desc-${account.accountId}`}>
                      {cardTileDescription(account, spend)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="account-empty-card">
            <div>
              <strong>No cards tracked.</strong>
              <p>Add one to track what you owe.</p>
            </div>
            {readOnly ? null : (
              <Button variant="secondary" onClick={onAddAccount}>
                Add a card
              </Button>
            )}
          </div>
        )}
        <p className="fine-print account-group-note">
          USD totals use USD cards only; other currencies and excluded cards stay separate. A
          statement balance is not the remaining amount due. Missing values are never shown as
          $0.00. A due date that has already passed is rolled forward a month and marked{" "}
          <strong>Est.</strong> — its reported minimum belongs to the earlier cycle, so it is not
          carried over.
        </p>
      </section>

      <details className="account-details">
        <summary>
          <span>
            <span className="eyebrow">All accounts</span>
            <strong>Full account table</strong>
          </span>
          <span className="account-details-open">Open tables</span>
          <span className="account-details-close">Close</span>
        </summary>
        <div className="account-details-body">
          <div className="table-wrap">
            <h3 id="cash-details-title">Cash accounts</h3>
            <DetailRows
              accounts={cashAccounts}
              kind="cash"
              spendFor={spendFor}
              headingId="cash-details-title"
            />
          </div>
          <div className="table-wrap">
            <h3 id="card-details-title">Card accounts</h3>
            <DetailRows
              accounts={cardAccounts}
              kind="card"
              spendFor={spendFor}
              headingId="card-details-title"
            />
          </div>
        </div>
      </details>
    </section>
  );
}

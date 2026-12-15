import { AccountKindIcon } from "../../../components/AccountKindIcon";
import { isDepositoryAccount, type AccountCard } from "../../../lib/bridge";
import { connectionLabel, formatDateShort, formatMoney } from "../../../lib/formatting";
import type { OverviewCardViewProps, UpcomingEntry } from "./types";
import { useFittedList } from "./useMeasuredHeight";

function accountTypeLabel(value: string): string {
  switch (value) {
    case "checking":
      return "checking";
    case "savings":
      return "savings";
    case "depository":
      return "bank account";
    case "credit_card":
      return "credit card";
    case "charge_card":
      return "charge card";
    case "line_of_credit":
      return "line of credit";
    default:
      return "account";
  }
}

/** A short AT description for a glance tile: the visible numbers and state,
 * never a paragraph. The button name stays "Open activity for …". */
function inclusionLabel(account: AccountCard): string {
  if (account.currency !== "USD") {
    return account.included
      ? "other currency, outside USD totals"
      : "other currency, excluded from USD totals";
  }
  return account.included ? "included in totals" : "excluded from totals";
}

function glanceDescription(account: AccountCard, due: UpcomingEntry | undefined): string {
  const parts = [
    account.currentBalanceMinor === null
      ? "Balance not reported"
      : `${formatMoney(account.currentBalanceMinor, account.currency)} balance reported${
          account.balanceStale ? ", may be stale" : ""
        }`,
  ];
  if (due) parts.push(`next payment ${formatDateShort(due.dueDate)}`);
  else if (!isDepositoryAccount(account.accountType)) parts.push("no due date reported");
  parts.push(connectionLabel(account.connectionStatus, account.sourceKind));
  parts.push(inclusionLabel(account));
  return `${parts.join(". ")}.`;
}

/**
 * Cash and card previews. Taller and wider cards show more accounts before
 * summarizing the rest behind "more"; the grouped balance totals stay on the
 * hero card so this one never repeats a total.
 */
export function AccountsCard({ context }: OverviewCardViewProps) {
  const { dashboard, readOnly, onAddAccount, onOpenAccounts, onOpenAccount } = context;
  const { overview } = dashboard;
  const allCashAccounts = overview.accounts.filter((account) =>
    isDepositoryAccount(account.accountType),
  );
  const allCardAccounts = overview.accounts.filter(
    (account) => !isDepositoryAccount(account.accountType),
  );
  const includedCashAccounts = allCashAccounts.filter((account) => account.included);
  const includedCardAccounts = allCardAccounts.filter((account) => account.included);
  const excludedCashCount = allCashAccounts.length - includedCashAccounts.length;
  const excludedCardCount = allCardAccounts.length - includedCardAccounts.length;
  const nonUsdCashCount = includedCashAccounts.filter(
    (account) => account.currency !== "USD",
  ).length;
  const nonUsdCardCount = includedCardAccounts.filter(
    (account) => account.currency !== "USD",
  ).length;
  const entries = [...overview.upcoming.entries].sort(
    (a, b) => a.dueDate.localeCompare(b.dueDate) || a.displayName.localeCompare(b.displayName),
  );
  const glanceCash = [...allCashAccounts].sort(
    (a, b) => (b.currentBalanceMinor ?? -1) - (a.currentBalanceMinor ?? -1),
  );
  const glanceCards = [...allCardAccounts].sort(
    (a, b) => (b.currentBalanceMinor ?? -1) - (a.currentBalanceMinor ?? -1),
  );
  // Each column's list is a flex box below its heading, so a measured row
  // capacity keeps both columns complete and lets "+N more" match exactly the
  // rows that were left out. The fallback keeps every row in layout-less tests.
  const [cashListRef, cashLimit] = useFittedList<HTMLUListElement>({
    count: glanceCash.length,
    fallbackListHeight: Number.POSITIVE_INFINITY,
    fallbackRowHeight: 46,
  });
  const [cardListRef, cardLimit] = useFittedList<HTMLUListElement>({
    count: glanceCards.length,
    fallbackListHeight: Number.POSITIVE_INFINITY,
    fallbackRowHeight: 46,
  });
  const cashPreview = glanceCash.slice(0, cashLimit);
  const cardPreview = glanceCards.slice(0, cardLimit);
  const hiddenCash = glanceCash.length - cashPreview.length;
  const hiddenCards = glanceCards.length - cardPreview.length;

  return (
    <section className="accounts-glance" aria-labelledby="glance-title">
      <header className="panel-head">
        <div>
          <h2 id="glance-title">Your accounts</h2>
        </div>
        <button type="button" className="link-button" onClick={onOpenAccounts}>
          View all accounts →
        </button>
      </header>

      <div className="glance-columns">
        <div className="glance-column">
          <div className="glance-column-head">
            <h3>
              <AccountKindIcon kind="cash" className="glance-kind-icon" />
              Cash
            </h3>
            <span>
              {glanceCash.length} account{glanceCash.length === 1 ? "" : "s"}
              {excludedCashCount > 0 ? ` · ${excludedCashCount} not in totals` : ""}
              {nonUsdCashCount > 0 ? ` · ${nonUsdCashCount} other currency` : ""}
            </span>
          </div>
          {glanceCash.length > 0 ? (
            <ul className="glance-list" ref={cashListRef}>
              {cashPreview.map((account) => (
                <li key={account.accountId}>
                  <button
                    type="button"
                    className="glance-account"
                    onClick={() => onOpenAccount?.(account.accountId)}
                    aria-label={`Open activity for ${account.displayName}`}
                    aria-describedby={`glance-cash-desc-${account.accountId}`}
                  >
                    <span className="glance-avatar glance-avatar-cash" aria-hidden="true">
                      <AccountKindIcon kind="cash" />
                    </span>
                    <span className="glance-copy">
                      <span className="glance-name">{account.displayName}</span>
                      <span className="glance-meta">
                        {accountTypeLabel(account.accountType)}
                        {account.lastFour ? ` · •••• ${account.lastFour}` : ""}
                      </span>
                    </span>
                    <span className="glance-money">
                      {account.currentBalanceMinor === null ? (
                        <span className="is-unknown">Not reported</span>
                      ) : (
                        formatMoney(account.currentBalanceMinor, account.currency)
                      )}
                      {account.balanceStale ? <small>stale</small> : null}
                      {!account.included ? (
                        <small>not in totals</small>
                      ) : account.currency !== "USD" ? (
                        <small>outside USD totals</small>
                      ) : null}
                    </span>
                    <span className="sr-only" id={`glance-cash-desc-${account.accountId}`}>
                      {glanceDescription(account, undefined)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="glance-empty">
              <p>No cash accounts yet.</p>
              {readOnly ? null : (
                <button type="button" className="link-button" onClick={onAddAccount}>
                  Add a bank account →
                </button>
              )}
            </div>
          )}
          {hiddenCash > 0 ? (
            <button type="button" className="glance-more" onClick={onOpenAccounts}>
              +{hiddenCash} more cash account{hiddenCash === 1 ? "" : "s"}
            </button>
          ) : null}
        </div>

        <div className="glance-column">
          <div className="glance-column-head">
            <h3>
              <AccountKindIcon kind="card" className="glance-kind-icon" />
              Cards
            </h3>
            <span>
              {glanceCards.length} account{glanceCards.length === 1 ? "" : "s"}
              {excludedCardCount > 0 ? ` · ${excludedCardCount} not in totals` : ""}
              {nonUsdCardCount > 0 ? ` · ${nonUsdCardCount} other currency` : ""}
            </span>
          </div>
          {glanceCards.length > 0 ? (
            <ul className="glance-list" ref={cardListRef}>
              {cardPreview.map((account) => {
                const due = entries.find((entry) => entry.accountId === account.accountId);
                return (
                  <li key={account.accountId}>
                    <button
                      type="button"
                      className="glance-account"
                      onClick={() => onOpenAccount?.(account.accountId)}
                      aria-label={`Open activity for ${account.displayName}`}
                      aria-describedby={`glance-card-desc-${account.accountId}`}
                    >
                      <span className="glance-avatar glance-avatar-card" aria-hidden="true">
                        <AccountKindIcon kind="card" />
                      </span>
                      <span className="glance-copy">
                        <span className="glance-name">{account.displayName}</span>
                        <span className="glance-meta">
                          {due
                            ? `Due ${formatDateShort(due.dueDate)}${
                                account.lastFour ? ` · •••• ${account.lastFour}` : ""
                              }`
                            : account.lastFour
                              ? `•••• ${account.lastFour}`
                              : "No due date"}
                        </span>
                      </span>
                      <span className="glance-money">
                        {account.currentBalanceMinor === null ? (
                          <span className="is-unknown">Not reported</span>
                        ) : (
                          formatMoney(account.currentBalanceMinor, account.currency)
                        )}
                        {account.balanceStale ? <small>stale</small> : null}
                        {!account.included ? (
                          <small>not in totals</small>
                        ) : account.currency !== "USD" ? (
                          <small>outside USD totals</small>
                        ) : null}
                      </span>
                      <span className="sr-only" id={`glance-card-desc-${account.accountId}`}>
                        {glanceDescription(account, due)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="glance-empty">
              <p>No cards tracked.</p>
              {readOnly ? null : (
                <button type="button" className="link-button" onClick={onAddAccount}>
                  Add a card →
                </button>
              )}
            </div>
          )}
          {hiddenCards > 0 ? (
            <button type="button" className="glance-more" onClick={onOpenAccounts}>
              +{hiddenCards} more card{hiddenCards === 1 ? "" : "s"}
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}

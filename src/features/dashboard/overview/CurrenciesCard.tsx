import { formatMoney } from "../../../lib/formatting";
import { estimatedCardBodyHeight } from "../overviewLayout";
import type { OverviewCardViewProps } from "./types";
import { useFittedList, useMeasuredContentHeight } from "./useMeasuredHeight";

/**
 * Other currencies held outside the USD totals. This card never sums them into
 * a USD figure; it lists each currency separately, as the overview footnote
 * always has. The list flexes under the header; the measured box decides how
 * many rows fit, and the footnote only returns when it has room.
 */
export function CurrenciesCard({ context, size }: OverviewCardViewProps) {
  const { dashboard } = context;
  const [rootRef, contentHeight] = useMeasuredContentHeight<HTMLElement>(
    estimatedCardBodyHeight(size.rows) - 40,
  );
  const others = dashboard.overview.balances.otherCurrency;
  const [listRef, capacity] = useFittedList<HTMLUListElement>({
    count: others.length,
    fallbackListHeight: Number.POSITIVE_INFINITY,
    fallbackRowHeight: 35,
  });
  const visible = others.slice(0, capacity);
  const hiddenCount = others.length - visible.length;
  const showNote = contentHeight >= 200;

  return (
    <section
      className="overview-panel wealth-panel currencies-card"
      aria-labelledby="currencies-title"
      ref={rootRef}
    >
      <header className="currencies-head">
        <div>
          <p className="eyebrow">Scope</p>
          <h2 id="currencies-title">Other currencies</h2>
        </div>
        <span className="fine-print">
          {others.length} currenc{others.length === 1 ? "y" : "ies"}
        </span>
      </header>
      {others.length === 0 ? (
        <p className="chart-empty">
          No other-currency balances are reported. USD totals include only USD accounts.
        </p>
      ) : (
        <ul className="currency-list" aria-label="Other-currency balances" ref={listRef}>
          {visible.map(([currency, value]) => (
            <li className="currency-row" key={currency}>
              <span className="currency-code">{currency}</span>
              <strong className="currency-value">{formatMoney(value, currency)}</strong>
              <span className="currency-note">separate from USD</span>
            </li>
          ))}
        </ul>
      )}
      {hiddenCount > 0 ? (
        <p className="fine-print">
          +{hiddenCount} more currenc{hiddenCount === 1 ? "y" : "ies"} — make this card taller.
        </p>
      ) : null}
      {showNote ? (
        <p className="fine-print currency-foot">
          Other currencies are shown separately and never summed with USD. Change an account’s
          currency or inclusion in Settings → Accounts.
        </p>
      ) : null}
    </section>
  );
}

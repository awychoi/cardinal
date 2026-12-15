import { formatMoney } from "../../../lib/formatting";
import { estimatedCardBodyHeight, heightRowCapacity } from "../overviewLayout";
import type { OverviewCardViewProps } from "./types";
import { useMeasuredHeight } from "./useMeasuredHeight";

/**
 * Other currencies held outside the USD totals. This card never sums them into
 * a USD figure; it lists each currency separately, as the overview footnote
 * always has.
 */
export function CurrenciesCard({ context, size }: OverviewCardViewProps) {
  const { dashboard } = context;
  const [rootRef, height] = useMeasuredHeight<HTMLElement>(estimatedCardBodyHeight(size.rows));
  const others = dashboard.overview.balances.otherCurrency;
  const capacity = heightRowCapacity(height, 100, 38, 1);
  const visible = others.slice(0, capacity);
  const hiddenCount = others.length - visible.length;
  const showNote = size.heightClass !== "short";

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
      {visible.length === 0 ? (
        <p className="chart-empty">
          No other-currency balances are reported. USD totals include only USD accounts.
        </p>
      ) : (
        <ul className="currency-list" aria-label="Other-currency balances">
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

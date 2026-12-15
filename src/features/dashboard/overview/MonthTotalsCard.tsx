import { formatMoney, monthLabel } from "../../../lib/formatting";
import type { OverviewCardViewProps } from "./types";

/**
 * Calendar-month arithmetic. A short card keeps the four amount totals and
 * drops the row counts and reconciliation note.
 */
export function MonthTotalsCard({ context, size }: OverviewCardViewProps) {
  const { dashboard } = context;
  const { summary } = dashboard;
  const short = size.heightClass === "short";
  const stats: Array<[string, string | number]> = [
    ["Purchases", formatMoney(summary.grossPurchasesMinor)],
    ["Refunds", formatMoney(summary.refundsMinor)],
    ["Fees & interest", formatMoney(summary.feesInterestMinor)],
    ["Pending", formatMoney(summary.pendingSubtotalMinor)],
    ["Eligible rows · USD", summary.eligibleCount],
    ["Pending rows · all currencies", summary.pendingCount],
    ["All rows · all currencies", summary.rowCount],
  ];
  const visibleStats = short ? stats.slice(0, 4) : stats;

  return (
    <section className="month-details wealth-panel" aria-labelledby="month-details-title">
      <div className="month-details-head">
        <div>
          <p className="eyebrow">Month totals</p>
          <h2 id="month-details-title">{monthLabel(dashboard.month)} totals</h2>
        </div>
        <span className="fine-print">Calendar month · {dashboard.currency}</span>
      </div>
      <dl className="month-details-stats">
        {visibleStats.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {!short ? (
        <p className="fine-print month-reconcile">
          {summary.reconciliation.exact
            ? "USD supplier and category totals reconcile exactly to eligible spending."
            : "USD supplier and category totals do not reconcile to eligible spending; review the ledger."}
        </p>
      ) : null}
    </section>
  );
}

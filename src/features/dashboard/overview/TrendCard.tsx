import { formatMoney, monthLabel } from "../../../lib/formatting";
import { TrendBars } from "../charts";
import { estimatedCardBodyHeight } from "../overviewLayout";
import type { OverviewCardViewProps } from "./types";
import { useMeasuredContentHeight } from "./useMeasuredHeight";

/**
 * Monthly net trend. Height changes the chart's drawing height and drops the
 * side totals on a short card; loading and error states are unchanged.
 */
export function TrendCard({ context, size, editing }: OverviewCardViewProps) {
  const { dashboard, theme, history, historyLoading, historyError, model } = context;
  const { summary } = dashboard;
  const variant = theme.options.overview.trend;
  const [rootRef, contentHeight] = useMeasuredContentHeight<HTMLElement>(
    estimatedCardBodyHeight(size.rows) - 40,
  );

  if (variant === "hidden") {
    return (
      <section
        className="overview-panel wealth-panel overview-trend overview-theme-hidden"
        aria-label="Spending trend"
        ref={rootRef}
      >
        <p className="eyebrow">Monthly trend</p>
        <p className="chart-empty">
          This theme hides the monthly trend chart. The card stays in your layout for other themes.
        </p>
        {editing ? (
          <p className="fine-print">
            Remove it here, or switch themes to see it again. Its position and size are kept.
          </p>
        ) : null}
      </section>
    );
  }

  const paceCopy =
    summary.eligibleCount === 0
      ? dashboard.month === dashboard.currentMonth
        ? "No posted spending this month."
        : `No posted spending in ${monthLabel(dashboard.month)}.`
      : model.pacePercent === null
        ? "Not enough posted activity for a typical month yet."
        : model.pacePercent === 0
          ? "Right on your typical full active month."
          : `${Math.abs(model.pacePercent)}% ${
              model.pacePercent < 0 ? "below" : "above"
            } your typical full active month.`;
  const showSide = size.heightClass !== "short" && contentHeight >= 260;

  return (
    <section
      className="overview-panel wealth-panel overview-trend"
      aria-label="Spending trend"
      ref={rootRef}
    >
      <div className="trend-summary">
        <div className="trend-summary-lead">
          <span>
            {dashboard.month === dashboard.currentMonth
              ? "This month so far"
              : monthLabel(dashboard.month)}
          </span>
          <strong>{formatMoney(summary.netSpendingMinor)}</strong>
          <small>{paceCopy}</small>
        </div>
        {showSide ? (
          <div className="trend-summary-side">
            <span>
              <small>Pending</small>
              {formatMoney(summary.pendingSubtotalMinor)}
            </span>
            <span>
              <small>Typical month</small>
              {model.typicalMonthMinor === null ? (
                <>
                  —<span className="sr-only"> Not reported</span>
                </>
              ) : (
                formatMoney(model.typicalMonthMinor)
              )}
            </span>
          </div>
        ) : null}
      </div>
      {historyLoading && !history ? (
        <div className="chart-skeleton" role="status" aria-label="Loading spending trend">
          <span className="sr-only">Loading spending trend…</span>
          <span className="skeleton-block skeleton-line skeleton-line-short" aria-hidden="true" />
          <span className="chart-skeleton-bars" aria-hidden="true">
            {[35, 55, 42, 68, 50, 72, 60, 80, 66, 90, 74, 95].map((height, index) => (
              <span className="skeleton-block" key={index} style={{ height: `${height}%` }} />
            ))}
          </span>
        </div>
      ) : historyError ? (
        <p className="inline-error" role="alert">
          Trend unavailable: {historyError}
        </p>
      ) : history ? (
        <TrendBars
          months={history.months}
          selectedMonth={dashboard.month}
          currentMonth={dashboard.currentMonth}
          currency={history.currency}
        />
      ) : null}
    </section>
  );
}

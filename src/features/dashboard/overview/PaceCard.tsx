import { formatMoney, monthLabel } from "../../../lib/formatting";
import type { OverviewCardViewProps } from "./types";

function cushionLabel(months: number): string {
  if (months >= 10) return "More than 9 months";
  if (months >= 1) return `About ${months.toFixed(1)} months`;
  return "Less than a month";
}

interface PaceStat {
  label: string;
  value: string;
  note: string;
}

/**
 * A focused view of the pace and cushion numbers already derived for the
 * summary. Height controls how many supporting stats are shown.
 */
export function PaceCard({ context, size }: OverviewCardViewProps) {
  const { dashboard, model, history, historyLoading, historyError } = context;
  const { summary } = dashboard;
  const short = size.heightClass === "short";
  const monthName =
    dashboard.month === dashboard.currentMonth ? "This month so far" : monthLabel(dashboard.month);
  const paceValue =
    summary.eligibleCount === 0
      ? "—"
      : model.pacePercent === null
        ? "—"
        : `${Math.abs(model.pacePercent)}% ${model.pacePercent < 0 ? "below" : "above"}`;
  const paceNote = historyError
    ? "History unavailable"
    : historyLoading && !history
      ? "Loading history…"
      : summary.eligibleCount === 0
        ? "No posted spending"
        : model.pacePercent === null
          ? "Not enough posted activity"
          : "Typical full active month";
  const stats: PaceStat[] = [
    {
      label: monthName,
      value: formatMoney(summary.netSpendingMinor),
      note: "Net posted spending",
    },
    {
      label: "Typical month",
      value: model.typicalMonthMinor === null ? "—" : formatMoney(model.typicalMonthMinor),
      note:
        historyLoading && !history
          ? "Loading history…"
          : model.typicalMonthMinor === null
            ? "Not enough posted months yet"
            : "Average complete active month",
    },
    {
      label: "Spending pace",
      value: paceValue,
      note: paceNote,
    },
  ];
  if (!short) {
    stats.push({
      label: "Cash cushion",
      value: model.cushionMonths === null ? "—" : cushionLabel(model.cushionMonths),
      note:
        model.cushionMonths === null
          ? "Needs cash and posted activity"
          : "At the recent typical monthly pace",
    });
  }
  if (size.heightClass === "tall" || size.widthClass === "wide") {
    stats.push({
      label: "Cash after upcoming",
      value:
        model.cashAfterUpcomingMinor === null ? "—" : formatMoney(model.cashAfterUpcomingMinor),
      note: "After USD known minimums",
    });
    stats.push({
      label: "Pending",
      value: formatMoney(summary.pendingSubtotalMinor),
      note: "Not counted as posted spending",
    });
  }

  return (
    <section className="overview-panel wealth-panel pace-card" aria-labelledby="pace-title">
      <header className="pace-head">
        <div>
          <p className="eyebrow">Momentum</p>
          <h2 id="pace-title">Spending pace</h2>
        </div>
      </header>
      <dl className="pace-stats">
        {stats.map((stat) => (
          <div className="pace-stat" key={stat.label}>
            <dt>{stat.label}</dt>
            <dd>{stat.value}</dd>
            <span className="pace-note">{stat.note}</span>
          </div>
        ))}
      </dl>
    </section>
  );
}

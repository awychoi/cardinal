import { formatMoney, monthLabel } from "../../../lib/formatting";
import { estimatedCardBodyHeight } from "../overviewLayout";
import type { OverviewCardViewProps } from "./types";
import { useMeasuredContentHeight } from "./useMeasuredHeight";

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
 * summary. The measured content box decides which supporting stats and notes
 * fit; the three headline stats are always present.
 */
export function PaceCard({ context, size }: OverviewCardViewProps) {
  const { dashboard, model, history, historyLoading, historyError } = context;
  const { summary } = dashboard;
  const [rootRef, contentHeight] = useMeasuredContentHeight<HTMLElement>(
    estimatedCardBodyHeight(size.rows) - 40,
  );
  const columns = size.widthClass === "narrow" ? 1 : size.widthClass === "wide" ? 3 : 2;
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
  const base: PaceStat[] = [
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
  const cushion: PaceStat = {
    label: "Cash cushion",
    value: model.cushionMonths === null ? "—" : cushionLabel(model.cushionMonths),
    note:
      model.cushionMonths === null
        ? "Needs cash and posted activity"
        : "At the recent typical monthly pace",
  };
  const extended: PaceStat[] = [
    {
      label: "Cash after upcoming",
      value:
        model.cashAfterUpcomingMinor === null ? "—" : formatMoney(model.cashAfterUpcomingMinor),
      note: "After USD known minimums",
    },
    {
      label: "Pending",
      value: formatMoney(summary.pendingSubtotalMinor),
      note: "Not counted as posted spending",
    },
  ];
  const showExtra = size.heightClass === "tall" || size.widthClass === "wide";
  const candidates: PaceStat[] = [
    ...base,
    ...(size.heightClass !== "short" ? [cushion] : []),
    ...(showExtra ? extended : []),
  ];
  // Conservative row heights for each layout column count. Testing the
  // largest stat set first keeps the most data visible; notes come only when
  // every stat in that set still fits with them.
  const requiredHeight = (count: number, withNotes: boolean) => {
    const rows = Math.ceil(count / columns);
    const rowHeight = columns === 1 ? (withNotes ? 60 : 42) : withNotes ? 78 : 44;
    return 40 + 8 + rows * rowHeight + Math.max(0, rows - 1) * 10;
  };
  let stats = base;
  let showNotes = false;
  for (let count = candidates.length; count >= base.length; count -= 1) {
    const selected = candidates.slice(0, count);
    if (contentHeight >= requiredHeight(count, true)) {
      stats = selected;
      showNotes = true;
      break;
    }
    if (contentHeight >= requiredHeight(count, false)) {
      stats = selected;
      showNotes = false;
      break;
    }
  }

  return (
    <section
      className="overview-panel wealth-panel pace-card"
      aria-labelledby="pace-title"
      ref={rootRef}
    >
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
            {showNotes ? <span className="pace-note">{stat.note}</span> : null}
          </div>
        ))}
      </dl>
    </section>
  );
}

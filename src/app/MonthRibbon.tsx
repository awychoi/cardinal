import type { Dashboard, MonthTotal } from "../lib/bridge";
import { formatMonthRange, monthLabel, monthShortLabel } from "../lib/formatting";

function barHeight(month: MonthTotal, maxAbs: number): number {
  if (month.count === 0) return 2;
  if (maxAbs <= 0) return 5;
  return 4 + Math.round((Math.abs(month.netMinor) / maxAbs) * 18);
}

/**
 * The month navigator: arrows and the current label for precision, plus a
 * twelve-month ribbon that shows spending shape. The in-progress month is
 * hatched and the selected month is accented. Every tick is a real button.
 */
export function MonthRibbon({
  dashboard,
  months,
  loading,
  closedMonths,
  onSelectMonth,
  onThisMonth,
}: {
  dashboard: Dashboard | null;
  months: MonthTotal[] | null;
  loading: boolean;
  closedMonths: ReadonlyArray<{ month: string }>;
  onSelectMonth: (month: string) => void;
  onThisMonth: () => void;
}) {
  const maxAbs = months ? Math.max(0, ...months.map((month) => Math.abs(month.netMinor))) : 0;
  const atCurrentMonth = dashboard ? dashboard.month >= dashboard.currentMonth : true;

  return (
    <div className="month-nav month-nav-ribbon" role="group" aria-label="Selected calendar month">
      <div className="month-controls">
        <span className="month-nav-caption" aria-hidden="true">
          Spending month
        </span>
        <button
          type="button"
          className="icon-btn"
          aria-label="Previous month"
          title={!dashboard ? "The dashboard is still loading" : undefined}
          disabled={!dashboard}
          onClick={() => dashboard && onSelectMonth(dashboard.previousMonth)}
        >
          ‹
        </button>
        <div className="month-display">
          <span className="month-label">{dashboard ? monthLabel(dashboard.month) : "—"}</span>
          <span className="month-range">
            {dashboard ? formatMonthRange(dashboard.startDate, dashboard.endDateExclusive) : ""}
          </span>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Next month"
          title={
            !dashboard
              ? "The dashboard is still loading"
              : atCurrentMonth
                ? "You’re viewing the current month"
                : undefined
          }
          disabled={!dashboard || atCurrentMonth}
          onClick={() => dashboard && onSelectMonth(dashboard.nextMonth)}
        >
          ›
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-small this-month"
          title={
            !dashboard
              ? "The dashboard is still loading"
              : dashboard.month === dashboard.currentMonth
                ? "You’re viewing the current month"
                : undefined
          }
          disabled={!dashboard || dashboard.month === dashboard.currentMonth}
          onClick={onThisMonth}
        >
          This month
        </button>
      </div>
      <div
        className="month-ribbon"
        role="group"
        aria-label="Recent months"
        aria-busy={loading}
        title="Spending by month. Hover or focus a month for its amount."
      >
        {months && months.length > 0
          ? months.map((month) => {
              const selected = dashboard?.month === month.month;
              const current = month.month === dashboard?.currentMonth;
              const closed = closedMonths.some((item) => item.month === month.month);
              return (
                <button
                  key={month.month}
                  type="button"
                  className={`month-ribbon-month${selected ? " is-selected" : ""}${
                    current ? " is-current" : ""
                  }${month.count === 0 ? " is-empty" : ""}`}
                  aria-pressed={selected}
                  aria-label={`${monthLabel(month.month)}${current ? ", current month" : ""}${
                    closed ? ", closed" : ""
                  }${month.count === 0 ? ", no data" : ""}`}
                  title={`${monthLabel(month.month)}${
                    month.count === 0 ? " · no data" : ""
                  }${closed ? " · closed" : ""}`}
                  onClick={() => onSelectMonth(month.month)}
                >
                  <span
                    className="month-ribbon-bar"
                    style={{ height: `${barHeight(month, maxAbs)}px` }}
                    aria-hidden="true"
                  />
                  <span className="month-ribbon-label" aria-hidden="true">
                    {monthShortLabel(month.month)}
                  </span>
                </button>
              );
            })
          : Array.from({ length: 12 }, (_, index) => (
              <span className="month-ribbon-month is-placeholder" key={index} aria-hidden="true" />
            ))}
      </div>
    </div>
  );
}

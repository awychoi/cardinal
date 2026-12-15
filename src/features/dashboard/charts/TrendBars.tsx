import { useState, type CSSProperties } from "react";
import type { MonthTotal } from "../../../lib/bridge";
import { formatMoney, monthLabel, monthShortLabel } from "../../../lib/formatting";
import { ChartTable } from "./ChartTable";
import { barScale } from "./chartMath";
import "./charts.css";

function statusFor(month: MonthTotal, currentMonth: string): string {
  // A zero-filled calendar month has no ledger rows, so it is not evidence of
  // confirmed $0.00 spending. "No data" is the honest status.
  if (month.count === 0) return "No data";
  if (month.month === currentMonth) return "So far";
  return month.month > currentMonth ? "Upcoming" : "Complete";
}

function monthValue(month: MonthTotal, currency: string): string {
  return month.count === 0 ? "No data" : `${formatMoney(month.netMinor, currency)} net`;
}

/**
 * Monthly net spending as columns on a shared zero baseline. Negative months
 * render below the baseline; the current month is hatched and labelled
 * "so far"; the selected month is outlined. A month with no ledger rows draws
 * a distinct hollow, dashed marker plus a "no data" label instead of looking
 * like a confirmed $0.00 month.
 *
 * The month labels are buttons so every value (or the no-data status) can be
 * reached with the keyboard or touch. Focusing or tapping one updates the
 * visible readout; the hidden table keeps the exact rows for assistive tech.
 */
export function TrendBars({
  months,
  selectedMonth,
  currentMonth,
  currency = "USD",
  title = "Monthly net spending",
}: {
  months: MonthTotal[];
  selectedMonth: string;
  currentMonth: string;
  currency?: string;
  title?: string;
}) {
  const [activeMonth, setActiveMonth] = useState<string | null>(null);
  const scale = barScale(months.map((month) => month.netMinor));
  const active =
    months.find((month) => month.month === activeMonth) ??
    months.find((month) => month.month === selectedMonth) ??
    months[0];
  const ariaLabel =
    months.length === 0
      ? "No monthly trend data."
      : `${title}, ${monthLabel(months[0].month)} to ${monthLabel(
          months[months.length - 1].month,
        )}: ${months
          .map((month) =>
            month.count === 0
              ? `${monthShortLabel(month.month)} no data`
              : `${monthShortLabel(month.month)} ${formatMoney(month.netMinor, currency)}`,
          )
          .join(", ")}.`;

  return (
    <figure className="chart chart-trend">
      <figcaption className="chart-heading">{title}</figcaption>
      {months.length === 0 ? (
        <p className="chart-empty">No trend data yet.</p>
      ) : (
        <div className="trend-plot">
          <div
            className="trend-bars"
            role="img"
            aria-label={ariaLabel}
            style={{ "--trend-zero": `${scale.zeroPercent}%` } as CSSProperties}
          >
            <span className="trend-zero" aria-hidden="true" />
            {months.map((month, index) => {
              const bar = scale.bars[index];
              const current = month.month === currentMonth;
              const future = month.month > currentMonth;
              const selected = month.month === selectedMonth;
              const noData = month.count === 0;
              const className = [
                "trend-col",
                current ? "trend-col-current" : "",
                future ? "trend-col-future" : "",
                selected ? "trend-col-selected" : "",
              ]
                .filter(Boolean)
                .join(" ");
              return (
                <div
                  className={className}
                  key={month.month}
                  title={`${monthLabel(month.month)}: ${monthValue(month, currency)}`}
                >
                  {bar.heightPercent === 0 ? (
                    <span
                      className={`trend-bar trend-bar-zero${noData ? " trend-bar-no-data" : ""}`}
                      style={{
                        top: `calc(${scale.zeroPercent}% - ${noData ? 4 : 1}px)`,
                      }}
                    />
                  ) : (
                    <span
                      className={`trend-bar${current ? " trend-bar-current" : ""}`}
                      style={{
                        height: `${bar.heightPercent}%`,
                        ...(bar.negative
                          ? { top: `${scale.zeroPercent}%` }
                          : { bottom: `${100 - scale.zeroPercent}%` }),
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
          <div className="trend-labels">
            {months.map((month) => {
              const current = month.month === currentMonth;
              const selected = month.month === selectedMonth;
              const noData = month.count === 0;
              return (
                <button
                  type="button"
                  className={`trend-label${selected ? " trend-label-selected" : ""}${
                    noData ? " trend-label-no-data" : ""
                  }`}
                  key={month.month}
                  aria-label={
                    noData
                      ? `${monthLabel(month.month)}: No data`
                      : `${monthLabel(month.month)}: ${monthValue(month, currency)}, ${statusFor(
                          month,
                          currentMonth,
                        )}`
                  }
                  onFocus={() => setActiveMonth(month.month)}
                  onMouseEnter={() => setActiveMonth(month.month)}
                  onClick={() => setActiveMonth(month.month)}
                >
                  <span>{monthShortLabel(month.month)}</span>
                  {noData ? (
                    <span className="trend-no-data-label">no data</span>
                  ) : current ? (
                    <span className="trend-so-far">so far</span>
                  ) : null}
                </button>
              );
            })}
          </div>
          {active ? (
            <p className="trend-readout" aria-hidden="true">
              <span>{monthLabel(active.month)}</span>
              <span aria-hidden="true"> · </span>
              <strong>{monthValue(active, currency)}</strong>
              {active.count === 0 ? null : (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>{statusFor(active, currentMonth)}</span>
                </>
              )}
            </p>
          ) : null}
        </div>
      )}
      <ChartTable
        caption={`${title}: monthly gross, refunds, net, and rows`}
        columns={["Month", "Gross", "Refunds", "Net", "Rows", "Status"]}
        rows={months.map((month) => [
          monthLabel(month.month),
          month.count === 0 ? "—" : formatMoney(month.grossMinor, currency),
          month.count === 0 ? "—" : formatMoney(Math.abs(month.refundsMinor), currency),
          month.count === 0 ? "—" : formatMoney(month.netMinor, currency),
          month.count,
          statusFor(month, currentMonth),
        ])}
      />
    </figure>
  );
}

import { formatMoney } from "../../../lib/formatting";
import { useFittedList } from "../overview/useMeasuredHeight";
import { ChartTable } from "./ChartTable";
import type { ChartDatum } from "./chartMath";
import "./charts.css";

/** Horizontal ranked composition for themes that prefer bars to a ring. */
export function RankedBars({
  data,
  totalMinor,
  refundsMinor,
  netMinor,
  currency = "USD",
  title = "Where it went",
}: {
  data: ChartDatum[];
  totalMinor: number;
  refundsMinor: number;
  netMinor: number;
  currency?: string;
  title?: string;
}) {
  // The list is the flexible part of the figure. Capacity is measured from
  // the real rendered row height and the available list box, and rows outside
  // it are not rendered at all, so the hidden count always matches the rows
  // that are actually left out.
  const [listRef, capacity] = useFittedList<HTMLOListElement>({
    count: data.length,
    fallbackListHeight: Number.POSITIVE_INFINITY,
    fallbackRowHeight: 22,
    fallbackGap: 8,
  });
  const visible = data.slice(0, capacity);
  const hidden = data.length - visible.length;

  return (
    <figure className="chart chart-ranked">
      <figcaption className="chart-heading">{title}</figcaption>
      {data.length === 0 ? (
        <p className="chart-empty">No posted spending this month.</p>
      ) : (
        <>
          <ol className="ranked-list" aria-label="Spending by category" ref={listRef}>
            {visible.map((item) => (
              <li className="ranked-item" key={item.key}>
                <span className="ranked-label">{item.label}</span>
                <span className="ranked-track" aria-hidden="true">
                  <span
                    className="ranked-fill"
                    style={{ background: item.color, width: `${item.share}%` }}
                  />
                </span>
                <span className="ranked-value">{formatMoney(item.valueMinor, currency)}</span>
                <span className="ranked-share">{item.share}%</span>
              </li>
            ))}
          </ol>
          {hidden > 0 ? (
            <p className="chart-footnote chart-ranked-more">
              +{hidden} more categor{hidden === 1 ? "y" : "ies"} — make this card taller to see{" "}
              {hidden === 1 ? "it" : "them"}.
            </p>
          ) : null}
          <p className="chart-footnote">
            {refundsMinor < 0
              ? `${formatMoney(totalMinor, currency)} gross · ${formatMoney(
                  Math.abs(refundsMinor),
                  currency,
                )} refunds → ${formatMoney(netMinor, currency)} net`
              : `${formatMoney(totalMinor, currency)} gross → ${formatMoney(
                  netMinor,
                  currency,
                )} net`}
          </p>
        </>
      )}
      <ChartTable
        caption={`${title}: category spending, gross, refunds, and net`}
        columns={["Category", "Gross", "Refunds", "Net", "Rows", "Share"]}
        rows={data.map((item) => [
          item.label,
          formatMoney(item.valueMinor, currency),
          formatMoney(Math.abs(item.refundsMinor), currency),
          formatMoney(item.netMinor, currency),
          item.count,
          `${item.share}%`,
        ])}
      />
    </figure>
  );
}

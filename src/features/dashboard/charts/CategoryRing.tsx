import { formatMoney } from "../../../lib/formatting";
import type { CSSProperties } from "react";
import { ChartLegend } from "./ChartLegend";
import { ChartTable } from "./ChartTable";
import { ringSlices, type ChartDatum } from "./chartMath";
import "./charts.css";

/**
 * Gross spending by category as a proportional donut. The center shows gross
 * because a ring cannot represent negative refunds; the footnote carries the
 * refunds-to-net arithmetic and the hero keeps the net figure.
 */
export function CategoryRing({
  data,
  totalMinor,
  refundsMinor,
  netMinor,
  currency = "USD",
  title = "Where it went",
  visualSizePx,
  maxLegendItems,
  layoutMode = "stacked",
  legendColumns = 1,
}: {
  data: ChartDatum[];
  totalMinor: number;
  refundsMinor: number;
  netMinor: number;
  currency?: string;
  title?: string;
  /** Ring diameter in pixels; the card height picks this so the legend fits. */
  visualSizePx?: number;
  /** Legend rows that fit; the remaining categories stay in the hidden table. */
  maxLegendItems?: number;
  /** Side-by-side puts the legend next to the ring; stacked puts it below. */
  layoutMode?: "side" | "stacked";
  /** Legend columns in the stacked layout (two columns saves vertical room). */
  legendColumns?: number;
}) {
  const slices = ringSlices(data.map((item) => item.share));
  const empty = data.length === 0 || totalMinor <= 0;
  const legendItems =
    maxLegendItems === undefined ? data : data.slice(0, Math.max(0, maxLegendItems));
  const moreCategories = data.length - legendItems.length;
  const ariaLabel = empty
    ? "No posted spending in this month."
    : `Gross spending by category: ${data
        .map(
          (item) =>
            `${item.label} ${formatMoney(item.valueMinor, currency)}, ${item.share} percent`,
        )
        .join("; ")}. Total ${formatMoney(totalMinor, currency)}.`;

  return (
    <figure
      className="chart chart-ring"
      style={
        {
          ...(visualSizePx === undefined ? {} : { "--ring-size": `${visualSizePx}px` }),
          "--legend-columns": legendColumns,
        } as CSSProperties
      }
      title={
        moreCategories > 0
          ? `${moreCategories} more categor${moreCategories === 1 ? "y" : "ies"} — make this card taller`
          : undefined
      }
    >
      <figcaption className="chart-heading">{title}</figcaption>
      <div className={`ring-body ring-body-${layoutMode}`}>
        <div className="ring-visual">
          <svg className="ring-svg" viewBox="0 0 42 42" role="img" aria-label={ariaLabel}>
            <circle className="ring-track" cx="21" cy="21" r="15.9155" />
            {empty
              ? null
              : slices.map((slice, index) =>
                  slice.share > 0 ? (
                    <circle
                      key={data[index].key}
                      className="ring-slice"
                      cx="21"
                      cy="21"
                      r="15.9155"
                      pathLength={100}
                      style={{
                        stroke: data[index].color,
                        strokeDasharray: `${slice.share} ${100 - slice.share}`,
                        strokeDashoffset: -slice.offset,
                      }}
                    />
                  ) : null,
                )}
          </svg>
          <div className="ring-center" aria-hidden="true">
            <span className="ring-total">{empty ? "—" : formatMoney(totalMinor, currency)}</span>
            <span className="ring-caption">{empty ? "no spending" : "gross"}</span>
          </div>
        </div>
        <div className="ring-side">
          {empty ? (
            <p className="chart-empty">No posted spending this month.</p>
          ) : (
            <>
              {legendItems.length > 0 ? (
                <ChartLegend items={legendItems} currency={currency} />
              ) : null}
              <p className="chart-footnote">
                {refundsMinor < 0
                  ? `${formatMoney(Math.abs(refundsMinor), currency)} refunds → ${formatMoney(
                      netMinor,
                      currency,
                    )} net`
                  : `${formatMoney(netMinor, currency)} net`}
              </p>
            </>
          )}
        </div>
      </div>

      {empty ? null : (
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
      )}
    </figure>
  );
}

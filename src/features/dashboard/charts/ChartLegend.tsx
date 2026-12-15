import type { RefObject } from "react";
import { formatMoney } from "../../../lib/formatting";
import type { ChartDatum } from "./chartMath";

export function ChartLegend({
  items,
  currency = "USD",
  listRef,
}: {
  items: ChartDatum[];
  currency?: string;
  /** Lets the ring attach its measured-fit ref to the legend list. */
  listRef?: RefObject<HTMLUListElement | null>;
}) {
  return (
    <ul className="chart-legend" aria-label="Chart legend" ref={listRef}>
      {items.map((item) => (
        <li className="chart-legend-item" key={item.key}>
          <span className="chart-swatch" style={{ background: item.color }} aria-hidden="true" />
          <span className="chart-legend-label">{item.label}</span>
          <span className="chart-legend-value">{formatMoney(item.valueMinor, currency)}</span>
          <span className="chart-legend-share">{item.share}%</span>
        </li>
      ))}
    </ul>
  );
}

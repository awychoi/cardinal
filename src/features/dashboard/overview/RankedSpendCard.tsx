import { formatMoney } from "../../../lib/formatting";
import type { OverviewCardViewProps } from "./types";
import { useFittedList } from "./useMeasuredHeight";

interface RankedSpendItem {
  key: string;
  grossMinor: number;
  netMinor: number;
  count: number;
}

/**
 * Category or merchant ranking. The list owns the flexible area under the
 * measured header; its visible rank count comes from the actual rendered row
 * height, so spare height adds rows and the "make this card taller" hint only
 * appears while a row is genuinely left out. Shares are computed against every
 * ranked row so hiding a tail never inflates a share.
 */
export function RankedSpendCard({
  context,
  size,
  kind,
}: OverviewCardViewProps & { kind: "top-categories" | "top-merchants" }) {
  const { dashboard } = context;
  const source =
    kind === "top-categories" ? dashboard.summary.categories : dashboard.summary.suppliers;
  const items: RankedSpendItem[] = source
    .filter((item) => item.grossMinor > 0)
    .map((item) => ({
      key: item.key,
      grossMinor: item.grossMinor,
      netMinor: item.netMinor,
      count: item.count,
    }))
    .sort((a, b) => b.grossMinor - a.grossMinor || a.key.localeCompare(b.key));
  const totalGross = items.reduce((sum, item) => sum + item.grossMinor, 0);
  const [listRef, capacity] = useFittedList<HTMLOListElement>({
    count: items.length,
    fallbackListHeight: Number.POSITIVE_INFINITY,
    fallbackRowHeight: 30,
    fallbackGap: 8,
  });
  const visibleItems = items.slice(0, capacity);
  const hiddenCount = items.length - visibleItems.length;
  const title = kind === "top-categories" ? "Top categories" : "Top merchants";
  const eyebrow = kind === "top-categories" ? "Categories" : "Merchants";
  const showMeta = size.widthClass !== "narrow";
  const showFootnote = size.heightClass !== "short";

  return (
    <section
      className="overview-panel wealth-panel ranked-spend-card"
      aria-labelledby={`ranked-${kind}-title`}
    >
      <header className="ranked-spend-head">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h2 id={`ranked-${kind}-title`}>{title}</h2>
        </div>
        {items.length > 0 ? (
          <span className="fine-print">{formatMoney(totalGross)} gross</span>
        ) : null}
      </header>
      {items.length === 0 ? (
        <p className="chart-empty">No posted spending this month.</p>
      ) : (
        <ol className="ranked-spend-list" aria-label={`${title} by gross spending`} ref={listRef}>
          {visibleItems.map((item, index) => (
            <li className="ranked-spend-item" key={item.key}>
              <span className="ranked-spend-rank" aria-hidden="true">
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="ranked-spend-copy">
                <span className="ranked-spend-label">{item.key}</span>
                {showMeta ? (
                  <span className="ranked-spend-meta">
                    {item.count} row{item.count === 1 ? "" : "s"} · {formatMoney(item.netMinor)} net
                  </span>
                ) : null}
              </span>
              <span className="ranked-spend-track" aria-hidden="true">
                <span
                  className="ranked-spend-fill"
                  style={{
                    background: `var(--chart-${(index % 6) + 1})`,
                    width: `${totalGross > 0 ? Math.round((item.grossMinor / totalGross) * 100) : 0}%`,
                  }}
                />
              </span>
              <span className="ranked-spend-value">{formatMoney(item.grossMinor)}</span>
              <span className="ranked-spend-share">
                {totalGross > 0 ? Math.round((item.grossMinor / totalGross) * 100) : 0}%
              </span>
            </li>
          ))}
        </ol>
      )}
      {hiddenCount > 0 ? (
        <p className="fine-print ranked-spend-more">
          +{hiddenCount} more — make this card taller to see {hiddenCount === 1 ? "it" : "them"}.
        </p>
      ) : null}
      {showFootnote && items.length > 0 ? (
        <p className="chart-footnote">
          Gross posted spending before refunds. Net and row counts include every ranked account,
          even when the list is shortened.
        </p>
      ) : null}
    </section>
  );
}

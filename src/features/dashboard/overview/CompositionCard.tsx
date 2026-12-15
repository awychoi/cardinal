import { CategoryRing, RankedBars } from "../charts";
import { estimatedCardBodyHeight } from "../overviewLayout";
import type { OverviewCardViewProps } from "./types";
import { useMeasuredHeight } from "./useMeasuredHeight";

/**
 * Spending composition. The theme chooses ring, ranked bars, or hidden; a
 * hidden chart is still kept in the saved layout and shown as a note while
 * editing so switching themes never loses the card.
 */
export function CompositionCard({ context, editing, size }: OverviewCardViewProps) {
  const { dashboard, theme, composition } = context;
  const { summary } = dashboard;
  const variant = theme.options.overview.composition;
  const [rootRef, height] = useMeasuredHeight<HTMLElement>(estimatedCardBodyHeight(size.rows));
  // Heading, footnote, chart gaps, and card padding are fixed costs; the
  // remaining height is shared by the ring and its legend rows.
  const padding = editing ? 32 : 40;
  const ringSize = Math.round(Math.min(220, Math.max(88, height * 0.27)));
  const legendCapacity = Math.max(
    0,
    Math.floor((height - padding - 16 - 17 - 29 - ringSize) / 23.5),
  );

  if (variant === "hidden") {
    return (
      <section
        className="overview-panel wealth-panel overview-composition overview-theme-hidden"
        aria-label="Spending composition"
        ref={rootRef}
      >
        <p className="eyebrow">Spending by category</p>
        <p className="chart-empty">
          This theme hides the composition chart. The card stays in your layout for other themes.
        </p>
        {editing ? (
          <p className="fine-print">
            Remove it here, or switch themes to see it again. Its position and size are kept.
          </p>
        ) : null}
      </section>
    );
  }

  return (
    <section
      className="overview-panel wealth-panel overview-composition"
      aria-label="Spending composition"
      ref={rootRef}
    >
      {variant === "ring" ? (
        <CategoryRing
          data={composition}
          totalMinor={summary.grossPurchasesMinor + summary.feesInterestMinor}
          refundsMinor={summary.refundsMinor}
          netMinor={summary.netSpendingMinor}
          visualSizePx={ringSize}
          maxLegendItems={legendCapacity}
        />
      ) : (
        <RankedBars
          data={composition}
          totalMinor={summary.grossPurchasesMinor + summary.feesInterestMinor}
          refundsMinor={summary.refundsMinor}
          netMinor={summary.netSpendingMinor}
        />
      )}
    </section>
  );
}

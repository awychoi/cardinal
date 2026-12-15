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
  const [rootRef, height, measuredWidth] = useMeasuredHeight<HTMLElement>(
    estimatedCardBodyHeight(size.rows),
  );

  // The ring should be the dominant element. The chart fills whatever the
  // measured card content gives it: the legend list and the footnote then
  // flex/shrink from their real rendered boxes instead of fixed estimates.
  const measured = measuredWidth > 0 ? measuredWidth : size.columns * 80;
  const innerWidth = Math.max(0, measured - 40);
  const innerHeight = Math.max(0, height - (editing ? 32 : 40));
  const availableHeight = Math.max(0, innerHeight - 16 - 10);
  const ringGap = 8;
  const sideMin = 176;
  const sideHorizontalGap = 16;
  const stackedLegendColumns = innerWidth >= 340 ? 2 : 1;
  const itemCount = composition.length;
  const sideRing = Math.min(availableHeight, innerWidth - sideHorizontalGap - sideMin);
  const useSide = itemCount > 0 && sideRing >= 120;
  // A very narrow stacked card still needs enough hole for its center total.
  // Below this the ring shrinks to a dot and even a normal total loses its
  // legible size. The cap leaves the chart heading and ring gap intact.
  const readableStackedRing = Math.max(0, Math.min(114, innerWidth, innerHeight - 36));
  let layoutMode: "side" | "stacked" = "stacked";
  let legendColumns = stackedLegendColumns;
  let ringSize = 0;

  if (itemCount === 0) {
    ringSize = Math.round(Math.max(0, Math.min(innerWidth, availableHeight)));
    legendColumns = 1;
  } else if (useSide) {
    layoutMode = "side";
    ringSize = Math.round(Math.max(0, sideRing));
    legendColumns = 1;
  } else {
    // In a narrow card the ring sits above the side content. Small cards
    // reserve just enough height for the disclosure line; larger ones hold
    // back a share of the height so the legend keeps useful rows.
    const sideReserve =
      availableHeight < 150
        ? availableHeight >= 120
          ? 56
          : 30
        : Math.min(availableHeight * 0.5, 150);
    ringSize = Math.round(
      Math.max(Math.min(innerWidth, availableHeight - ringGap - sideReserve), readableStackedRing),
    );
  }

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
          layoutMode={layoutMode}
          legendColumns={legendColumns}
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

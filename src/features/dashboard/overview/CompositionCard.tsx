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

  // The ring should be the dominant element. Try a side legend first; when the
  // card is tall enough that a two-column legend below the ring leaves more
  // room, switch to that. The chosen diameter uses the measured card box, so
  // resizing the card grows the ring instead of only growing empty space.
  const measured = measuredWidth > 0 ? measuredWidth : size.columns * 80;
  const innerWidth = Math.max(0, measured - 40);
  const innerHeight = Math.max(0, height - (editing ? 32 : 40));
  const availableHeight = Math.max(0, innerHeight - 16 - 10);
  const legendItemHeight = 23.5;
  const sideGap = 10;
  const footnoteHeight = 17;
  const ringGap = 8;
  const maxRingFloor = Math.max(
    0,
    Math.min(innerWidth, availableHeight - ringGap - footnoteHeight),
  );
  const ringFloor = Math.min(120, maxRingFloor);
  const sideMin = 176;
  const sideHorizontalGap = 16;
  const itemCount = composition.length;
  const stackedLegendColumns = innerWidth >= 340 ? 2 : 1;
  let layoutMode: "side" | "stacked" = "stacked";
  let legendColumns = stackedLegendColumns;
  let legendCapacity = 0;
  let ringSize = ringFloor;

  if (itemCount === 0) {
    ringSize = Math.round(Math.max(ringFloor, Math.min(innerWidth, availableHeight)));
    legendColumns = 1;
  } else {
    const maxStackedRows = Math.max(
      0,
      Math.floor(
        (availableHeight - ringGap - sideGap - footnoteHeight - ringFloor) / legendItemHeight,
      ),
    );
    const stackedCapacity = Math.min(itemCount, maxStackedRows * stackedLegendColumns);
    const stackedRows = Math.ceil(stackedCapacity / stackedLegendColumns);
    const stackedRing = Math.min(
      innerWidth,
      availableHeight - ringGap - stackedRows * legendItemHeight - sideGap - footnoteHeight,
    );
    const sideRing = Math.min(availableHeight, innerWidth - sideHorizontalGap - sideMin);
    const sideCapacity = Math.min(
      itemCount,
      Math.max(0, Math.floor((availableHeight - footnoteHeight - sideGap) / legendItemHeight)),
    );
    if (sideRing >= ringFloor && sideRing >= stackedRing) {
      layoutMode = "side";
      ringSize = Math.round(sideRing);
      legendCapacity = sideCapacity;
      legendColumns = 1;
    } else {
      ringSize = Math.round(Math.max(ringFloor, stackedRing));
      legendCapacity = stackedCapacity;
    }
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
          maxLegendItems={legendCapacity}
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

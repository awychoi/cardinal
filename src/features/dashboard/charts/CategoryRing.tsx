import { formatMoney } from "../../../lib/formatting";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { ChartLegend } from "./ChartLegend";
import { ChartTable } from "./ChartTable";
import { ringSlices, type ChartDatum } from "./chartMath";
import { useFittedList, useFontRevision, useMeasuredHeight } from "../overview/useMeasuredHeight";
import "./charts.css";

/**
 * Ring geometry shared with charts.css: the circle has radius 15.9155 in a
 * 42-unit SVG box and a 6-unit stroke, so the visible donut hole diameter is
 * (15.9155 - 3) * 2 / 42 of the rendered ring box. The center total keeps a
 * clear gap from that inner stroke edge instead of relying on a fixed CSS
 * width cap.
 */
export const RING_VIEWBOX_SIZE = 42;
export const RING_RADIUS = 15.9155;
export const RING_STROKE_WIDTH = 6;
export const RING_HOLE_RATIO = ((RING_RADIUS - RING_STROKE_WIDTH / 2) * 2) / RING_VIEWBOX_SIZE;
/** Minimum clear space between the rendered total and the inner stroke edge. */
export const RING_CENTER_CLEARANCE_PX = 4;
/** Below this the total moves outside the ring instead of becoming unreadable. */
export const RING_MIN_TOTAL_FONT_PX = 8;
const RING_FIT_SAFETY_PX = 0.5;

/**
 * Width available to the center total after reserving clear space inside the
 * rendered donut hole on both horizontal sides.
 */
export function ringCenterAvailableWidth(ringPx: number): number {
  return Math.max(0, ringPx * RING_HOLE_RATIO - RING_CENTER_CLEARANCE_PX * 2);
}

export interface RingCenterFit {
  fontSize: number;
  maxWidth: number;
  outside: boolean;
}

/**
 * Deterministic first-paint/test fallback for the ring total. The live
 * component always replaces this with a measured fixed-point fit; this only
 * has to be safe before layout exists (and in jsdom).
 */
export function ringCenterFallback(ringPx: number, text: string): RingCenterFit {
  const base = Math.min(64, Math.max(16, ringPx * 0.17));
  const available = ringCenterAvailableWidth(ringPx);
  const characters = Math.max(1, Array.from(text).length);
  const estimated = available / (characters * 0.62);
  if (estimated < RING_MIN_TOTAL_FONT_PX) {
    return {
      fontSize: RING_MIN_TOTAL_FONT_PX,
      maxWidth: available,
      outside: true,
    };
  }
  return { fontSize: Math.min(base, estimated), maxWidth: available, outside: false };
}

export function ringCenterFontSize(ringPx: number, text: string): number {
  return ringCenterFallback(ringPx, text).fontSize;
}

/** Natural single-line text width at the element's currently applied font. */
function naturalTextWidth(element: HTMLElement): number {
  let rangeWidth = 0;
  if (typeof document.createRange === "function") {
    const range = document.createRange();
    range.selectNodeContents(element);
    if (typeof range.getClientRects === "function") {
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.width > rangeWidth) rangeWidth = rect.width;
      }
    }
  }
  return Math.max(rangeWidth, element.getBoundingClientRect().width, element.scrollWidth);
}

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
  const legendLimit =
    maxLegendItems === undefined ? data.length : Math.max(0, Math.min(data.length, maxLegendItems));
  // The legend list is the flexible part of the ring's side column. Row
  // capacity comes from the measured list box and real row heights; rows
  // outside it are not rendered, so the "+N more categories" line always
  // matches the ring slices that are missing from the legend.
  const [legendRef, fittedLegendCount] = useFittedList<HTMLUListElement>({
    count: data.length,
    fallbackListHeight: Number.POSITIVE_INFINITY,
    fallbackRowHeight: 24,
    fallbackGap: 6,
  });
  const [sideRef, sideHeight] = useMeasuredHeight<HTMLDivElement>(Number.POSITIVE_INFINITY);
  const legendItems = data.slice(0, Math.min(legendLimit, fittedLegendCount));
  const moreCategories = data.length - legendItems.length;
  // Let the flex column absorb small heights: below this the explanatory
  // footnote is omitted cleanly rather than squeezed under the card edge.
  const showFootnote = sideHeight >= 76;
  const totalText = empty ? "—" : formatMoney(totalMinor, currency);
  const totalRef = useRef<HTMLSpanElement>(null);
  const [measuredFit, setMeasuredFit] = useState<RingCenterFit | null>(null);
  const fontRevision = useFontRevision();
  const fallbackFit =
    visualSizePx === undefined ? null : ringCenterFallback(visualSizePx, totalText);

  useLayoutEffect(() => {
    const element = totalRef.current;
    if (!element) return;
    const visual = element.closest<HTMLElement>(".ring-visual");
    if (!visual) return;
    let cancelled = false;

    const applyFit = (next: RingCenterFit) => {
      setMeasuredFit((current) =>
        current &&
        current.outside === next.outside &&
        Math.abs(current.fontSize - next.fontSize) < 0.01 &&
        Math.abs(current.maxWidth - next.maxWidth) < 0.05
          ? current
          : next,
      );
    };

    const measure = () => {
      if (cancelled) return;
      const visualRect = visual.getBoundingClientRect();
      const ringPx = Math.min(visualRect.width, visualRect.height);
      if (ringPx <= 0) return;
      const available = ringCenterAvailableWidth(ringPx);
      const limit = Math.max(0, available - RING_FIT_SAFETY_PX);
      const base = Math.min(64, Math.max(16, ringPx * 0.17));
      const previous = {
        fontSize: element.style.fontSize,
        maxWidth: element.style.maxWidth,
      };

      // Suppress the applied width limit and measure real text width at each
      // candidate size. The candidate must itself pass before it is kept; no
      // size is inferred from a linear scale of the base font.
      element.style.maxWidth = "none";
      let candidate = base;
      let fitted: number | null = null;
      for (let step = 0; step < 48; step += 1) {
        element.style.fontSize = `${candidate}px`;
        const natural = naturalTextWidth(element);
        if (natural <= 0) {
          element.style.fontSize = previous.fontSize;
          element.style.maxWidth = previous.maxWidth;
          return;
        }
        if (natural <= limit) {
          fitted = candidate;
          break;
        }
        if (candidate <= RING_MIN_TOTAL_FONT_PX + 0.001) break;
        const ratio = limit > 0 ? limit / natural : 0;
        candidate = Math.max(
          RING_MIN_TOTAL_FONT_PX,
          Math.min(candidate - 0.25, candidate * ratio * 0.995),
        );
      }
      if (fitted === null) {
        element.style.fontSize = `${RING_MIN_TOTAL_FONT_PX}px`;
        const natural = naturalTextWidth(element);
        if (natural > 0 && natural <= limit) fitted = RING_MIN_TOTAL_FONT_PX;
      }

      if (fitted === null) {
        element.style.fontSize = `${RING_MIN_TOTAL_FONT_PX}px`;
        element.style.maxWidth = `${available}px`;
        applyFit({
          fontSize: RING_MIN_TOTAL_FONT_PX,
          maxWidth: available,
          outside: true,
        });
        return;
      }

      // Apply the final size and the computed width limit only after the
      // candidate passed the measurement at that same size.
      element.style.fontSize = `${fitted}px`;
      element.style.maxWidth = `${available}px`;
      applyFit({ fontSize: fitted, maxWidth: available, outside: false });
    };

    measure();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
    } else {
      observer = new ResizeObserver(measure);
      observer.observe(visual);
    }
    const fonts = typeof document === "undefined" ? undefined : document.fonts;
    const onFontsReady = () => {
      if (!cancelled) measure();
    };
    fonts?.addEventListener?.("loadingdone", onFontsReady);
    void fonts?.ready?.then(onFontsReady).catch(() => {});
    return () => {
      cancelled = true;
      observer?.disconnect();
      if (!observer) window.removeEventListener("resize", measure);
      fonts?.removeEventListener?.("loadingdone", onFontsReady);
    };
  }, [totalText, visualSizePx, currency, fontRevision]);

  const totalFit = measuredFit ?? fallbackFit;
  const outside = totalFit?.outside ?? false;
  const totalStyle: CSSProperties | undefined = totalFit
    ? {
        fontSize: `${totalFit.fontSize}px`,
        maxWidth: `${totalFit.maxWidth}px`,
        ...(outside
          ? { position: "absolute", visibility: "hidden", pointerEvents: "none" }
          : undefined),
      }
    : undefined;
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
    >
      <figcaption className="chart-heading">{title}</figcaption>
      <div className={`ring-body ring-body-${layoutMode}`}>
        <div
          className="ring-visual"
          style={
            visualSizePx === undefined
              ? undefined
              : { width: `${visualSizePx}px`, height: `${visualSizePx}px` }
          }
        >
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
            <span className="ring-total" ref={totalRef} style={totalStyle}>
              {totalText}
            </span>
            <span className="ring-caption">{empty ? "no spending" : "gross"}</span>
          </div>
        </div>
        <div className="ring-side" ref={sideRef}>
          {!empty && outside ? <p className="ring-total-outside">{totalText}</p> : null}
          {empty ? (
            <p className="chart-empty">No posted spending this month.</p>
          ) : (
            <>
              <ChartLegend items={legendItems} currency={currency} listRef={legendRef} />
              {moreCategories > 0 ? (
                <p className="chart-footnote chart-more-categories">
                  +{moreCategories} more categor{moreCategories === 1 ? "y" : "ies"}
                </p>
              ) : null}
              {showFootnote ? (
                <p className="chart-footnote">
                  {refundsMinor < 0
                    ? `${formatMoney(Math.abs(refundsMinor), currency)} refunds → ${formatMoney(
                        netMinor,
                        currency,
                      )} net`
                    : `${formatMoney(netMinor, currency)} net`}
                </p>
              ) : null}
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

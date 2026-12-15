import { useLayoutEffect, useMemo, useState } from "react";
import { formatMoney, monthLabel } from "../../../lib/formatting";
import { estimatedCardBodyHeight } from "../overviewLayout";
import type { OverviewCardViewProps } from "./types";
import { useFontRevision, useMeasuredContentHeight } from "./useMeasuredHeight";

interface MonthTotalsFit {
  all: boolean;
  reconcile: boolean;
}

function statNode(label: string, value: string | number): HTMLDivElement {
  const wrapper = document.createElement("div");
  const term = document.createElement("dt");
  term.textContent = label;
  const detail = document.createElement("dd");
  detail.textContent = String(value);
  wrapper.append(term, detail);
  return wrapper;
}

/**
 * Calendar-month arithmetic. The four amount totals stay at every size; the
 * row counts and reconciliation note only come back when the wrapped grid
 * actually fits the measured content box. Labels wrap in a content-sized grid
 * instead of being ellipsized, and the fit is re-measured from the rendered
 * cards so theme, font, and card-size changes cannot leave stale decisions.
 */
export function MonthTotalsCard({ context, size }: OverviewCardViewProps) {
  const { dashboard } = context;
  const { summary } = dashboard;
  const [rootRef, contentHeight, contentWidth] = useMeasuredContentHeight<HTMLElement>(
    estimatedCardBodyHeight(size.rows) - 40,
  );
  const fontRevision = useFontRevision();
  const [fit, setFit] = useState<MonthTotalsFit>({ all: true, reconcile: true });
  const stats = useMemo<Array<[string, string | number]>>(
    () => [
      ["Purchases", formatMoney(summary.grossPurchasesMinor)],
      ["Refunds", formatMoney(summary.refundsMinor)],
      ["Fees & interest", formatMoney(summary.feesInterestMinor)],
      ["Pending", formatMoney(summary.pendingSubtotalMinor)],
      ["Eligible rows · USD", summary.eligibleCount],
      ["Pending rows · all currencies", summary.pendingCount],
      ["All rows · all currencies", summary.rowCount],
    ],
    [summary],
  );
  const reconcileText = summary.reconciliation.exact
    ? "USD supplier and category totals reconcile exactly to eligible spending."
    : "USD supplier and category totals do not reconcile to eligible spending; review the ledger.";

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    // These measurements are the resize trigger; the probe below re-measures
    // the card directly so its comparison is never based on a stale size.
    void contentHeight;
    void contentWidth;
    void size.widthClass;
    const rootRect = root.getBoundingClientRect();
    if (rootRect.width <= 0 || rootRect.height <= 0) return;
    const rootStyle = getComputedStyle(root);
    const px = (value: string) => {
      const parsed = Number.parseFloat(value);
      return Number.isFinite(parsed) ? parsed : 0;
    };
    const paddingLeft = px(rootStyle.paddingLeft);
    const paddingRight = px(rootStyle.paddingRight);
    const paddingTop = px(rootStyle.paddingTop);
    const paddingBottom = px(rootStyle.paddingBottom);
    const width = rootRect.width - paddingLeft - paddingRight;
    const available = rootRect.height - paddingTop - paddingBottom;
    if (width <= 0 || available <= 0) return;

    // Measure a hidden clone of the complete seven-stat grid (and the
    // reconciliation line) at this exact rendered width. The probe lives
    // inside the card so the same card-width and container-query rules apply.
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = [
      "position:absolute",
      `left:${paddingLeft}px`,
      `top:${paddingTop}px`,
      `width:${width}px`,
      "visibility:hidden",
      "pointer-events:none",
      "z-index:-1",
    ].join(";");
    const probe = root.cloneNode(true) as HTMLElement;
    probe.removeAttribute("id");
    for (const withId of Array.from(probe.querySelectorAll("[id]"))) {
      withId.removeAttribute("id");
    }
    probe.style.padding = "0";
    probe.style.border = "0";
    probe.style.margin = "0";
    probe.style.height = "auto";
    probe.style.minHeight = "0";
    probe.style.overflow = "visible";
    probe.style.flex = "none";
    const probeStats = probe.querySelector<HTMLElement>(".month-details-stats");
    if (probeStats) {
      for (const [label, value] of stats) {
        const present = Array.from(probeStats.children).some(
          (child) => child.querySelector("dt")?.textContent === label,
        );
        if (!present) probeStats.appendChild(statNode(label, value));
      }
    }
    let probeReconcile = probe.querySelector<HTMLElement>(".month-reconcile");
    if (!probeReconcile) {
      probeReconcile = document.createElement("p");
      probeReconcile.className = "fine-print month-reconcile";
      probe.appendChild(probeReconcile);
    }
    probeReconcile.textContent = reconcileText;
    host.appendChild(probe);
    root.appendChild(host);
    const withReconcile = probe.getBoundingClientRect().height;
    probeReconcile.remove();
    const withoutReconcile = probe.getBoundingClientRect().height;
    host.remove();
    if (withReconcile <= 0 || withoutReconcile <= 0) return;

    const all = withoutReconcile <= available + 0.25;
    const reconcile = all && withReconcile <= available + 0.25;
    setFit((current) =>
      current.all === all && current.reconcile === reconcile ? current : { all, reconcile },
    );
  }, [contentHeight, contentWidth, fontRevision, reconcileText, rootRef, size.widthClass, stats]);

  const visibleStats = fit.all ? stats : stats.slice(0, 4);

  return (
    <section
      className="month-details wealth-panel"
      aria-labelledby="month-details-title"
      ref={rootRef}
    >
      <div className="month-details-head">
        <div>
          <p className="eyebrow">Month totals</p>
          <h2 id="month-details-title">{monthLabel(dashboard.month)} totals</h2>
        </div>
        <span className="fine-print">Calendar month · {dashboard.currency}</span>
      </div>
      <dl className="month-details-stats">
        {visibleStats.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {fit.reconcile ? <p className="fine-print month-reconcile">{reconcileText}</p> : null}
    </section>
  );
}

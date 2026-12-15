import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Breakdown } from "../../../lib/bridge";
import {
  CategoryRing,
  RING_HOLE_RATIO,
  ringCenterAvailableWidth,
  ringCenterFallback,
  ringCenterFontSize,
} from "./CategoryRing";
import { buildComposition, toChartData } from "./chartMath";

function category(key: string, grossMinor: number, refundsMinor = 0): Breakdown {
  return {
    key,
    grossMinor,
    refundsMinor,
    netMinor: grossMinor + refundsMinor,
    count: 1,
  };
}

function dataFor(categories: Breakdown[], topN = 6) {
  return toChartData(buildComposition(categories, topN));
}

describe("CategoryRing", () => {
  it("renders an accessible named ring with a legend and exact table", () => {
    const data = dataFor([category("Dining", 60_000), category("Travel", 40_000)]);
    const { container } = render(
      <CategoryRing data={data} totalMinor={100_000} refundsMinor={-2_500} netMinor={97_500} />,
    );

    const chart = screen.getByRole("img", { name: /gross spending by category/i });
    expect(chart).toBeInTheDocument();
    expect(chart.getAttribute("aria-label")).toContain("Dining $600.00, 60 percent");
    expect(container.querySelectorAll(".ring-slice")).toHaveLength(2);
    expect(screen.getByText("$1,000.00")).toBeInTheDocument();
    expect(screen.getAllByText("$600.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("60%").length).toBeGreaterThan(0);
    expect(screen.getByText("$25.00 refunds → $975.00 net")).toBeInTheDocument();

    const table = screen.getByRole("table", {
      name: /category spending, gross, refunds, and net/i,
    });
    expect(table).toBeInTheDocument();
    expect(screen.getByRole("rowheader", { name: "Dining" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "60%" })).toBeInTheDocument();
  });

  it("renders one full segment without a divide-by-zero", () => {
    const data = dataFor([category("Dining", 42_000)]);
    const { container } = render(
      <CategoryRing data={data} totalMinor={42_000} refundsMinor={0} netMinor={42_000} />,
    );
    expect(container.querySelectorAll(".ring-slice")).toHaveLength(1);
    expect(screen.getAllByText("100%").length).toBeGreaterThan(0);
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("100 percent");
  });

  it("renders the empty state when there is no posted spending", () => {
    render(<CategoryRing data={[]} totalMinor={0} refundsMinor={0} netMinor={0} />);
    expect(
      screen.getByRole("img", { name: "No posted spending in this month." }),
    ).toBeInTheDocument();
    expect(screen.getByText("No posted spending this month.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("folds the remainder into a neutral Other segment", () => {
    const data = dataFor(
      [
        category("Dining", 50_000),
        category("Travel", 30_000),
        category("Shopping", 20_000),
        category("Fees", 10_000),
      ],
      3,
    );
    const { container } = render(
      <CategoryRing data={data} totalMinor={110_000} refundsMinor={0} netMinor={110_000} />,
    );
    expect(container.querySelectorAll(".ring-slice")).toHaveLength(4);
    expect(screen.getAllByText("Other").length).toBeGreaterThan(0);
    expect(screen.getAllByText("9%").length).toBeGreaterThan(0);
  });

  it("labels dropped legend rows with a visible count that matches the ring slices", () => {
    const data = dataFor(
      [
        category("Dining", 50_000),
        category("Travel", 30_000),
        category("Shopping", 20_000),
        category("Fees", 10_000),
      ],
      4,
    );
    const { container } = render(
      <CategoryRing
        data={data}
        totalMinor={110_000}
        refundsMinor={0}
        netMinor={110_000}
        maxLegendItems={2}
      />,
    );

    expect(screen.getByText("+2 more categories")).toBeInTheDocument();
    expect(container.querySelectorAll(".ring-slice")).toHaveLength(4);
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("derives the center width from the rendered hole and stroke clearance", () => {
    expect(RING_HOLE_RATIO).toBeCloseTo((2 * (15.9155 - 3)) / 42, 6);
    for (const ring of [64, 128, 240]) {
      expect(ringCenterAvailableWidth(ring)).toBeCloseTo(ring * RING_HOLE_RATIO - 8, 5);
    }
    // The old fixed 50%-of-ring cap is gone; the hole is wider than that.
    expect(ringCenterAvailableWidth(128)).toBeGreaterThan(128 * 0.5);
  });

  it("keeps fallback sizes within the hole and falls back outside for unreadable fits", () => {
    const ring = 128;
    const long = ringCenterFallback(ring, "$1,234,567.89");
    expect(long.outside).toBe(false);
    expect(long.maxWidth).toBeCloseTo(ringCenterAvailableWidth(ring), 5);
    expect(long.fontSize * "$1,234,567.89".length * 0.62).toBeLessThanOrEqual(long.maxWidth + 0.01);
    expect(long.fontSize).toBeLessThan(ringCenterFallback(ring, "$802.56").fontSize);
    expect(ringCenterFontSize(ring, "$1,234,567.89")).toBe(long.fontSize);
    // A 96px ring cannot hold an 11-character total at the 8px legible floor.
    expect(ringCenterFallback(96, "$1,234,567.89").outside).toBe(true);

    const data = dataFor([category("Dining", 60_000)]);
    const { container } = render(
      <CategoryRing
        data={data}
        totalMinor={123_456_789}
        refundsMinor={0}
        netMinor={123_456_789}
        visualSizePx={128}
      />,
    );
    const total = container.querySelector<HTMLElement>(".ring-total");
    expect(total).toHaveStyle({
      fontSize: `${ringCenterFallback(128, "$1,234,567.89").fontSize}px`,
      maxWidth: `${ringCenterAvailableWidth(128)}px`,
    });
    expect(container.querySelector(".ring-total-outside")).toBeNull();
  });

  it("moves the total outside the ring when even the minimum legible fit fails", () => {
    const data = dataFor([category("Dining", 60_000)]);
    const { container } = render(
      <CategoryRing
        data={data}
        totalMinor={123_456_789}
        refundsMinor={0}
        netMinor={123_456_789}
        visualSizePx={64}
      />,
    );
    expect(container.querySelector(".ring-total-outside")).toHaveTextContent("$1,234,567.89");
    const inside = container.querySelector<HTMLElement>(".ring-total");
    expect(inside).toHaveStyle({ visibility: "hidden" });
  });

  it("measures the candidate font size against the real hole width and reflows on resize", () => {
    const rect = (width: number, height: number) =>
      ({
        width,
        height,
        top: 0,
        left: 0,
        right: width,
        bottom: height,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    let ringWidth = 128;
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains("ring-visual")) return rect(ringWidth, ringWidth);
        if (this.classList.contains("ring-total")) {
          const fontSize = Number.parseFloat(this.style.fontSize) || 25;
          return rect((this.textContent?.length ?? 0) * fontSize * 0.6, fontSize * 1.1);
        }
        return rect(0, 0);
      });
    const observers: Array<{ callback: ResizeObserverCallback; targets: Element[] }> = [];
    class FakeResizeObserver {
      targets: Element[] = [];
      constructor(callback: ResizeObserverCallback) {
        observers.push({ callback, targets: this.targets });
      }
      observe(target: Element) {
        this.targets.push(target);
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const data = dataFor([category("Dining", 60_000)]);
    const { container } = render(
      <CategoryRing
        data={data}
        totalMinor={123_456_789}
        refundsMinor={0}
        netMinor={123_456_789}
        visualSizePx={128}
      />,
    );
    const total = container.querySelector<HTMLElement>(".ring-total")!;
    const available = ringCenterAvailableWidth(128);
    const measured = Number.parseFloat(total.style.fontSize);
    // The live fit validates the candidate with real text widths, so it may
    // differ from the conservative pre-layout fallback.
    expect(measured * 11 * 0.6).toBeLessThanOrEqual(available);
    expect(total.style.maxWidth).toBe(`${available}px`);
    expect(container.querySelector(".ring-total-outside")).toBeNull();

    // Growing the hole lets the same total use a larger font; shrinking below
    // the minimum legible fit moves it outside instead of clipping.
    const triggerRingResize = () => {
      const observer = observers.find((entry) =>
        entry.targets.some((target) => target.classList.contains("ring-visual")),
      );
      observer?.callback([], {} as ResizeObserver);
    };
    ringWidth = 240;
    act(() => triggerRingResize());
    const larger = Number.parseFloat(total.style.fontSize);
    expect(larger).toBeGreaterThan(measured);
    expect(larger * 11 * 0.6).toBeLessThanOrEqual(ringCenterAvailableWidth(240));

    ringWidth = 64;
    act(() => triggerRingResize());
    expect(container.querySelector(".ring-total-outside")).toHaveTextContent("$1,234,567.89");
    expect(total).toHaveStyle({ visibility: "hidden" });
    rectSpy.mockRestore();
  });
});

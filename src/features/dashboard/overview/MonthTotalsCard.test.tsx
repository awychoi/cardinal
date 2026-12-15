import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { mockDashboard } from "../../../mocks/data";
import { MonthTotalsCard } from "./MonthTotalsCard";
import type { OverviewCardContext } from "./types";

const dashboard = mockDashboard("demo", "2026-10");

function renderCard(availableHeight: { value: number }) {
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
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (!this.classList.contains("month-details")) return rect(0, 0);
    const isProbe = this.parentElement?.getAttribute("aria-hidden") === "true";
    if (!isProbe) return rect(500, availableHeight.value);
    // Simulate the wrapped seven-stat grid and the reconciliation line:
    // the full grid needs 160px, and the note adds 30px.
    const hasNote = this.querySelector(".month-reconcile") !== null;
    return rect(500, 160 + (hasNote ? 30 : 0));
  });
  return render(
    <MonthTotalsCard
      context={{ dashboard } as unknown as OverviewCardContext}
      size={{ columns: 5, rows: 3, widthClass: "regular", heightClass: "short" }}
      editing={false}
    />,
  );
}

describe("MonthTotalsCard", () => {
  it("shows only the four amount stats when the wrapped seven-stat grid does not fit", () => {
    const availableHeight = { value: 150 };
    renderCard(availableHeight);

    expect(screen.getByText("Purchases")).toBeInTheDocument();
    expect(screen.getByText("Refunds")).toBeInTheDocument();
    expect(screen.getByText("Fees & interest")).toBeInTheDocument();
    expect(screen.getByText("Pending")).toBeInTheDocument();
    expect(screen.queryByText("Eligible rows · USD")).not.toBeInTheDocument();
    expect(screen.queryByText("Pending rows · all currencies")).not.toBeInTheDocument();
    expect(screen.queryByText("All rows · all currencies")).not.toBeInTheDocument();
    expect(document.querySelector(".month-reconcile")).toBeNull();
  });

  it("shows the full seven-stat grid when it fits and the note only when its group fits", () => {
    const availableHeight = { value: 170 };
    renderCard(availableHeight);

    expect(screen.getByText("Eligible rows · USD")).toBeInTheDocument();
    expect(screen.getByText("Pending rows · all currencies")).toBeInTheDocument();
    expect(screen.getByText("All rows · all currencies")).toBeInTheDocument();
    // 160px of stats fit, but 160px + 30px for the note do not.
    expect(document.querySelector(".month-reconcile")).toBeNull();
    for (const label of [
      "Fees & interest",
      "Eligible rows · USD",
      "Pending rows · all currencies",
      "All rows · all currencies",
    ]) {
      const term = screen.getByText(label);
      expect(term).toHaveTextContent(label);
      expect(term.getAttribute("title")).toBeNull();
    }
  });

  it("shows the reconciliation note once the full layout fits", () => {
    const availableHeight = { value: 200 };
    renderCard(availableHeight);
    expect(screen.getByText("Pending rows · all currencies")).toBeInTheDocument();
    expect(document.querySelector(".month-reconcile")).toHaveTextContent(
      "USD supplier and category totals reconcile exactly to eligible spending.",
    );
  });

  it("re-measures the wrapped grid when the card is resized", () => {
    const availableHeight = { value: 150 };
    renderCard(availableHeight);
    expect(screen.queryByText("Pending rows · all currencies")).not.toBeInTheDocument();

    availableHeight.value = 200;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(screen.getByText("Pending rows · all currencies")).toBeInTheDocument();
    expect(document.querySelector(".month-reconcile")).not.toBeNull();

    availableHeight.value = 170;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(screen.getByText("Pending rows · all currencies")).toBeInTheDocument();
    expect(document.querySelector(".month-reconcile")).toBeNull();

    availableHeight.value = 150;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(screen.queryByText("Pending rows · all currencies")).not.toBeInTheDocument();
    expect(screen.queryByText("Eligible rows · USD")).not.toBeInTheDocument();
  });
});

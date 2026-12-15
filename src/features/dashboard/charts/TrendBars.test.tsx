import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { MonthTotal } from "../../../lib/bridge";
import { TrendBars } from "./TrendBars";

function month(
  key: string,
  netMinor: number,
  complete = true,
  grossMinor = Math.max(netMinor, 0),
): MonthTotal {
  return {
    month: key,
    grossMinor,
    refundsMinor: 0,
    netMinor,
    count: 1,
    complete,
  };
}

describe("TrendBars", () => {
  it("renders a named trend, the current-month marker, and exact table", () => {
    const { container } = render(
      <TrendBars
        months={[
          month("2026-08", 10_000),
          month("2026-09", 20_000),
          month("2026-10", 5_000, false),
        ]}
        selectedMonth="2026-10"
        currentMonth="2026-10"
      />,
    );

    const chart = screen.getByRole("img", { name: /monthly net spending/i });
    expect(chart.getAttribute("aria-label")).toContain("Oct $50.00");
    expect(screen.getByText("so far")).toBeInTheDocument();
    expect(container.querySelector(".trend-col-selected")).toBeInTheDocument();
    expect(container.querySelector(".trend-bar-current")).toBeInTheDocument();

    const table = screen.getByRole("table", {
      name: /monthly gross, refunds, net, and rows/i,
    });
    expect(table).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "So far" })).toBeInTheDocument();
    expect(screen.getAllByRole("cell", { name: "Complete" })).toHaveLength(2);
  });

  it("positions negative months below the shared zero baseline", () => {
    const { container } = render(
      <TrendBars
        months={[month("2026-09", 10_000), month("2026-10", -10_000, false)]}
        selectedMonth="2026-10"
        currentMonth="2026-10"
      />,
    );
    const bars = container.querySelectorAll<HTMLElement>(".trend-bar");
    expect(bars).toHaveLength(2);
    expect(bars[0].style.bottom).toBe("50%");
    expect(bars[1].style.top).toBe("50%");
    expect(bars[1].style.bottom).toBe("");
  });

  it("renders a zero bar at the baseline instead of faking a height", () => {
    const { container } = render(
      <TrendBars
        months={[month("2026-09", 0), month("2026-10", 10_000, false)]}
        selectedMonth="2026-10"
        currentMonth="2026-10"
      />,
    );
    expect(container.querySelectorAll(".trend-bar-zero")).toHaveLength(1);
  });

  it("marks future months and handles an empty window", () => {
    const { container, rerender } = render(
      <TrendBars
        months={[month("2026-10", 1_000, false), month("2026-11", 0, false)]}
        selectedMonth="2026-11"
        currentMonth="2026-10"
      />,
    );
    expect(container.querySelectorAll(".trend-col-future")).toHaveLength(1);

    rerender(<TrendBars months={[]} selectedMonth="2026-10" currentMonth="2026-10" />);
    expect(screen.getByText("No trend data yet.")).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("labels a zero-filled month as no data instead of confirmed $0.00", () => {
    const empty = { ...month("2026-09", 0), count: 0 };
    const { container } = render(
      <TrendBars
        months={[empty, month("2026-10", 5_000, false)]}
        selectedMonth="2026-10"
        currentMonth="2026-10"
      />,
    );

    const chart = screen.getByRole("img", { name: /monthly net spending/i });
    expect(chart.getAttribute("aria-label")).toContain("Sep no data");
    expect(chart.getAttribute("aria-label")).not.toContain("Sep $0.00");

    const emptyColumn = container.querySelector(".trend-col");
    expect(emptyColumn).toHaveAttribute("title", "September 2026: No data");
    expect(container.querySelector(".trend-bar-zero")).toBeInTheDocument();

    const table = screen.getByRole("table", {
      name: /monthly gross, refunds, net, and rows/i,
    });
    expect(within(table).getByRole("cell", { name: "No data" })).toBeInTheDocument();
    const emptyRow = within(table).getByRole("row", { name: /September 2026/ });
    expect(within(emptyRow).queryByRole("cell", { name: "$0.00" })).not.toBeInTheDocument();
    expect(within(emptyRow).getAllByRole("cell", { name: "—" }).length).toBe(3);
  });

  it("distinguishes no-data months from confirmed net-zero months and exposes values without hover", async () => {
    const user = userEvent.setup();
    const empty = { ...month("2026-08", 0), count: 0 };
    const zero = month("2026-09", 0);
    const positive = month("2026-10", 5_000, false);
    const { container } = render(
      <TrendBars months={[empty, zero, positive]} selectedMonth="2026-10" currentMonth="2026-10" />,
    );

    const noDataBars = container.querySelectorAll(".trend-bar-no-data");
    expect(noDataBars).toHaveLength(1);
    expect(container.querySelectorAll(".trend-bar-zero:not(.trend-bar-no-data)")).toHaveLength(1);
    expect(screen.getByText("no data")).toBeInTheDocument();

    const labels = screen.getAllByRole("button");
    expect(labels).toHaveLength(3);
    expect(labels[0]).toHaveAccessibleName("August 2026: No data");
    expect(labels[1]).toHaveAccessibleName("September 2026: $0.00 net, Complete");
    expect(labels[2]).toHaveAccessibleName("October 2026: $50.00 net, So far");

    // Clicking or focusing a month updates a visible readout: no hover needed.
    await user.click(labels[0]);
    expect(container.querySelector(".trend-readout")).toHaveTextContent("August 2026");
    expect(container.querySelector(".trend-readout")).toHaveTextContent("No data");

    await user.click(labels[1]);
    expect(container.querySelector(".trend-readout")).toHaveTextContent("$0.00 net");
    expect(container.querySelector(".trend-readout")).not.toHaveTextContent("No data");
  });
});

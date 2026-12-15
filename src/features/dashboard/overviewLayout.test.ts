import { describe, expect, it } from "vitest";
import { getTheme } from "../../theme";
import {
  addOverviewCard,
  availableOverviewCardKinds,
  DEFAULT_OVERVIEW_LAYOUT,
  defaultOverviewLayout,
  heightRowCapacity,
  isOverviewCardHiddenByTheme,
  moveOverviewCard,
  moveOverviewCardBy,
  normalizeOverviewLayout,
  OVERVIEW_CARD_ORDER,
  overviewCardSize,
  removeOverviewCard,
  updateOverviewCard,
  widthClassFor,
  type OverviewLayout,
} from "./overviewLayout";

function kinds(layout: OverviewLayout): string[] {
  return layout.cards.map((card) => card.kind);
}

describe("overview layout", () => {
  it("starts with the familiar overview cards, with the deeper cards collapsed", () => {
    expect(kinds(DEFAULT_OVERVIEW_LAYOUT)).toEqual([
      "net-position",
      "summary",
      "accounts",
      "upcoming",
      "composition",
      "trend",
      "attention",
      "utilization",
      "month-totals",
    ]);
    const collapsed = DEFAULT_OVERVIEW_LAYOUT.cards
      .filter((card) => card.collapsed)
      .map((card) => card.kind);
    expect(collapsed).toEqual(["attention", "utilization", "month-totals"]);
    // Every catalogue card is unique in the default and covers all kinds once.
    expect(new Set(kinds(DEFAULT_OVERVIEW_LAYOUT)).size).toBe(DEFAULT_OVERVIEW_LAYOUT.cards.length);
    expect(availableOverviewCardKinds(DEFAULT_OVERVIEW_LAYOUT)).toEqual([
      "top-categories",
      "top-merchants",
      "pace",
      "currencies",
    ]);
  });

  it("treats a missing saved layout as defaults and an empty list as no cards", () => {
    expect(kinds(normalizeOverviewLayout(null))).toEqual(kinds(defaultOverviewLayout()));
    expect(normalizeOverviewLayout({ version: 1, cards: [] }).cards).toEqual([]);
    expect(normalizeOverviewLayout({ version: 2, cards: [] } as never).cards.length).toBe(9);
  });

  it("drops unknown and duplicate kinds and clamps sizes to the card bounds", () => {
    const layout = normalizeOverviewLayout({
      version: 1,
      cards: [
        { kind: "trend", width: 1, height: 99, collapsed: false },
        { kind: "future-card", width: 5, height: 5, collapsed: false },
        { kind: "trend", width: 7, height: 5, collapsed: true },
        { kind: "summary", width: 12, height: 1, collapsed: true },
      ],
    });
    expect(layout.cards).toEqual([
      { kind: "trend", width: 4, height: 12, collapsed: false },
      { kind: "summary", width: 12, height: 3, collapsed: true },
    ]);
  });

  it("adds only cards that are not already placed and removes them cleanly", () => {
    const base = defaultOverviewLayout();
    const added = addOverviewCard(base, "top-merchants");
    expect(kinds(added)).toEqual([...kinds(base), "top-merchants"]);
    expect(addOverviewCard(added, "top-merchants")).toBe(added);
    const removed = removeOverviewCard(added, "top-merchants");
    expect(kinds(removed)).toEqual(kinds(base));
    expect(removeOverviewCard(removed, "top-merchants")).toBe(removed);
    // Sizes always respect the card definition and the twelve-column grid.
    const resized = updateOverviewCard(base, "trend", { width: 99, height: 0 });
    const trend = resized.cards.find((card) => card.kind === "trend");
    expect(trend).toMatchObject({ width: 12, height: 3 });
    expect(updateOverviewCard(base, "trend", { width: 7, height: 5 })).toBe(base);
  });

  it("moves cards forward and backward using the same neighbour rule as a drag", () => {
    const base = defaultOverviewLayout();
    const forward = moveOverviewCardBy(base, "summary", 1);
    expect(kinds(forward).slice(0, 3)).toEqual(["net-position", "accounts", "summary"]);
    const backward = moveOverviewCardBy(forward, "accounts", -1);
    expect(kinds(backward).slice(0, 3)).toEqual(["accounts", "net-position", "summary"]);
    expect(moveOverviewCardBy(base, "net-position", -1)).toBe(base);
    expect(moveOverviewCardBy(base, "month-totals", 1)).toBe(base);

    const draggedBack = moveOverviewCard(base, "summary", "net-position");
    expect(kinds(draggedBack).slice(0, 3)).toEqual(["summary", "net-position", "accounts"]);
    const draggedForward = moveOverviewCard(base, "net-position", "summary");
    expect(kinds(draggedForward).slice(0, 3)).toEqual(["summary", "net-position", "accounts"]);
    expect(moveOverviewCard(base, "summary", "summary")).toBe(base);
  });

  it("reports the collapsed footprint and width classes used for density", () => {
    expect(overviewCardSize({ kind: "summary", width: 5, height: 7, collapsed: false })).toEqual({
      columns: 5,
      rows: 7,
      widthClass: "regular",
      heightClass: "tall",
    });
    expect(overviewCardSize({ kind: "summary", width: 5, height: 7, collapsed: true })).toEqual({
      columns: 5,
      rows: 1,
      widthClass: "regular",
      heightClass: "short",
    });
    expect(widthClassFor(4)).toBe("narrow");
    expect(widthClassFor(5)).toBe("regular");
    expect(widthClassFor(7)).toBe("wide");
    expect(heightRowCapacity(344, 110, 42, 1)).toBe(5);
    expect(heightRowCapacity(100, 200, 42, 1)).toBe(1);
  });

  it("knows which cards a theme hides", () => {
    const ledger = getTheme("ledger");
    expect(isOverviewCardHiddenByTheme("composition", ledger)).toBe(false);
    expect(isOverviewCardHiddenByTheme("trend", ledger)).toBe(false);
    const hidden = {
      ...ledger,
      options: {
        ...ledger.options,
        overview: {
          ...ledger.options.overview,
          composition: "hidden" as const,
          trend: "hidden" as const,
        },
      },
    };
    expect(isOverviewCardHiddenByTheme("composition", hidden)).toBe(true);
    expect(isOverviewCardHiddenByTheme("trend", hidden)).toBe(true);
    expect(isOverviewCardHiddenByTheme("summary", hidden)).toBe(false);
    expect(OVERVIEW_CARD_ORDER.length).toBeGreaterThan(9);
  });
});

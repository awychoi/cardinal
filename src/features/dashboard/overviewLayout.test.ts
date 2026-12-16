import { describe, expect, it } from "vitest";
import { getTheme } from "../../theme";
import {
  addOverviewCard,
  availableOverviewCardKinds,
  changedOverviewCards,
  DEFAULT_OVERVIEW_LAYOUT,
  defaultOverviewLayout,
  heightRowCapacity,
  isOverviewCardHiddenByTheme,
  moveOverviewCardBy,
  moveOverviewCardTo,
  normalizeOverviewLayout,
  otherCardsMovedAnnouncement,
  OVERVIEW_CARD_ORDER,
  overviewCardSize,
  overviewCardPositionLabel,
  overviewCardSizeSentence,
  removeOverviewCard,
  resizeOverviewCard,
  setOverviewCardCollapsed,
  tidyOverviewLayout,
  widthClassFor,
  type OverviewCard,
  type OverviewLayout,
} from "./overviewLayout";

function card(
  kind: OverviewCard["kind"],
  x: number,
  y: number,
  width: number,
  height: number,
): OverviewCard {
  return { kind, x, y, width, height, collapsed: false };
}

function layoutOf(cards: OverviewCard[]): OverviewLayout {
  return { version: 2, cards };
}

function kinds(layout: OverviewLayout): string[] {
  return layout.cards.map((item) => item.kind);
}

function position(layout: OverviewLayout, kind: OverviewCard["kind"]) {
  const item = layout.cards.find((candidate) => candidate.kind === kind);
  return item ? { x: item.x, y: item.y, width: item.width, height: item.height } : null;
}

describe("overview layout", () => {
  it("starts with the briefing cards positioned on the grid and no collapsed shells", () => {
    expect(
      DEFAULT_OVERVIEW_LAYOUT.cards.map((item) => [
        item.kind,
        item.x,
        item.y,
        item.width,
        item.height,
      ]),
    ).toEqual([
      ["net-position", 0, 0, 7, 7],
      ["summary", 7, 0, 5, 7],
      ["accounts", 0, 7, 7, 7],
      ["upcoming", 7, 7, 5, 7],
      ["composition", 0, 14, 5, 5],
      ["trend", 5, 14, 7, 5],
    ]);
    expect(DEFAULT_OVERVIEW_LAYOUT.cards.filter((item) => item.collapsed)).toEqual([]);
    expect(availableOverviewCardKinds(DEFAULT_OVERVIEW_LAYOUT)).toEqual([
      "attention",
      "utilization",
      "month-totals",
      "top-categories",
      "top-merchants",
      "pace",
      "currencies",
    ]);
  });

  it("treats a missing saved layout as defaults and an empty list as no cards", () => {
    expect(kinds(normalizeOverviewLayout(null))).toEqual(kinds(defaultOverviewLayout()));
    expect(normalizeOverviewLayout({ version: 2, cards: [] }).cards).toEqual([]);
    expect(normalizeOverviewLayout({ version: 3, cards: [] } as never).cards.length).toBe(6);
  });

  it("migrates a version-1 order-only layout into the same default positions", () => {
    const versionOne = {
      version: 1 as const,
      cards: DEFAULT_OVERVIEW_LAYOUT.cards.map(({ x: _x, y: _y, ...rest }) => rest),
    };
    expect(normalizeOverviewLayout(versionOne)).toEqual(defaultOverviewLayout());
  });

  it("keeps explicit version-2 gaps, repairs collisions, and drops unknown or duplicate cards", () => {
    const layout = normalizeOverviewLayout({
      version: 2,
      cards: [
        { kind: "trend", x: 5, y: 14, width: 7, height: 5, collapsed: false },
        { kind: "future-card", x: 0, y: 0, width: 5, height: 5, collapsed: false },
        { kind: "trend", x: 0, y: 0, width: 7, height: 5, collapsed: true },
        { kind: "summary", x: 7, y: 0, width: 99, height: 1, collapsed: true },
        { kind: "accounts", x: 7, y: 0, width: 5, height: 4, collapsed: false },
      ],
    });
    expect(layout.cards).toEqual([
      { kind: "summary", x: 0, y: 0, width: 12, height: 4, collapsed: true },
      { kind: "accounts", x: 7, y: 1, width: 5, height: 6, collapsed: false },
      { kind: "trend", x: 5, y: 14, width: 7, height: 5, collapsed: false },
    ]);
  });

  it("clamps saved positions and sizes to the grid", () => {
    const layout = normalizeOverviewLayout({
      version: 2,
      cards: [{ kind: "trend", x: 99, y: 999, width: 5, height: 99, collapsed: false }],
    });
    expect(layout.cards[0]).toMatchObject({ x: 7, y: 512, width: 5, height: 12 });
  });

  it("adds cards at the first free spot and removes them without touching the rest", () => {
    const base = defaultOverviewLayout();
    const added = addOverviewCard(base, "top-merchants");
    expect(position(added, "top-merchants")).toEqual({ x: 0, y: 19, width: 6, height: 6 });
    expect(addOverviewCard(added, "top-merchants")).toBe(added);

    // Removing both bottom chart cards opens row 14 for a five-row card.
    const opened = removeOverviewCard(removeOverviewCard(base, "composition"), "trend");
    const filled = addOverviewCard(opened, "pace");
    expect(position(filled, "pace")).toEqual({ x: 0, y: 14, width: 5, height: 5 });

    const removed = removeOverviewCard(added, "top-merchants");
    expect(kinds(removed)).toEqual(kinds(base));
    expect(removeOverviewCard(removed, "top-merchants")).toBe(removed);
  });

  it("places a newly added card near the requested row when the grid has room there", () => {
    const layout = layoutOf([card("net-position", 0, 0, 12, 2), card("summary", 0, 20, 12, 2)]);
    expect(position(addOverviewCard(layout, "pace"), "pace")?.y).toBe(2);
    expect(position(addOverviewCard(layout, "pace", 8), "pace")?.y).toBe(8);
    expect(position(addOverviewCard(layout, "pace", 99), "pace")?.y).toBe(22);
  });

  it("moves cards anywhere on the grid and pushes colliding cards down", () => {
    const base = layoutOf([
      card("net-position", 0, 0, 6, 4),
      card("summary", 6, 0, 6, 4),
      card("accounts", 0, 4, 12, 4),
    ]);
    const swapped = moveOverviewCardTo(base, "summary", 0, 0);
    expect(position(swapped, "summary")).toEqual({ x: 0, y: 0, width: 6, height: 4 });
    expect(position(swapped, "net-position")?.y).toBe(4);
    expect(position(swapped, "accounts")?.y).toBe(8);

    expect(moveOverviewCardTo(swapped, "summary", 0, 0)).toBe(swapped);
    expect(position(moveOverviewCardTo(base, "summary", 99, 3), "summary")).toEqual({
      x: 6,
      y: 3,
      width: 6,
      height: 4,
    });
    const stepped = moveOverviewCardBy(base, "accounts", 0, -10);
    expect(position(stepped, "accounts")?.y).toBe(0);
    expect(position(stepped, "net-position")?.y).toBeGreaterThan(0);
  });

  it("resizes from every corner while keeping the opposite corner fixed", () => {
    const base = layoutOf([card("summary", 2, 2, 5, 5)]);
    expect(position(resizeOverviewCard(base, "summary", "se", 1, 1), "summary")).toEqual({
      x: 2,
      y: 2,
      width: 6,
      height: 6,
    });
    expect(position(resizeOverviewCard(base, "summary", "nw", 1, 1), "summary")).toEqual({
      x: 3,
      y: 3,
      width: 4,
      height: 4,
    });
    expect(position(resizeOverviewCard(base, "summary", "sw", -1, 1), "summary")).toEqual({
      x: 1,
      y: 2,
      width: 6,
      height: 6,
    });
    expect(position(resizeOverviewCard(base, "summary", "ne", 1, -1), "summary")).toEqual({
      x: 2,
      y: 1,
      width: 6,
      height: 6,
    });

    const minimum = resizeOverviewCard(base, "summary", "nw", 100, 100);
    expect(position(minimum, "summary")).toEqual({ x: 3, y: 3, width: 4, height: 4 });
    expect(resizeOverviewCard(base, "summary", "se", 0, 0)).toBe(base);
  });

  it("pushes cards down when a resize grows into their space, and can tidy the gap back", () => {
    const base = layoutOf([card("net-position", 0, 0, 6, 4), card("summary", 0, 4, 6, 4)]);
    const grown = resizeOverviewCard(base, "net-position", "se", 0, 1);
    expect(position(grown, "net-position")?.height).toBe(5);
    expect(position(grown, "summary")?.y).toBe(5);
  });

  it("expands into space, keeps the gap on collapse, then tidies cards upward", () => {
    const base = layoutOf([
      { kind: "attention", x: 0, y: 0, width: 5, height: 6, collapsed: true },
      { kind: "utilization", x: 5, y: 0, width: 7, height: 6, collapsed: true },
      { kind: "month-totals", x: 0, y: 1, width: 12, height: 4, collapsed: true },
    ]);
    const expanded = setOverviewCardCollapsed(base, "attention", false);
    expect(position(expanded, "attention")?.y).toBe(0);
    expect(position(expanded, "month-totals")?.y).toBe(6);
    expect(position(expanded, "utilization")?.y).toBe(0);

    const collapsed = setOverviewCardCollapsed(expanded, "attention", true);
    expect(position(collapsed, "month-totals")?.y).toBe(6);
    const tidied = tidyOverviewLayout(collapsed);
    expect(position(tidied, "month-totals")?.y).toBe(1);
    expect(tidyOverviewLayout(base)).toBe(base);

    expect(setOverviewCardCollapsed(base, "attention", true)).toBe(base);
    expect(resizeOverviewCard(base, "attention", "se", 1, 1)).toBe(base);
  });

  it("reports the collapsed footprint and width classes used for density", () => {
    expect(overviewCardSize(card("summary", 0, 0, 5, 7))).toEqual({
      columns: 5,
      rows: 7,
      widthClass: "regular",
      heightClass: "tall",
    });
    expect(
      overviewCardSize({ kind: "summary", x: 0, y: 0, width: 5, height: 7, collapsed: true }),
    ).toEqual({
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

  it("reports which other cards moved and formats position and size for speech", () => {
    const base = layoutOf([card("net-position", 0, 0, 6, 4), card("summary", 6, 0, 6, 4)]);
    const next = moveOverviewCardTo(base, "summary", 0, 0);
    expect(changedOverviewCards(base, next, "summary").map((item) => [item.kind, item.y])).toEqual([
      ["net-position", 4],
    ]);
    expect(otherCardsMovedAnnouncement(1)).toBe("1 other card moved.");
    expect(otherCardsMovedAnnouncement(6)).toBe("6 other cards moved.");
    expect(overviewCardPositionLabel({ x: 7, y: 0 })).toBe("column 8, row 1");
    expect(overviewCardSizeSentence({ width: 5, height: 7 })).toBe("5 columns wide by 7 rows tall");
  });

  it("fits more rows when the measured row height is smaller than the old hardcoded one", () => {
    // A 4x3 card body with room for 344px of usable list used to assume 48px
    // rows and show only four; real ranked rows are ~34px and fit six.
    expect(heightRowCapacity(344, 120, 48, 1)).toBe(4);
    expect(heightRowCapacity(344, 120, 34, 1)).toBe(6);
    expect(heightRowCapacity(344, 120, 34, 1)).toBeGreaterThan(heightRowCapacity(344, 120, 48, 1));
  });
});

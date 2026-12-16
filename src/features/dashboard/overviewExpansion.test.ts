import { describe, expect, it } from "vitest";
import {
  moveOverviewCardBy,
  setOverviewCardCollapsed,
  type OverviewCard,
  type OverviewLayout,
} from "./overviewLayout";
import { createOverviewExpansionStore } from "./overviewExpansion";

function layoutOf(cards: OverviewCard[]): OverviewLayout {
  return { version: 2, cards };
}

function card(
  kind: OverviewCard["kind"],
  x: number,
  y: number,
  width: number,
  height: number,
  collapsed = false,
): OverviewCard {
  return { kind, x, y, width, height, collapsed };
}

/** The old full arrangement, kept here so expansion provenance has deep cards. */
function expansionBaseline(): OverviewLayout {
  return layoutOf([
    card("attention", 0, 19, 5, 6, true),
    card("utilization", 5, 19, 7, 6, true),
    card("month-totals", 0, 20, 12, 4, true),
  ]);
}

function position(layout: OverviewLayout, kind: OverviewCard["kind"]) {
  const item = layout.cards.find((candidate) => candidate.kind === kind);
  return item ? { x: item.x, y: item.y, width: item.width, height: item.height } : null;
}

function overlaps(layout: OverviewLayout): boolean {
  const rects = layout.cards.map((item) => {
    const height = item.collapsed ? 1 : item.height;
    return { x: item.x, y: item.y, width: item.width, height };
  });
  return rects.some((a, index) =>
    rects.some(
      (b, other) =>
        index < other &&
        a.x < b.x + b.width &&
        b.x < a.x + a.width &&
        a.y < b.y + b.height &&
        b.y < a.y + a.height,
    ),
  );
}

describe("overview expansion restore provenance", () => {
  it("restores only the cards an expansion displaced and returns to baseline repeatedly", () => {
    const store = createOverviewExpansionStore();
    const baseline = expansionBaseline();
    let layout = baseline;

    for (let round = 0; round < 4; round += 1) {
      const expanded = setOverviewCardCollapsed(layout, "utilization", false);
      expect(position(expanded, "month-totals")?.y).toBe(25);
      expect(position(expanded, "attention")?.y).toBe(19);
      store.recordExpansion(layout, expanded, "utilization");
      layout = store.collapse(expanded, "utilization");
      expect(layout.cards).toEqual(baseline.cards);
      expect(store.pendingCount()).toBe(0);
    }
  });

  it("returns to baseline after two expansions collapse in either order", () => {
    for (const order of [
      ["utilization", "attention"],
      ["attention", "utilization"],
    ] as const) {
      const store = createOverviewExpansionStore();
      const baseline = expansionBaseline();
      let layout = baseline;

      for (const kind of ["utilization", "attention"] as const) {
        const next = setOverviewCardCollapsed(layout, kind, false);
        store.recordExpansion(layout, next, kind);
        layout = next;
      }
      expect(position(layout, "month-totals")?.y).toBe(25);

      for (const kind of order) {
        layout = store.collapse(layout, kind);
      }
      expect(layout.cards).toEqual(baseline.cards);
      expect(store.pendingCount()).toBe(0);
      expect(overlaps(layout)).toBe(false);
    }
  });

  it("retains a collision-blocked restoration until the blocking expansion collapses", () => {
    const store = createOverviewExpansionStore();
    const baseline = expansionBaseline();
    let layout = baseline;
    // First expansion moves Month totals 20 -> 25 and is blocked on collapse
    // while utilization is still expanded.
    let next = setOverviewCardCollapsed(layout, "attention", false);
    store.recordExpansion(layout, next, "attention");
    layout = next;
    next = setOverviewCardCollapsed(layout, "utilization", false);
    store.recordExpansion(layout, next, "utilization");
    layout = next;

    layout = store.collapse(layout, "attention");
    expect(position(layout, "month-totals")?.y).toBe(25);
    expect(store.pendingCount()).toBe(1);
    expect(overlaps(layout)).toBe(false);

    layout = store.collapse(layout, "utilization");
    expect(position(layout, "month-totals")?.y).toBe(20);
    expect(layout.cards).toEqual(baseline.cards);
    expect(store.pendingCount()).toBe(0);
  });

  it("keeps a deliberate saved gap instead of compacting on collapse", () => {
    const store = createOverviewExpansionStore();
    const baseline = expansionBaseline();
    const gapped = moveOverviewCardBy(baseline, "month-totals", 0, 1);
    expect(position(gapped, "month-totals")?.y).toBe(21);

    const expanded = setOverviewCardCollapsed(gapped, "utilization", false);
    expect(position(expanded, "month-totals")?.y).toBe(25);
    store.recordExpansion(gapped, expanded, "utilization");
    const collapsed = store.collapse(expanded, "utilization");
    expect(position(collapsed, "month-totals")?.y).toBe(21);
    expect(collapsed.cards).toEqual(gapped.cards);
  });

  it("preserves a user edit made while expanded and still restores other displaced cards", () => {
    const store = createOverviewExpansionStore();
    const base = layoutOf([
      card("utilization", 5, 19, 7, 6, true),
      card("month-totals", 0, 20, 12, 4, true),
      card("top-categories", 0, 21, 6, 2),
    ]);

    const expanded = setOverviewCardCollapsed(base, "utilization", false);
    expect(position(expanded, "month-totals")?.y).toBe(25);
    expect(position(expanded, "top-categories")?.y).toBe(26);
    store.recordExpansion(base, expanded, "utilization");

    // The user nudges one displaced card while the expansion is open.
    const moved = moveOverviewCardBy(expanded, "top-categories", 0, 1);
    expect(position(moved, "top-categories")?.y).toBe(27);
    const collapsed = store.collapse(moved, "utilization");
    // Edited card keeps its new spot; the untouched displaced card returns.
    expect(position(collapsed, "top-categories")?.y).toBe(27);
    expect(position(collapsed, "month-totals")?.y).toBe(20);
    expect(overlaps(collapsed)).toBe(false);
  });

  it("drops a restoration blocked by an added card without overlapping it", () => {
    const store = createOverviewExpansionStore();
    const base = layoutOf([
      card("utilization", 5, 19, 7, 6, true),
      card("month-totals", 0, 20, 12, 4, true),
      card("top-categories", 0, 21, 6, 2),
    ]);
    const expanded = setOverviewCardCollapsed(base, "utilization", false);
    store.recordExpansion(base, expanded, "utilization");

    // A new collapsed card lands in the freed corner while the expansion is
    // still open; its one rendered row blocks Month totals' old row.
    const withAdded = {
      ...expanded,
      cards: [...expanded.cards, card("currencies", 0, 20, 4, 3, true)],
    };
    const collapsed = store.collapse(withAdded, "utilization");
    expect(position(collapsed, "currencies")).toEqual({ x: 0, y: 20, width: 4, height: 3 });
    expect(position(collapsed, "top-categories")?.y).toBe(21);
    // The displaced Month totals cannot return to row 20 without collision.
    expect(position(collapsed, "month-totals")?.y).toBe(25);
    expect(overlaps(collapsed)).toBe(false);
    expect(store.pendingCount()).toBe(0);
  });

  it("clears pending restorations on reset, tidy, or removal", () => {
    const store = createOverviewExpansionStore();
    const baseline = expansionBaseline();
    const expanded = setOverviewCardCollapsed(baseline, "utilization", false);
    store.recordExpansion(baseline, expanded, "utilization");
    expect(store.pendingCount()).toBe(1);
    store.clear();
    expect(store.pendingCount()).toBe(0);

    const collapsed = store.collapse(expanded, "utilization");
    // Provenance was cleared, so the old hole is not magically restored.
    expect(position(collapsed, "month-totals")?.y).toBe(25);
  });
});

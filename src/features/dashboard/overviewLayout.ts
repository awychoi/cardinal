import type { StoredOverviewLayout } from "../../lib/bridge";
import type { Theme } from "../../theme/schema";

/**
 * Overview cards are a user arrangement, not theme data. The layout is stored
 * once in encrypted settings; switching visual themes never rewrites or
 * reseeds it. Cards are unique by kind so "Add a card" always adds something
 * new, and unknown kinds from a newer build are ignored on read.
 *
 * Version 2 stores explicit grid positions (`x`, `y`) so cards can be moved and
 * snapped anywhere on the twelve-column canvas. Version 1 ordered cards flowed
 * automatically; it is migrated on read by placing those cards in order at the
 * first free spot, which reproduces the original default arrangement.
 */

export const OVERVIEW_LAYOUT_VERSION = 2 as const;
export const OVERVIEW_COLUMNS = 12;
/** One vertical grid unit. The grid gap comes from the theme. */
export const OVERVIEW_ROW_HEIGHT = 56;
export const OVERVIEW_MAX_WIDTH = 12;
export const OVERVIEW_MAX_HEIGHT = 12;
export const OVERVIEW_MAX_CARDS = 24;
/** Deepest row a card may be placed at. Generous enough for every card stacked. */
export const OVERVIEW_MAX_Y = 512;

export type OverviewCardKind =
  | "net-position"
  | "summary"
  | "accounts"
  | "upcoming"
  | "composition"
  | "trend"
  | "attention"
  | "utilization"
  | "month-totals"
  | "top-categories"
  | "top-merchants"
  | "pace"
  | "currencies";

export type OverviewCardCorner = "nw" | "ne" | "sw" | "se";

export interface OverviewCard {
  kind: OverviewCardKind;
  /** Zero-based column of the card's left edge. */
  x: number;
  /** Zero-based row of the card's top edge. */
  y: number;
  /** Width in twelve-column grid units. */
  width: number;
  /** Expanded height in row units. Stays intact while collapsed. */
  height: number;
  /** Hides the body without losing the expanded size or position. */
  collapsed: boolean;
}

export interface OverviewLayout {
  version: typeof OVERVIEW_LAYOUT_VERSION;
  cards: OverviewCard[];
}

export interface OverviewCardRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OverviewCardDefinition {
  kind: OverviewCardKind;
  title: string;
  description: string;
  defaultWidth: number;
  defaultHeight: number;
  minWidth: number;
  minHeight: number;
}

/** Catalogue order is the order used by the add-card list. */
export const OVERVIEW_CARD_ORDER: OverviewCardKind[] = [
  "net-position",
  "summary",
  "accounts",
  "upcoming",
  "composition",
  "trend",
  "attention",
  "utilization",
  "month-totals",
  "top-categories",
  "top-merchants",
  "pace",
  "currencies",
];

export const OVERVIEW_CARD_DEFINITIONS: Record<OverviewCardKind, OverviewCardDefinition> = {
  "net-position": {
    kind: "net-position",
    title: "Net position",
    description: "Cash minus card balances, with the cash and card split.",
    defaultWidth: 7,
    defaultHeight: 7,
    minWidth: 4,
    minHeight: 4,
  },
  summary: {
    kind: "summary",
    title: "Summary",
    description: "A plain-language read of the month and the top category.",
    defaultWidth: 5,
    defaultHeight: 7,
    minWidth: 4,
    minHeight: 4,
  },
  accounts: {
    kind: "accounts",
    title: "Your accounts",
    description: "Cash and card previews, with due dates.",
    defaultWidth: 7,
    defaultHeight: 7,
    minWidth: 4,
    minHeight: 6,
  },
  upcoming: {
    kind: "upcoming",
    title: "Coming up",
    description: "Card payments due in the next 14 days.",
    defaultWidth: 5,
    defaultHeight: 7,
    minWidth: 4,
    minHeight: 5,
  },
  composition: {
    kind: "composition",
    title: "Spending by category",
    description: "Where this month’s spending went.",
    defaultWidth: 5,
    defaultHeight: 5,
    minWidth: 4,
    minHeight: 3,
  },
  trend: {
    kind: "trend",
    title: "Monthly trend",
    description: "Net spending across recent months.",
    defaultWidth: 7,
    defaultHeight: 5,
    minWidth: 4,
    minHeight: 4,
  },
  attention: {
    kind: "attention",
    title: "Needs attention",
    description: "Connections, stale balances, and missing data.",
    defaultWidth: 5,
    defaultHeight: 6,
    minWidth: 4,
    minHeight: 4,
  },
  utilization: {
    kind: "utilization",
    title: "Credit utilization",
    description: "Balance against reported limits by card.",
    defaultWidth: 7,
    defaultHeight: 6,
    minWidth: 4,
    minHeight: 4,
  },
  "month-totals": {
    kind: "month-totals",
    title: "Month totals",
    description: "Purchases, refunds, fees, pending, and row counts.",
    defaultWidth: 12,
    defaultHeight: 4,
    minWidth: 4,
    minHeight: 3,
  },
  "top-categories": {
    kind: "top-categories",
    title: "Top categories",
    description: "Categories ranked by gross spending, with row counts.",
    defaultWidth: 6,
    defaultHeight: 6,
    minWidth: 4,
    minHeight: 3,
  },
  "top-merchants": {
    kind: "top-merchants",
    title: "Top merchants",
    description: "Merchants ranked by gross spending, with row counts.",
    defaultWidth: 6,
    defaultHeight: 6,
    minWidth: 4,
    minHeight: 3,
  },
  pace: {
    kind: "pace",
    title: "Spending pace",
    description: "This month against a typical month, plus your cash cushion.",
    defaultWidth: 5,
    defaultHeight: 5,
    minWidth: 4,
    minHeight: 4,
  },
  currencies: {
    kind: "currencies",
    title: "Other currencies",
    description: "Balances in other currencies, shown outside USD totals.",
    defaultWidth: 7,
    defaultHeight: 4,
    minWidth: 4,
    minHeight: 3,
  },
};

const DEFAULT_CARDS: OverviewCard[] = [
  { kind: "net-position", x: 0, y: 0, width: 7, height: 7, collapsed: false },
  { kind: "summary", x: 7, y: 0, width: 5, height: 7, collapsed: false },
  { kind: "accounts", x: 0, y: 7, width: 7, height: 7, collapsed: false },
  { kind: "upcoming", x: 7, y: 7, width: 5, height: 7, collapsed: false },
  { kind: "composition", x: 0, y: 14, width: 5, height: 5, collapsed: false },
  { kind: "trend", x: 5, y: 14, width: 7, height: 5, collapsed: false },
  { kind: "attention", x: 0, y: 19, width: 5, height: 6, collapsed: true },
  { kind: "utilization", x: 5, y: 19, width: 7, height: 6, collapsed: true },
  { kind: "month-totals", x: 0, y: 20, width: 12, height: 4, collapsed: true },
];

export function defaultOverviewLayout(): OverviewLayout {
  return { version: OVERVIEW_LAYOUT_VERSION, cards: DEFAULT_CARDS.map((card) => ({ ...card })) };
}

export const DEFAULT_OVERVIEW_LAYOUT: OverviewLayout = defaultOverviewLayout();

export function isOverviewCardKind(value: string): value is OverviewCardKind {
  return Object.prototype.hasOwnProperty.call(OVERVIEW_CARD_DEFINITIONS, value);
}

export function findOverviewCardDefinition(value: string): OverviewCardDefinition | undefined {
  return isOverviewCardKind(value) ? OVERVIEW_CARD_DEFINITIONS[value] : undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function renderedHeight(card: Pick<OverviewCard, "height" | "collapsed">): number {
  return card.collapsed ? 1 : card.height;
}

/** The footprint the grid allocates: a collapsed card occupies one row. */
export function overviewCardRect(card: OverviewCard): OverviewCardRect {
  return {
    x: card.x,
    y: card.y,
    width: card.width,
    height: renderedHeight(card),
  };
}

function rectsOverlap(a: OverviewCardRect, b: OverviewCardRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function sortCards(cards: OverviewCard[]): OverviewCard[] {
  return [...cards].sort((a, b) => a.y - b.y || a.x - b.x || a.kind.localeCompare(b.kind));
}

function findFreePosition(
  cards: OverviewCard[],
  width: number,
  height: number,
  preferredRow = 0,
): { x: number; y: number } {
  const rects = cards.map(overviewCardRect);
  const maxBottom = rects.reduce((max, rect) => Math.max(max, rect.y + rect.height), 0);
  const start = clamp(Math.trunc(preferredRow), 0, maxBottom);
  // Search from the requested row so a card added while the user is scrolled
  // down lands near what they can see. Fall back to the top when the lower
  // part of the grid has no room, and finally to a fresh row at the bottom.
  for (let y = start; y <= maxBottom; y += 1) {
    for (let x = 0; x <= OVERVIEW_COLUMNS - width; x += 1) {
      const candidate: OverviewCardRect = { x, y, width, height };
      if (!rects.some((rect) => rectsOverlap(candidate, rect))) return { x, y };
    }
  }
  for (let y = 0; y < start; y += 1) {
    for (let x = 0; x <= OVERVIEW_COLUMNS - width; x += 1) {
      const candidate: OverviewCardRect = { x, y, width, height };
      if (!rects.some((rect) => rectsOverlap(candidate, rect))) return { x, y };
    }
  }
  return { x: 0, y: maxBottom };
}

/**
 * Push overlapping cards down until the layout has no overlaps. The optional
 * priority card keeps its spot while every other card flows around it; without
 * a priority, cards are placed in reading order. Cards are never moved up here,
 * so deliberate empty space survives dragging and resizing.
 */
function resolveCollisions(cards: OverviewCard[], priorityKind?: OverviewCardKind): OverviewCard[] {
  const byKind = new Map(cards.map((card) => [card.kind, card]));
  const placed: OverviewCardRect[] = [];
  const result = new Map<OverviewCardKind, OverviewCard>();

  if (priorityKind) {
    const priority = byKind.get(priorityKind);
    if (priority) {
      result.set(priority.kind, priority);
      placed.push(overviewCardRect(priority));
    }
  }

  const others = sortCards(cards.filter((card) => card.kind !== priorityKind));
  for (const card of others) {
    const height = renderedHeight(card);
    let y = card.y;
    let moved = true;
    while (moved) {
      moved = false;
      const candidate: OverviewCardRect = { x: card.x, y, width: card.width, height };
      for (const rect of placed) {
        if (rectsOverlap(candidate, rect)) {
          y = Math.max(y, rect.y + rect.height);
          moved = true;
        }
      }
    }
    const placedCard = y === card.y ? card : { ...card, y };
    result.set(card.kind, placedCard);
    placed.push(overviewCardRect(placedCard));
  }

  return sortCards(cards.map((card) => result.get(card.kind) ?? card));
}

function placeInOrder(cards: Array<Omit<OverviewCard, "x" | "y">>): OverviewCard[] {
  const placed: OverviewCard[] = [];
  for (const card of cards) {
    const position = findFreePosition(placed, card.width, renderedHeight(card));
    placed.push({ ...card, x: position.x, y: position.y });
  }
  return placed;
}

/**
 * Turn saved settings into a layout this build can render. A missing layout
 * means the default cards, an empty saved list means the user removed every
 * card, unknown kinds are skipped, and sizes and positions are clamped. The
 * version-1 flow layout is migrated by first-fit placement in card order.
 */
export function normalizeOverviewLayout(
  stored: StoredOverviewLayout | OverviewLayout | null | undefined,
): OverviewLayout {
  if (!stored) return defaultOverviewLayout();
  if (stored.version !== 1 && stored.version !== OVERVIEW_LAYOUT_VERSION) {
    return defaultOverviewLayout();
  }

  const seen = new Set<OverviewCardKind>();
  const cleaned: Array<{
    kind: OverviewCardKind;
    width: number;
    height: number;
    collapsed: boolean;
    x?: number;
    y?: number;
  }> = [];
  for (const raw of stored.cards) {
    if (!isOverviewCardKind(raw.kind) || seen.has(raw.kind)) continue;
    if (cleaned.length >= OVERVIEW_MAX_CARDS) break;
    const definition = OVERVIEW_CARD_DEFINITIONS[raw.kind];
    seen.add(raw.kind);
    cleaned.push({
      kind: raw.kind,
      width: clamp(
        Math.trunc(Number(raw.width) || definition.defaultWidth),
        definition.minWidth,
        OVERVIEW_MAX_WIDTH,
      ),
      height: clamp(
        Math.trunc(Number(raw.height) || definition.defaultHeight),
        definition.minHeight,
        OVERVIEW_MAX_HEIGHT,
      ),
      collapsed: Boolean(raw.collapsed),
      ...(stored.version === OVERVIEW_LAYOUT_VERSION ? { x: raw.x, y: raw.y } : {}),
    });
  }
  if (cleaned.length === 0) return { version: OVERVIEW_LAYOUT_VERSION, cards: [] };

  if (stored.version === 1) {
    return {
      version: OVERVIEW_LAYOUT_VERSION,
      cards: resolveCollisions(placeInOrder(cleaned)),
    };
  }

  const positioned: OverviewCard[] = [];
  for (const card of cleaned) {
    const known =
      card.x !== undefined &&
      card.y !== undefined &&
      Number.isFinite(Number(card.x)) &&
      Number.isFinite(Number(card.y));
    if (known) {
      positioned.push({
        kind: card.kind,
        x: clamp(Math.trunc(Number(card.x)), 0, OVERVIEW_COLUMNS - card.width),
        y: clamp(Math.trunc(Number(card.y)), 0, OVERVIEW_MAX_Y),
        width: card.width,
        height: card.height,
        collapsed: card.collapsed,
      });
    } else {
      const position = findFreePosition(positioned, card.width, renderedHeight(card));
      positioned.push({
        kind: card.kind,
        x: position.x,
        y: position.y,
        width: card.width,
        height: card.height,
        collapsed: card.collapsed,
      });
    }
  }
  return { version: OVERVIEW_LAYOUT_VERSION, cards: resolveCollisions(positioned) };
}

export function layoutSignature(layout: OverviewLayout): string {
  return JSON.stringify(layout);
}

export function addOverviewCard(
  layout: OverviewLayout,
  kind: OverviewCardKind,
  preferredRow = 0,
): OverviewLayout {
  if (layout.cards.some((card) => card.kind === kind)) return layout;
  if (layout.cards.length >= OVERVIEW_MAX_CARDS) return layout;
  const definition = OVERVIEW_CARD_DEFINITIONS[kind];
  const position = findFreePosition(
    layout.cards,
    definition.defaultWidth,
    definition.defaultHeight,
    preferredRow,
  );
  const card: OverviewCard = {
    kind,
    x: position.x,
    y: clamp(position.y, 0, OVERVIEW_MAX_Y),
    width: definition.defaultWidth,
    height: definition.defaultHeight,
    collapsed: false,
  };
  return { ...layout, cards: sortCards([...layout.cards, card]) };
}

/** Re-add a removed card with its previous position, size, and collapsed state. */
export function restoreOverviewCard(layout: OverviewLayout, saved: OverviewCard): OverviewLayout {
  if (layout.cards.some((card) => card.kind === saved.kind)) return layout;
  if (layout.cards.length >= OVERVIEW_MAX_CARDS) return layout;
  const definition = OVERVIEW_CARD_DEFINITIONS[saved.kind];
  const width = clamp(saved.width, definition.minWidth, OVERVIEW_MAX_WIDTH);
  const height = clamp(saved.height, definition.minHeight, OVERVIEW_MAX_HEIGHT);
  const restored: OverviewCard = {
    kind: saved.kind,
    x: clamp(saved.x, 0, OVERVIEW_COLUMNS - width),
    y: clamp(saved.y, 0, OVERVIEW_MAX_Y),
    width,
    height,
    collapsed: saved.collapsed,
  };
  return {
    ...layout,
    cards: resolveCollisions([...layout.cards, restored], saved.kind),
  };
}

export function removeOverviewCard(layout: OverviewLayout, kind: OverviewCardKind): OverviewLayout {
  if (!layout.cards.some((card) => card.kind === kind)) return layout;
  return { ...layout, cards: layout.cards.filter((card) => card.kind !== kind) };
}

/** Collapse or expand without losing the expanded height or the card's spot. */
export function setOverviewCardCollapsed(
  layout: OverviewLayout,
  kind: OverviewCardKind,
  collapsed: boolean,
): OverviewLayout {
  const card = layout.cards.find((candidate) => candidate.kind === kind);
  if (!card || card.collapsed === collapsed) return layout;
  const cards = layout.cards.map((candidate) =>
    candidate.kind === kind ? { ...candidate, collapsed } : candidate,
  );
  return {
    ...layout,
    cards: resolveCollisions(cards, kind),
  };
}

function replaceCard(layout: OverviewLayout, card: OverviewCard): OverviewLayout {
  return {
    ...layout,
    cards: layout.cards.map((candidate) => (candidate.kind === card.kind ? card : candidate)),
  };
}

/**
 * Move a card to a snapped grid cell. Cards under the new footprint flow down
 * out of its way; empty cells elsewhere are allowed to stay empty.
 */
export function moveOverviewCardTo(
  layout: OverviewLayout,
  kind: OverviewCardKind,
  x: number,
  y: number,
): OverviewLayout {
  const card = layout.cards.find((candidate) => candidate.kind === kind);
  if (!card) return layout;
  const nextX = clamp(Math.round(x), 0, OVERVIEW_COLUMNS - card.width);
  const nextY = clamp(Math.round(y), 0, OVERVIEW_MAX_Y);
  if (nextX === card.x && nextY === card.y) return layout;
  const moved = { ...card, x: nextX, y: nextY };
  return {
    ...layout,
    cards: resolveCollisions(
      layout.cards.map((candidate) => (candidate.kind === kind ? moved : candidate)),
      kind,
    ),
  };
}

export function moveOverviewCardBy(
  layout: OverviewLayout,
  kind: OverviewCardKind,
  dx: number,
  dy: number,
): OverviewLayout {
  const card = layout.cards.find((candidate) => candidate.kind === kind);
  if (!card) return layout;
  return moveOverviewCardTo(layout, kind, card.x + dx, card.y + dy);
}

/**
 * Resize from one corner, keeping the opposite corner fixed. The corner and
 * delta are in snapped grid cells, so resize shares the grid snap with moving.
 * Growing can shove overlapping cards down; shrinking leaves other cards put.
 */
export function resizeOverviewCard(
  layout: OverviewLayout,
  kind: OverviewCardKind,
  corner: OverviewCardCorner,
  dx: number,
  dy: number,
): OverviewLayout {
  const card = layout.cards.find((candidate) => candidate.kind === kind);
  const definition = OVERVIEW_CARD_DEFINITIONS[kind];
  if (!card || !definition || card.collapsed) return layout;
  const columnDelta = Math.round(dx);
  const rowDelta = Math.round(dy);
  let left = card.x;
  let top = card.y;
  let right = card.x + card.width;
  let bottom = card.y + card.height;

  if (corner === "nw" || corner === "sw") {
    left = clamp(
      left + columnDelta,
      Math.max(0, right - OVERVIEW_MAX_WIDTH),
      right - definition.minWidth,
    );
  } else {
    right = clamp(
      right + columnDelta,
      left + definition.minWidth,
      Math.min(OVERVIEW_COLUMNS, left + OVERVIEW_MAX_WIDTH),
    );
  }
  if (corner === "nw" || corner === "ne") {
    top = clamp(
      top + rowDelta,
      Math.max(0, bottom - OVERVIEW_MAX_HEIGHT),
      bottom - definition.minHeight,
    );
  } else {
    bottom = clamp(bottom + rowDelta, top + definition.minHeight, top + OVERVIEW_MAX_HEIGHT);
  }

  const width = right - left;
  const height = bottom - top;
  if (left === card.x && top === card.y && width === card.width && height === card.height) {
    return layout;
  }
  const resized: OverviewCard = { ...card, x: left, y: top, width, height };
  return {
    ...layout,
    cards: resolveCollisions(replaceCard(layout, resized).cards, kind),
  };
}

/**
 * Pull every card up to its highest free row while preserving columns and
 * relative vertical order. This is the explicit "tidy" action; moving cards
 * manually never triggers it, so intentional gaps stay put until asked.
 */
export function tidyOverviewLayout(layout: OverviewLayout): OverviewLayout {
  const sorted = sortCards(layout.cards);
  const placed: OverviewCardRect[] = [];
  const tidied = layout.cards.map((card) => ({ ...card }));
  const byKind = new Map(tidied.map((card) => [card.kind, card]));
  let changed = false;
  for (const card of sorted) {
    const height = renderedHeight(card);
    let y = card.y;
    while (y > 0) {
      const candidate: OverviewCardRect = { x: card.x, y: y - 1, width: card.width, height };
      if (placed.some((rect) => rectsOverlap(candidate, rect))) break;
      y -= 1;
    }
    if (y !== card.y) {
      changed = true;
      const target = byKind.get(card.kind);
      if (target) target.y = y;
    }
    placed.push(overviewCardRect({ ...card, y }));
  }
  return changed ? { ...layout, cards: sortCards(tidied) } : layout;
}

export function availableOverviewCardKinds(layout: OverviewLayout): OverviewCardKind[] {
  const present = new Set(layout.cards.map((card) => card.kind));
  return OVERVIEW_CARD_ORDER.filter((kind) => !present.has(kind));
}

export function isOverviewCardHiddenByTheme(kind: OverviewCardKind, theme: Theme): boolean {
  if (kind === "composition") return theme.options.overview.composition === "hidden";
  if (kind === "trend") return theme.options.overview.trend === "hidden";
  return false;
}

export type CardWidthClass = "narrow" | "regular" | "wide";
export type CardHeightClass = "short" | "regular" | "tall";

export interface OverviewCardSize {
  columns: number;
  rows: number;
  widthClass: CardWidthClass;
  heightClass: CardHeightClass;
}

export function widthClassFor(columns: number): CardWidthClass {
  if (columns <= 4) return "narrow";
  if (columns >= 7) return "wide";
  return "regular";
}

export function heightClassFor(rows: number): CardHeightClass {
  if (rows <= 3) return "short";
  if (rows >= 7) return "tall";
  return "regular";
}

/** Rendered row/column footprint, accounting for a collapsed card taking one row. */
export function overviewCardSize(card: OverviewCard): OverviewCardSize {
  const rows = renderedHeight(card);
  return {
    columns: card.width,
    rows,
    widthClass: widthClassFor(card.width),
    heightClass: heightClassFor(rows),
  };
}

/**
 * How many fixed-height rows fit in a card of the saved row span. This is
 * deliberately conservative: it uses the row unit without the theme gap, so
 * theme spacing changes never make a card overflow. Callers pass the vertical
 * space their own header and footer need.
 */
export function cardRowCapacity(
  rows: number,
  reservedPx: number,
  rowPx: number,
  minimum = 1,
): number {
  return Math.max(minimum, Math.floor((rows * OVERVIEW_ROW_HEIGHT - reservedPx) / rowPx));
}

/**
 * A stable fallback for tests and the first paint before a ResizeObserver
 * reports the real card height. It assumes the middle of the theme gap range.
 */
export function estimatedCardBodyHeight(rows: number): number {
  return rows * OVERVIEW_ROW_HEIGHT + Math.max(0, rows - 1) * 14;
}

/** How many fixed-height rows fit in a measured card body. */
export function heightRowCapacity(
  heightPx: number,
  reservedPx: number,
  rowPx: number,
  minimum = 1,
): number {
  return Math.max(minimum, Math.floor((heightPx - reservedPx) / rowPx));
}

export function overviewCardSizeLabel(card: Pick<OverviewCard, "width" | "height">): string {
  return `${card.width} × ${card.height}`;
}

/** Spoken position for the one-based grid cell, e.g. "column 8, row 1". */
export function overviewCardPositionLabel(card: Pick<OverviewCard, "x" | "y">): string {
  return `column ${card.x + 1}, row ${card.y + 1}`;
}

/** Spoken size with explicit units, e.g. "5 columns wide by 7 rows tall". */
export function overviewCardSizeSentence(card: Pick<OverviewCard, "width" | "height">): string {
  return `${card.width} columns wide by ${card.height} rows tall`;
}

/**
 * Cards other than the primary one whose position, size, or collapsed state
 * changed between two layouts. Used to announce the ripple of a move, resize,
 * expand, or collapse in one message instead of reporting only the primary.
 */
export function changedOverviewCards(
  previous: OverviewLayout,
  next: OverviewLayout,
  exclude?: OverviewCardKind,
): OverviewCard[] {
  const before = new Map(previous.cards.map((card) => [card.kind, card]));
  return next.cards.filter((card) => {
    if (card.kind === exclude) return false;
    const prior = before.get(card.kind);
    return (
      !prior ||
      prior.x !== card.x ||
      prior.y !== card.y ||
      prior.width !== card.width ||
      prior.height !== card.height ||
      prior.collapsed !== card.collapsed
    );
  });
}

/** Concise count for the "other cards moved" half of a layout announcement. */
export function otherCardsMovedAnnouncement(count: number): string {
  return count === 1 ? "1 other card moved." : `${count} other cards moved.`;
}

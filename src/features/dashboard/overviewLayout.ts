import type { StoredOverviewLayout } from "../../lib/bridge";
import type { Theme } from "../../theme/schema";

/**
 * Overview cards are a user arrangement, not theme data. The layout is stored
 * once in encrypted settings; switching visual themes never rewrites or
 * reseeds it. Cards are unique by kind so "Add a card" always adds something
 * new, and unknown kinds from a newer build are ignored on read.
 */

export const OVERVIEW_LAYOUT_VERSION = 1 as const;
export const OVERVIEW_COLUMNS = 12;
/** One vertical grid unit. The grid gap comes from the theme. */
export const OVERVIEW_ROW_HEIGHT = 56;
export const OVERVIEW_MAX_WIDTH = 12;
export const OVERVIEW_MAX_HEIGHT = 12;
export const OVERVIEW_MAX_CARDS = 24;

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

export interface OverviewCard {
  kind: OverviewCardKind;
  /** Width in twelve-column grid units. */
  width: number;
  /** Height in row units. Stays intact while the card is collapsed. */
  height: number;
  /** Hides the body without losing the expanded size. */
  collapsed: boolean;
}

export interface OverviewLayout {
  version: typeof OVERVIEW_LAYOUT_VERSION;
  cards: OverviewCard[];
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
    minHeight: 3,
  },
  accounts: {
    kind: "accounts",
    title: "Your accounts",
    description: "Cash and card previews, with due dates.",
    defaultWidth: 7,
    defaultHeight: 7,
    minWidth: 4,
    minHeight: 3,
  },
  upcoming: {
    kind: "upcoming",
    title: "Coming up",
    description: "Card payments due in the next 14 days.",
    defaultWidth: 5,
    defaultHeight: 7,
    minWidth: 4,
    minHeight: 3,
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
    minHeight: 3,
  },
  attention: {
    kind: "attention",
    title: "Needs attention",
    description: "Connections, stale balances, and missing data.",
    defaultWidth: 5,
    defaultHeight: 6,
    minWidth: 4,
    minHeight: 3,
  },
  utilization: {
    kind: "utilization",
    title: "Credit utilization",
    description: "Balance against reported limits by card.",
    defaultWidth: 7,
    defaultHeight: 6,
    minWidth: 4,
    minHeight: 3,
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
    minHeight: 3,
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
  { kind: "net-position", width: 7, height: 7, collapsed: false },
  { kind: "summary", width: 5, height: 7, collapsed: false },
  { kind: "accounts", width: 7, height: 7, collapsed: false },
  { kind: "upcoming", width: 5, height: 7, collapsed: false },
  { kind: "composition", width: 5, height: 5, collapsed: false },
  { kind: "trend", width: 7, height: 5, collapsed: false },
  { kind: "attention", width: 5, height: 6, collapsed: true },
  { kind: "utilization", width: 7, height: 6, collapsed: true },
  { kind: "month-totals", width: 12, height: 4, collapsed: true },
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

/**
 * Turn saved settings into a layout this build can render. A missing layout
 * means the default cards, an empty saved list means the user removed every
 * card, unknown kinds are skipped, and sizes are clamped to their card bounds.
 * Duplicate kinds are dropped so React keys and card ids stay unique.
 */
export function normalizeOverviewLayout(
  stored: StoredOverviewLayout | OverviewLayout | null | undefined,
): OverviewLayout {
  if (!stored) return defaultOverviewLayout();
  if (stored.version !== OVERVIEW_LAYOUT_VERSION) return defaultOverviewLayout();
  const seen = new Set<OverviewCardKind>();
  const cards: OverviewCard[] = [];
  for (const raw of stored.cards) {
    if (!isOverviewCardKind(raw.kind) || seen.has(raw.kind)) continue;
    if (cards.length >= OVERVIEW_MAX_CARDS) break;
    const definition = OVERVIEW_CARD_DEFINITIONS[raw.kind];
    seen.add(raw.kind);
    cards.push({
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
    });
  }
  return { version: OVERVIEW_LAYOUT_VERSION, cards };
}

export function layoutSignature(layout: OverviewLayout): string {
  return JSON.stringify(layout);
}

export function addOverviewCard(layout: OverviewLayout, kind: OverviewCardKind): OverviewLayout {
  if (layout.cards.some((card) => card.kind === kind)) return layout;
  if (layout.cards.length >= OVERVIEW_MAX_CARDS) return layout;
  const definition = OVERVIEW_CARD_DEFINITIONS[kind];
  return {
    ...layout,
    cards: [
      ...layout.cards,
      {
        kind,
        width: definition.defaultWidth,
        height: definition.defaultHeight,
        collapsed: false,
      },
    ],
  };
}

export function removeOverviewCard(layout: OverviewLayout, kind: OverviewCardKind): OverviewLayout {
  if (!layout.cards.some((card) => card.kind === kind)) return layout;
  return { ...layout, cards: layout.cards.filter((card) => card.kind !== kind) };
}

export function updateOverviewCard(
  layout: OverviewLayout,
  kind: OverviewCardKind,
  patch: Partial<Pick<OverviewCard, "width" | "height" | "collapsed">>,
): OverviewLayout {
  const definition = OVERVIEW_CARD_DEFINITIONS[kind];
  let changed = false;
  const cards = layout.cards.map((card) => {
    if (card.kind !== kind) return card;
    const next: OverviewCard = {
      ...card,
      width:
        patch.width === undefined
          ? card.width
          : clamp(Math.round(patch.width), definition.minWidth, OVERVIEW_MAX_WIDTH),
      height:
        patch.height === undefined
          ? card.height
          : clamp(Math.round(patch.height), definition.minHeight, OVERVIEW_MAX_HEIGHT),
      collapsed: patch.collapsed === undefined ? card.collapsed : patch.collapsed,
    };
    if (
      next.width !== card.width ||
      next.height !== card.height ||
      next.collapsed !== card.collapsed
    ) {
      changed = true;
      return next;
    }
    return card;
  });
  return changed ? { ...layout, cards } : layout;
}

/** Swap a card with its previous or next neighbour in reading order. */
export function moveOverviewCardBy(
  layout: OverviewLayout,
  kind: OverviewCardKind,
  delta: -1 | 1,
): OverviewLayout {
  const index = layout.cards.findIndex((card) => card.kind === kind);
  const nextIndex = index + delta;
  if (index < 0 || nextIndex < 0 || nextIndex >= layout.cards.length) return layout;
  const cards = [...layout.cards];
  const [moving] = cards.splice(index, 1);
  cards.splice(nextIndex, 0, moving);
  return { ...layout, cards };
}

/**
 * Move a card onto another card. Moving forward drops it after the target;
 * moving backward drops it before the target, which makes a drag feel the same
 * in both directions.
 */
export function moveOverviewCard(
  layout: OverviewLayout,
  kind: OverviewCardKind,
  targetKind: OverviewCardKind,
): OverviewLayout {
  const from = layout.cards.findIndex((card) => card.kind === kind);
  const to = layout.cards.findIndex((card) => card.kind === targetKind);
  if (from < 0 || to < 0 || from === to) return layout;
  const cards = [...layout.cards];
  const [moving] = cards.splice(from, 1);
  const targetIndex = cards.findIndex((card) => card.kind === targetKind);
  const insertAt = from < to ? targetIndex + 1 : targetIndex;
  cards.splice(insertAt, 0, moving);
  return { ...layout, cards };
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
  const rows = card.collapsed ? 1 : card.height;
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

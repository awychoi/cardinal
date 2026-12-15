import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import {
  findOverviewCardDefinition,
  isOverviewCardHiddenByTheme,
  isOverviewCardKind,
  OVERVIEW_COLUMNS,
  OVERVIEW_MAX_HEIGHT,
  OVERVIEW_MAX_WIDTH,
  OVERVIEW_ROW_HEIGHT,
  overviewCardSize,
  type OverviewCard,
  type OverviewCardKind,
  type OverviewLayout,
} from "../overviewLayout";
import { AccountsCard } from "./AccountsCard";
import { AttentionCard } from "./AttentionCard";
import { CompositionCard } from "./CompositionCard";
import { CurrenciesCard } from "./CurrenciesCard";
import { MonthTotalsCard } from "./MonthTotalsCard";
import { NetPositionCard } from "./NetPositionCard";
import { PaceCard } from "./PaceCard";
import { RankedSpendCard } from "./RankedSpendCard";
import { SummaryCard } from "./SummaryCard";
import { TrendCard } from "./TrendCard";
import { UpcomingCard } from "./UpcomingCard";
import { UtilizationCard } from "./UtilizationCard";
import type { OverviewCardContext, OverviewCardViewProps } from "./types";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function GripIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <circle cx="5.5" cy="3.5" r="1.15" />
      <circle cx="10.5" cy="3.5" r="1.15" />
      <circle cx="5.5" cy="8" r="1.15" />
      <circle cx="10.5" cy="8" r="1.15" />
      <circle cx="5.5" cy="12.5" r="1.15" />
      <circle cx="10.5" cy="12.5" r="1.15" />
    </svg>
  );
}

function ChevronIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
      style={collapsed ? undefined : { transform: "rotate(180deg)" }}
    >
      <path d="m3.5 6 4.5 4.5L12.5 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function cardContent(
  card: OverviewCard,
  context: OverviewCardContext,
  editing: boolean,
): ReactNode {
  const size = overviewCardSize(card);
  const view: OverviewCardViewProps = { context, size, editing };
  switch (card.kind) {
    case "net-position":
      return <NetPositionCard {...view} />;
    case "summary":
      return <SummaryCard {...view} />;
    case "accounts":
      return <AccountsCard {...view} />;
    case "upcoming":
      return <UpcomingCard {...view} />;
    case "composition":
      return <CompositionCard {...view} />;
    case "trend":
      return <TrendCard {...view} />;
    case "attention":
      return <AttentionCard {...view} />;
    case "utilization":
      return <UtilizationCard {...view} />;
    case "month-totals":
      return <MonthTotalsCard {...view} />;
    case "top-categories":
      return <RankedSpendCard {...view} kind="top-categories" />;
    case "top-merchants":
      return <RankedSpendCard {...view} kind="top-merchants" />;
    case "pace":
      return <PaceCard {...view} />;
    case "currencies":
      return <CurrenciesCard {...view} />;
  }
}

interface DragState {
  kind: OverviewCardKind;
  targetKind: OverviewCardKind | null;
}

export function OverviewCardGrid({
  layout,
  editing,
  context,
  gridRef,
  onUpdateCard,
  onRemoveCard,
  onMoveCard,
  onMoveCardBy,
  announce,
}: {
  layout: OverviewLayout;
  editing: boolean;
  context: OverviewCardContext;
  gridRef: RefObject<HTMLDivElement | null>;
  onUpdateCard: (
    kind: OverviewCardKind,
    patch: Partial<Pick<OverviewCard, "width" | "height" | "collapsed">>,
  ) => void;
  onRemoveCard: (kind: OverviewCardKind) => void;
  onMoveCard: (kind: OverviewCardKind, targetKind: OverviewCardKind) => void;
  onMoveCardBy: (kind: OverviewCardKind, delta: -1 | 1) => void;
  announce: (message: string) => void;
}) {
  const [draggingKind, setDraggingKind] = useState<OverviewCardKind | null>(null);
  const [dropTargetKind, setDropTargetKind] = useState<OverviewCardKind | null>(null);
  const [gestureActive, setGestureActive] = useState(false);
  const dragRef = useRef<DragState | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  const visibleCards = editing
    ? layout.cards
    : layout.cards.filter((card) => !isOverviewCardHiddenByTheme(card.kind, context.theme));

  function startDrag(event: React.PointerEvent<HTMLButtonElement>, kind: OverviewCardKind) {
    if (event.button !== 0) return;
    event.preventDefault();
    dragCleanupRef.current?.();
    const definition = findOverviewCardDefinition(kind);
    const title = definition?.title ?? kind;
    dragRef.current = { kind, targetKind: null };
    setDraggingKind(kind);
    setDropTargetKind(null);
    setGestureActive(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is a convenience; window listeners still see the drag.
    }
    const onMove = (moveEvent: PointerEvent) => {
      const element = document
        .elementFromPoint(moveEvent.clientX, moveEvent.clientY)
        ?.closest<HTMLElement>("[data-card-kind]");
      const raw = element?.dataset.cardKind ?? null;
      const target = raw && raw !== kind && isOverviewCardKind(raw) ? raw : null;
      if (dragRef.current && dragRef.current.targetKind !== target) {
        dragRef.current.targetKind = target;
        setDropTargetKind(target);
      }
    };
    const onUp = () => {
      removeListeners();
      setGestureActive(false);
      const current = dragRef.current;
      dragRef.current = null;
      setDraggingKind(null);
      setDropTargetKind(null);
      if (current?.targetKind) {
        onMoveCard(current.kind, current.targetKind);
        const movedIndex =
          layout.cards.findIndex((card) => card.kind === current.targetKind) +
          (layout.cards.findIndex((card) => card.kind === current.kind) <
          layout.cards.findIndex((card) => card.kind === current.targetKind)
            ? 1
            : 0);
        announce(`${title} moved to position ${movedIndex + 1} of ${layout.cards.length}.`);
      }
    };
    const removeListeners = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      dragCleanupRef.current = null;
    };
    dragCleanupRef.current = removeListeners;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function handleMoveKey(event: React.KeyboardEvent<HTMLButtonElement>, kind: OverviewCardKind) {
    let delta: -1 | 1 | null = null;
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") delta = -1;
    else if (event.key === "ArrowRight" || event.key === "ArrowDown") delta = 1;
    if (delta === null) return;
    event.preventDefault();
    const index = layout.cards.findIndex((card) => card.kind === kind);
    const nextIndex = index + delta;
    if (index < 0 || nextIndex < 0 || nextIndex >= layout.cards.length) return;
    const definition = findOverviewCardDefinition(kind);
    const title = definition?.title ?? kind;
    onMoveCardBy(kind, delta);
    announce(`${title} moved to position ${nextIndex + 1} of ${layout.cards.length}.`);
  }

  function startResize(event: React.PointerEvent<HTMLButtonElement>, card: OverviewCard) {
    if (event.button !== 0) return;
    event.preventDefault();
    const definition = findOverviewCardDefinition(card.kind);
    if (!definition) return;
    const title = definition.title;
    const startX = event.clientX;
    const startY = event.clientY;
    const startWidth = card.width;
    const startHeight = card.height;
    let columnStep = 100;
    let rowStep = OVERVIEW_ROW_HEIGHT + 16;
    const grid = gridRef.current;
    if (grid) {
      const style = getComputedStyle(grid);
      const columnGap = Number.parseFloat(style.columnGap || style.gap) || 16;
      const rowGap = Number.parseFloat(style.rowGap) || columnGap;
      const gridWidth = grid.clientWidth;
      const columnWidth = (gridWidth - columnGap * (OVERVIEW_COLUMNS - 1)) / OVERVIEW_COLUMNS;
      if (columnWidth > 0) columnStep = columnWidth + columnGap;
      rowStep = OVERVIEW_ROW_HEIGHT + rowGap;
    }
    setGestureActive(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Window listeners keep the gesture working without pointer capture.
    }
    let lastWidth = startWidth;
    let lastHeight = startHeight;
    const onMove = (moveEvent: PointerEvent) => {
      const nextWidth = clamp(
        startWidth + Math.round((moveEvent.clientX - startX) / columnStep),
        definition.minWidth,
        OVERVIEW_MAX_WIDTH,
      );
      const nextHeight = clamp(
        startHeight + Math.round((moveEvent.clientY - startY) / rowStep),
        definition.minHeight,
        OVERVIEW_MAX_HEIGHT,
      );
      if (nextWidth !== lastWidth || nextHeight !== lastHeight) {
        lastWidth = nextWidth;
        lastHeight = nextHeight;
        onUpdateCard(card.kind, { width: nextWidth, height: nextHeight });
      }
    };
    const onUp = () => {
      cleanup();
      setGestureActive(false);
      if (lastWidth !== startWidth || lastHeight !== startHeight) {
        announce(`${title} resized to ${lastWidth} columns by ${lastHeight} rows.`);
      }
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function handleResizeKey(event: React.KeyboardEvent<HTMLButtonElement>, card: OverviewCard) {
    const definition = findOverviewCardDefinition(card.kind);
    if (!definition) return;
    let widthDelta = 0;
    let heightDelta = 0;
    if (event.key === "ArrowLeft") widthDelta = -1;
    else if (event.key === "ArrowRight") widthDelta = 1;
    else if (event.key === "ArrowUp") heightDelta = -1;
    else if (event.key === "ArrowDown") heightDelta = 1;
    else return;
    event.preventDefault();
    const width = clamp(card.width + widthDelta, definition.minWidth, OVERVIEW_MAX_WIDTH);
    const height = clamp(card.height + heightDelta, definition.minHeight, OVERVIEW_MAX_HEIGHT);
    if (width === card.width && height === card.height) return;
    onUpdateCard(card.kind, { width, height });
    announce(`${definition.title} resized to ${width} columns by ${height} rows.`);
  }

  function toggleCollapsed(card: OverviewCard) {
    const definition = findOverviewCardDefinition(card.kind);
    const title = definition?.title ?? card.kind;
    onUpdateCard(card.kind, { collapsed: !card.collapsed });
    announce(card.collapsed ? `Expanded ${title}.` : `Collapsed ${title}.`);
  }

  return (
    <div
      className={`overview-card-grid${editing ? " is-editing" : ""}${
        gestureActive ? " is-gesturing" : ""
      }`}
      ref={gridRef}
      style={{ "--overview-row-h": `${OVERVIEW_ROW_HEIGHT}px` } as CSSProperties}
    >
      {visibleCards.map((card) => {
        const definition = findOverviewCardDefinition(card.kind);
        if (!definition) return null;
        const size = overviewCardSize(card);
        const hiddenByTheme = isOverviewCardHiddenByTheme(card.kind, context.theme);
        const chromeVisible = editing || card.collapsed;
        return (
          <article
            key={card.kind}
            className={`overview-card${card.collapsed ? " is-collapsed" : ""}${
              editing ? " is-editing" : ""
            }${hiddenByTheme ? " is-theme-hidden" : ""}`}
            data-card-kind={card.kind}
            data-kind={card.kind}
            data-card-width={size.widthClass}
            data-card-height={size.heightClass}
            data-dragging={draggingKind === card.kind ? "true" : undefined}
            data-drop-target={dropTargetKind === card.kind ? "true" : undefined}
            style={
              {
                "--card-width": card.width,
                "--card-height": card.collapsed ? 1 : card.height,
                "--card-rows": card.height,
              } as CSSProperties
            }
            tabIndex={-1}
            aria-label={card.collapsed ? definition.title : undefined}
          >
            {chromeVisible ? (
              <div className="overview-card-chrome">
                {editing ? (
                  <button
                    type="button"
                    className="overview-card-handle"
                    data-card-handle
                    aria-label={`Reorder ${definition.title}. Drag, or use the arrow keys.`}
                    title="Drag to reorder · arrow keys move"
                    onPointerDown={(event) => startDrag(event, card.kind)}
                    onKeyDown={(event) => handleMoveKey(event, card.kind)}
                  >
                    <GripIcon />
                  </button>
                ) : null}
                <span className="overview-card-chrome-title">{definition.title}</span>
                {editing ? (
                  <span className="overview-card-size" title="Width × height in grid units">
                    {card.width} × {card.height}
                  </span>
                ) : null}
                <span className="overview-card-chrome-actions">
                  <button
                    type="button"
                    className="overview-card-collapse"
                    aria-label={
                      card.collapsed ? `Expand ${definition.title}` : `Collapse ${definition.title}`
                    }
                    aria-expanded={!card.collapsed}
                    title={card.collapsed ? "Expand card" : "Collapse card"}
                    onClick={() => toggleCollapsed(card)}
                  >
                    <ChevronIcon collapsed={card.collapsed} />
                  </button>
                  {editing ? (
                    <button
                      type="button"
                      className="overview-card-remove"
                      aria-label={`Remove ${definition.title}`}
                      title="Remove card"
                      onClick={() => onRemoveCard(card.kind)}
                    >
                      <svg
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        aria-hidden="true"
                      >
                        <path d="m3.5 3.5 9 9M12.5 3.5l-9 9" strokeLinecap="round" />
                      </svg>
                    </button>
                  ) : null}
                </span>
              </div>
            ) : null}
            {!card.collapsed ? (
              <div className="overview-card-body">{cardContent(card, context, editing)}</div>
            ) : null}
            {editing && !card.collapsed ? (
              <button
                type="button"
                className="overview-card-resize"
                aria-label={`Resize ${definition.title}. ${card.width} columns by ${card.height} rows. Drag or use the arrow keys.`}
                title="Drag to resize · arrow keys change size"
                onPointerDown={(event) => startResize(event, card)}
                onKeyDown={(event) => handleResizeKey(event, card)}
              >
                <svg
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  aria-hidden="true"
                >
                  <path
                    d="m5 11 6-6M9.5 5H11v1.5M7 11H5.5V9.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}

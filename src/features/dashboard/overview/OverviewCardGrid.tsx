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
  moveOverviewCardBy,
  moveOverviewCardTo,
  OVERVIEW_COLUMNS,
  OVERVIEW_ROW_HEIGHT,
  overviewCardSize,
  resizeOverviewCard,
  setOverviewCardCollapsed,
  type OverviewCard,
  type OverviewCardCorner,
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

function CornerIcon({ corner }: { corner: OverviewCardCorner }) {
  // The base glyph points along the bottom-left / top-right diagonal. Rotating
  // it covers the other diagonal for the top-left and bottom-right handles.
  const rotated = corner === "nw" || corner === "se";
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      aria-hidden="true"
      style={rotated ? { transform: "rotate(90deg)" } : undefined}
    >
      <path d="M4 12 12 4M4 8v4h4M8 4h4v4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const CORNERS: Array<{ corner: OverviewCardCorner; label: string }> = [
  { corner: "nw", label: "top left" },
  { corner: "ne", label: "top right" },
  { corner: "sw", label: "bottom left" },
  { corner: "se", label: "bottom right" },
];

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

export function OverviewCardGrid({
  layout,
  editing,
  context,
  gridRef,
  onSetLayout,
  onRemoveCard,
  announce,
}: {
  layout: OverviewLayout;
  editing: boolean;
  context: OverviewCardContext;
  gridRef: RefObject<HTMLDivElement | null>;
  onSetLayout: (layout: OverviewLayout) => void;
  onRemoveCard: (kind: OverviewCardKind) => void;
  announce: (message: string) => void;
}) {
  const [draggingKind, setDraggingKind] = useState<OverviewCardKind | null>(null);
  const [gestureActive, setGestureActive] = useState(false);
  const gestureCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      gestureCleanupRef.current?.();
      gestureCleanupRef.current = null;
    };
  }, []);

  const visibleCards = editing
    ? layout.cards
    : layout.cards.filter((card) => !isOverviewCardHiddenByTheme(card.kind, context.theme));

  function gridSteps(): { columnStep: number; rowStep: number } {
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
    return { columnStep, rowStep };
  }

  function startMove(event: React.PointerEvent<HTMLButtonElement>, card: OverviewCard) {
    if (event.button !== 0) return;
    event.preventDefault();
    const definition = findOverviewCardDefinition(card.kind);
    if (!definition) return;
    gestureCleanupRef.current?.();
    const baseLayout = layout;
    const startColumn = card.x;
    const startRow = card.y;
    const startX = event.clientX;
    const startY = event.clientY;
    const { columnStep, rowStep } = gridSteps();
    setDraggingKind(card.kind);
    setGestureActive(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Window listeners still receive the gesture without pointer capture.
    }
    let lastLayout = baseLayout;
    const onMove = (moveEvent: PointerEvent) => {
      const columnDelta = Math.round((moveEvent.clientX - startX) / columnStep);
      const rowDelta = Math.round((moveEvent.clientY - startY) / rowStep);
      const next = moveOverviewCardTo(
        baseLayout,
        card.kind,
        startColumn + columnDelta,
        startRow + rowDelta,
      );
      if (next !== lastLayout) {
        lastLayout = next;
        onSetLayout(next);
      }
    };
    const onUp = () => {
      removeListeners();
      setDraggingKind(null);
      setGestureActive(false);
      const placed = lastLayout.cards.find((candidate) => candidate.kind === card.kind);
      if (placed && (placed.x !== card.x || placed.y !== card.y)) {
        announce(`${definition.title} snapped to column ${placed.x + 1}, row ${placed.y + 1}.`);
      }
    };
    const removeListeners = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      gestureCleanupRef.current = null;
    };
    gestureCleanupRef.current = removeListeners;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function handleMoveKey(event: React.KeyboardEvent<HTMLButtonElement>, card: OverviewCard) {
    const definition = findOverviewCardDefinition(card.kind);
    if (!definition) return;
    let dx = 0;
    let dy = 0;
    if (event.key === "ArrowLeft") dx = -1;
    else if (event.key === "ArrowRight") dx = 1;
    else if (event.key === "ArrowUp") dy = -1;
    else if (event.key === "ArrowDown") dy = 1;
    else return;
    event.preventDefault();
    const next = moveOverviewCardBy(layout, card.kind, dx, dy);
    if (next === layout) return;
    onSetLayout(next);
    const moved = next.cards.find((candidate) => candidate.kind === card.kind);
    if (moved) {
      announce(`${definition.title} moved to column ${moved.x + 1}, row ${moved.y + 1}.`);
    }
  }

  function startResize(
    event: React.PointerEvent<HTMLButtonElement>,
    card: OverviewCard,
    corner: OverviewCardCorner,
  ) {
    if (event.button !== 0) return;
    event.preventDefault();
    const definition = findOverviewCardDefinition(card.kind);
    if (!definition) return;
    gestureCleanupRef.current?.();
    const baseLayout = layout;
    const startX = event.clientX;
    const startY = event.clientY;
    const { columnStep, rowStep } = gridSteps();
    setGestureActive(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Window listeners keep the gesture working without pointer capture.
    }
    let lastLayout = baseLayout;
    const onMove = (moveEvent: PointerEvent) => {
      const columnDelta = Math.round((moveEvent.clientX - startX) / columnStep);
      const rowDelta = Math.round((moveEvent.clientY - startY) / rowStep);
      const next = resizeOverviewCard(baseLayout, card.kind, corner, columnDelta, rowDelta);
      if (next !== lastLayout) {
        lastLayout = next;
        onSetLayout(next);
      }
    };
    const onUp = () => {
      removeListeners();
      setGestureActive(false);
      const resized = lastLayout.cards.find((candidate) => candidate.kind === card.kind);
      if (
        resized &&
        (resized.width !== card.width ||
          resized.height !== card.height ||
          resized.x !== card.x ||
          resized.y !== card.y)
      ) {
        announce(
          `${definition.title} resized to ${resized.width} columns by ${resized.height} rows at column ${resized.x + 1}, row ${resized.y + 1}.`,
        );
      }
    };
    const removeListeners = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      gestureCleanupRef.current = null;
    };
    gestureCleanupRef.current = removeListeners;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function handleResizeKey(
    event: React.KeyboardEvent<HTMLButtonElement>,
    card: OverviewCard,
    corner: OverviewCardCorner,
  ) {
    const definition = findOverviewCardDefinition(card.kind);
    if (!definition) return;
    let dx = 0;
    let dy = 0;
    if (event.key === "ArrowLeft") dx = -1;
    else if (event.key === "ArrowRight") dx = 1;
    else if (event.key === "ArrowUp") dy = -1;
    else if (event.key === "ArrowDown") dy = 1;
    else return;
    event.preventDefault();
    const next = resizeOverviewCard(layout, card.kind, corner, dx, dy);
    if (next === layout) return;
    onSetLayout(next);
    const resized = next.cards.find((candidate) => candidate.kind === card.kind);
    if (resized) {
      announce(
        `${definition.title} resized to ${resized.width} columns by ${resized.height} rows.`,
      );
    }
  }

  function toggleCollapsed(card: OverviewCard) {
    const definition = findOverviewCardDefinition(card.kind);
    const title = definition?.title ?? card.kind;
    const next = setOverviewCardCollapsed(layout, card.kind, !card.collapsed);
    if (next === layout) return;
    onSetLayout(next);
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
            data-card-x={card.x}
            data-card-y={card.y}
            data-card-width={size.widthClass}
            data-card-height={size.heightClass}
            data-dragging={draggingKind === card.kind ? "true" : undefined}
            style={
              {
                "--card-x": card.x + 1,
                "--card-y": card.y + 1,
                "--card-w": card.width,
                "--card-h": card.collapsed ? 1 : card.height,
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
                    aria-label={`Move ${definition.title}. Drag, or use the arrow keys.`}
                    title="Drag to move · snaps to the grid · arrow keys move one cell"
                    onPointerDown={(event) => startMove(event, card)}
                    onKeyDown={(event) => handleMoveKey(event, card)}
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
            {editing && !card.collapsed
              ? CORNERS.map(({ corner, label }) => (
                  <button
                    key={corner}
                    type="button"
                    className="overview-card-resize"
                    data-corner={corner}
                    aria-label={`Resize ${definition.title} from the ${label}. ${card.width} columns by ${card.height} rows. Drag or use the arrow keys.`}
                    title={`Drag to resize from the ${label} · arrow keys move this corner`}
                    onPointerDown={(event) => startResize(event, card, corner)}
                    onKeyDown={(event) => handleResizeKey(event, card, corner)}
                  >
                    <CornerIcon corner={corner} />
                  </button>
                ))
              : null}
          </article>
        );
      })}
    </div>
  );
}

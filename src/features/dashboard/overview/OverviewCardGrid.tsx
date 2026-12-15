import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import {
  changedOverviewCards,
  findOverviewCardDefinition,
  isOverviewCardHiddenByTheme,
  layoutSignature,
  moveOverviewCardTo,
  otherCardsMovedAnnouncement,
  OVERVIEW_COLUMNS,
  OVERVIEW_MAX_HEIGHT,
  OVERVIEW_MAX_WIDTH,
  OVERVIEW_MAX_Y,
  OVERVIEW_ROW_HEIGHT,
  overviewCardRect,
  overviewCardSize,
  overviewCardSizeSentence,
  resizeOverviewCard,
  type OverviewCard,
  type OverviewCardCorner,
  type OverviewCardDefinition,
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
import { nextFrame, revealElement } from "./reveal";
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

/**
 * All four corners keep a pointer handle, but only one is a keyboard tab stop
 * per card. Arrow keys move the tab stop's corner; the others stay reachable
 * by pointer and to assistive technology without multiplying tab stops.
 */
const KEYBOARD_RESIZE_CORNER: OverviewCardCorner = "se";

/** Keyboard arrow moves accumulate against one base snapshot, like a drag. */
const KEYBOARD_IDLE_MS = 1500;

/** Window-edge auto-scroll while a pointer gesture is held. */
const EDGE_ZONE_PX = 80;
const EDGE_DWELL_MS = 260;
const EDGE_MIN_STEP = 7;
const EDGE_MAX_STEP = 22;

interface DropTarget {
  kind: OverviewCardKind;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface KeySession {
  kind: OverviewCardKind;
  corner: OverviewCardCorner | null;
  baseLayout: OverviewLayout;
  lastSignature: string;
  dx: number;
  dy: number;
  lastAt: number;
}

function nowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function moveAnnouncement(title: string, card: OverviewCard, displaced: number): string {
  const base = `${title} moved to column ${card.x + 1}, row ${card.y + 1}.`;
  return displaced > 0 ? `${base} ${otherCardsMovedAnnouncement(displaced)}` : base;
}

function resizeAnnouncement(title: string, card: OverviewCard, displaced: number): string {
  const base = `${title} resized to ${card.width} columns by ${card.height} rows at column ${card.x + 1}, row ${card.y + 1}.`;
  return displaced > 0 ? `${base} ${otherCardsMovedAnnouncement(displaced)}` : base;
}

function moveBoundaryMessage(
  title: string,
  card: OverviewCard,
  requestedX: number,
  requestedY: number,
): string {
  if (requestedX < 0) return `${title} is already in the leftmost column.`;
  if (requestedX > OVERVIEW_COLUMNS - card.width) {
    return `${title} is already in the rightmost column.`;
  }
  if (requestedY < 0) return `${title} is already in the top row.`;
  if (requestedY > OVERVIEW_MAX_Y) return `${title} is already at the bottom of the grid.`;
  return `${title} is already at the edge of the grid.`;
}

function resizeBoundaryMessage(
  definition: OverviewCardDefinition,
  baseCard: OverviewCard,
  corner: OverviewCardCorner,
  dx: number,
  dy: number,
): string {
  const title = definition.title;
  const right = baseCard.x + baseCard.width;
  const bottom = baseCard.y + baseCard.height;
  if (dx !== 0) {
    if (corner === "nw" || corner === "sw") {
      const attemptedLeft = baseCard.x + dx;
      const minLeft = Math.max(0, right - OVERVIEW_MAX_WIDTH);
      const maxLeft = right - definition.minWidth;
      if (attemptedLeft < minLeft) {
        return right - OVERVIEW_MAX_WIDTH > 0
          ? `${title} is already at its maximum width of ${OVERVIEW_MAX_WIDTH} columns.`
          : `${title} is already at the left edge of the grid.`;
      }
      if (attemptedLeft > maxLeft) {
        return `${title} is already at its minimum width of ${definition.minWidth} columns.`;
      }
    } else {
      const attemptedRight = right + dx;
      const minRight = baseCard.x + definition.minWidth;
      const maxRight = Math.min(OVERVIEW_COLUMNS, baseCard.x + OVERVIEW_MAX_WIDTH);
      if (attemptedRight > maxRight) {
        return baseCard.x + OVERVIEW_MAX_WIDTH < OVERVIEW_COLUMNS
          ? `${title} is already at its maximum width of ${OVERVIEW_MAX_WIDTH} columns.`
          : `${title} is already at the right edge of the grid.`;
      }
      if (attemptedRight < minRight) {
        return `${title} is already at its minimum width of ${definition.minWidth} columns.`;
      }
    }
  }
  if (dy !== 0) {
    if (corner === "nw" || corner === "ne") {
      const attemptedTop = baseCard.y + dy;
      const minTop = Math.max(0, bottom - OVERVIEW_MAX_HEIGHT);
      const maxTop = bottom - definition.minHeight;
      if (attemptedTop < minTop) {
        return bottom - OVERVIEW_MAX_HEIGHT > 0
          ? `${title} is already at its maximum height of ${OVERVIEW_MAX_HEIGHT} rows.`
          : `${title} is already at the top edge of the grid.`;
      }
      if (attemptedTop > maxTop) {
        return `${title} is already at its minimum height of ${definition.minHeight} rows.`;
      }
    } else {
      const attemptedBottom = bottom + dy;
      const minBottom = baseCard.y + definition.minHeight;
      const maxBottom = baseCard.y + OVERVIEW_MAX_HEIGHT;
      if (attemptedBottom > maxBottom) {
        return `${title} is already at its maximum height of ${OVERVIEW_MAX_HEIGHT} rows.`;
      }
      if (attemptedBottom < minBottom) {
        return `${title} is already at its minimum height of ${definition.minHeight} rows.`;
      }
    }
  }
  return `${title} is already at its minimum size.`;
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

export function OverviewCardGrid({
  layout,
  editing,
  context,
  gridRef,
  onSetLayout,
  onRemoveCard,
  onToggleCollapsed,
  announce,
}: {
  layout: OverviewLayout;
  editing: boolean;
  context: OverviewCardContext;
  gridRef: RefObject<HTMLDivElement | null>;
  onSetLayout: (layout: OverviewLayout) => void;
  onRemoveCard: (kind: OverviewCardKind) => void;
  onToggleCollapsed: (kind: OverviewCardKind) => void;
  announce: (message: string) => void;
}) {
  const [draggingKind, setDraggingKind] = useState<OverviewCardKind | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [gestureActive, setGestureActive] = useState(false);
  const gestureCleanupRef = useRef<(() => void) | null>(null);
  const layoutRef = useRef(layout);
  const moveKeyRef = useRef<KeySession | null>(null);
  const resizeKeyRef = useRef<KeySession | null>(null);

  useEffect(() => {
    layoutRef.current = layout;
  }, [layout]);

  useEffect(() => {
    return () => {
      gestureCleanupRef.current?.();
      gestureCleanupRef.current = null;
      document.body.classList.remove("overview-gesturing");
    };
  }, []);

  // Leaving edit mode abandons any in-flight gesture and keyboard transaction.
  useEffect(() => {
    moveKeyRef.current = null;
    resizeKeyRef.current = null;
    if (!editing) gestureCleanupRef.current?.();
  }, [editing]);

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

  function resetKeySessions(kind?: OverviewCardKind) {
    if (kind === undefined) {
      moveKeyRef.current = null;
      resizeKeyRef.current = null;
      return;
    }
    if (moveKeyRef.current?.kind === kind) moveKeyRef.current = null;
    if (resizeKeyRef.current?.kind === kind) resizeKeyRef.current = null;
  }

  function moveSession(kind: OverviewCardKind, now: number): KeySession {
    const current = layoutRef.current;
    const signature = layoutSignature(current);
    const existing = moveKeyRef.current;
    if (
      existing &&
      existing.kind === kind &&
      now - existing.lastAt <= KEYBOARD_IDLE_MS &&
      existing.lastSignature === signature
    ) {
      return existing;
    }
    const session: KeySession = {
      kind,
      corner: null,
      baseLayout: current,
      lastSignature: signature,
      dx: 0,
      dy: 0,
      lastAt: now,
    };
    moveKeyRef.current = session;
    return session;
  }

  function resizeSession(
    kind: OverviewCardKind,
    corner: OverviewCardCorner,
    now: number,
  ): KeySession {
    const current = layoutRef.current;
    const signature = layoutSignature(current);
    const existing = resizeKeyRef.current;
    if (
      existing &&
      existing.kind === kind &&
      existing.corner === corner &&
      now - existing.lastAt <= KEYBOARD_IDLE_MS &&
      existing.lastSignature === signature
    ) {
      return existing;
    }
    const session: KeySession = {
      kind,
      corner,
      baseLayout: current,
      lastSignature: signature,
      dx: 0,
      dy: 0,
      lastAt: now,
    };
    resizeKeyRef.current = session;
    return session;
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

    const now = nowMs();
    const currentLayout = layoutRef.current;
    const session = moveSession(card.kind, now);
    const baseCard = session.baseLayout.cards.find((candidate) => candidate.kind === card.kind);
    if (!baseCard) {
      moveKeyRef.current = null;
      return;
    }
    const requestedX = baseCard.x + session.dx + dx;
    const requestedY = baseCard.y + session.dy + dy;
    const next = moveOverviewCardTo(session.baseLayout, card.kind, requestedX, requestedY);
    const nextCard = next.cards.find((candidate) => candidate.kind === card.kind);
    if (!nextCard) return;
    const nextSignature = layoutSignature(next);
    session.lastAt = now;
    if (nextSignature === session.lastSignature) {
      // A no-op must not swallow the arrow key: leave native scrolling alone
      // and explain the boundary in the live region instead.
      announce(moveBoundaryMessage(definition.title, baseCard, requestedX, requestedY));
      return;
    }
    event.preventDefault();
    session.dx = nextCard.x - baseCard.x;
    session.dy = nextCard.y - baseCard.y;
    session.lastSignature = nextSignature;
    layoutRef.current = next;
    onSetLayout(next);
    const displaced = changedOverviewCards(currentLayout, next, card.kind).length;
    announce(moveAnnouncement(definition.title, nextCard, displaced));
    const handle = event.currentTarget;
    nextFrame(() => {
      if (!handle.isConnected) return;
      // Only follow up while the handle still owns focus (or focus was lost to
      // the document). If the user already moved on to another control, leave
      // their focus alone.
      const active = document.activeElement;
      if (active === handle || active === null || active === document.body) {
        revealElement(handle, { block: "nearest", instant: true });
      }
    });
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

    const now = nowMs();
    const currentLayout = layoutRef.current;
    const session = resizeSession(card.kind, corner, now);
    const baseCard = session.baseLayout.cards.find((candidate) => candidate.kind === card.kind);
    if (!baseCard) {
      resizeKeyRef.current = null;
      return;
    }
    const requestedDx = session.dx + dx;
    const requestedDy = session.dy + dy;
    const next = resizeOverviewCard(
      session.baseLayout,
      card.kind,
      corner,
      requestedDx,
      requestedDy,
    );
    const resized = next.cards.find((candidate) => candidate.kind === card.kind);
    if (!resized) return;
    const nextSignature = layoutSignature(next);
    session.lastAt = now;
    if (nextSignature === session.lastSignature) {
      announce(resizeBoundaryMessage(definition, baseCard, corner, requestedDx, requestedDy));
      return;
    }
    event.preventDefault();
    session.dx =
      corner === "nw" || corner === "sw"
        ? resized.x - baseCard.x
        : resized.x + resized.width - (baseCard.x + baseCard.width);
    session.dy =
      corner === "nw" || corner === "ne"
        ? resized.y - baseCard.y
        : resized.y + resized.height - (baseCard.y + baseCard.height);
    session.lastSignature = nextSignature;
    layoutRef.current = next;
    onSetLayout(next);
    const displaced = changedOverviewCards(currentLayout, next, card.kind).length;
    announce(resizeAnnouncement(definition.title, resized, displaced));
    const handle = event.currentTarget;
    nextFrame(() => {
      if (!handle.isConnected) return;
      const active = document.activeElement;
      if (active === handle || active === null || active === document.body) {
        revealElement(handle, { block: "nearest", instant: true });
      }
    });
  }

  function startGesture(
    event: React.PointerEvent<HTMLButtonElement>,
    card: OverviewCard,
    mode: "move" | "resize",
    corner?: OverviewCardCorner,
  ) {
    if (event.button !== 0) return;
    const definition = findOverviewCardDefinition(card.kind);
    if (!definition) return;
    const grid = gridRef.current;
    if (!grid) return;
    event.preventDefault();
    gestureCleanupRef.current?.();
    resetKeySessions();
    const title = definition.title;
    const target = event.currentTarget;
    const pointerId = event.pointerId;
    const baseLayout = layoutRef.current;
    const baseCard = baseLayout.cards.find((candidate) => candidate.kind === card.kind);
    if (!baseCard) return;
    const startX = baseCard.x;
    const startY = baseCard.y;
    const startRect = grid.getBoundingClientRect();
    // Remember where the pointer grabbed the card in grid-content coordinates.
    // Every later target is computed against the grid's current rect, so a
    // wheel scroll or the edge auto-scroll loop changes the snap cell.
    const startPointer = {
      x: event.clientX - startRect.left,
      y: event.clientY - startRect.top,
    };
    let lastPointer = { x: event.clientX, y: event.clientY };
    let lastLayout = baseLayout;
    let lastSignature = layoutSignature(baseLayout);
    let finished = false;
    let rafId = 0;
    let edgeDir = 0;
    let edgeSince: number | null = null;

    if (mode === "move") setDraggingKind(card.kind);
    setGestureActive(true);
    setDropTarget(dropTargetFor(baseLayout));
    document.body.classList.add("overview-gesturing");
    try {
      target.setPointerCapture(pointerId);
    } catch {
      // Window listeners still receive the gesture without pointer capture.
    }

    function dropTargetFor(next: OverviewLayout): DropTarget | null {
      const primary = next.cards.find((candidate) => candidate.kind === card.kind);
      if (!primary) return null;
      const rect = overviewCardRect(primary);
      return { kind: card.kind, x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    }

    function computeLayout(clientX: number, clientY: number): OverviewLayout {
      const currentGrid = gridRef.current;
      if (!currentGrid) return lastLayout;
      const rect = currentGrid.getBoundingClientRect();
      const steps = gridSteps();
      const columnDelta = Math.round((clientX - rect.left - startPointer.x) / steps.columnStep);
      const rowDelta = Math.round((clientY - rect.top - startPointer.y) / steps.rowStep);
      if (mode === "move") {
        return moveOverviewCardTo(baseLayout, card.kind, startX + columnDelta, startY + rowDelta);
      }
      const resizeCorner = corner ?? "se";
      return resizeOverviewCard(baseLayout, card.kind, resizeCorner, columnDelta, rowDelta);
    }

    function tick(now: number) {
      rafId = 0;
      if (finished || edgeDir === 0 || edgeSince === null) return;
      if (now - edgeSince >= EDGE_DWELL_MS) {
        const pointerY = Math.max(0, Math.min(window.innerHeight, lastPointer.y));
        const intensity =
          edgeDir === -1
            ? Math.min(1, Math.max(0, (EDGE_ZONE_PX - pointerY) / EDGE_ZONE_PX))
            : Math.min(
                1,
                Math.max(0, (pointerY - (window.innerHeight - EDGE_ZONE_PX)) / EDGE_ZONE_PX),
              );
        const step = (EDGE_MIN_STEP + (EDGE_MAX_STEP - EDGE_MIN_STEP) * intensity) * edgeDir;
        const before = window.scrollY;
        window.scrollBy(0, step);
        if (window.scrollY !== before) applyPointer(lastPointer.x, lastPointer.y);
      }
      if (!finished && edgeDir !== 0) rafId = window.requestAnimationFrame(tick);
    }

    function updateEdge(clientY: number) {
      const dir =
        clientY <= EDGE_ZONE_PX ? -1 : clientY >= window.innerHeight - EDGE_ZONE_PX ? 1 : 0;
      if (dir === edgeDir) return;
      edgeDir = dir;
      edgeSince = dir === 0 ? null : nowMs();
      if (dir !== 0 && rafId === 0) rafId = window.requestAnimationFrame(tick);
    }

    function applyPointer(clientX: number, clientY: number) {
      lastPointer = { x: clientX, y: clientY };
      const next = computeLayout(clientX, clientY);
      const nextSignature = layoutSignature(next);
      if (nextSignature !== lastSignature) {
        lastSignature = nextSignature;
        lastLayout = next;
        layoutRef.current = next;
        onSetLayout(next);
        setDropTarget(dropTargetFor(next));
      }
      updateEdge(clientY);
    }

    function announceGestureResult(finalLayout: OverviewLayout) {
      const placed = finalLayout.cards.find((candidate) => candidate.kind === card.kind);
      const original = baseLayout.cards.find((candidate) => candidate.kind === card.kind);
      if (!placed || !original) return;
      if (mode === "move") {
        if (placed.x === original.x && placed.y === original.y) return;
        const displaced = changedOverviewCards(baseLayout, finalLayout, card.kind).length;
        announce(moveAnnouncement(title, placed, displaced));
        return;
      }
      if (
        placed.x === original.x &&
        placed.y === original.y &&
        placed.width === original.width &&
        placed.height === original.height
      ) {
        return;
      }
      const displaced = changedOverviewCards(baseLayout, finalLayout, card.kind).length;
      announce(resizeAnnouncement(title, placed, displaced));
    }

    function finish(announceResult: boolean) {
      if (finished) return;
      finished = true;
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("scroll", onScroll);
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      rafId = 0;
      try {
        if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
      } catch {
        // Pointer capture may already have been released by the browser.
      }
      document.body.classList.remove("overview-gesturing");
      gestureCleanupRef.current = null;
      if (announceResult) announceGestureResult(lastLayout);
      setDraggingKind(null);
      setGestureActive(false);
      setDropTarget(null);
    }

    function onPointerMove(moveEvent: PointerEvent) {
      if (moveEvent.pointerId !== pointerId) return;
      applyPointer(moveEvent.clientX, moveEvent.clientY);
    }

    function onScroll() {
      if (finished) return;
      applyPointer(lastPointer.x, lastPointer.y);
    }

    function onPointerUp(upEvent: PointerEvent) {
      if (upEvent.pointerId !== pointerId) return;
      finish(true);
    }

    function onPointerCancel(cancelEvent: PointerEvent) {
      if (cancelEvent.pointerId !== pointerId) return;
      finish(true);
    }

    function onWindowBlur() {
      finish(false);
    }

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("scroll", onScroll, { passive: true });
    gestureCleanupRef.current = () => finish(false);
    updateEdge(event.clientY);
  }

  return (
    <div
      className={`overview-card-grid${editing ? " is-editing" : ""}${
        gestureActive ? " is-gesturing" : ""
      }`}
      id="overview-card-grid"
      ref={gridRef}
      style={{ "--overview-row-h": `${OVERVIEW_ROW_HEIGHT}px` } as CSSProperties}
    >
      {dropTarget ? (
        <div
          className="overview-drop-target"
          aria-hidden="true"
          data-drop-kind={dropTarget.kind}
          data-drop-x={dropTarget.x}
          data-drop-y={dropTarget.y}
          data-drop-width={dropTarget.width}
          data-drop-height={dropTarget.height}
          style={
            {
              "--drop-x": dropTarget.x + 1,
              "--drop-y": dropTarget.y + 1,
              "--drop-w": dropTarget.width,
              "--drop-h": dropTarget.height,
            } as CSSProperties
          }
        />
      ) : null}
      {visibleCards.map((card) => {
        const definition = findOverviewCardDefinition(card.kind);
        if (!definition) return null;
        const size = overviewCardSize(card);
        const hiddenByTheme = isOverviewCardHiddenByTheme(card.kind, context.theme);
        const bodyId = `overview-card-body-${card.kind}`;
        const quietChrome = !editing && !card.collapsed;
        const sizeSentence = overviewCardSizeSentence(card);
        const positionSentence = `Column ${card.x + 1}, row ${card.y + 1}.`;
        const moveLabel = `Move ${definition.title}. ${
          card.collapsed ? "Collapsed. " : ""
        }${positionSentence} ${sizeSentence}. Drag, or use the arrow keys.`;
        const articleLabel = card.collapsed
          ? editing
            ? `${definition.title}, column ${card.x + 1}, row ${card.y + 1}, ${sizeSentence}`
            : definition.title
          : undefined;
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
            aria-label={articleLabel}
          >
            <div className={`overview-card-chrome${quietChrome ? " is-quiet" : ""}`}>
              {editing ? (
                <button
                  type="button"
                  className="overview-card-handle"
                  data-card-handle
                  aria-label={moveLabel}
                  title="Drag to move · snaps to the grid · arrow keys move one cell"
                  onPointerDown={(event) => startGesture(event, card, "move")}
                  onKeyDown={(event) => handleMoveKey(event, card)}
                  onBlur={() => resetKeySessions(card.kind)}
                >
                  <GripIcon />
                </button>
              ) : null}
              <span className="overview-card-chrome-title">{definition.title}</span>
              {editing ? (
                <span className="overview-card-size" title="Width × height in grid units">
                  <span aria-hidden="true">
                    {card.width} × {card.height}
                  </span>
                  <span className="sr-only">{sizeSentence}</span>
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
                  aria-controls={bodyId}
                  title={card.collapsed ? "Expand card" : "Collapse card"}
                  onClick={() => onToggleCollapsed(card.kind)}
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
            {editing && !card.collapsed
              ? CORNERS.map(({ corner, label }) => (
                  <button
                    key={corner}
                    type="button"
                    className="overview-card-resize"
                    data-corner={corner}
                    tabIndex={corner === KEYBOARD_RESIZE_CORNER ? 0 : -1}
                    aria-label={`Resize ${definition.title} from the ${label}. ${
                      card.width
                    } columns by ${card.height} rows. Column ${card.x + 1}, row ${
                      card.y + 1
                    }. Drag or use the arrow keys.`}
                    title={`Drag to resize from the ${label} · arrow keys move this corner`}
                    onPointerDown={(event) => startGesture(event, card, "resize", corner)}
                    onKeyDown={(event) => handleResizeKey(event, card, corner)}
                    onBlur={() => resetKeySessions(card.kind)}
                  >
                    <CornerIcon corner={corner} />
                  </button>
                ))
              : null}
            <div
              className="overview-card-body"
              id={bodyId}
              hidden={card.collapsed}
              inert={editing ? true : undefined}
            >
              {!card.collapsed ? cardContent(card, context, editing) : null}
            </div>
          </article>
        );
      })}
    </div>
  );
}

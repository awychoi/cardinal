import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { command, type Dashboard, type SpendHistory } from "../../lib/bridge";
import { friendlyError } from "../../lib/bridge/errors";
import {
  formatDateOnly,
  formatMoney,
  formatMonthRange,
  monthLabel,
  monthName,
} from "../../lib/formatting";
import { Button } from "../../components/Button";
import type { Theme, ThemeMode } from "../../theme/schema";
import { buildComposition, toChartData } from "./charts";
import { OverviewCardGrid } from "./overview/OverviewCardGrid";
import { buildAttentionItems } from "./overview/attention";
import { focusAndReveal, nextFrame, revealElement } from "./overview/reveal";
import { useOverviewAnnouncer } from "./overview/useOverviewAnnouncer";
import type { OverviewCardContext } from "./overview/types";
import {
  addOverviewCard,
  availableOverviewCardKinds,
  changedOverviewCards,
  defaultOverviewLayout,
  isOverviewCardHiddenByTheme,
  layoutSignature,
  normalizeOverviewLayout,
  otherCardsMovedAnnouncement,
  OVERVIEW_CARD_DEFINITIONS,
  OVERVIEW_ROW_HEIGHT,
  removeOverviewCard,
  restoreOverviewCard,
  setOverviewCardCollapsed,
  tidyOverviewLayout,
  type OverviewCard,
  type OverviewCardKind,
  type OverviewLayout,
} from "./overviewLayout";
import { createOverviewExpansionStore, type OverviewExpansionStore } from "./overviewExpansion";
import { buildWealthModel, quickRead, topCategorySignal } from "./wealthModel";
import "./overview.css";
import "./overview/edit.css";

export function OverviewView({
  dashboard,
  theme,
  mode = "light",
  readOnly = false,
  onAddAccount,
  onOpenAccounts,
  onOpenSettings,
  onOpenSettingsAccounts,
  onOpenTransactions,
  onOpenAccount,
  dismissedMissingBalance = false,
  onDismissMissingBalance,
  onRestoreMissingBalance,
  overviewLayout,
  onOverviewLayoutChange,
  expansionStore,
  onOpenClose,
  monthClosed = false,
}: {
  dashboard: Dashboard;
  theme: Theme;
  mode?: ThemeMode;
  /** Demo ledgers cannot add accounts, so add-account CTAs are hidden. */
  readOnly?: boolean;
  onAddAccount: () => void;
  onOpenAccounts: () => void;
  onOpenSettings: () => void;
  /** Settings → Accounts, used by the missing-balance review action. */
  onOpenSettingsAccounts?: () => void;
  onOpenTransactions: () => void;
  onOpenAccount?: (accountId: string) => void;
  dismissedMissingBalance?: boolean;
  onDismissMissingBalance?: () => void;
  onRestoreMissingBalance?: () => void;
  overviewLayout?: OverviewLayout;
  onOverviewLayoutChange?: (layout: OverviewLayout) => void;
  /**
   * Ephemeral expand/collapse history owned by the shell so it survives view
   * switches. Tests and standalone renders get a local store when omitted.
   */
  expansionStore?: OverviewExpansionStore;
  /** Opens The Close for the selected month. Offered on completed months. */
  onOpenClose?: () => void;
  monthClosed?: boolean;
}) {
  const { summary, overview } = dashboard;
  const [history, setHistory] = useState<SpendHistory | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const { liveRef, announce } = useOverviewAnnouncer();
  const [visibleStatus, setVisibleStatus] = useState("");
  const [resetConfirm, setResetConfirm] = useState(false);
  const [undoLayout, setUndoLayout] = useState<{
    layout: OverviewLayout;
    removedCards: Map<OverviewCardKind, OverviewCard>;
  } | null>(null);
  const [localLayout, setLocalLayout] = useState<OverviewLayout>(() =>
    normalizeOverviewLayout(overviewLayout),
  );
  const editPanelRef = useRef<HTMLElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const localExpansionRef = useRef<OverviewExpansionStore | null>(null);
  localExpansionRef.current ??= createOverviewExpansionStore();
  const expansion = expansionStore ?? localExpansionRef.current;
  // Removing a card remembers its exact arrangement so adding it again is
  // predictable instead of dropping it at a default spot.
  const removedCardsRef = useRef(new Map<OverviewCardKind, OverviewCard>());
  const pendingAttentionFocusRef = useRef<"dismiss" | "restore" | null>(null);

  const controlled = overviewLayout !== undefined && onOverviewLayoutChange !== undefined;
  const layout = controlled ? normalizeOverviewLayout(overviewLayout) : localLayout;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const composition = useMemo(
    () => toChartData(buildComposition(summary.categories, theme.options.overview.topCategories)),
    [summary.categories, theme.options.overview.topCategories],
  );
  const model = useMemo(() => buildWealthModel(dashboard, history), [dashboard, history]);
  const readItems = useMemo(() => quickRead(model, dashboard), [model, dashboard]);
  const topSignal = useMemo(() => topCategorySignal(summary.categories), [summary.categories]);
  const attention = buildAttentionItems({
    dashboard,
    model,
    dismissedMissingBalance,
    onOpenSettings,
    onOpenAccounts,
    onOpenSettingsAccounts: onOpenSettingsAccounts ?? onOpenSettings,
  });
  const visibleAttention = attention.slice(0, 3);
  const cardsNeedingHistory = layout.cards.filter((card) => {
    if (card.collapsed) return false;
    if (isOverviewCardHiddenByTheme(card.kind, theme)) return false;
    return card.kind === "summary" || card.kind === "pace" || card.kind === "trend";
  });
  const needsHistory = cardsNeedingHistory.length > 0;

  useEffect(() => {
    if (!needsHistory) {
      setHistory(null);
      setHistoryError(null);
      setHistoryLoading(false);
      return;
    }
    let cancelled = false;
    setHistoryLoading(true);
    setHistoryError(null);
    (async () => {
      try {
        const result = await command("spend_history", {
          months: theme.options.overview.trendMonths,
          endMonth: dashboard.month,
        });
        if (!cancelled) setHistory(result);
      } catch (error) {
        if (!cancelled) {
          setHistoryError(friendlyError(error));
          setHistory(null);
        }
      } finally {
        if (!cancelled) setHistoryLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dashboard.month, needsHistory, summary, theme.options.overview.trendMonths]);

  function changeLayout(next: OverviewLayout) {
    if (layoutSignature(next) === layoutSignature(layoutRef.current)) return;
    layoutRef.current = next;
    // Any other arrangement change ends the one-step undo window.
    setUndoLayout(null);
    setVisibleStatus("");
    if (controlled) onOverviewLayoutChange?.(next);
    else setLocalLayout(next);
  }

  const beginEditMode = useCallback(() => {
    setEditing(true);
    setResetConfirm(false);
    setUndoLayout(null);
    setVisibleStatus("");
    announce("Editing the overview. Arrange your overview opened.");
    nextFrame(() => focusAndReveal(editPanelRef.current, "nearest"));
  }, [announce]);

  const finishEditMode = useCallback(() => {
    setEditing(false);
    setResetConfirm(false);
    setUndoLayout(null);
    setVisibleStatus("");
    announce("Finished editing the overview.");
    nextFrame(() => {
      revealElement(document.getElementById("overview-edit-toggle"), { block: "nearest" });
    });
  }, [announce]);

  function toggleEditMode() {
    if (editing) finishEditMode();
    else beginEditMode();
  }

  function focusEditControl(selector: string) {
    nextFrame(() => {
      editPanelRef.current?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    });
  }

  function handleRemoveCard(kind: OverviewCardKind) {
    const definition = OVERVIEW_CARD_DEFINITIONS[kind];
    const current = layoutRef.current;
    const removedCard = current.cards.find((card) => card.kind === kind);
    const remaining = current.cards.filter((card) => card.kind !== kind);
    const removedIndex = current.cards.findIndex((card) => card.kind === kind);
    const nextCard = remaining[Math.min(removedIndex, remaining.length - 1)];
    expansion.clear();
    if (removedCard) removedCardsRef.current.set(kind, { ...removedCard });
    const previousRemoved = new Map(removedCardsRef.current);
    changeLayout(removeOverviewCard(current, kind));
    if (layoutSignature(layoutRef.current) !== layoutSignature(current)) {
      setUndoLayout({ layout: current, removedCards: previousRemoved });
    }
    announce(`Removed ${definition.title}.`);
    setVisibleStatus(`Removed ${definition.title}.`);
    nextFrame(() => {
      const target = nextCard
        ? document.querySelector<HTMLElement>(
            `[data-card-kind="${nextCard.kind}"] [data-card-handle]`,
          )
        : document.getElementById(`overview-add-card-${kind}`);
      if (target) revealElement(target, { block: "nearest", instant: true });
    });
  }

  function handleAddCard(kind: OverviewCardKind) {
    const current = layoutRef.current;
    const clickedIndex = availableOverviewCardKinds(current).indexOf(kind);
    const grid = gridRef.current;
    let preferredRow = 0;
    if (grid) {
      const rect = grid.getBoundingClientRect();
      const style = getComputedStyle(grid);
      const rowGap = Number.parseFloat(style.rowGap) || 16;
      const rowStep = OVERVIEW_ROW_HEIGHT + rowGap;
      const dock = editPanelRef.current?.closest<HTMLElement>(".overview-edit-dock");
      const topInset = (dock?.getBoundingClientRect().bottom ?? 0) + 8;
      const visibleTop = Math.max(rect.top, topInset);
      preferredRow = Math.max(0, Math.floor((visibleTop - rect.top) / rowStep));
    }
    const saved = removedCardsRef.current.get(kind);
    const next = saved
      ? restoreOverviewCard(current, saved)
      : addOverviewCard(current, kind, preferredRow);
    if (layoutSignature(next) === layoutSignature(current)) return;
    changeLayout(next);
    removedCardsRef.current.delete(kind);
    const addedMessage = `Added ${OVERVIEW_CARD_DEFINITIONS[kind].title} card.`;
    announce(addedMessage);
    setVisibleStatus(addedMessage);
    nextFrame(() => {
      // The clicked chip disappears once the card exists; land focus on the
      // next add chip so several cards can be added without leaving the panel.
      const chips = Array.from(document.querySelectorAll<HTMLElement>(".overview-add-card"));
      const chip = chips[Math.min(Math.max(clickedIndex, 0), chips.length - 1)];
      if (chip) chip.focus({ preventScroll: true });
      else editPanelRef.current?.focus({ preventScroll: true });
    });
  }

  function armResetLayout() {
    const current = layoutRef.current;
    if (layoutSignature(current) === layoutSignature(defaultOverviewLayout())) {
      const message = "Already using the default layout.";
      announce(message);
      setVisibleStatus(message);
      return;
    }
    setResetConfirm(true);
    focusEditControl("[data-overview-reset-confirm]");
  }

  function cancelResetLayout() {
    setResetConfirm(false);
    focusEditControl("[data-overview-reset-trigger]");
  }

  function handleResetLayout() {
    const current = layoutRef.current;
    const previousRemoved = new Map(removedCardsRef.current);
    setResetConfirm(false);
    expansion.clear();
    removedCardsRef.current.clear();
    changeLayout(defaultOverviewLayout());
    announce("Reset to the default card arrangement.");
    setVisibleStatus("Reset to the default card arrangement.");
    if (layoutSignature(layoutRef.current) !== layoutSignature(defaultOverviewLayout())) return;
    setUndoLayout({ layout: current, removedCards: previousRemoved });
    nextFrame(() => editPanelRef.current?.focus({ preventScroll: true }));
  }

  function handleUndoLayout() {
    if (!undoLayout) return;
    const restored = undoLayout.layout;
    changeLayout(restored);
    for (const card of restored.cards) removedCardsRef.current.delete(card.kind);
    removedCardsRef.current = new Map(undoLayout.removedCards);
    for (const card of restored.cards) removedCardsRef.current.delete(card.kind);
    setUndoLayout(null);
    setResetConfirm(false);
    const message = "Restored the previous layout.";
    announce(message);
    setVisibleStatus(message);
    nextFrame(() => editPanelRef.current?.focus({ preventScroll: true }));
  }

  function handleTidyLayout() {
    const current = layoutRef.current;
    const next = tidyOverviewLayout(current);
    const changed = layoutSignature(next) !== layoutSignature(current);
    expansion.clear();
    if (changed) {
      changeLayout(next);
    }
    const message = changed ? "Tidied up the overview cards." : "No empty rows to tidy.";
    announce(message);
    setVisibleStatus(message);
  }

  function handleToggleCollapsed(kind: OverviewCardKind) {
    const definition = OVERVIEW_CARD_DEFINITIONS[kind];
    const current = layoutRef.current;
    const card = current.cards.find((candidate) => candidate.kind === kind);
    if (!card) return;
    let next: OverviewLayout;
    if (card.collapsed) {
      next = setOverviewCardCollapsed(current, kind, false);
      if (layoutSignature(next) === layoutSignature(current)) return;
      expansion.recordExpansion(current, next, kind);
    } else {
      next = expansion.collapse(current, kind);
    }
    if (layoutSignature(next) === layoutSignature(current)) return;
    changeLayout(next);
    const displaced = changedOverviewCards(current, next, kind).length;
    const verb = card.collapsed ? "Expanded" : "Collapsed";
    const message = `${verb} ${definition.title}.${displaced > 0 ? ` ${otherCardsMovedAnnouncement(displaced)}` : ""}`;
    announce(message);
  }

  function handleDismissMissingBalance() {
    if (!onDismissMissingBalance) return;
    pendingAttentionFocusRef.current = "dismiss";
    announce("Missing-balance warning dismissed.");
    onDismissMissingBalance();
  }

  function handleRestoreMissingBalance() {
    if (!onRestoreMissingBalance) return;
    pendingAttentionFocusRef.current = "restore";
    announce("Missing-balance warning restored.");
    onRestoreMissingBalance();
  }

  function revealAttention() {
    const current = layoutRef.current;
    const existing = current.cards.find((card) => card.kind === "attention");
    if (!existing) {
      const next = addOverviewCard(current, "attention");
      if (layoutSignature(next) !== layoutSignature(current)) {
        changeLayout(next);
        announce("Added Needs attention card.");
      }
    } else if (existing.collapsed) {
      handleToggleCollapsed("attention");
    }
    nextFrame(() => {
      const card = gridRef.current?.querySelector<HTMLElement>('[data-card-kind="attention"]');
      focusAndReveal(card ?? null);
    });
  }

  useEffect(() => {
    if (!editing) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      event.preventDefault();
      finishEditMode();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editing, finishEditMode]);

  // Dismissing or restoring the missing-balance warning changes its controls
  // while focus is on one of them. Land focus on the next meaningful control
  // once the new layout has rendered, so it never falls back to the body.
  useEffect(() => {
    const pending = pendingAttentionFocusRef.current;
    if (!pending) return;
    if (pending === "dismiss" && !dismissedMissingBalance) return;
    if (pending === "restore" && dismissedMissingBalance) return;
    pendingAttentionFocusRef.current = null;
    nextFrame(() => {
      const attentionCard = gridRef.current?.querySelector<HTMLElement>(
        '[data-card-kind="attention"]',
      );
      const stripMain = document.querySelector<HTMLElement>(".attention-strip-main");
      const stripDismiss = document.querySelector<HTMLElement>(".attention-strip-dismiss");
      let target: HTMLElement | null = null;
      if (pending === "dismiss") {
        target =
          attentionCard?.querySelector<HTMLElement>(".attention-item button") ??
          stripMain ??
          stripDismiss;
      } else {
        target =
          attentionCard?.querySelector<HTMLElement>(".attention-dismiss") ??
          stripDismiss ??
          stripMain;
      }
      if (target) revealElement(target, { block: "nearest" });
      else document.getElementById("overview-title")?.focus({ preventScroll: true });
    });
  }, [dismissedMissingBalance]);

  if (overview.accounts.length === 0) {
    return (
      <section className="empty-state" aria-labelledby="overview-title">
        <p className="eyebrow">Get started</p>
        <h1 id="overview-title">Add your first account.</h1>
        <p className="muted">
          Add a bank account or a card. Your balances and spending will show up here.
        </p>
        {readOnly ? (
          <p className="fine-print">Demo accounts are read-only.</p>
        ) : (
          <Button variant="primary" onClick={onAddAccount}>
            Add account
          </Button>
        )}
      </section>
    );
  }

  const asOf = formatDateOnly(overview.upcoming.asOfDate);
  const availableKinds = availableOverviewCardKinds(layout);
  const visibleThemeCards = layout.cards.filter(
    (card) => !isOverviewCardHiddenByTheme(card.kind, theme),
  );
  const context: OverviewCardContext = {
    dashboard,
    theme,
    mode,
    model,
    history,
    historyLoading,
    historyError,
    composition,
    readItems,
    topSignal,
    attention,
    dismissedMissingBalance,
    readOnly,
    onAddAccount,
    onOpenAccounts,
    onOpenSettings,
    onOpenTransactions,
    onOpenAccount,
    onDismissMissingBalance: onDismissMissingBalance ? handleDismissMissingBalance : undefined,
    onRestoreMissingBalance: onRestoreMissingBalance ? handleRestoreMissingBalance : undefined,
    onEditOverview: beginEditMode,
  };
  const showEmptyCards = layout.cards.length === 0 || (!editing && visibleThemeCards.length === 0);
  const hasAttentionCard = layout.cards.some((card) => card.kind === "attention");

  return (
    <section className="dashboard overview wealth-overview" aria-labelledby="overview-title">
      <div className={`overview-edit-dock${editing ? " is-editing" : ""}`}>
        <header className="page-heading overview-heading">
          <div>
            <p className="eyebrow">
              <span className="eyebrow-dot" aria-hidden="true" />
              Balances
            </p>
            <h1 id="overview-title" tabIndex={-1}>
              Overview
            </h1>
            <p className="muted">
              {monthLabel(dashboard.month)} activity ·{" "}
              {formatMonthRange(dashboard.startDate, dashboard.endDateExclusive)}
            </p>
          </div>
          <div className="heading-actions overview-heading-actions">
            <span className="asof-chip" title="Current balances do not change with the month.">
              Balances as of {asOf}
            </span>
            {onOpenClose && dashboard.month < dashboard.currentMonth ? (
              <Button
                variant="secondary"
                onClick={onOpenClose}
                aria-label={`Open The Close for ${monthLabel(dashboard.month)}`}
              >
                {monthClosed ? "The Close" : `Close ${monthName(dashboard.month)}`}
              </Button>
            ) : null}
            <Button
              id="overview-edit-toggle"
              variant={editing ? "primary" : "secondary"}
              onClick={toggleEditMode}
              aria-pressed={editing}
              aria-controls="overview-edit-panel overview-card-grid"
            >
              {editing ? "Done" : "Edit layout"}
            </Button>
            {readOnly ? null : (
              <Button variant="secondary" onClick={onAddAccount}>
                Add account
              </Button>
            )}
          </div>
        </header>

        <section
          id="overview-edit-panel"
          className="overview-edit-panel"
          aria-labelledby="overview-edit-title"
          ref={editPanelRef}
          tabIndex={-1}
          hidden={!editing}
        >
          <div className="overview-edit-copy">
            <p className="eyebrow">Edit layout</p>
            <h2 id="overview-edit-title">Arrange your overview</h2>
            <p>
              Drag a card by its handle to snap it into any grid cell, or focus the handle and use
              the arrow keys. Drag a corner to resize, or focus the card's resize handle and use the
              arrow keys; taller and wider cards reveal more of their data.
            </p>
          </div>
          <div className="overview-edit-library">
            <span className="overview-edit-library-label">Add a card</span>
            {availableKinds.length > 0 ? (
              <div className="overview-add-list" role="group" aria-label="Cards you can add">
                {availableKinds.map((kind) => {
                  const definition = OVERVIEW_CARD_DEFINITIONS[kind];
                  return (
                    <button
                      key={kind}
                      id={`overview-add-card-${kind}`}
                      type="button"
                      className="overview-add-card"
                      aria-label={`Add ${definition.title} card`}
                      title={definition.description}
                      onClick={() => handleAddCard(kind)}
                    >
                      <span aria-hidden="true">+</span>
                      <span>{definition.title}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="fine-print">Every card is already on the overview.</p>
            )}
          </div>
          <div className="overview-edit-actions">
            <Button
              variant="ghost"
              className="btn-small"
              onClick={handleTidyLayout}
              title="Move cards up to close empty rows"
            >
              Tidy up
            </Button>
            {resetConfirm ? (
              <span
                className="overview-reset-confirm"
                role="group"
                aria-label="Confirm layout reset"
              >
                <span>Reset layout?</span>
                <Button
                  variant="danger"
                  className="btn-small"
                  data-overview-reset-confirm
                  onClick={handleResetLayout}
                >
                  Reset
                </Button>
                <Button variant="ghost" className="btn-small" onClick={cancelResetLayout}>
                  Cancel
                </Button>
              </span>
            ) : (
              <Button
                variant="ghost"
                className="btn-small"
                data-overview-reset-trigger
                onClick={armResetLayout}
                title="Reset to the default card arrangement"
              >
                Reset layout
              </Button>
            )}
          </div>
          {/* Always render the feedback row while editing so a status or Undo
              appearing (or clearing when a gesture starts) never changes the
              edit dock's height and shifts the grid under an in-flight drag. */}
          <div className="overview-edit-feedback">
            <p className="overview-edit-status" id="overview-edit-status">
              {visibleStatus}
            </p>
            <Button
              variant="ghost"
              className={`btn-small${undoLayout ? "" : " overview-edit-undo-placeholder"}`}
              aria-describedby="overview-edit-status"
              aria-hidden={undoLayout ? undefined : true}
              disabled={!undoLayout}
              tabIndex={undoLayout ? undefined : -1}
              onClick={handleUndoLayout}
            >
              Undo
            </Button>
          </div>
        </section>
      </div>

      <span ref={liveRef} className="sr-only" role="status" aria-live="polite" />

      {visibleAttention.length > 0 && !hasAttentionCard ? (
        <div className="attention-strip">
          <button type="button" className="attention-strip-main" onClick={revealAttention}>
            <span className="attention-strip-mark" aria-hidden="true">
              !
            </span>
            <span className="attention-strip-copy">
              <strong>{visibleAttention[0].title}</strong>
              <span>
                {visibleAttention.length > 1
                  ? `${attention.length - 1} more item${
                      attention.length - 1 === 1 ? "" : "s"
                    } need attention.`
                  : "1 item needs attention."}
              </span>
            </span>
            <span className="attention-strip-cta">Review →</span>
          </button>
          {visibleAttention[0].id === "missing" && onDismissMissingBalance ? (
            <button
              type="button"
              className="attention-strip-dismiss"
              aria-label="Dismiss missing-balance warning"
              title="Dismiss this warning"
              onClick={handleDismissMissingBalance}
            >
              ×
            </button>
          ) : null}
        </div>
      ) : null}

      {showEmptyCards ? (
        <section className="overview-empty-cards" aria-labelledby="overview-empty-title">
          <p className="eyebrow">Your overview</p>
          <h2 id="overview-empty-title">
            {layout.cards.length === 0
              ? "No cards yet."
              : "This theme hides every card in your layout."}
          </h2>
          <p className="muted">
            {layout.cards.length === 0
              ? editing
                ? "Pick a card from the panel above to add it."
                : "Add cards to bring balances, spending, and attention back into view."
              : "Switch themes to see them again, or edit the layout to add other cards."}
          </p>
          {!editing && layout.cards.length === 0 ? (
            <Button variant="primary" onClick={beginEditMode}>
              Edit layout
            </Button>
          ) : null}
        </section>
      ) : (
        <OverviewCardGrid
          layout={layout}
          editing={editing}
          context={context}
          gridRef={gridRef}
          onSetLayout={changeLayout}
          onRemoveCard={handleRemoveCard}
          onToggleCollapsed={handleToggleCollapsed}
          announce={announce}
        />
      )}

      <footer className="overview-footnote">
        <p className="fine-print">
          Balances and upcoming payments as of {formatDateOnly(overview.upcoming.asOfDate)}; the
          selected month does not change them.
        </p>
        {overview.balances.otherCurrency.length > 0 ? (
          <p className="fine-print overview-currency-note">
            Other currencies are shown separately and never summed with USD:{" "}
            {overview.balances.otherCurrency
              .map(([currency, value]) => `${formatMoney(value, currency)} ${currency}`)
              .join(", ")}
            .
          </p>
        ) : null}
      </footer>
    </section>
  );
}

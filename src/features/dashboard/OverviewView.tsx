import { useEffect, useMemo, useRef, useState } from "react";
import { command, type Dashboard, type SpendHistory } from "../../lib/bridge";
import { friendlyError } from "../../lib/bridge/errors";
import { formatDateOnly, formatMoney, formatMonthRange, monthLabel } from "../../lib/formatting";
import { Button } from "../../components/Button";
import type { Theme, ThemeMode } from "../../theme/schema";
import { buildComposition, toChartData } from "./charts";
import { OverviewCardGrid } from "./overview/OverviewCardGrid";
import { buildAttentionItems } from "./overview/attention";
import type { OverviewCardContext } from "./overview/types";
import {
  addOverviewCard,
  availableOverviewCardKinds,
  defaultOverviewLayout,
  isOverviewCardHiddenByTheme,
  normalizeOverviewLayout,
  OVERVIEW_CARD_DEFINITIONS,
  removeOverviewCard,
  setOverviewCardCollapsed,
  tidyOverviewLayout,
  type OverviewCardKind,
  type OverviewLayout,
} from "./overviewLayout";
import { buildWealthModel, quickRead, topCategorySignal } from "./wealthModel";
import "./overview.css";
import "./overview/edit.css";

function calmMotion(): boolean {
  return (
    document.documentElement.dataset.motion === "calm" ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}

function nextFrame(callback: () => void): void {
  if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(callback);
  else window.setTimeout(callback, 0);
}

function focusAndReveal(element: HTMLElement | null): void {
  if (!element) return;
  element.focus({ preventScroll: true });
  element.scrollIntoView?.({
    behavior: calmMotion() ? "auto" : "smooth",
    block: "start",
  });
}

export function OverviewView({
  dashboard,
  theme,
  mode = "light",
  onAddAccount,
  onOpenAccounts,
  onOpenSettings,
  onOpenTransactions,
  onOpenAccount,
  dismissedMissingBalance = false,
  onDismissMissingBalance,
  onRestoreMissingBalance,
  overviewLayout,
  onOverviewLayoutChange,
}: {
  dashboard: Dashboard;
  theme: Theme;
  mode?: ThemeMode;
  onAddAccount: () => void;
  onOpenAccounts: () => void;
  onOpenSettings: () => void;
  onOpenTransactions: () => void;
  onOpenAccount?: (accountId: string) => void;
  dismissedMissingBalance?: boolean;
  onDismissMissingBalance?: () => void;
  onRestoreMissingBalance?: () => void;
  overviewLayout?: OverviewLayout;
  onOverviewLayoutChange?: (layout: OverviewLayout) => void;
}) {
  const { summary, overview } = dashboard;
  const [history, setHistory] = useState<SpendHistory | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [layoutMessage, setLayoutMessage] = useState("");
  const [localLayout, setLocalLayout] = useState<OverviewLayout>(() =>
    normalizeOverviewLayout(overviewLayout),
  );
  const editPanelRef = useRef<HTMLElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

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
    if (next === layoutRef.current) return;
    layoutRef.current = next;
    if (controlled) onOverviewLayoutChange?.(next);
    else setLocalLayout(next);
  }

  function beginEditMode(focusPanel = false) {
    setEditing(true);
    if (focusPanel) {
      nextFrame(() => focusAndReveal(editPanelRef.current));
    }
  }

  function toggleEditMode() {
    if (editing) {
      setEditing(false);
      setLayoutMessage("Finished editing the overview.");
    } else {
      beginEditMode(false);
    }
  }

  function handleRemoveCard(kind: OverviewCardKind) {
    const definition = OVERVIEW_CARD_DEFINITIONS[kind];
    const remaining = layout.cards.filter((card) => card.kind !== kind);
    const removedIndex = layout.cards.findIndex((card) => card.kind === kind);
    const nextCard = remaining[Math.min(removedIndex, remaining.length - 1)];
    changeLayout(removeOverviewCard(layout, kind));
    setLayoutMessage(`Removed ${definition.title}.`);
    nextFrame(() => {
      const target = nextCard
        ? document.querySelector<HTMLElement>(
            `[data-card-kind="${nextCard.kind}"] [data-card-handle]`,
          )
        : document.getElementById(`overview-add-card-${kind}`);
      target?.focus();
    });
  }

  function handleAddCard(kind: OverviewCardKind) {
    const next = addOverviewCard(layout, kind);
    if (next === layout) return;
    changeLayout(next);
    setLayoutMessage(`Added ${OVERVIEW_CARD_DEFINITIONS[kind].title} card.`);
    nextFrame(() => {
      const card = document.querySelector<HTMLElement>(`[data-card-kind="${kind}"]`);
      const handle = card?.querySelector<HTMLElement>("[data-card-handle]");
      card?.scrollIntoView?.({
        behavior: calmMotion() ? "auto" : "smooth",
        block: "center",
      });
      handle?.focus({ preventScroll: true });
    });
  }

  function handleRestoreDefaults() {
    changeLayout(defaultOverviewLayout());
    setLayoutMessage("Restored the default overview cards.");
    nextFrame(() => editPanelRef.current?.focus({ preventScroll: true }));
  }

  function handleTidyLayout() {
    const next = tidyOverviewLayout(layout);
    if (next !== layout) changeLayout(next);
    setLayoutMessage(next === layout ? "No empty rows to tidy." : "Tidied up the overview cards.");
  }

  function revealAttention() {
    const existing = layout.cards.find((card) => card.kind === "attention");
    if (!existing) changeLayout(addOverviewCard(layout, "attention"));
    else if (existing.collapsed) {
      changeLayout(setOverviewCardCollapsed(layout, "attention", false));
    }
    nextFrame(() => {
      const card = gridRef.current?.querySelector<HTMLElement>('[data-card-kind="attention"]');
      focusAndReveal(card ?? null);
    });
  }

  if (overview.accounts.length === 0) {
    return (
      <section className="empty-state" aria-labelledby="overview-title">
        <p className="eyebrow">Get started</p>
        <h1 id="overview-title">Add your first account.</h1>
        <p className="muted">
          Add a bank account or a card. Your balances and spending will show up here.
        </p>
        <Button variant="primary" onClick={onAddAccount}>
          Add account
        </Button>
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
    onAddAccount,
    onOpenAccounts,
    onOpenSettings,
    onOpenTransactions,
    onOpenAccount,
    onDismissMissingBalance,
    onRestoreMissingBalance,
    onEditOverview: () => beginEditMode(true),
  };
  const showEmptyCards = layout.cards.length === 0 || (!editing && visibleThemeCards.length === 0);

  return (
    <section className="dashboard overview wealth-overview" aria-labelledby="overview-title">
      <header className="page-heading overview-heading">
        <div>
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Balances
          </p>
          <h1 id="overview-title">Overview</h1>
          <p className="muted">
            {monthLabel(dashboard.month)} activity ·{" "}
            {formatMonthRange(dashboard.startDate, dashboard.endDateExclusive)}
          </p>
        </div>
        <div className="heading-actions overview-heading-actions">
          <span className="asof-chip" title="Current balances do not change with the month.">
            Balances as of {asOf}
          </span>
          <Button
            variant={editing ? "primary" : "secondary"}
            onClick={toggleEditMode}
            aria-pressed={editing}
          >
            {editing ? "Done" : "Edit layout"}
          </Button>
          <Button variant="secondary" onClick={onAddAccount}>
            Add account
          </Button>
        </div>
      </header>

      <span className="sr-only" role="status" aria-live="polite">
        {layoutMessage}
      </span>

      {editing ? (
        <section
          className="overview-edit-panel"
          aria-labelledby="overview-edit-title"
          ref={editPanelRef}
          tabIndex={-1}
        >
          <div className="overview-edit-copy">
            <p className="eyebrow">Edit layout</p>
            <h2 id="overview-edit-title">Arrange your overview</h2>
            <p>
              Drag a card by its handle to snap it into any grid cell, or focus the handle and use
              the arrow keys. Drag any of its four corners to resize; taller and wider cards reveal
              more of their data.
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
            <Button variant="ghost" className="btn-small" onClick={handleRestoreDefaults}>
              Restore default cards
            </Button>
          </div>
        </section>
      ) : null}

      {visibleAttention.length > 0 ? (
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
              onClick={onDismissMissingBalance}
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
            <Button variant="primary" onClick={() => beginEditMode(false)}>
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
          announce={setLayoutMessage}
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

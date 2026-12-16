import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { LedgerRow } from "../lib/bridge";
import { formatDateOnly, formatMoney } from "../lib/formatting";
import "./commandPalette.css";

export interface PaletteCommand {
  id: string;
  label: string;
  hint: string;
  onSelect: () => void;
}

interface PaletteAction {
  id: string;
  kind: "command" | "transaction";
  label: string;
  hint: string;
  trailing?: string;
  onSelect: () => void;
}

function matches(command: PaletteCommand, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return `${command.label} ${command.hint}`.toLowerCase().includes(needle);
}

/**
 * Local command palette. It searches every month through the Rust gateway
 * and switches views without any network or browser storage.
 */
export function CommandPalette({
  commands,
  onClose,
  onSearch,
  onOpenTransaction,
}: {
  commands: PaletteCommand[];
  onClose: () => void;
  onSearch: (query: string) => Promise<{ rows: LedgerRow[]; total: number }>;
  onOpenTransaction: (row: LedgerRow) => void;
}) {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<LedgerRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const requestId = useRef(0);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      previous?.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    requestId.current += 1;
    const id = requestId.current;
    if (trimmed.length < 2) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setSearching(true);
      setSearchError(null);
      onSearch(trimmed)
        .then((result) => {
          if (cancelled || id !== requestId.current) return;
          setRows(result.rows);
          setTotal(result.total);
          setActiveIndex(0);
        })
        .catch(() => {
          if (cancelled || id !== requestId.current) return;
          setRows([]);
          setTotal(0);
          setSearchError("Search is unavailable right now.");
        })
        .finally(() => {
          if (!cancelled && id === requestId.current) setSearching(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, onSearch]);

  const visibleCommands = useMemo(
    () => commands.filter((command) => matches(command, query)),
    [commands, query],
  );
  const visibleRows = useMemo(() => rows?.slice(0, 8) ?? [], [rows]);
  const trimmedQuery = query.trim();
  const showSearch = trimmedQuery.length >= 2;
  const searchStatus = searching
    ? "Searching…"
    : searchError
      ? searchError
      : rows !== null
        ? total > visibleRows.length
          ? `${total} matches · showing ${visibleRows.length}`
          : `${total} match${total === 1 ? "" : "es"}`
        : "";
  const actions: PaletteAction[] = useMemo(
    () => [
      ...visibleCommands.map((command) => ({
        id: `palette-command-${command.id}`,
        kind: "command" as const,
        label: command.label,
        hint: command.hint,
        onSelect: command.onSelect,
      })),
      ...visibleRows.map((row) => ({
        id: `palette-row-${row.id}`,
        kind: "transaction" as const,
        label: row.merchant,
        hint: `${formatDateOnly(row.reportingDate)} · ${row.accountName}`,
        trailing: formatMoney(row.amountMinor, row.currency),
        onSelect: () => onOpenTransaction(row),
      })),
    ],
    [visibleCommands, visibleRows, onOpenTransaction],
  );
  const activeAction = actions[Math.min(activeIndex, Math.max(0, actions.length - 1))];

  useEffect(() => {
    if (!activeAction) return;
    document.getElementById(activeAction.id)?.scrollIntoView({ block: "nearest" });
  }, [activeAction]);

  function choose(action: PaletteAction) {
    action.onSelect();
    onClose();
  }

  function changeQuery(value: string) {
    requestId.current += 1;
    setQuery(value);
    setRows(null);
    setTotal(0);
    setSearching(false);
    setSearchError(null);
    setActiveIndex(0);
  }

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (actions.length === 0) return;
      event.preventDefault();
      setActiveIndex((current) => {
        if (event.key === "ArrowDown") return (current + 1) % actions.length;
        return (current - 1 + actions.length) % actions.length;
      });
    } else if (event.key === "Enter") {
      if (!activeAction) return;
      event.preventDefault();
      choose(activeAction);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "Tab") {
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  return (
    <div
      className="palette-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="palette"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search commands and transactions"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
        }}
      >
        <div className="palette-search">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
            <circle cx="6.8" cy="6.8" r="4.1" />
            <path d="m10 10 3.4 3.4" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => changeQuery(event.target.value)}
            onKeyDown={onInputKeyDown}
            role="combobox"
            aria-label="Search commands and transactions"
            aria-autocomplete="list"
            aria-expanded={actions.length > 0}
            aria-controls="command-palette-list"
            aria-activedescendant={activeAction?.id}
            placeholder="Search every month or jump…"
            maxLength={120}
            spellCheck={false}
          />
          <button
            type="button"
            className="palette-close"
            onClick={onClose}
            aria-label="Close search"
          >
            Esc
          </button>
        </div>

        <div
          className="palette-results"
          id="command-palette-list"
          role="listbox"
          aria-label="Search results"
        >
          {!showSearch ? (
            <div className="palette-section-label" role="presentation">
              Jump
            </div>
          ) : visibleCommands.length > 0 ? (
            <div className="palette-section-label" role="presentation">
              Commands
            </div>
          ) : null}

          {visibleCommands.map((command) => {
            const id = `palette-command-${command.id}`;
            const selected = activeAction?.id === id;
            return (
              <div
                key={id}
                id={id}
                role="option"
                aria-selected={selected}
                className={`palette-item${selected ? " is-active" : ""}`}
                onMouseEnter={() => setActiveIndex(actions.findIndex((item) => item.id === id))}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() =>
                  choose({
                    id,
                    kind: "command",
                    label: command.label,
                    hint: command.hint,
                    onSelect: command.onSelect,
                  })
                }
              >
                <span className="palette-item-label">{command.label}</span>
                <span className="palette-item-hint">{command.hint}</span>
              </div>
            );
          })}

          {showSearch ? (
            <div className="palette-section-label palette-section-label-spaced" role="presentation">
              <span>Transactions · every month</span>
              <span aria-live="polite">{searchStatus}</span>
            </div>
          ) : null}

          {visibleRows.map((row, index) => {
            const id = `palette-row-${row.id}`;
            const selected = activeAction?.id === id;
            return (
              <div
                key={id}
                id={id}
                role="option"
                aria-selected={selected}
                className={`palette-item palette-item-transaction${selected ? " is-active" : ""}`}
                onMouseEnter={() => setActiveIndex(visibleCommands.length + index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(actions[visibleCommands.length + index])}
              >
                <span className="palette-item-label">{row.merchant}</span>
                <span className="palette-item-hint">
                  {formatDateOnly(row.reportingDate)} · {row.accountName}
                  {row.category ? ` · ${row.category}` : ""}
                </span>
                <span className="palette-item-amount">
                  {formatMoney(row.amountMinor, row.currency)}
                </span>
              </div>
            );
          })}

          {showSearch && !searching && !searchError && rows !== null && visibleRows.length === 0 ? (
            <p className="palette-empty">No transactions match “{trimmedQuery}”.</p>
          ) : null}
          {!showSearch && actions.length === 0 ? (
            <p className="palette-empty">Nothing matches “{trimmedQuery}”.</p>
          ) : null}
        </div>

        <div className="palette-foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> choose
          </span>
          <span>
            <kbd>↵</kbd> open
          </span>
          <span>
            <kbd>Esc</kbd> close
          </span>
          <span className="palette-foot-note">Searches stay inside this Mac</span>
        </div>
      </div>
    </div>
  );
}

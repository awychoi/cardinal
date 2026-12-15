import { useEffect, useMemo, useRef, useState } from "react";
import { command, type Settings } from "../../lib/bridge";
import { layoutSignature, normalizeOverviewLayout, type OverviewLayout } from "./overviewLayout";
import { createOverviewExpansionStore } from "./overviewExpansion";

/** Coalesce a drag or resize burst into one encrypted settings write. */
const SAVE_DELAY_MS = 180;

/**
 * Keeps the editable overview layout as an optimistic local preference while
 * writing it to the encrypted settings table. Layouts survive lock/unlock and
 * relaunch, and unrelated settings updates (theme changes) never replace a
 * pending arrangement with the last server copy.
 */
export function useOverviewLayoutPersistence(
  settings: Settings | null | undefined,
  onSettingsChanged: (settings: Settings) => void,
): [
  OverviewLayout,
  (next: OverviewLayout) => void,
  ReturnType<typeof createOverviewExpansionStore>,
] {
  const [layout, setLayout] = useState<OverviewLayout>(() =>
    normalizeOverviewLayout(settings?.overviewLayout),
  );
  const layoutRef = useRef(layout);
  const pendingRef = useRef<OverviewLayout | null>(null);
  const savingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSettingsChangedRef = useRef(onSettingsChanged);
  // Ephemeral collapse-restore history, owned for the lifetime of the shell.
  // It survives OverviewView unmounts (view switches) but never enters saved
  // settings; a fresh session or an outside layout replacement clears it.
  const expansionRef = useRef(createOverviewExpansionStore());

  useEffect(() => {
    onSettingsChangedRef.current = onSettingsChanged;
  }, [onSettingsChanged]);

  const incoming = useMemo(
    () => normalizeOverviewLayout(settings?.overviewLayout),
    [settings?.overviewLayout],
  );

  // Apply an outside change (another window, a restore, a mode switch) only
  // when this session has no newer unsaved arrangement of its own.
  useEffect(() => {
    if (pendingRef.current || savingRef.current) return;
    if (layoutSignature(incoming) === layoutSignature(layoutRef.current)) return;
    expansionRef.current.clear();
    layoutRef.current = incoming;
    setLayout(incoming);
  }, [incoming]);

  async function flushPending(): Promise<void> {
    if (savingRef.current) return;
    const next = pendingRef.current;
    if (!next) return;
    pendingRef.current = null;
    savingRef.current = true;
    try {
      const result = await command("settings_update", { overviewLayout: next });
      if (pendingRef.current) {
        // A newer arrangement arrived while this write was in flight. Keep the
        // optimistic local value and let the follow-up write store it.
        onSettingsChangedRef.current({
          ...result.settings,
          overviewLayout: pendingRef.current,
        });
      } else {
        onSettingsChangedRef.current(result.settings);
      }
    } catch {
      // Keep the local arrangement; the next edit retries the encrypted write.
    } finally {
      savingRef.current = false;
      if (pendingRef.current) {
        void flushPending();
      }
    }
  }

  function commit(next: OverviewLayout) {
    const normalized = normalizeOverviewLayout(next);
    if (layoutSignature(normalized) === layoutSignature(layoutRef.current)) return;
    layoutRef.current = normalized;
    pendingRef.current = normalized;
    setLayout(normalized);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void flushPending();
    }, SAVE_DELAY_MS);
  }

  // Best effort: a layout changed immediately before the shell unmounts still
  // reaches the ledger even though there is no component left to update.
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      const pending = pendingRef.current;
      if (pending) {
        pendingRef.current = null;
        void command("settings_update", { overviewLayout: pending }).catch(() => {});
      }
    };
  }, []);

  return [layout, commit, expansionRef.current];
}

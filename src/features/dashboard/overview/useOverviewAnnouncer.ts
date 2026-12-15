import { useCallback, useEffect, useRef, type RefObject } from "react";

/**
 * One polite live region for every overview layout announcement.
 *
 * A successful move or resize is single-shot. When the same message repeats
 * (a blocked arrow key pressed again), screen readers usually ignore the
 * unchanged text, so the region is cleared and the message restored on the
 * next frame. That cycle is queued per press so rapid repeats each get a fresh
 * announcement, and it is cancelled as soon as a newer message arrives or the
 * view unmounts.
 */

interface FrameHandle {
  cancel: () => void;
}

function requestFrame(callback: () => void): FrameHandle {
  if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
    const id = window.requestAnimationFrame(callback);
    return { cancel: () => window.cancelAnimationFrame(id) };
  }
  const id = window.setTimeout(callback, 0);
  return { cancel: () => window.clearTimeout(id) };
}

interface AnnouncerState {
  delivered: string;
  tickets: number;
  phase: "idle" | "restoring" | "waiting";
  frame: FrameHandle | null;
  disposed: boolean;
}

function cancelFrame(state: AnnouncerState): void {
  state.frame?.cancel();
  state.frame = null;
}

function pump(state: AnnouncerState, span: HTMLSpanElement): void {
  if (state.disposed || state.phase !== "idle" || state.tickets <= 0) return;
  state.tickets -= 1;
  state.phase = "restoring";
  span.textContent = "";
  state.frame = requestFrame(() => {
    state.frame = null;
    if (state.disposed) return;
    span.textContent = state.delivered;
    if (state.tickets > 0) {
      // Wait a frame so the restore is its own mutation before cycling again.
      state.phase = "waiting";
      state.frame = requestFrame(() => {
        state.frame = null;
        if (state.disposed) return;
        state.phase = "idle";
        pump(state, span);
      });
    } else {
      state.phase = "idle";
    }
  });
}

export function useOverviewAnnouncer(): {
  liveRef: RefObject<HTMLSpanElement | null>;
  announce: (message: string) => void;
} {
  const liveRef = useRef<HTMLSpanElement>(null);
  const stateRef = useRef<AnnouncerState>({
    delivered: "",
    tickets: 0,
    phase: "idle",
    frame: null,
    disposed: false,
  });

  useEffect(() => {
    const state = stateRef.current;
    state.disposed = false;
    return () => {
      state.disposed = true;
      cancelFrame(state);
      state.phase = "idle";
      state.tickets = 0;
    };
  }, []);

  const announce = useCallback((message: string) => {
    const state = stateRef.current;
    const span = liveRef.current;
    if (!span) return;
    if (message !== state.delivered) {
      cancelFrame(state);
      state.phase = "idle";
      state.tickets = 0;
      state.delivered = message;
      span.textContent = message;
      return;
    }
    state.tickets += 1;
    pump(state, span);
  }, []);

  return { liveRef, announce };
}

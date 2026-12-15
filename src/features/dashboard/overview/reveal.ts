/**
 * Shared focus/reveal helpers for the overview. Transitions that move focus
 * programmatically respect the app's calm-motion setting and the operating
 * system's reduced-motion preference; repeated keyboard adjustments can ask
 * for an instant reveal so the focused handle never lags behind the keys.
 */

export function calmMotion(): boolean {
  return (
    document.documentElement.dataset.motion === "calm" ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}

export function nextFrame(callback: () => void): void {
  if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(callback);
  else window.setTimeout(callback, 0);
}

/**
 * The bottom of whatever sticky chrome is currently covering the top of the
 * page. Chrome that contains the element itself (the edit dock holding the
 * edit panel) is not an occluder for it.
 */
function stickyTopInset(element: HTMLElement): number {
  let inset = 0;
  const header = document.querySelector<HTMLElement>(".header");
  if (header && getComputedStyle(header).position === "sticky") {
    inset = Math.max(inset, header.getBoundingClientRect().bottom);
  }
  const dock = document.querySelector<HTMLElement>(".overview-edit-dock.is-editing");
  if (dock && !dock.contains(element) && getComputedStyle(dock).position === "sticky") {
    inset = Math.max(inset, dock.getBoundingClientRect().bottom);
  }
  return Math.max(0, inset);
}

const REVEAL_MARGIN = 8;

export interface RevealOptions {
  block?: ScrollLogicalPosition;
  /** Skip scroll animation. Used for keyboard-driven handle reveals. */
  instant?: boolean;
  /** Leave room for the sticky shell header and edit dock. Defaults to true. */
  avoidSticky?: boolean;
}

/**
 * Focus an element without letting the browser's default jump fight our own
 * scroll, then bring it minimally into view. `nearest` accounts for the sticky
 * header and edit dock, which `scrollIntoView` does not know about.
 */
export function revealElement(element: HTMLElement | null, options: RevealOptions = {}): void {
  if (!element) return;
  const block = options.block ?? "nearest";
  const behavior: ScrollBehavior = options.instant || calmMotion() ? "auto" : "smooth";
  element.focus({ preventScroll: true });
  if (block !== "nearest") {
    element.scrollIntoView?.({ behavior, block });
    return;
  }
  const inset = options.avoidSticky === false ? 0 : stickyTopInset(element);
  const topLimit = inset + REVEAL_MARGIN;
  const bottomLimit = window.innerHeight - REVEAL_MARGIN;
  const rect = element.getBoundingClientRect();
  let delta = 0;
  if (rect.top < topLimit) delta = rect.top - topLimit;
  else if (rect.bottom > bottomLimit) delta = rect.bottom - bottomLimit;
  if (delta !== 0 && typeof window.scrollBy === "function") {
    window.scrollBy({ top: delta, behavior });
  }
}

export function focusAndReveal(
  element: HTMLElement | null,
  block: ScrollLogicalPosition = "start",
): void {
  revealElement(element, { block, instant: false });
}

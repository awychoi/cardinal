import { useLayoutEffect, useRef, useState, type RefObject } from "react";

/**
 * A revision that changes whenever the document theme or available web fonts
 * change without an element resize. Text-fitting components include it in
 * their measurement effects so a theme swap or late font load cannot leave
 * stale measurements behind.
 */
export function useFontRevision(): number {
  const [revision, setRevision] = useState(0);

  useLayoutEffect(() => {
    const bump = () => setRevision((current) => current + 1);
    const root = document.documentElement;
    const observer = typeof MutationObserver === "undefined" ? null : new MutationObserver(bump);
    observer?.observe(root, {
      attributes: true,
      attributeFilter: ["style", "data-skin", "data-theme", "data-density", "data-card-art"],
    });
    const fonts = typeof document === "undefined" ? undefined : document.fonts;
    let cancelled = false;
    const onFontsReady = () => {
      if (!cancelled) bump();
    };
    fonts?.addEventListener?.("loadingdone", onFontsReady);
    void fonts?.ready?.then(onFontsReady).catch(() => {});
    return () => {
      cancelled = true;
      observer?.disconnect();
      fonts?.removeEventListener?.("loadingdone", onFontsReady);
    };
  }, []);

  return revision;
}

/**
 * Follows a card content root's rendered height and width. Cards use this to
 * show more rows when there is room — it already accounts for the edit chrome,
 * theme gap, and padding around the content. jsdom has no layout, so callers
 * pass a sensible height fallback used until a real measurement exists.
 */
export function useMeasuredHeight<T extends HTMLElement>(
  fallbackHeight: number,
): [RefObject<T | null>, number, number] {
  const ref = useRef<T>(null);
  const [height, setHeight] = useState(0);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      if (rect.height > 0) {
        setHeight((current) => (Math.abs(current - rect.height) > 0.5 ? rect.height : current));
      }
      if (rect.width > 0) {
        setWidth((current) => (Math.abs(current - rect.width) > 0.5 ? rect.width : current));
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return [ref, height > 0 ? height : fallbackHeight, width];
}

/**
 * The padding-free content height of a card root. Layout decisions compare
 * against this rather than the outer card box, so theme padding and the edit
 * chrome never have to be guessed. The fallback is used before the first
 * measurement (and in jsdom, where there is no layout).
 */
export function useMeasuredContentHeight<T extends HTMLElement>(
  fallbackHeight: number,
  fallbackWidth = 0,
): [RefObject<T | null>, number, number] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState<{ height: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      if (rect.height <= 0 && typeof ResizeObserver === "undefined") return;
      const style = getComputedStyle(element);
      const number = (value: string) => {
        const parsed = Number.parseFloat(value);
        return Number.isFinite(parsed) ? parsed : 0;
      };
      const vertical =
        number(style.paddingTop) +
        number(style.paddingBottom) +
        number(style.borderTopWidth) +
        number(style.borderBottomWidth);
      const horizontal =
        number(style.paddingLeft) +
        number(style.paddingRight) +
        number(style.borderLeftWidth) +
        number(style.borderRightWidth);
      const nextHeight = Math.max(0, rect.height - vertical);
      const nextWidth = Math.max(0, rect.width - horizontal);
      setSize((current) =>
        current &&
        Math.abs(current.height - nextHeight) < 0.5 &&
        Math.abs(current.width - nextWidth) < 0.5
          ? current
          : { height: nextHeight, width: nextWidth },
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return [ref, size ? size.height : fallbackHeight, size ? size.width : fallbackWidth];
}

export interface FittedListOptions {
  /** Number of rows that could be rendered. */
  count: number;
  /**
   * List-box height to use before layout exists (and in jsdom). Use
   * `Number.POSITIVE_INFINITY` to keep every row visible in unit tests.
   */
  fallbackListHeight: number;
  /** Row height to use before a row has been measured. */
  fallbackRowHeight: number;
  /** Gap between rows to use before the computed style is available. */
  fallbackGap?: number;
  /** Safety floor so a measured row never packs tighter than the theme needs. */
  minRowHeight?: number;
}

/**
 * Fits a vertically scroll-controlled (but never scrollable) list to its
 * measured box. Rows outside the returned count must not be rendered: that
 * keeps tab order and the accessibility tree matching what is visible instead
 * of relying on overflow clipping. The height follows the list's flex box, so
 * headers, footers, and disclosure lines are always measured for free.
 */
export function useFittedList<T extends HTMLElement>({
  count,
  fallbackListHeight,
  fallbackRowHeight,
  fallbackGap = 0,
  minRowHeight = 0,
}: FittedListOptions): [RefObject<T | null>, number, number] {
  const ref = useRef<T>(null);
  const [measured, setMeasured] = useState<{ height: number; width: number } | null>(null);
  const [rowHeight, setRowHeight] = useState(Math.max(fallbackRowHeight, minRowHeight));
  const [gap, setGap] = useState(fallbackGap);
  const widthRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const parse = (value: string) => {
        const parsed = Number.parseFloat(value);
        return Number.isFinite(parsed) ? parsed : 0;
      };
      if (rect.height > 0 || typeof ResizeObserver !== "undefined") {
        const height = Math.max(
          0,
          rect.height - parse(style.paddingTop) - parse(style.paddingBottom),
        );
        setMeasured((current) =>
          current &&
          Math.abs(current.height - height) < 0.5 &&
          Math.abs(current.width - rect.width) < 0.5
            ? current
            : { height, width: rect.width },
        );
      }
      if (typeof ResizeObserver !== "undefined") {
        const nextGap = parse(style.rowGap || style.gap || "0");
        setGap((current) => (Math.abs(current - nextGap) > 0.1 ? nextGap : current));
      }
      let tallest = 0;
      for (const child of Array.from(element.children)) {
        const childRect = child.getBoundingClientRect();
        if (childRect.height > tallest) tallest = childRect.height;
      }
      if (tallest > 0) {
        const firstMeasure = widthRef.current === null;
        const widthChanged =
          widthRef.current !== null &&
          rect.width > 0 &&
          Math.abs(widthRef.current - rect.width) > 0.5;
        if (rect.width > 0) widthRef.current = rect.width;
        if (firstMeasure || widthChanged) {
          // The first real measurement replaces the provisional fallback so a
          // conservative jsdom estimate cannot keep desktop rows sparse.
          setRowHeight(Math.max(tallest, minRowHeight));
        } else {
          // Rows can differ in height. Keeping the tallest row seen at this
          // width makes the capacity monotonic: trimming taller rows can never
          // bounce the count back up and pack them in again.
          setRowHeight((current) =>
            tallest > current + 0.25 ? Math.max(tallest, minRowHeight) : current,
          );
        }
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  });

  const listHeight = measured ? measured.height : fallbackListHeight;
  const effectiveRow = Math.max(rowHeight, minRowHeight);
  let capacity: number;
  if (!Number.isFinite(listHeight)) capacity = count;
  else if (listHeight <= 0 || effectiveRow <= 0) capacity = 0;
  else capacity = Math.max(0, Math.floor((listHeight + gap) / (effectiveRow + gap)));
  return [ref, Math.min(count, capacity), effectiveRow];
}

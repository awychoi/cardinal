import { useLayoutEffect, useRef, useState, type RefObject } from "react";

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

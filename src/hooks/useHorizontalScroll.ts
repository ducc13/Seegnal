import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Tracks left/right horizontal scroll overflow on a scrollable strip and provides
 * smooth/reduced-motion step scrolling.
 */
export function useHorizontalScroll<T extends HTMLElement = HTMLDivElement>(watchKey?: unknown) {
  const scrollRef = useRef<T | null>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const syncScrollEdges = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    syncScrollEdges();
    const el = scrollRef.current;
    if (!el) return;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncScrollEdges) : null;
    ro?.observe(el);
    window.addEventListener('resize', syncScrollEdges);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncScrollEdges);
    };
  }, [syncScrollEdges, watchKey]);

  const scrollByStep = useCallback((dir: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const step = Math.max(180, Math.round(el.clientWidth * 0.55));
    el.scrollBy({ left: dir * step, behavior: reduced ? 'auto' : 'smooth' });
  }, []);

  return { scrollRef, canLeft, canRight, syncScrollEdges, scrollByStep };
}

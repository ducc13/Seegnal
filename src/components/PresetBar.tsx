import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PresetBarProps {
  ariaLabel: string;
  children: ReactNode;
  actions?: ReactNode;
}

/**
 * Horizontally scrollable chip strip with subtle edge fades and chevron buttons
 * so presets stay tidy without showing chunky desktop scrollbars.
 */
export function PresetBar({ ariaLabel, children, actions }: PresetBarProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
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
  }, [syncScrollEdges, children]);

  const scrollByStep = (dir: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const step = Math.max(180, Math.round(el.clientWidth * 0.55));
    el.scrollBy({ left: dir * step, behavior: reduced ? 'auto' : 'smooth' });
  };

  return (
    <div className="preset-bar">
      <div
        className={`preset-scroll-shell${canLeft ? ' can-left' : ''}${canRight ? ' can-right' : ''}`}
      >
        {canLeft && (
          <button
            type="button"
            className="preset-chevron preset-chevron-left"
            onClick={() => scrollByStep(-1)}
            aria-label={`Scroll ${ariaLabel.toLowerCase()} left`}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
        )}

        <div
          ref={scrollRef}
          className="preset-scroll-row"
          role="group"
          aria-label={ariaLabel}
          onScroll={syncScrollEdges}
        >
          <span
            className="ui-sans"
            style={{
              fontSize: '0.84rem',
              fontWeight: 600,
              color: 'var(--ink-muted)',
              flexShrink: 0,
              marginRight: '0.15rem',
            }}
          >
            Presets
          </span>
          {children}
        </div>

        {canRight && (
          <button
            type="button"
            className="preset-chevron preset-chevron-right"
            onClick={() => scrollByStep(1)}
            aria-label={`Scroll ${ariaLabel.toLowerCase()} right`}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        )}
      </div>

      {actions && <div className="preset-bar-actions">{actions}</div>}
    </div>
  );
}

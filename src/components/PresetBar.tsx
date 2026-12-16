import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useHorizontalScroll } from '../hooks/useHorizontalScroll';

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
  const { scrollRef, canLeft, canRight, syncScrollEdges, scrollByStep } = useHorizontalScroll(children);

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

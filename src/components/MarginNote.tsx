import { useEffect, useRef, useState } from 'react';

export type ArrowDirection = 'up-left' | 'up-right' | 'left' | 'down-left';

interface MarginNoteProps {
  text: string;
  noteKey?: string;
  direction?: ArrowDirection;
  className?: string;
}

const ARROW_PATHS: Record<ArrowDirection, { d: string; tip: string }> = {
  'up-left': {
    d: 'M28 24 C17 22, 10 15, 6 4',
    tip: 'M2 10 L6 4 L12 8',
  },
  'up-right': {
    d: 'M4 24 C15 22, 22 15, 26 4',
    tip: 'M20 8 L26 4 L30 10',
  },
  left: {
    d: 'M30 14 C21 11, 13 11, 4 14',
    tip: 'M9 9 L4 14 L9 19',
  },
  'down-left': {
    d: 'M28 4 C17 6, 10 13, 6 24',
    tip: 'M2 18 L6 24 L12 20',
  },
};

/**
 * Short handwritten margin annotation with a hand-drawn SVG arrow
 * that fades in and draws once per condition (and stays static under reduced motion).
 */
export function MarginNote({ text, noteKey, direction = 'up-left', className = '' }: MarginNoteProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const seenKeysRef = useRef<Set<string>>(new Set());
  const conditionKey = noteKey ?? text;
  const [animatingKey, setAnimatingKey] = useState<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || seenKeysRef.current.has(conditionKey)) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motionQuery.matches) {
      seenKeysRef.current.add(conditionKey);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          seenKeysRef.current.add(conditionKey);
          setAnimatingKey(conditionKey);
          observer.disconnect();
        }
      },
      { threshold: 0.25 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [conditionKey]);

  const { d, tip } = ARROW_PATHS[direction];
  const isAnimated = animatingKey === conditionKey;

  return (
    <div
      key={conditionKey}
      ref={ref}
      className={`margin-note${isAnimated ? ' is-animated is-reactive' : ''} ${className}`.trim()}
    >
      <svg
        width="32"
        height="28"
        viewBox="0 0 32 28"
        fill="none"
        className="margin-note-arrow"
        aria-hidden="true"
      >
        <path
          d={d}
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          className="margin-arrow-path"
        />
        <path
          d={tip}
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span>{text}</span>
    </div>
  );
}

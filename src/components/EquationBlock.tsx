import { useMemo } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

interface EquationBlockProps {
  latex: string;
  displayMode?: boolean;
  className?: string;
}

export function EquationBlock({ latex, displayMode = true, className = '' }: EquationBlockProps) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(latex, {
        displayMode,
        throwOnError: false,
        strict: false,
      });
    } catch {
      return latex;
    }
  }, [latex, displayMode]);

  return (
    <div
      className={className}
      style={{ overflowX: 'auto', overflowY: 'hidden', maxWidth: '100%', padding: displayMode ? '0.35rem 0' : undefined }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

import { useCallback, useEffect, useRef } from 'react';
import { findNearestSampleIndex, type PlotlyPlotDiv } from './plotHelpers';

interface UsePlotCrosshairOptions {
  xValues: number[];
  primaryYValues: number[];
  fallbackXRange: [number, number];
  fallbackYRange?: [number, number];
  hasValidSamples: boolean;
  loadingPlot: boolean;
  formatReadout: (index: number) => string;
}

/**
 * Coordinates a GPU-composited vertical crosshair, sample marker dot, and pill readout
 * via hover, touch, and keyboard arrow navigation with zero React re-renders per frame.
 */
export function usePlotCrosshair({
  xValues,
  primaryYValues,
  fallbackXRange,
  fallbackYRange,
  hasValidSamples,
  loadingPlot,
  formatReadout,
}: UsePlotCrosshairOptions) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const plotRef = useRef<HTMLDivElement | null>(null);
  const lineRef = useRef<HTMLDivElement | null>(null);
  const dotRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);
  const focusIdxRef = useRef<number | null>(null);

  const hide = useCallback(() => {
    if (lineRef.current) lineRef.current.style.opacity = '0';
    if (dotRef.current) dotRef.current.style.opacity = '0';
    if (pillRef.current) pillRef.current.style.opacity = '0';
  }, []);

  const showAtIndex = useCallback(
    (idx: number) => {
      const stage = stageRef.current;
      const gd = plotRef.current as PlotlyPlotDiv | null;
      const lineEl = lineRef.current;
      const dotEl = dotRef.current;
      const pillEl = pillRef.current;
      if (!stage || !gd || !lineEl || !dotEl || !pillEl || !hasValidSamples) return;
      if (idx < 0 || idx >= xValues.length) {
        hide();
        return;
      }

      const dragLayer = gd.querySelector('.nsewdrag') as HTMLElement | null;
      if (!dragLayer) return;
      const stageRect = stage.getBoundingClientRect();
      const dragRect = dragLayer.getBoundingClientRect();
      if (dragRect.width <= 0 || dragRect.height <= 0) return;

      const xRange = gd._fullLayout?.xaxis?.range ?? fallbackXRange;
      const yRange = gd._fullLayout?.yaxis?.range ?? fallbackYRange;
      const xSpan = xRange[1] - xRange[0];
      if (!Number.isFinite(xSpan) || xSpan === 0) return;

      const xv = xValues[idx];
      const fracX = (xv - xRange[0]) / xSpan;
      if (fracX < -0.02 || fracX > 1.02) {
        hide();
        return;
      }

      const clampedFracX = Math.max(0, Math.min(1, fracX));
      const xPx = dragRect.left - stageRect.left + clampedFracX * dragRect.width;
      const topOffset = dragRect.top - stageRect.top;

      lineEl.style.top = `${topOffset}px`;
      lineEl.style.height = `${dragRect.height}px`;
      lineEl.style.transform = `translate3d(${xPx.toFixed(1)}px, 0, 0)`;
      lineEl.style.opacity = '1';

      const yVal = primaryYValues[idx];
      if (yRange && Number.isFinite(yVal) && yRange[1] !== yRange[0]) {
        const fracY = (yRange[1] - yVal) / (yRange[1] - yRange[0]);
        if (fracY >= 0 && fracY <= 1) {
          const yPx = topOffset + fracY * dragRect.height;
          dotEl.style.transform = `translate3d(${xPx.toFixed(1)}px, ${yPx.toFixed(1)}px, 0)`;
          dotEl.style.opacity = '1';
        } else {
          dotEl.style.opacity = '0';
        }
      } else {
        dotEl.style.opacity = '0';
      }

      pillEl.textContent = formatReadout(idx);
      const pillW = pillEl.offsetWidth || 180;
      const pillH = pillEl.offsetHeight || 26;
      let pillX = Math.max(8, Math.min(xPx - pillW / 2, stageRect.width - pillW - 8));
      let pillY = 0;

      // Never overlap Plotly's top-right modebar (camera, zoom, pan, reset buttons)
      const modebar = gd.querySelector('.modebar') as HTMLElement | null;
      if (modebar) {
        const mbRect = modebar.getBoundingClientRect();
        if (mbRect.width > 0 && mbRect.height > 0) {
          const mbLeft = mbRect.left - stageRect.left;
          const mbTop = mbRect.top - stageRect.top;
          const mbBottom = mbRect.bottom - stageRect.top;
          const pillTopBase = 6;
          const overlapsY = pillTopBase + pillH > mbTop - 2 && pillTopBase < mbBottom + 4;
          const overlapsX = pillX + pillW > mbLeft - 8;
          if (overlapsY && overlapsX) {
            const maxLeftOfModebar = mbLeft - pillW - 10;
            if (maxLeftOfModebar >= 8) {
              pillX = maxLeftOfModebar;
            } else {
              pillY = Math.max(0, mbBottom + 4 - pillTopBase);
            }
          }
        }
      }

      pillEl.style.transform = `translate3d(${pillX.toFixed(1)}px, ${pillY.toFixed(1)}px, 0)`;
      pillEl.style.opacity = '1';
      focusIdxRef.current = idx;
    },
    [xValues, primaryYValues, fallbackXRange, fallbackYRange, hasValidSamples, formatReadout, hide]
  );

  useEffect(() => {
    if (stageRef.current === document.activeElement && focusIdxRef.current !== null && !loadingPlot) {
      showAtIndex(Math.min(focusIdxRef.current, Math.max(0, xValues.length - 1)));
    }
  }, [xValues, primaryYValues, loadingPlot, showAtIndex]);

  const handlePointerInspect = useCallback(
    (clientX: number) => {
      if (!hasValidSamples || loadingPlot) return;
      const gd = plotRef.current as PlotlyPlotDiv | null;
      if (!gd) return;
      const dragLayer = gd.querySelector('.nsewdrag') as HTMLElement | null;
      if (!dragLayer) return;
      const rect = dragLayer.getBoundingClientRect();
      if (rect.width <= 0 || clientX < rect.left || clientX > rect.right) {
        hide();
        return;
      }
      const xRange = gd._fullLayout?.xaxis?.range ?? fallbackXRange;
      const targetX = xRange[0] + ((clientX - rect.left) / rect.width) * (xRange[1] - xRange[0]);
      const idx = findNearestSampleIndex(xValues, targetX);
      if (idx >= 0) showAtIndex(idx);
    },
    [hasValidSamples, loadingPlot, xValues, fallbackXRange, showAtIndex, hide]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (!hasValidSamples || xValues.length === 0) return;
      const total = xValues.length;
      const step = e.shiftKey ? Math.max(1, Math.floor(total / 20)) : 1;
      let nextIdx = focusIdxRef.current ?? Math.floor(total / 2);
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        nextIdx = Math.min(total - 1, nextIdx + step);
        showAtIndex(nextIdx);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        nextIdx = Math.max(0, nextIdx - step);
        showAtIndex(nextIdx);
      } else if (e.key === 'Home') {
        e.preventDefault();
        showAtIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        showAtIndex(total - 1);
      } else if (e.key === 'Escape') {
        focusIdxRef.current = null;
        hide();
      }
    },
    [hasValidSamples, xValues.length, showAtIndex, hide]
  );

  const stageHandlers = {
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement | null)?.closest('.modebar')) {
        hide();
        return;
      }
      handlePointerInspect(e.clientX);
    },
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement | null)?.closest('.modebar')) {
        hide();
        return;
      }
      handlePointerInspect(e.clientX);
    },
    onPointerLeave: (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'mouse' && stageRef.current !== document.activeElement) {
        hide();
      }
    },
    onFocus: () => {
      if (!hasValidSamples || loadingPlot) return;
      const zeroIdx = findNearestSampleIndex(xValues, 0);
      showAtIndex(focusIdxRef.current ?? (zeroIdx >= 0 ? zeroIdx : 0));
    },
    onBlur: () => {
      focusIdxRef.current = null;
      hide();
    },
    onKeyDown: handleKeyDown,
  };

  return {
    stageRef,
    plotRef,
    lineRef,
    dotRef,
    pillRef,
    stageHandlers,
  };
}

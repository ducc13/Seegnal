import { useEffect, useRef } from 'react';
import { useTheme } from '../context/ThemeContext';

/**
 * Lightweight canvas backdrop showing gentle harmonic sine superposition.
 * Respects `prefers-reduced-motion` and pauses automatically when offscreen.
 */
export function HeroWaveCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { theme } = useTheme();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;
    let rafId = 0;
    let inView = true;
    let phase = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = (t: number) => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w === 0 || h === 0) return;

      ctx.clearRect(0, 0, w, h);

      const isDark = theme === 'dark';
      const primaryStroke = isDark ? 'rgba(56, 189, 248, 0.26)' : 'rgba(2, 132, 199, 0.22)';
      const secondaryStroke = isDark ? 'rgba(245, 158, 11, 0.14)' : 'rgba(217, 119, 6, 0.13)';
      const gridStroke = isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.06)';

      // Subtle oscilloscope graticule lines
      ctx.strokeStyle = gridStroke;
      ctx.lineWidth = 1;
      for (const yFrac of [0.25, 0.55, 0.85]) {
        ctx.beginPath();
        ctx.moveTo(0, h * yFrac);
        ctx.lineTo(w, h * yFrac);
        ctx.stroke();
      }
      for (let gx = 0; gx <= w; gx += 120) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }

      // Primary gentle wave
      ctx.strokeStyle = primaryStroke;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      const step = Math.max(4, Math.floor(w / 140));
      for (let x = 0; x <= w; x += step) {
        const nx = (x / w) * Math.PI * 3.5;
        const y =
          h * 0.55 +
          Math.sin(nx - t) * (h * 0.16) +
          (Math.sin(3 * (nx - t)) / 3) * (h * 0.12);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Faint secondary harmonic wave
      ctx.strokeStyle = secondaryStroke;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let x = 0; x <= w; x += step) {
        const nx = (x / w) * Math.PI * 3.5;
        const y = h * 0.55 + Math.cos(2 * nx + t * 0.65) * (h * 0.09);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    const tick = () => {
      if (!reducedMotion && inView) {
        phase += 0.012;
        drawFrame(phase);
        rafId = window.requestAnimationFrame(tick);
      }
    };

    resize();
    drawFrame(phase);

    if (!reducedMotion) {
      rafId = window.requestAnimationFrame(tick);
    }

    const onResize = () => {
      resize();
      if (reducedMotion || !inView) drawFrame(phase);
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      window.cancelAnimationFrame(rafId);
      if (reducedMotion) {
        drawFrame(phase);
      } else if (inView) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        inView = entries[0]?.isIntersecting ?? true;
        window.cancelAnimationFrame(rafId);
        if (inView && !reducedMotion) {
          rafId = window.requestAnimationFrame(tick);
        }
      },
      { threshold: 0.05 }
    );

    observer.observe(canvas);
    window.addEventListener('resize', onResize);
    motionQuery.addEventListener('change', onMotionChange);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener('resize', onResize);
      motionQuery.removeEventListener('change', onMotionChange);
    };
  }, [theme]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 0,
      }}
    />
  );
}

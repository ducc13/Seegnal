/// <reference types="vite/client" />

declare module 'plotly.js-dist-min' {
  const Plotly: {
    react: (
      root: HTMLElement,
      data: unknown[],
      layout?: Record<string, unknown>,
      config?: Record<string, unknown>
    ) => Promise<void>;
    downloadImage: (
      root: HTMLElement,
      opts: { format: string; width?: number; height?: number; filename?: string }
    ) => Promise<string>;
    purge: (root: HTMLElement) => void;
  };
  export default Plotly;
}

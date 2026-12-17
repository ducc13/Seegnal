import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';

type Theme = 'light' | 'dark';

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/** One-time storage migration from legacy `'seegnal-theme'` to `'sinepad-theme'`. */
export function resolveStoredTheme(
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): Theme | null {
  const savedNew = storage.getItem('sinepad-theme');
  if (savedNew === 'light' || savedNew === 'dark') return savedNew;

  const savedLegacy = storage.getItem('seegnal-theme');
  if (savedLegacy !== null) {
    storage.removeItem('seegnal-theme');
    if (savedLegacy === 'light' || savedLegacy === 'dark') {
      storage.setItem('sinepad-theme', savedLegacy);
      return savedLegacy;
    }
  }
  return null;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const hashParts = window.location.hash.split('?');
      const hashParams = hashParts.length > 1 ? new URLSearchParams(hashParts[1]) : null;
      const queryTheme = searchParams.get('theme') || hashParams?.get('theme');
      if (queryTheme === 'light' || queryTheme === 'dark') return queryTheme;

      const migrated = resolveStoredTheme(localStorage);
      if (migrated) return migrated;
    } catch {
      // ignore storage errors
    }
    return 'light';
  });

  // Apply data-theme before child useEffect hooks (such as Plotly reading CSS tokens) execute.
  useLayoutEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'light' ? '#f3f2ee' : '#1a1c1e');
    }
    try {
      localStorage.setItem('sinepad-theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));

  return <ThemeContext.Provider value={{ theme, toggleTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}

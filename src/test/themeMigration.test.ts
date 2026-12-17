import { describe, expect, it } from 'vitest';
import { resolveStoredTheme } from '../context/ThemeContext';

function createMemoryStorage(initial: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

describe('Theme storage migration', () => {
  it('copies legacy seegnal-theme to sinepad-theme once and deletes the old key', () => {
    const store = createMemoryStorage({ 'seegnal-theme': 'dark' });
    expect(resolveStoredTheme(store)).toBe('dark');
    expect(store.dump()).toEqual({ 'sinepad-theme': 'dark' });
  });

  it('prefers sinepad-theme when already present', () => {
    const store = createMemoryStorage({ 'sinepad-theme': 'light', 'seegnal-theme': 'dark' });
    expect(resolveStoredTheme(store)).toBe('light');
    expect(store.getItem('sinepad-theme')).toBe('light');
  });

  it('discards invalid legacy values and deletes seegnal-theme', () => {
    const store = createMemoryStorage({ 'seegnal-theme': 'sepia' });
    expect(resolveStoredTheme(store)).toBeNull();
    expect(store.dump()).toEqual({});
  });
});

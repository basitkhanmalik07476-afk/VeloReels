import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';

export type VeloTheme = 'light';

interface ThemeContextValue {
  theme: VeloTheme;
  isDark: false;
  setTheme: (next?: string) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function enforceLightTheme() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.remove('dark');
  root.classList.add('light');
  root.style.colorScheme = 'light';

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', '#064E3B');
  }
  try {
    window.localStorage.removeItem('veloreels_theme');
    window.localStorage.removeItem('veloreels_theme_v2');
  } catch {
    // ignore storage errors
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    enforceLightTheme();
  }, []);

  const noop = useCallback(() => {
    enforceLightTheme();
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme: 'light',
      isDark: false,
      setTheme: noop,
      toggleTheme: noop,
    }),
    [noop]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return { theme: 'light', isDark: false, setTheme: () => undefined, toggleTheme: () => undefined };
  }
  return ctx;
}

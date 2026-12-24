import { useEffect, useState } from 'react';
import { applyTheme, nextTheme, resolveTheme } from '../utils/theme';
import type { Theme } from '../utils/theme';

export function useTheme() {
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  const [override, setOverride] = useState<Theme | null>(null);
  const theme = resolveTheme(systemDark, override);
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const change = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  useEffect(() => { applyTheme(theme); }, [theme]);
  return { theme, toggleTheme: () => setOverride(nextTheme(theme)) };
}

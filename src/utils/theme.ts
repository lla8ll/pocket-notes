export type Theme = 'dark' | 'light';

// Visual only. No storage keys, note data, or export format changes.
export function resolveTheme(systemDark: boolean, override: Theme | null): Theme {
  return override ?? (systemDark ? 'dark' : 'light');
}
export function nextTheme(theme: Theme): Theme {
  return theme === 'dark' ? 'light' : 'dark';
}
export function themeColor(theme: Theme): string {
  return theme === 'dark' ? '#07112E' : '#F5F7FF';
}
export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColor(theme));
}

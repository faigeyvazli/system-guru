/**
 * Light and dark themes. With no saved choice the OS decides through CSS alone
 * (`color-scheme: light dark` and `light-dark()` tokens). A saved choice pins `html[data-theme]`.
 */
export type Theme = 'light' | 'dark';
export const THEME_KEY = 'postgres-guru:theme';
/** Page background per theme, for `<meta name="theme-color">`. Keep in step with --bg in tokens.css. */
export const THEME_COLOR: Record<Theme, string> = { light: '#f7f6f2', dark: '#0b0f14' };

interface ReadableStorage {
  getItem(key: string): string | null;
}
interface WritableStorage extends ReadableStorage {
  setItem(key: string, value: string): void;
}
interface ThemeDocument {
  documentElement: { dataset: DOMStringMap | Record<string, string> };
  querySelectorAll(selector: string): ArrayLike<{ content: string }>;
}

export function readSavedTheme(storage: ReadableStorage): Theme | null {
  try {
    const v = storage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

export const effectiveTheme = (saved: Theme | null, prefersLight: boolean): Theme =>
  saved ?? (prefersLight ? 'light' : 'dark');

export function setTheme(theme: Theme, doc: ThemeDocument = document, storage: WritableStorage = localStorage) {
  doc.documentElement.dataset.theme = theme;
  for (const meta of Array.from(doc.querySelectorAll('meta[name="theme-color"]'))) meta.content = THEME_COLOR[theme];
  try {
    storage.setItem(THEME_KEY, theme);
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
}

/**
 * Runs inline in <head> before first paint: applies a saved choice, nothing else.
 * Kept tiny and dependency-free; tests/unit/theme.test.ts runs it against fakes.
 */
export const themeBootScript = `try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(t==='light'||t==='dark'){document.documentElement.dataset.theme=t;var c=${JSON.stringify(THEME_COLOR)}[t];document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.content=c})}}catch(e){}`;

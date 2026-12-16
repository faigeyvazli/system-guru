/**
 * Light and dark themes. With no saved choice the OS decides through CSS alone
 * (`color-scheme: light dark` and `light-dark()` tokens). A saved choice pins `html[data-theme]`.
 */
import { SITE } from '../site';

export type Theme = 'light' | 'dark';
export const THEME_KEY = `${SITE.storagePrefix}:theme`;
/** Where Postgres Guru kept the choice. The boot script moves it to THEME_KEY once. */
export const LEGACY_THEME_KEY = `${SITE.legacyStoragePrefix}:theme`;
/** Page background per theme, for `<meta name="theme-color">`. Keep in step with --bg in tokens.css. */
export const THEME_COLOR: Record<Theme, string> = { light: '#f7f6f2', dark: '#0b0f14' };

interface WritableStorage {
  setItem(key: string, value: string): void;
}
interface ThemeDocument {
  documentElement: { dataset: DOMStringMap | Record<string, string | undefined> };
  querySelectorAll(selector: string): ArrayLike<{ content: string; media?: string }>;
}

export const isTheme = (v: unknown): v is Theme => v === 'light' || v === 'dark';

export const effectiveTheme = (saved: Theme | null, prefersLight: boolean): Theme =>
  saved ?? (prefersLight ? 'light' : 'dark');

/**
 * The theme on screen. After the boot script has run, `html[data-theme]` holds any saved choice, so
 * this never reads storage (which may be blocked).
 */
export const currentTheme = (dataset: { theme?: string }, prefersLight: boolean): Theme =>
  effectiveTheme(isTheme(dataset.theme) ? dataset.theme : null, prefersLight);

/**
 * Show a theme without saving it (a choice made in another tab). `null` unpins the page so the OS
 * decides again, and puts each theme-color meta back to the colour its media query names.
 */
export function applyTheme(theme: Theme | null, doc: ThemeDocument = document) {
  const { dataset } = doc.documentElement;
  // Theme switches snap: transitions are for database changes. base.css turns them off while this is set.
  dataset.themeSwitching = '';
  const raf = globalThis.requestAnimationFrame;
  if (typeof raf === 'function') raf(() => raf(() => delete dataset.themeSwitching));
  else delete dataset.themeSwitching;

  if (theme) dataset.theme = theme;
  else delete dataset.theme;
  for (const meta of Array.from(doc.querySelectorAll('meta[name="theme-color"]')))
    meta.content = THEME_COLOR[theme ?? (meta.media?.includes('light') ? 'light' : 'dark')];
}

/** Show a theme and save it. Storage is touched only inside the try: blocked or full storage just doesn't save. */
export function setTheme(theme: Theme, doc: ThemeDocument = document, storage?: WritableStorage) {
  applyTheme(theme, doc);
  try {
    (storage ?? localStorage).setItem(THEME_KEY, theme);
  } catch {
    // Storage blocked or full: the choice lasts for this page only.
  }
}

/**
 * Runs inline in <head> before first paint: applies a saved choice, and moves a choice saved under the old
 * Postgres Guru key to THEME_KEY.
 * Kept tiny and dependency-free; tests/unit/theme.test.ts runs it against fakes.
 */
export const themeBootScript = `try{var s=localStorage,k=${JSON.stringify(THEME_KEY)},o=${JSON.stringify(LEGACY_THEME_KEY)},t=s.getItem(k);if(t===null&&(t=s.getItem(o))!==null){s.setItem(k,t);s.removeItem(o)}if(t==='light'||t==='dark'){document.documentElement.dataset.theme=t;var c=${JSON.stringify(THEME_COLOR)}[t];document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.content=c})}}catch(e){}`;

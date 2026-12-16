import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyTheme,
  currentTheme,
  effectiveTheme,
  LEGACY_THEME_KEY,
  setTheme,
  THEME_COLOR,
  THEME_KEY,
  themeBootScript,
} from '@/lib/theme';

function fakeStorage(init: Record<string, string> = {}) {
  const data = new Map(Object.entries(init));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
}
function fakeDoc() {
  const metas = [
    { content: '', media: '(prefers-color-scheme: light)' },
    { content: '', media: '(prefers-color-scheme: dark)' },
  ];
  return {
    documentElement: { dataset: {} as Record<string, string> },
    querySelectorAll: (sel: string) => (sel === 'meta[name="theme-color"]' ? metas : []),
    metas,
  };
}

describe('effectiveTheme', () => {
  it('prefers the saved choice, else the OS', () => {
    expect(effectiveTheme('dark', true)).toBe('dark');
    expect(effectiveTheme(null, true)).toBe('light');
    expect(effectiveTheme(null, false)).toBe('dark');
  });
});

/** Make the `localStorage` global throw on access, as it does when site data is blocked. */
function blockLocalStorage() {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('SecurityError: access denied');
    },
  });
  return () => {
    if (before) Object.defineProperty(globalThis, 'localStorage', before);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('setTheme', () => {
  it('pins the theme, saves it and updates both theme-color metas', () => {
    const doc = fakeDoc();
    const storage = fakeStorage();
    setTheme('light', doc as never, storage);
    expect(doc.documentElement.dataset.theme).toBe('light');
    expect(storage.data.get(THEME_KEY)).toBe('light');
    expect(doc.metas.map((m) => m.content)).toEqual([THEME_COLOR.light, THEME_COLOR.light]);
  });

  it('still switches when setItem throws (quota full), both ways', () => {
    const doc = fakeDoc();
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(() => setTheme('light', doc as never, full)).not.toThrow();
    expect(doc.documentElement.dataset.theme).toBe('light');
    expect(() => setTheme('dark', doc as never, full)).not.toThrow();
    expect(doc.documentElement.dataset.theme).toBe('dark');
  });

  it('still switches with no storage at all (the localStorage global throws)', () => {
    const restore = blockLocalStorage();
    try {
      const doc = fakeDoc();
      expect(() => setTheme('light', doc as never)).not.toThrow();
      expect(doc.documentElement.dataset.theme).toBe('light');
      expect(doc.metas.map((m) => m.content)).toEqual([THEME_COLOR.light, THEME_COLOR.light]);
    } finally {
      restore();
    }
  });

  it('suppresses transitions for the switch and lifts it after two frames', () => {
    const frames: (() => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => frames.push(cb));
    const doc = fakeDoc();
    setTheme('dark', doc as never, fakeStorage());
    expect(doc.documentElement.dataset.themeSwitching).toBe('');
    frames.shift()?.();
    expect(doc.documentElement.dataset.themeSwitching).toBe('');
    frames.shift()?.();
    expect(doc.documentElement.dataset.themeSwitching).toBeUndefined();
  });
});

describe('applyTheme', () => {
  it('pins a theme without saving it, and null hands the page back to the OS', () => {
    const doc = fakeDoc();
    applyTheme('light', doc as never);
    expect(doc.documentElement.dataset.theme).toBe('light');
    applyTheme(null, doc as never);
    expect(doc.documentElement.dataset.theme).toBeUndefined();
    expect(doc.metas.map((m) => m.content)).toEqual([THEME_COLOR.light, THEME_COLOR.dark]);
  });
});

describe('currentTheme', () => {
  it('reads the pinned theme from <html>, else the OS', () => {
    expect(currentTheme({ theme: 'light' }, false)).toBe('light');
    expect(currentTheme({ theme: 'dark' }, true)).toBe('dark');
    expect(currentTheme({}, true)).toBe('light');
    expect(currentTheme({}, false)).toBe('dark');
    expect(currentTheme({ theme: 'sepia' }, false)).toBe('dark');
  });
});

describe('themeBootScript', () => {
  const run = (storage: { getItem(k: string): string | null }) => {
    const doc = fakeDoc();
    new Function('document', 'localStorage', themeBootScript)(doc, storage);
    return doc;
  };

  it('applies a saved choice before paint and leaves the OS in charge otherwise', () => {
    expect(run(fakeStorage({ [THEME_KEY]: 'light' })).documentElement.dataset.theme).toBe('light');
    expect(run(fakeStorage()).documentElement.dataset.theme).toBeUndefined();
  });

  it('moves a choice saved by Postgres Guru to the current key, once', () => {
    const storage = fakeStorage({ [LEGACY_THEME_KEY]: 'light' });
    expect(run(storage).documentElement.dataset.theme).toBe('light');
    expect(storage.data.get(THEME_KEY)).toBe('light');
    expect(storage.data.has(LEGACY_THEME_KEY)).toBe(false);
    // A current choice wins over a stale old one.
    const both = fakeStorage({ [THEME_KEY]: 'dark', [LEGACY_THEME_KEY]: 'light' });
    expect(run(both).documentElement.dataset.theme).toBe('dark');
  });

  it('ignores a junk saved value', () => {
    const doc = run(fakeStorage({ [THEME_KEY]: 'sepia' }));
    expect(doc.documentElement.dataset.theme).toBeUndefined();
    expect(doc.metas.map((m) => m.content)).toEqual(['', '']);
  });

  it('survives a getItem that throws', () => {
    const blocked = {
      getItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(() => run(blocked)).not.toThrow();
    expect(run(blocked).documentElement.dataset.theme).toBeUndefined();
  });
});

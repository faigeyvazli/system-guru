import { describe, expect, it } from 'vitest';
import { effectiveTheme, readSavedTheme, setTheme, THEME_COLOR, THEME_KEY, themeBootScript } from '@/lib/theme';

function fakeStorage(init: Record<string, string> = {}) {
  const data = new Map(Object.entries(init));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  };
}
function fakeDoc() {
  const metas = [{ content: '' }, { content: '' }];
  return {
    documentElement: { dataset: {} as Record<string, string> },
    querySelectorAll: (sel: string) => (sel === 'meta[name="theme-color"]' ? metas : []),
    metas,
  };
}

describe('readSavedTheme', () => {
  it('returns a saved light or dark choice', () => {
    expect(readSavedTheme(fakeStorage({ [THEME_KEY]: 'light' }))).toBe('light');
    expect(readSavedTheme(fakeStorage({ [THEME_KEY]: 'dark' }))).toBe('dark');
  });
  it('ignores anything else and survives blocked storage', () => {
    expect(readSavedTheme(fakeStorage({ [THEME_KEY]: 'sepia' }))).toBeNull();
    expect(readSavedTheme(fakeStorage())).toBeNull();
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readSavedTheme(blocked)).toBeNull();
  });
});

describe('effectiveTheme', () => {
  it('prefers the saved choice, else the OS', () => {
    expect(effectiveTheme('dark', true)).toBe('dark');
    expect(effectiveTheme(null, true)).toBe('light');
    expect(effectiveTheme(null, false)).toBe('dark');
  });
});

describe('setTheme', () => {
  it('pins the theme, saves it and updates both theme-color metas', () => {
    const doc = fakeDoc();
    const storage = fakeStorage();
    setTheme('light', doc as never, storage);
    expect(doc.documentElement.dataset.theme).toBe('light');
    expect(storage.data.get(THEME_KEY)).toBe('light');
    expect(doc.metas.map((m) => m.content)).toEqual([THEME_COLOR.light, THEME_COLOR.light]);
  });
});

describe('themeBootScript', () => {
  it('applies a saved choice before paint and leaves the OS in charge otherwise', () => {
    const run = (saved: Record<string, string>) => {
      const doc = fakeDoc();
      new Function('document', 'localStorage', themeBootScript)(doc, fakeStorage(saved));
      return doc;
    };
    expect(run({ [THEME_KEY]: 'light' }).documentElement.dataset.theme).toBe('light');
    expect(run({}).documentElement.dataset.theme).toBeUndefined();
  });
});

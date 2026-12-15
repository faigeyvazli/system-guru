import { describe, expect, it } from 'vitest';
import { highlightSql } from '@/lib/sql';

const kw = (s: string) => `<span class="tok-kw">${s}</span>`;
const num = (s: string) => `<span class="tok-num">${s}</span>`;
const str = (s: string) => `<span class="tok-str">${s}</span>`;
const com = (s: string) => `<span class="tok-com">${s}</span>`;

describe('highlightSql', () => {
  it('marks keywords, numbers, strings and a trailing comment', () => {
    expect(highlightSql("SELECT 1 FROM t WHERE a = 'x' -- note")).toBe(
      `${kw('SELECT')} ${num('1')} ${kw('FROM')} t ${kw('WHERE')} a = ${str("'x'")} ${com('-- note')}`,
    );
  });

  it('escapes HTML inside strings', () => {
    expect(highlightSql("insert into t values (1, 'a<b');")).toBe(
      `${kw('insert')} ${kw('into')} t ${kw('values')} (${num('1')}, ${str("'a&lt;b'")});`,
    );
  });

  it('leaves digits inside identifiers alone', () => {
    expect(highlightSql('SELECT name FROM tbl2')).toBe(`${kw('SELECT')} name ${kw('FROM')} tbl2`);
  });

  it('keeps line breaks', () => {
    expect(highlightSql('UPDATE accounts SET balance = 180 WHERE id = 1;\nCOMMIT;')).toBe(
      `${kw('UPDATE')} accounts ${kw('SET')} balance = ${num('180')} ${kw('WHERE')} id = ${num('1')};\n${kw('COMMIT')};`,
    );
  });
});

import { describe, expect, it } from 'vitest';
import { CODE_LABEL, highlightCode, highlightShell } from '@/lib/code';
import { highlightSql } from '@/lib/sql';

const com = (s: string) => `<span class="tok-com">${s}</span>`;

describe('highlightShell', () => {
  it('dims a # comment after a space and keeps the command as typed', () => {
    expect(highlightShell('pgbench -c 16 shop   # 16 clients')).toBe(`pgbench -c 16 shop   ${com('# 16 clients')}`);
  });

  it('dims a whole-line comment and keeps line breaks', () => {
    expect(highlightShell('# first\nrabbitmqadmin list queues')).toBe(`${com('# first')}\nrabbitmqadmin list queues`);
  });

  it('leaves a # inside a word alone and escapes HTML', () => {
    expect(highlightShell("echo a#b '<x>'")).toBe("echo a#b '&lt;x&gt;'");
  });
});

describe('highlightCode', () => {
  it('uses the SQL highlighter for sql and the shell one for shell', () => {
    expect(highlightCode('SELECT 1', 'sql')).toBe(highlightSql('SELECT 1'));
    expect(highlightCode('ls # x', 'shell')).toBe(highlightShell('ls # x'));
    expect(CODE_LABEL).toEqual({ sql: 'psql', shell: 'shell' });
  });
});

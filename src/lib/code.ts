/** Highlighting for a step's code panel, by language. Runs at build time (Astro) and in the browser. */
import type { CodeLang } from './iso/types';
import { highlightSql } from './sql';

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Shell: text as typed, with a `#` comment (at the start of a line or after a space) dimmed. */
export function highlightShell(src: string) {
  return src
    .split('\n')
    .map((line) => {
      const m = /(^|\s)#/.exec(line);
      if (!m) return escape(line);
      const at = m.index + m[1].length;
      return escape(line.slice(0, at)) + `<span class="tok-com">${escape(line.slice(at))}</span>`;
    })
    .join('\n');
}

export const highlightCode = (src: string, lang: CodeLang) =>
  lang === 'shell' ? highlightShell(src) : highlightSql(src);

/** The word in the panel's bar: where the reader would paste it. */
export const CODE_LABEL: Record<CodeLang, string> = { sql: 'psql', shell: 'shell' };
/** What the copy button copies, for its accessible name and the failure message. */
export const CODE_NOUN: Record<CodeLang, string> = { sql: 'SQL', shell: 'command' };

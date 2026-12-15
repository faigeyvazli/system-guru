/** Tiny SQL highlighter. Runs at build time (Astro) and in the browser (step changes). */

const KEYWORDS = [
  'select',
  'from',
  'where',
  'insert',
  'into',
  'values',
  'update',
  'set',
  'delete',
  'begin',
  'commit',
  'rollback',
  'create',
  'table',
  'index',
  'on',
  'and',
  'or',
  'not',
  'null',
  'primary',
  'key',
  'int',
  'text',
  'vacuum',
  'analyze',
  'verbose',
  'explain',
  'as',
  'order',
  'by',
  'limit',
  'join',
  'with',
  'returning',
  'isolation',
  'level',
  'read',
  'committed',
  'repeatable',
  'transaction',
  'show',
  'alter',
];
const KW = new RegExp(`\\b(${KEYWORDS.join('|')})\\b`, 'gi');

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function line(src: string) {
  const at = src.indexOf('--');
  const code = at === -1 ? src : src.slice(0, at);
  const comment = at === -1 ? '' : src.slice(at);
  const body = escape(code)
    .replace(/('[^']*')/g, '<span class="tok-str">$1</span>')
    .replace(KW, '<span class="tok-kw">$1</span>')
    .replace(/\b(\d+)\b(?![^<]*>)/g, '<span class="tok-num">$1</span>');
  return body + (comment ? `<span class="tok-com">${escape(comment)}</span>` : '');
}

export function highlightSql(src: string) {
  return src.split('\n').map(line).join('\n');
}

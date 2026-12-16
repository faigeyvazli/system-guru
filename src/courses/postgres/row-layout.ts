import type { Block, InspectorRow } from '@/lib/iso/types';
import { row } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: one row version laid out in memory, eight bytes per floor row (one MAXALIGN word), back to front.
 * Rows 1–3 hold the 23-byte header plus its spare byte; data starts at byte 24 on row 4. Each column is a
 * block as wide as its bytes; padding the alignment rules force in is a dead block labelled "pad".
 */

const W = 8;
const ROWS = 7;

/** A span of bytes [start, start + len) inside the data area (byte 0 = first byte after the header). */
interface Span {
  id: string;
  start: number;
  len: number;
  kind: Block['kind'];
  label: string;
  focus?: boolean;
}
const span = (s: Span): Block => {
  const word = Math.floor(s.start / W);
  const col = s.start % W;
  return {
    id: s.id,
    x: col + 0.14,
    y: 3 + word + 0.14,
    w: s.len - 0.28,
    d: 0.72,
    h: 0.4,
    kind: s.kind,
    label: s.label,
    focus: s.focus,
  };
};
const header = (focus = false): Block => ({
  id: 'hdr',
  x: 0.14,
  y: 0.14,
  w: W - 0.28,
  d: 2.72,
  h: 0.4,
  kind: 'header',
  label: 'header',
  focus,
});

const col = (id: string, start: number, len: number, label: string, focus = false): Span => ({
  id,
  start,
  len,
  kind: 'live',
  label,
  focus,
});
const pad = (id: string, start: number, len: number, focus = false): Span => ({
  id,
  start,
  len,
  kind: 'dead',
  label: 'pad',
  focus,
});

const BAD = {
  active: col('active', 0, 1, 'b'),
  pad1: pad('pad1', 1, 7),
  created: col('created', 8, 8, 'created_at'),
  qty: col('qty', 16, 2, 'qty'),
  pad2: pad('pad2', 18, 6),
  id: col('id', 24, 8, 'id'),
};
const GOOD = {
  id: col('id', 0, 8, 'id'),
  created: col('created', 8, 8, 'created_at'),
  qty: col('qty', 16, 2, 'qty'),
  active: col('active', 18, 1, 'b'),
};

const b = (bytes: string, what: string, size: string, state: InspectorRow['state'] = 'live', label = 'data') =>
  row([bytes, what, size], state, label);
const hdrRow = b('0–23', 'header (23 bytes) + 1 spare byte', '24', 'neutral', 'header');

export const lesson: Lesson = {
  slug: 'row-layout',
  module: 'disk',
  title: 'Column order changes row size',
  summary:
    'Each value in a row must start at an address its type likes, so PostgreSQL slips in padding bytes between columns. Watch a four-column row waste 13 of its 32 data bytes, shrink when the columns are reordered, and see what NULLs and text cost. This is alignment and the null bitmap.',
  minutes: 7,
  versions: 'PostgreSQL 14 to 19, on 64-bit machines',
  prerequisites: ['What a table really is'],
  scene: {
    floors: [
      {
        x: 0,
        y: 0,
        cols: W,
        rows: ROWS,
        label: 'one row version · byte offset = row + column',
        // One tile per byte: rows start at offsets 0, 8, 16 … (one 8-byte word each), columns add 0–7.
        colLabels: Array.from({ length: W }, (_, i) => `+${i}`),
        rowLabels: Array.from({ length: ROWS }, (_, j) => String(j * W)),
      },
    ],
    legend: [
      { kind: 'header', label: 'tuple header' },
      { kind: 'live', label: 'column value' },
      { kind: 'dead', label: 'padding (wasted)' },
    ],
    inspector: {
      title: 'Bytes in this row',
      hint: 'offsets from the start of the row version; 64-bit build',
      columns: ['bytes', 'what', 'size'],
    },
    steps: [
      {
        title: 'Every row starts with 24 bytes',
        body: `<p>Each row version begins with a fixed header of 23 bytes: <code>xmin</code>, <code>xmax</code>, the <code>ctid</code>, and flag bits. The column data must start at a multiple of 8 bytes on a 64-bit machine, so it begins at byte 24, and the spare byte is left for later use.</p>
<p>Here is a table with four columns, declared in an everyday order: a flag, a timestamp, a small count, then the id.</p>`,
        code: `CREATE TABLE events (
  is_active  boolean,
  created_at timestamptz,
  qty        smallint,
  id         bigint
);`,
        blocks: [header(true)],
        rows: [hdrRow],
      },
      {
        title: 'Each type has an alignment',
        body: `<p>Every type has an <em>alignment</em>: the byte boundary its values must start on. <code>boolean</code> needs none, <code>smallint</code> needs 2, <code>integer</code> and most text values 4, and <code>bigint</code>, <code>timestamptz</code> and <code>double precision</code> need 8. The CPU reads aligned values faster, and some machines cannot read misaligned ones at all.</p>
<p><code>is_active</code> goes first, at data byte 0, and takes 1 byte.</p>`,
        code: `SELECT typname, typlen, typalign FROM pg_type
WHERE typname IN ('bool', 'int2', 'int4', 'int8', 'timestamptz', 'text');
-- bool 1 c | int2 2 s | int4 4 i | int8 8 d | timestamptz 8 d | text -1 i`,
        blocks: [header(), span({ ...BAD.active, focus: true })],
        rows: [hdrRow, b('24', 'is_active (boolean)', '1')],
      },
      {
        title: 'Padding fills the gap',
        body: `<p><code>created_at</code> is 8 bytes and must start on a multiple of 8. The next free byte is data byte 1, so PostgreSQL skips 7 bytes and writes the timestamp at byte 8. Those 7 bytes are <em>padding</em>: stored on disk, cached in memory, and never used.</p>
<p>Nothing is wrong with the value; the order of the columns made the gap.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            '<code>is_active</code> took data byte 0. <code>created_at</code> is a <code>timestamptz</code>. Where does it start?',
          options: [
            'At data byte 1, right after <code>is_active</code>',
            'At data byte 4, the middle of the first word',
            'At data byte 8, after 7 bytes of padding',
          ],
          answer: 2,
          explain:
            'A <code>timestamptz</code> is 8-byte aligned, so it starts at the next multiple of 8 and the bytes in between stay as padding.',
        },
        code: `-- data bytes 1 to 7: padding
-- created_at at data bytes 8 to 15`,
        blocks: [header(), span(BAD.active), span({ ...BAD.pad1, focus: true }), span({ ...BAD.created, focus: true })],
        rows: [
          hdrRow,
          b('24', 'is_active', '1'),
          b('25–31', 'padding', '7', 'dead', 'wasted'),
          b('32–39', 'created_at', '8'),
        ],
      },
      {
        title: '13 of 32 bytes wasted',
        body: `<p><code>qty</code> fits at byte 16, taking 2 bytes. Then <code>id</code>, a <code>bigint</code>, needs another 8-byte boundary: 6 more bytes of padding, and <code>id</code> at bytes 24 to 31.</p>
<p>The data area is 32 bytes, of which 19 hold values and 13 are padding. With the header, each row takes 56 bytes, plus a 4-byte line pointer in the page. Across 100 million rows that padding is 1.3 GB.</p>`,
        code: `SELECT pg_column_size(ROW(true, now(), 1::smallint, 1::bigint));
-- 56  (24 header + 32 data)`,
        blocks: [header(), ...Object.values(BAD).map((s) => span({ ...s, focus: s.kind === 'dead' }))],
        rows: [
          hdrRow,
          b('24, 40–41', 'is_active, qty', '3'),
          b('25–31, 42–47', 'padding', '13', 'dead', 'wasted'),
          b('32–39, 48–55', 'created_at, id', '16'),
          b('total', 'row version', '56', 'warning', 'size'),
        ],
      },
      {
        title: 'Biggest alignment first',
        body: `<p>Declare the same columns from the strictest alignment to the loosest: the two 8-byte values first, then <code>smallint</code>, then <code>boolean</code>. Every value now starts on its boundary without any gap: 8 + 8 + 2 + 1 = 19 bytes of data.</p>
<p>The row takes 43 bytes, and the next row in the page still starts on an 8-byte boundary, so it occupies 48 instead of 56. That is one row in seven saved.</p>`,
        ask: {
          kind: 'pick',
          prompt:
            'The columns are declared again, from the strictest alignment to the loosest. Which block ends up last in the data area?',
          answer: 'active',
          explain:
            'Columns now run from strictest to loosest alignment, so the 1-byte <code>boolean</code> comes last and follows <code>smallint</code> without a gap.',
        },
        code: `CREATE TABLE events (
  id         bigint,
  created_at timestamptz,
  qty        smallint,
  is_active  boolean
);
SELECT pg_column_size(ROW(1::bigint, now(), 1::smallint, true));  -- 43`,
        blocks: [header(), ...Object.values(GOOD).map((s) => span({ ...s, focus: true }))],
        rows: [
          hdrRow,
          b('24–39', 'id, created_at', '16'),
          b('40–42', 'qty, is_active', '3'),
          b('total', 'row version', '43 (48 in the page)', 'live', 'size'),
        ],
      },
      {
        title: 'Text is placed after the fixed columns',
        body: `<p>Variable-length values such as <code>text</code>, <code>varchar</code> and <code>numeric</code> carry a length header. A short value, under 127 bytes, gets a 1-byte header and is not aligned at all; a longer one gets a 4-byte header and 4-byte alignment.</p>
<p>So the usual advice is: fixed-width columns by descending alignment first, variable-length columns after them. Do not twist a schema for a few bytes, but on wide tables with hundreds of millions of rows it adds up.</p>`,
        code: `ALTER TABLE events ADD COLUMN status text;
-- a stored value 'paid' takes 5 bytes: a 1-byte header + 4 characters,
-- right after is_active, with no alignment padding`,
        blocks: [
          header(),
          ...Object.values(GOOD).map(span),
          span({ id: 'note', start: 19, len: 5, kind: 'chunk', label: 'status', focus: true }),
        ],
        rows: [
          hdrRow,
          b('24–42', 'fixed-width columns', '19'),
          b('43–47', "status 'paid' (1-byte header)", '5', 'chunk', 'varlena'),
        ],
      },
      {
        title: 'A NULL takes no data space',
        body: `<p>When a row contains a NULL, its header gets a <em>null bitmap</em>: one bit per column, saying which ones are NULL. A NULL value then takes no space in the data area at all. Rows without NULLs have no bitmap.</p>
<p>For up to 8 columns, the bitmap fits in the header's spare byte, so the header stays 24 bytes. With 9 to 72 columns it needs more and the header grows to 32 bytes, but only in rows that contain a NULL.</p>`,
        code: `SELECT pg_column_size(ROW(1::bigint, now(), NULL::smallint, true));
-- 41: qty is NULL and takes no bytes; the bitmap uses the spare byte`,
        blocks: [
          header(true),
          span(GOOD.id),
          span(GOOD.created),
          span({ id: 'active', start: 16, len: 1, kind: 'live', label: 'b', focus: true }),
        ],
        rows: [
          { ...hdrRow, cells: ['0–23', 'header + null bitmap (1 byte)', '24'] },
          b('24–39', 'id, created_at', '16'),
          b('—', 'qty is NULL', '0', 'neutral', 'null'),
          b('40', 'is_active', '1'),
        ],
      },
      {
        title: 'Where the bytes go',
        body: `<p>For a small row the fixed costs dominate: 24 bytes of header and a 4-byte line pointer before any data, so a row with two integers still takes 36 bytes in the page. Padding comes on top, decided by column order.</p>
<p><code>ALTER TABLE</code> cannot reorder existing columns; that takes a new table and a copy. So choose the order when you create a big table, and check it with <code>pg_column_size</code>.</p>`,
        code: `-- average stored row size of a table
SELECT avg(pg_column_size(t.*)) FROM events t;

-- column order as declared
SELECT attname, atttypid::regtype, attlen, attalign
FROM pg_attribute WHERE attrelid = 'events'::regclass AND attnum > 0
ORDER BY attnum;`,
        blocks: [header(), ...Object.values(GOOD).map(span)],
        rows: [
          b('header', 'every row version', '24', 'neutral', 'fixed'),
          b('line pointer', 'every row version', '4', 'neutral', 'fixed'),
          b('padding', 'depends on column order', '0–7 per gap', 'dead', 'variable'),
        ],
      },
    ],
  },
  takeaways: [
    'Every row version has a 23-byte header, and its data starts at the next 8-byte boundary: 24 bytes before the first value, plus a 4-byte line pointer.',
    "Each value starts on its type's alignment boundary (1, 2, 4 or 8 bytes), so the order of columns decides how much padding a row carries.",
    'Declaring columns from the strictest alignment to the loosest, then variable-length ones, removes most padding: 56 bytes become 48 in the example.',
    'A NULL takes no data space; rows with NULLs get a null bitmap, free for up to 8 columns.',
  ],
  further: [
    {
      label: 'Database page layout: row layout',
      href: 'https://www.postgresql.org/docs/current/storage-page-layout.html',
    },
    { label: 'pg_type: typalign', href: 'https://www.postgresql.org/docs/current/catalog-pg-type.html' },
    { label: 'TOAST: short varlena headers', href: 'https://www.postgresql.org/docs/current/storage-toast.html' },
  ],
};

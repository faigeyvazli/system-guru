import type { Block, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: two floors. Back: the docs table's heap page (6 pointers).
 * Front: its TOAST table, where chunk_seq 0..5 of one big value land.
 * Row 4's body is 10,200 bytes of random CJK characters (3 bytes each in UTF-8) that pglz and lz4
 * cannot shrink: 5 chunks of 1,996 bytes + 1 of 220.
 */

// The TOAST floor sits in front of the heap page. Chunk 0 is directly in front of row 4 (equal x − y), so the
// pointer arrows from row 4 drop down instead of arcing over row 3's label. It sits 3 back (not 2) so its chunks
// clear the heap page's tile numbers on the slab's front face (tests/unit/tile-numbers.test.ts checks it).
const TOAST_X = 5;
const TOAST_Y = 3;
const heapRow = (id: string, n: number, kind: Block['kind'], label: string, focus = false) =>
  tup(id, n, kind, label, { focus });
const chunk = (seq: number, focus = false) =>
  tup(`c${seq}`, seq + 1, 'chunk', String(seq), { focus, x0: TOAST_X, y0: TOAST_Y });
const chunks = (focus = false) => [0, 1, 2, 3, 4, 5].map((s) => chunk(s, focus));

const r1 = heapRow('r1', 1, 'live', '1');
const r2 = heapRow('r2', 2, 'live', '2');
const r3 = (focus = false) => heapRow('r3', 3, 'live', '3', focus);
const r4 = (kind: Block['kind'] = 'live', focus = false) => heapRow('r4', 4, kind, '4', focus);

const toChunks = (from: string): Link => ({ id: `t-${from}`, from, to: 'c0', kind: 'points' });

const cols = (item: string, value: string, where: string, inRow: string) => [item, value, where, inRow];
const i1 = row(cols('row 1', '120 B', 'inline', '121 B'), 'live', 'row');
const i2 = row(cols('row 2', '300 B', 'inline', '304 B'), 'live', 'row');
const i3 = row(cols('row 3', '12,000 B', 'compressed, inline', 'well under 1 KB'), 'live', 'row');
const i4 = row(cols('row 4', '10,200 B', 'TOAST, 6 chunks', '18 B pointer'), 'live', 'row');
const chunkRows = [0, 1, 2, 3, 4, 5].map((s) =>
  row(cols(`chunk ${s}`, s < 5 ? '1,996 B' : '220 B', 'pg_toast_24610', '—'), 'chunk'),
);

export const lesson: Lesson = {
  slug: 'toast',
  module: 'disk',
  title: 'Where big values go',
  summary:
    'A row has to fit in an 8 KB page, yet a text value can be 1 GB. Watch PostgreSQL compress a big value, then cut one into chunks and store them in a second table. This is TOAST.',
  minutes: 9,
  versions: 'PostgreSQL 14 to 18',
  prerequisites: ['What a table really is', 'Why UPDATE writes a new row'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 6, rows: 1, label: 'docs · page 0' },
      { x: TOAST_X, y: TOAST_Y, cols: 6, rows: 1, numbers: false, label: 'pg_toast_24610' },
    ],
    legend: [
      { kind: 'live', label: 'row' },
      { kind: 'chunk', label: 'TOAST chunk' },
      { kind: 'dead', label: 'dead version' },
    ],
    inspector: {
      title: 'Where the bytes are',
      columns: ['item', 'value size', 'stored as', 'in the row'],
    },
    steps: [
      {
        title: 'Every row must fit on one page',
        body: `<p>A row cannot be split across pages, so it has to fit in 8 KB. Yet a <code>text</code> or <code>jsonb</code> value can be up to 1 GB. PostgreSQL bridges the gap with <em>TOAST</em>, The Oversized-Attribute Storage Technique.</p>
<p>Every table with a column like that gets a companion TOAST table, created empty. Rows 1 and 2 are small, so their values sit inside the row as usual.</p>`,
        code: `CREATE TABLE docs (id int, title text, body text);

SELECT reltoastrelid::regclass FROM pg_class
WHERE relname = 'docs';  -- pg_toast.pg_toast_24610`,
        blocks: [r1, r2],
        rows: [i1, i2],
      },
      {
        title: 'Big values get compressed first',
        body: `<p>Row 3's body is 12,000 bytes, far too big. When a row is wider than about 2 KB, PostgreSQL first tries to compress its largest values.</p>
<p>This body is the same three letters over and over, so it shrinks to well under 1 KB and stays inside the row. Nothing goes to the TOAST table yet.</p>`,
        code: `INSERT INTO docs VALUES (3, 'repeat', repeat('abc', 4000));

SELECT octet_length(body), pg_column_size(body)
FROM docs WHERE id = 3;  -- 12000 | well under 1000`,
        blocks: [r1, r2, r3(true)],
        rows: [i1, i2, i3],
      },
      {
        title: 'Still too big: cut into chunks',
        body: `<p>Row 4's body is 10,200 bytes of random characters, which do not compress. So PostgreSQL moves the value out of the row into the TOAST table, cut into chunks of 1,996 bytes: five full chunks and one of 220 bytes.</p>
<p>The row keeps only an 18-byte <em>TOAST pointer</em>, which names the value to fetch. On the heap page, row 4 is as small as the others.</p>`,
        code: `INSERT INTO docs
SELECT 4, 'random',
       string_agg(chr(19968 + (random() * 20000)::int), '')
FROM generate_series(1, 3400);  -- needs a UTF8 database: 3,400 characters, 10,200 bytes

SELECT chunk_seq, length(chunk_data)
FROM pg_toast.pg_toast_24610;  -- 0..4: 1996, 5: 220`,
        blocks: [r1, r2, r3(), r4('live', true), ...chunks(true)],
        links: [toChunks('r4')],
        rows: [i1, i2, i3, i4, ...chunkRows],
      },
      {
        title: 'Reading the value glues it back',
        body: `<p>When a query asks for <code>body</code>, PostgreSQL follows the pointer, finds the six chunks through the TOAST table's index, and joins them back into one value.</p>
<p>A query that never mentions <code>body</code> never touches the TOAST table. That is why <code>SELECT id, title</code> can be much faster than <code>SELECT *</code> on a table full of large text or jsonb.</p>`,
        ask: {
          kind: 'pick',
          prompt: 'A query asks for the <code>body</code> of row 4. Which block does PostgreSQL read first?',
          answer: 'r4',
          explain:
            'Row 4 holds the 18-byte TOAST pointer, and PostgreSQL follows it to the six chunks in the TOAST table.',
        },
        code: `SELECT id, title FROM docs;               -- heap page only
SELECT length(body) FROM docs WHERE id = 4;  -- heap + 6 chunks`,
        blocks: [r1, r2, r3(), r4('live', true), ...chunks()],
        links: [
          toChunks('r4'),
          ...[0, 1, 2, 3, 4, 5].map((s): Link => ({ id: `read${s}`, from: 'r4', to: `c${s}`, kind: 'sees' })),
        ],
        rows: [i1, i2, i3, i4, ...chunkRows],
      },
      {
        title: 'Updating another column reuses the chunks',
        body: `<p>Changing the title writes a new row version at pointer 5, as every UPDATE does. But the 10 KB body did not change, so the new version copies only the 18-byte pointer.</p>
<p>Both versions point at the same six chunks. Nothing in the TOAST table is rewritten. Once VACUUM removes the old version, the chunks still belong to the new one.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            '<code>UPDATE docs SET title = ... WHERE id = 4</code> changes only the title. What happens to the six chunks of the 10 KB body?',
          options: [
            'PostgreSQL copies them into six new chunks',
            'PostgreSQL deletes them and writes them again',
            'They stay, and the new row version points at them',
          ],
          answer: 2,
          explain:
            'The body did not change, so the new row version copies only its 18-byte TOAST pointer and shares the existing chunks.',
        },
        code: `UPDATE docs SET title = 'random v2' WHERE id = 4;`,
        blocks: [r1, r2, r3(), r4('dead'), heapRow('r5', 5, 'live', '4', true), ...chunks()],
        links: [toChunks('r4'), toChunks('r5')],
        rows: [
          i1,
          i2,
          i3,
          row(cols('row 4 (old)', '10,200 B', 'TOAST, same chunks', '18 B pointer'), 'dead'),
          row(cols('row 4 (new)', '10,200 B', 'TOAST, same chunks', '18 B pointer'), 'live', 'row'),
          ...chunkRows,
        ],
      },
      {
        title: 'Each column picks a strategy',
        body: `<p>Every column has a storage strategy. <code>EXTENDED</code>, the default for text and jsonb, compresses first and moves out second. <code>EXTERNAL</code> moves out without compressing, which makes <code>substring()</code> on long text fast. <code>MAIN</code> compresses and moves out only as a last resort. <code>PLAIN</code> does neither and is used for fixed-size types such as integer.</p>
<p>You can also pick the compression method: <code>lz4</code> is usually faster than <code>pglz</code>, the default up to PostgreSQL 18, if your build includes it. Either setting applies to values written from then on.</p>`,
        code: `-- either: move big values out, never compress
ALTER TABLE docs ALTER COLUMN body SET STORAGE EXTERNAL;

-- or: keep EXTENDED, compress with lz4 instead of pglz
ALTER TABLE docs ALTER COLUMN body SET COMPRESSION lz4;`,
        blocks: [r1, r2, r3(), r4('dead'), heapRow('r5', 5, 'live', '4'), ...chunks()],
        links: [toChunks('r4'), toChunks('r5')],
        rows: [
          i1,
          i2,
          i3,
          row(cols('row 4 (old)', '10,200 B', 'TOAST, same chunks', '18 B pointer'), 'dead'),
          row(cols('row 4 (new)', '10,200 B', 'TOAST, same chunks', '18 B pointer'), 'live', 'row'),
          ...chunkRows,
        ],
      },
    ],
  },
  takeaways: [
    'A row must fit in an 8 KB page. When it passes about 2 KB, PostgreSQL compresses its largest values, and if that is not enough, moves them to the TOAST table in chunks of about 2 KB.',
    'The row keeps an 18-byte pointer. Reading the value costs extra lookups; not selecting the column costs nothing.',
    'Select only the columns you need from tables with large text or jsonb.',
    'An UPDATE that leaves a large value unchanged reuses its chunks.',
    'Storage strategy (EXTENDED, EXTERNAL, MAIN, PLAIN) and compression (pglz, lz4) are set per column.',
  ],
  further: [
    { label: 'TOAST', href: 'https://www.postgresql.org/docs/current/storage-toast.html' },
    {
      label: 'ALTER TABLE: SET STORAGE and SET COMPRESSION',
      href: 'https://www.postgresql.org/docs/current/sql-altertable.html',
    },
    {
      label: 'Database object size functions',
      href: 'https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-ADMIN-DBSIZE',
    },
  ],
};

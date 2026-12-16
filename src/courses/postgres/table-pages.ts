import type { Block, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: one 8 KB heap page drawn as 10 tiles, first byte at the back, last byte at the front.
 * Tile 1 is the page header, line pointers grow forward from tile 2,
 * row data is stacked backward from tile 10. Labels on rows are their size on the page.
 *
 * Byte numbers (8 KB page, 64-bit build, no NULLs):
 *   row (1,'hi')    t_len 24 + 4 + 3 = 31, stored in 32  -> offset 8160
 *   row (2,'hello') t_len 24 + 4 + 6 = 34, stored in 40  -> offset 8120
 *   row (3,'hey')   t_len 24 + 4 + 4 = 32, stored in 32  -> offset 8088
 *   lower = 24 + 4 * pointers
 */

const header = (focus = false): Block => ({ ...tup('hdr', 1, 'header', 'hdr', { focus }), h: 0.45 });
const lp = (n: number, focus = false) => tup(`lp${n}`, n + 1, 'pointer', String(n), { focus });
const t1 = (focus = false) => tup('t1', 10, 'live', '32B', { focus });
const t2 = (focus = false) => tup('t2', 9, 'live', '40B', { focus });
const t3 = (focus = false) => tup('t3', 8, 'live', '32B', { focus });
const points = (n: number): Link => ({ id: `p${n}`, from: `lp${n}`, to: `t${n}`, kind: 'points' });

const r1 = row(['(0,1)', '8160', '31', '1, hi'], 'live', 'row');
const r2 = row(['(0,2)', '8120', '34', '2, hello'], 'live', 'row');
const r3 = row(['(0,3)', '8088', '32', '3, hey'], 'live', 'row');

export const lesson: Lesson = {
  slug: 'table-pages',
  module: 'disk',
  title: 'What a table really is',
  summary:
    'Open up one 8 KB page of a real table: the header, the pointer array, the rows packed from the back, and the address every row gets.',
  minutes: 8,
  versions: 'PostgreSQL 13 to 18',
  prerequisites: ['CREATE TABLE and INSERT'],
  scene: {
    cols: 10,
    rows: 1,
    floorLabel: 'notes · page 0 · 8 KB',
    legend: [
      { kind: 'header', label: 'page header' },
      { kind: 'pointer', label: 'line pointer' },
      { kind: 'live', label: 'row (size on page)' },
    ],
    inspector: {
      title: 'Page items',
      hint: 'from <code>heap_page_items()</code>',
      columns: ['ctid', 'lp_off', 'lp_len', 'data'],
    },
    steps: [
      {
        title: 'A table is a file of 8 KB pages',
        body: `<p>On disk, a table is a plain file in PostgreSQL's data directory. PostgreSQL cuts that file into <em>pages</em> of 8 KB each, and it always reads and writes whole pages, never a single row.</p>
<p>This table has one row, so its file holds one page: page 0. The drawing is that page, from its first byte at the back to its last byte at the front.</p>`,
        code: `CREATE TABLE notes (id int, body text);
INSERT INTO notes VALUES (1, 'hi');

SELECT pg_relation_filepath('notes');  -- base/16384/24601
SELECT pg_relation_size('notes');      -- 8192`,
        blocks: [header(), lp(1), t1()],
        links: [points(1)],
        rows: [r1],
      },
      {
        title: 'The header says where free space is',
        body: `<p>Every page starts with a 24-byte <em>page header</em>. Two numbers in it matter most: <code>lower</code>, the byte where free space begins, and <code>upper</code>, the byte where it ends.</p>
<p>With one row on the page, free space runs from byte 28 to byte 8160. Everything between those two numbers is empty and ready for the next row.</p>`,
        code: `CREATE EXTENSION pageinspect;  -- needs a superuser

SELECT lower, upper
FROM page_header(get_raw_page('notes', 0));
--  lower | upper
--     28 |  8160`,
        blocks: [header(true), lp(1), t1()],
        links: [points(1)],
        rows: [r1],
      },
      {
        title: 'Pointers grow forward, rows grow back',
        body: `<p>Right after the header comes an array of <em>line pointers</em>. Each is 4 bytes and says where one row starts and how long it is. The array grows from the start of the page toward the end.</p>
<p>The rows themselves are packed from the end of the page toward the start. Free space is the gap in the middle, and the page is full when the two sides meet.</p>`,
        ask: {
          kind: 'choose',
          prompt: 'Two more rows are inserted into page 0. What happens to <code>lower</code> and <code>upper</code>?',
          options: [
            '<code>lower</code> goes up and <code>upper</code> goes down',
            'Both go up, because the page holds more bytes',
            '<code>upper</code> stays at 8160 and only <code>lower</code> moves',
          ],
          answer: 0,
          explain:
            'Each new row adds a pointer at the start of free space and its data at the end, so free space shrinks from both sides.',
        },
        code: `INSERT INTO notes VALUES (2, 'hello'), (3, 'hey');

SELECT lower, upper
FROM page_header(get_raw_page('notes', 0));
--  lower | upper
--     36 |  8088`,
        blocks: [header(), lp(1), lp(2, true), lp(3, true), t1(), t2(true), t3(true)],
        links: [points(1), points(2), points(3)],
        rows: [r1, r2, r3],
      },
      {
        title: "A row's address is its ctid",
        body: `<p>Every row has an address called <code>ctid</code>: the page number, then the line pointer number. <code>(0,2)</code> means page 0, pointer 2. Indexes store these addresses to find rows.</p>
<p>The address names the pointer, not the byte where the row starts, so PostgreSQL can move a row inside its page and only fix the pointer. Do not use ctid as a lasting id, though: an UPDATE gives the row a new one, as the next lesson shows.</p>`,
        code: `SELECT ctid, * FROM notes;
--  ctid  | id | body
--  (0,1) |  1 | hi
--  (0,2) |  2 | hello
--  (0,3) |  3 | hey`,
        blocks: [header(), lp(1), lp(2, true), lp(3), t1(), t2(true), t3()],
        links: [points(1), points(2), points(3)],
        rows: [r1, r2, r3],
      },
      {
        title: 'Each row carries its own header',
        body: `<p>Each row starts with a 23-byte <em>tuple header</em>, padded to 24. It records which transaction created the row and which one deleted it, the row's own address (or, after an UPDATE, the address of its newer version), and flags such as "has NULLs".</p>
<p>So row 1, one integer and the word 'hi', is 31 bytes: 24 of header and 7 of data. Rounded up to a multiple of 8, it takes 32 bytes on the page, plus its 4-byte pointer. For narrow rows, the overhead is most of the row.</p>`,
        code: `SELECT lp, t_xmin, t_hoff, lp_len
FROM heap_page_items(get_raw_page('notes', 0));
--  lp | t_xmin | t_hoff | lp_len
--   1 |    790 |     24 |     31
--   2 |    791 |     24 |     34
--   3 |    791 |     24 |     32`,
        blocks: [header(), lp(1, true), lp(2), lp(3), t1(true), t2(), t3()],
        links: [points(1), points(2), points(3)],
        rows: [r1, r2, r3],
      },
      {
        title: 'A full page means a new page',
        body: `<p>Keep inserting and the pointers and the rows grow toward each other. Rows like row 1 take 36 bytes each, 32 plus a pointer, so page 0 ends up holding 226 of them.</p>
<p>When the next row does not fit, PostgreSQL puts it on another page with room, which it looks up in the <em>free space map</em>, or adds a new 8 KB page to the end of the file. A table grows one page at a time.</p>`,
        ask: {
          kind: 'choose',
          prompt: 'Page 0 is full and one more row is inserted. What does PostgreSQL do?',
          options: [
            'It puts the row on another page, or adds a new 8 KB page to the file',
            'It stretches page 0 beyond 8 KB',
            'It overwrites the oldest row on page 0',
          ],
          answer: 0,
          explain:
            'A page never grows past its fixed size, 8 KB by default, so the row goes to another page with room or to a new page at the end of the file.',
        },
        code: `INSERT INTO notes
SELECT g, 'hi' FROM generate_series(4, 300) g;

SELECT pg_relation_size('notes');  -- 16384: two pages
SELECT ctid FROM notes ORDER BY ctid DESC LIMIT 1;  -- (1,74)`,
        blocks: [
          header(),
          lp(1),
          lp(2),
          lp(3),
          tup('lpMore', 5, 'pointer', '…', { focus: true }),
          tup('lp226', 6, 'pointer', '226', { focus: true }),
          tup('t226', 7, 'live', '32B', { focus: true }),
          t3(),
          t2(),
          t1(),
        ],
        links: [points(1), points(2), points(3), { id: 'p226', from: 'lp226', to: 't226', kind: 'points' }],
        rows: [
          r1,
          r2,
          r3,
          row(['(0,226)', '952', '31', '226, hi'], 'live', 'row'),
          row(['(1,74)', '5824', '31', '300, hi'], 'live', 'page 1'),
        ],
      },
    ],
  },
  takeaways: [
    'A table is a file of 8 KB pages, and PostgreSQL reads and writes whole pages.',
    'A page is a 24-byte header, an array of 4-byte line pointers growing from the start, and rows packed from the end.',
    'A row’s address, ctid, is (page, pointer). It changes when the row is updated, so it is not a lasting id.',
    'Every row pays a 24-byte header and a 4-byte pointer before any data. For narrow tables that overhead dominates.',
  ],
  further: [
    { label: 'Database page layout', href: 'https://www.postgresql.org/docs/current/storage-page-layout.html' },
    { label: 'pageinspect', href: 'https://www.postgresql.org/docs/current/pageinspect.html' },
    {
      label: 'System columns (ctid, xmin, xmax)',
      href: 'https://www.postgresql.org/docs/current/ddl-system-columns.html',
    },
    { label: 'Free space map', href: 'https://www.postgresql.org/docs/current/storage-fsm.html' },
  ],
};

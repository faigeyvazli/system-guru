import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage, back to front: two shared buffers (pages 3 and 1 of orders), the WAL as a row of records
 * appended left to right, and the same two pages in the data file. Amber means "only in memory" for
 * both a dirty buffer and a WAL record not yet flushed; lime is a WAL record safely on disk.
 * LSNs are examples; real ones depend on everything else the server has written.
 */

const BUF_X = -1;
const BUF_Y = 0;
const WAL_Y = 3;
const FILE_X = 5;
const FILE_Y = 6;

type Rec = { id: string; label: string; lsn: string; what: string; flushed: boolean };
const R1 = { id: 'r1', label: 'UPD', lsn: '0/3000148', what: 'heap UPDATE, orders page 3' };
const R2 = { id: 'r2', label: 'CMT', lsn: '0/3000190', what: 'COMMIT of transaction 741' };
const R3 = { id: 'r3', label: 'FPI', lsn: '0/3002260', what: 'heap UPDATE, orders page 1, with full page image' };
const R4 = { id: 'r4', label: 'CMT', lsn: '0/30022A8', what: 'COMMIT of transaction 742' };

const recs = (list: Rec[], focus: string[] = []): Block[] =>
  list.map((r, i) =>
    tup(r.id, i + 1, r.flushed ? 'chunk' : 'new', r.label, { y0: WAL_Y, focus: focus.includes(r.id) }),
  );

const buf = (page: 1 | 3, dirty: boolean, focus = false): Block =>
  tup(`b-p${page}`, page === 3 ? 1 : 2, dirty ? 'new' : 'live', `p${page}`, { x0: BUF_X, y0: BUF_Y, focus });
const file = (focus: number[] = []): Block[] =>
  [3, 1].map((p, i) => tup(`f-p${p}`, i + 1, 'header', `p${p}`, { x0: FILE_X, y0: FILE_Y, focus: focus.includes(p) }));

const link = (from: string, to: string, kind: Link['kind'] = 'points'): Link => ({
  id: `${from}-${to}`,
  from,
  to,
  kind,
});

const recRow = (r: Rec): InspectorRow =>
  row(
    [r.what, r.lsn, r.flushed ? 'pg_wal on disk' : 'WAL buffers (memory)'],
    r.flushed ? 'chunk' : 'new',
    r.flushed ? 'flushed' : 'memory',
  );
const pageRow = (page: number, lsn: string, dirty: boolean): InspectorRow =>
  row(
    [`orders page ${page}, page LSN`, lsn, dirty ? 'shared buffer, dirty' : 'buffer = data file'],
    dirty ? 'new' : 'live',
    dirty ? 'dirty' : 'clean',
  );

const f = (r: Omit<Rec, 'flushed'>, flushed: boolean): Rec => ({ ...r, flushed });

export const lesson: Lesson = {
  slug: 'wal',
  module: 'memory',
  title: 'Write the diary first',
  summary:
    'A committed change can sit in memory for minutes before its page reaches the data file, yet a power cut does not lose it. Watch PostgreSQL write a short note of every change to a log first, flush that log at COMMIT, and only later write the page. This is the write-ahead log, the WAL.',
  minutes: 10,
  versions: 'PostgreSQL 14 to 19; pg_walinspect needs 15',
  prerequisites: ["PostgreSQL's own page cache"],
  scene: {
    floors: [
      { x: BUF_X, y: BUF_Y, cols: 2, rows: 1, numbers: false, label: 'shared buffers' },
      { x: 0, y: WAL_Y, cols: 6, rows: 1, numbers: false, label: 'WAL · appended left to right' },
      { x: FILE_X, y: FILE_Y, cols: 2, rows: 1, numbers: false, label: 'orders file' },
    ],
    legend: [
      { kind: 'new', label: 'only in memory' },
      { kind: 'chunk', label: 'WAL record on disk' },
      { kind: 'live', label: 'buffer same as the file' },
      { kind: 'header', label: 'page in the data file' },
    ],
    inspector: {
      title: 'WAL records and pages',
      hint: 'LSNs are examples; <code>pg_current_wal_lsn()</code> shows yours',
      columns: ['what', 'LSN', 'where'],
    },
    steps: [
      {
        title: 'A change that lives in memory',
        body: `<p>From the previous lesson: an <code>UPDATE</code> changes a page in shared buffers, and the page is written to the data file later. If the server lost power in between, the change would be gone.</p>
<p>Writing every changed 8 KB page at each <code>COMMIT</code> would be safe but slow. The pages are spread all over the data files, so each commit would mean several random writes, and a page changed 100 times would be written 100 times.</p>`,
        code: `CREATE EXTENSION pg_walinspect;     -- PostgreSQL 15 and later
CREATE EXTENSION pageinspect;

SELECT pg_current_wal_lsn();  -- e.g. 0/3000110`,
        blocks: [buf(3, false), buf(1, false), ...file()],
        rows: [pageRow(3, '0/2FFF8D0', false), pageRow(1, '0/2FFF9A8', false)],
      },
      {
        title: 'First, a note in the diary',
        body: `<p>Before it changes the page, PostgreSQL appends a <em>WAL record</em> to the write-ahead log: a short description of the change, here "on page 3 of <code>orders</code>, this row version replaces that one". Then it changes the page in the buffer.</p>
<p>The WAL is one long sequence of records, stored in 16 MB files under <code>pg_wal</code>. New records first go to a small area of memory, the WAL buffers. Like a diary, the log is only ever appended to.</p>`,
        code: `BEGIN;
UPDATE orders SET total = 20 WHERE ctid = '(3,1)';
-- WAL record written to WAL buffers, then page 3 changed`,
        blocks: [buf(3, true, true), buf(1, false), ...recs([f(R1, false)], ['r1']), ...file()],
        links: [link('r1', 'b-p3', 'sees')],
        rows: [recRow(f(R1, false)), pageRow(3, '0/3000148', true)],
      },
      {
        title: 'Every record has an address',
        body: `<p>Each record sits at a byte position in the log, its <em>LSN</em> (log sequence number), written as two hexadecimal halves such as <code>0/3000148</code>. LSNs only grow, so comparing two of them tells you which came first.</p>
<p>Every page carries an LSN in its header too: the position of the last WAL record that changed it. Page 3 now points at the record just written. Recovery and replication both depend on that link.</p>`,
        code: `SELECT lsn FROM page_header(get_raw_page('orders', 3));
-- 0/3000148   (the record that last changed page 3)

SELECT pg_current_wal_lsn();`,
        blocks: [buf(3, true, true), buf(1, false), ...recs([f(R1, false)], ['r1']), ...file()],
        links: [link('r1', 'b-p3', 'sees')],
        rows: [recRow(f(R1, false)), pageRow(3, '0/3000148', true)],
      },
      {
        title: 'COMMIT flushes the diary',
        body: `<p><code>COMMIT</code> appends a commit record, then waits until the WAL up to that record is <em>flushed</em>: written to disk and confirmed by the operating system with a call such as <code>fsync</code>. Only then does it return.</p>
<p>The page itself is still dirty in memory, and the data file still has the old row. That is fine: the change is on disk in the WAL. Appending a few hundred bytes to the end of one file is much cheaper than writing 8 KB pages in many places.</p>`,
        code: `COMMIT;  -- returns once the commit record is on disk

SHOW synchronous_commit;  -- on`,
        ask: {
          kind: 'choose',
          prompt:
            'The transaction runs <code>COMMIT</code>. With the default settings, what must be on disk before <code>COMMIT</code> returns?',
          options: [
            'Page 3, written to the data file',
            'The WAL up to the commit record',
            'Every dirty page in shared buffers',
          ],
          answer: 1,
          explain:
            '<code>COMMIT</code> waits only until the WAL up to its commit record is flushed, which is much cheaper than writing 8 KB pages in many places.',
        },
        blocks: [buf(3, true), buf(1, false), ...recs([f(R1, true), f(R2, true)], ['r1', 'r2']), ...file([3])],
        rows: [recRow(f(R1, true)), recRow(f(R2, true)), pageRow(3, '0/3000148', true)],
      },
      {
        title: 'The page follows, WAL first',
        body: `<p>Later, the background writer or the checkpointer writes page 3 to the data file. Before writing any page, PostgreSQL flushes the WAL up to that page's LSN. This is the one rule that gives the log its name: <em>write-ahead</em>.</p>
<p>So at every moment, each change is on disk in at least one form: in the data file, or as a WAL record that describes it. Once page 3 is written, the buffer matches the file and is clean again.</p>`,
        code: `-- happens on its own; a CHECKPOINT forces it
CHECKPOINT;

SELECT isdirty FROM pg_buffercache
WHERE relfilenode = pg_relation_filenode('orders') AND relblocknumber = 3;
-- f`,
        ask: {
          kind: 'choose',
          prompt: 'The checkpointer writes page 3 to the data file. What happens to its buffer?',
          options: [
            'It stays dirty until the next checkpoint',
            'It stays in shared buffers and becomes clean',
            'It is removed from shared buffers',
          ],
          answer: 1,
          explain:
            'Writing a page does not evict it: the buffer now matches the data file, so it is clean and still serves reads.',
        },
        blocks: [buf(3, false, true), buf(1, false), ...recs([f(R1, true), f(R2, true)]), ...file([3])],
        links: [link('b-p3', 'f-p3')],
        rows: [recRow(f(R1, true)), recRow(f(R2, true)), pageRow(3, '0/3000148', false)],
      },
      {
        title: 'The first change logs the whole page',
        body: `<p>An 8 KB page is written to disk in smaller pieces, so a crash in the middle can leave a <em>torn page</em>: part new bytes, part old. A small record cannot repair that.</p>
<p>So the first time a page changes after each checkpoint, PostgreSQL puts a full copy of the page into the WAL record, a full page image. Page 1 changes now, and its record carries up to 8 KB (the empty middle of the page is left out) instead of under 100 bytes. That is why WAL volume jumps right after a checkpoint. <code>full_page_writes</code> is on by default.</p>`,
        code: `BEGIN;
UPDATE orders SET total = 30 WHERE ctid = '(1,1)';
-- first change to page 1 since the last checkpoint:
-- the record includes a full page image

SHOW full_page_writes;  -- on`,
        ask: {
          kind: 'choose',
          prompt:
            'With the default settings, page 1 changes for the first time since the last checkpoint. What does PostgreSQL put into the WAL record?',
          options: [
            'A short description of the change, as for every other change',
            'A short description of the change and a full copy of the page',
            'Only the new row version, without any description',
          ],
          answer: 1,
          explain:
            'The first change to a page after a checkpoint logs a full page image, because a crash can leave a torn page that a small record cannot repair.',
        },
        blocks: [
          buf(3, false),
          buf(1, true, true),
          ...recs([f(R1, true), f(R2, true), f(R3, false)], ['r3']),
          ...file(),
        ],
        links: [link('r3', 'b-p1', 'sees')],
        rows: [recRow(f(R2, true)), recRow(f(R3, false)), pageRow(1, '0/3002260', true)],
      },
      {
        title: 'Not waiting for the flush',
        body: `<p>With <code>synchronous_commit = off</code>, <code>COMMIT</code> returns without waiting for the flush. The WAL writer flushes in the background, at most three times <code>wal_writer_delay</code> later: 600 ms by default.</p>
<p>A crash in that window loses the last transactions that were reported as committed. It never corrupts the database: the WAL rule still holds for every page. You can set it per transaction, for data you can afford to lose, such as page-view counters.</p>`,
        code: `SET LOCAL synchronous_commit = off;  -- inside the transaction
COMMIT;  -- returns at once; the commit record is still in memory

SHOW wal_writer_delay;  -- 200ms`,
        blocks: [
          buf(3, false),
          buf(1, true),
          ...recs([f(R1, true), f(R2, true), f(R3, false), f(R4, false)], ['r3', 'r4']),
          ...file(),
        ],
        rows: [recRow(f(R3, false)), recRow(f(R4, false)), pageRow(1, '0/3002260', true)],
      },
      {
        title: 'Reading the diary',
        body: `<p>A moment later the WAL writer has flushed both records. <code>pg_walinspect</code>, available since PostgreSQL 15, reads WAL records back with their LSN, the part of PostgreSQL that wrote them, their type and size.</p>
<p>The <code>fpi_length</code> column shows the full page image in the record for page 1. The same records are what crash recovery replays and what replicas receive and replay: the next two lessons.</p>`,
        code: `SELECT start_lsn, resource_manager, record_type, fpi_length
FROM pg_get_wal_records_info('0/3000110', pg_current_wal_lsn());
-- 0/3000148 | Heap        | HOT_UPDATE | 0   (UPDATE when not HOT)
-- 0/3000190 | Transaction | COMMIT     | 0
-- 0/3002260 | Heap        | HOT_UPDATE | up to 8192
-- 0/30022A8 | Transaction | COMMIT     | 0`,
        blocks: [
          buf(3, false),
          buf(1, true),
          ...recs([f(R1, true), f(R2, true), f(R3, true), f(R4, true)], ['r1', 'r2', 'r3', 'r4']),
          ...file(),
        ],
        rows: [recRow(f(R1, true)), recRow(f(R2, true)), recRow(f(R3, true)), recRow(f(R4, true))],
      },
    ],
  },
  takeaways: [
    'Every change is first described in a WAL record, appended to the log in pg_wal. The changed page itself is written to the data file later.',
    'COMMIT waits until the WAL up to its commit record is flushed to disk. A sequential append is much cheaper than writing the changed pages.',
    "Before a dirty page is written, the WAL up to that page's LSN is flushed. So every change is on disk as data or as a record.",
    'The first change to a page after a checkpoint logs a full page image, which protects against torn pages. synchronous_commit = off trades the last few hundred milliseconds of commits for speed, never consistency.',
  ],
  further: [
    { label: 'Write-ahead logging (WAL)', href: 'https://www.postgresql.org/docs/current/wal-intro.html' },
    { label: 'Asynchronous commit', href: 'https://www.postgresql.org/docs/current/wal-async-commit.html' },
    { label: 'WAL internals and LSNs', href: 'https://www.postgresql.org/docs/current/wal-internals.html' },
    { label: 'pg_walinspect', href: 'https://www.postgresql.org/docs/current/pgwalinspect.html' },
  ],
};

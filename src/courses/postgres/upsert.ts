import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: the unique index on path (back floor) and the page_hits heap (front floor, labelled with the hit
 * count). Entry n and row n belong to the same path. Sessions A and B stand to the left. A speculative row
 * is amber; one that had to be backed out turns dead; an updated row is replaced by a new version in free
 * space, as in the MVCC lessons.
 */

const IDX_Y = 0;
const HEAP_Y = 3;
const HEAP_X = 1;

type K = { id: string; n: number; path: string; kind?: Block['kind']; focus?: boolean };
type H = { id: string; n: number; hits: string; kind?: Block['kind']; focus?: boolean };
const index = (ks: K[]): Block[] =>
  ks.map((k) => tup(k.id, k.n, k.kind ?? 'key', k.path, { y0: IDX_Y, focus: k.focus }));
const heap = (hs: H[]): Block[] =>
  hs.map((h) => tup(h.id, h.n, h.kind ?? 'live', h.hits, { x0: HEAP_X, y0: HEAP_Y, focus: h.focus }));
const session = (s: 'A' | 'B', opts: { focus?: boolean; waiting?: boolean; failed?: boolean } = {}): Block =>
  pillar(`s${s}`, -2.4, s === 'A' ? 0.4 : 2.6, s, {
    kind: opts.failed ? 'dead' : opts.waiting ? 'new' : 'txn',
    h: 1.2,
    focus: opts.focus,
  });
const link = (from: string, to: string, kind: Link['kind'] = 'points'): Link => ({
  id: `${from}-${to}`,
  from,
  to,
  kind,
});

const KA: K = { id: 'ka', n: 1, path: '/a' };
const KB: K = { id: 'kb', n: 2, path: '/b' };
const HA: H = { id: 'ha', n: 1, hits: '5' };
const HB: H = { id: 'hb', n: 2, hits: '2' };

const out = (what: string, detail: string, state: InspectorRow['state'], label: string) =>
  row([what, detail], state, label);

export const lesson: Lesson = {
  slug: 'upsert',
  module: 'objects',
  title: 'INSERT or UPDATE in one statement',
  summary:
    '"Insert the row, or update it if it already exists" is a race when written as two statements. Watch INSERT … ON CONFLICT check a unique index, insert speculatively, back out when another session wins and update instead, and see where MERGE fits. This is upsert.',
  minutes: 9,
  versions: 'PostgreSQL 14 to 19 (MERGE since 15)',
  prerequisites: ['Row locks live inside the row', 'How an index finds a row in 3 hops'],
  scene: {
    floors: [
      { x: 0, y: IDX_Y, cols: 5, rows: 1, numbers: false, label: 'page_hits_pkey · unique on path' },
      { x: HEAP_X, y: HEAP_Y, cols: 6, rows: 1, numbers: false, label: 'page_hits heap · label = hits' },
    ],
    legend: [
      { kind: 'key', label: 'index entry (path)' },
      { kind: 'live', label: 'row (hits)' },
      { kind: 'new', label: 'speculative or uncommitted' },
      { kind: 'dead', label: 'backed out or replaced' },
      { kind: 'txn', label: 'session' },
    ],
    inspector: {
      title: 'What happened',
      hint: 'page_hits(path text PRIMARY KEY, hits int)',
      columns: ['step', 'detail'],
    },
    steps: [
      {
        title: 'Check, then write: a race',
        body: `<p>A page-hit counter wants "add 1 to this path's row, or create it with 1". Written as two statements, <code>SELECT</code> then <code>INSERT</code> or <code>UPDATE</code>, it has a gap: sessions A and B both look for <code>/c</code>, both find nothing, and both insert.</p>
<p>With a unique index the second insert fails with a duplicate key error; without one, the table ends up with two rows for <code>/c</code>. Retrying in application code works, but it is easy to get wrong.</p>`,
        code: `-- A and B, at the same time:
SELECT hits FROM page_hits WHERE path = '/c';   -- nothing, for both
INSERT INTO page_hits VALUES ('/c', 1);
-- B: ERROR: duplicate key value violates unique constraint "page_hits_pkey"`,
        blocks: [
          ...index([KA, KB]),
          ...heap([HA, HB]),
          session('A', { focus: true }),
          session('B', { failed: true, focus: true }),
        ],
        rows: [
          out('A', 'saw no /c, inserted it', 'live', 'ok'),
          out('B', 'saw no /c, insert failed', 'warning', 'error'),
        ],
      },
      {
        title: 'ON CONFLICT: one statement',
        body: `<p><code>INSERT … ON CONFLICT</code> does both in one statement. The <code>ON CONFLICT (path)</code> part names a unique index or constraint, the <em>arbiter</em>, that decides what counts as "already exists". <code>DO UPDATE</code> says what to do then.</p>
<p>Inside <code>DO UPDATE</code>, <code>EXCLUDED</code> is the row you tried to insert, and the table name is the row already there. Here a new path gets 1, and an existing path gets its count plus 1.</p>`,
        code: `INSERT INTO page_hits (path, hits) VALUES ('/c', 1)
ON CONFLICT (path)
DO UPDATE SET hits = page_hits.hits + EXCLUDED.hits;`,
        blocks: [...index([KA, KB]), ...heap([HA, HB]), session('A', { focus: true })],
        rows: [
          out('arbiter', 'page_hits_pkey (unique on path)', 'key', 'index'),
          out('EXCLUDED', 'the proposed row (/c, 1)', 'neutral', 'row'),
        ],
      },
      {
        title: 'No conflict: insert speculatively',
        body: `<p>PostgreSQL first checks the arbiter index for <code>/c</code> and finds nothing. It then inserts the row, marked as <em>speculative</em>, and adds its index entry. The unique index checks for duplicates atomically as the entry goes in.</p>
<p>No duplicate turns up, so the insert is confirmed and becomes an ordinary new row. In the common case, ON CONFLICT costs about the same as a plain <code>INSERT</code>.</p>`,
        code: `INSERT INTO page_hits (path, hits) VALUES ('/c', 1)
ON CONFLICT (path) DO UPDATE SET hits = page_hits.hits + EXCLUDED.hits;
-- INSERT 0 1`,
        blocks: [
          ...index([KA, KB, { id: 'kc', n: 3, path: '/c', kind: 'new', focus: true }]),
          ...heap([HA, HB, { id: 'hc', n: 3, hits: '1', kind: 'new', focus: true }]),
          session('A', { focus: true }),
        ],
        links: [link('kc', 'hc')],
        rows: [
          out('pre-check', 'no /c in the index', 'neutral', 'check'),
          out('insert', 'speculative row + index entry, confirmed', 'new', 'inserted'),
        ],
      },
      {
        title: 'A conflict: update instead',
        ask: {
          kind: 'pick',
          prompt:
            'A hit for <code>/a</code> arrives, and <code>/a</code> already has 5 hits. Which heap row gets a new version?',
          answer: 'ha',
          explain:
            'The conflicting row is locked and updated like any other update: its old version dies and a new version with 6 hits is written.',
        },
        body: `<p>Next, a hit for <code>/a</code>. The pre-check finds <code>/a</code> in the index, so nothing is inserted. PostgreSQL locks the existing row, the same row lock an <code>UPDATE</code> takes, and runs the <code>DO UPDATE</code> on it.</p>
<p>The row gets a new version with 6 hits, written like any update. The command tag still says <code>INSERT 0 1</code>: one row inserted or updated.</p>`,
        code: `INSERT INTO page_hits (path, hits) VALUES ('/a', 1)
ON CONFLICT (path) DO UPDATE SET hits = page_hits.hits + EXCLUDED.hits;
-- /a: 5 → 6`,
        blocks: [
          ...index([{ ...KA, focus: true }, KB, { id: 'kc', n: 3, path: '/c' }]),
          ...heap([
            { ...HA, kind: 'dead' },
            HB,
            { id: 'hc', n: 3, hits: '1' },
            { id: 'ha2', n: 4, hits: '6', kind: 'new', focus: true },
          ]),
          session('A', { focus: true }),
        ],
        links: [link('ha', 'ha2', 'ctid')],
        rows: [
          out('pre-check', '/a found', 'key', 'conflict'),
          out('DO UPDATE', 'row locked, new version: 6', 'new', 'updated'),
        ],
      },
      {
        title: 'Two sessions, same new key',
        body: `<p>Now A and B both count a first hit on <code>/d</code> at the same moment. Both pre-checks find nothing, and both insert speculatively. A's index entry goes in first; when B adds its entry, the unique index finds A's, not yet committed.</p>
<p>B does not fail. It <em>backs out</em> its own speculative row, which becomes dead at once, without aborting B's transaction. Then B waits for A to finish.</p>`,
        code: `-- A and B, at the same moment:
INSERT INTO page_hits (path, hits) VALUES ('/d', 1)
ON CONFLICT (path) DO UPDATE SET hits = page_hits.hits + EXCLUDED.hits;
-- B: its speculative row is backed out; B waits for A`,
        blocks: [
          ...index([KA, KB, { id: 'kc', n: 3, path: '/c' }, { id: 'kd', n: 4, path: '/d', kind: 'new', focus: true }]),
          ...heap([
            HB,
            { id: 'hc', n: 3, hits: '1' },
            { id: 'ha2', n: 4, hits: '6' },
            { id: 'hd', n: 5, hits: '1', kind: 'new' },
            { id: 'hx', n: 1, hits: '1', kind: 'dead', focus: true },
          ]),
          session('A'),
          session('B', { waiting: true, focus: true }),
        ],
        links: [link('sB', 'sA')],
        rows: [
          out('A', 'speculative /d, entry in the index', 'new', 'first'),
          out('B', 'conflict found on index insert: backed out', 'dead', 'backed out'),
          out('B', 'waits for A to commit', 'warning', 'waiting'),
        ],
      },
      {
        title: 'The loser updates instead',
        ask: {
          kind: 'choose',
          prompt:
            "At the default isolation level, A commits its insert of <code>/d</code>. B backed out its own row and waited. What does B's statement do now?",
          options: [
            'It fails with a duplicate key error',
            'It inserts a second <code>/d</code> row',
            'It finds <code>/d</code> and updates it',
          ],
          answer: 2,
          explain:
            "B retries from the start, finds A's committed row, and takes the update path, so <code>/d</code> ends with 2 hits.",
        },
        body: `<p>A commits. B retries from the start: the pre-check now finds <code>/d</code>, so B takes the update path and adds its hit. The result is one row with 2 hits, exactly as if the two statements had run one after the other.</p>
<p>That is the guarantee the docs give for <code>ON CONFLICT DO UPDATE</code>: an atomic insert-or-update outcome, even under heavy concurrency, at the default isolation level. No retry loop in the application.</p>`,
        code: `-- A
COMMIT;
-- B: retries, finds /d, updates it
COMMIT;

SELECT * FROM page_hits WHERE path = '/d';  -- /d | 2`,
        blocks: [
          ...index([KA, KB, { id: 'kc', n: 3, path: '/c' }, { id: 'kd', n: 4, path: '/d', focus: true }]),
          ...heap([
            { id: 'hx', n: 1, hits: '1', kind: 'dead' },
            HB,
            { id: 'hc', n: 3, hits: '1' },
            { id: 'ha2', n: 4, hits: '6' },
            { id: 'hd', n: 5, hits: '1', kind: 'dead' },
            { id: 'hd2', n: 6, hits: '2', kind: 'live', focus: true },
          ]),
          session('B', { focus: true }),
        ],
        links: [link('hd', 'hd2', 'ctid')],
        rows: [
          out('A', 'inserted /d with 1, committed', 'live', 'insert'),
          out('B', 'retried: updated /d to 2', 'live', 'update'),
          out('result', 'one row, 2 hits', 'live', 'atomic'),
        ],
      },
      {
        title: 'DO NOTHING, and the same row twice',
        body: `<p><code>DO NOTHING</code> skips rows that conflict; <code>RETURNING</code> then returns only rows actually inserted. PostgreSQL 19 adds <code>DO SELECT</code> to return the existing row instead.</p>
<p>One statement may not touch the same row twice. If the <code>VALUES</code> list contains <code>/a</code> twice, <code>DO UPDATE</code> fails with an error, because the outcome would depend on the order. Remove duplicates from the input first, for example with <code>DISTINCT ON</code> or by summing them.</p>`,
        code: `INSERT INTO page_hits VALUES ('/a', 1), ('/a', 1)
ON CONFLICT (path) DO UPDATE SET hits = page_hits.hits + EXCLUDED.hits;
-- ERROR: ON CONFLICT DO UPDATE command cannot affect row a second time

INSERT INTO page_hits VALUES ('/e', 1)
ON CONFLICT (path) DO NOTHING RETURNING path;`,
        blocks: [
          ...index([{ ...KA, focus: true }, KB, { id: 'kc', n: 3, path: '/c' }, { id: 'kd', n: 4, path: '/d' }]),
          ...heap([
            HB,
            { id: 'hc', n: 3, hits: '1' },
            { id: 'ha2', n: 4, hits: '6', focus: true },
            { id: 'hd2', n: 6, hits: '2' },
          ]),
        ],
        rows: [
          out('DO NOTHING', 'conflicting rows skipped, not returned', 'neutral', 'skip'),
          out('/a twice in one statement', 'cannot affect row a second time', 'warning', 'error'),
        ],
      },
      {
        title: 'MERGE, and what it does not promise',
        body: `<p><code>MERGE</code>, since PostgreSQL 15, joins a source to the table and runs <code>WHEN MATCHED</code> and <code>WHEN NOT MATCHED</code> actions: update, delete, insert. PostgreSQL 17 added <code>RETURNING</code> and <code>WHEN NOT MATCHED BY SOURCE</code>. It is the tool for syncing a table from a batch.</p>
<p>It does not use speculative insertion. Under concurrent inserts the usual isolation rules apply, and the docs point to <code>INSERT … ON CONFLICT</code> when you need an update to happen if a concurrent insert wins.</p>`,
        code: `MERGE INTO page_hits t
USING (VALUES ('/a', 3), ('/f', 1)) s(path, hits) ON t.path = s.path
WHEN MATCHED THEN UPDATE SET hits = t.hits + s.hits
WHEN NOT MATCHED THEN INSERT VALUES (s.path, s.hits);`,
        blocks: [
          ...index([KA, KB, { id: 'kc', n: 3, path: '/c' }, { id: 'kd', n: 4, path: '/d' }]),
          ...heap([HB, { id: 'hc', n: 3, hits: '1' }, { id: 'ha2', n: 4, hits: '6' }, { id: 'hd2', n: 6, hits: '2' }]),
        ],
        rows: [
          out('MERGE (15+)', 'matched / not matched actions from a join', 'neutral', 'batch'),
          out('concurrent inserts', 'no insert-or-update guarantee: use ON CONFLICT', 'warning', 'caveat'),
        ],
      },
    ],
  },
  takeaways: [
    'INSERT … ON CONFLICT needs a unique index or constraint as its arbiter; EXCLUDED is the row you tried to insert.',
    'It checks the index first, inserts speculatively, and if a concurrent session wins, backs out its own row and updates instead: an atomic insert-or-update outcome without retries.',
    'DO NOTHING skips conflicts; one statement cannot update the same row twice, so deduplicate the input.',
    'MERGE (15+) is flexible for batch syncs but gives no insert-or-update guarantee under concurrent inserts.',
  ],
  further: [
    {
      label: 'INSERT: ON CONFLICT clause',
      href: 'https://www.postgresql.org/docs/current/sql-insert.html#SQL-ON-CONFLICT',
    },
    { label: 'MERGE', href: 'https://www.postgresql.org/docs/current/sql-merge.html' },
    {
      label: 'execIndexing.c: speculative insertion (source tree)',
      href: 'https://github.com/postgres/postgres/blob/master/src/backend/executor/execIndexing.c',
    },
  ],
};

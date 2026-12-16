import type { Block, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: the GIN index's entries (back left), its pending list (back right) and the posts heap (front).
 * An entry's arrows show its list of posts; only the entries a step is about get arrows, so the
 * tag labels stay readable (the inspector lists every entry). Post 6 arrives later; its two index entries wait in the
 * pending list until VACUUM merges them.
 */

const IDX_Y = 0;
const PEND_X = 5;
const HEAP_Y = 3;

const POSTS: Record<number, string[]> = {
  1: ['pg', 'sql'],
  2: ['go', 'sql'],
  3: ['pg', 'ops'],
  4: ['pg'],
  5: ['go', 'ops'],
  6: ['pg', 'go'],
};
const TAGS = ['go', 'ops', 'pg', 'sql'];

/** Posting list of a tag, over the posts already merged into the main entries. */
const listOf = (tag: string, merged: number[]) => merged.filter((p) => POSTS[p].includes(tag));

const entryBlocks = (focus: string[] = []) =>
  TAGS.map((t, i) => tup(t, i + 1, 'key', t, { y0: IDX_Y, focus: focus.includes(t) }));
const postBlocks = (posts: number[], focus: number[] = []) =>
  posts.map((p) => tup(`post${p}`, p, 'live', String(p), { y0: HEAP_Y, focus: focus.includes(p) }));
const pending = (): Block[] => [
  tup('pend-pg', 1, 'new', 'pg:6', { x0: PEND_X, y0: IDX_Y }),
  tup('pend-go', 2, 'new', 'go:6', { x0: PEND_X, y0: IDX_Y }),
];

const linksFor = (tags: string[], merged: number[], only?: number[]): Link[] =>
  tags.flatMap((t) =>
    listOf(t, merged)
      .filter((p) => !only || only.includes(p))
      .map((p): Link => ({ id: `${t}-${p}`, from: t, to: `post${p}`, kind: 'points' })),
  );

const postRow = (p: number, match = false) =>
  row([`post ${p}`, `{${POSTS[p].join(',')}}`], 'live', match ? 'match' : 'row');
const entryRow = (t: string, merged: number[], used = false) =>
  row([t, `posts ${listOf(t, merged).join(', ')}`], used ? 'warning' : 'key', used ? 'read' : 'entry');

const FIVE = [1, 2, 3, 4, 5];
const SIX = [1, 2, 3, 4, 5, 6];

export const lesson: Lesson = {
  slug: 'gin-index',
  module: 'indexes',
  title: 'Searching inside JSON and arrays',
  summary:
    'A B-tree compares whole values, so it cannot find "arrays that contain pg". Watch an inverted index list every element once, with the rows that hold it, and see why its inserts take a detour. This is GIN.',
  minutes: 8,
  versions: 'PostgreSQL 13 to 18',
  prerequisites: ['How an index finds a row in 3 hops'],
  scene: {
    floors: [
      { x: 0, y: IDX_Y, cols: 4, rows: 1, numbers: false, label: 'GIN entries' },
      { x: PEND_X, y: IDX_Y, cols: 2, rows: 1, numbers: false, label: 'pending list' },
      { x: 0, y: HEAP_Y, cols: 6, rows: 1, numbers: false, label: 'posts heap · post id' },
    ],
    legend: [
      { kind: 'key', label: 'index entry (one per tag)' },
      { kind: 'new', label: 'pending entry' },
      { kind: 'live', label: 'post' },
    ],
    inspector: {
      title: 'Posts and index entries',
      columns: ['item', 'holds'],
    },
    steps: [
      {
        title: 'A B-tree compares whole values',
        body: `<p>The <code>posts</code> table keeps its tags in a <code>text[]</code> array. To find posts tagged <code>pg</code>, you ask whether the array contains it: <code>tags @&gt; '{pg}'</code>.</p>
<p>A B-tree sorts and compares whole values, so a B-tree on <code>tags</code> sorts entire arrays. It can find <code>'{pg,sql}'</code> exactly, but not "every array that contains pg". PostgreSQL falls back to reading every row.</p>`,
        code: `CREATE TABLE posts (id int, tags text[]);
INSERT INTO posts VALUES
  (1, '{pg,sql}'), (2, '{go,sql}'), (3, '{pg,ops}'),
  (4, '{pg}'),     (5, '{go,ops}');

EXPLAIN SELECT id FROM posts WHERE tags @> '{pg}';
-- Seq Scan on posts  Filter: (tags @> '{pg}'::text[])`,
        blocks: postBlocks(FIVE, FIVE),
        rows: FIVE.map((p) => postRow(p)),
      },
      {
        title: 'GIN lists every element once',
        body: `<p>A <em>GIN index</em>, short for generalized inverted index, turns this around. It stores each distinct element once, and next to it the list of rows that contain it. The arrows show the list for <code>go</code>: posts 2 and 5.</p>
<p>Five posts with nine tags between them become four entries: <code>go</code>, <code>ops</code>, <code>pg</code> and <code>sql</code>. The entries are kept in a B-tree of their own, so finding one stays fast however many distinct tags there are.</p>`,
        code: `CREATE INDEX posts_tags_idx ON posts USING gin (tags);`,
        blocks: [...entryBlocks(TAGS), ...postBlocks(FIVE)],
        links: linksFor(['go'], FIVE),
        rows: [...TAGS.map((t) => entryRow(t, FIVE)), ...FIVE.map((p) => postRow(p))],
      },
      {
        title: 'One lookup, one list of rows',
        body: `<p>For <code>tags @&gt; '{pg}'</code>, PostgreSQL looks up <code>pg</code> once and reads its list: posts 1, 3 and 4. It never looks at posts 2 and 5.</p>
<p>GIN returns a set of row addresses, not rows in key order, so its plan is always a <em>bitmap scan</em>: a Bitmap Index Scan collects the addresses, then a Bitmap Heap Scan reads those heap pages and checks each row.</p>`,
        code: `SET enable_seqscan = off;  -- 5 rows: a seq scan would win otherwise
EXPLAIN SELECT id FROM posts WHERE tags @> '{pg}';
-- Bitmap Heap Scan on posts
--   -> Bitmap Index Scan on posts_tags_idx`,
        blocks: [...entryBlocks(['pg']), ...postBlocks(FIVE, [1, 3, 4])],
        links: linksFor(['pg'], FIVE),
        rows: [entryRow('pg', FIVE, true), ...FIVE.map((p) => postRow(p, [1, 3, 4].includes(p)))],
      },
      {
        title: 'Two tags: keep what both lists share',
        body: `<p>For posts tagged both <code>pg</code> and <code>ops</code>, PostgreSQL reads two lists, posts 1, 3, 4 and posts 3, 5, and keeps the rows that appear in both: post 3.</p>
<p>For <code>&amp;&amp;</code>, "has any of these tags", it would keep every row in either list instead. Either way the lists come from the index alone, and only the matching rows are read from the heap.</p>`,
        code: `SELECT id FROM posts WHERE tags @> '{pg,ops}';  -- 3
SELECT id FROM posts WHERE tags && '{pg,ops}';  -- 1, 3, 4, 5`,
        ask: {
          kind: 'pick',
          prompt: "Which post matches <code>tags @&gt; '{pg,ops}'</code>, so it has both tags?",
          answer: 'post3',
          explain:
            'PostgreSQL reads the list for each tag and keeps the rows that appear in both lists: only post 3 has pg and ops.',
        },
        blocks: [...entryBlocks(['pg', 'ops']), ...postBlocks(FIVE, [3])],
        links: linksFor(['pg', 'ops'], FIVE, [3]),
        rows: [entryRow('ops', FIVE, true), entryRow('pg', FIVE, true), ...FIVE.map((p) => postRow(p, p === 3))],
      },
      {
        title: 'jsonb works the same way',
        body: `<p>The same idea indexes <code>jsonb</code>. With the default operator class, <code>jsonb_ops</code>, the index gets an entry for every key and every value in each document. It answers <code>@&gt;</code> (contains) and <code>?</code> (has this key).</p>
<p>The <code>jsonb_path_ops</code> class makes one entry per value: a hash of the value together with the keys that lead to it. Its index is usually smaller and faster for <code>@&gt;</code>, but it cannot answer <code>?</code>.</p>`,
        code: `CREATE TABLE events (id int, payload jsonb);
CREATE INDEX events_payload_idx
  ON events USING gin (payload jsonb_path_ops);

SELECT id FROM events WHERE payload @> '{"status": "paid"}';`,
        blocks: [...entryBlocks(), ...postBlocks(FIVE)],
        rows: [...TAGS.map((t) => entryRow(t, FIVE)), ...FIVE.map((p) => postRow(p))],
      },
      {
        title: 'New rows wait in a pending list',
        body: `<p>Post 6 has two tags, so adding it means changing two entries; a row with 20 tags would change 20. To keep inserts quick, GIN first appends the new entries to an unsorted <em>pending list</em>, in one write.</p>
<p>Reads pay for it: every search scans the whole pending list as well as the main entries. This is the <code>fastupdate</code> option, on by default.</p>`,
        code: `INSERT INTO posts VALUES (6, '{pg,go}');

CREATE EXTENSION pgstattuple;
SELECT pending_pages, pending_tuples
FROM pgstatginindex('posts_tags_idx');  -- 1 | 1 (counts rows, not entries)`,
        ask: {
          kind: 'choose',
          prompt:
            'Post 6 with tags pg and go is inserted into a GIN index with the default settings. Where do its new index entries go first?',
          options: [
            'Straight into the pg and go entries',
            'Into an unsorted pending list',
            'Into a sorted buffer that is merged when the transaction commits',
          ],
          answer: 1,
          explain:
            'GIN appends the new entries to an unsorted pending list in one write, so the insert stays quick, and merges them into the main entries later.',
        },
        blocks: [...entryBlocks(), ...pending(), ...postBlocks(SIX, [6])],
        rows: [
          ...TAGS.map((t) => entryRow(t, FIVE)),
          row(['pg:6, go:6', 'pending entries for post 6'], 'new', 'pending'),
          postRow(6),
        ],
      },
      {
        title: 'VACUUM merges them in',
        body: `<p>The pending list moves into the main entries in bulk: during VACUUM or an automatic ANALYZE, when you call <code>gin_clean_pending_list()</code>, or in the insert that pushes it past <code>gin_pending_list_limit</code>, 4 MB by default.</p>
<p>Now <code>pg</code> lists posts 1, 3, 4 and 6. If an occasional slow insert that triggers the merge hurts more than slower reads, turn <code>fastupdate</code> off for that index.</p>`,
        code: `VACUUM posts;
SELECT pending_tuples FROM pgstatginindex('posts_tags_idx');  -- 0

ALTER INDEX posts_tags_idx SET (fastupdate = off);`,
        blocks: [...entryBlocks(['pg', 'go']), ...postBlocks(SIX, [6])],
        links: linksFor(['pg'], SIX),
        rows: [...TAGS.map((t) => entryRow(t, SIX)), postRow(6)],
      },
    ],
  },
  takeaways: [
    'A B-tree compares whole values; it cannot answer "contains" questions about arrays or jsonb.',
    'GIN stores each element once with the list of rows that contain it. Searches read lists and combine them.',
    'GIN plans are always bitmap scans; the heap is read only for the matching rows.',
    'For jsonb, jsonb_path_ops is smaller and faster for @>, while jsonb_ops also answers key-exists queries.',
    'Inserts go to a pending list first (fastupdate); VACUUM or a full list merges it into the index.',
  ],
  further: [
    { label: 'GIN indexes', href: 'https://www.postgresql.org/docs/current/gin.html' },
    { label: 'GIN fast update technique', href: 'https://www.postgresql.org/docs/current/gin.html#GIN-FAST-UPDATE' },
    { label: 'jsonb indexing', href: 'https://www.postgresql.org/docs/current/datatype-json.html#JSON-INDEXING' },
    { label: 'pgstattuple: pgstatginindex', href: 'https://www.postgresql.org/docs/current/pgstattuple.html' },
  ],
};

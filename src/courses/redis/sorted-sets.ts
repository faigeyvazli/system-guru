import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage, back: the skip list of the sorted set board. Columns are nodes in score order (column 1 is the head);
 * level 1 is the back row, level 2 one and a half rows in front of it, level 3 as far again. A node is drawn once per level it reaches, labelled
 * with its score. Arrows are forward pointers. Front: the hash table from member to score, one tile per member
 * (positions are an example). Step 1 draws the listpack in the level-1 row: member, score, member, score.
 * The lesson lowers zset-max-listpack-entries to 4 so a few members are enough to convert; levels are random,
 * the ones drawn are an example.
 */

type Member = 'ann' | 'bob' | 'cy' | 'fay' | 'dee' | 'eve';
const SCORE: Record<Member, number> = { ann: 120, bob: 250, cy: 310, fay: 400, dee: 480, eve: 520 };
const LEVELS: Record<Member, number> = { ann: 1, bob: 2, cy: 1, fay: 2, dee: 3, eve: 1 };
/** Hash table tile of each member (an example). */
const HASH_TILE: Record<Member, number> = { dee: 1, ann: 2, eve: 3, cy: 4, bob: 5, fay: 6 };
const HASH_Y = 6;

const BEFORE: Member[] = ['ann', 'bob', 'cy', 'dee', 'eve'];
const AFTER: Member[] = ['ann', 'bob', 'cy', 'fay', 'dee', 'eve'];

/** Node block id of a member at a level (level 1 is the score that glides out of the listpack). */
const nid = (m: Member | 'head', l: number) => (m === 'head' ? `h${l}` : l === 1 ? `n-${m}` : `n-${m}-${l}`);
/** Level 1 is the back row; each higher level stands two rows further forward. */
const levelY = (l: number) => (l - 1) * 1.5;

const skipList = (members: Member[], focus: string[] = []): Block[] => [
  ...[1, 2, 3].map((l) => ({
    ...tup(nid('head', l), 1, R.marker, `L${l}`, { y0: levelY(l), focus: focus.includes(nid('head', l)) }),
    h: 0.12,
  })),
  ...members.flatMap((m, i) =>
    Array.from({ length: LEVELS[m] }, (_, k) => k + 1).map((l) => ({
      ...tup(nid(m, l), i + 2, R.value, String(SCORE[m]), { y0: levelY(l), focus: focus.includes(nid(m, l)) }),
      h: 0.35,
    })),
  ),
];

const hashTable = (members: Member[], focus: string[] = []): Block[] =>
  members.map((m) => tup(`k-${m}`, HASH_TILE[m], R.key, m, { x0: 1, y0: HASH_Y, focus: focus.includes(`k-${m}`) }));

/** Every forward pointer of the skip list. */
const pointers = (members: Member[]): Link[] =>
  [1, 2, 3].flatMap((l) => {
    const chain = ['head' as const, ...members.filter((m) => LEVELS[m] >= l)];
    return chain.slice(1).map((m, i) => ({
      id: `p${l}-${chain[i]}-${m}`,
      from: nid(chain[i], l),
      to: nid(m, l),
      kind: 'points' as const,
    }));
  });

const link = (from: string, to: string): Link => ({ id: `w-${from}-${to}`, from, to, kind: 'points' });

const memberRows = (members: Member[], label: Partial<Record<Member, [InspectorRow['state'], string]>> = {}) =>
  members.map((m) => {
    const [state, pill] = label[m] ?? ['live', 'member'];
    return row([m, String(SCORE[m]), String(LEVELS[m])], state, pill);
  });

const LISTPACK: Block[] = (['ann', 'bob', 'cy'] as const).flatMap((m, i) => [
  tup(`k-${m}`, 2 * i + 1, R.key, m, { y0: levelY(1) }),
  { ...tup(nid(m, 1), 2 * i + 2, R.value, String(SCORE[m]), { y0: levelY(1) }), h: 0.35 },
]);

export const lesson: Lesson = {
  slug: 'sorted-sets',
  module: 'types',
  title: 'How a sorted set ranks a million scores',
  summary:
    'Watch a small leaderboard move from one packed row into two structures at once: a skip list that keeps members in score order and a hash table that finds any member directly. Then follow a range query, a rank and an insert through the levels.',
  minutes: 11,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Small hashes are packed in one row', 'Every key lives in one hash table'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 7, rows: 4, numbers: false, label: 'skip list · board' },
      { x: 1, y: HASH_Y, cols: 6, rows: 1, numbers: false, label: 'hash table' },
    ],
    legend: legend(['marker', 'head, per level'], ['value', 'node (score)'], ['key', 'member']),
    inspector: {
      title: 'Members of board',
      hint: 'scores from <code>ZRANGE board 0 -1 WITHSCORES</code>; the levels are random, these are an example',
      columns: ['member', 'score', 'levels'],
    },
    steps: [
      {
        title: 'A small sorted set is packed',
        body: `<p>A sorted set holds unique members, each with a score, and keeps them ordered by score: a leaderboard. Add three players and ask for the encoding: <code>listpack</code>, one row of entries in score order, member then score.</p>
<p>Like a small hash, it has two limits, both config: <code>zset-max-listpack-entries</code>, default 128 members, and <code>zset-max-listpack-value</code>, default 64 bytes per member. Inside them every lookup is a short scan.</p>`,
        code: `redis-cli ZADD board 120 ann 250 bob 310 cy
# (integer) 3
redis-cli OBJECT ENCODING board
# "listpack"`,
        blocks: LISTPACK,
        rows: (['ann', 'bob', 'cy'] as const).map((m) => row([m, String(SCORE[m]), '—'], 'live', 'listpack')),
      },
      {
        title: 'Level 1 is a sorted list',
        body: `<p>To watch it convert without adding 129 players, lower the limit to 4, then add two more. Five members break it, and the encoding becomes <code>skiplist</code>.</p>
<p>A <em>skip list</em> starts as a linked list of nodes in score order: each node holds a member, its score and a pointer to the next node. That bottom row is level 1, the only one drawn for now. Walking it alone would visit every node, so each search would take time in proportion to the size.</p>`,
        code: `redis-cli CONFIG SET zset-max-listpack-entries 4
redis-cli ZADD board 480 dee 520 eve
# (integer) 2
redis-cli OBJECT ENCODING board
# "skiplist"`,
        blocks: [
          ...skipList(BEFORE).filter((b) => !/-\d$/.test(b.id) && b.id !== 'h2' && b.id !== 'h3'),
          ...hashTable(BEFORE),
        ],
        links: pointers(BEFORE).filter((l) => l.id.startsWith('p1-')),
        rows: memberRows(BEFORE),
      },
      {
        title: 'Some nodes get express lanes',
        body: `<p>When Redis inserts a node it draws its height at random: level 2 with a chance of 1 in 4, level 3 with 1 in 16, and so on, up to 32 levels. Each extra <em>level</em> adds a forward pointer that jumps over the shorter nodes.</p>
<p>The head node has every level. A search starts at the highest level, runs forward while the next score is too small, then drops one level. With a million members a search visits a few dozen nodes, not a million.</p>`,
        code: `redis-cli ZRANGE board 0 -1 WITHSCORES
# ann 120, bob 250, cy 310, dee 480, eve 520`,
        blocks: [...skipList(BEFORE, ['n-bob-2', 'n-dee-2', 'n-dee-3']), ...hashTable(BEFORE)],
        links: pointers(BEFORE),
        rows: memberRows(BEFORE, { bob: ['key', 'level 2'], dee: ['key', 'level 3'] }),
      },
      {
        title: 'ZSCORE asks the hash table',
        body: `<p>The skip list is ordered by score, so finding a member by name would mean a walk. Beside it Redis keeps a <em>hash table</em> from member to score, the second structure in one key. <code>ZSCORE board cy</code> hashes <code>cy</code>, finds its entry and answers at once.</p>
<p>Both structures share the member's text, so it is stored once. Every write updates both: that is the price of fast lookups by name and by score.</p>`,
        code: `redis-cli ZSCORE board cy
# "310"`,
        ask: {
          kind: 'choose',
          prompt: 'Redis must answer <code>ZSCORE board cy</code>: find a member by its name. Where does it look?',
          options: [
            'A descent through the skip list levels',
            'A walk along level 1 from the head',
            'A hash table keyed by member',
          ],
          answer: 2,
          explain:
            'The skip list is ordered by score, not by name, so Redis keeps a hash table beside it that finds <code>cy</code> in one lookup.',
        },
        blocks: [...skipList(BEFORE, ['n-cy']), ...hashTable(BEFORE, ['k-cy'])],
        links: [link('k-cy', 'n-cy')],
        rows: memberRows(['cy'], { cy: ['key', 'found'] }),
      },
      {
        title: 'A range starts with a descent',
        body: `<p><code>ZRANGEBYSCORE board 300 500</code> needs the first score of at least 300. At level 3 the next node is 480, too far, so Redis drops a level. At level 2 it moves to 250, then the next, 480, is too far again. At level 1 the next is 310: the start.</p>
<p>From there it walks level 1 and returns members until a score passes 500. The cost is the descent plus one step per member returned.</p>`,
        code: `redis-cli ZRANGEBYSCORE board 300 500
# 1) "cy"
# 2) "dee"`,
        blocks: [...skipList(BEFORE, ['h3', 'h2', 'n-bob-2', 'n-cy', 'n-dee']), ...hashTable(BEFORE)],
        links: [link('h2', 'n-bob-2'), link('n-bob', 'n-cy'), link('n-cy', 'n-dee')],
        rows: memberRows(['cy', 'dee', 'eve'], {
          cy: ['key', 'in range'],
          dee: ['key', 'in range'],
          eve: ['neutral', 'past 500'],
        }),
      },
      {
        title: 'Spans give the rank',
        body: `<p>Each forward pointer also stores a <em>span</em>: how many nodes it jumps over, counting the one it lands on. The level-3 pointer from the head to <code>dee</code> has a span of 4.</p>
<p>Up to Redis 8.4, <code>ZRANK board dee</code> follows the same descent and adds up the spans it crosses. Here one jump gives 4, so <code>dee</code> is the fourth member and its rank, counted from 0, is 3. Redis 8.6 and later reach the same 4 from the other side: the hash table finds <code>dee</code>, Redis adds the spans from it to the end, here 1, and subtracts that from the 5 members.</p>`,
        code: `redis-cli ZRANK board dee
# (integer) 3`,
        ask: {
          kind: 'choose',
          prompt:
            '<code>ZRANK board dee</code> must say how many members come before <code>dee</code> without visiting each one. What makes that possible?',
          options: [
            'Each forward pointer stores how many nodes it jumps',
            'Each node stores its own rank',
            'The hash table stores each member’s rank',
          ],
          answer: 0,
          explain:
            'Each pointer stores a span, the number of nodes it jumps, so Redis adds a few spans; a stored rank would change for every later member on each insert.',
        },
        blocks: [...skipList(BEFORE, ['h3', 'n-dee-3']), ...hashTable(BEFORE)],
        links: [link('h3', 'n-dee-3')],
        rows: [
          row(['head → dee', 'level 3', 'span 4'], 'key', 'crossed'),
          row(['dee', '480', 'rank 4 − 1 = 3'], 'live', 'result'),
        ],
      },
      {
        title: 'ZADD splices in a node',
        body: `<p><code>ZADD board 400 fay</code> descends to the last node below 400, which is <code>cy</code>, remembering where it dropped at each level. Redis draws a random height for the new node, here 2, and links it in at levels 1 and 2. The spans on either side change to match.</p>
<p>Nodes after it do not move in memory; only a few pointers change. It also adds <code>fay</code> to the hash table. Both together take time that grows with the log of the size.</p>`,
        code: `redis-cli ZADD board 400 fay
# (integer) 1
redis-cli ZRANK board dee
# (integer) 4`,
        blocks: [...skipList(AFTER, ['n-fay', 'n-fay-2']), ...hashTable(AFTER, ['k-fay'])],
        links: pointers(AFTER),
        rows: memberRows(AFTER, { fay: ['new', 'new'] }),
      },
      {
        title: 'Redis 8.12 uses a B+ tree',
        body: `<p>Everything above holds from Redis 7.2 to 8.10. Redis 8.12 stores large sorted sets in a new encoding, a B+ tree that packs many members into each node, with a compact hash index beside it. The 8.12 announcement reports 54 to 63% less memory for sets with 13-byte members, and <code>OBJECT ENCODING</code> answers <code>btree</code>.</p>
<p>The commands stay the same, and a set within the listpack limits is still a listpack. Put the limit back to its default when you are done.</p>`,
        code: `redis-cli CONFIG SET zset-max-listpack-entries 128
redis-cli OBJECT ENCODING board
# "skiplist" on Redis 7.2 to 8.10, "btree" on 8.12`,
        blocks: [...skipList(AFTER), ...hashTable(AFTER)],
        links: pointers(AFTER),
        rows: memberRows(AFTER),
      },
    ],
  },
  takeaways: [
    'Up to zset-max-listpack-entries (128) members of at most zset-max-listpack-value (64) bytes, a sorted set is one listpack in score order.',
    'Past that, Redis 7.2 to 8.10 keep two structures: a skip list ordered by score and a hash table from member to score.',
    'Skip list levels are random (1 in 4 per extra level, at most 32), so a search drops through about log N nodes.',
    'Spans on the forward pointers let ZRANK count the members it jumps over without visiting them.',
    'Redis 8.12 replaced the skip list for stored sorted sets with a B+ tree; the commands stay the same.',
  ],
  further: [
    { label: 'Sorted sets', href: 'https://redis.io/docs/latest/develop/data-types/sorted-sets/' },
    { label: 'ZRANK', href: 'https://redis.io/docs/latest/commands/zrank/' },
    {
      label: 'Sorted set implementation in Redis 8.10 (src/t_zset.c)',
      href: 'https://github.com/redis/redis/blob/8.10.0/src/t_zset.c',
    },
    { label: 'Redis 8.12 release', href: 'https://github.com/redis/redis/releases/tag/8.12.0' },
  ],
};

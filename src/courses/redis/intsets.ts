import type { Block, InspectorRow } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: the set ids, one tile per 2 bytes of its contents (the column labels are byte offsets after the header).
 * A 2-byte number fills one tile, a 4-byte number two. Behind the floor, two flat header blocks: the encoding
 * (i16, i32 or lp for listpack) and the member count. Members keep their ids, so on the upgrade they widen and
 * glide right, and on the conversion to a listpack they shrink back to their listpack size.
 */

interface Member {
  id: string;
  label: string;
  /** First tile (1-based) and width in tiles. */
  tile: number;
  tiles: number;
  bytes: number;
}

const member = (m: Member, focus: boolean): Block => ({
  ...tup(`m-${m.id}`, m.tile, R.value, m.label, { focus }),
  w: m.tiles - 0.28,
});

const header = (enc: string, count: number, focus = false): Block[] => [
  { id: 'enc', x: 0.14, y: -2, w: 0.72, d: 0.72, h: 0.12, kind: R.marker, label: enc, focus },
  { id: 'len', x: 1.14, y: -2, w: 0.72, d: 0.72, h: 0.12, kind: R.marker, label: String(count), focus },
];

const blocks = (enc: string, members: Member[], focus: string[] = [], headFocus = false): Block[] => [
  ...header(enc, members.length, headFocus),
  ...members.map((m) => member(m, focus.includes(m.id))),
];

const rows = (members: Member[], pills: Record<string, [InspectorRow['state'], string]> = {}): InspectorRow[] =>
  members.map((m) => {
    const [state, pill] = pills[m.id] ?? ['live', 'member'];
    return row([String((m.tile - 1) * 2), m.label, String(m.bytes)], state, pill);
  });

/** A sorted intset of `values` with `size` bytes per number. */
const intset = (values: number[], size: 2 | 4): Member[] =>
  values.map((v, i) => ({ id: String(v), label: String(v), tile: (i * size) / 2 + 1, tiles: size / 2, bytes: size }));

const LISTPACK: Member[] = [
  ...[5, 7, 12, 40].map((v, i) => ({ id: String(v), label: String(v), tile: i + 1, tiles: 1, bytes: 2 })),
  { id: '007', label: '007', tile: 5, tiles: 2.5, bytes: 5 },
];

export const lesson: Lesson = {
  slug: 'intsets',
  module: 'types',
  title: 'A set of numbers is stored as numbers',
  summary:
    'Watch Redis keep a set of integers as a sorted array of 2-byte numbers, search it by halves, widen every slot when one big number arrives, and switch to a listpack when a member is not a number. These are the intset and listpack set encodings.',
  minutes: 8,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Small hashes are packed in one row'],
  scene: {
    floors: [
      {
        x: 0,
        y: 0,
        cols: 10,
        rows: 1,
        label: 'set ids · bytes after the header',
        colLabels: ['0', '2', '4', '6', '8', '10', '12', '14', '16', '18'],
      },
    ],
    legend: legend(['marker', 'header: encoding, count'], ['value', 'member']),
    inspector: {
      title: 'Contents of ids',
      hint: 'offsets count bytes after the header; sizes follow <code>src/intset.c</code> and <code>src/listpack.c</code>',
      columns: ['offset', 'member', 'bytes'],
    },
    steps: [
      {
        title: 'Integers make an intset',
        body: `<p>A set holds unique members in no particular order. Add three numbers and ask for the encoding: <code>intset</code>. An <em>intset</em> is a sorted array of plain integers behind an 8-byte header that holds the size of each number and how many there are.</p>
<p>All three fit in 2 bytes, so each takes exactly 2 bytes, with no pointer and no text. The order you added them does not matter: Redis keeps the array sorted, 5, 12, 40.</p>`,
        code: `redis-cli SADD ids 40 5 12
# (integer) 3
redis-cli OBJECT ENCODING ids
# "intset"`,
        blocks: blocks('i16', intset([5, 12, 40], 2), ['5', '12', '40'], true),
        rows: rows(intset([5, 12, 40], 2)),
      },
      {
        title: 'An insert moves the tail',
        body: `<p><code>SADD ids 7</code> belongs between 5 and 12. Redis grows the array by 2 bytes, moves 12 and 40 one place to the right, and writes 7 into the gap.</p>
<p>Moving the tail costs time in proportion to the number of members after the insert point. With a few hundred 2-byte numbers that is a copy of at most a few hundred bytes, which is why an intset has a size limit and is still quick inside it.</p>`,
        code: `redis-cli SADD ids 7
# (integer) 1
redis-cli SMEMBERS ids
# 5 7 12 40, one per line`,
        blocks: blocks('i16', intset([5, 7, 12, 40], 2), ['7', '12', '40']),
        rows: rows(intset([5, 7, 12, 40], 2), {
          '7': ['new', 'inserted'],
          '12': ['live', 'moved'],
          '40': ['live', 'moved'],
        }),
      },
      {
        title: 'SISMEMBER searches by halves',
        body: `<p>Because the array is sorted, <code>SISMEMBER ids 12</code> does not read every member. Redis first checks the ends: 12 is neither above 40 nor below 5. Then it runs a <em>binary search</em>: look at the middle, keep only the half that can hold the answer. The first look lands on 7, too small, so it keeps the right half; the next lands on 12.</p>
<p>Each look halves what is left, so 512 members need at most about 10 looks.</p>`,
        code: `redis-cli SISMEMBER ids 12
# (integer) 1`,
        blocks: blocks('i16', intset([5, 7, 12, 40], 2), ['7', '12']),
        rows: rows(intset([5, 7, 12, 40], 2), {
          '5': ['neutral', 'end check'],
          '7': ['neutral', 'look 1: too small'],
          '12': ['key', 'look 2: found'],
          '40': ['neutral', 'end check'],
        }),
      },
      {
        title: 'One big number widens all',
        body: `<p>70000 does not fit in 2 bytes, whose range is −32768 to 32767. So <code>SADD ids 70000</code> triggers an <em>upgrade</em>: Redis switches the whole array to 4 bytes per number, rewrites every member at the new size, and adds 70000 at the end.</p>
<p>Every member now takes 4 bytes, even 5 and 7. A number beyond about 2.1 billion, the 4-byte limit, would switch the array to 8 bytes the same way.</p>`,
        code: `redis-cli SADD ids 70000
# (integer) 1
redis-cli OBJECT ENCODING ids
# "intset"`,
        blocks: blocks('i32', intset([5, 7, 12, 40, 70000], 4), ['5', '7', '12', '40', '70000'], true),
        rows: rows(intset([5, 7, 12, 40, 70000], 4), { '70000': ['new', 'added'] }),
      },
      {
        title: 'Removing it does not shrink',
        body: `<p>Remove 70000 again. The four numbers left would all fit in 2 bytes, but the intset stays at 4 bytes per number. An upgrade goes one way only; Redis never moves an intset back to a smaller size.</p>
<p>So one large ID that passed through a set of small ones doubles the memory of every member. <code>MEMORY USAGE</code> shows it: the set is a few bytes larger than the same four numbers added fresh.</p>`,
        code: `redis-cli SREM ids 70000
# (integer) 1
redis-cli MEMORY USAGE ids
# bytes for the key and its value; compare with a fresh SADD of 5 7 12 40`,
        ask: {
          kind: 'choose',
          prompt:
            '<code>SREM ids 70000</code> leaves 5, 7, 12 and 40, which all fit in 2 bytes. How many bytes does each take now?',
          options: [
            '4, the array stays at the wider size',
            '2, the array shrinks back',
            '2 for 5 and 7, 4 for 12 and 40',
          ],
          answer: 0,
          explain:
            'An upgrade goes one way: Redis never moves an intset back to a smaller size, so all four members keep 4 bytes each.',
        },
        blocks: blocks('i32', intset([5, 7, 12, 40], 4), ['5', '7', '12', '40'], true),
        rows: rows(intset([5, 7, 12, 40], 4), {
          '5': ['live', '4 bytes now'],
          '7': ['live', '4 bytes now'],
          '12': ['live', '4 bytes now'],
          '40': ['live', '4 bytes now'],
        }),
      },
      {
        title: '007 is not a number',
        body: `<p>Redis counts a member as an integer only if it reads back exactly the same: <code>007</code> has a leading zero, so it is text. An intset cannot hold text, so <code>SADD ids 007</code> converts the set. Since Redis 7.2 a small set of any strings is a <em>listpack</em>, the same packed format a small hash uses.</p>
<p>Small numbers take 2 bytes each in a listpack too, and <code>007</code> takes 5. Members are no longer sorted, so <code>SISMEMBER</code> scans them in order.</p>`,
        code: `redis-cli SADD ids 007
# (integer) 1
redis-cli OBJECT ENCODING ids
# "listpack"`,
        ask: {
          kind: 'choose',
          prompt: 'Now <code>SADD ids 007</code>. What does Redis do with <code>007</code>?',
          options: [
            'Treats it as 7, which is already a member',
            'Converts the set to a hash table and adds it',
            'Converts the set to a listpack and adds it',
          ],
          answer: 2,
          explain:
            '<code>007</code> does not read back as the same integer, so it is text; an intset cannot hold text, and a small set of strings is a listpack.',
        },
        blocks: blocks('lp', LISTPACK, ['007'], true),
        rows: rows(LISTPACK, { '007': ['new', 'text'] }),
      },
      {
        title: 'Three limits, then a hash table',
        body: `<p>Each packed form has limits, all config. An intset holds at most <code>set-max-intset-entries</code>, default 512. A listpack set holds at most <code>set-max-listpack-entries</code>, default 128, each member at most <code>set-max-listpack-value</code>, default 64 bytes.</p>
<p>Past them a set becomes a <em>hash table</em>. A text member added to an intset of 128 numbers or more goes straight there. As with hashes, deleting members never packs the set again while the server runs.</p>`,
        code: `redis-cli CONFIG GET 'set-max-*'
# set-max-intset-entries 512
# set-max-listpack-entries 128
# set-max-listpack-value 64   (the reply lists them in some order)`,
        blocks: blocks('lp', LISTPACK, [], true),
        rows: [
          row(['intset', 'set-max-intset-entries', '512'], 'neutral', 'limit'),
          row(['listpack', 'set-max-listpack-entries', '128'], 'neutral', 'limit'),
          row(['listpack', 'set-max-listpack-value', '64'], 'neutral', 'limit (bytes)'),
        ],
      },
    ],
  },
  takeaways: [
    'A set whose members are all integers is an intset: a sorted array of 2, 4 or 8 bytes per number, up to set-max-intset-entries (512).',
    'SISMEMBER on an intset is a binary search; an insert moves the members after it.',
    'One number too big for the current size upgrades every member to the larger size, and the intset never shrinks back.',
    'A member that is not a canonical integer, such as 007, turns the set into a listpack (Redis 7.2 and later) or, past 128 members or 64 bytes, a hash table.',
  ],
  further: [
    { label: 'Sets', href: 'https://redis.io/docs/latest/develop/data-types/sets/' },
    {
      label: 'Memory optimization (special encoding of small aggregates)',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/',
    },
    { label: 'Intset (src/intset.c)', href: 'https://github.com/redis/redis/blob/unstable/src/intset.c' },
    {
      label: 'Set encodings and conversion (src/t_set.c)',
      href: 'https://github.com/redis/redis/blob/unstable/src/t_set.c',
    },
  ],
};

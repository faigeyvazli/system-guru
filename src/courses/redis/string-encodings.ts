import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: memory as rows of 8-byte tiles. Back floor: the allocation that holds the object header (column labels are
 * byte offsets); front floor: a second allocation somewhere else in memory, used only by a raw string. A header is two blocks: `meta` (type,
 * encoding, reference count, access time; 8 bytes) and `ptr` (8 bytes). Value bytes are drawn to scale where a label
 * fits and include the string's length header and closing zero byte. Each block id names its key and part.
 */

const Y = { a: 0, b: 4 } as const;
type Floor = keyof typeof Y;

/** A block spanning bytes [from, to) of one allocation. */
const span = (id: string, floor: Floor, from: number, to: number, kind: Block['kind'], label: string, focus = false) =>
  ({
    id,
    x: from / 8 + 0.06,
    y: Y[floor] + 0.14,
    w: (to - from) / 8 - 0.12,
    d: 0.72,
    h: 0.5,
    kind,
    label,
    focus,
  }) satisfies Block;

const header = (key: string, focus = false, ptrLabel = 'ptr', ptrKind: Block['kind'] = R.other): Block[] => [
  span(`${key}-meta`, 'a', 0, 8, R.other, 'meta', focus),
  span(`${key}-ptr`, 'a', 8, 16, ptrKind, ptrLabel, focus || ptrKind !== R.other),
];

const to = (key: string, value: string): Link => ({ id: `p-${key}`, from: `${key}-ptr`, to: value, kind: 'points' });

type Enc = 'int' | 'embstr' | 'raw' | 'freed' | 'string';
const STATE = { int: 'live', embstr: 'key', raw: 'new', freed: 'dead', string: 'neutral' } as const;
const obj = (key: string, value: string, length: string, allocs: string, enc: Enc): InspectorRow =>
  row([key, value, length, allocs], STATE[enc], enc);

const forty5 = `"$(printf 'x%.0s' {1..45})"`;
const longKey = `"$(printf 'k%.0s' {1..45})"`;

export const lesson: Lesson = {
  slug: 'string-encodings',
  module: 'core',
  title: 'A string is not always a string',
  summary:
    'Watch Redis store three string values three ways: a number inside the pointer, short text next to its header, and long text in a block of its own, then see writes switch between them. These are the object encodings int, embstr and raw.',
  minutes: 9,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Every key lives in one hash table'],
  scene: {
    floors: [
      {
        x: 0,
        y: Y.a,
        cols: 8,
        rows: 1,
        label: 'first allocation · bytes',
        colLabels: ['0', '8', '16', '24', '32', '40', '48', '56'],
      },
      {
        x: 0,
        y: Y.b,
        cols: 8,
        rows: 1,
        label: 'second allocation, elsewhere',
        numbers: false,
      },
    ],
    legend: legend(['other', 'object header'], ['value', 'value bytes'], ['key', 'key name'], ['gone', 'freed']),
    inspector: {
      title: 'String values',
      hint: 'the pill is what <code>OBJECT ENCODING</code> returns; byte layouts from <code>object.c</code>',
      columns: ['key', 'value', 'length', 'allocations'],
    },
    steps: [
      {
        title: 'Every value has a header',
        body: `<p>Redis wraps each value in a 16-byte <em>object header</em>. The first 8 bytes hold the type, the encoding, a reference count and when the value was last used, which eviction reads later. The last 8 bytes are a pointer to the data.</p>
<p>The type is what <code>TYPE</code> reports: string, list, hash and so on. The encoding says how the data is laid out, and one type can have several. Strings have three. Leave the key name aside until the last step.</p>`,
        code: `redis-cli SET visits 1500
redis-cli TYPE visits
# string`,
        blocks: header('visits', true),
        rows: [obj('visits', '1500', '4 characters', '—', 'string')],
      },
      {
        title: 'A number lives in the pointer',
        body: `<p>Text that is a whole number of up to 20 characters, within the range of a signed 64-bit integer, is kept as that number: the <em>int</em> encoding. Redis writes 1500 straight into the 8-byte pointer field, so the value needs no second allocation at all.</p>
<p>Only exact digits count. <code>007</code> or <code>+5</code> stay text, because they would not read back the same. <code>INCR</code> and <code>INCRBY</code> work on any string that holds such a number.</p>`,
        code: `redis-cli OBJECT ENCODING visits
# "int"
redis-cli SET zip 007
redis-cli OBJECT ENCODING zip
# "embstr"`,
        ask: {
          kind: 'pick',
          prompt:
            '<code>visits</code> holds <code>1500</code>, a whole number. Click the part of the header where Redis keeps that number.',
          answer: 'visits-ptr',
          explain:
            'A whole number in the signed 64-bit range fits in 8 bytes, so Redis stores it in the pointer field itself and needs no second allocation.',
        },
        blocks: header('visits', false, '1500', R.value),
        rows: [obj('visits', '1500', '8-byte number', '1', 'int')],
      },
      {
        title: 'Short text sits beside the header',
        body: `<p><code>red</code> is text, so it needs bytes of its own. Because it is short, Redis allocates the header and the text as one block: 16 bytes of header, a 3-byte length header, the 3 characters and a closing zero byte, 23 bytes in all.</p>
<p>This is <em>embstr</em>, an embedded string. One allocation instead of two means one call to the allocator and one to free it, and the text right next to its header. An embstr is never changed in place.</p>`,
        code: `redis-cli SET tag red
redis-cli OBJECT ENCODING tag
# "embstr"`,
        blocks: [...header('tag'), span('tag-v', 'a', 16, 23, R.value, 'red', true)],
        links: [to('tag', 'tag-v')],
        rows: [obj('tag', 'red', '3 bytes', '1', 'embstr')],
      },
      {
        title: 'Past 44 bytes, two blocks',
        body: `<p>On Linux, Redis uses jemalloc as its allocator, and one of its block sizes is 64 bytes. Header 16, length header 3, text, zero byte 1: the text fits in 64 bytes only when it is 44 bytes or less. That is the embstr limit.</p>
<p>A 45-byte value is stored as <em>raw</em>: the header in one allocation and the text in a second one, joined by the pointer. Every value longer than 44 bytes is raw, and a raw string can be extended without a new header.</p>`,
        code: `redis-cli SET note ${forty5}
redis-cli STRLEN note
# (integer) 45
redis-cli OBJECT ENCODING note
# "raw"`,
        blocks: [...header('note'), span('note-v', 'b', 12, 61, R.value, '45 bytes', true)],
        links: [to('note', 'note-v')],
        rows: [obj('note', 'xxxx…', '45 bytes', '2', 'raw')],
      },
      {
        title: 'APPEND turns embstr into raw',
        body: `<p>Since an embstr is never changed in place, <code>APPEND</code> first copies the value into a raw string in its own allocation, then adds the new bytes to that copy. The old block is freed.</p>
<p><code>reddish</code> is only 7 bytes and would fit an embstr, yet it stays raw: <code>APPEND</code> never converts it back. <code>SETRANGE</code> works the same way. For a value you append to often, raw is the right shape, since it can grow.</p>`,
        code: `redis-cli APPEND tag dish
# (integer) 7
redis-cli OBJECT ENCODING tag
# "raw"`,
        blocks: [...header('tag'), span('tag-v', 'b', 32, 48, R.value, 'reddish', true)],
        links: [to('tag', 'tag-v')],
        rows: [obj('tag', 'reddish', '7 bytes', '2', 'raw')],
      },
      {
        title: 'INCR stores a number again',
        body: `<p><code>n</code> starts as the int 10. <code>APPEND n 5</code> makes the text <code>105</code>, and like any append it leaves a raw string in a second block.</p>
<p><code>INCR n</code> reads that text as a number, adds 1 and stores 106 as a new int value, in the pointer again. The raw text is freed. The encoding follows the last write, not the first one, so check it with <code>OBJECT ENCODING</code> when memory matters.</p>`,
        code: `redis-cli SET n 10
redis-cli APPEND n 5
redis-cli INCR n
# (integer) 106
redis-cli OBJECT ENCODING n
# "int"`,
        ask: {
          kind: 'choose',
          prompt:
            '<code>SET n 10</code>, then <code>APPEND n 5</code> leaves the raw text <code>105</code>. <code>INCR n</code> then returns 106. What does <code>OBJECT ENCODING n</code> report?',
          options: ['raw', 'embstr', 'int'],
          answer: 2,
          explain:
            '<code>INCR</code> reads the text as a number, adds 1 and stores the result as a new integer value, so the encoding follows this last write.',
        },
        blocks: [...header('n', false, '106', R.value), span('n-v', 'b', 16, 32, R.gone, '105')],
        rows: [obj('n', '106', '8-byte number', '1', 'int'), obj('n (before)', '105', '3 bytes', '—', 'freed')],
      },
      {
        title: 'Redis 8.2 stores the key too',
        body: `<p>Up to Redis 8.0 the key name lives in its own allocation. Since 8.2 Redis copies it into the value's block, after the header, which saves one allocation per key.</p>
<p>An embstr then shares its 64-byte block with the key: <code>tag</code> and <code>red</code> fit together. If key and text do not fit, the text goes to a second block as raw, so a 45-character key turns even <code>red</code> raw. Builds for Apple Silicon use 128 bytes here.</p>`,
        code: `redis-cli SET tag red
redis-cli OBJECT ENCODING tag
# "embstr"
redis-cli SET ${longKey} red
redis-cli OBJECT ENCODING ${longKey}
# "raw" on Redis 8.2+ on Linux, "embstr" before 8.2`,
        blocks: [
          ...header('tag'),
          span('tag-k', 'a', 16, 22, R.key, 'tag', true),
          span('tag-v', 'a', 22, 29, R.value, 'red', true),
        ],
        rows: [obj('tag', 'red', 'key 3 + value 3 bytes', '1', 'embstr')],
      },
    ],
  },
  takeaways: [
    'Every value starts with a 16-byte object header: type, encoding, reference count, access time and a pointer.',
    'A string that is an exact whole number in the signed 64-bit range is stored as int, inside the pointer, with no second allocation.',
    'Text of up to 44 bytes is created as embstr, header and text in one 64-byte block; longer text is raw, in a second allocation.',
    'An embstr is never changed in place: APPEND and SETRANGE leave a raw string, and INCR stores an int again.',
    'Since Redis 8.2 the key name shares the value’s block too, so a long key can make a short value raw; OBJECT ENCODING shows the result.',
  ],
  further: [
    { label: 'OBJECT ENCODING', href: 'https://redis.io/docs/latest/commands/object-encoding/' },
    { label: 'object.c in redis/redis (8.10.0)', href: 'https://github.com/redis/redis/blob/8.10.0/src/object.c' },
    {
      label: 'Memory optimization',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/',
    },
  ],
};

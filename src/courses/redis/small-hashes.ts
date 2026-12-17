import type { Block, InspectorRow } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: front, the hash user:1 as one listpack, one tile per entry, labelled with each entry's byte offset
 * (header 6 bytes, then field, value, field, value…, then the end byte). Back, the hash table it converts to:
 * one column per bucket, the field in the back row and its value in the front row. Fields and values keep their
 * ids, so they glide from the listpack into their buckets. Bucket positions are an example.
 */

const LP_Y = 5;

type Field = 'name' | 'age' | 'city' | 'bio';
const VALUE: Record<Field, string> = { name: 'Ada', age: '36', city: 'Oslo', bio: '70 B' };
/** Listpack tiles of each field (its value is on the next tile). */
const LP_TILE: Record<Exclude<Field, 'bio'>, number> = { name: 2, age: 4, city: 6 };
/** Hash table bucket (column) of each field: an example. */
const BUCKET: Record<Field, number> = { age: 1, city: 2, name: 3, bio: 4 };

const marker = (id: string, tile: number, label: string, focus = false): Block => ({
  ...tup(id, tile, R.marker, label, { y0: LP_Y, focus }),
  h: 0.12,
});

/** The listpack: header, three field/value pairs, end byte. */
const packed = (focus: string[] = []): Block[] => [
  marker('hdr', 1, 'hdr', focus.includes('hdr')),
  ...(Object.keys(LP_TILE) as (keyof typeof LP_TILE)[]).flatMap((f) => [
    tup(`f-${f}`, LP_TILE[f], R.key, f, { y0: LP_Y, focus: focus.includes(`f-${f}`) }),
    tup(`v-${f}`, LP_TILE[f] + 1, R.value, VALUE[f], { y0: LP_Y, focus: focus.includes(`v-${f}`) }),
  ]),
  marker('end', 8, 'end', focus.includes('end')),
];

/*
 * What if hash-max-listpack-value = 128: the 70-byte bio fits, so it joins the listpack. Its field takes tile 8
 * (offset 36, where the end byte was); the floor has 8 tiles, so the value (offset 41) stands just past it and the end
 * byte (offset 114) after that, narrower, so both stay inside the stage frame the lesson's own steps need.
 */
const END_PAST: Partial<Block> = { x: 9, w: 0.5 };

/** The listpack after HSET bio under the higher limit: header, four field/value pairs, end byte. */
const packedBio = (focus: string[] = []): Block[] => [
  ...packed(focus).filter((b) => b.id !== 'end'),
  tup('f-bio', 8, R.key, 'bio', { y0: LP_Y, focus: focus.includes('f-bio') }),
  tup('v-bio', 9, R.value, VALUE.bio, { y0: LP_Y, focus: focus.includes('v-bio') }),
  { ...marker('end', 10, 'end', focus.includes('end')), ...END_PAST },
];

/** The hash table: each field in its bucket (back row), its value in front of it. */
const table = (fields: Field[], focus: string[] = []): Block[] =>
  fields.flatMap((f) => [
    tup(`f-${f}`, BUCKET[f], R.key, f, { x0: 2, y0: 0, focus: focus.includes(`f-${f}`) }),
    tup(`v-${f}`, BUCKET[f], R.value, VALUE[f], { x0: 2, y0: 1, focus: focus.includes(`v-${f}`) }),
  ]);

const LP_ROWS: InspectorRow[] = [
  row(['0', 'header', '6'], 'neutral', 'header'),
  row(['6', 'name', '6'], 'key', 'field'),
  row(['12', 'Ada', '5'], 'live', 'value'),
  row(['17', 'age', '5'], 'key', 'field'),
  row(['22', '36', '2'], 'live', 'integer'),
  row(['24', 'city', '6'], 'key', 'field'),
  row(['30', 'Oslo', '6'], 'live', 'value'),
  row(['36', 'end byte (0xFF)', '1'], 'neutral', 'end'),
];

/** Listpack rows with the bio: 5 bytes for the field, 2 + 70 + 1 = 73 for the value, end byte at 114. */
const LP_BIO_ROWS: InspectorRow[] = [
  ...LP_ROWS.slice(0, -1),
  row(['36', 'bio', '5'], 'key', 'field'),
  row(['41', '70-byte string', '73'], 'live', 'value'),
  row(['114', 'end byte (0xFF)', '1'], 'neutral', 'end'),
];

const tableRows = (fields: Field[], focus?: Field): InspectorRow[] =>
  fields
    .slice()
    .sort((a, b) => BUCKET[a] - BUCKET[b])
    .map((f) =>
      row(
        [`bucket ${BUCKET[f] - 1}`, `${f} → ${f === 'bio' ? '70-byte string' : VALUE[f]}`, '—'],
        'key',
        f === focus ? 'found' : 'field',
      ),
    );

export const lesson: Lesson = {
  slug: 'small-hashes',
  module: 'types',
  title: 'Small hashes are packed in one row',
  summary:
    'Watch Redis keep a small hash as one run of bytes, field after value, then move every field into a hash table the moment one value grows past 64 bytes. These are the listpack encoding and its conversion.',
  minutes: 9,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Every key lives in one hash table', 'A string is not always a string'],
  scene: {
    floors: [
      {
        x: 2,
        y: 0,
        cols: 4,
        rows: 2,
        label: 'hash table',
        colLabels: ['0', '1', '2', '3'],
        rowLabels: ['fld', 'val'],
      },
      {
        x: 0,
        y: LP_Y,
        cols: 8,
        rows: 1,
        label: 'listpack · user:1',
        colLabels: ['0', '6', '12', '17', '22', '24', '30', '36'],
      },
    ],
    legend: legend(['key', 'field'], ['value', 'value'], ['marker', 'header, end']),
    inspector: {
      title: 'What user:1 holds',
      hint: 'byte offsets and sizes follow the listpack format; see it with <code>OBJECT ENCODING</code> and <code>MEMORY USAGE</code>',
      columns: ['where', 'entry', 'bytes'],
    },
    whatIf: {
      label: 'hash-max-listpack-value',
      options: ['64', '128'],
      steps: {
        4: {
          title: 'Two limits, one raised to 128',
          body: `<p>A long scan would be slow, so a listpack hash has two limits, both config. <code>hash-max-listpack-entries</code>, default 512, caps the number of fields. <code>hash-max-listpack-value</code>, default 64, caps the length in bytes of any one field or value; this server raises it to 128.</p>
<p>While a hash stays inside both limits, Redis keeps it packed. When a write breaks either one, Redis converts the whole hash to a <em>hash table</em>, the same kind of structure that holds the keyspace. Redis checks the limits on every write, so the new value counts from the next one.</p>`,
          code: `redis-cli CONFIG SET hash-max-listpack-value 128
# OK
redis-cli CONFIG GET hash-max-listpack-value
# 1) "hash-max-listpack-value"
# 2) "128"`,
          blocks: packed(),
          rows: [
            row(['fields', '3 of at most 512', '—'], 'live', 'inside'),
            row(['longest entry', '4 of at most 128 bytes', '—'], 'live', 'inside'),
          ],
        },
        5: {
          title: 'A 70-byte value still fits',
          body: `<p>Now store a bio of 70 bytes. That is inside the 128-byte limit, so Redis keeps the listpack and appends two entries before the end byte: the field <code>bio</code> and its value. <code>OBJECT ENCODING</code> still answers <code>listpack</code>.</p>
<p>A string of 64 to 4095 bytes needs 2 bytes for its type and length instead of 1, so the value takes 2 + 70 + 1 = 73 bytes and the field 5. The listpack grows from 37 to 115 bytes, still one block of memory; here it runs past the 8 tiles drawn.</p>`,
          code: `redis-cli HSET user:1 bio "$(head -c 70 /dev/zero | tr '\\0' x)"
# (integer) 1
redis-cli OBJECT ENCODING user:1
# "listpack"`,
          blocks: packedBio(['f-bio', 'v-bio']),
          rows: LP_BIO_ROWS,
        },
        6: {
          title: 'HGET still scans, now past more bytes',
          body: `<p><code>HGET user:1 bio</code> has no bucket to jump to. Redis compares <code>name</code>, <code>age</code> and <code>city</code>, skipping each value, then <code>bio</code> matches and the next entry is the reply. To skip an entry, Redis reads only the type-and-length bytes at its start.</p>
<p>That is the price of a higher limit. More hashes stay packed and small, but each one may hold longer entries, and every lookup still walks the fields in order, up to 512 of them. <code>MEMORY USAGE</code> shows the size on your own data.</p>`,
          code: `redis-cli HGET user:1 bio
# "xxxx…x"  (70 bytes)`,
          blocks: packedBio(['f-name', 'f-age', 'f-city', 'f-bio', 'v-bio']),
          rows: [
            row(['6', 'name', '6'], 'neutral', 'no match'),
            row(['17', 'age', '5'], 'neutral', 'no match'),
            row(['24', 'city', '6'], 'neutral', 'no match'),
            row(['36', 'bio', '5'], 'key', 'match'),
            row(['41', '70-byte string', '73'], 'live', 'reply'),
          ],
        },
        7: {
          title: 'Delete the bio: still a listpack',
          body: `<p>Delete the bio. Redis finds the field by the same scan and removes it with its value, and the listpack shrinks back to 37 bytes. <code>OBJECT ENCODING</code> still answers <code>listpack</code>: nothing was converted, so nothing needs undoing.</p>
<p>The limit only moved. Store a value over 128 bytes and Redis converts the hash to a hash table, and while the server runs it never converts back: deleting that value leaves <code>hashtable</code>. A higher limit keeps more hashes packed; it gives no way back.</p>`,
          code: `redis-cli HDEL user:1 bio
# (integer) 1
redis-cli OBJECT ENCODING user:1
# "listpack"`,
          blocks: packed(['end']),
          rows: LP_ROWS,
        },
      },
    },
    steps: [
      {
        title: 'A small hash is one listpack',
        body: `<p>A hash maps fields to values, like a small table inside one key. Store a user with three fields and ask Redis how it keeps them: <code>OBJECT ENCODING</code> answers <code>listpack</code>.</p>
<p>A <em>listpack</em> is one block of memory that holds entries one after another, with no pointers between them. This user takes 37 bytes: a 6-byte header, six entries and one end byte. Redis 7.0 and later use listpacks; older versions used a similar format called ziplist.</p>`,
        code: `redis-cli HSET user:1 name Ada age 36 city Oslo
# (integer) 3
redis-cli OBJECT ENCODING user:1
# "listpack"`,
        blocks: packed(['hdr', 'end']),
        rows: LP_ROWS,
      },
      {
        title: 'Field, value, field, value',
        body: `<p>The entries alternate: a field, then its value, then the next field. Each entry starts with a byte that gives its type and length, then the data, then a <em>back length</em>: the entry's size again, so Redis can also walk the listpack backwards.</p>
<p>So <code>name</code> takes 6 bytes: 1 + 4 + 1. The number 36 is stored as a number, not as text: one byte holds any integer from 0 to 127, plus one byte of back length. The header holds the total size and the entry count.</p>`,
        code: `redis-cli HGETALL user:1
# 1) "name"
# 2) "Ada"
# 3) "age"
# 4) "36"
# 5) "city"
# 6) "Oslo"`,
        blocks: packed(['f-name', 'v-age']),
        rows: LP_ROWS,
      },
      {
        title: 'HGET reads from the start',
        body: `<p><code>HGET user:1 city</code> has no index to jump to. Redis starts at the first entry and compares fields: <code>name</code>, no, skip its value; <code>age</code>, no, skip; <code>city</code>, yes, and the next entry is the answer.</p>
<p>This is a <em>linear scan</em>: the work grows with the number of fields. With a few dozen short entries packed side by side, the scan reads a few hundred bytes in a row, which costs far less than the network round trip to the client.</p>`,
        code: `redis-cli HGET user:1 city
# "Oslo"`,
        ask: {
          kind: 'pick',
          prompt:
            'Redis runs <code>HGET user:1 city</code>, compares <code>name</code> first and finds no match. Click the next entry it compares with <code>city</code>.',
          answer: 'f-age',
          explain:
            'Entries alternate field and value, so after a field fails Redis skips its value, <code>Ada</code>, and compares the next field, <code>age</code>.',
        },
        blocks: packed(['f-name', 'f-age', 'f-city', 'v-city']),
        rows: [
          row(['6', 'name', '6'], 'neutral', 'no match'),
          row(['17', 'age', '5'], 'neutral', 'no match'),
          row(['24', 'city', '6'], 'key', 'match'),
          row(['30', 'Oslo', '6'], 'live', 'reply'),
        ],
      },
      {
        title: 'Two limits keep it small',
        body: `<p>A long scan would be slow, so a listpack hash has two limits, both config. <code>hash-max-listpack-entries</code>, default 512, caps the number of fields. <code>hash-max-listpack-value</code>, default 64, caps the length in bytes of any one field or value.</p>
<p>While a hash stays inside both limits, Redis keeps it packed. When a write breaks either one, Redis converts the whole hash to a <em>hash table</em>, the same kind of structure that holds the keyspace.</p>`,
        code: `redis-cli CONFIG GET hash-max-listpack-entries
# 1) "hash-max-listpack-entries"
# 2) "512"
redis-cli CONFIG GET hash-max-listpack-value
# 1) "hash-max-listpack-value"
# 2) "64"`,
        blocks: packed(),
        rows: [
          row(['fields', '3 of at most 512', '—'], 'live', 'inside'),
          row(['longest entry', '4 of at most 64 bytes', '—'], 'live', 'inside'),
        ],
      },
      {
        title: 'A 70-byte value converts it',
        body: `<p>Now store a bio of 70 bytes. That breaks the 64-byte limit, so Redis builds a hash table and moves every field into it. <code>OBJECT ENCODING</code> now answers <code>hashtable</code>.</p>
<p>In the hash table each field sits in a <em>bucket</em> chosen by a hash of the field's name, together with its value. Every field now takes an allocation of its own, reached by a pointer from its bucket, so the same data takes more memory. The bucket positions drawn here are an example.</p>`,
        code: `redis-cli HSET user:1 bio "$(head -c 70 /dev/zero | tr '\\0' x)"
# (integer) 1
redis-cli OBJECT ENCODING user:1
# "hashtable"`,
        blocks: table(['name', 'age', 'city', 'bio'], ['f-bio', 'v-bio']),
        rows: tableRows(['name', 'age', 'city', 'bio']),
      },
      {
        title: 'HGET jumps to one bucket',
        body: `<p><code>HGET user:1 city</code> no longer scans. Redis hashes the word <code>city</code>, which names one bucket, and compares only the fields stored there. The time stays about the same with 5 fields or 5 million.</p>
<p>That is the trade. The listpack saves memory and is quick while it is small; the hash table costs more memory per field but keeps each lookup short however big the hash grows. <code>MEMORY USAGE</code> shows the cost on your own data.</p>`,
        code: `redis-cli HGET user:1 city
# "Oslo"
redis-cli MEMORY USAGE user:1
# bytes for the key and its value; more than before the conversion`,
        blocks: table(['name', 'age', 'city', 'bio'], ['f-city', 'v-city']),
        rows: tableRows(['name', 'age', 'city', 'bio'], 'city'),
      },
      {
        title: 'No way back while running',
        body: `<p>Delete the bio. The hash is back to three short fields, well inside both limits, but <code>OBJECT ENCODING</code> still answers <code>hashtable</code>. While the server runs, Redis converts a hash one way only: from listpack to hash table.</p>
<p>The packed form returns only when the hash is rebuilt, for example when Redis loads it from an RDB file at startup and finds it small. So keep hashes small from the start: many small hashes stay packed, one hash that grew once does not.</p>`,
        code: `redis-cli HDEL user:1 bio
# (integer) 1
redis-cli OBJECT ENCODING user:1
# "hashtable"`,
        ask: {
          kind: 'choose',
          prompt:
            '<code>HDEL user:1 bio</code> leaves three short fields, inside both limits. What does <code>OBJECT ENCODING user:1</code> answer then?',
          options: [
            '<code>listpack</code>, right away',
            '<code>hashtable</code>',
            '<code>listpack</code>, after the next <code>BGSAVE</code>',
          ],
          answer: 1,
          explain:
            'While the server runs, Redis converts a hash from listpack to hash table only, never back; a save writes the hash to disk but leaves memory as it is.',
        },
        blocks: table(['name', 'age', 'city']),
        rows: tableRows(['name', 'age', 'city']),
      },
    ],
  },
  takeaways: [
    'A small hash is a listpack: one block of memory with field, value, field, value… and no pointers, so it takes little memory.',
    'Looking up a field in a listpack is a linear scan; that is why the encoding has limits.',
    'hash-max-listpack-entries (default 512) and hash-max-listpack-value (default 64 bytes) are config; breaking either converts the hash to a hash table.',
    'A hash table finds a field in about the same time at any size, but every field costs more memory.',
    'While the server runs the conversion goes one way; deleting fields does not pack the hash again.',
  ],
  further: [
    {
      label: 'Memory optimization (special encoding of small aggregates)',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/',
    },
    { label: 'OBJECT ENCODING', href: 'https://redis.io/docs/latest/commands/object-encoding/' },
    { label: 'Listpack format (src/listpack.c)', href: 'https://github.com/redis/redis/blob/unstable/src/listpack.c' },
    {
      label: 'Hash encodings and conversion (src/t_hash.c)',
      href: 'https://github.com/redis/redis/blob/unstable/src/t_hash.c',
    },
  ],
};

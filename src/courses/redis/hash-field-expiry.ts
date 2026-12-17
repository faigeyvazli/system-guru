import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: the hash user:42 as one row of four fields, in the order the listpack stores them. Once a field has a TTL
 * the hash becomes listpackex and keeps fields sorted by deadline, earliest first, so blocks glide when a TTL is set
 * or cleared. In front, the database-wide index of hashes that have field TTLs, sorted by each hash's earliest field
 * deadline (u:42 is user:42; u:9 and u:7 are other hashes). A client and the server's timer stand behind.
 */

const IX_Y = 2.5;

type F = 'name' | 'mail' | 'tok' | 'otp';
const VALUE: Record<F, string> = { name: 'ada', mail: 'ada@ex.com', tok: 'abc', otp: '4711' };

/** A field on the stage: its place in the listpack, its TTL in seconds (undefined = none), and how to draw it. */
type Field = [F, string | undefined, ('focus' | 'gone')?];

const fields = (list: Field[]): Block[] =>
  list.map(([f, ttl, how], i) =>
    tup(f, i + 1, how === 'gone' ? R.gone : ttl === undefined ? R.value : R.ttl, f, { focus: how !== undefined }),
  );

const index = (names: string[], focus?: string): Block[] =>
  names.map((n, i) => ({
    ...tup(`ix-${n}`, i + 1, R.later, n, { y0: IX_Y, focus: n === focus }),
    h: 0.12,
  }));

const client = (focus = false): Block => pillar('client', 0.4, -1.9, 'client', { kind: R.client, h: 1.3, focus });
const cron = (focus = false): Block => pillar('cron', 2.8, -1.9, 'cron', { kind: R.helper, h: 1.1, focus });

const fieldRows = (list: Field[]): InspectorRow[] =>
  list.map(([f, ttl, how]) =>
    how === 'gone'
      ? row([f, VALUE[f], '-2'], 'dead', 'expired')
      : ttl === undefined
        ? row([f, VALUE[f], '-1'], 'live', 'no TTL')
        : row([f, VALUE[f], ttl], 'expiring', 'has a TTL'),
  );

export const lesson: Lesson = {
  slug: 'hash-field-expiry',
  module: 'memory',
  title: 'Expiring one field of a hash',
  summary:
    'Watch one field of a hash get its own deadline, the hash reorder its fields by deadline, and expired fields disappear on a read or by the timer, until the last field takes the key with it. This is hash field expiration.',
  minutes: 10,
  versions: 'Redis 7.4 to 8.10',
  prerequisites: ['Small hashes are packed in one row', 'A key with a deadline'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 4, rows: 1, numbers: false, label: 'user:42' },
      { x: 0, y: IX_Y, cols: 4, rows: 1, numbers: false, label: 'TTL index' },
    ],
    legend: legend(
      ['value', 'field'],
      ['ttl', 'field with a TTL'],
      ['gone', 'expired'],
      ['later', 'hash in index'],
      'client',
      ['helper', 'timer'],
    ),
    inspector: {
      title: 'Fields of user:42',
      hint: 'TTL from <code>HTTL</code>, in seconds; values are examples',
      columns: ['field', 'value', 'HTTL'],
    },
    steps: [
      {
        title: 'One TTL for the whole hash',
        body: `<p>The hash <code>user:42</code> holds four fields: a name, an email, a login token and a one-time code. It is small, so Redis packs it in one listpack, as an earlier lesson showed.</p>
<p>Before Redis 7.4, a TTL could only sit on the key. <code>EXPIRE user:42 60</code> would delete the name and email together with the code. The usual workaround was a separate key per short-lived value, such as <code>user:42:otp</code>.</p>`,
        code: `redis-cli HSET user:42 name ada mail ada@ex.com tok abc otp 4711
redis-cli OBJECT ENCODING user:42
# "listpack"`,
        blocks: [
          ...fields([
            ['name', undefined],
            ['mail', undefined],
            ['tok', undefined],
            ['otp', undefined],
          ]),
          client(),
        ],
        rows: fieldRows([
          ['name', undefined],
          ['mail', undefined],
          ['tok', undefined],
          ['otp', undefined],
        ]),
      },
      {
        title: 'HEXPIRE gives one field a deadline',
        body: `<p>Since Redis 7.4, <code>HEXPIRE</code> sets a TTL on chosen fields only. Here the token gets 600 seconds. The reply has one number per field: <code>1</code> means the deadline was set, <code>-2</code> that the field does not exist.</p>
<p>This is <em>hash field expiration</em>. <code>HTTL</code> reads a field's remaining seconds, with the same <code>-1</code> for no deadline as <code>TTL</code> on keys. Notice that <code>tok</code> moved to the front of the row; the next step explains why.</p>`,
        code: `redis-cli HEXPIRE user:42 600 FIELDS 1 tok
# 1) (integer) 1
redis-cli HTTL user:42 FIELDS 2 tok name
# 1) (integer) 600
# 2) (integer) -1`,
        blocks: [
          ...fields([
            ['tok', '600', 'focus'],
            ['name', undefined],
            ['mail', undefined],
            ['otp', undefined],
          ]),
          client(true),
        ],
        rows: fieldRows([
          ['tok', '600'],
          ['name', undefined],
          ['mail', undefined],
          ['otp', undefined],
        ]),
      },
      {
        title: 'The listpack sorts by deadline',
        body: `<p>The first field TTL turns the hash into a <em>listpackex</em>. Each entry now holds three items: field, value and deadline. A field without one stores 0, which costs two bytes.</p>
<p>The entries are kept in deadline order, earliest first, and fields without a deadline go last. Now the one-time code gets 60 seconds, so <code>otp</code> moves ahead of <code>tok</code>. Redis can find the next field to expire by looking at the first entry.</p>`,
        code: `redis-cli HEXPIRE user:42 60 FIELDS 1 otp
# 1) (integer) 1
redis-cli OBJECT ENCODING user:42
# "listpackex"`,
        blocks: [
          ...fields([
            ['otp', '60', 'focus'],
            ['tok', '600'],
            ['name', undefined],
            ['mail', undefined],
          ]),
          client(true),
        ],
        rows: fieldRows([
          ['otp', '60'],
          ['tok', '600'],
          ['name', undefined],
          ['mail', undefined],
        ]),
      },
      {
        title: 'Hashes filed by next deadline',
        body: `<p>A database can hold millions of hashes, and Redis must not search them all for expired fields. So it keeps a second structure: an index of every hash that has at least one field TTL, sorted by that hash's earliest field deadline.</p>
<p><code>user:42</code> is filed under 60 seconds, the deadline of <code>otp</code>. Two other hashes are in the index too. <code>INFO keyspace</code> counts the hashes in it as <code>subexpiry</code>.</p>`,
        code: `redis-cli INFO keyspace
# for example db0:keys=40,expires=0,avg_ttl=0,subexpiry=3`,
        ask: {
          kind: 'choose',
          prompt:
            'Redis keeps an index of the hashes that have field TTLs. How is <code>user:42</code>, with <code>otp</code> at 60 seconds and <code>tok</code> at 600, filed in it?',
          options: ['Once, under 60 seconds', 'Once, under 600 seconds', 'Twice, once per field with a TTL'],
          answer: 0,
          explain:
            'The index holds whole hashes, each under its earliest field deadline, so <code>user:42</code> sits under the 60 seconds of <code>otp</code>, the first entry of its listpack.',
        },
        blocks: [
          ...fields([
            ['otp', '60'],
            ['tok', '600'],
            ['name', undefined],
            ['mail', undefined],
          ]),
          ...index(['u:9', 'u:42', 'u:7'], 'u:42'),
          client(),
        ],
        rows: fieldRows([
          ['otp', '60'],
          ['tok', '600'],
          ['name', undefined],
          ['mail', undefined],
        ]),
      },
      {
        title: 'A read removes an expired field',
        body: `<p>A minute passes and the code's deadline is behind it. The client asks for <code>otp</code>. Before replying, Redis checks the field's deadline, finds it passed, deletes the field and answers <code>nil</code>. This is lazy expiry, the same rule as for keys, applied to one field.</p>
<p>The hash's earliest deadline is now the token's, at 600 seconds, so <code>user:42</code> moves to a later place in the index, behind <code>u:7</code>.</p>`,
        code: `redis-cli HGET user:42 otp
# (nil)
redis-cli HTTL user:42 FIELDS 1 otp
# 1) (integer) -2`,
        blocks: [
          ...fields([
            ['otp', '0', 'gone'],
            ['tok', '540'],
            ['name', undefined],
            ['mail', undefined],
          ]),
          ...index(['u:9', 'u:7', 'u:42'], 'u:42'),
          client(true),
        ],
        links: [{ id: 'read', from: 'otp', to: 'client', kind: 'points' }],
        rows: fieldRows([
          ['otp', undefined, 'gone'],
          ['tok', '540'],
          ['name', undefined],
          ['mail', undefined],
        ]),
      },
      {
        title: 'The timer takes the earliest first',
        body: `<p>Nobody reads the token, and its 600 seconds run out. Active expiry handles fields too, but it does not sample. Because the index is sorted, the timer takes hashes from its front whose deadline has passed and deletes their expired fields, in batches of up to 1,000 at <code>hz 10</code>, and up to 32 times larger if it keeps falling behind.</p>
<p><code>tok</code> goes. <code>user:42</code> has no field TTLs left, so it leaves the index.</p>`,
        code: `redis-cli INFO stats | grep expired_subkeys
# expired_subkeys:2   (otp by the read, tok by the timer)`,
        blocks: [
          ...fields([
            ['tok', '0', 'gone'],
            ['name', undefined],
            ['mail', undefined],
          ]),
          ...index(['u:9', 'u:7']),
          client(),
          cron(true),
        ],
        rows: fieldRows([
          ['tok', undefined, 'gone'],
          ['name', undefined],
          ['mail', undefined],
        ]),
      },
      {
        title: 'Set a value and TTL together',
        body: `<p>Redis 8.0 added commands that write a field and its deadline in one step. <code>HSETEX</code> sets the value of fields with <code>EX</code>, <code>PX</code>, <code>EXAT</code>, <code>PXAT</code> or <code>KEEPTTL</code>. <code>HGETEX</code> reads fields and can change or <code>PERSIST</code> their deadline. <code>HGETDEL</code> reads fields and deletes them.</p>
<p>A new one-time code arrives with 300 seconds to live. It goes to the front of the listpack, and <code>user:42</code> returns to the index.</p>`,
        code: `redis-cli HSETEX user:42 EX 300 FIELDS 1 otp 9921
# (integer) 1
redis-cli HTTL user:42 FIELDS 1 otp
# 1) (integer) 300`,
        blocks: [
          ...fields([
            ['otp', '300', 'focus'],
            ['name', undefined],
            ['mail', undefined],
          ]),
          ...index(['u:9', 'u:7', 'u:42'], 'u:42'),
          client(true),
        ],
        rows: [
          row(['otp', '9921', '300'], 'expiring', 'has a TTL'),
          ...fieldRows([
            ['name', undefined],
            ['mail', undefined],
          ]),
        ],
      },
      {
        title: 'Overwriting a field clears it',
        body: `<p>A field's deadline goes away when the field is replaced. <code>HSET</code> on <code>otp</code> writes a new value and drops its TTL, exactly as <code>SET</code> does for a key. <code>HPERSIST</code> removes a field TTL without touching the value.</p>
<p>Code that refreshes a value with plain <code>HSET</code> can therefore keep a field forever by mistake. Use <code>HSETEX</code> with a new TTL or <code>KEEPTTL</code> instead. With no field TTL left, <code>user:42</code> leaves the index again.</p>`,
        code: `redis-cli HSET user:42 otp 5150
redis-cli HTTL user:42 FIELDS 1 otp
# 1) (integer) -1
redis-cli HSETEX user:42 KEEPTTL FIELDS 1 otp 5150   # keeps a TTL`,
        ask: {
          kind: 'choose',
          prompt:
            'The app refreshes the code with a plain <code>HSET user:42 otp 5150</code>. What happens to the TTL of <code>otp</code>?',
          options: [
            'otp keeps what is left of its 300 seconds',
            'HSET drops it, so otp has no deadline',
            'HSET restarts it at 300 seconds',
          ],
          answer: 1,
          explain:
            '<code>HSET</code> replaces the field and clears its deadline, as <code>SET</code> does for a key; to write a new value and keep the deadline, use <code>HSETEX</code> with <code>KEEPTTL</code> (Redis 8.0 and later).',
        },
        blocks: [
          ...fields([
            ['name', undefined],
            ['mail', undefined],
            ['otp', undefined, 'focus'],
          ]),
          ...index(['u:9', 'u:7']),
          client(true),
        ],
        rows: [
          ...fieldRows([
            ['name', undefined],
            ['mail', undefined],
          ]),
          row(['otp', '5150', '-1'], 'live', 'no TTL'),
        ],
      },
      {
        title: 'The last field takes the key',
        body: `<p>The user logs out, and the app expires every field now. A TTL of 0 deletes a field at once, and <code>HEXPIRE</code> answers <code>2</code> for each field it deleted that way.</p>
<p>A hash with no fields cannot exist in Redis, so when the last field goes, by a TTL of 0, a read or the timer, Redis deletes the key <code>user:42</code> as well. <code>EXISTS</code> then answers <code>0</code>.</p>`,
        code: `redis-cli HEXPIRE user:42 0 FIELDS 3 name mail otp
# 1) (integer) 2
# 2) (integer) 2
# 3) (integer) 2
redis-cli EXISTS user:42
# (integer) 0`,
        blocks: [
          ...fields([
            ['name', '0', 'gone'],
            ['mail', '0', 'gone'],
            ['otp', '0', 'gone'],
          ]),
          ...index(['u:9', 'u:7']),
          client(true),
        ],
        rows: [
          row(['name', 'ada', '-2'], 'dead', 'deleted'),
          row(['mail', 'ada@ex.com', '-2'], 'dead', 'deleted'),
          row(['otp', '5150', '-2'], 'dead', 'deleted'),
          row(['user:42 (key)', '—', '—'], 'dead', 'deleted'),
        ],
      },
    ],
  },
  takeaways: [
    'Since Redis 7.4, HEXPIRE, HPEXPIRE, HEXPIREAT and HPEXPIREAT give single hash fields a TTL; HTTL and HPERSIST read and remove it.',
    'A small hash with field TTLs is a listpackex: field, value and deadline per entry, sorted earliest first; no deadline costs two bytes.',
    'Each database indexes hashes by their earliest field deadline, so active expiry takes expired fields in order instead of sampling.',
    'HSET on a field drops its TTL; HSETEX (Redis 8.0) sets the value and TTL together, or keeps it with KEEPTTL.',
    'When the last field expires or is deleted, Redis deletes the key.',
  ],
  further: [
    { label: 'Hashes: field expiration', href: 'https://redis.io/docs/latest/develop/data-types/hashes/' },
    { label: 'HEXPIRE', href: 'https://redis.io/docs/latest/commands/hexpire/' },
    { label: 'HSETEX', href: 'https://redis.io/docs/latest/commands/hsetex/' },
    {
      label: 'src/t_hash.c (listpackEx, field expiration)',
      href: 'https://github.com/redis/redis/blob/unstable/src/t_hash.c',
    },
  ],
};

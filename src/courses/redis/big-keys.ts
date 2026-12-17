import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: front, the keyspace as a row of keys (user, cart, hits). Back, the value of hits: a 4 × 3 grid of blocks
 * standing for its 1,000,000 fields, about 83,000 each, on a floor of values. An arrow runs from the key to its value. Clients A and B
 * stand behind the value as pillars; a background thread pillar appears when UNLINK hands the value over.
 * Freed fields turn to the gone colour and sink out once the memory is back.
 */

const KEYS_Y = 5;
const CLIENT_X = { A: 0.4, B: 1.8 } as const;

const keys = (names: string[], focus: string[] = []): Block[] =>
  names.map((k, i) => tup(`k-${k}`, i + 1, R.key, k, { y0: KEYS_Y, focus: focus.includes(k) }));

/** The 12 blocks of the big value, all in one state. */
const value = (kind: Block['kind'] = R.value, focus = false): Block[] =>
  Array.from({ length: 12 }, (_, i) => tup(`v${i}`, (i % 4) + 1, kind, '', { y0: Math.floor(i / 4), focus }));

const clients = (focus: ('A' | 'B')[] = []): Block[] =>
  (['A', 'B'] as const).map((c) =>
    pillar(`c${c}`, CLIENT_X[c], -1.9, `client ${c}`, { kind: R.client, h: 1.3, focus: focus.includes(c) }),
  );

const bg = (focus = false): Block => pillar('bio', 5.0, -0.9, 'bg thread', { kind: R.helper, h: 1.1, focus });

const owns: Link = { id: 'own', from: 'k-hits', to: 'v10', kind: 'points' };
const freeing: Link = { id: 'free', from: 'bio', to: 'v3', kind: 'points' };

const cmd = (who: string, text: string, state: InspectorRow['state'], pill: string) => row([who, text], state, pill);

export const lesson: Lesson = {
  slug: 'big-keys',
  module: 'types',
  title: 'One big key blocks everyone',
  summary:
    'Watch one hash with a million fields stall every client while DEL frees it on the main thread, then watch UNLINK hand the same work to a background thread and answer at once. These are big keys and lazy freeing.',
  minutes: 9,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Why one thread is fast enough', 'Small hashes are packed in one row'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 4, rows: 3, numbers: false, label: 'values' },
      { x: 0, y: KEYS_Y, cols: 4, rows: 1, numbers: false, label: 'keyspace' },
    ],
    legend: legend(
      ['client', 'client'],
      ['key', 'key'],
      ['value', 'fields of hits'],
      ['gone', 'being freed'],
      ['helper', 'background thread'],
    ),
    inspector: {
      title: 'What each client is doing',
      hint: 'times depend on the machine; measure your own with <code>SLOWLOG GET</code>',
      columns: ['who', 'command'],
    },
    steps: [
      {
        title: 'One key, a million fields',
        body: `<p>A hash called <code>hits</code> counts views per page, and the site has a million pages. That is one key with 1,000,000 fields, far past the 512 that a packed hash allows, so it is a hash table with a million separate entries.</p>
<p>A <em>big key</em> is a key whose value has very many elements or very many bytes. Every command that touches all of it runs on the main thread, start to end, like any other command.</p>`,
        code: `redis-cli EVAL "for i=1,1000000 do redis.call('HSET', KEYS[1], 'page:'..i, i) end" 1 hits
redis-cli HLEN hits
# (integer) 1000000`,
        blocks: [...clients(), ...value(R.value, true), ...keys(['user', 'cart', 'hits'], ['hits'])],
        links: [owns],
        rows: [cmd('—', 'HLEN hits → 1000000', 'live', 'one key')],
      },
      {
        title: 'Find big keys safely',
        body: `<p>Do not list keys with <code>KEYS *</code> to look for them. <code>redis-cli --bigkeys</code> walks the keyspace with <code>SCAN</code>, a few keys per call, and reports the largest key of each type by its number of elements. <code>--memkeys</code> ranks keys by <code>MEMORY USAGE</code> instead.</p>
<p>Both run as a normal client, so other clients keep being served between calls. Add <code>-i 0.1</code> to pause between batches on a busy server.</p>`,
        code: `redis-cli --bigkeys
# for example: Biggest   hash found "hits" has 1000000 fields
redis-cli --memkeys`,
        blocks: [...clients(), ...value(), ...keys(['user', 'cart', 'hits'], ['hits'])],
        links: [owns],
        rows: [cmd('redis-cli', 'SCAN, then HLEN or MEMORY USAGE per key', 'live', 'in small calls')],
      },
      {
        title: 'Reading all of it waits',
        body: `<p>Client A runs <code>HGETALL hits</code>. One command must read a million fields and build a reply of two million strings, tens of megabytes. Client B sends <code>GET user</code>, a command of a microsecond, and waits for all of it.</p>
<p><code>HSCAN</code> reads the same hash in small batches, about 10 fields per call by default. Each call is short, so other clients run in between.</p>`,
        code: `redis-cli HGETALL hits > /dev/null      # one long command
redis-cli HSCAN hits 0 COUNT 100          # one short batch; repeat with the cursor it returns`,
        blocks: [...clients(['A', 'B']), ...value(R.value, true), ...keys(['user', 'cart', 'hits'], ['hits'])],
        links: [owns],
        rows: [cmd('client A', 'HGETALL hits', 'live', 'running'), cmd('client B', 'GET user', 'warning', 'blocked')],
      },
      {
        title: 'DEL frees every field first',
        body: `<p>Client A runs <code>DEL hits</code>. The key leaves the keyspace at once, but then the main thread frees the value: every field and every value, a million entries, one by one, before it replies.</p>
<p>The <code>redis.conf</code> notes warn that deleting a value with millions of elements can block the server for a long time, even seconds. Client B waits through all of it. The work grows with the number of elements, not with the size of the command.</p>`,
        code: `redis-cli DEL hits
# (integer) 1
redis-cli SLOWLOG GET 1
# if DEL took over 10 ms, the default threshold, the entry shows "DEL" "hits" and its time`,
        ask: {
          kind: 'choose',
          prompt: 'Client A runs <code>DEL hits</code> while client B sends <code>GET user</code>. What happens to B?',
          options: [
            'It runs at once, since <code>user</code> is another key',
            'It waits until every field of <code>hits</code> is freed',
            'It gets a busy error and must retry',
          ],
          answer: 1,
          explain:
            '<code>DEL</code> frees the whole value on the main thread before it replies, and the main thread runs one command at a time, so B waits for a million frees.',
        },
        blocks: [...clients(['A', 'B']), ...value(R.gone, true), ...keys(['user', 'cart'])],
        rows: [cmd('client A', 'DEL hits', 'live', 'running'), cmd('client B', 'GET user', 'warning', 'blocked')],
      },
      {
        title: 'UNLINK answers at once',
        body: `<p>Build <code>hits</code> again and run <code>UNLINK hits</code> instead. The key leaves the keyspace just the same, so no client can see it any more, and Redis replies at once.</p>
<p>The value goes to a background thread that frees it while the main thread carries on. This is <em>lazy freeing</em>: the memory comes back a little later, but nobody waits for it. Client B's <code>GET</code> runs right away.</p>`,
        code: `redis-cli EVAL "for i=1,1000000 do redis.call('HSET', KEYS[1], 'page:'..i, i) end" 1 hits
redis-cli UNLINK hits
# (integer) 1`,
        blocks: [...clients(['B']), ...value(R.gone), bg(true), ...keys(['user', 'cart'])],
        links: [freeing],
        rows: [
          cmd('client A', 'UNLINK hits', 'neutral', 'replied'),
          cmd('client B', 'GET user', 'live', 'running'),
          cmd('bg thread', 'free 1,000,000 fields of hits', 'new', 'working'),
        ],
      },
      {
        title: 'Small values are freed inline',
        body: `<p>Handing work to another thread has a cost too, so <code>UNLINK</code> does it only when freeing takes more than 64 steps: about one per element of a hash table, set or sorted set, one per node of a quicklist. A string or a small packed value is a single allocation and is freed on the spot.</p>
<p><code>INFO memory</code> shows the queue: <code>lazyfree_pending_objects</code> counts values waiting for the thread, <code>lazyfreed_objects</code> those it has freed.</p>`,
        code: `redis-cli INFO memory | grep lazyfree
# lazyfree_pending_objects:0
# lazyfreed_objects:1   (for example, once the thread is done)`,
        ask: {
          kind: 'choose',
          prompt:
            'Handing a value to the thread costs some work too. Now <code>UNLINK</code> a key whose value is a short string. Who frees the string?',
          options: [
            'The main thread, on the spot',
            'The background thread, as for <code>hits</code>',
            'The background thread, in a batch with others',
          ],
          answer: 0,
          explain:
            'Handing work to the thread has a cost, so <code>UNLINK</code> uses it only when freeing takes more than 64 steps; a string is one allocation, freed on the spot.',
        },
        blocks: [...clients(), bg(), ...keys(['user', 'cart'])],
        rows: [cmd('bg thread', 'hits freed', 'neutral', 'done')],
      },
      {
        title: 'Make DEL act like UNLINK',
        body: `<p>Changing every <code>DEL</code> in an application can be hard. Set <code>lazyfree-lazy-user-del</code> to <code>yes</code> and <code>DEL</code> behaves exactly like <code>UNLINK</code>. The default is <code>no</code>.</p>
<p>Redis also deletes values on its own: when a key expires, when memory is full and it evicts one, and when a command such as <code>SET</code> overwrites a key. <code>lazyfree-lazy-expire</code>, <code>lazyfree-lazy-eviction</code> and <code>lazyfree-lazy-server-del</code> make those lazy too; all three default to <code>no</code>.</p>`,
        code: `redis-cli CONFIG SET lazyfree-lazy-user-del yes
# OK
redis-cli CONFIG GET 'lazyfree-lazy-*'
# five settings: user-del now "yes", the others "no" as by default`,
        blocks: [...clients(), bg(), ...keys(['user', 'cart'])],
        rows: [
          cmd('lazyfree-lazy-user-del', 'DEL acts like UNLINK', 'live', 'yes'),
          cmd('lazyfree-lazy-expire', 'expired keys', 'neutral', 'no'),
          cmd('lazyfree-lazy-eviction', 'evicted keys', 'neutral', 'no'),
          cmd('lazyfree-lazy-server-del', 'overwritten keys', 'neutral', 'no'),
        ],
      },
      {
        title: 'Split one big key up',
        body: `<p>Lazy freeing helps with deletes, but reads, expiry by default, and copying a key to a replica still meet the whole value. The lasting fix is to keep keys small.</p>
<p>Spread <code>hits</code> over 10,000 hashes picked by page number, <code>hits:0</code> to <code>hits:9999</code>. Each then holds about 100 short fields, inside the 512-field limit, so each stays a packed listpack that is small in memory and quick to delete.</p>`,
        code: `# page 84217 goes to hash 84217 % 10000 = 4217
redis-cli HINCRBY hits:4217 page:84217 1
# (integer) 1
redis-cli OBJECT ENCODING hits:4217
# "listpack"`,
        blocks: [...clients(), ...keys(['user', 'cart', 'h:0', 'h:1'], ['h:0', 'h:1'])],
        rows: [
          cmd('hits:0 … hits:9999', 'about 100 fields each', 'live', 'listpack'),
          cmd('client B', 'GET user', 'live', 'never blocked'),
        ],
      },
    ],
  },
  takeaways: [
    'A big key is one key with very many elements or bytes; any command that touches all of it runs to the end on the main thread while other clients wait.',
    'Find big keys with redis-cli --bigkeys or --memkeys, which walk the keyspace with SCAN; read big values with HSCAN, SSCAN, ZSCAN rather than all at once.',
    'DEL frees a big value on the main thread, one element at a time; UNLINK removes the key at once and frees the value on a background thread.',
    'Only values that take more than 64 steps to free go to the thread; lazyfree-lazy-user-del makes DEL act like UNLINK, and three more settings cover expiry, eviction and overwrites (all no by default).',
    'Splitting a big key into many small ones keeps each one packed, cheap to read and cheap to delete.',
  ],
  further: [
    { label: 'UNLINK', href: 'https://redis.io/docs/latest/commands/unlink/' },
    { label: 'DEL (time complexity)', href: 'https://redis.io/docs/latest/commands/del/' },
    { label: 'redis-cli: scanning for big keys', href: 'https://redis.io/docs/latest/develop/tools/cli/' },
    { label: 'Lazy freeing (src/lazyfree.c)', href: 'https://github.com/redis/redis/blob/unstable/src/lazyfree.c' },
  ],
};

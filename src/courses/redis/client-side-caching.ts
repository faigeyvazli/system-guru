import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: the back floor is Redis's keyspace (tile 1 user:42:name, tile 2 user:43:name). The middle floor is the
 * server's tracking table: one block per tracked item, labelled client and key (A:42 = client A may hold
 * user:42:name); in broadcasting mode it holds one prefix instead. The two front floors are the local caches inside
 * app servers A and B. Clients A, B and C (C writes) stand behind Redis as pillars; in step 7, A's second connection
 * stands left of the table. An arrow from
 * a table item to a local copy is an invalidation message.
 */

const TABLE_Y = 3;
const CACHE_Y = 6;
const B_X = 2.6;

const clientA = (focus = false) => pillar('cA', 0.2, -1.9, 'client A', { kind: R.client, h: 1.3, focus });
const clientB = (focus = false) => pillar('cB', 1.6, -1.9, 'client B', { kind: R.client, h: 1.3, focus });
const clientC = (focus = false) => pillar('cC', 3.0, -1.9, 'client C', { kind: R.client, h: 1.3, focus });
const inv = (focus = false) => pillar('aInv', -1.5, TABLE_Y + 0.6, 'A · inv', { kind: R.client, h: 1.1, focus });

const v42 = (label: string, focus = false) => tup('v42', 1, R.value, label, { focus });
const v43 = (label: string, focus = false) => tup('v43', 2, R.value, label, { focus });

/** A tracked item in the invalidation table. */
const item = (id: 'tA' | 'tB', tile: number, kind: Block['kind'] = R.key, focus = false) =>
  tup(id, tile, kind, id === 'tA' ? 'A:42' : 'B:42', { y0: TABLE_Y, focus });
/** A local copy in client A's or B's own memory. */
const copyA = (label: string, kind: Block['kind'] = R.replica, focus = false) =>
  tup('lA', 1, kind, label, { y0: CACHE_Y, focus });
const copyB = (label: string, kind: Block['kind'] = R.replica, focus = false) =>
  tup('lB', 1, kind, label, { x0: B_X, y0: CACHE_Y, focus });

const reads = (from: string, to: string): Link => ({ id: `r-${from}-${to}`, from, to, kind: 'sees' });
const message = (from: string, to: string): Link => ({ id: `m-${from}-${to}`, from, to, kind: 'points' });

const r = (client: string, copy: string, server: string, state: InspectorRow['state'], label: string) =>
  row([client, copy, server], state, label);

export const lesson: Lesson = {
  slug: 'client-side-caching',
  module: 'app',
  title: 'Telling clients their copy is stale',
  summary:
    'Watch two app servers keep a key in their own memory, Redis note who read it, and one write send both a message to drop their copy; then the second-connection and broadcasting variants and their limits. This is client-side caching with CLIENT TRACKING.',
  minutes: 11,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Why one thread is fast enough', 'A key with a deadline'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 3, rows: 1, numbers: false, label: 'redis · keys' },
      { x: 0, y: TABLE_Y, cols: 4, rows: 1, numbers: false, label: 'tracking table' },
      { x: 0, y: CACHE_Y, cols: 2, rows: 1, numbers: false, label: 'A · memory' },
      { x: B_X, y: CACHE_Y, cols: 2, rows: 1, numbers: false, label: 'B · memory' },
    ],
    legend: legend(
      ['client', 'client'],
      ['value', 'value in Redis'],
      ['key', 'tracked'],
      ['replica', 'local copy'],
      ['gone', 'invalidated'],
    ),
    inspector: {
      title: 'Who holds user:42:name',
      hint: 'tracking counts from <code>INFO stats</code>; names and values are examples',
      columns: ['client', 'local copy', 'Redis knows'],
    },
    steps: [
      {
        title: 'A copy in the app',
        body: `<p>Client A, an app server, reads <code>user:42:name</code> and keeps the reply, "Ann", in its own memory. The next read needs no network round trip at all. This is <em>client-side caching</em>: a cache inside the application, in front of Redis.</p>
<p>The hard part is knowing when the copy is wrong. If another client changes the key, A keeps serving "Ann". A TTL on the local copy limits for how long, but A still cannot tell when it happened.</p>`,
        code: `redis-cli SET user:42:name Ann
redis-cli GET user:42:name
# "Ann"   ← client A keeps this reply in its own memory`,
        blocks: [clientA(true), clientB(), clientC(), v42('Ann'), copyA('Ann', R.replica, true)],
        links: [reads('cA', 'v42')],
        rows: [r('A', 'Ann', 'nothing', 'frozen', 'cached')],
      },
      {
        title: 'Tracking: Redis remembers readers',
        body: `<p>Since Redis 6, a connection can ask for help with <code>CLIENT TRACKING ON</code>. From then on, Redis notes every key the connection reads with a read-only command, by client ID. This is <em>tracking</em>, and it lasts as long as the connection does.</p>
<p>A uses RESP3, the newer protocol (<code>redis-cli -3</code>, or <code>HELLO 3</code>). RESP3 lets the server push a message on the same connection between two replies, which is how the warning will arrive.</p>`,
        code: `redis-cli -3          # one connection that speaks RESP3
127.0.0.1:6379> CLIENT TRACKING ON
OK
127.0.0.1:6379> GET user:42:name
"Ann"`,
        blocks: [clientA(true), clientB(), clientC(), v42('Ann'), item('tA', 1, R.key, true), copyA('Ann')],
        links: [reads('cA', 'v42')],
        rows: [r('A', 'Ann', 'A may have it', 'key', 'tracked')],
      },
      {
        title: 'One table for all clients',
        body: `<p>Client B turns tracking on and reads the same key. Redis keeps one global <em>invalidation table</em>: for each key, the IDs of the clients that may hold a copy. Now it lists A and B under <code>user:42:name</code>.</p>
<p>The table ignores database numbers, so a key named the same in database 2 and 3 counts as one. <code>INFO stats</code> shows its size: keys tracked, and items, the sum of clients over all keys.</p>`,
        code: `redis-cli INFO stats | grep tracking_total
# tracking_total_keys:1
# tracking_total_items:2
# tracking_total_prefixes:0`,
        blocks: [
          clientA(),
          clientB(true),
          clientC(),
          v42('Ann'),
          item('tA', 1),
          item('tB', 2, R.key, true),
          copyA('Ann'),
          copyB('Ann', R.replica, true),
        ],
        links: [reads('cB', 'v42')],
        rows: [r('A', 'Ann', 'A may have it', 'key', 'tracked'), r('B', 'Ann', 'B may have it', 'key', 'tracked')],
      },
      {
        title: 'A write sends invalidate',
        body: `<p>Client C runs <code>SET user:42:name Zoe</code>. Redis finds the key in the table and sends A and B an <em>invalidation message</em>: a push named <code>invalidate</code> with the key's name. Then it removes the key from the table. Expiry and eviction send the same message.</p>
<p>A and B drop their copies, and their next read goes to Redis. The message carries only the name, never the new value.</p>`,
        code: `redis-cli SET user:42:name Zoe     # client C
# client A's redis-cli prints, before its next reply:
# -> invalidate: 'user:42:name'`,
        ask: {
          kind: 'choose',
          prompt: 'Client C runs <code>SET user:42:name Zoe</code>. What does Redis send to A and B?',
          options: ['The new value, Zoe', 'The old and new values', "Only the key's name"],
          answer: 2,
          explain:
            'An invalidation message names the key and nothing else, so A and B drop their copies and read the new value from Redis when they next need it.',
        },
        blocks: [
          clientA(),
          clientB(),
          clientC(true),
          v42('Zoe', true),
          item('tA', 1, R.gone),
          item('tB', 2, R.gone),
          copyA('Ann', R.gone, true),
          copyB('Ann', R.gone, true),
        ],
        links: [message('tA', 'lA'), message('tB', 'lB')],
        rows: [
          r('A', 'dropped', 'nothing', 'dead', 'invalidated'),
          r('B', 'dropped', 'nothing', 'dead', 'invalidated'),
        ],
      },
      {
        title: 'Read again, tracked again',
        body: `<p>Redis sent one message per client and forgot them. A reads the key again, gets "Zoe", and is back in the table. B has not read it, so Redis neither tracks B nor sends it anything for later writes, which is right: B holds no copy.</p>
<p>A client that caches its own writes would get a message for each of them. <code>NOLOOP</code> stops messages about keys the same connection changed.</p>`,
        code: `127.0.0.1:6379> GET user:42:name     # client A
"Zoe"
redis-cli INFO stats | grep tracking_total_items
# tracking_total_items:1`,
        blocks: [
          clientA(true),
          clientB(),
          clientC(),
          v42('Zoe'),
          item('tA', 1, R.key, true),
          copyA('Zoe', R.replica, true),
        ],
        links: [reads('cA', 'v42')],
        rows: [r('A', 'Zoe', 'A may have it', 'key', 'tracked'), r('B', '—', 'nothing', 'unused', 'not cached')],
      },
      {
        title: 'Track only what you cache',
        body: `<p>By default Redis tracks every key a client reads, even ones it never caches. That costs server memory and sends useless messages. With <em>opt-in</em> mode, <code>OPTIN</code>, Redis tracks a read only when <code>CLIENT CACHING YES</code> comes right before it.</p>
<p>Here A caches <code>user:42:name</code> but reads <code>user:43:name</code> without keeping it, so only the first is tracked. <code>OPTOUT</code> is the reverse: track everything except reads after <code>CLIENT CACHING NO</code>.</p>`,
        code: `127.0.0.1:6379> CLIENT TRACKING OFF
127.0.0.1:6379> CLIENT TRACKING ON OPTIN
127.0.0.1:6379> CLIENT CACHING YES
127.0.0.1:6379> GET user:42:name     # tracked
127.0.0.1:6379> GET user:43:name     # not tracked`,
        blocks: [clientA(true), clientB(), clientC(), v42('Zoe'), v43('Max', true), item('tA', 1), copyA('Zoe')],
        links: [reads('cA', 'v43')],
        rows: [
          r('A', 'Zoe', 'A may have it', 'key', 'tracked'),
          row(['A', 'user:43:name, not kept', 'nothing'], 'unused', 'not tracked'),
        ],
      },
      {
        title: 'RESP2: a second connection',
        body: `<p>The older protocol, RESP2, cannot slip a push between two replies. So the client opens a second connection just for messages, subscribes it to the channel <code>__redis__:invalidate</code>, and turns tracking on in the data connection with <code>REDIRECT</code> and the second connection's ID.</p>
<p>Despite the channel, this is not a broadcast: only the connection named in <code>REDIRECT</code> gets the messages. Many pooled data connections can share one listener.</p>`,
        code: `# connection 1, for messages
127.0.0.1:6379> CLIENT ID
(integer) 8        ← for example
127.0.0.1:6379> SUBSCRIBE __redis__:invalidate
# connection 2, for data
127.0.0.1:6379> CLIENT TRACKING ON REDIRECT 8
127.0.0.1:6379> GET user:42:name`,
        blocks: [clientA(), inv(true), clientB(), clientC(), v42('Zoe'), item('tA', 1, R.key, true), copyA('Zoe')],
        links: [message('tA', 'aInv')],
        rows: [r('A', 'Zoe', 'A may have it, tell connection 8', 'key', 'redirected')],
      },
      {
        title: 'Broadcasting: no per-key memory',
        body: `<p>In <em>broadcasting mode</em>, <code>BCAST</code>, Redis remembers no keys at all. A client names key prefixes, and every write to any key starting with one of them sends it a message, whether or not it read that key.</p>
<p>A and B subscribe to <code>user:</code>. When C changes <code>user:43:name</code>, both get a message, though neither cached it. The trade: no table memory per key, more messages, and CPU that grows with the number of prefixes.</p>`,
        code: `127.0.0.1:6379> CLIENT TRACKING OFF
127.0.0.1:6379> CLIENT TRACKING ON BCAST PREFIX user:
redis-cli SET user:43:name Max     # client C
# -> invalidate: 'user:43:name'   ← to A and to B
redis-cli INFO stats | grep tracking_total_prefixes
# tracking_total_prefixes:1`,
        blocks: [
          clientA(),
          clientB(),
          clientC(true),
          v42('Zoe'),
          v43('Max', true),
          { ...tup('pfx', 2, R.key, 'user:', { y0: TABLE_Y, focus: true }), w: 1.5 },
          copyA('Zoe'),
          copyB('Zoe'),
        ],
        links: [message('pfx', 'lA'), message('pfx', 'lB')],
        rows: [r('A', 'Zoe', 'prefix user:', 'key', 'broadcast'), r('B', 'Zoe', 'prefix user:', 'key', 'broadcast')],
      },
      {
        title: 'Limits: table size, lost connections',
        body: `<p>The default table holds at most 1,000,000 keys (<code>tracking-table-max-keys</code>; 0 means no limit). Past that, Redis picks tracked keys at random and sends invalidations as if they had changed, to free the memory.</p>
<p>Messages travel on a connection, so a client that loses it may have missed some. It must then empty its whole local cache. The client libraries that support this feature, such as redis-py 5.1 and later, do so.</p>`,
        code: `redis-cli CONFIG GET tracking-table-max-keys
# 1) "tracking-table-max-keys"
# 2) "1000000"`,
        ask: {
          kind: 'pick',
          prompt:
            "Client A's connection to Redis drops for a few seconds. Click the block A must drop when it reconnects.",
          answer: 'lA',
          explain:
            'Invalidation messages travel on the connection, so A may have missed some while it was down and cannot tell which copy is stale; it empties its whole local cache.',
        },
        blocks: [clientA(true), clientB(), clientC(), v42('Zoe'), v43('Max'), copyA('Zoe', R.gone, true), copyB('Zoe')],
        rows: [
          r('A', 'flushed after a disconnect', 'nothing', 'dead', 'reconnecting'),
          r('B', 'Zoe', 'its own entries', 'key', 'tracked'),
        ],
      },
    ],
  },
  takeaways: [
    "Client-side caching keeps hot values in the application's memory; CLIENT TRACKING lets Redis tell it when a copy goes stale.",
    'In the default mode Redis remembers, per key, the clients that read it, sends each one invalidation message on the next change, and then forgets them until they read again.',
    'RESP3 carries invalidation messages on the same connection; RESP2 needs a second connection subscribed to __redis__:invalidate and REDIRECT.',
    'OPTIN tracks only reads after CLIENT CACHING YES; BCAST with PREFIX tracks no keys at all and messages every client on a matching prefix.',
    'The table is capped by tracking-table-max-keys (1,000,000 by default), and a client that loses its connection must flush its whole local cache.',
  ],
  further: [
    {
      label: 'Client-side caching reference',
      href: 'https://redis.io/docs/latest/develop/reference/client-side-caching/',
    },
    { label: 'CLIENT TRACKING', href: 'https://redis.io/docs/latest/commands/client-tracking/' },
    {
      label: 'Client-side caching introduction',
      href: 'https://redis.io/docs/latest/develop/clients/client-side-caching/',
    },
    { label: 'tracking.c', href: 'https://github.com/redis/redis/blob/unstable/src/tracking.c' },
  ],
};

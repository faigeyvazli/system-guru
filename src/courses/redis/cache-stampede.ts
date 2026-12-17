import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: the back floor is Redis, one tile per key: product:7 (tile 1), the lock key (tile 2) and a stale copy
 * (tile 3). The front floor is the database, one tile per query that is running; a query is labelled with the
 * letter of the app server that sent it. App servers A to D stand behind Redis as pillars; a dashed arrow runs from
 * an app to the key it reads. In the last step the Redis tiles hold four product keys, labelled with their TTL.
 */

const DB_Y = 3;
type App = 'A' | 'B' | 'C' | 'D';
const APP_X = { A: 0.2, B: 1.4, C: 2.6, D: 3.8 } as const;

const app = (a: App, focus = false): Block =>
  pillar(`app${a}`, APP_X[a], -1.9, `app ${a}`, { kind: R.client, h: 1.3, focus });
const apps = (focus: App[] = []) => (['A', 'B', 'C', 'D'] as const).map((a) => app(a, focus.includes(a)));

/** product:7 in Redis. */
const cached = (kind: Block['kind'] = R.ttl, focus = false) => tup('val', 1, kind, 'p:7', { focus });
/** lock:product:7 in Redis. */
const lock = (focus = false) => tup('lock', 2, R.key, 'lock', { focus });
/** product:7:stale in Redis. */
const stale = (focus = false) => tup('stale', 3, R.other, 'old', { focus });
/** A query from app `a` running on the database, on tile `t`. */
const query = (a: App, t: number, focus = false) => tup(`q${a}`, t, R.pending, a, { y0: DB_Y, focus });

const reads = (a: App, key: string): Link => ({ id: `r-${a}-${key}`, from: `app${a}`, to: key, kind: 'sees' });

const VALUE = '{"name":"lamp",…}';
const hit = (a: App, key = 'product:7'): InspectorRow => row([`app ${a}`, `GET ${key}`, VALUE], 'live', 'hit');
const miss = (a: App): InspectorRow => row([`app ${a}`, 'GET product:7', '(nil)'], 'warning', 'miss');
const sql = (a: App): InspectorRow => row([`app ${a}`, 'SELECT … WHERE id = 7', 'running'], 'new', 'database');

export const lesson: Lesson = {
  slug: 'cache-stampede',
  module: 'app',
  title: 'A thousand requests miss the cache at once',
  summary:
    'Watch a popular cached key expire while thousands of requests read it, see every one of them query the database at the same moment, then four ways to stop it: a lock, a stale copy, an early refresh and random TTLs. This is a cache stampede.',
  minutes: 10,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['A key with a deadline', 'A lock that expires on its own'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 4, rows: 1, numbers: false, label: 'redis · keys' },
      { x: 0, y: DB_Y, cols: 5, rows: 1, numbers: false, label: 'database · queries' },
    ],
    legend: legend(
      ['client', 'app server'],
      ['ttl', 'cached, has a TTL'],
      ['gone', 'expired'],
      ['key', 'lock'],
      ['other', 'stale copy'],
      ['pending', 'database query'],
    ),
    inspector: {
      title: 'Requests for product 7',
      hint: 'one row per app server; each stands for hundreds of requests',
      columns: ['who', 'command', 'reply'],
    },
    steps: [
      {
        title: 'Read the cache first',
        body: `<p>An online shop shows product 7 on its home page. Its app servers use <em>cache-aside</em>: each request first asks Redis for <code>product:7</code>. Only when the key is missing does the app read the database, and then it writes the result back to Redis with a TTL of 60 seconds.</p>
<p>Right now the key is there. App A gets the product from memory, and the database does no work for this request.</p>`,
        code: `redis-cli SET product:7 '{"name":"lamp","price":30}' EX 60
redis-cli GET product:7
# "{\\"name\\":\\"lamp\\",\\"price\\":30}"
redis-cli TTL product:7
# (integer) 60, a little less by the time you run it`,
        blocks: [...apps(['A']), cached(R.ttl, true)],
        links: [reads('A', 'val')],
        rows: [hit('A')],
      },
      {
        title: 'A miss reads the database',
        body: `<p>Sixty seconds later Redis deletes the key. App B asks for it and gets <code>(nil)</code>: a <em>cache miss</em>. B runs the SQL query itself. Say the query takes 200 ms.</p>
<p>When the rows come back, B writes the product into Redis again with a fresh 60-second TTL, and the next request is a hit. With a few requests a second, this is all a miss costs: one query, once a minute.</p>`,
        code: `redis-cli GET product:7
# (nil)
# app B queries the database, then writes the result back:
redis-cli SET product:7 '{"name":"lamp","price":30}' EX 60`,
        blocks: [...apps(['B']), query('B', 1, true)],
        rows: [miss('B'), sql('B')],
      },
      {
        title: 'A hot key expires',
        body: `<p>Product 7 is on the home page, so it is a <em>hot key</em>: one that a large share of all requests read. Say 5,000 requests a second ask for it.</p>
<p>The copy B wrote has now reached its deadline too. Until someone writes it back, every request misses. If rebuilding takes 200 ms, about 1,000 requests arrive in that window (5,000 × 0.2), and all of them get <code>(nil)</code>. The four app servers here stand for those 1,000 requests.</p>`,
        code: `redis-cli GET product:7
# (nil)  for every request in the next 200 ms
redis-cli INFO stats | grep keyspace_misses
# the miss counter jumps by about 1,000`,
        blocks: [...apps(['A', 'B', 'C', 'D']), cached(R.gone, true)],
        links: [reads('A', 'val'), reads('B', 'val'), reads('C', 'val'), reads('D', 'val')],
        rows: [miss('A'), miss('B'), miss('C'), miss('D')],
      },
      {
        title: 'Every miss queries the database',
        body: `<p>Each of those requests runs the same cache-aside code: miss, query, write back. So the database receives about 1,000 copies of the same query at once. It slows down, each query takes longer than 200 ms, the window stays open longer, and even more requests miss.</p>
<p>This is a <em>cache stampede</em>, also called a thundering herd. In the end Redis receives 1,000 <code>SET</code> commands that all write the same value.</p>`,
        code: `# every app server, at the same moment:
redis-cli GET product:7
# (nil)
# SELECT … FROM products WHERE id = 7;   ← sent about 1,000 times
redis-cli SET product:7 '{"name":"lamp","price":30}' EX 60`,
        blocks: [...apps(), query('A', 1, true), query('B', 2, true), query('C', 3, true), query('D', 4, true)],
        rows: [sql('A'), sql('B'), sql('C'), sql('D')],
      },
      {
        title: 'One rebuilder takes a lock',
        body: `<p>The first fix lets only one request rebuild. On a miss, the app tries to create a lock key with <code>SET … NX PX 5000</code>. <code>NX</code> means "only if the key does not exist", and <code>PX 5000</code> gives the lock a 5-second deadline.</p>
<p>Redis runs one command at a time, so exactly one <code>SET NX</code> wins and replies <code>OK</code>; every other one gets <code>(nil)</code>. If the winner crashes, the deadline frees the lock without anyone's help.</p>`,
        code: `redis-cli SET lock:product:7 a1f3 NX PX 5000
# OK      ← app A: it rebuilds
redis-cli SET lock:product:7 b7c2 NX PX 5000
# (nil)   ← app B: someone else is already rebuilding`,
        ask: {
          kind: 'choose',
          prompt:
            'Apps A and B miss at the same moment, and both send <code>SET lock:product:7 … NX PX 5000</code>. <code>NX</code> means only if the key does not exist. What do they get?',
          options: [
            'Both get <code>OK</code>',
            'One <code>OK</code>, one <code>(nil)</code>',
            "B waits until A's lock is gone",
          ],
          answer: 1,
          explain:
            'Redis runs one command at a time, so the first <code>SET NX</code> creates the lock and the second finds the key already there and replies <code>(nil)</code> at once.',
        },
        blocks: [...apps(['A']), lock(true), query('A', 1, true)],
        links: [reads('A', 'lock')],
        rows: [
          row(['app A', 'SET lock:product:7 a1f3 NX PX 5000', 'OK'], 'key', 'got the lock'),
          row(['app B', 'SET lock:product:7 b7c2 NX PX 5000', '(nil)'], 'warning', 'lost'),
          sql('A'),
        ],
      },
      {
        title: 'The others serve a stale copy',
        body: `<p>Requests that lost the race still need an answer. They can sleep, say 50 ms, and read again. Or the app keeps a <em>stale copy</em>: every rebuild also writes <code>product:7:stale</code> with a much longer TTL, here 10 minutes, and losers return that slightly old value at once.</p>
<p>When A's query is done, it writes <code>product:7</code> again and deletes its lock, but only if the lock still holds A's token. The lock lesson shows how.</p>`,
        code: `redis-cli GET product:7:stale
# the copy from the last rebuild, a few minutes old at most
# app A, when its query is done:
redis-cli SET product:7 '{"name":"lamp","price":29}' EX 60
redis-cli SET product:7:stale '{"name":"lamp","price":29}' EX 600`,
        blocks: [...apps(['B', 'C', 'D']), lock(), stale(true), query('A', 1)],
        links: [reads('B', 'stale'), reads('C', 'stale'), reads('D', 'stale')],
        rows: [sql('A'), hit('B', 'product:7:stale'), hit('C', 'product:7:stale'), hit('D', 'product:7:stale')],
      },
      {
        title: 'Refresh before the deadline',
        body: `<p>Another fix avoids the miss altogether. On every hit the app also reads the time left with <code>PTTL</code>. Each request then draws a random number and decides whether to rebuild now. The closer the deadline, and the longer a rebuild takes, the more likely a request says yes.</p>
<p>Usually one request refreshes shortly before expiry, so the key never disappears. This is <em>probabilistic early expiration</em>, from a 2015 paper by Vattani, Chierichetti and Lowenstein.</p>`,
        code: `redis-cli PTTL product:7
# (integer) 180   ← milliseconds left, for example
# app A drew "refresh": it queries the database, then
redis-cli SET product:7 '{"name":"lamp","price":29}' EX 60`,
        blocks: [...apps(['A']), cached(R.ttl, true), query('A', 1, true)],
        links: [reads('B', 'val'), reads('C', 'val'), reads('D', 'val')],
        rows: [row(['app A', 'PTTL product:7', '180'], 'live', 'refreshes'), sql('A'), hit('B'), hit('C'), hit('D')],
      },
      {
        title: 'Random TTLs spread the deadlines',
        body: `<p>A stampede can also hit many keys at once. Say a job warms 10,000 product keys at 09:00, all with <code>EX 3600</code>. At 10:00 they all expire together, and every product page misses in the same second.</p>
<p>The fix is <em>jitter</em>: add a random part to each TTL, for example 3,600 seconds plus 0 to 300. The deadlines then spread over 5 minutes, so the database sees a steady trickle of rebuilds instead of one spike.</p>`,
        code: `redis-cli SET product:7 '{"name":"lamp","price":29}' EX $((3600 + RANDOM % 300))
redis-cli SET product:8 '{"name":"desk","price":120}' EX $((3600 + RANDOM % 300))
redis-cli TTL product:8
# (integer) 3712   ← for example`,
        ask: {
          kind: 'choose',
          prompt:
            'A job warms 10,000 product keys at 09:00, each with <code>SET … EX 3600</code>. When do they start to miss?',
          options: [
            'All in the same second, at 10:00',
            'Spread over the hour after 09:00',
            'Never, Redis renews them on read',
          ],
          answer: 0,
          explain:
            'Every key got the same 3,600-second deadline at the same moment, so they all expire at 10:00 together, and a plain <code>GET</code> never extends a TTL.',
        },
        blocks: [
          ...apps(),
          tup('val', 1, R.ttl, '3655', { focus: true }),
          tup('k8', 2, R.ttl, '3712', { focus: true }),
          tup('k9', 3, R.ttl, '3604', { focus: true }),
          tup('k10', 4, R.ttl, '3841', { focus: true }),
        ],
        rows: [
          row(['—', 'TTL product:7', '3655'], 'expiring', 'has a TTL'),
          row(['—', 'TTL product:8', '3712'], 'expiring', 'has a TTL'),
          row(['—', 'TTL product:9', '3604'], 'expiring', 'has a TTL'),
          row(['—', 'TTL product:10', '3841'], 'expiring', 'has a TTL'),
        ],
      },
    ],
  },
  takeaways: [
    'Cache-aside reads Redis first and, on a miss, reads the database and writes the result back with a TTL.',
    'When a hot key expires, every request in the rebuild window misses and queries the database: a cache stampede.',
    'A lock made with SET key token NX PX lets one request rebuild; the deadline frees it if that request dies.',
    'Requests that lose the lock can wait and retry, or serve a stale copy kept under a second key with a longer TTL.',
    'Early probabilistic refresh keeps a hot key from ever disappearing, and random TTLs keep many keys from expiring in the same second.',
  ],
  further: [
    { label: 'SET (NX, PX, EX)', href: 'https://redis.io/docs/latest/commands/set/' },
    { label: 'PTTL', href: 'https://redis.io/docs/latest/commands/pttl/' },
    {
      label: 'Optimal Probabilistic Cache Stampede Prevention (VLDB 2015)',
      href: 'https://www.vldb.org/pvldb/vol8/p886-vattani.pdf',
    },
    {
      label: 'Distributed locks with Redis',
      href: 'https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/',
    },
  ],
};

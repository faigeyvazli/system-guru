import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: the front floor is the Pub/Sub channel `orders`; a message stands on it only while Redis delivers it.
 * The back floor is the stream `orders:stream`, one tile per entry, in the order they were added; an entry is
 * labelled with its order number (tile 1 = order 41). App servers app 1 and app 2 stand behind the stream as
 * pillars; the shop, which publishes, stands left of the channel. A solid arrow is a delivery, a dashed arrow a read.
 * Entry colours: new (in the stream, not delivered to the group), pending (delivered, no XACK yet), acked, trimmed.
 */

const CH_Y = 3;
const CH_X = 1;

const shop = (focus = false) => pillar('shop', -0.7, CH_Y + 0.1, 'shop', { kind: R.client, h: 1.2, focus });
const app = (n: 1 | 2, kind: Block['kind'] = R.client, focus = false) =>
  pillar(`app${n}`, n === 1 ? 0.8 : 2.8, -1.9, `app ${n}`, { kind, h: 1.3, focus });

/** A Pub/Sub message on the channel floor. */
const msg = (order: number, kind: Block['kind'] = R.value, focus = false) =>
  tup(`m${order}`, 1, kind, String(order), { x0: CH_X, y0: CH_Y, focus });

type State = 'new' | 'pending' | 'acked' | 'trimmed';
const KIND = { new: R.value, pending: R.pending, acked: R.other, trimmed: R.gone } as const;
/** Stream entry for order `order` (41 on tile 1). */
const entry = (order: number, state: State = 'new', focus = false) =>
  tup(`e${order}`, order - 40, KIND[state], String(order), { focus });
const entries = (states: Record<number, State>, focus: number[] = []): Block[] =>
  Object.entries(states).map(([o, s]) => entry(Number(o), s, focus.includes(Number(o))));

const delivers = (from: string, to: string): Link => ({ id: `d-${from}-${to}`, from, to, kind: 'points' });
const reads = (from: string, to: string): Link => ({ id: `r-${from}-${to}`, from, to, kind: 'sees' });

const ID = (order: number) => `17343396000${String(order - 41).padStart(2, '0')}-0`;
const PILL: Record<State, [InspectorRow['state'], string]> = {
  new: ['live', 'not delivered'],
  pending: ['new', 'pending'],
  acked: ['neutral', 'acked'],
  trimmed: ['dead', 'trimmed'],
};
const e = (order: number, state: State, to = '—') =>
  row([`${order} · ${ID(order)}`, 'orders:stream', to], ...PILL[state]);

export const lesson: Lesson = {
  slug: 'pubsub-vs-streams',
  module: 'app',
  title: 'Pub/Sub forgets, a stream remembers',
  summary:
    "Watch a shop announce orders on a Pub/Sub channel and lose one when a listener restarts, then send the same orders into a stream that keeps them, splits them between workers and hands a crashed worker's orders to another. This is Pub/Sub versus Streams and consumer groups.",
  minutes: 12,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Why one thread is fast enough'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 6, rows: 1, numbers: false, label: 'stream orders:stream' },
      { x: CH_X, y: CH_Y, cols: 4, rows: 1, numbers: false, label: 'channel orders' },
    ],
    legend: legend(
      ['client', 'app'],
      ['value', 'message'],
      ['pending', 'pending, no XACK'],
      ['other', 'acked'],
      ['gone', 'lost or trimmed'],
    ),
    inspector: {
      title: 'Orders',
      hint: 'stream IDs are examples; yours come from your clock',
      columns: ['order', 'stored in', 'delivered to'],
    },
    steps: [
      {
        title: 'PUBLISH reaches every listener',
        body: `<p>A shop announces each new order. App 1 and app 2 each run <code>SUBSCRIBE orders</code>, and the shop runs <code>PUBLISH orders 41</code>. In <em>Pub/Sub</em>, Redis pushes the message at once to every connection subscribed to that channel.</p>
<p><code>PUBLISH</code> replies with the number of subscribers that got it, here 2. Both apps receive order 41; Pub/Sub has no way to split messages between listeners.</p>`,
        code: `redis-cli SUBSCRIBE orders          # in two terminals: app 1 and app 2
redis-cli PUBLISH orders 41
# (integer) 2
# each subscriber prints: "message" "orders" "41"`,
        blocks: [shop(true), app(1), app(2), msg(41, R.value, true)],
        links: [delivers('m41', 'app1'), delivers('m41', 'app2')],
        rows: [row(['41', 'nowhere', 'app 1, app 2'], 'live', 'delivered')],
      },
      {
        title: 'Nothing is kept',
        body: `<p>Once Redis has written the message to each subscriber's connection, it keeps nothing. A channel is not a key: there is no list of past messages to read and nothing to save to disk.</p>
<p>The Redis docs call this <em>at-most-once</em> delivery: each subscriber gets a message once or not at all, and Redis never sends it again. If a subscriber crashes while handling order 41, order 41 is gone for it.</p>`,
        code: `redis-cli EXISTS orders
# (integer) 0   ← a channel is not a key
redis-cli PUBSUB NUMSUB orders
# 1) "orders"
# 2) (integer) 2`,
        blocks: [shop(), app(1), app(2), msg(41, R.gone, true)],
        rows: [row(['41', 'nowhere', 'app 1, app 2'], 'dead', 'forgotten')],
      },
      {
        title: 'Away means missed',
        body: `<p>App 2 restarts for a deploy. While it is away, the shop publishes order 42. <code>PUBLISH</code> replies 1: only app 1 got it. When app 2 subscribes again it receives new messages only; order 42 is lost for it.</p>
<p>A slow subscriber can lose messages too. Redis buffers what it cannot send yet, its <em>output buffer</em>, and by default disconnects a subscriber whose buffer passes 32 MB, or stays above 8 MB for 60 seconds.</p>`,
        code: `redis-cli PUBLISH orders 42
# (integer) 1
redis-cli CONFIG GET client-output-buffer-limit
# … pubsub 33554432 8388608 60`,
        blocks: [shop(true), app(1), app(2, R.gone, true), msg(42, R.value, true)],
        links: [delivers('m42', 'app1')],
        rows: [
          row(['41', 'nowhere', 'app 1, app 2'], 'dead', 'forgotten'),
          row(['42', 'nowhere', 'app 1'], 'warning', 'app 2 missed it'),
        ],
      },
      {
        title: 'A stream keeps every entry',
        body: `<p>A stream is a key that holds an append-only log. The shop now runs <code>XADD</code> for each order. Redis appends the entry and replies with its <em>entry ID</em>: the time in milliseconds, a dash, and a sequence number for entries in the same millisecond.</p>
<p>IDs only grow, so they also give the order. The entries stay in memory, and on disk if persistence is on, until someone deletes or trims them, whether or not anyone has read them.</p>`,
        code: `redis-cli XADD orders:stream '*' order 41
# "1734339600000-0"   ← for example
redis-cli XADD orders:stream '*' order 42
redis-cli XLEN orders:stream
# (integer) 4   ← after orders 43 and 44 too`,
        blocks: [shop(true), app(1), app(2), ...entries({ 41: 'new', 42: 'new', 43: 'new', 44: 'new' }, [44])],
        rows: [e(41, 'new'), e(42, 'new'), e(43, 'new'), e(44, 'new')],
      },
      {
        title: 'Read on from the last ID',
        body: `<p>Reading a stream changes nothing in it. Each reader remembers the last ID it handled and asks for what came after. App 2 was away after order 41, so it runs <code>XREAD</code> with 41's ID and gets 42, 43 and 44.</p>
<p>That is the same idea as a Kafka consumer's offset (see "A topic is a set of append-only files"). With <code>BLOCK</code>, <code>XREAD</code> also waits for entries that do not exist yet.</p>`,
        code: `redis-cli XREAD COUNT 10 STREAMS orders:stream 1734339600000-0
# returns orders 42, 43 and 44, with their IDs
redis-cli XREAD BLOCK 5000 STREAMS orders:stream '$'
# waits up to 5 s for the next new entry`,
        ask: {
          kind: 'pick',
          prompt:
            "App 2 handled order 41 and then restarted. It runs <code>XREAD</code> with order 41's ID. Click the first entry it gets.",
          answer: 'e42',
          explain:
            '<code>XREAD</code> returns only entries with an ID greater than the one given, so passing the last ID you handled means: start just after it.',
        },
        blocks: [
          shop(),
          app(1),
          app(2, R.client, true),
          ...entries({ 41: 'new', 42: 'new', 43: 'new', 44: 'new' }, [42, 43, 44]),
        ],
        links: [reads('app2', 'e42'), reads('app2', 'e43'), reads('app2', 'e44')],
        rows: [e(41, 'new', 'app 2, earlier'), e(42, 'new', 'app 2'), e(43, 'new', 'app 2'), e(44, 'new', 'app 2')],
      },
      {
        title: 'A consumer group splits work',
        body: `<p>Billing wants each order handled once, by whichever worker is free. It creates a <em>consumer group</em>, <code>billing</code>, that reads the stream from the start. Each worker reads with <code>XREADGROUP</code> and its own name, and <code>&gt;</code> asks for entries no one in the group has received.</p>
<p>App 1 gets orders 41 and 42; app 2 gets 43 and 44. Kafka's groups do the same with partitions (see "Sharing a topic between consumers").</p>`,
        code: `redis-cli XGROUP CREATE orders:stream billing 0
redis-cli XREADGROUP GROUP billing app1 COUNT 2 STREAMS orders:stream '>'
# orders 41 and 42
redis-cli XREADGROUP GROUP billing app2 COUNT 2 STREAMS orders:stream '>'
# orders 43 and 44`,
        blocks: [
          shop(),
          app(1, R.client, true),
          app(2, R.client, true),
          ...entries({ 41: 'pending', 42: 'pending', 43: 'pending', 44: 'pending' }, [41, 42, 43, 44]),
        ],
        links: [delivers('e41', 'app1'), delivers('e42', 'app1'), delivers('e43', 'app2'), delivers('e44', 'app2')],
        rows: [
          e(41, 'pending', 'app 1'),
          e(42, 'pending', 'app 1'),
          e(43, 'pending', 'app 2'),
          e(44, 'pending', 'app 2'),
        ],
      },
      {
        title: 'Pending until XACK',
        body: `<p>For each delivered entry, the group records the ID, the worker, when it was delivered and how many times. This record is the <em>pending entries list</em>, or PEL. An entry leaves it only when the worker confirms with <code>XACK</code>.</p>
<p>App 1 has charged orders 41 and 42 and acknowledges both. The entries stay in the stream, since other groups may still need them; they are just no longer pending for <code>billing</code>.</p>`,
        code: `redis-cli XACK orders:stream billing 1734339600000-0 1734339600001-0
# (integer) 2
redis-cli XPENDING orders:stream billing
# 1) (integer) 2   ← pending: orders 43 and 44
# 2) and 3): the smallest and largest pending ID
# 4) 1) 1) "app2"
#       2) "2"`,
        blocks: [
          shop(),
          app(1, R.client, true),
          app(2),
          ...entries({ 41: 'acked', 42: 'acked', 43: 'pending', 44: 'pending' }, [41, 42]),
        ],
        links: [delivers('e43', 'app2'), delivers('e44', 'app2')],
        rows: [e(41, 'acked', 'app 1'), e(42, 'acked', 'app 1'), e(43, 'pending', 'app 2'), e(44, 'pending', 'app 2')],
      },
      {
        title: 'Claim what a crash left',
        body: `<p>App 2 crashes before acknowledging 43 and 44. They stay pending, and <code>XPENDING</code> shows how long each has been idle. App 1 runs <code>XAUTOCLAIM</code>, which <em>claims</em> entries idle for at least 60,000 ms: they become app 1's, and their delivery count goes to 2. Since Redis 8.4, <code>XREADGROUP … CLAIM</code> does this while reading.</p>
<p>So an entry can be handled twice, at least once in total. Make handling safe to repeat.</p>`,
        code: `redis-cli XPENDING orders:stream billing - + 10
# each: ID, owner "app2", idle ms, deliveries 1
redis-cli XAUTOCLAIM orders:stream billing app1 60000 0-0
# 1) "0-0"   2) orders 43 and 44   3) (empty array)`,
        blocks: [
          shop(),
          app(1, R.client, true),
          app(2, R.gone, true),
          ...entries({ 41: 'acked', 42: 'acked', 43: 'pending', 44: 'pending' }, [43, 44]),
        ],
        links: [delivers('e43', 'app1'), delivers('e44', 'app1')],
        rows: [
          e(41, 'acked', 'app 1'),
          e(42, 'acked', 'app 1'),
          e(43, 'pending', 'app 1, 2nd delivery'),
          e(44, 'pending', 'app 1, 2nd delivery'),
        ],
      },
      {
        title: 'Trimming keeps memory bounded',
        body: `<p>A stream grows until something removes entries. <em>Trimming</em> does: <code>XADD … MAXLEN</code> drops the oldest entries past a length. Real apps write <code>MAXLEN ~ 100000</code>, where <code>~</code> lets Redis drop only whole internal nodes and keep a few extra. App 1 has acknowledged 43 and 44; an exact <code>MAXLEN 3</code> now drops 41 and 42.</p>
<p>By default trimming ignores groups, so a pending entry can go too. Since Redis 8.2, <code>ACKED</code> trims only entries every group has acknowledged.</p>`,
        code: `redis-cli XADD orders:stream MAXLEN 3 '*' order 45
redis-cli XLEN orders:stream
# (integer) 3   ← orders 43, 44 and 45
redis-cli XADD orders:stream MAXLEN '~' 100000 '*' order 46`,
        ask: {
          kind: 'choose',
          prompt:
            'Say order 41 were still pending in <code>billing</code>. Can <code>XADD … MAXLEN 3</code>, with no other option, trim it?',
          options: [
            'No, pending entries are always kept',
            'Yes, trimming ignores consumer groups',
            'Only once it has been idle 60 s',
          ],
          answer: 1,
          explain:
            'By default trimming counts entries, not acknowledgements, so a pending entry can be dropped; since Redis 8.2 the <code>ACKED</code> option keeps entries some group has not acknowledged.',
        },
        blocks: [
          shop(true),
          app(1),
          app(2),
          ...entries({ 41: 'trimmed', 42: 'trimmed', 43: 'acked', 44: 'acked', 45: 'new' }, [41, 42, 45]),
        ],
        rows: [e(41, 'trimmed'), e(42, 'trimmed'), e(43, 'acked', 'app 1'), e(44, 'acked', 'app 1'), e(45, 'new')],
      },
    ],
  },
  takeaways: [
    'Pub/Sub pushes each message to the clients subscribed at that moment and keeps nothing: delivery is at most once.',
    'A subscriber that is disconnected, or too slow for its output buffer limit, loses messages for good.',
    'A stream is a key holding an append-only log; XADD gives each entry an ID made of milliseconds and a sequence number, and reading changes nothing.',
    "A consumer group gives each entry to one worker and keeps it in the pending entries list until XACK; XAUTOCLAIM hands a dead worker's entries to another, so delivery is at least once.",
    'Streams grow until trimmed with MAXLEN or MINID; by default trimming ignores groups, and since Redis 8.2 ACKED keeps entries some group has not acknowledged.',
  ],
  further: [
    { label: 'Redis Pub/Sub', href: 'https://redis.io/docs/latest/develop/pubsub/' },
    { label: 'Redis Streams', href: 'https://redis.io/docs/latest/develop/data-types/streams/' },
    { label: 'XREADGROUP', href: 'https://redis.io/docs/latest/commands/xreadgroup/' },
    { label: 'XAUTOCLAIM', href: 'https://redis.io/docs/latest/commands/xautoclaim/' },
  ],
};

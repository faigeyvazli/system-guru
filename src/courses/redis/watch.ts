import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: at the back, client A's transaction queue; in front, the keys: stock:42 and, in step 8, hold:42 with a
 * time to live. Client A stands left, client B right, behind the floors. A dashed arrow from A to a key means A
 * reads or watches it; a solid arrow from a client to a key means it writes; a solid arrow from a queued command
 * to A means A's connection holds it. Values are examples.
 */

const KEYS_Y = 0;
const KEYS_X = 4;

const clientA = (focus = false): Block => pillar('cA', 0.4, -1.9, 'client A', { kind: R.client, h: 1.3, focus });
const clientB = (focus = false): Block => pillar('cB', 5.8, -1.9, 'client B', { kind: R.client, h: 1.3, focus });
const clients = (focus: ('A' | 'B')[] = []) => [clientA(focus.includes('A')), clientB(focus.includes('B'))];

const stock = (value: string, focus = false): Block =>
  tup('stock', 1, R.value, value, { y0: KEYS_Y, x0: KEYS_X, focus });

/** A command in A's queue. */
const q = (id: string, tile: number, label: string, kind: Block['kind'], focus = false): Block =>
  tup(id, tile, kind, label, { focus });

const reads = (who: 'A' | 'B', key = 'stock'): Link => ({
  id: `r-${who}-${key}`,
  from: `c${who}`,
  to: key,
  kind: 'sees',
});
const writes = (who: 'A' | 'B', key = 'stock'): Link => ({
  id: `w-${who}-${key}`,
  from: `c${who}`,
  to: key,
  kind: 'points',
});
const held = (id: string): Link => ({ id: `h-${id}`, from: id, to: 'cA', kind: 'points' });

const cmd = (who: string, text: string, reply: string, state: InspectorRow['state'], pill: string) =>
  row([who, text, reply], state, pill);

export const lesson: Lesson = {
  slug: 'watch',
  module: 'atomic',
  title: 'Change it only if nobody else did',
  summary:
    'Watch two clients sell the same item and lose one sale, then see WATCH make the second write fail instead, so the client can retry with fresh data. This is optimistic locking with WATCH and EXEC.',
  minutes: 9,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Many commands, no one in between'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 3, rows: 1, label: "A's queue" },
      { x: KEYS_X, y: KEYS_Y, cols: 2, rows: 1, label: 'keys', colLabels: ['stock', 'hold'] },
    ],
    legend: legend(
      ['client', 'client'],
      ['pending', 'queued'],
      ['value', 'value, or ran'],
      ['ttl', 'has a TTL'],
      ['gone', 'expired or not run'],
    ),
    inspector: {
      title: 'Commands and replies',
      hint: 'in the order Redis ran them; replies as <code>redis-cli</code> prints them',
      columns: ['client', 'command', 'reply'],
    },
    steps: [
      {
        title: 'Two clients read one value',
        body: `<p>The shop has 10 of item 42 in <code>stock:42</code>. Clients A and B each sell one at the same moment. Each does what a lot of app code does: read the value with <code>GET</code>, subtract one in the app, and write the result back with <code>SET</code>.</p>
<p>Both <code>GET</code>s run before either <code>SET</code>, so both clients read <code>"10"</code>. Each command is safe on its own. The trouble is the gap between the read and the write.</p>`,
        code: `redis-cli SET stock:42 10
# window A and window B, each in redis-cli
GET stock:42
# "10"`,
        blocks: [...clients(['A', 'B']), stock('10', true)],
        links: [reads('A'), reads('B')],
        rows: [cmd('A', 'GET stock:42', '"10"', 'live', 'ran'), cmd('B', 'GET stock:42', '"10"', 'live', 'ran')],
      },
      {
        title: 'One sale is lost',
        body: `<p>A writes 9. Then B writes 9. Two items were sold, but <code>stock:42</code> says 9 instead of 8. B's write replaced A's, and neither client noticed. This is a <em>lost update</em>.</p>
<p>Wrapping the <code>SET</code> in <code>MULTI</code> and <code>EXEC</code> does not help. The transaction runs the queued <code>SET stock:42 9</code> exactly as written, and that 9 came from a read made before the other client wrote.</p>`,
        code: `# window A
SET stock:42 9
# window B
SET stock:42 9
# both reply OK; after two sales stock:42 is "9"`,
        blocks: [...clients(['A', 'B']), stock('9', true)],
        links: [writes('A'), writes('B')],
        rows: [
          cmd('A', 'GET stock:42', '"10"', 'live', 'ran'),
          cmd('B', 'GET stock:42', '"10"', 'live', 'ran'),
          cmd('A', 'SET stock:42 9', 'OK', 'live', 'ran'),
          cmd('B', 'SET stock:42 9', 'OK', 'warning', 'lost A’s sale'),
        ],
      },
      {
        title: 'WATCH marks the key',
        body: `<p>A starts again with <code>stock:42</code> back at 10, and first sends <code>WATCH stock:42</code>. <em>WATCH</em> asks Redis to remember this key for A's connection and to notice if anything writes to it before A's next <code>EXEC</code>.</p>
<p>Then A reads the value: <code>"10"</code>. WATCH locks nothing. B can still read and write <code>stock:42</code> as before; Redis only keeps a note that A is watching it.</p>`,
        code: `redis-cli SET stock:42 10
# window A, in redis-cli
WATCH stock:42
# OK
GET stock:42
# "10"`,
        blocks: [...clients(['A']), stock('10', true)],
        links: [reads('A')],
        rows: [
          cmd('A', 'WATCH stock:42', 'OK', 'neutral', 'watching'),
          cmd('A', 'GET stock:42', '"10"', 'live', 'ran'),
        ],
      },
      {
        title: 'A queues its write',
        body: `<p>A computes 10 − 1 = 9 in the app, then sends <code>MULTI</code> and <code>SET stock:42 9</code>, which replies <code>QUEUED</code>. The order matters: inside a transaction Redis refuses <code>WATCH</code> with <code>WATCH inside MULTI is not allowed</code>.</p>
<p>Nothing has changed yet. A's plan is now conditional: run this <code>SET</code> only if nobody has written to <code>stock:42</code> since A started watching it.</p>`,
        code: `# window A, after WATCH and GET
MULTI
# OK
SET stock:42 9
# QUEUED`,
        blocks: [...clients(['A']), q('a1', 1, 'SET', R.pending, true), stock('10')],
        links: [reads('A'), held('a1')],
        rows: [
          cmd('A', 'WATCH stock:42', 'OK', 'neutral', 'watching'),
          cmd('A', 'GET stock:42', '"10"', 'live', 'ran'),
          cmd('A', 'SET stock:42 9', 'QUEUED', 'new', 'queued'),
        ],
      },
      {
        title: 'B writes first',
        body: `<p>Before A sends <code>EXEC</code>, B sells an item with <code>DECR stock:42</code>, and the value drops to 9. The <code>DECR</code> runs at once, as any command does outside a transaction.</p>
<p>Redis sees that a client is watching <code>stock:42</code> and marks A's connection: its transaction must not run. Redis keeps no copy of the old value. It only records that a write touched the key, so even a <code>SET</code> of the same value would count.</p>`,
        code: `# window B, while A's transaction is open
redis-cli DECR stock:42
# (integer) 9`,
        ask: {
          kind: 'pick',
          prompt:
            'B runs <code>DECR stock:42</code> while A watches the key with a <code>SET</code> queued. Click the client whose write Redis will not run.',
          answer: 'cA',
          explain:
            "A watched <code>stock:42</code>, so B's write marks A's connection; B's own <code>DECR</code> runs at once, because <code>WATCH</code> takes no lock.",
        },
        blocks: [...clients(['B']), q('a1', 1, 'SET', R.pending), stock('9', true)],
        links: [reads('A'), held('a1'), writes('B')],
        rows: [
          cmd('A', 'WATCH stock:42', 'OK', 'warning', 'key changed'),
          cmd('A', 'SET stock:42 9', 'QUEUED', 'new', 'queued'),
          cmd('B', 'DECR stock:42', '(integer) 9', 'live', 'ran'),
        ],
      },
      {
        title: 'EXEC answers nil',
        body: `<p>A sends <code>EXEC</code>. Because a watched key changed, Redis runs nothing and replies with a null, which redis-cli prints as <code>(nil)</code>. A's <code>SET stock:42 9</code> never happens, so B's sale is not overwritten.</p>
<p><code>EXEC</code> also ends every watch on the connection, whether the transaction ran or not. So do <code>DISCARD</code>, <code>UNWATCH</code> and a closed connection. A now knows its read is out of date and starts over.</p>`,
        code: `# window A
EXEC
# (nil)
GET stock:42
# "9"`,
        blocks: [...clients(['A']), q('a1', 1, 'SET', R.gone, true), stock('9')],
        rows: [
          cmd('A', 'SET stock:42 9', 'not run', 'dead', 'dropped'),
          cmd('A', 'EXEC', '(nil)', 'warning', 'aborted'),
          cmd('A', 'GET stock:42', '"9"', 'live', 'ran'),
        ],
      },
      {
        title: 'Try again with fresh data',
        body: `<p>A repeats the same steps: <code>WATCH</code>, a <code>GET</code> that reads <code>"9"</code>, 9 − 1 = 8 in the app, then <code>MULTI</code>, <code>SET stock:42 8</code> and <code>EXEC</code>. Nobody wrote in between this time, so <code>EXEC</code> runs the <code>SET</code>. Two sales, stock 8: correct.</p>
<p>This is <em>optimistic locking</em>: take no lock, try, and retry only when someone else got there first. When clients mostly touch different keys, retries are rare.</p>`,
        code: `# window A: the same steps again
WATCH stock:42
GET stock:42
# "9"
MULTI
SET stock:42 8
EXEC
# 1) OK`,
        blocks: [...clients(['A']), q('a2', 1, 'SET', R.value, true), stock('8', true)],
        rows: [
          cmd('A', 'WATCH stock:42', 'OK', 'neutral', 'watching'),
          cmd('A', 'GET stock:42', '"9"', 'live', 'ran'),
          cmd('A', 'SET stock:42 8', 'OK', 'live', 'ran'),
        ],
      },
      {
        title: 'An expiry counts as a change',
        body: `<p>Redis itself can change a watched key. Here <code>hold:42</code> has a 500 ms time to live. A watches it, queues <code>DECR stock:42</code>, and waits one second before <code>EXEC</code>. By then the key has expired, so <code>EXEC</code> returns <code>(nil)</code> and stock stays 8.</p>
<p>The docs count expiry and eviction as changes that abort a watching transaction, from Redis 6.0.9 on. A's own queued commands do not count: they only run inside <code>EXEC</code>.</p>`,
        code: `redis-cli SET hold:42 A PX 500
{ printf 'WATCH hold:42\\nMULTI\\nDECR stock:42\\n'; sleep 1; printf 'EXEC\\n'; } | redis-cli
# OK, OK, QUEUED, then
# (nil)`,
        ask: {
          kind: 'choose',
          prompt:
            '<code>hold:42</code> has a 500 ms time to live. A sends <code>WATCH hold:42</code>, queues <code>DECR stock:42</code>, and sends <code>EXEC</code> one second later. What does <code>EXEC</code> reply?',
          options: ['<code>1) (integer) 7</code>', '<code>(nil)</code>', 'An error: the watched key is gone'],
          answer: 1,
          explain:
            "Redis counts the key's expiry as a change to a watched key, so <code>EXEC</code> runs nothing and stock stays 8; this holds from Redis 6.0.9 on.",
        },
        blocks: [
          ...clients(['A']),
          q('a3', 1, 'DECR', R.gone, true),
          stock('8'),
          tup('hold', 2, R.gone, 'A', { y0: KEYS_Y, x0: KEYS_X, focus: true }),
        ],
        rows: [
          cmd('A', 'WATCH hold:42', 'OK', 'neutral', 'watching'),
          cmd('—', 'hold:42 expires', '—', 'dead', 'expired'),
          cmd('A', 'DECR stock:42', 'not run', 'dead', 'dropped'),
          cmd('A', 'EXEC', '(nil)', 'warning', 'aborted'),
        ],
      },
      {
        title: 'One command can compare first',
        body: `<p>For a single string key, Redis 8.4 added a shorter way. <code>SET stock:42 7 IFEQ 8</code> writes 7 only if the value is still exactly <code>"8"</code>, and does the check and the write in one command. If another client got there first, the reply is <code>(nil)</code> and nothing changes.</p>
<p>This is <em>compare-and-set</em>. <code>WATCH</code> is still the tool when one change spans several keys, or on versions before 8.4.</p>`,
        code: `# Redis 8.4 or later
redis-cli SET stock:42 7 IFEQ 8
# OK
redis-cli SET stock:42 6 IFEQ 8
# (nil)   the value is "7" now`,
        blocks: [...clients(['A']), stock('7', true)],
        links: [writes('A')],
        rows: [
          cmd('A', 'SET stock:42 7 IFEQ 8', 'OK', 'live', 'ran'),
          cmd('A', 'SET stock:42 6 IFEQ 8', '(nil)', 'warning', 'not set'),
        ],
      },
    ],
  },
  takeaways: [
    'Reading a value, changing it in the app and writing it back can lose an update when two clients do it at once; MULTI alone does not prevent it.',
    'WATCH makes the next EXEC conditional: if any write, expiry or eviction touched a watched key since WATCH, EXEC runs nothing and returns nil.',
    'WATCH takes no lock; the client retries with fresh data, which is optimistic locking.',
    'EXEC, DISCARD, UNWATCH and a closed connection end every watch; WATCH must come before MULTI.',
    'From Redis 8.4, SET with IFEQ compares and sets one string key in a single command.',
  ],
  further: [
    {
      label: 'Transactions: optimistic locking',
      href: 'https://redis.io/docs/latest/develop/using-commands/transactions/',
    },
    { label: 'WATCH', href: 'https://redis.io/docs/latest/commands/watch/' },
    { label: 'SET (IFEQ and IFNE)', href: 'https://redis.io/docs/latest/commands/set/' },
    { label: 'multi.c in redis/redis', href: 'https://github.com/redis/redis/blob/unstable/src/multi.c' },
  ],
};

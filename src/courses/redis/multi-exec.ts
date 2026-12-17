import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: at the back, client A's transaction queue (tile 1 runs first); in front, three keys of a shop:
 * stock:42, sold:42 and the list orders (its block shows the list's length). Clients A and B stand behind as
 * pillars. A queued command is amber; once EXEC runs it, it turns to the value colour; a command that failed or was
 * thrown away turns grey. Key values are examples.
 */

const KEYS_Y = 3;

const clientA = (focus = false): Block => pillar('cA', 0.4, -1.9, 'client A', { kind: R.client, h: 1.3, focus });
const clientB = (focus = false): Block => pillar('cB', 3.4, -1.9, 'client B', { kind: R.client, h: 1.3, focus });

/** The three keys; `focus` names the ones that just changed. */
const keys = (stock: string, sold: string, orders: string, focus: ('stock' | 'sold' | 'orders')[] = []): Block[] => [
  tup('stock', 1, R.value, stock, { y0: KEYS_Y, focus: focus.includes('stock') }),
  tup('sold', 2, R.value, sold, { y0: KEYS_Y, focus: focus.includes('sold') }),
  tup('orders', 3, R.value, orders, { y0: KEYS_Y, focus: focus.includes('orders') }),
];

type QState = 'queued' | 'ran' | 'failed';
const Q_KIND = { queued: R.pending, ran: R.value, failed: R.gone } as const;

/** A command in A's queue. */
const q = (id: string, tile: number, label: string, state: QState, focus = false): Block =>
  tup(id, tile, Q_KIND[state], label, { focus });

/** Arrows from queued commands to client A, whose connection holds them. */
const heldBy = (...ids: string[]): Link[] => ids.map((id) => ({ id: `h-${id}`, from: id, to: 'cA', kind: 'points' }));

const cmd = (who: string, text: string, reply: string, state: InspectorRow['state'], pill: string) =>
  row([who, text, reply], state, pill);

export const lesson: Lesson = {
  slug: 'multi-exec',
  module: 'atomic',
  title: 'Many commands, no one in between',
  summary:
    'Watch one client queue three commands while another client keeps working, then see EXEC run them with no other command in between, and what happens to errors. This is a Redis transaction: MULTI, EXEC, and no rollback.',
  minutes: 9,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Why one thread is fast enough'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 4, rows: 1, label: "A's queue" },
      { x: 0, y: KEYS_Y, cols: 3, rows: 1, label: 'keys', colLabels: ['stock', 'sold', 'orders'] },
    ],
    legend: legend(
      ['client', 'client'],
      ['pending', 'queued'],
      ['value', 'value, or ran'],
      ['gone', 'failed or thrown away'],
    ),
    inspector: {
      title: 'Commands and replies',
      hint: 'replies as <code>redis-cli</code> prints them; the shop keys and values are examples',
      columns: ['client', 'command', 'reply'],
    },
    steps: [
      {
        title: 'MULTI opens a queue',
        body: `<p>A shop keeps three keys: <code>stock:42</code> holds 10, <code>sold:42</code> holds 0, and the list <code>orders</code> holds 3 order ids. One sale must change all three, and client A wants no other client to see the keys halfway through.</p>
<p>A sends <code>MULTI</code>. Redis replies <code>OK</code> and marks the connection: from now on it stores A's commands instead of running them. This is a <em>transaction</em>, a group of commands that Redis runs together later.</p>`,
        code: `redis-cli MSET stock:42 10 sold:42 0
redis-cli RPUSH orders o-978 o-979 o-980
# window A: start redis-cli, then type
MULTI
# OK`,
        blocks: [clientA(true), clientB(), ...keys('10', '0', '3')],
        rows: [cmd('A', 'MULTI', 'OK', 'neutral', 'open')],
      },
      {
        title: 'Commands wait as QUEUED',
        body: `<p>A sends <code>DECR stock:42</code>, <code>INCR sold:42</code> and <code>RPUSH orders o-981</code>. Each one replies <code>QUEUED</code>: Redis checked that the command exists and has the right number of arguments, then stored it on A's connection. None of them has run.</p>
<p>The keys still hold 10, 0 and 3 orders. While a transaction is open, redis-cli adds <code>(TX)</code> to its prompt as a reminder that commands are only being queued.</p>`,
        code: `# window A, still inside MULTI
DECR stock:42
# QUEUED
INCR sold:42
# QUEUED
RPUSH orders o-981
# QUEUED`,
        blocks: [
          clientA(true),
          clientB(),
          q('q1', 1, 'DECR', 'queued', true),
          q('q2', 2, 'INCR', 'queued', true),
          q('q3', 3, 'PUSH', 'queued', true),
          ...keys('10', '0', '3'),
        ],
        links: heldBy('q1', 'q2', 'q3'),
        rows: [
          cmd('A', 'DECR stock:42', 'QUEUED', 'new', 'queued'),
          cmd('A', 'INCR sold:42', 'QUEUED', 'new', 'queued'),
          cmd('A', 'RPUSH orders o-981', 'QUEUED', 'new', 'queued'),
        ],
      },
      {
        title: 'Other clients keep running',
        body: `<p>While A builds its queue, client B sends <code>GET stock:42</code>. Redis runs it at once and replies <code>"10"</code>. <code>MULTI</code> takes no lock: it does not stop other clients, and it does not reserve any key.</p>
<p>So B could also change <code>stock:42</code> before A sends <code>EXEC</code>, and A's queued <code>DECR</code> would then work on B's value. The next lesson shows how A can notice that. For now the queue just waits.</p>`,
        code: `# window B, while A's transaction is open
redis-cli GET stock:42
# "10"`,
        ask: {
          kind: 'choose',
          prompt:
            "A's transaction is open with three commands queued. Client B now sends <code>GET stock:42</code>. What happens?",
          options: [
            'B waits until A sends <code>EXEC</code>',
            'Redis replies <code>"10"</code> at once',
            'Redis refuses: the key is in a transaction',
          ],
          answer: 1,
          explain:
            "<code>MULTI</code> only marks A's connection so that its own commands queue; it takes no lock, so other clients' commands keep running at once.",
        },
        blocks: [
          clientA(),
          clientB(true),
          q('q1', 1, 'DECR', 'queued'),
          q('q2', 2, 'INCR', 'queued'),
          q('q3', 3, 'PUSH', 'queued'),
          ...keys('10', '0', '3', ['stock']),
        ],
        links: [...heldBy('q1', 'q2', 'q3'), { id: 'b-read', from: 'cB', to: 'stock', kind: 'sees' }],
        rows: [
          cmd('A', 'DECR stock:42', 'QUEUED', 'new', 'queued'),
          cmd('A', 'INCR sold:42', 'QUEUED', 'new', 'queued'),
          cmd('A', 'RPUSH orders o-981', 'QUEUED', 'new', 'queued'),
          cmd('B', 'GET stock:42', '"10"', 'live', 'ran'),
        ],
      },
      {
        title: 'EXEC runs the whole queue',
        body: `<p>A sends <code>EXEC</code>. Redis runs the three queued commands one after another, and no command from another client runs between them. The keys go from 10, 0 and 3 orders to 9, 1 and 4.</p>
<p><code>EXEC</code> returns one reply per command, in queue order. Because the main thread runs the whole queue as one step, B sees the keys before the sale or after it, never in between. The docs call this an <em>isolated</em> operation.</p>`,
        code: `redis-cli <<'EOF'
MULTI
DECR stock:42
INCR sold:42
RPUSH orders o-981
EXEC
EOF
# OK, QUEUED, QUEUED, QUEUED, then EXEC's replies:
# 1) (integer) 9
# 2) (integer) 1
# 3) (integer) 4`,
        blocks: [
          clientA(true),
          clientB(),
          q('q1', 1, 'DECR', 'ran'),
          q('q2', 2, 'INCR', 'ran'),
          q('q3', 3, 'PUSH', 'ran'),
          ...keys('9', '1', '4', ['stock', 'sold', 'orders']),
        ],
        rows: [
          cmd('A', 'DECR stock:42', '(integer) 9', 'live', 'ran'),
          cmd('A', 'INCR sold:42', '(integer) 1', 'live', 'ran'),
          cmd('A', 'RPUSH orders o-981', '(integer) 4', 'live', 'ran'),
        ],
      },
      {
        title: 'DISCARD empties the queue',
        body: `<p>A starts another sale: <code>MULTI</code>, then <code>DECR stock:42</code>, which replies <code>QUEUED</code>. Then the customer cancels, and A sends <code>DISCARD</code>.</p>
<p><code>DISCARD</code> throws away every queued command and takes the connection out of the transaction. Nothing ran, so <code>stock:42</code> still holds 9, and the next command A sends runs at once again. There was nothing to undo, because nothing had been written yet.</p>`,
        code: `redis-cli <<'EOF'
MULTI
DECR stock:42
DISCARD
GET stock:42
EOF
# OK, QUEUED, OK
# "9"`,
        blocks: [clientA(true), clientB(), q('d1', 1, 'DECR', 'failed', true), ...keys('9', '1', '4', ['stock'])],
        rows: [
          cmd('A', 'DECR stock:42', 'QUEUED', 'dead', 'discarded'),
          cmd('A', 'DISCARD', 'OK', 'neutral', 'closed'),
          cmd('A', 'GET stock:42', '"9"', 'live', 'ran'),
        ],
      },
      {
        title: 'A bad command cancels EXEC',
        body: `<p>Some mistakes show up while queuing. A sends <code>INCR sold:42 2</code>, but <code>INCR</code> takes one argument, so Redis answers with an error at once and does not queue it. It also marks the transaction as failed.</p>
<p>When A sends <code>EXEC</code>, Redis refuses with <code>EXECABORT</code> and drops the whole queue, the good <code>DECR</code> included. No key changes: <code>stock:42</code> still holds 9. Redis has behaved this way since version 2.6.5.</p>`,
        code: `redis-cli <<'EOF'
MULTI
DECR stock:42
INCR sold:42 2
EXEC
EOF
# OK
# QUEUED
# (error) ERR wrong number of arguments for 'incr' command
# (error) EXECABORT Transaction discarded because of previous errors.`,
        blocks: [
          clientA(true),
          clientB(),
          q('e1', 1, 'DECR', 'failed'),
          q('e2', 2, 'INCR', 'failed', true),
          ...keys('9', '1', '4'),
        ],
        rows: [
          cmd('A', 'DECR stock:42', 'QUEUED', 'dead', 'dropped'),
          cmd('A', 'INCR sold:42 2', 'ERR wrong number of arguments', 'warning', 'refused'),
          cmd('A', 'EXEC', 'EXECABORT', 'warning', 'aborted'),
        ],
      },
      {
        title: 'Errors after EXEC stay',
        body: `<p>Other mistakes only show up while running. A queues <code>DECR stock:42</code>, <code>RPUSH stock:42 o-982</code> and <code>INCR sold:42</code>. The <code>RPUSH</code> is well formed, so it queues. But <code>stock:42</code> holds a string, not a list, so it fails with <code>WRONGTYPE</code> when it runs.</p>
<p>Redis runs the other two anyway: stock drops to 8, sold rises to 2. There is no <em>rollback</em>, no undo of commands that already ran. The docs say rollbacks would cost Redis its simplicity and speed.</p>`,
        code: `redis-cli <<'EOF'
MULTI
DECR stock:42
RPUSH stock:42 o-982
INCR sold:42
EXEC
EOF
# EXEC's replies:
# 1) (integer) 8
# 2) (error) WRONGTYPE Operation against a key holding the wrong kind of value
# 3) (integer) 2`,
        ask: {
          kind: 'choose',
          prompt:
            'A queues <code>DECR stock:42</code>, <code>RPUSH stock:42 o-982</code> and <code>INCR sold:42</code>, and each replies <code>QUEUED</code>. <code>stock:42</code> holds a string. What does <code>EXEC</code> do?',
          options: [
            'Refuses with <code>EXECABORT</code> and runs nothing',
            'Runs the <code>DECR</code>, then stops and undoes it',
            'Runs all three; the <code>RPUSH</code> reply is an error',
          ],
          answer: 2,
          explain:
            'The <code>RPUSH</code> is well formed, so it queues and fails only when it runs; Redis runs the other commands anyway and never rolls back the ones that ran.',
        },
        blocks: [
          clientA(true),
          clientB(),
          q('r1', 1, 'DECR', 'ran'),
          q('r2', 2, 'PUSH', 'failed', true),
          q('r3', 3, 'INCR', 'ran'),
          ...keys('8', '2', '4', ['stock', 'sold']),
        ],
        rows: [
          cmd('A', 'DECR stock:42', '(integer) 8', 'live', 'ran'),
          cmd('A', 'RPUSH stock:42 o-982', 'WRONGTYPE …', 'warning', 'failed'),
          cmd('A', 'INCR sold:42', '(integer) 2', 'live', 'ran'),
        ],
      },
      {
        title: 'No EXEC, no change',
        body: `<p>A queues <code>DECR stock:42</code>, then its connection closes before <code>EXEC</code>: the app crashed, or the network dropped. Redis throws the queue away with the connection, and <code>stock:42</code> stays at 8.</p>
<p>So a transaction promises two things: no other command runs in the middle, and either every queued command runs or none does. It does not promise that every command succeeds. Check each reply in the <code>EXEC</code> array, and fix errors in your code rather than count on an undo.</p>`,
        code: `printf 'MULTI\\nDECR stock:42\\n' | redis-cli
# OK
# QUEUED   (redis-cli exits and the connection closes)
redis-cli GET stock:42
# "8"`,
        blocks: [clientA(), clientB(), q('x1', 1, 'DECR', 'failed', true), ...keys('8', '2', '4', ['stock'])],
        rows: [cmd('A', 'DECR stock:42', 'QUEUED', 'dead', 'dropped'), cmd('B', 'GET stock:42', '"8"', 'live', 'ran')],
      },
    ],
  },
  takeaways: [
    'MULTI makes Redis queue a connection’s commands (each replies QUEUED); EXEC runs the whole queue with no other client’s command in between.',
    'MULTI takes no lock: other clients keep reading and writing the same keys until EXEC runs.',
    'An error while queuing, such as a wrong number of arguments, makes EXEC fail with EXECABORT, and nothing runs.',
    'An error while running, such as WRONGTYPE, does not stop the other commands, and nothing is rolled back; check every reply in the EXEC array.',
    'DISCARD, or a connection that closes before EXEC, throws the queue away before anything runs.',
  ],
  further: [
    { label: 'Transactions', href: 'https://redis.io/docs/latest/develop/using-commands/transactions/' },
    { label: 'EXEC', href: 'https://redis.io/docs/latest/commands/exec/' },
    { label: 'multi.c in redis/redis', href: 'https://github.com/redis/redis/blob/unstable/src/multi.c' },
  ],
};

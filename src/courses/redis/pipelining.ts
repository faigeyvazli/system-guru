import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: one TCP connection drawn as two lanes. Back floor: commands travelling from the app (left, tile 1) to Redis
 * (right, tile 8). Front floor: replies travelling back from Redis (tile 8) to the app (tile 1). The app and the
 * server stand behind the back floor as pillars. A command not yet sent lies flat at the app's end. Ids name one
 * command or reply for as long as it is on stage.
 */

const REP_Y = 3;

const app = (focus = false): Block => pillar('app', 0.2, -1.9, 'app', { kind: R.client, h: 1.3, focus });
const redis = (focus = false): Block => pillar('redis', 7.2, -1.9, 'redis', { kind: R.server, h: 1.5, focus });

/** A command on the wire, at tile n (1 = just left the app, 8 = arriving at Redis). */
const cmd = (id: string, n: number, label = 'INCR', focus = false): Block => tup(id, n, R.pending, label, { focus });
/** A reply on the wire, at tile n of the front lane. */
const reply = (id: string, n: number, label: string, focus = false): Block =>
  tup(id, n, R.value, label, { y0: REP_Y, focus });
/** A command still waiting in the app. */
const waiting = (id: string, label = 'INCR'): Block => tup(id, 1, R.later, label, { focus: true });

const line = (what: string, wire: string, trips: string, done: string, state: InspectorRow['state'], pill: string) =>
  row([what, wire, trips, done], state, pill);

const wide = (b: Block): Block => ({ ...b, x: b.x - 0.07, w: 0.86 });

export const lesson: Lesson = {
  slug: 'pipelining',
  module: 'core',
  title: 'What a pipeline saves',
  summary:
    'Watch one app send four commands to Redis, first one at a time and then all at once, and count the round trips each way costs. This is pipelining, over the RESP protocol.',
  minutes: 9,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Why one thread is fast enough'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 8, rows: 1, numbers: false, label: 'commands · app to redis' },
      { x: 0, y: REP_Y, cols: 8, rows: 1, numbers: false, label: 'replies · redis to app' },
    ],
    legend: legend(
      ['client', 'app'],
      ['server', 'redis'],
      ['later', 'not sent yet'],
      ['pending', 'command'],
      ['value', 'reply'],
    ),
    inspector: {
      title: 'Commands on one connection',
      hint: 'times assume a 1 ms round trip and commands that take no time; replies and values are examples',
      columns: ['commands', 'on the wire', 'round trips', 'time or memory'],
    },
    steps: [
      {
        title: 'Every command makes a round trip',
        body: `<p>The app sends <code>INCR x</code> over a TCP connection and then waits. The command crosses the network, Redis runs it in microseconds, and the reply crosses back. The time for the trip there and back is the <em>round-trip time</em>, or RTT.</p>
<p>On one machine it is usually well under a millisecond. Over a slow link across the internet it can be 250 ms. Assume 1 ms here: the app spends far longer waiting than Redis spends working.</p>`,
        code: `redis-cli --latency
# prints min, max and avg round trip in milliseconds; Ctrl-C stops it`,
        blocks: [app(true), redis(), cmd('q1', 4, 'INCR', true)],
        rows: [line('INCR x', 'travelling to Redis', '1', '1 ms', 'new', 'on the wire')],
      },
      {
        title: 'The bytes on the wire',
        body: `<p>The app does not send the text <code>INCR x</code>. It sends <em>RESP</em>, the Redis serialization protocol: an array of 2 bulk strings, <code>*2\\r\\n$4\\r\\nINCR\\r\\n$1\\r\\nx\\r\\n</code>. Each part starts with a type byte and a length, so Redis never scans the data for quotes or escapes.</p>
<p>The reply is RESP too: <code>:1\\r\\n</code> is the integer 1. A simple string starts with <code>+</code>, as in <code>+OK</code>, and an error with <code>-</code>.</p>`,
        code: `printf '*2\\r\\n$4\\r\\nINCR\\r\\n$1\\r\\nx\\r\\n' | redis-cli --pipe
# All data transferred. Waiting for the last reply...
# Last reply received from server.
# errors: 0, replies: 1`,
        blocks: [app(), redis(), reply('r1', 4, ':1', true)],
        rows: [
          line('INCR x', '*2 $4 INCR $1 x', '1', '1 ms', 'live', 'replied'),
          line('reply', ':1', '—', '—', 'live', 'integer'),
        ],
      },
      {
        title: 'Four commands, four waits',
        body: `<p><code>redis-cli -r 4 INCR x</code> sends the same command 4 times on one connection, each only after the reply to the one before. Two have their replies, the third is on the wire, the fourth waits in the app.</p>
<p>With a 1 ms RTT the 4 commands take at least 4 ms, and Redis sits idle for nearly all of it. The cost grows with the count: 10,000 commands sent this way take at least 10 seconds, however fast the server is.</p>`,
        code: `redis-cli -r 4 INCR x
# (integer) 2
# (integer) 3
# (integer) 4
# (integer) 5`,
        blocks: [app(true), redis(), cmd('q4', 5, 'INCR', true), waiting('w5')],
        rows: [
          line('INCR x, 1st', 'replied :2', '1', '1 ms', 'live', 'replied'),
          line('INCR x, 2nd', 'replied :3', '1', '2 ms', 'live', 'replied'),
          line('INCR x, 3rd', 'travelling to Redis', '1', '3 ms', 'new', 'on the wire'),
          line('INCR x, 4th', 'not sent yet', '1', '4 ms', 'warning', 'waiting'),
        ],
      },
      {
        title: 'Send them all, then read',
        body: `<p><em>Pipelining</em> means sending several commands without waiting for each reply, then reading all the replies. Redis answers in the same order. Here the app writes 4 commands at once, as plain text lines, which Redis also accepts.</p>
<p>All 4 travel together, so the app pays one round trip, about 1 ms, instead of 4. Redis has accepted pipelines in every version; client libraries offer them as a pipeline or batch object.</p>`,
        code: `printf 'INCR x\\r\\nINCR x\\r\\nINCR x\\r\\nINCR x\\r\\n' | redis-cli --pipe
# All data transferred. Waiting for the last reply...
# Last reply received from server.
# errors: 0, replies: 4`,
        ask: {
          kind: 'choose',
          prompt:
            'The app now writes all 4 <code>INCR x</code> commands at once, then reads the replies. With a 1 ms round trip, how long until it has all 4?',
          options: ['At least 4 ms', 'About 2 ms', 'About 1 ms'],
          answer: 2,
          explain:
            'The 4 commands travel together and the 4 replies come back together, so the batch pays one round trip instead of one per command.',
        },
        blocks: [
          app(true),
          redis(),
          cmd('p1', 6, 'INCR', true),
          cmd('p2', 5, 'INCR', true),
          cmd('p3', 4, 'INCR', true),
          cmd('p4', 3, 'INCR', true),
        ],
        rows: ['1st', '2nd', '3rd', '4th'].map((n) =>
          line(`INCR x, ${n}`, 'sent together', 'shares 1', '≈ 1 ms', 'new', 'on the wire'),
        ),
      },
      {
        title: 'One read, four replies',
        body: `<p>Redis reads about 16 KB from the socket in one <code>read()</code> call and finds 4 complete commands. It runs them one after another and adds each reply to the connection's <em>output buffer</em>, memory that holds replies not yet sent.</p>
<p>Then it sends all 4 replies, usually in one <code>write()</code> call. Each system call costs a switch into the kernel, so fewer calls also means less work per command for Redis, not only less waiting for the app.</p>`,
        code: `redis-cli CLIENT LIST
# one line per connection, for example:
# id=7 addr=127.0.0.1:52144 ... qbuf=0 ... omem=0 ... cmd=client|list ...
# qbuf: input read but not yet run; omem: queued reply memory`,
        blocks: [
          app(),
          redis(true),
          reply('s1', 5, ':6', true),
          reply('s2', 6, ':7', true),
          reply('s3', 7, ':8', true),
          reply('s4', 8, ':9', true),
        ],
        rows: [':6', ':7', ':8', ':9'].map((r, i) =>
          line(`INCR x, ${['1st', '2nd', '3rd', '4th'][i]}`, `reply ${r}`, 'shares 1', '≈ 1 ms', 'live', 'replied'),
        ),
      },
      {
        title: 'Longer pipelines, more commands per second',
        body: `<p><code>redis-benchmark</code> opens 50 connections by default. With <code>-P 16</code> each connection sends 16 commands per round trip. Run both lines and compare the requests per second on your own machine.</p>
<p>The redis.io page on pipelining reports that throughput grows almost in step with the pipeline length at first and levels off near 10 times the rate without it. On one connection with a 1 ms RTT, 10,000 <code>INCR</code>s drop from at least 10 s to about 0.6 s.</p>`,
        code: `redis-benchmark -t incr -n 100000 -q
redis-benchmark -t incr -n 100000 -P 16 -q
# each prints one line: INCR: … requests per second`,
        blocks: [app(true), redis(), ...[8, 7, 6, 5, 4, 3, 2, 1].map((n, i) => cmd(`b${i + 1}`, n, 'INCR', true))],
        rows: [
          line('10,000 × INCR', 'one at a time', '10,000', '≥ 10 s', 'warning', 'no pipeline'),
          line('10,000 × INCR', '16 per write (-P 16)', '625', '≈ 0.6 s', 'live', 'pipelined'),
        ],
      },
      {
        title: 'Replies wait in server memory',
        body: `<p>Until the app reads them, replies stay in the output buffer on the server. For ordinary clients the default sets no limit: <code>client-output-buffer-limit normal 0 0 0</code>. One pipeline of 1,000,000 <code>GET</code>s of 1 KB values can pile up about 1 GB there.</p>
<p>Send batches instead: 10,000 commands, read their replies, then the next 10,000. The redis.io docs note that the speed stays nearly the same, while the buffer never needs more than the replies of one batch, here about 10 MB.</p>`,
        code: `redis-cli CONFIG GET client-output-buffer-limit
# 1) "client-output-buffer-limit"
# 2) "normal 0 0 0 slave 268435456 67108864 60 pubsub 33554432 8388608 60"`,
        blocks: [
          app(),
          redis(true),
          ...[8, 7, 6, 5, 4, 3, 2, 1].map((n, i) => cmd(`g${i + 1}`, n, 'GET')),
          ...[1, 2, 3, 4, 5, 6, 7, 8].map((n, i) => reply(`v${i + 1}`, n, '1 KB', true)),
        ],
        rows: [
          line('1,000,000 × GET, 1 KB', 'one pipeline', '1', 'up to ≈ 1 GB queued', 'warning', 'too big'),
          line('1,000,000 × GET, 1 KB', 'batches of 10,000', '100', 'up to ≈ 10 MB queued', 'live', 'batched'),
        ],
      },
      {
        title: 'A pipeline is not a transaction',
        body: `<p>Redis reads a long pipeline in pieces of about 16 KB and serves other clients between pieces, so their commands can run between yours. Put <code>MULTI</code> and <code>EXEC</code> around the commands to keep them together; the whole transaction still costs one round trip.</p>
<p>A pipeline also cannot use one reply to choose the next command, because the app reads no reply until the end. Read, decide, write needs a script that runs inside Redis.</p>`,
        code: `printf 'MULTI\\r\\nINCR x\\r\\nINCR x\\r\\nEXEC\\r\\n' | redis-cli --pipe
# All data transferred. Waiting for the last reply...
# Last reply received from server.
# errors: 0, replies: 4`,
        ask: {
          kind: 'choose',
          prompt:
            'Another client sends commands while Redis is reading a long pipeline of yours. Can its commands run between two of yours?',
          options: [
            'No, a pipeline runs as one unit',
            'Yes, between the pieces Redis reads',
            'Only when one of your commands fails',
          ],
          answer: 1,
          explain:
            'Redis reads a long pipeline a piece at a time and serves other clients between pieces, so a pipeline is not atomic; <code>MULTI</code> and <code>EXEC</code> keep commands together.',
        },
        blocks: [
          app(true),
          redis(),
          wide(cmd('t1', 6, 'MULTI', true)),
          cmd('t2', 5, 'INCR', true),
          cmd('t3', 4, 'INCR', true),
          cmd('t4', 3, 'EXEC', true),
        ],
        rows: [
          line('MULTI', '+OK', 'shares 1', '≈ 1 ms', 'new', 'on the wire'),
          line('INCR x', '+QUEUED', 'shares 1', '≈ 1 ms', 'new', 'on the wire'),
          line('INCR x', '+QUEUED', 'shares 1', '≈ 1 ms', 'new', 'on the wire'),
          line('EXEC', '*2 :10 :11', 'shares 1', '≈ 1 ms', 'new', 'on the wire'),
        ],
      },
    ],
  },
  takeaways: [
    'Every command that waits for its reply pays one round trip; at 1 ms RTT, 10,000 commands one by one take at least 10 seconds.',
    'Clients speak RESP: a command is an array of bulk strings, and each part starts with a type byte and a length.',
    'Pipelining sends many commands before reading the replies: one round trip for the batch, and fewer read() and write() calls on the server.',
    'Replies wait in the server’s output buffer, which has no limit for normal clients by default, so send pipelines in batches of about 10,000.',
    'A pipeline is not atomic and cannot branch on a reply; use MULTI / EXEC or a script for that.',
  ],
  further: [
    { label: 'Redis pipelining', href: 'https://redis.io/docs/latest/develop/using-commands/pipelining/' },
    {
      label: 'Redis serialization protocol specification',
      href: 'https://redis.io/docs/latest/develop/reference/protocol-spec/',
    },
    {
      label: 'Bulk loading with redis-cli --pipe',
      href: 'https://redis.io/docs/latest/develop/clients/patterns/bulk-loading/',
    },
    {
      label: 'redis-benchmark',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/benchmarks/',
    },
  ],
};

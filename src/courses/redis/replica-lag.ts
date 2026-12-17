import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: three Redis servers, one floor each (redis-a at the back, then redis-b, redis-c), one tile per write:
 * order n on tile n. Block ids are server and order: b5 = redis-b's copy of order 5. On the primary, teal means
 * every replica has the write and amber means at least one replica does not yet; replicas hold grey-blue copies.
 * A pillar left of each floor shows the server's role. The app writes and reads from behind. After the crash redis-a's writes turn to the "gone" colour, and redis-b becomes the primary.
 */

type Server = 'a' | 'b' | 'c';
const Y: Record<Server, number> = { a: 0, b: 3, c: 6 };
const NAME: Record<Server, string> = { a: 'redis-a', b: 'redis-b', c: 'redis-c' };
type Role = 'primary' | 'replica' | 'down' | 'cut off';

/** A primary's writes 1..has; those above `everywhere` are not on every replica yet. */
const primary = (s: Server, has: number, everywhere: number, focus: number[] = []): Block[] =>
  Array.from({ length: has }, (_, i) =>
    tup(`${s}${i + 1}`, i + 1, i < everywhere ? R.value : R.pending, `o${i + 1}`, {
      y0: Y[s],
      focus: focus.includes(i + 1),
    }),
  );
/** A replica's copies of writes 1..has. */
const replica = (s: Server, has: number, focus: number[] = []): Block[] =>
  Array.from({ length: has }, (_, i) =>
    tup(`${s}${i + 1}`, i + 1, R.replica, `o${i + 1}`, { y0: Y[s], focus: focus.includes(i + 1) }),
  );
/** A server that crashed: what it held is unreachable. */
const crashed = (s: Server, has: number, focus: number[] = []): Block[] =>
  Array.from({ length: has }, (_, i) =>
    tup(`${s}${i + 1}`, i + 1, R.gone, `o${i + 1}`, { y0: Y[s], focus: focus.includes(i + 1) }),
  );

const ROLE_KIND = { primary: R.server, replica: R.replica, down: R.gone, 'cut off': R.gone } as const;
const node = (s: Server, role: Role, focus = false): Block =>
  pillar(`n${s}`, -1.5, Y[s] + 0.1, role, { kind: ROLE_KIND[role], h: 1.2, focus });
const roles = (a: Role, b: Role, c: Role, focus: Server[] = []) => [
  node('a', a, focus.includes('a')),
  node('b', b, focus.includes('b')),
  node('c', c, focus.includes('c')),
];

const app = (focus = false) => pillar('app', 2.4, -2.0, 'app', { kind: R.client, h: 1.3, focus });
const write = (to: string): Link => ({ id: `w-${to}`, from: 'app', to, kind: 'points' });

const who = (s: Server, role: string, has: string, note: string, state: InspectorRow['state'], label?: string) =>
  row([NAME[s], role, has, note], state, label);

/** Step 8's command, the same on both values of the what-if switch. */
const AFTER_FAILOVER = `redis-cli -h redis-b INFO replication | grep -E '^(slave0|master_repl_offset)'
# for example:
# slave0:ip=10.0.0.3,port=6379,state=online,offset=5320,lag=0,...
# master_repl_offset:5320`;

/** Step 9's words, the same on both values of the what-if switch. */
const REFUSE = {
  title: 'Refuse writes without a replica',
  body: `<p>One more setting bounds the loss. With <code>min-replicas-to-write 1</code> and <code>min-replicas-max-lag 10</code>, a primary accepts writes only while at least one replica has reported within the last 10 seconds. It is off by default (0). Here redis-c is cut off, so after 10 seconds redis-b refuses writes with a <code>NOREPLICAS</code> error.</p>
<p>The app now sees a failure instead of an <code>OK</code> that might vanish. Writes in those 10 seconds can still be lost: the setting limits the window, it does not remove it.</p>`,
  code: `redis-cli -h redis-b CONFIG SET min-replicas-to-write 1
redis-cli -h redis-b SET order:7 paid
# (error) NOREPLICAS Not enough good replicas to write.`,
};

export const lesson: Lesson = {
  slug: 'replica-lag',
  module: 'replication',
  title: 'A replica can miss the last writes',
  summary:
    'Watch a primary answer OK before any replica has the write, a replica answer with old data, and a crash lose a write the app was told was saved. Then see what WAIT and min-replicas-to-write change, and what they do not. This is asynchronous replication.',
  minutes: 10,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['How a replica catches up'],
  scene: {
    floors: [
      { x: 0, y: Y.a, cols: 6, rows: 1, label: 'redis-a · writes' },
      { x: 0, y: Y.b, cols: 6, rows: 1, label: 'redis-b · writes' },
      { x: 0, y: Y.c, cols: 6, rows: 1, label: 'redis-c · writes' },
    ],
    legend: legend(
      ['value', 'on all replicas'],
      ['pending', 'not on all yet'],
      ['replica', 'replica copy'],
      ['gone', 'unreachable'],
    ),
    inspector: {
      title: 'Who has which order',
      hint: 'roles as <code>ROLE</code> reports them; orders are example writes',
      columns: ['server', 'role', 'has', 'note'],
    },
    whatIf: {
      label: 'WAIT 1 on order 6',
      options: ['no', 'yes'],
      steps: {
        6: {
          title: 'The primary crashes after WAIT',
          body: `<p>By now redis-c has caught up to order 5. This time the app sends order 6 with <code>WAIT 1 100</code>. redis-b acknowledges it first, so <code>WAIT</code> returns 1. A few milliseconds later, before order 6 reaches redis-c, redis-a's machine loses power.</p>
<p>Order 6 now lives on redis-b only. Had no replica acknowledged in time, <code>WAIT</code> would have returned 0 after 100 milliseconds; had the power failed during the wait, the app would get no reply at all. Either way it would know order 6 was not confirmed.</p>`,
          code: `printf 'SET order:6 paid\\nWAIT 1 100\\n' | redis-cli -h redis-a
# OK
# (integer) 1      redis-b has it; then redis-a loses power`,
          blocks: [
            app(),
            ...roles('down', 'replica', 'replica', ['a']),
            ...crashed('a', 6, [6]),
            ...replica('b', 6, [6]),
            ...replica('c', 5),
          ],
          rows: [
            who('a', 'down', 'o1–o6', 'o6 also on redis-b', 'warning', 'down'),
            who('b', 'replica', 'o1–o6', 'acknowledged o6, link down', 'frozen', 'replica'),
            who('c', 'replica', 'o1–o5', 'link down before o6', 'frozen', 'replica'),
          ],
        },
        7: {
          title: 'The new primary has order 6',
          body: `<p>A <em>failover</em> makes a replica the new primary; here Sentinel runs it, and the next lesson shows how. With default settings, Sentinel promotes the replica with the larger replication offset, the one that applied more of the old primary's stream. That is redis-b, the replica that acknowledged order 6.</p>
<p>redis-b is promoted, and redis-c now copies from it, order 6 included. The write that <code>WAIT</code> confirmed survived the crash, and order 5 survived on both replicas.</p>`,
          code: `redis-cli -h redis-b GET order:6
# "paid"`,
          blocks: [
            app(),
            ...roles('down', 'primary', 'replica', ['b']),
            ...crashed('a', 6),
            ...primary('b', 6, 6, [6]),
            ...replica('c', 6, [6]),
          ],
          rows: [
            who('a', 'down', 'o1–o6', '', 'dead', 'down'),
            who('b', 'primary', 'o1–o6', 'promoted: largest offset', 'live', 'primary'),
            who('c', 'replica', 'o1–o6', 'got o6 from redis-b', 'frozen', 'replica'),
          ],
        },
        8: {
          title: 'WAIT is not a guarantee',
          body: `<p><code>WAIT 1</code> confirmed that one replica had order 6, and the failover picked that replica because it had the most data. Had redis-b failed together with redis-a, the failover would have promoted redis-c, and order 6 would be gone although <code>WAIT</code> returned 1.</p>
<p>The Redis docs say it plainly: <code>WAIT</code> does not make Redis strongly consistent. A failover picks the best replica it can reach, as a best effort. <code>WAIT</code> shrinks the window for losing writes; it does not close it.</p>`,
          code: AFTER_FAILOVER,
          blocks: [
            app(),
            ...roles('down', 'primary', 'replica'),
            ...crashed('a', 6),
            ...primary('b', 6, 6, [6]),
            ...replica('c', 6),
          ],
          rows: [
            who('a', 'down', 'o1–o6', '', 'dead', 'down'),
            who('b', 'primary', 'o1–o6', 'o6 survived the crash here', 'live', 'primary'),
            who('c', 'replica', 'o1–o6', 'o6 copied after failover', 'frozen', 'replica'),
          ],
        },
        9: {
          ...REFUSE,
          blocks: [
            app(true),
            ...roles('down', 'primary', 'cut off', ['c']),
            ...crashed('a', 6),
            ...primary('b', 6, 6),
            ...replica('c', 6),
          ],
          rows: [
            who('b', 'primary', 'o1–o6', 'SET order:7 → NOREPLICAS', 'warning', 'refusing'),
            who('c', 'replica', 'o1–o6', 'no report for 10 s', 'warning', 'cut off'),
            who('a', 'down', 'o1–o6', '', 'dead', 'down'),
          ],
        },
      },
    },
    steps: [
      {
        title: 'OK comes before the copy',
        body: `<p>The app sends <code>SET order:4</code> to the primary, redis-a. The primary runs it, replies <code>OK</code>, and only then sends the command on to its two replicas. This is <em>asynchronous replication</em>: the reply never waits for a copy.</p>
<p>It keeps writes fast, since a write costs about the same with zero replicas or five. The price is a short moment when order 4 exists on one server only, although the app has already been told it is saved.</p>`,
        code: `redis-cli -h redis-a SET order:4 paid
# OK        (the replicas may not have it yet)`,
        blocks: [
          app(true),
          ...roles('primary', 'replica', 'replica', ['a']),
          ...primary('a', 4, 3, [4]),
          ...replica('b', 3),
          ...replica('c', 3),
        ],
        links: [write('a4')],
        rows: [
          who('a', 'primary', 'o1–o4', 'replied OK to o4', 'new', 'primary'),
          who('b', 'replica', 'o1–o3', 'o4 on its way', 'frozen', 'replica'),
          who('c', 'replica', 'o1–o3', 'o4 on its way', 'frozen', 'replica'),
        ],
      },
      {
        title: 'Replicas report how far',
        body: `<p>A moment later redis-b has applied order 4. redis-c, on a slower link, has not yet. Each replica reports its replication offset to the primary about once a second, and the primary lists every replica with that offset and its <em>lag</em>: the seconds since that replica last reported.</p>
<p>Compare a replica's <code>offset</code> with the primary's <code>master_repl_offset</code> to see how many bytes it is behind. A lag of 0 or 1 is normal; a lag that keeps growing means the replica has stopped reporting.</p>`,
        code: `redis-cli -h redis-a INFO replication | grep -E '^(slave[0-9]|master_repl_offset)'
# for example:
# slave0:ip=10.0.0.2,port=6379,state=online,offset=5120,lag=0,...
# slave1:ip=10.0.0.3,port=6379,state=online,offset=5068,lag=1,...
# master_repl_offset:5120`,
        blocks: [
          app(),
          ...roles('primary', 'replica', 'replica'),
          ...primary('a', 4, 3),
          ...replica('b', 4, [4]),
          ...replica('c', 3),
        ],
        rows: [
          who('a', 'primary', 'o1–o4', 'offset 5120', 'new', 'primary'),
          who('b', 'replica', 'o1–o4', 'offset 5120, lag 0', 'frozen', 'in step'),
          who('c', 'replica', 'o1–o3', 'offset 5068, lag 1', 'warning', 'behind'),
        ],
      },
      {
        title: 'A replica can answer stale',
        body: `<p>To spread the load, the app reads order 4 back from redis-c. redis-c has not applied it yet, so <code>GET</code> returns nothing. This is a <em>stale read</em>: an answer from an older version of the data. The write did not fail; this copy is simply behind.</p>
<p>Replicas answer with what they have, even while cut off from the primary (<code>replica-serve-stale-data yes</code>, the default). Code that must read its own writes should read them from the primary.</p>`,
        code: `redis-cli -h redis-c GET order:4
# (nil)
redis-cli -h redis-a GET order:4
# "paid"`,
        blocks: [
          app(true),
          ...roles('primary', 'replica', 'replica', ['c']),
          ...primary('a', 4, 3),
          ...replica('b', 4),
          ...replica('c', 3, [3]),
        ],
        rows: [
          who('a', 'primary', 'o1–o4', 'GET order:4 → "paid"', 'new', 'primary'),
          who('b', 'replica', 'o1–o4', '', 'frozen', 'in step'),
          who('c', 'replica', 'o1–o3', 'GET order:4 → (nil)', 'warning', 'stale'),
        ],
      },
      {
        title: 'WAIT asks for copies',
        body: `<p>For order 5 the app wants a copy first. After <code>SET</code> it sends <em><code>WAIT</code></em> with two numbers: how many replicas must have the write, and how many milliseconds to wait at most. <code>WAIT 1 100</code> blocks this connection until one replica has acknowledged every write the connection sent before it.</p>
<p>redis-b acknowledges order 5, so <code>WAIT</code> returns 1. Other clients are not blocked meanwhile; only this connection waits for its reply.</p>`,
        code: `# WAIT covers writes sent on the same connection, so send both on one
printf 'SET order:5 paid\\nWAIT 1 100\\n' | redis-cli -h redis-a
# OK
# (integer) 1`,
        blocks: [
          app(true),
          ...roles('primary', 'replica', 'replica'),
          ...primary('a', 5, 4, [5]),
          ...replica('b', 5, [5]),
          ...replica('c', 4),
        ],
        links: [write('a5')],
        rows: [
          who('a', 'primary', 'o1–o5', 'WAIT 1 100 → 1', 'new', 'primary'),
          who('b', 'replica', 'o1–o5', 'acknowledged o5', 'frozen', 'in step'),
          who('c', 'replica', 'o1–o4', 'not yet', 'warning', 'behind'),
        ],
      },
      {
        title: 'WAIT returns a count',
        body: `<p>Now the app asks for two copies: <code>WAIT 2 100</code>. redis-c is still behind, so after 100 milliseconds the command gives up and returns 1, the number of replicas that did acknowledge.</p>
<p>Nothing is undone. Order 5 stays on redis-a and redis-b and reaches redis-c later. <code>WAIT</code> only reports; the app must compare the number with what it asked for and decide what to do. A timeout of 0 would wait forever.</p>`,
        code: `printf 'SET order:5 paid\\nWAIT 2 100\\n' | redis-cli -h redis-a
# OK
# (integer) 1      after 100 ms: only redis-b has it`,
        ask: {
          kind: 'choose',
          prompt:
            'The app now sends <code>WAIT 2 100</code>, and redis-c does not get order 5 within 100 milliseconds. What does <code>WAIT</code> return?',
          options: ['Keeps waiting until redis-c has it', 'Fails with an error', 'Returns 1, the count it got'],
          answer: 2,
          explain:
            '<code>WAIT</code> always returns how many replicas acknowledged, also when the timeout passes first, so the app must compare that number with the 2 it asked for.',
        },
        blocks: [
          app(true),
          ...roles('primary', 'replica', 'replica', ['c']),
          ...primary('a', 5, 4, [5]),
          ...replica('b', 5),
          ...replica('c', 4),
        ],
        rows: [
          who('a', 'primary', 'o1–o5', 'WAIT 2 100 → 1', 'warning', 'timed out'),
          who('b', 'replica', 'o1–o5', 'acknowledged o5', 'frozen', 'in step'),
          who('c', 'replica', 'o1–o4', 'gets o5 later', 'warning', 'behind'),
        ],
      },
      {
        title: 'The primary crashes',
        body: `<p>By now redis-c has caught up to order 5. The app writes order 6 without <code>WAIT</code> and gets <code>OK</code>. A few milliseconds later, before the command reaches either replica, redis-a's machine loses power.</p>
<p>Orders 1 to 5 survive on both replicas. Order 6 existed only on redis-a: in its memory and in its replication backlog, which the replicas never got to read. The replicas notice the link is down and keep their data.</p>`,
        code: `redis-cli -h redis-a SET order:6 paid
# OK
redis-cli -h redis-b INFO replication | grep master_link_status
# master_link_status:down`,
        blocks: [
          app(),
          ...roles('down', 'replica', 'replica', ['a']),
          ...crashed('a', 6, [6]),
          ...replica('b', 5),
          ...replica('c', 5),
        ],
        rows: [
          who('a', 'down', 'o1–o6', 'o6 was only here', 'warning', 'down'),
          who('b', 'replica', 'o1–o5', 'link down', 'frozen', 'replica'),
          who('c', 'replica', 'o1–o5', 'link down', 'frozen', 'replica'),
        ],
      },
      {
        title: 'The new primary lacks order 6',
        body: `<p>A <em>failover</em> makes a replica the new primary; the next lesson shows who decides. Here redis-b is promoted, redis-c now copies from it, and clients move to redis-b.</p>
<p>Order 6 is gone. The app was told <code>OK</code>, yet no running server has it. This is the cost of asynchronous replication: writes acknowledged in the last moment before a crash can be lost. Order 5, which the app waited for, survived on both replicas.</p>`,
        code: `redis-cli -h redis-b ROLE
# 1) "master"
# 2) (integer) 5320        (for example)
# 3) ...
redis-cli -h redis-b GET order:6
# (nil)`,
        blocks: [
          app(),
          ...roles('down', 'primary', 'replica', ['b']),
          ...crashed('a', 6, [6]),
          ...primary('b', 5, 5, [5]),
          ...replica('c', 5),
        ],
        rows: [
          who('a', 'down', 'o1–o6', 'o6 lost with it', 'warning', 'down'),
          who('b', 'primary', 'o1–o5', 'promoted', 'live', 'primary'),
          who('c', 'replica', 'o1–o5', 'copies redis-b', 'frozen', 'replica'),
        ],
      },
      {
        title: 'WAIT is not a guarantee',
        body: `<p><code>WAIT</code> made order 5 safer, not safe. It counts replicas that have the write in memory; it says nothing about their disks. Had redis-b failed together with redis-a while redis-c still lacked order 5, the failover would have promoted redis-c, and order 5 would be gone too.</p>
<p>The Redis docs say it plainly: <code>WAIT</code> does not make Redis strongly consistent. A failover picks the best replica it can reach, as a best effort. <code>WAIT</code> shrinks the window for losing writes; it does not close it.</p>`,
        code: AFTER_FAILOVER,
        ask: {
          kind: 'pick',
          prompt:
            'Order 5 survives on redis-b and redis-c. Click the copy of order 5 that no <code>WAIT</code> ever counted.',
          answer: 'c5',
          explain:
            'Both <code>WAIT</code> calls returned 1, and the replica that acknowledged was redis-b; redis-c got order 5 later on its own, so its copy survived by timing, not by any promise.',
        },
        blocks: [
          app(),
          ...roles('down', 'primary', 'replica'),
          ...crashed('a', 6),
          ...primary('b', 5, 5, [5]),
          ...replica('c', 5, [5]),
        ],
        rows: [
          who('a', 'down', 'o1–o6', '', 'dead', 'down'),
          who('b', 'primary', 'o1–o5', 'o5 survived here', 'live', 'primary'),
          who('c', 'replica', 'o1–o5', 'and here, by timing', 'frozen', 'replica'),
        ],
      },
      {
        ...REFUSE,
        blocks: [
          app(true),
          ...roles('down', 'primary', 'cut off', ['c']),
          ...crashed('a', 6),
          ...primary('b', 5, 5),
          ...replica('c', 5),
        ],
        rows: [
          who('b', 'primary', 'o1–o5', 'SET order:7 → NOREPLICAS', 'warning', 'refusing'),
          who('c', 'replica', 'o1–o5', 'no report for 10 s', 'warning', 'cut off'),
          who('a', 'down', 'o1–o6', '', 'dead', 'down'),
        ],
      },
    ],
  },
  takeaways: [
    'Redis replicates asynchronously: the primary replies OK before any replica has the write, so a crash can lose writes the app was told were saved.',
    'Replicas report their offset about once a second; INFO replication on the primary shows each replica’s offset and lag, and a replica that is behind answers reads with older data.',
    'WAIT numreplicas timeout blocks one connection until that many replicas acknowledged its earlier writes, or the timeout passes. It returns a count and undoes nothing.',
    'WAIT does not make Redis strongly consistent: a failover can still promote a replica without the write.',
    'min-replicas-to-write with min-replicas-max-lag (10 s by default) makes a primary refuse writes when no replica is keeping up, which bounds how much a cut-off primary can lose.',
  ],
  further: [
    { label: 'WAIT', href: 'https://redis.io/docs/latest/commands/wait/' },
    { label: 'Redis replication', href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/replication/' },
    { label: 'redis.conf: min-replicas-to-write', href: 'https://github.com/redis/redis/blob/unstable/redis.conf' },
  ],
};

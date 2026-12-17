import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: the main thread's queue of commands as one row of tiles, in the order they arrive (tile 1 runs first).
 * Clients A, B and C stand behind the row as pillars; an arrow runs from each waiting command to its client.
 * A command that is running turns to the value colour; once replied, it sinks out. Later steps add helper
 * pillars on the right: I/O threads, then a background thread and a forked child.
 */

type State = 'waiting' | 'running' | 'blocked';
interface Cmd {
  id: string;
  tile: number;
  label: string;
  client: 'A' | 'B' | 'C';
  text: string;
  state: State;
  focus?: boolean;
}

const KIND = { waiting: R.pending, running: R.value, blocked: R.pending } as const;
const CLIENT_X = { A: 0.4, B: 1.8, C: 3.2 } as const;

const client = (c: 'A' | 'B' | 'C', focus = false): Block =>
  pillar(`c${c}`, CLIENT_X[c], -1.9, `client ${c}`, { kind: R.client, h: 1.3, focus });
const clients = (focus: ('A' | 'B' | 'C')[] = []) =>
  (['A', 'B', 'C'] as const).map((c) => client(c, focus.includes(c)));

const helper = (id: string, x: number, label: string, focus = false): Block =>
  pillar(id, x, -1.9, label, { kind: R.helper, h: 1.1, focus });

const cmdBlocks = (cmds: Cmd[]): Block[] =>
  cmds.map((c) => tup(c.id, c.tile, KIND[c.state], c.label, { focus: c.focus ?? false }));

const owner = (cmds: Cmd[]): Link[] =>
  cmds.map((c) => ({ id: `o-${c.id}`, from: c.id, to: `c${c.client}`, kind: 'points' as const }));

const rows = (cmds: Cmd[], replied: [string, string][] = []): InspectorRow[] => [
  ...replied.map(([who, text]) => row([who, text, '—'], 'neutral', 'replied')),
  ...cmds.map((c) => {
    const cells = [`client ${c.client}`, c.text, `tile ${c.tile}`];
    if (c.state === 'running') return row(cells, 'live', 'running');
    if (c.state === 'blocked') return row(cells, 'warning', 'blocked');
    return row(cells, 'new', 'waiting');
  }),
];

const cmd = (
  id: string,
  tile: number,
  label: string,
  client: Cmd['client'],
  text: string,
  state: State,
  focus = false,
): Cmd => ({
  id,
  tile,
  label,
  client,
  text,
  state,
  focus,
});

export const lesson: Lesson = {
  slug: 'event-loop',
  module: 'core',
  title: 'Why one thread is fast enough',
  summary:
    'Watch three clients send commands to one Redis server and see them run one at a time, each to the end, then what a slow command and extra threads change. This is the event loop.',
  minutes: 9,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: [],
  scene: {
    floors: [{ x: 0, y: 0, cols: 6, rows: 1, numbers: false, label: 'main thread · commands' }],
    legend: legend(['client', 'client'], ['pending', 'waiting'], ['value', 'running'], ['helper', 'other thread']),
    inspector: {
      title: 'Commands on the main thread',
      hint: 'in arrival order; see them live with <code>MONITOR</code> on a test server',
      columns: ['client', 'command', 'place'],
    },
    steps: [
      {
        title: 'One server, three clients',
        body: `<p>Three clients, A, B and C, each hold a TCP connection to one Redis server. Every connection is a socket, and Redis keeps all of them open at once.</p>
<p>The server has one <em>main thread</em> that runs commands. It does not start a thread per client. Instead it asks the operating system which sockets have new data: <code>epoll</code> on Linux, <code>kqueue</code> on macOS. <code>INFO server</code> names the one it uses.</p>`,
        code: `redis-cli INFO clients | grep connected_clients
# connected_clients:3
redis-cli INFO server | grep multiplexing_api
# multiplexing_api:epoll`,
        blocks: clients(['A', 'B', 'C']),
        rows: [],
      },
      {
        title: 'Commands queue in arrival order',
        body: `<p>A sends <code>SET</code>, B sends <code>GET</code> and C sends <code>INCR</code>, almost at the same moment. The main thread learns that three sockets are readable, reads each one and parses the command inside.</p>
<p>This cycle is the <em>event loop</em>: wait for ready sockets, read, run, write replies, repeat. The three commands now wait in the order Redis read them. Nothing runs in parallel yet, because there is only one thread to run them.</p>`,
        code: `# client A
redis-cli SET page:home "<html>…"
# client B
redis-cli GET user:42:name
# client C
redis-cli INCR visits`,
        ...(() => {
          const cmds = [
            cmd('k1', 1, 'SET', 'A', 'SET page:home …', 'waiting', true),
            cmd('k2', 2, 'GET', 'B', 'GET user:42:name', 'waiting', true),
            cmd('k3', 3, 'INCR', 'C', 'INCR visits', 'waiting', true),
          ];
          return { blocks: [...clients(), ...cmdBlocks(cmds)], links: owner(cmds), rows: rows(cmds) };
        })(),
      },
      {
        title: 'One command at a time',
        body: `<p>The main thread runs <code>SET</code> from start to finish. While it runs, <code>GET</code> and <code>INCR</code> wait. No other command can start in the middle of it.</p>
<p>That is why Redis needs no locks on its data: only one thread ever changes it. It is also why a single command is <em>atomic</em>, all or nothing. No other client ever sees a value half written.</p>`,
        code: `# what the server runs, in order, as MONITOR prints it
redis-cli MONITOR
# "SET" "page:home" "<html>…"
# "GET" "user:42:name"
# "INCR" "visits"`,
        ...(() => {
          const cmds = [
            cmd('k1', 1, 'SET', 'A', 'SET page:home …', 'running', true),
            cmd('k2', 2, 'GET', 'B', 'GET user:42:name', 'waiting'),
            cmd('k3', 3, 'INCR', 'C', 'INCR visits', 'waiting'),
          ];
          return { blocks: [...clients(['A']), ...cmdBlocks(cmds)], links: owner(cmds.slice(1)), rows: rows(cmds) };
        })(),
      },
      {
        title: 'Two INCRs never interleave',
        body: `<p><code>SET</code> is done and its reply goes back to A. Now B and C both send <code>INCR visits</code>, and the counter was 41. Each <code>INCR</code> reads the number, adds one and writes it back, all inside one command.</p>
<p>Because the second <code>INCR</code> starts only after the first has finished, the result is 43, never 42. Clients get this safety for every single command without asking for it.</p>`,
        code: `redis-cli SET visits 41
# client B and client C, at the same moment
redis-cli INCR visits   # (integer) 42
redis-cli INCR visits   # (integer) 43`,
        ask: {
          kind: 'choose',
          prompt:
            'The counter <code>visits</code> holds 41. B and C each send <code>INCR visits</code> at the same moment. What does it hold after both?',
          options: ['43', '42', '42 or 43, by timing'],
          answer: 0,
          explain:
            'Each <code>INCR</code> reads, adds 1 and writes back inside one command, and the second starts only after the first has finished, so neither increment is lost.',
        },
        ...(() => {
          const cmds = [
            cmd('k4', 1, 'INCR', 'B', 'INCR visits', 'running', true),
            cmd('k5', 2, 'INCR', 'C', 'INCR visits', 'waiting', true),
          ];
          return {
            blocks: [...clients(['B', 'C']), ...cmdBlocks(cmds)],
            links: owner(cmds),
            rows: rows(cmds, [
              ['client A', 'SET page:home …'],
              ['client B', 'GET user:42:name'],
              ['client C', 'INCR visits'],
            ]),
          };
        })(),
      },
      {
        title: 'Why one thread keeps up',
        body: `<p>Every key lives in memory, and most commands touch one key in a hash table. So a command usually takes microseconds of CPU, and the thread spends much of its time waiting for the network.</p>
<p>You can see the real cost on your own server. <code>INFO commandstats</code> lists every command type it has run, with <code>calls</code>, the total time <code>usec</code>, and <code>usec_per_call</code>, the average microseconds one call took.</p>`,
        code: `redis-cli INFO commandstats
# one line per command type, for example:
# cmdstat_get:calls=1204,usec=611,usec_per_call=0.51,...`,
        blocks: clients(),
        rows: rows(
          [],
          [
            ['client A', 'SET page:home …'],
            ['client B', 'INCR visits'],
            ['client C', 'INCR visits'],
          ],
        ),
      },
      {
        title: 'A slow command stops everyone',
        body: `<p>A runs <code>KEYS *</code> on a server with a million keys. <code>KEYS</code> walks the whole keyspace before it can reply, so it takes as long as the keyspace is big. B and C send quick <code>GET</code>s and wait the whole time.</p>
<p>One thread means one slow command delays every client. The <em>slow log</em> records commands over 10 milliseconds by default (<code>slowlog-log-slower-than</code>). The fix is to avoid such commands: <code>SCAN</code> walks the keys in small batches instead.</p>`,
        code: `redis-benchmark -t set -n 1000000 -r 1000000 -q   # fill a test server
redis-cli KEYS '*' > /dev/null
redis-cli SLOWLOG GET 1
# the entry shows the duration in microseconds and "KEYS" "*"`,
        ask: {
          kind: 'choose',
          prompt:
            "A runs <code>KEYS *</code> on a server with a million keys, and B sends <code>GET user:42:name</code> a moment later. What happens to B's <code>GET</code>?",
          options: [
            'It runs at once on another thread',
            'It runs between two batches of keys',
            'It waits until <code>KEYS</code> has finished',
          ],
          answer: 2,
          explain:
            'One thread runs every command to the end, and <code>KEYS</code> walks the whole keyspace before it replies, so B waits the whole time.',
        },
        ...(() => {
          const cmds = [
            cmd('k6', 1, 'KEYS', 'A', 'KEYS *', 'running', true),
            cmd('k7', 2, 'GET', 'B', 'GET user:42:name', 'blocked', true),
            cmd('k8', 3, 'GET', 'C', 'GET visits', 'blocked', true),
          ];
          return { blocks: [...clients(['A']), ...cmdBlocks(cmds)], links: owner(cmds.slice(1)), rows: rows(cmds) };
        })(),
      },
      {
        title: 'I/O threads read and write',
        body: `<p>Reading sockets, parsing commands and writing replies can take more time than running the commands. With <code>io-threads</code> above 1, extra <em>I/O threads</em> do that socket work for groups of clients. Before 8.0 they only write replies unless <code>io-threads-do-reads</code> is yes. The default is 1: the main thread does everything.</p>
<p>The commands themselves still run on the main thread, one at a time, so everything above stays true. Redis 8.0 replaced the I/O thread design to scale better. The setting needs a restart.</p>`,
        code: `redis-cli CONFIG GET io-threads
# 1) "io-threads"
# 2) "1"
# redis.conf, then restart:
io-threads 4`,
        ...(() => {
          const cmds = [
            cmd('k9', 1, 'GET', 'B', 'GET user:42:name', 'running', true),
            cmd('k10', 2, 'GET', 'C', 'GET visits', 'waiting'),
          ];
          return {
            blocks: [
              ...clients(),
              ...cmdBlocks(cmds),
              helper('io1', 4.6, 'I/O 1', true),
              helper('io2', 6.0, 'I/O 2', true),
            ],
            links: owner(cmds),
            rows: rows(cmds),
          };
        })(),
      },
      {
        title: 'One thread runs commands',
        body: `<p>Redis also uses other threads and processes for slow work that is not a command. Background threads close files, <code>fsync</code> the append-only file and free large values after <code>UNLINK</code>. A forked child process writes snapshots to disk.</p>
<p>So "single-threaded" means one thing: one thread runs every command, in order, to the end. Keep each command short and Redis stays fast. Later lessons meet these helpers one by one.</p>`,
        code: `redis-cli UNLINK big:list     # the value is freed by a background thread
redis-cli BGSAVE              # a forked child writes dump.rdb
# Background saving started`,
        blocks: [...clients(), helper('bio', 4.6, 'bg thread', true), helper('child', 6.0, 'child', true)],
        rows: [],
      },
    ],
  },
  takeaways: [
    'Redis runs every command on one main thread, one at a time, each to the end; that makes each command atomic and needs no locks.',
    'The event loop asks the operating system which sockets are ready (epoll on Linux, kqueue on macOS), reads and parses them, runs the commands and writes the replies.',
    'Most commands take microseconds because the data is in memory; INFO commandstats shows usec_per_call for each command type.',
    'One slow command, such as KEYS on a large keyspace, delays every client; the slow log finds them and SCAN replaces KEYS.',
    'I/O threads (io-threads, default 1) only read, parse and write; background threads and a forked child do slow work that is not a command.',
  ],
  further: [
    {
      label: 'Diagnosing latency issues',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/',
    },
    { label: 'SLOWLOG GET', href: 'https://redis.io/docs/latest/commands/slowlog-get/' },
    { label: 'INFO', href: 'https://redis.io/docs/latest/commands/info/' },
    {
      label: 'Redis 8.0 release notes',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/stack-with-enterprise/release-notes/redisce/redisos-8.0-release-notes/',
    },
  ],
};

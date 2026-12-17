import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: the back floor is the main thread's queue of commands, in arrival order (tile 1 runs first), as in
 * "Why one thread is fast enough". Clients A, B and C stand behind it as pillars, with redis-cli, or later the
 * forked child, on the right; an arrow runs from each waiting command to its client. The middle floor is the slow log, one block per entry; the
 * front floor is the latency monitor, one block per event that has recorded a spike.
 */

const LOG_Y = 2.5;
const MON_Y = 5;

type Who = 'A' | 'B' | 'C' | 'cli';
const X: Record<Who, number> = { A: 0.4, B: 1.8, C: 3.2, cli: 4.6 };
const NAME: Record<Who, string> = { A: 'client A', B: 'client B', C: 'client C', cli: 'redis-cli' };

const client = (w: Who, focus = false): Block =>
  pillar(`c${w}`, X[w], -1.9, NAME[w], { kind: R.client, h: 1.3, focus });
const clients = (focus: Who[] = [], withCli = false) =>
  (['A', 'B', 'C', ...(withCli ? ['cli' as const] : [])] as Who[]).map((w) => client(w, focus.includes(w)));
const child = (focus = false) => pillar('child', 4.6, -1.9, 'child', { kind: R.helper, h: 1.1, focus });

type State = 'running' | 'waiting';
interface Cmd {
  id: string;
  tile: number;
  label: string;
  who: Who;
  text: string;
  state: State;
}
const cmd = (id: string, tile: number, label: string, who: Who, text: string, state: State): Cmd => ({
  id,
  tile,
  label,
  who,
  text,
  state,
});
const queue = (cmds: Cmd[], focus = true): Block[] =>
  cmds.map((c) => tup(c.id, c.tile, c.state === 'running' ? R.value : R.pending, c.label, { focus }));
const owners = (cmds: Cmd[]): Link[] =>
  cmds
    .filter((c) => c.state !== 'running')
    .map((c) => ({ id: `o-${c.id}`, from: c.id, to: `c${c.who}`, kind: 'points' as const }));
const cmdRows = (cmds: Cmd[]): InspectorRow[] =>
  cmds.map((c) =>
    c.state === 'running'
      ? row([NAME[c.who], c.text, 'running now'], 'live', 'running')
      : row([NAME[c.who], c.text, 'waiting behind it'], 'warning', 'blocked'),
  );

/** KEYS * from A, holding up a GET from B and C. */
const STALL = [
  cmd('k1', 1, 'KEYS', 'A', 'KEYS *', 'running'),
  cmd('k2', 2, 'GET', 'B', 'GET user:42:name', 'waiting'),
  cmd('k3', 3, 'GET', 'C', 'GET cart:7', 'waiting'),
];

const logKeys = (focus = false) => tup('s1', 1, R.key, 'KEYS', { y0: LOG_Y, focus });
const event = (id: string, tile: number, label: string, focus = false, kind: Block['kind'] = R.other) =>
  tup(id, tile, kind, label, { y0: MON_Y, focus });

const slowRow = (n: number, text: string, us: string) => row([`slow log #${n}`, text, us], 'key', 'logged');
const evRow = (name: string, latest: string, max: string) =>
  row([`event ${name}`, `latest ${latest}`, `max ${max}`], 'neutral', 'spike');

export const lesson: Lesson = {
  slug: 'slow-commands',
  module: 'app',
  title: 'Finding the command that stalls Redis',
  summary:
    'Replies sometimes take a third of a second. Watch the tools that find out why: a round-trip probe, the slow log, per-command statistics, the fork time and the latency monitor, then the fix and the check that it worked. This is SLOWLOG, LATENCY and INFO.',
  minutes: 11,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Why one thread is fast enough', 'One big key blocks everyone'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 4, rows: 1, numbers: false, label: 'main thread' },
      { x: 0, y: LOG_Y, cols: 4, rows: 1, numbers: false, label: 'slow log' },
      { x: 0, y: MON_Y, cols: 4, rows: 1, numbers: false, label: 'latency monitor' },
    ],
    legend: legend(
      ['client', 'client'],
      ['pending', 'waiting'],
      ['value', 'running'],
      ['key', 'slow log entry'],
      ['other', 'latency spike'],
      ['helper', 'forked child'],
      ['gone', 'reset'],
    ),
    inspector: {
      title: 'What the tools report',
      hint: 'times and IDs are examples; run the commands on a test server to see yours',
      columns: ['source', 'what', 'detail'],
    },
    steps: [
      {
        title: 'Slow replies, seen from outside',
        body: `<p>Users report that pages sometimes hang for a third of a second. <em>Latency</em> here means the time from sending a command to receiving its reply. Measure it from outside first: <code>redis-cli --latency</code> sends <code>PING</code> over and over and prints the minimum, maximum and average round trip.</p>
<p>A maximum far above the average means something stops the server now and then. Commands queue behind it, and the probe's <code>PING</code> waits too.</p>`,
        code: `redis-cli --latency
# min, max and avg round trip in milliseconds, and the number of samples
redis-cli --latency-history
# the same, one line every 15 seconds`,
        ...(() => {
          const cmds = [...STALL, cmd('k4', 4, 'PING', 'cli', 'PING', 'waiting')];
          return {
            blocks: [...clients(['cli'], true), ...queue(cmds)],
            links: owners(cmds),
            rows: cmdRows(cmds),
          };
        })(),
      },
      {
        title: 'Rule out the machine first',
        body: `<p>Redis cannot answer faster than its host lets it run. <code>redis-cli --intrinsic-latency 100</code> measures the <em>intrinsic latency</em>: the longest time the kernel keeps a process off the CPU. It runs for 100 seconds on the server's own machine and connects to no Redis at all.</p>
<p>The Redis docs show 115 µs on a physical server and 9.7 ms on a busy virtual machine. A value near your stall means the problem is the host, not a command.</p>`,
        code: `# on the Redis host itself:
redis-cli --intrinsic-latency 100
# Max latency so far: 83 microseconds.
# Max latency so far: 115 microseconds.   ← for example`,
        blocks: [...clients(['cli'], true), ...queue(STALL, false)],
        links: owners(STALL),
        rows: [row(['redis-cli', '--intrinsic-latency 100', 'max 115 µs'], 'neutral', 'host only')],
      },
      {
        title: 'The slow log catches KEYS',
        body: `<p>The <em>slow log</em> records every command whose execution took longer than <code>slowlog-log-slower-than</code>: 10,000 µs (10 ms) by default. It counts only the time the command ran, not the network or the wait in the queue. It keeps the last 128 entries (<code>slowlog-max-len</code>) and drops the oldest.</p>
<p>Each entry holds an ID, the Unix time, the duration in microseconds, the arguments, and the client's address and name. Here it shows <code>KEYS *</code> took 310 ms.</p>`,
        code: `redis-cli SLOWLOG GET 1
# 1) 1) (integer) 14              ← entry ID
#    2) (integer) 1765880000      ← Unix time
#    3) (integer) 310412          ← microseconds, for example
#    4) 1) "KEYS"  2) "*"
#    5) "10.0.0.7:52144"
#    6) "web-1"`,
        ask: {
          kind: 'choose',
          prompt:
            "Redis can log every command that took over 10 ms. <code>KEYS *</code> ran for 310 ms while B's <code>GET user:42:name</code> waited behind it. Is the GET logged?",
          options: ['Yes, it waited over 10 ms', 'No, it ran in microseconds', 'Yes, marked as blocked by KEYS'],
          answer: 1,
          explain:
            'The slow log times only the command itself, not the network or the wait in the queue, so a GET that ran in microseconds stays out however long it waited.',
        },
        ...(() => {
          const cmds = [
            cmd('k2', 1, 'GET', 'B', 'GET user:42:name', 'running'),
            cmd('k3', 2, 'GET', 'C', 'GET cart:7', 'waiting'),
          ];
          return {
            blocks: [...clients(), ...queue(cmds, false), logKeys(true)],
            links: owners(cmds),
            rows: [slowRow(14, 'KEYS *', '310412 µs'), ...cmdRows(cmds)],
          };
        })(),
      },
      {
        title: 'Who sent it: client names',
        body: `<p>An address like <code>10.0.0.7:52144</code> changes with every connection. A <em>client name</em>, set by the app with <code>CLIENT SETNAME</code> and offered by most client libraries as an option, says which service sent the command.</p>
<p><code>CLIENT LIST</code> prints one line per connection: its name, how long it has been open (<code>age</code>), seconds since its last command (<code>idle</code>) and that command (<code>cmd</code>). Here <code>web-1</code> is client A, and its code calls <code>KEYS</code>.</p>`,
        code: `redis-cli CLIENT LIST
# id=7 addr=10.0.0.7:52144 … name=web-1 age=3600 idle=0 … cmd=keys …   ← for example
# the app names its own connection once, after connecting:
# CLIENT SETNAME web-1`,
        blocks: [...clients(['A']), logKeys(true)],
        links: [{ id: 'who', from: 's1', to: 'cA', kind: 'points' }],
        rows: [
          slowRow(14, 'KEYS * from 10.0.0.7:52144', 'name web-1'),
          row(['CLIENT LIST', 'name=web-1 cmd=keys', 'client A'], 'live', 'found'),
        ],
      },
      {
        title: 'Which commands cost most overall',
        body: `<p>The slow log shows single long calls. Many medium calls can cost more in total. <code>INFO commandstats</code> lists, per command, the number of calls, the total microseconds and the average per call.</p>
<p><code>INFO latencystats</code> adds <em>percentiles</em> per command: p99 is the time that 99 of every 100 calls stayed under. By default it reports p50, p99 and p99.9. Look for a command whose p99.9 is far above its p50.</p>`,
        code: `redis-cli INFO commandstats | grep -E 'keys|hgetall'
redis-cli INFO latencystats
# latency_percentiles_usec_get:p50=1.003,p99=3.007,p99.9=10.047   ← for example
# latency_percentiles_usec_hgetall:p50=5.023,p99=8028.159,p99.9=60030.975`,
        blocks: [...clients(), logKeys()],
        rows: [
          row(['latencystats', 'get', 'p99 3 µs'], 'live', 'fine'),
          row(['latencystats', 'hgetall', 'p99 8 ms, p99.9 60 ms'], 'warning', 'look here'),
          slowRow(14, 'KEYS *', '310412 µs'),
        ],
      },
      {
        title: 'Stalls that are not commands',
        body: `<p>To save a snapshot, Redis calls <em>fork</em>, which starts a child process with a copy of the parent's memory map. The call runs on the main thread and copies the page table: about 48 MB for a 24 GB instance, by the docs' own sum. Every client waits meanwhile.</p>
<p>A save started on schedule is not a command, so the slow log never shows it. <code>INFO stats</code> keeps the last fork's duration in <code>latest_fork_usec</code>.</p>`,
        code: `redis-cli BGSAVE
# Background saving started
redis-cli INFO stats | grep latest_fork_usec
# latest_fork_usec:21480   ← microseconds, for example`,
        ...(() => {
          const cmds = [
            cmd('k5', 1, 'GET', 'B', 'GET user:42:name', 'waiting'),
            cmd('k6', 2, 'GET', 'C', 'GET cart:7', 'waiting'),
          ];
          return {
            blocks: [...clients(), ...queue(cmds), logKeys(), child(true)],
            links: owners(cmds),
            rows: [row(['INFO stats', 'latest_fork_usec', '21480 µs'], 'warning', 'fork'), ...cmdRows(cmds)],
          };
        })(),
      },
      {
        title: 'Turn on the latency monitor',
        body: `<p>The <em>latency monitor</em> records any event that blocks the main thread for longer than a threshold: commands, fork, expiry and eviction cycles, AOF writes and fsyncs. It is off by default: <code>latency-monitor-threshold</code> is 0. Set it in milliseconds, here 100.</p>
<p><code>LATENCY LATEST</code> then lists each event that had a spike, with the time of the latest one, its milliseconds and the highest ever seen.</p>`,
        code: `redis-cli CONFIG SET latency-monitor-threshold 100
redis-cli LATENCY LATEST
# 1) 1) "command"  2) (integer) 1765880000  3) (integer) 310  4) (integer) 310
# 2) 1) "fork"     2) (integer) 1765880420  3) (integer) 120  4) (integer) 120
#    ← for example`,
        ask: {
          kind: 'choose',
          prompt:
            'Redis can record anything that blocks its main thread longer than <code>latency-monitor-threshold</code> milliseconds. Left at its default, 0, what does it record about a 120 ms fork?',
          options: ['The fork, since 0 sets no limit', 'Nothing, since 0 turns it off', 'Only the slowest fork so far'],
          answer: 1,
          explain:
            'A threshold of 0 turns the latency monitor off, so it records nothing until you set a threshold in milliseconds, such as 100.',
        },
        blocks: [...clients(), logKeys(), event('ev1', 1, 'cmd', true), event('ev2', 2, 'fork', true)],
        rows: [evRow('command', '310 ms', '310 ms'), evRow('fork', '120 ms', '120 ms')],
      },
      {
        title: 'History and a doctor',
        body: `<p>Each event keeps a short <em>time series</em>: the last 160 spikes, each a Unix time and milliseconds. Spikes in the same second merge into one, the largest. <code>LATENCY HISTORY</code> prints them, so you can match a spike to a deploy or a cron job.</p>
<p><code>LATENCY DOCTOR</code> reads all of it and writes a report in plain English, with likely causes and advice. <code>LATENCY RESET</code> clears the data.</p>`,
        code: `redis-cli LATENCY HISTORY command
# 1) 1) (integer) 1765879100  2) (integer) 290
# 2) 1) (integer) 1765880000  2) (integer) 310   ← for example
redis-cli LATENCY DOCTOR`,
        blocks: [
          ...clients(),
          logKeys(),
          event('ev1', 1, 'cmd', true),
          event('ev2', 2, 'fork'),
          event('ev3', 3, 'exp', true),
        ],
        rows: [
          evRow('command', '310 ms', '310 ms'),
          evRow('fork', '120 ms', '120 ms'),
          evRow('expire-cycle', '105 ms', '105 ms'),
        ],
      },
      {
        title: 'Fix the cause, check again',
        body: `<p>Replace the slow calls: <code>SCAN</code> instead of <code>KEYS</code>, <code>HSCAN</code> instead of <code>HGETALL</code> on a hash with a million fields, <code>UNLINK</code> instead of <code>DEL</code>, which frees a big value on a background thread. <code>redis-cli --bigkeys</code> finds big keys with <code>SCAN</code>, safe on a live server.</p>
<p>Then reset both logs and watch. If nothing new appears after a busy day, the stall is gone.</p>`,
        code: `redis-cli --bigkeys
# Biggest hash found "cart:archive" has 1000000 fields   ← for example
redis-cli SLOWLOG RESET
redis-cli LATENCY RESET`,
        ...(() => {
          const cmds = [
            cmd('k7', 1, 'SCAN', 'A', 'SCAN 0 COUNT 100', 'running'),
            cmd('k8', 2, 'GET', 'B', 'GET user:42:name', 'waiting'),
          ];
          return {
            blocks: [
              ...clients(['A']),
              ...queue(cmds),
              tup('s1', 1, R.gone, 'KEYS', { y0: LOG_Y, focus: true }),
              event('ev1', 1, 'cmd', true, R.gone),
            ],
            links: owners(cmds),
            rows: [
              row(['client A', 'SCAN 0 COUNT 100', 'a few µs per call'], 'live', 'running'),
              row(['slow log', 'SLOWLOG RESET', 'empty'], 'dead', 'reset'),
              row(['latency monitor', 'LATENCY RESET', 'empty'], 'dead', 'reset'),
            ],
          };
        })(),
      },
    ],
  },
  takeaways: [
    'redis-cli --latency measures round trips from outside; --intrinsic-latency, run on the host, shows the floor the machine itself sets.',
    'The slow log records commands whose execution alone took over slowlog-log-slower-than (10,000 µs by default), with arguments, client address and client name; it keeps the last 128.',
    'INFO commandstats and INFO latencystats show which command types cost most in total and in their slowest percentiles.',
    'Forks for snapshots, expiry and eviction cycles and AOF writes stall the main thread without being commands; the latency monitor, off until latency-monitor-threshold is set, records them.',
    'Fix the cause (SCAN, HSCAN, UNLINK, smaller keys), reset SLOWLOG and LATENCY, and check that the spikes stay away.',
  ],
  further: [
    {
      label: 'Diagnosing latency issues',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/',
    },
    {
      label: 'Redis latency monitoring',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency-monitor/',
    },
    { label: 'SLOWLOG GET', href: 'https://redis.io/docs/latest/commands/slowlog-get/' },
    { label: 'INFO (commandstats, latencystats)', href: 'https://redis.io/docs/latest/commands/info/' },
  ],
};

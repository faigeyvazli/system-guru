import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: three Redis servers that received the same six writes, w1 to w6, one floor each (back to front: RDB only,
 * AOF with everysec, AOF with always), one tile per write in time order. Each server stands as a pillar at the left
 * end of its floor and greys out when it crashes. A write is teal while it is only in memory, amber while it sits in
 * the kernel's page cache, the file colour once it is on the disk, and dashed when a crash lost it. The clock times
 * in the text are an example timeline, not a measurement.
 */

type Setup = 'rdb' | 'sec' | 'all';
const Y = { rdb: 0, sec: 3, all: 6 } as const;
const NAME = { rdb: 'RDB only', sec: 'AOF everysec', all: 'AOF always' } as const;

/** m = only in memory, p = page cache, d = on disk, x = lost. */
type S = 'm' | 'p' | 'd' | 'x';
const KIND = { m: R.value, p: R.pending, d: R.file, x: R.gone } as const;

/** One floor's six writes from a pattern such as 'dmmmmm'; '.' leaves the tile empty. */
const writes = (s: Setup, pattern: string, focus = ''): Block[] =>
  [...pattern].flatMap((c, i) =>
    c === '.' ? [] : [tup(`${s}${i + 1}`, i + 1, KIND[c as S], `w${i + 1}`, { y0: Y[s], focus: focus[i] === '*' })],
  );

const server = (s: Setup, down = false, focus = false): Block =>
  pillar(`srv-${s}`, -1.3, Y[s] + 0.2, s === 'rdb' ? 'rdb' : s === 'sec' ? 'everysec' : 'always', {
    kind: down ? R.gone : R.server,
    h: 1.1,
    focus,
  });
const servers = (down = false, focus: Setup[] = []): Block[] =>
  (['rdb', 'sec', 'all'] as const).map((s) => server(s, down, focus.includes(s)));

const setupRow = (s: Setup, disk: string, notYet: string, lost: string, state: InspectorRow['state'], label: string) =>
  row([NAME[s], disk, notYet, lost], state, label);

/** The state just before the crash, setup by setup. */
const BEFORE = { rdb: 'dmmmmm', sec: 'ddddpp', all: 'dddddd' } as const;

export const lesson: Lesson = {
  slug: 'what-a-crash-costs',
  module: 'persistence',
  title: 'What a crash can cost you',
  summary:
    'Send the same six writes to three servers, one with snapshots only, one with an append-only file synced every second and one synced before every reply, then crash the process and cut the power. See how many writes each one loses, and what a clean shutdown and WAITAOF change. This is RDB versus AOF durability.',
  minutes: 9,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['A snapshot taken by a copy of the process', 'A diary of every write', 'Keeping the diary short'],
  scene: {
    floors: [
      { x: 0, y: Y.rdb, cols: 6, rows: 1, label: 'RDB only' },
      { x: 0, y: Y.sec, cols: 6, rows: 1, label: 'AOF everysec' },
      { x: 0, y: Y.all, cols: 6, rows: 1, label: 'AOF always' },
    ],
    legend: legend(
      ['value', 'only in memory'],
      ['pending', 'in page cache'],
      ['file', 'on disk'],
      ['gone', 'lost'],
      ['server', 'server'],
    ),
    inspector: {
      title: 'Where the six writes are',
      hint: 'w1 at 11:58, w2 to w6 between 12:01 and 12:04; an example timeline',
      columns: ['setup', 'on disk', 'not on disk yet', 'lost'],
    },
    steps: [
      {
        title: 'Six writes, three setups',
        body: `<p>Three servers get the same six writes. The first has the default snapshots and no AOF. The second adds the AOF with the default <code>appendfsync everysec</code>. The third uses <code>appendfsync always</code>.</p>
<p>Write w1 arrived at 11:58. Writes w2 to w6 came between 12:01 and 12:04, the last one a fraction of a second ago. Every write lives in memory first. The question in this lesson is which of them are also on the disk.</p>`,
        code: `# redis.conf of each server
save 3600 1 300 100 60 10000                # all three (the default)
appendonly yes                              # the second and third
appendfsync everysec                        # the second
appendfsync always                          # the third`,
        blocks: servers(false, ['rdb', 'sec', 'all']),
        rows: [
          setupRow('rdb', '?', '?', '?', 'neutral', 'running'),
          setupRow('sec', '?', '?', '?', 'neutral', 'running'),
          setupRow('all', '?', '?', '?', 'neutral', 'running'),
        ],
      },
      {
        title: 'RDB: up to the last save',
        body: `<p>The last snapshot ran at 12:00, after w1. Since then 40 keys changed. That is below 100 changes in 5 minutes and below 10,000 in 60 seconds, so the next save point is the hourly one: 13:00.</p>
<p>So <code>dump.rdb</code> holds w1, and w2 to w6 exist only in memory. With few writes, the default save points can leave up to an hour of writes outside the file; with many, a few minutes.</p>`,
        code: `redis-cli INFO persistence | grep -E 'rdb_changes_since_last_save|rdb_last_save_time'
# for example: rdb_changes_since_last_save:40
#              rdb_last_save_time:1765886400`,
        blocks: [...servers(false, ['rdb']), ...writes('rdb', BEFORE.rdb, '******')],
        rows: [setupRow('rdb', 'w1', 'w2–w6', '—', 'expiring', 'at risk')],
      },
      {
        title: 'everysec: a second behind',
        body: `<p>On the second server every write was appended to the AOF before its reply. The background thread last ran fsync 0.6 seconds ago, which put w1 to w4 on the disk.</p>
<p>Writes w5 and w6 are written but not fsynced: they sit in the kernel's page cache. At any moment, about the last second of writes is in that state, up to about 2 seconds when the disk is slow.</p>`,
        code: `redis-cli INFO persistence | grep -E 'aof_last_write_status|aof_delayed_fsync'
# aof_last_write_status:ok
# aof_delayed_fsync:0`,
        blocks: [...servers(false, ['sec']), ...writes('rdb', BEFORE.rdb), ...writes('sec', BEFORE.sec, '******')],
        rows: [
          setupRow('rdb', 'w1', 'w2–w6', '—', 'expiring', 'at risk'),
          setupRow('sec', 'w1–w4', 'w5, w6', '—', 'expiring', 'at risk'),
        ],
      },
      {
        title: 'always: on disk before the reply',
        body: `<p>The third server fsyncs before it sends any reply. Every write whose OK reached the client is already on the disk, so all six are safe.</p>
<p>The price is speed: each pass of the event loop waits for the disk. A write that has run but whose reply is not sent yet can still be lost, but its client never heard OK, so it knows to treat the write as not done.</p>`,
        code: `redis-cli CONFIG GET appendfsync
# 2) "always"`,
        blocks: [
          ...servers(false, ['all']),
          ...writes('rdb', BEFORE.rdb),
          ...writes('sec', BEFORE.sec),
          ...writes('all', BEFORE.all, '******'),
        ],
        rows: [
          setupRow('rdb', 'w1', 'w2–w6', '—', 'expiring', 'at risk'),
          setupRow('sec', 'w1–w4', 'w5, w6', '—', 'expiring', 'at risk'),
          setupRow('all', 'w1–w6', '—', '—', 'chunk', 'safe'),
        ],
      },
      {
        title: 'The process dies, the machine lives',
        body: `<p>Now <code>kill -9</code> stops each Redis process at 12:04, with no chance to save. The operating system keeps running, and with it the page cache: the kernel writes w5 and w6 to the AOF on its own.</p>
<p>So both AOF servers come back with all six writes; redis.conf puts the worst case for this kind of crash at one write. The RDB server loads <code>dump.rdb</code> and comes back with w1 only.</p>`,
        code: `pkill -9 redis-server     # a process crash, not a power cut
redis-server               # restart: loads the AOF if on, else dump.rdb`,
        ask: {
          kind: 'pick',
          prompt:
            'At 12:04 <code>kill -9</code> stops the Redis process on every server, but the machine keeps running. Click the newest write the everysec server still has after its restart.',
          answer: 'sec6',
          explain:
            'The page cache belongs to the kernel, not to Redis, so the kernel still writes w5 and w6 to the AOF, and the restart replays all six.',
        },
        blocks: [
          ...servers(true),
          ...writes('rdb', 'dxxxxx', '.*****'),
          ...writes('sec', 'dddddd', '....**'),
          ...writes('all', BEFORE.all),
        ],
        rows: [
          setupRow('rdb', 'w1', '—', 'w2–w6', 'dead', 'lost 5'),
          setupRow('sec', 'w1–w6', '—', '—', 'chunk', 'safe'),
          setupRow('all', 'w1–w6', '—', '—', 'chunk', 'safe'),
        ],
      },
      {
        title: 'The power fails',
        body: `<p>Back to 12:04, and this time the whole machine loses power. RAM is wiped, page cache included. Only what is on the disk survives.</p>
<p>The RDB server again loses w2 to w6. The everysec server loses w5 and w6, its last second. The always server loses nothing it confirmed. This is the gap the setting buys: from up to an hour, to about a second, to none.</p>`,
        code: `# after the power comes back
redis-cli INFO persistence | grep aof_enabled
redis-cli DBSIZE            # compare with what the app expects`,
        blocks: [
          ...servers(true),
          ...writes('rdb', 'dxxxxx', '.*****'),
          ...writes('sec', 'ddddxx', '....**'),
          ...writes('all', BEFORE.all),
        ],
        rows: [
          setupRow('rdb', 'w1', '—', 'w2–w6', 'dead', 'lost 5'),
          setupRow('sec', 'w1–w4', '—', 'w5, w6', 'dead', 'lost 2'),
          setupRow('all', 'w1–w6', '—', '—', 'chunk', 'safe'),
        ],
      },
      {
        title: 'A clean shutdown loses nothing',
        body: `<p>A planned stop is different. <code>SHUTDOWN</code>, or the <code>SIGTERM</code> signal that service managers send, first fsyncs the AOF if it is on, then saves a final snapshot if any save point is set.</p>
<p>So after a clean stop all three servers come back with all six writes. Losses come only from crashes and power cuts, never from a normal restart. That is also why <code>kill -9</code> is the wrong way to stop Redis.</p>`,
        code: `redis-cli SHUTDOWN       # fsync the AOF, save dump.rdb, exit
# the log says: "Saving the final RDB snapshot before exiting."`,
        ask: {
          kind: 'choose',
          prompt:
            'Back at 12:04, the RDB-only server, with its default save points, is stopped with <code>SHUTDOWN</code> instead. How many of the six writes does it have after the restart?',
          options: ['All six writes', 'Only w1, as after a crash', 'w1 to w4, as with everysec'],
          answer: 0,
          explain:
            'With a save point set, <code>SHUTDOWN</code> saves a final snapshot before it exits, so <code>dump.rdb</code> holds every write up to that moment.',
        },
        blocks: [
          ...servers(),
          ...writes('rdb', BEFORE.all, '.*****'),
          ...writes('sec', BEFORE.all, '....**'),
          ...writes('all', BEFORE.all),
        ],
        rows: [
          setupRow('rdb', 'w1–w6', '—', '—', 'chunk', 'safe'),
          setupRow('sec', 'w1–w6', '—', '—', 'chunk', 'safe'),
          setupRow('all', 'w1–w6', '—', '—', 'chunk', 'safe'),
        ],
      },
      {
        title: 'WAITAOF: wait for this write',
        body: `<p>Some writes matter more than others. On the everysec server, a client can follow an important write with <em>WAITAOF</em>, added in Redis 7.2. It blocks that client until its earlier writes are fsynced, then returns how many servers confirmed.</p>
<p>The other clients keep the speed of everysec. The client that waited knows w6 is on the disk. <code>WAITAOF</code> can also wait for replicas, which a later module covers.</p>`,
        code: `redis-cli
> SET order:77 paid
> WAITAOF 1 0 0          # 1 local fsync, 0 replicas, no timeout
1) (integer) 1
2) (integer) 0`,
        blocks: [
          ...servers(false, ['sec']),
          ...writes('rdb', BEFORE.rdb),
          ...writes('sec', 'ddddpd', '.....*'),
          ...writes('all', BEFORE.all),
        ],
        rows: [
          setupRow('rdb', 'w1', 'w2–w6', '—', 'expiring', 'at risk'),
          setupRow('sec', 'w1–w4, w6', 'w5', '—', 'expiring', 'w6 safe'),
          setupRow('all', 'w1–w6', '—', '—', 'chunk', 'safe'),
        ],
      },
      {
        title: 'Choose what you can lose',
        body: `<p>A pure cache can run with no persistence at all and lose everything on restart. Snapshots alone suit data you can rebuild if the last hour goes missing. The AOF with everysec costs about a second; always costs speed.</p>
<p>The Redis docs suggest RDB and AOF together if you want safety close to PostgreSQL's: snapshots for backups and fast restarts, the AOF for the last writes. When both are on, a restart loads the AOF.</p>`,
        code: `# redis.conf for "lose at most about a second"
save 3600 1 300 100 60 10000
appendonly yes
appendfsync everysec`,
        blocks: [
          ...servers(),
          ...writes('rdb', 'dxxxxx'),
          ...writes('sec', 'ddddxx'),
          ...writes('all', BEFORE.all, '******'),
        ],
        rows: [
          setupRow('rdb', 'w1', '—', 'w2–w6', 'dead', 'up to 1 h'),
          setupRow('sec', 'w1–w4', '—', 'w5, w6', 'dead', 'about 1 s'),
          setupRow('all', 'w1–w6', '—', '—', 'chunk', 'none'),
        ],
      },
    ],
  },
  takeaways: [
    'With snapshots only, a crash loses every write since the last save; with the default save points and few writes, that can be up to an hour.',
    'With appendfsync everysec, a power cut loses about the last second of writes, up to about 2 seconds on a slow disk; a crash of only the Redis process loses at most one write.',
    'With appendfsync always, every write is on the disk before its reply, so no confirmed write is lost; every event loop pass waits for the disk.',
    'SHUTDOWN and SIGTERM fsync the AOF and save a final snapshot, so a clean restart loses nothing; kill -9 is a crash.',
    'WAITAOF (Redis 7.2+) lets one client wait until its writes are fsynced while the rest keep everysec speed.',
  ],
  further: [
    { label: 'Redis persistence', href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/' },
    { label: 'WAITAOF', href: 'https://redis.io/docs/latest/commands/waitaof/' },
    { label: 'SHUTDOWN', href: 'https://redis.io/docs/latest/commands/shutdown/' },
    { label: 'redis.conf: APPEND ONLY MODE', href: 'https://github.com/redis/redis/blob/unstable/redis.conf' },
  ],
};

import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage, back to front: the app and the Redis server stand behind everything as pillars. The keyspace floor on the
 * left holds three keys; the small floor beside it is aof_buf, the buffer in Redis's memory where a command's record
 * waits after the command ran. The disk floor in front is the incremental AOF file, one tile per record, oldest on
 * the left. A record there is amber while it has only been handed to the operating system (written, not fsynced)
 * and turns to the file colour once fsync has put it on the disk. The fsync pillar left of the file is the background
 * thread. Values, timestamps and sizes in the code panel are examples.
 */

const KEY_Y = 0;
const BUF_X = 4;
const DISK_Y = 3;

type Key = 'hits' | 'cart' | 'sess';
const KEY_TILE = { hits: 1, cart: 2, sess: 3 } as const;
const key = (k: Key, focus = false): Block =>
  tup(`k-${k}`, KEY_TILE[k], k === 'sess' ? R.ttl : R.value, k, { y0: KEY_Y, focus });
const keys = (list: Key[], focus: Key[] = []): Block[] => list.map((k) => key(k, focus.includes(k)));

interface Rec {
  id: string;
  label: string;
  text: string;
}
const REC = {
  r1: { id: 'r1', label: 'INCR', text: 'INCR hits' },
  r2: { id: 'r2', label: 'SET', text: 'SET cart "3 items"' },
  r3: { id: 'r3', label: 'INCR', text: 'INCR hits' },
  r4: { id: 'r4', label: 'INCR', text: 'INCR hits' },
  r5: { id: 'r5', label: 'SET', text: 'SET sess "u42" PXAT 1765880060000' },
} satisfies Record<string, Rec>;
type RecId = keyof typeof REC;
type Where = 'buf' | 'written' | 'synced';
const ORDER: RecId[] = ['r1', 'r2', 'r3', 'r4', 'r5'];

/** Records in buffer, written to the OS, or fsynced; tile = place in the file (or in aof_buf). */
const recs = (state: Partial<Record<RecId, Where>>, focus: RecId[] = []): Block[] => {
  let bufTile = 0;
  return ORDER.flatMap((id, i) => {
    const where = state[id];
    if (!where) return [];
    const r = REC[id];
    const f = focus.includes(id);
    if (where === 'buf') return [tup(id, ++bufTile, R.other, r.label, { x0: BUF_X, y0: KEY_Y, focus: f })];
    return [tup(id, i + 1, where === 'synced' ? R.file : R.pending, r.label, { y0: DISK_Y, focus: f })];
  });
};
const recRows = (state: Partial<Record<RecId, Where>>): InspectorRow[] =>
  ORDER.flatMap((id) => {
    const where = state[id];
    if (!where) return [];
    if (where === 'buf')
      return [row([REC[id].text, 'aof_buf (Redis memory)', 'command already ran'], 'neutral', 'buffer')];
    if (where === 'written')
      return [row([REC[id].text, 'incr file, OS page cache', 'not on the disk yet'], 'new', 'written')];
    return [row([REC[id].text, 'incr file, on disk', 'survives a power cut'], 'chunk', 'fsynced')];
  });

const app = (focus = false) => pillar('app', -0.4, -1.9, 'app', { kind: R.client, h: 1.2, focus });
const redis = (focus = false) => pillar('redis', 1.4, -1.9, 'redis', { kind: R.server, h: 1.5, focus });
const fsync = (focus = false) => pillar('fsync', -1.3, 3.1, 'fsync', { kind: R.helper, h: 1.1, focus });

const runs = (k: Key): Link => ({ id: `run-${k}`, from: 'app', to: `k-${k}`, kind: 'points' });

export const lesson: Lesson = {
  slug: 'append-only-file',
  module: 'persistence',
  title: 'A diary of every write',
  summary:
    'Follow one write from the command to the disk: Redis runs it, adds it to a log file, hands the file to the operating system and has it flushed to the disk once a second, or before every reply, or when the kernel likes. This is the append-only file, the AOF, and its appendfsync setting.',
  minutes: 11,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Why one thread is fast enough', 'A snapshot taken by a copy of the process'],
  scene: {
    floors: [
      { x: 0, y: KEY_Y, cols: 3, rows: 1, numbers: false, label: 'keyspace' },
      { x: BUF_X, y: KEY_Y, cols: 2, rows: 1, numbers: false, label: 'aof_buf' },
      { x: 0, y: DISK_Y, cols: 6, rows: 1, numbers: false, label: 'incr AOF file' },
    ],
    legend: legend(
      ['value', 'key'],
      ['ttl', 'key with a TTL'],
      ['other', 'in aof_buf'],
      ['pending', 'written, not fsynced'],
      ['file', 'fsynced'],
      ['helper', 'fsync thread'],
      ['client', 'app'],
    ),
    inspector: {
      title: 'Records of the append-only file',
      hint: 'see them with <code>cat appendonlydir/*.incr.aof</code>; timestamps are examples',
      columns: ['record', 'where', 'note'],
    },
    steps: [
      {
        title: 'Turning the diary on',
        body: `<p>A snapshot loses every write since the last save. The <em>append-only file</em>, or AOF, closes that gap: Redis adds every command that changes data to the end of a file, and on restart it runs them all again.</p>
<p>It is off by default (<code>appendonly no</code>). Turn it on with <code>CONFIG SET</code> on a running server: the docs warn that only editing the config and restarting can lose data. The files live in <code>appendonlydir</code>; the next lesson explains each one.</p>`,
        code: `redis-cli CONFIG GET appendonly    # 2) "no"
redis-cli CONFIG SET appendonly yes
ls appendonlydir
# appendonly.aof.1.base.rdb  appendonly.aof.1.incr.aof  appendonly.aof.manifest`,
        blocks: [app(), redis(true), ...keys(['hits', 'cart'])],
        rows: [row(['appendonly.aof.1.incr.aof', 'disk', 'empty, ready for records'], 'neutral', 'open')],
      },
      {
        title: 'The command runs first',
        body: `<p>The app sends <code>INCR hits</code>. The main thread runs it, so <code>hits</code> goes from 41 to 42 in memory. Only then does Redis add a record of the command to <em>aof_buf</em>, a buffer in its own memory.</p>
<p>PostgreSQL does it the other way round: its lesson "Write the diary first" shows a log record written before the page changes. Redis logs after the command ran, so a command that fails or changes nothing never reaches the file.</p>`,
        code: `redis-cli INCR hits
# (integer) 42`,
        blocks: [app(true), redis(), ...keys(['hits', 'cart'], ['hits']), ...recs({ r1: 'buf' }, ['r1'])],
        links: [runs('hits')],
        rows: recRows({ r1: 'buf' }),
      },
      {
        title: 'Written before the reply',
        body: `<p>Before the event loop sends replies, Redis writes the whole buffer to the incr file with one <code>write</code> call. Then the app gets its 42.</p>
<p>But <code>write</code> only hands the bytes to the operating system. They sit in the <em>page cache</em>, the kernel's copy of the file in RAM, and reach the disk later. If only the Redis process dies now, the kernel still has the record and writes it out. If the machine loses power, the record is gone.</p>`,
        code: `redis-cli INFO persistence | grep aof_buffer_length
# aof_buffer_length:0      (the buffer was written out)`,
        blocks: [app(), redis(), ...keys(['hits', 'cart']), ...recs({ r1: 'written' }, ['r1'])],
        rows: recRows({ r1: 'written' }),
      },
      {
        title: 'Records are plain RESP',
        body: `<p>The app sets <code>cart</code>, and a second record follows the first. Each record is the command in <em>RESP</em>, the same text format clients use to send commands: the number of arguments, then each argument with its length.</p>
<p>You can read the file with <code>cat</code>. The first record of a file is a <code>SELECT</code> that names the database. Because the format is so simple, a damaged end of the file is easy to find and cut off.</p>`,
        code: `redis-cli SET cart "3 items"
cat appendonlydir/appendonly.aof.1.incr.aof
# *2 $6 SELECT $1 0
# *2 $4 INCR $4 hits
# *3 $3 SET $4 cart $7 3 items      (one line per value; shortened here)`,
        blocks: [
          app(true),
          redis(),
          ...keys(['hits', 'cart'], ['cart']),
          ...recs({ r1: 'written', r2: 'written' }, ['r2']),
        ],
        links: [runs('cart')],
        rows: recRows({ r1: 'written', r2: 'written' }),
      },
      {
        title: 'everysec: fsync once a second',
        body: `<p>To put the records on the disk, Redis calls <em>fsync</em>, which waits until the disk confirms the file's data is stored. With the default, <code>appendfsync everysec</code>, a background thread does it once a second, so the main thread does not wait.</p>
<p>Both records are now safe from a power cut. The cost: writes from the last second can be lost. If the disk is slow and an fsync is still running, Redis holds back its next write for up to 2 seconds, so a crash can cost up to about 2 seconds.</p>`,
        code: `redis-cli CONFIG GET appendfsync
# 2) "everysec"
redis-cli INFO persistence | grep aof_delayed_fsync
# aof_delayed_fsync:0      (writes that could not wait any longer)`,
        blocks: [
          app(),
          redis(),
          fsync(true),
          ...keys(['hits', 'cart']),
          ...recs({ r1: 'synced', r2: 'synced' }, ['r1', 'r2']),
        ],
        rows: recRows({ r1: 'synced', r2: 'synced' }),
      },
      {
        title: 'always: fsync before replying',
        body: `<p>With <code>appendfsync always</code>, Redis writes the buffer and calls fsync itself before it sends any reply. When the app sees 43, the record is on the disk.</p>
<p>That is slow, because every pass of the event loop waits for the disk. Redis softens it with <em>group commit</em>: all commands that ran in the same pass, from every client and every pipeline, share one write and one fsync. A fast disk still matters a lot here.</p>`,
        code: `redis-cli CONFIG SET appendfsync always
redis-cli INCR hits
# (integer) 43      (on the disk before this reply)`,
        blocks: [
          app(true),
          redis(),
          ...keys(['hits', 'cart'], ['hits']),
          ...recs({ r1: 'synced', r2: 'synced', r3: 'synced' }, ['r3']),
        ],
        links: [runs('hits')],
        rows: recRows({ r1: 'synced', r2: 'synced', r3: 'synced' }),
      },
      {
        title: 'no: the kernel decides',
        body: `<p>With <code>appendfsync no</code>, Redis still writes every record to the file before replying, but never calls fsync. The kernel moves the page cache to the disk when it likes. On Linux that is usually within about 30 seconds, depending on its settings.</p>
<p>This is the fastest choice and the least safe. A Redis crash loses nothing that was written, since the kernel keeps the page cache. A power cut can lose those 30 seconds. The fourth record waits in the page cache.</p>`,
        code: `redis-cli CONFIG SET appendfsync no
redis-cli INCR hits
# (integer) 44      (in the page cache until the kernel flushes it)`,
        ask: {
          kind: 'choose',
          prompt:
            'With <code>appendfsync no</code>, Redis has written the record for 44 to the file, not fsynced it, and replied. If only the Redis process crashes now, is that <code>INCR</code> lost?',
          options: ['No, the kernel still holds it', 'Yes, it was never fsynced', 'Yes, aof_buf dies with Redis'],
          answer: 0,
          explain:
            'The record already sits in the page cache, which belongs to the kernel, not to Redis, so the kernel still writes it to the disk.',
        },
        blocks: [
          app(true),
          redis(),
          ...keys(['hits', 'cart'], ['hits']),
          ...recs({ r1: 'synced', r2: 'synced', r3: 'synced', r4: 'written' }, ['r4']),
        ],
        links: [runs('hits')],
        rows: recRows({ r1: 'synced', r2: 'synced', r3: 'synced', r4: 'written' }),
      },
      {
        title: 'Some commands are rewritten',
        body: `<p>Back on <code>everysec</code>, the app stores a session for 60 seconds. If Redis logged <code>EX 60</code> as sent, replaying the file an hour later would give the key a fresh 60 seconds.</p>
<p>So Redis logs a deadline as an <em>absolute time</em>, a Unix timestamp in milliseconds: <code>SET … EX 60</code> becomes <code>SET … PXAT</code>, and <code>EXPIRE</code> becomes <code>PEXPIREAT</code>. A replay then gives the key the same deadline, even when that moment has already passed.</p>`,
        code: `redis-cli CONFIG SET appendfsync everysec
redis-cli SET sess "u42" EX 60
tail -c 80 appendonlydir/appendonly.aof.1.incr.aof
# ... SET sess u42 PXAT 1765880060000   (for example)`,
        ask: {
          kind: 'choose',
          prompt:
            'Back on <code>everysec</code>, the app runs <code>SET sess "u42" EX 60</code>. How does the AOF record the 60 seconds?',
          options: [
            'As <code>EX 60</code>, as the app sent it',
            'As <code>PXAT</code> with a Unix time in ms',
            'It does not; only the value is logged',
          ],
          answer: 1,
          explain:
            'A relative 60 seconds would start again on every replay, so Redis logs the absolute deadline, and a replay gives the key the same moment to expire.',
        },
        blocks: [
          app(true),
          redis(),
          fsync(),
          ...keys(['hits', 'cart', 'sess'], ['sess']),
          ...recs({ r1: 'synced', r2: 'synced', r3: 'synced', r4: 'synced', r5: 'written' }, ['r5']),
        ],
        links: [runs('sess')],
        rows: recRows({ r1: 'synced', r2: 'synced', r3: 'synced', r4: 'synced', r5: 'written' }),
      },
      {
        title: 'A restart replays the diary',
        body: `<p>After a restart, Redis reads the AOF and runs every record again, oldest first, to rebuild memory. With both RDB and AOF on, it loads the AOF, because the AOF holds more recent writes.</p>
<p>A crash in the middle of a <code>write</code> can leave half a record at the end of the file. With <code>aof-load-truncated yes</code>, the default, Redis drops that last incomplete command, logs a warning and starts. Damage in the middle of the file stops it instead.</p>`,
        code: `redis-cli CONFIG GET aof-load-truncated   # 2) "yes"
pkill -9 redis-server
redis-server --appendonly yes      # replays appendonlydir
redis-cli GET hits                 # "44"`,
        blocks: [
          app(),
          redis(true),
          ...keys(['hits', 'cart', 'sess'], ['hits', 'cart', 'sess']),
          ...recs({ r1: 'synced', r2: 'synced', r3: 'synced', r4: 'synced', r5: 'synced' }),
        ],
        rows: recRows({ r1: 'synced', r2: 'synced', r3: 'synced', r4: 'synced', r5: 'synced' }),
      },
    ],
  },
  takeaways: [
    'The AOF logs every command that changed data, in RESP, and a restart runs them all again; it is off by default (appendonly no).',
    "Redis runs a command first and logs it after, the opposite of PostgreSQL's write-ahead log; the record is written to the file before the reply.",
    "write hands the record to the kernel's page cache; only fsync puts it on the disk. A Redis crash keeps written records, a power cut does not.",
    'appendfsync everysec (default) fsyncs once a second in a background thread and can lose about a second, up to about 2 on a slow disk; always fsyncs before replying; no leaves it to the kernel.',
    'Relative times are logged as absolute ones (EX becomes PXAT, EXPIRE becomes PEXPIREAT), so a replay keeps the same deadlines.',
  ],
  further: [
    {
      label: 'Redis persistence: append-only file',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/#append-only-file',
    },
    {
      label: 'Latency due to AOF and disk I/O',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/',
    },
    { label: 'redis.conf: APPEND ONLY MODE', href: 'https://github.com/redis/redis/blob/unstable/redis.conf' },
    { label: 'aof.c (flushAppendOnlyFile)', href: 'https://github.com/redis/redis/blob/unstable/src/aof.c' },
  ],
};

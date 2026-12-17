import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage, back to front: the app and the Redis server stand behind as pillars. The keyspace floor holds two keys;
 * left of it, the manifest is one wide block whose label lists the files it names (b1 = base file 1, i1 = incr file 1).
 * In front, two file sets in appendonlydir, each a floor with a base row (back) and an incr row (front): seq 1 on
 * the left, seq 2 on the right. The forked child stands behind seq 2 while it writes the new base. Five
 * INCR blocks stand for the 100 INCR records of the lesson. Sizes and the pid are examples.
 */

const KEY_Y = 0;
const MF_X = -3;
const SET_Y = 3;
const SET1_X = 0;
const SET2_X = 7;

const key = (k: 'hits' | 'cart', focus = false): Block =>
  tup(`k-${k}`, k === 'hits' ? 1 : 2, R.value, k, { y0: KEY_Y, focus });

const manifest = (label: string, focus = false): Block => ({
  ...tup('mf', 1, R.file, label, { x0: MF_X, y0: KEY_Y, focus }),
  w: 1.72,
});

type FileState = 'writing' | 'done';
/** The base file's format: RDB with aof-use-rdb-preamble yes (the lesson's own value), commands (AOF) with no. */
type Fmt = 'RDB' | 'AOF';
const base1 = (focus = false, fmt: Fmt = 'RDB') => tup('b1', 1, R.file, fmt, { x0: SET1_X, y0: SET_Y, focus });
const base2 = (state: FileState, focus = false, fmt: Fmt = 'RDB') =>
  tup('b2', 1, state === 'done' ? R.file : R.pending, fmt, { x0: SET2_X, y0: SET_Y, focus });

/** Incr file 1: n INCR records (the stage draws five for a hundred). */
const incr1 = (n: number, focus = false): Block[] =>
  Array.from({ length: n }, (_, i) => tup(`i1-${i + 1}`, i + 1, R.file, 'INCR', { x0: SET1_X, y0: SET_Y + 1, focus }));
const incr2 = (focus = false): Block => tup('i2-1', 1, R.file, 'SET', { x0: SET2_X, y0: SET_Y + 1, focus });

const app = (focus = false) => pillar('app', -0.4, -1.9, 'app', { kind: R.client, h: 1.2, focus });
const redis = (focus = false) => pillar('redis', 1.4, -1.9, 'redis', { kind: R.server, h: 1.5, focus });
const child = (focus = false) => pillar('child', 9.2, 1.0, 'child', { kind: R.helper, h: 1.2, focus });

const link = (from: string, to: string, kind: Link['kind'] = 'points'): Link => ({
  id: `${from}-${to}`,
  from,
  to,
  kind,
});

const file = (name: string, holds: string, state: InspectorRow['state'], label: string) =>
  row([name, holds], state, label);
const MF = (lines: string) => file('appendonly.aof.manifest', lines, 'chunk', 'manifest');
const B1 = file('appendonly.aof.1.base.rdb', 'the data when AOF was turned on', 'chunk', 'base');
const I1 = (n: string) => file('appendonly.aof.1.incr.aof', n, 'chunk', 'incr');
const I2 = file('appendonly.aof.2.incr.aof', 'SET cart "3 items"', 'chunk', 'incr');

/* The what-if version (aof-use-rdb-preamble no): every base file is written as commands and ends in .base.aof. */
const B1_CMD = file('appendonly.aof.1.base.aof', 'the data when AOF was turned on, as commands', 'chunk', 'base');
const B2_CMD = (holds: string, label = 'base') => file('appendonly.aof.2.base.aof', holds, 'chunk', label);
const TEMP = (holds: string, state: InspectorRow['state'], label: string) =>
  file('temp-rewriteaof-bg-4120.aof', holds, state, label);

/* Text and commands that hold on both values. */
const STEP2_BODY = `<p>The app increments <code>hits</code> 100 times. Memory holds one key with the value 100, but the incr file now holds 100 <code>INCR</code> records, and 99 of them are not needed to rebuild that one key.</p>
<p>The file only ever grows, and a restart has to replay every record. <code>aof_current_size</code> is the size of the AOF now; <code>aof_base_size</code> is its size after the last rewrite.</p>`;
const STEP2_CODE = `for i in $(seq 100); do redis-cli INCR hits > /dev/null; done
redis-cli INFO persistence | grep -E 'aof_current_size|aof_base_size'
# for example: aof_current_size:3240
#              aof_base_size:88`;
const STEP3_CODE = `redis-cli BGREWRITEAOF
# Background append only file rewriting started
redis-cli INFO persistence | grep aof_rewrite_in_progress
# aof_rewrite_in_progress:1`;
const STEP4_BODY = `<p>While the child works, the app sets <code>cart</code>. The parent appends that record to the new incr file only. The old files are not touched again.</p>
<p>So the folder is always complete. If the rewrite fails, base 1, incr 1 and incr 2 together still hold every write. Before 7.0, Redis instead kept these writes in a memory buffer during a rewrite and wrote them to disk twice.</p>`;
const STEP7_BODY = `<p>You rarely run <code>BGREWRITEAOF</code> by hand. Redis starts a rewrite when the AOF is at least 64 MB (<code>auto-aof-rewrite-min-size</code>) and has grown by 100% since the last rewrite (<code>auto-aof-rewrite-percentage</code>), that is, to twice its size.</p>
<p>A rewrite does not run while a <code>BGSAVE</code> child is busy; Redis waits and starts it after. If automatic rewrites keep failing, Redis waits longer between attempts, up to an hour, so failed attempts do not pile up incr files.</p>`;
const STEP7_CODE = `redis-cli CONFIG GET 'auto-aof-rewrite-*'
# 1) "auto-aof-rewrite-percentage"  2) "100"
# 3) "auto-aof-rewrite-min-size"    4) "67108864"`;

export const lesson: Lesson = {
  slug: 'aof-rewrite',
  module: 'persistence',
  title: 'Keeping the diary short',
  summary:
    'A counter incremented 100 times leaves 100 records in the append-only file, and 99 of them are no longer needed. Watch a forked child write the current data as a new base file while new writes go to a fresh file, then one rename switch to the short version. This is the AOF rewrite, with the multi-part AOF of Redis 7.0 and later.',
  minutes: 10,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['A snapshot taken by a copy of the process', 'A diary of every write'],
  scene: {
    floors: [
      { x: 0, y: KEY_Y, cols: 2, rows: 1, numbers: false, label: 'keys' },
      { x: MF_X, y: KEY_Y, cols: 2, rows: 1, numbers: false, label: 'manifest' },
      { x: SET1_X, y: SET_Y, cols: 5, rows: 2, label: 'files · seq 1', rowLabels: ['base', 'incr'] },
      { x: SET2_X, y: SET_Y, cols: 3, rows: 2, label: 'seq 2', rowLabels: ['base', 'incr'] },
    ],
    legend: legend(
      ['value', 'key'],
      ['file', 'file on disk'],
      ['pending', 'being written'],
      ['helper', 'child'],
      ['client', 'app'],
    ),
    inspector: {
      title: 'Files in appendonlydir',
      hint: 'see them with <code>ls appendonlydir</code>; sizes are examples',
      columns: ['file', 'holds'],
    },
    steps: [
      {
        title: 'Three kinds of file',
        body: `<p>Since Redis 7.0 the AOF is a folder of files, the <em>multi-part AOF</em>. A base file holds the whole dataset at one moment. An incr file holds the commands that came after it. The manifest is a short text file that names the files to read, in order.</p>
<p>Here the base came from turning the AOF on, and the incr file holds the writes since. Each line of the manifest gives a file name, a sequence number and a type: <code>b</code> for base, <code>i</code> for incr.</p>`,
        code: `cat appendonlydir/appendonly.aof.manifest
# file appendonly.aof.1.base.rdb seq 1 type b
# file appendonly.aof.1.incr.aof seq 1 type i`,
        blocks: [app(), redis(), key('hits'), manifest('b1 i1', true), base1(true), ...incr1(1, true)],
        rows: [MF('b1, i1'), B1, I1('1 record')],
      },
      {
        title: 'Every INCR adds a record',
        body: STEP2_BODY,
        code: STEP2_CODE,
        blocks: [app(true), redis(), key('hits', true), manifest('b1 i1'), base1(), ...incr1(5, true)],
        rows: [MF('b1, i1'), B1, I1('100 × INCR hits')],
      },
      {
        title: 'BGREWRITEAOF forks a child',
        body: `<p>An <em>AOF rewrite</em> replaces the old files with the shortest form of the current data. <code>BGREWRITEAOF</code> starts one. Like <code>BGSAVE</code>, it forks a child, which writes from memory, not from the old files, so the 100 records become one value: <code>hits</code> is 100.</p>
<p>At the same moment, the parent opens a new, empty incr file, <code>appendonly.aof.2.incr.aof</code>, and adds it to the manifest. The child writes the new base to a temporary file.</p>`,
        code: STEP3_CODE,
        blocks: [
          app(),
          redis(),
          key('hits'),
          manifest('b1 i1 i2', true),
          base1(),
          ...incr1(5),
          base2('writing', true),
          child(true),
        ],
        links: [link('child', 'b2', 'sees')],
        rows: [
          MF('b1, i1, i2'),
          B1,
          I1('100 × INCR hits'),
          file('temp-rewriteaof-bg-4120.aof', 'hits = 100, being written', 'new', 'writing'),
          file('appendonly.aof.2.incr.aof', 'empty', 'neutral', 'incr'),
        ],
      },
      {
        title: 'New writes go to incr 2',
        body: STEP4_BODY,
        code: `redis-cli SET cart "3 items"
cat appendonlydir/appendonly.aof.manifest
# file appendonly.aof.1.base.rdb seq 1 type b
# file appendonly.aof.1.incr.aof seq 1 type i
# file appendonly.aof.2.incr.aof seq 2 type i`,
        blocks: [
          app(true),
          redis(),
          key('hits'),
          key('cart', true),
          manifest('b1 i1 i2'),
          base1(),
          ...incr1(5),
          base2('writing'),
          incr2(true),
          child(),
        ],
        links: [link('app', 'k-cart'), link('child', 'b2', 'sees')],
        rows: [
          MF('b1, i1, i2'),
          B1,
          I1('100 × INCR hits'),
          file('temp-rewriteaof-bg-4120.aof', 'hits = 100, being written', 'new', 'writing'),
          file('appendonly.aof.2.incr.aof', 'SET cart "3 items"', 'chunk', 'incr'),
        ],
      },
      {
        title: 'The new base is RDB',
        body: `<p>The child writes the base in the RDB format, the same compact binary format as <code>dump.rdb</code>. The setting is <code>aof-use-rdb-preamble</code>, on by default, and the file name ends in <code>.base.rdb</code>.</p>
<p>The <em>preamble</em> name is older: before 7.0 the RDB part sat at the start of the single AOF file. With the setting off, the base holds commands instead and ends in <code>.base.aof</code>. RDB is smaller and loads faster.</p>`,
        code: `redis-cli CONFIG GET aof-use-rdb-preamble
# 2) "yes"`,
        blocks: [
          app(),
          redis(),
          key('hits'),
          key('cart'),
          manifest('b1 i1 i2'),
          base1(),
          ...incr1(5),
          base2('done', true),
          incr2(),
          child(),
        ],
        rows: [
          MF('b1, i1, i2'),
          B1,
          I1('100 × INCR hits'),
          file('temp-rewriteaof-bg-4120.aof', 'hits = 100, in RDB format', 'chunk', 'written'),
          file('appendonly.aof.2.incr.aof', 'SET cart "3 items"', 'chunk', 'incr'),
        ],
      },
      {
        title: 'One rename switches the manifest',
        body: `<p>The child exits. The parent renames its file to <code>appendonly.aof.2.base.rdb</code>, then writes a manifest that names base 2 and incr 2 as the files to load, to a temporary file that it renames over the old manifest. A rename happens all at once, so a crash leaves the old list or the new one.</p>
<p>Base 1 and incr 1 are listed only as history, and Redis deletes them. The 100 records are gone, and <code>hits</code> takes one entry in the base.</p>`,
        code: `ls appendonlydir
# appendonly.aof.2.base.rdb  appendonly.aof.2.incr.aof  appendonly.aof.manifest
redis-cli INFO persistence | grep aof_last_bgrewrite_status
# aof_last_bgrewrite_status:ok`,
        ask: {
          kind: 'choose',
          prompt: 'The child has written the new base. How does Redis switch the folder over to base 2 and incr 2?',
          options: [
            'It edits the manifest in place',
            'It deletes base 1 and incr 1 first',
            'It renames a new manifest over the old',
          ],
          answer: 2,
          explain:
            'A rename replaces the old manifest in one step, so a crash at any moment leaves either the old list of files or the new one.',
        },
        blocks: [app(), redis(), key('hits'), key('cart'), manifest('b2 i2', true), base2('done'), incr2()],
        rows: [
          MF('b2, i2'),
          file('appendonly.aof.2.base.rdb', 'hits = 100', 'chunk', 'base'),
          file('appendonly.aof.2.incr.aof', 'SET cart "3 items"', 'chunk', 'incr'),
          file('base 1 and incr 1', 'deleted', 'dead', 'gone'),
        ],
      },
      {
        title: 'Rewrites start on their own',
        body: STEP7_BODY,
        code: STEP7_CODE,
        blocks: [app(), redis(true), key('hits'), key('cart'), manifest('b2 i2'), base2('done'), incr2()],
        rows: [
          MF('b2, i2'),
          file('appendonly.aof.2.base.rdb', 'hits = 100', 'chunk', 'base'),
          file('appendonly.aof.2.incr.aof', 'SET cart "3 items"', 'chunk', 'incr'),
        ],
      },
      {
        title: 'A restart reads base, then incr',
        body: `<p>On start, Redis reads the manifest first. It loads the base file, which is quick because it is RDB, and then replays the incr files in sequence order. Here that is one RDB load and one <code>SET</code>, not 100 <code>INCR</code>s.</p>
<p>That is the point of the rewrite: a shorter diary takes less disk and starts faster. To back up the folder, copy all three files while no rewrite is running.</p>`,
        code: `pkill -9 redis-server
redis-server --appendonly yes
redis-cli MGET hits cart
# 1) "100"
# 2) "3 items"`,
        ask: {
          kind: 'pick',
          prompt: 'The server restarts and reads the manifest. Click the file it loads first after that.',
          answer: 'b2',
          explain:
            'The base holds the whole dataset as of the rewrite, so Redis loads it first and then replays the incr files on top, in sequence order.',
        },
        blocks: [
          app(),
          redis(true),
          key('hits', true),
          key('cart', true),
          manifest('b2 i2'),
          base2('done', true),
          incr2(true),
        ],
        links: [link('b2', 'k-hits'), link('i2-1', 'k-cart')],
        rows: [
          MF('b2, i2'),
          file('appendonly.aof.2.base.rdb', 'loaded first: hits = 100', 'chunk', 'loaded'),
          file('appendonly.aof.2.incr.aof', 'replayed next: SET cart', 'chunk', 'replayed'),
        ],
      },
    ],
    whatIf: {
      label: 'aof-use-rdb-preamble',
      options: ['yes', 'no'],
      steps: {
        1: {
          title: 'Three kinds of file',
          body: `<p>Since Redis 7.0 the AOF is a folder of files, the <em>multi-part AOF</em>. A base file holds the whole dataset at one moment. An incr file holds the commands that came after it. The manifest is a short text file that names the files to read, in order.</p>
<p>Here the base came from turning the AOF on. With <code>aof-use-rdb-preamble no</code>, Redis wrote it as commands, so its name ends in <code>.base.aof</code>. Each line of the manifest gives a file name, a sequence number and a type: <code>b</code> for base, <code>i</code> for incr.</p>`,
          code: `cat appendonlydir/appendonly.aof.manifest
# file appendonly.aof.1.base.aof seq 1 type b
# file appendonly.aof.1.incr.aof seq 1 type i`,
          blocks: [app(), redis(), key('hits'), manifest('b1 i1', true), base1(true, 'AOF'), ...incr1(1, true)],
          rows: [MF('b1, i1'), B1_CMD, I1('1 record')],
        },
        2: {
          title: 'Every INCR adds a record',
          body: STEP2_BODY,
          code: STEP2_CODE,
          blocks: [app(true), redis(), key('hits', true), manifest('b1 i1'), base1(false, 'AOF'), ...incr1(5, true)],
          rows: [MF('b1, i1'), B1_CMD, I1('100 × INCR hits')],
        },
        3: {
          title: 'BGREWRITEAOF forks a child',
          body: `<p>An <em>AOF rewrite</em> replaces the old files with the shortest form of the current data. <code>BGREWRITEAOF</code> starts one. Like <code>BGSAVE</code>, it forks a child, which writes from memory, not from the old files, so the 100 records become one command: <code>SET hits 100</code>.</p>
<p>At the same moment, the parent opens a new, empty incr file, <code>appendonly.aof.2.incr.aof</code>, and adds it to the manifest. The child writes the new base to a temporary file.</p>`,
          code: STEP3_CODE,
          blocks: [
            app(),
            redis(),
            key('hits'),
            manifest('b1 i1 i2', true),
            base1(false, 'AOF'),
            ...incr1(5),
            base2('writing', true, 'AOF'),
            child(true),
          ],
          links: [link('child', 'b2', 'sees')],
          rows: [
            MF('b1, i1, i2'),
            B1_CMD,
            I1('100 × INCR hits'),
            TEMP('SET hits 100, being written', 'new', 'writing'),
            file('appendonly.aof.2.incr.aof', 'empty', 'neutral', 'incr'),
          ],
        },
        4: {
          title: 'New writes go to incr 2',
          body: STEP4_BODY,
          code: `redis-cli SET cart "3 items"
cat appendonlydir/appendonly.aof.manifest
# file appendonly.aof.1.base.aof seq 1 type b
# file appendonly.aof.1.incr.aof seq 1 type i
# file appendonly.aof.2.incr.aof seq 2 type i`,
          blocks: [
            app(true),
            redis(),
            key('hits'),
            key('cart', true),
            manifest('b1 i1 i2'),
            base1(false, 'AOF'),
            ...incr1(5),
            base2('writing', false, 'AOF'),
            incr2(true),
            child(),
          ],
          links: [link('app', 'k-cart'), link('child', 'b2', 'sees')],
          rows: [
            MF('b1, i1, i2'),
            B1_CMD,
            I1('100 × INCR hits'),
            TEMP('SET hits 100, being written', 'new', 'writing'),
            I2,
          ],
        },
        5: {
          title: 'The new base is written as commands',
          body: `<p>With <code>aof-use-rdb-preamble</code> set to <code>no</code>, the child writes the base as commands, in the same format as the incr files: <code>SELECT 0</code> to pick the database, then <code>SET hits 100</code>. The file name will end in <code>.base.aof</code>.</p>
<p>The default is <code>yes</code>, which writes the base in the RDB format, the compact binary format of <code>dump.rdb</code>. The comment in <code>redis.conf</code> calls RDB always faster and more efficient, and keeps <code>no</code> for backward compatibility only.</p>`,
          code: `redis-cli CONFIG GET aof-use-rdb-preamble
# 2) "no"`,
          blocks: [
            app(),
            redis(),
            key('hits'),
            key('cart'),
            manifest('b1 i1 i2'),
            base1(false, 'AOF'),
            ...incr1(5),
            base2('done', true, 'AOF'),
            incr2(),
            child(),
          ],
          rows: [MF('b1, i1, i2'), B1_CMD, I1('100 × INCR hits'), TEMP('SET hits 100', 'chunk', 'written'), I2],
        },
        6: {
          title: 'One rename switches the manifest',
          body: `<p>The child exits. The parent renames its file to <code>appendonly.aof.2.base.aof</code>, then writes a manifest that names base 2 and incr 2 as the files to load, to a temporary file that it renames over the old manifest. A rename happens all at once, so a crash leaves the old list or the new one.</p>
<p>Base 1 and incr 1 are listed only as history, and Redis deletes them. The 100 records are gone, and <code>hits</code> takes one <code>SET</code> in the base.</p>`,
          code: `ls appendonlydir
# appendonly.aof.2.base.aof  appendonly.aof.2.incr.aof  appendonly.aof.manifest
redis-cli INFO persistence | grep aof_last_bgrewrite_status
# aof_last_bgrewrite_status:ok`,
          blocks: [
            app(),
            redis(),
            key('hits'),
            key('cart'),
            manifest('b2 i2', true),
            base2('done', false, 'AOF'),
            incr2(),
          ],
          rows: [MF('b2, i2'), B2_CMD('SET hits 100'), I2, file('base 1 and incr 1', 'deleted', 'dead', 'gone')],
        },
        7: {
          title: 'Rewrites start on their own',
          body: STEP7_BODY,
          code: STEP7_CODE,
          blocks: [
            app(),
            redis(true),
            key('hits'),
            key('cart'),
            manifest('b2 i2'),
            base2('done', false, 'AOF'),
            incr2(),
          ],
          rows: [MF('b2, i2'), B2_CMD('SET hits 100'), I2],
        },
        8: {
          title: 'A restart replays base, then incr',
          body: `<p>On start, Redis reads the manifest first. Then it replays the base file, which here holds commands: <code>SELECT 0</code> and <code>SET hits 100</code>. Then it replays the incr files in sequence order. Here that is two <code>SET</code>s, not 100 <code>INCR</code>s.</p>
<p>Redis tells the formats apart by the first bytes of each file, not by its name: an RDB file starts with <code>REDIS</code>. So a folder still loads after the setting changes. A command base is short after a rewrite too, but every command in it runs again, so it loads slower than RDB.</p>`,
          code: `pkill -9 redis-server
redis-server --appendonly yes --aof-use-rdb-preamble no
redis-cli MGET hits cart
# 1) "100"
# 2) "3 items"`,
          blocks: [
            app(),
            redis(true),
            key('hits', true),
            key('cart', true),
            manifest('b2 i2'),
            base2('done', true, 'AOF'),
            incr2(true),
          ],
          links: [link('b2', 'k-hits'), link('i2-1', 'k-cart')],
          rows: [
            MF('b2, i2'),
            B2_CMD('replayed first: SET hits 100', 'replayed'),
            file('appendonly.aof.2.incr.aof', 'replayed next: SET cart', 'chunk', 'replayed'),
          ],
        },
      },
    },
  },
  takeaways: [
    'Since Redis 7.0 the AOF is a folder: one base file, one or more incr files, and a manifest that names them in order.',
    'An AOF rewrite forks a child that writes the current data, not the old log, as a new base; by default in RDB format (aof-use-rdb-preamble yes).',
    'During a rewrite, new writes go to a new incr file, so the old files plus the new one always hold every write.',
    'The switch is one rename of the manifest; the old base and incr files become history and are deleted.',
    'Redis rewrites on its own when the AOF is at least 64 MB and twice its size after the last rewrite (auto-aof-rewrite-min-size, auto-aof-rewrite-percentage).',
  ],
  further: [
    {
      label: 'Redis persistence: log rewriting',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/#log-rewriting',
    },
    { label: 'BGREWRITEAOF', href: 'https://redis.io/docs/latest/commands/bgrewriteaof/' },
    { label: 'aof.c (manifest and rewrite)', href: 'https://github.com/redis/redis/blob/unstable/src/aof.c' },
  ],
};

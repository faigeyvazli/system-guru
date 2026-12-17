import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage, back to front: the client and the Redis server (the parent process) stand behind everything as pillars;
 * once BGSAVE runs, the forked child stands to the right of the memory floor. The memory floor holds four 4 KB pages of the dataset, p1 to p4, on its back
 * row; when the parent writes to a page during the save, its private copy appears on the front row under the
 * original, and the original turns to the child's colour. The disk floor in front holds the RDB file the child
 * writes, one block per page. The process id 4120 and every number in the code panel are examples.
 */

const MEM_Y = 0;
const DISK_Y = 4;

type PageState = 'shared' | 'child' | 'gone' | 'freed';
const PAGE_KIND = { shared: R.value, child: R.helper, gone: R.gone, freed: R.gone } as const;

const page = (n: 1 | 2 | 3 | 4, state: PageState = 'shared', focus = false): Block =>
  tup(`m${n}`, n, PAGE_KIND[state], `p${n}`, { y0: MEM_Y, focus });
/** 'freed' leaves the page off the stage. */
const pages = (focus: number[] = [], over: Partial<Record<1 | 2 | 3 | 4, PageState>> = {}): Block[] =>
  ([1, 2, 3, 4] as const).flatMap((n) => {
    const state = over[n] ?? 'shared';
    return state === 'freed' ? [] : [page(n, state, focus.includes(n))];
  });

/** The parent's private copy of page 3, made by the kernel when the parent writes to it during the save. */
const copy3 = (kind: Block['kind'] = R.pending, focus = false): Block =>
  tup('m3c', 3, kind, 'p3', { y0: MEM_Y + 1, focus });

/** Pages already written to the RDB file by the child. */
const file = (upto: number, focus: number[] = []): Block[] =>
  [1, 2, 3, 4]
    .filter((n) => n <= upto)
    .map((n) => tup(`d${n}`, n, R.file, `p${n}`, { y0: DISK_Y, focus: focus.includes(n) }));

const app = (focus = false) => pillar('app', -0.4, -1.9, 'app', { kind: R.client, h: 1.2, focus });
const redis = (focus = false) => pillar('redis', 1.4, -1.9, 'redis', { kind: R.server, h: 1.5, focus });
const child = (focus = false) => pillar('child', 4.5, 0.1, 'child', { kind: R.helper, h: 1.2, focus });

const reads = (n: number): Link => ({ id: `r-m${n}`, from: 'child', to: `m${n}`, kind: 'sees' });
const writes = (from: string, to: string): Link => ({ id: `w-${from}-${to}`, from, to, kind: 'points' });

const pagesRow = (note: string, label = 'in RAM'): InspectorRow =>
  row(['pages p1–p4', 'Redis process', note], 'live', label);
const fileRow = (name: string, note: string, state: InspectorRow['state'], label: string): InspectorRow =>
  row([name, 'disk', note], state, label);

export const lesson: Lesson = {
  slug: 'rdb-snapshots',
  module: 'persistence',
  title: 'A snapshot taken by a copy of the process',
  summary:
    'Watch Redis save its whole dataset to one file while it keeps serving writes: it forks a child process, the child writes the data as it was at that moment, and the kernel copies only the memory pages that change. This is an RDB snapshot, made with fork and copy-on-write.',
  minutes: 10,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Why one thread is fast enough'],
  scene: {
    floors: [
      { x: 0, y: MEM_Y, cols: 4, rows: 2, numbers: false, label: 'memory · 4 KB pages' },
      { x: 0, y: DISK_Y, cols: 4, rows: 1, numbers: false, label: 'disk · RDB file' },
    ],
    legend: legend(
      ['value', 'shared page'],
      ['pending', 'changed after fork'],
      ['helper', 'child only'],
      ['file', 'in the RDB file'],
      ['gone', 'lost'],
      ['client', 'app'],
      ['server', 'Redis'],
    ),
    inspector: {
      title: 'Memory and the RDB file',
      hint: 'from <code>INFO persistence</code>; the pid 4120 is an example',
      columns: ['what', 'where', 'note'],
    },
    steps: [
      {
        title: 'Everything lives in memory',
        body: `<p>Redis keeps every key and value in RAM. The stage draws the dataset as four pages, the 4 KB blocks in which Linux on x86-64 hands out memory. A real server holds thousands or millions of them.</p>
<p>A restart, a crash or a power cut empties RAM. Redis can write an <em>RDB snapshot</em>: the whole dataset at one moment, as one compact binary file called <code>dump.rdb</code>. The disk floor in front is still empty.</p>`,
        code: `redis-cli CONFIG GET dir          # where Redis writes its files
redis-cli CONFIG GET dbfilename   # 2) "dump.rdb"`,
        blocks: [app(), redis(true), ...pages([1, 2, 3, 4])],
        rows: [pagesRow('keys and values'), fileRow('dump.rdb', 'not written yet', 'neutral', 'none')],
      },
      {
        title: 'Save points decide when',
        body: `<p>Redis takes a snapshot on its own when a <em>save point</em> is reached: a pair of numbers, "seconds" and "changes". You can also ask for one at any time.</p>
<p>The default is <code>3600 1 300 100 60 10000</code>. Redis saves after an hour if at least 1 key changed, after 5 minutes if at least 100 changed, and after 60 seconds if at least 10,000 changed. It counts changes since the last save in <code>rdb_changes_since_last_save</code>.</p>`,
        code: `redis-cli CONFIG GET save
# 2) "3600 1 300 100 60 10000"
redis-cli INFO persistence | grep rdb_changes_since_last_save`,
        blocks: [app(), redis(true), ...pages()],
        rows: [
          pagesRow('120 changes since the last save', 'in RAM'),
          fileRow('dump.rdb', 'from an older save', 'chunk', 'old'),
        ],
      },
      {
        title: 'BGSAVE forks a child',
        body: `<p><code>SAVE</code> writes the file on the main thread and blocks every client until it is done. <code>BGSAVE</code>, which save points use, calls <em>fork</em> instead: the operating system makes a child process that starts as an exact copy of Redis.</p>
<p>The fork does not copy the data. It copies the page table, the map of the parent's memory, so both processes point at the same pages. For a 24 GB dataset that map is about 48 MB. The main thread waits while it is copied: usually milliseconds, up to about a second for a very large dataset on a slow machine.</p>`,
        code: `redis-cli BGSAVE
# Background saving started
redis-cli INFO stats | grep latest_fork_usec
# for example: latest_fork_usec:310`,
        blocks: [app(), redis(), child(true), ...pages([1, 2, 3, 4])],
        links: [reads(1), reads(4)],
        rows: [
          pagesRow('shared by parent and child', 'shared'),
          row(['child, pid 4120', 'new process', 'sees the same pages'], 'neutral', 'forked'),
        ],
      },
      {
        title: 'The child writes a temporary file',
        body: `<p>The child walks the dataset and writes it to a new file, <code>temp-4120.rdb</code>, named after its own process id. Strings are compressed with LZF by default (<code>rdbcompression yes</code>), and a checksum goes at the end.</p>
<p>Meanwhile the parent keeps running commands for clients. It does no disk work for the snapshot at all. The old <code>dump.rdb</code>, if there is one, stays untouched, so a crash now still leaves a complete older snapshot on disk.</p>`,
        code: `redis-cli INFO persistence | grep rdb_bgsave_in_progress
# rdb_bgsave_in_progress:1
ls        # in the dir from step 1
# dump.rdb  temp-4120.rdb`,
        blocks: [app(), redis(), child(), ...pages([3]), ...file(2, [1, 2])],
        links: [reads(3)],
        rows: [
          pagesRow('shared by parent and child', 'shared'),
          fileRow('temp-4120.rdb', 'p1 and p2 written', 'new', 'writing'),
          fileRow('dump.rdb', 'previous snapshot', 'chunk', 'old'),
        ],
      },
      {
        title: 'A write copies one page',
        body: `<p>The app sets <code>user:42:name</code> to "Ada", and that key lives on page 3. Before the parent may change a shared page, the kernel copies it. The parent writes into its new copy, and the child keeps the original. This is <em>copy-on-write</em>.</p>
<p>Only the touched 4 KB page is copied, not the dataset. Pages 1, 2 and 4 are still shared. The child has not reached page 3 yet, but that does not matter: it will read the original, which still says "Bo".</p>`,
        code: `redis-cli SET user:42:name "Ada"   # was "Bo" when the child was forked
# OK`,
        ask: {
          kind: 'choose',
          prompt:
            'While the child is still saving, the app sets <code>user:42:name</code>, on page p3, to Ada. The kernel copies p3 first. Who writes into the copy?',
          options: [
            'The parent, and the child keeps the original',
            'The child, and the parent keeps the original',
            'Nobody, the copy goes to the file',
          ],
          answer: 0,
          explain:
            'The process that writes gets the private copy, so the parent changes its own p3 and the child still reads the original with Bo.',
        },
        blocks: [app(true), redis(), child(), ...pages([3], { 3: 'child' }), copy3(R.pending, true), ...file(2)],
        links: [writes('app', 'm3c'), reads(3)],
        rows: [
          row(['page p3, original', 'child only', 'user:42:name = Bo'], 'neutral', 'child'),
          row(['page p3, copy', 'parent only', 'user:42:name = Ada'], 'new', 'copied'),
          row(['pages p1, p2, p4', 'shared', 'unchanged since the fork'], 'live', 'shared'),
          fileRow('temp-4120.rdb', 'p1 and p2 written', 'new', 'writing'),
        ],
      },
      {
        title: 'The file is one moment',
        body: `<p>The child writes page 3 as it was at the fork, then page 4. The file says <code>user:42:name</code> is "Bo". The write that made it "Ada" happened after the fork, so it is not in this snapshot.</p>
<p>That is what <em>point in time</em> means here: the file holds the dataset exactly as it was when <code>fork</code> returned, even though the save took a while and clients kept writing. The next snapshot will include "Ada".</p>`,
        code: `redis-cli INFO persistence | grep rdb_current_bgsave_time_sec
# for example: rdb_current_bgsave_time_sec:2`,
        blocks: [app(), redis(), child(), ...pages([], { 3: 'child' }), copy3(), ...file(4, [3, 4])],
        links: [reads(4)],
        rows: [
          row(['page p3, copy', 'parent only', 'user:42:name = Ada'], 'new', 'copied'),
          fileRow('temp-4120.rdb', 'p1–p4, user:42:name = Bo', 'new', 'writing'),
        ],
      },
      {
        title: 'One rename publishes it',
        body: `<p>When the file is complete, the child renames <code>temp-4120.rdb</code> to <code>dump.rdb</code> with one <code>rename</code> call and exits. A rename replaces the old file in one step, so <code>dump.rdb</code> is always a whole snapshot, never half of one.</p>
<p>With the child gone, nobody needs the original page 3, and the kernel frees it. The parent's copy is now an ordinary page. <code>LASTSAVE</code> returns the Unix time of this save.</p>`,
        code: `redis-cli INFO persistence | grep rdb_last_bgsave_status
# rdb_last_bgsave_status:ok
redis-cli LASTSAVE
# for example: (integer) 1765880000`,
        blocks: [app(), redis(true), ...pages([], { 3: 'gone' }), copy3(R.value), ...file(4, [1, 2, 3, 4])],
        rows: [
          pagesRow('p3 is the copy with Ada'),
          fileRow('dump.rdb', 'complete, user:42:name = Bo', 'chunk', 'saved'),
        ],
      },
      {
        title: 'Copies cost memory',
        body: `<p>Every page the parent writes during a save is a page that exists twice. If clients change every page before the child finishes, memory use can double. <code>rdb_last_cow_size</code> reports how many bytes were copied during the last save.</p>
<p>Linux <em>transparent huge pages</em> make it worse: pages become 2 MB, so one small write copies 2 MB instead of 4 KB. The Redis latency docs say to turn them off. Leave memory free for the copies when you size a server.</p>`,
        code: `redis-cli INFO persistence | grep rdb_last_cow_size
# for example: rdb_last_cow_size:4096
cat /sys/kernel/mm/transparent_hugepage/enabled   # Linux
# always madvise [never]`,
        blocks: [app(), redis(), ...pages([], { 3: 'freed' }), copy3(R.value, true), ...file(4)],
        rows: [
          row(['copied during the save', 'Redis process', 'one 4 KB page'], 'new', 'cow'),
          fileRow('dump.rdb', 'complete', 'chunk', 'saved'),
        ],
      },
      {
        title: 'A restart loads the last snapshot',
        body: `<p>Now the server crashes before the next save point. On start, with the append-only file off, Redis reads <code>dump.rdb</code> back into memory. Every key is there as it was at the fork.</p>
<p>The write that set "Ada" came after the fork, so it is lost, and <code>user:42:name</code> is "Bo" again. With the default save points and few changes, that gap can be up to an hour of writes. The next lessons show the file that closes it.</p>`,
        code: `pkill -9 redis-server   # a crash: no final save
redis-server            # loads dump.rdb on start
redis-cli GET user:42:name
# "Bo"`,
        ask: {
          kind: 'pick',
          prompt:
            'With the AOF off, the server crashes now, before the next save point, and starts again. Click the block that <code>user:42:name</code> comes back from.',
          answer: 'd3',
          explain:
            'RAM is empty after a crash, so Redis loads <code>dump.rdb</code>, and its page 3 still holds the value from the fork: Bo, not Ada.',
        },
        blocks: [app(), redis(true), ...pages([1, 2, 3, 4]), copy3(R.gone, true), ...file(4)],
        links: [writes('d3', 'm3')],
        rows: [
          pagesRow('loaded from dump.rdb', 'loaded'),
          row(['user:42:name = Ada', 'nowhere', 'written after the fork'], 'dead', 'lost'),
          fileRow('dump.rdb', 'user:42:name = Bo', 'chunk', 'saved'),
        ],
      },
    ],
  },
  takeaways: [
    'An RDB snapshot is the whole dataset at one moment in one binary file, dump.rdb; save points (default 3600 1 300 100 60 10000) or BGSAVE start one.',
    'BGSAVE forks a child process that writes the file; the parent keeps serving clients and does no disk work for it.',
    'fork copies the page table, not the data; the main thread pauses for that copy, which latest_fork_usec reports.',
    'Copy-on-write copies only the pages the parent changes during the save, so memory can grow up to double; rdb_last_cow_size shows how much.',
    'The child writes temp-<pid>.rdb and renames it to dump.rdb in one step; a crash loses every write after the last snapshot.',
  ],
  further: [
    { label: 'Redis persistence', href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/' },
    {
      label: 'Latency generated by fork',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/',
    },
    { label: 'BGSAVE', href: 'https://redis.io/docs/latest/commands/bgsave/' },
    { label: 'rdb.c (rdbSaveBackground)', href: 'https://github.com/redis/redis/blob/unstable/src/rdb.c' },
  ],
};

import type { Block, InspectorRow } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: four memory pages that the allocator got from the operating system, drawn 2 × 2, each with four
 * slots for values of one size class. The stage is a scale model: 16 slots stand for 5 GB of values, so one slot is
 * about 0.3 GB, many thousands of values. Deleted values sink out and leave holes; new values fill holes; active
 * defrag moves the last value of page 4 (k15) into a hole on page 3, and page 4 can go back to the operating system.
 */

const PAGES = [
  { x: 0, y: 0 },
  { x: 5, y: 0 },
  { x: 0, y: 3 },
  { x: 5, y: 3 },
] as const;

/** [id, page 1–4, slot 1–4] */
type Slot = [string, number, number];

const ALL: Slot[] = Array.from({ length: 16 }, (_, i) => [`k${i + 1}`, Math.floor(i / 4) + 1, (i % 4) + 1]);
const DELETED = ['k2', 'k7', 'k9', 'k13', 'k14', 'k16'];
const LEFT = ALL.filter(([id]) => !DELETED.includes(id));
const NEW: Slot[] = [
  ['n1', 1, 2],
  ['n2', 2, 3],
];

const values = (slots: Slot[], opts: { gone?: string[]; focus?: string[] } = {}): Block[] =>
  slots.map(([id, page, slot]) =>
    tup(id, slot, opts.gone?.includes(id) ? R.gone : R.value, id, {
      x0: PAGES[page - 1].x,
      y0: PAGES[page - 1].y,
      focus: opts.focus?.includes(id) ?? false,
    }),
  );

const m = (metric: string, value: string, meaning: string, state: InspectorRow['state'] = 'neutral', label?: string) =>
  row([metric, value, meaning], state, label);

export const lesson: Lesson = {
  slug: 'memory-fragmentation',
  module: 'memory',
  title: 'Where the memory really goes',
  summary:
    'Watch Redis fill pages of memory through its allocator, delete keys and leave holes the operating system cannot take back, reuse those holes, and then move values to empty whole pages. This is fragmentation, jemalloc and active defrag.',
  minutes: 10,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['What happens when memory is full'],
  scene: {
    floors: PAGES.map((p, i) => ({ x: p.x, y: p.y, cols: 4, rows: 1, numbers: false, label: `page ${i + 1}` })),
    legend: legend(['value', 'value in use'], ['gone', 'freed']),
    inspector: {
      title: 'INFO memory',
      hint: 'from <code>INFO memory</code>; sizes are examples on the stage’s scale of 5 GB',
      columns: ['field', 'value', 'what it counts'],
    },
    steps: [
      {
        title: 'Redis asks an allocator',
        body: `<p>Every key and value needs a piece of memory, and Redis gets each piece from an <em>allocator</em>: a library that takes large blocks of pages from the operating system and hands out small pieces. Redis built for Linux uses jemalloc by default; builds for other systems use the C library's <code>malloc</code>.</p>
<p>Here Redis has filled memory with 5 GB of values. The stage is a scale model: each of its four pages stands for many real pages, and each slot for thousands of values.</p>`,
        code: `redis-cli INFO memory | grep mem_allocator
# for example mem_allocator:jemalloc-5.3.0`,
        blocks: values(ALL),
        rows: [
          m('mem_allocator', 'jemalloc', 'library that hands out memory'),
          m('used_memory', '5.00G', 'bytes Redis has allocated', 'live'),
        ],
      },
      {
        title: 'Same-size values share pages',
        body: `<p>jemalloc does not hand out exactly the bytes asked for. It rounds each request up to one of a fixed set of sizes, such as 16, 32 or 48 bytes, called a <em>size class</em>. Pieces of one size class sit side by side in the same pages.</p>
<p>So the values in one page are neighbours by size, not by key. A session written at noon can share a page with a counter written a week ago. That matters when keys are deleted.</p>`,
        code: `redis-cli SET counter 1
redis-cli MEMORY USAGE counter
# bytes for key and value, rounded to the allocator's sizes,
# for example (integer) 56`,
        blocks: values(ALL, { focus: ['k1', 'k2', 'k3', 'k4'] }),
        rows: [
          m('mem_allocator', 'jemalloc', 'library that hands out memory'),
          m('used_memory', '5.00G', 'bytes Redis has allocated', 'live'),
        ],
      },
      {
        title: 'Allocated bytes and resident pages',
        body: `<p>Two numbers describe Redis memory. <code>used_memory</code> is the total of all pieces Redis has allocated. <code>used_memory_rss</code> is the <em>resident set size</em>: the memory pages the operating system has actually given the process, the number <code>top</code> and <code>ps</code> show.</p>
<p>RSS also includes the program itself, its stacks and the allocator's spare room, so it is normally a little higher than <code>used_memory</code>. Right after filling, the two are close.</p>`,
        code: `redis-cli INFO memory | grep -E '^used_memory(_rss)?_human'
# for example used_memory_human:5.00G
#             used_memory_rss_human:5.08G`,
        blocks: values(ALL),
        rows: [
          m('used_memory', '5.00G', 'bytes Redis has allocated', 'live'),
          m('used_memory_rss', '5.08G', 'pages the OS gave the process', 'live'),
        ],
      },
      {
        title: 'Deleting keys leaves holes',
        body: `<p>Now the app deletes 2 GB of keys. Redis frees each piece, and <code>used_memory</code> drops to about 3 GB. But the freed pieces are scattered: every page still holds some live values.</p>
<p>The allocator can only give a page back to the operating system when nothing on it is in use. So RSS stays near 5 GB. Free space trapped between live values is <em>fragmentation</em>. The Redis docs describe this very case: 5 GB filled, 2 GB removed, RSS still around 5 GB.</p>`,
        code: `redis-cli --scan --pattern 'cache:*' | xargs redis-cli DEL
redis-cli INFO memory | grep -E '^used_memory(_rss)?_human'
# for example used_memory_human:3.12G
#             used_memory_rss_human:5.08G`,
        ask: {
          kind: 'choose',
          prompt:
            'The app deletes 2 GB of the 5 GB of values, and every page keeps some live values. What happens to <code>used_memory_rss</code>?',
          options: ['It falls to about 3 GB, like used_memory', 'It stays near 5 GB', 'It rises above 5 GB'],
          answer: 1,
          explain:
            'A page goes back to the operating system only when nothing on it is in use, and every page still holds live values, so the freed pieces stay resident.',
        },
        blocks: values(ALL, { gone: DELETED, focus: DELETED }),
        rows: [
          m('used_memory', '3.12G', 'dropped with the deletes', 'live'),
          m('used_memory_rss', '5.08G', 'unchanged: no page is empty', 'warning', 'trapped'),
        ],
      },
      {
        title: 'The fragmentation ratio rises',
        body: `<p><code>mem_fragmentation_ratio</code> is RSS divided by <code>used_memory</code>: 5.08 / 3.12, about 1.63. Because it also counts the program and other overhead, it overstates the problem on a small server; a high ratio over a few megabytes means nothing.</p>
<p>The allocator's own measure is <code>allocator_frag_ratio</code>: pages in active use divided by bytes allocated in them. That is the true size of the holes, and the number active defrag looks at.</p>`,
        code: `redis-cli INFO memory | grep -E 'frag_(ratio|bytes)'
# for example mem_fragmentation_ratio:1.63
#             allocator_frag_ratio:1.59`,
        blocks: values(LEFT),
        rows: [
          m('used_memory', '3.12G', 'bytes Redis has allocated', 'live'),
          m('used_memory_rss', '5.08G', 'pages the OS gave the process', 'warning', 'trapped'),
          m('mem_fragmentation_ratio', '1.63', 'RSS / used_memory', 'warning', 'high'),
          m('allocator_frag_ratio', '1.59', 'active pages / allocated bytes', 'warning', 'high'),
        ],
      },
      {
        title: 'New values fill the holes',
        body: `<p>The holes are not lost. When the app writes again, jemalloc puts new values of the right size class into free pieces of pages it already holds. Here two new slots of values land in holes on pages 1 and 2, and RSS does not grow.</p>
<p>So after a deletion, Redis can take back that much data without asking the operating system for more. Plan RAM for the peak, which <code>used_memory_peak</code> records, not for today's usage.</p>`,
        code: `redis-cli INFO memory | grep -E '^used_memory(_rss|_peak)?_human'
# for example used_memory_human:3.75G
#             used_memory_rss_human:5.08G
#             used_memory_peak_human:5.00G`,
        blocks: values([...LEFT, ...NEW], { focus: ['n1', 'n2'] }),
        rows: [
          m('used_memory', '3.75G', 'grew into the holes', 'live'),
          m('used_memory_rss', '5.08G', 'did not grow', 'live'),
          m('used_memory_peak', '5.00G', 'the most ever allocated', 'neutral'),
          m('mem_fragmentation_ratio', '1.35', 'RSS / used_memory', 'warning', 'high'),
        ],
      },
      {
        title: 'Active defrag moves values',
        body: `<p>Page 4 holds a single slot of live values, and that alone keeps all of it resident. With <em>active defragmentation</em> on, Redis walks its keys a little at a time and asks jemalloc, for each piece, whether it sits on a page emptier than most.</p>
<p>If it does, Redis allocates a new copy, which jemalloc places in a fuller page, copies the value, points the key at the copy and frees the old piece. Page 4 empties.</p>`,
        code: `redis-cli CONFIG SET activedefrag yes
redis-cli INFO memory | grep active_defrag_running
# for example active_defrag_running:7   (percent of CPU it aims to use)`,
        ask: {
          kind: 'pick',
          prompt:
            'Moving one slot of values to another page would let a whole page go back to the operating system. Click that slot.',
          answer: 'k15',
          explain:
            '<code>k15</code> is the only live slot on page 4, so once it is copied into a hole on page 3, nothing on page 4 is in use and the page can be released.',
        },
        blocks: values([...LEFT.filter(([id]) => id !== 'k15'), ...NEW, ['k15', 3, 1]], { focus: ['k15'] }),
        rows: [
          m('used_memory', '3.75G', 'unchanged: same data', 'live'),
          m('allocator_frag_ratio', '1.33', 'falling as pages fill', 'new', 'moving'),
          m('active_defrag_hits', 'rising', 'values moved to fuller pages', 'new'),
        ],
      },
      {
        title: 'When defrag starts and stops',
        body: `<p>Active defrag is off by default and needs the jemalloc copy that ships with Redis, as in Linux builds. Once on, it starts only when allocator fragmentation is at least 10% and the waste is at least 100 MB. It uses from 1% of the CPU, at 10% fragmentation, up to 25%, at 100% or more.</p>
<p>Empty pages go back to the operating system, and RSS falls toward <code>used_memory</code>. <code>MEMORY DOCTOR</code> reports fragmentation in plain words.</p>`,
        code: `redis-cli CONFIG GET active-defrag-*
# active-defrag-ignore-bytes 100mb, threshold-lower 10,
# threshold-upper 100, cycle-min 1, cycle-max 25 (defaults)
redis-cli MEMORY DOCTOR`,
        blocks: values([...LEFT.filter(([id]) => id !== 'k15'), ...NEW, ['k15', 3, 1]]),
        rows: [
          m('used_memory', '3.75G', 'bytes Redis has allocated', 'live'),
          m('used_memory_rss', '3.83G', 'page 4 went back to the OS', 'live', 'released'),
          m('mem_fragmentation_ratio', '1.02', 'RSS / used_memory', 'live', 'normal'),
        ],
      },
    ],
  },
  takeaways: [
    'Redis gets memory from an allocator (jemalloc in Linux builds), which rounds requests up to size classes and packs each class into shared pages.',
    'used_memory counts allocated bytes; used_memory_rss counts the pages the operating system gave the process.',
    'Deleting keys frees pieces, not pages: a page returns to the operating system only when nothing on it is in use, so RSS can stay near the peak.',
    'mem_fragmentation_ratio (RSS / used_memory) includes other overhead; allocator_frag_ratio measures the holes themselves.',
    'Active defrag (activedefrag yes, off by default, bundled jemalloc only) moves values out of sparse pages, from 10% fragmentation and 100 MB of waste, using 1% to 25% of the CPU.',
  ],
  further: [
    {
      label: 'Memory optimization: memory allocation',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/',
    },
    { label: 'INFO: the memory section', href: 'https://redis.io/docs/latest/commands/info/' },
    { label: 'redis.conf: ACTIVE DEFRAGMENTATION', href: 'https://github.com/redis/redis/blob/unstable/redis.conf' },
    { label: 'src/defrag.c', href: 'https://github.com/redis/redis/blob/unstable/src/defrag.c' },
  ],
};

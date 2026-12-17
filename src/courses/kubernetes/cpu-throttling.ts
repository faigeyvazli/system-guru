import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: the CPUs of an example node with 4 cores over 200 ms of time. One row per CPU (cpu0 at the back), one column
 * per 25 ms, so columns 1–4 are the first 100 ms CFS period and 5–8 the second. A bar on a row is a thread of the
 * container running on that CPU (teal) or a thread waiting because the group's quota is spent (amber, flat). The app
 * pod stands behind the floor; a second pod, job, joins in step 7. Times are the ideal case, not a measurement.
 */

const MS = ['0', '25', '50', '75', '100', '125', '150', '175'];

type Seg = 'run' | 'wait' | 'job';

/** A bar on CPU row `cpu` (1–4) over columns first..first+n-1. */
const bar = (id: string, cpu: number, first: number, n: number, seg: Seg, label: string, focus = false): Block => ({
  id,
  x: first - 1 + 0.12,
  y: cpu - 1 + 0.16,
  w: n - 0.24,
  d: 0.68,
  h: seg === 'wait' ? 0.08 : 0.3,
  kind: seg === 'run' ? K.pod : seg === 'wait' ? K.later : K.other,
  label,
  focus,
});

/** Four threads with a limit of 2 CPUs: run 50 ms, wait 50 ms, in `periods` periods. */
const throttled = (periods: number, focus: 'run' | 'wait' | null = null): Block[] =>
  [1, 2, 3, 4].flatMap((c) =>
    Array.from({ length: periods }, (_, p) => [
      bar(`c${c}-run${p + 1}`, c, 1 + 4 * p, 2, 'run', 'run', focus === 'run'),
      bar(`c${c}-wait${p + 1}`, c, 3 + 4 * p, 2, 'wait', 'wait', focus === 'wait'),
    ]).flat(),
  );

const app = (focus = false) => pillar('app', 1.2, -1.9, 'app', { kind: K.pod, h: 1.2, focus });
const job = (focus = false) => pillar('job', 5.2, -1.9, 'job', { kind: K.other, h: 1.2, focus });

const r = (who: string, used: string, left: string, threads: string, state: InspectorRow['state'], pill: string) =>
  row([who, used, left, threads], state, pill);

export const lesson: Lesson = {
  slug: 'cpu-throttling',
  module: 'resources',
  title: 'A CPU limit slows you, it does not kill you',
  summary:
    'Give a four-thread app a limit of 2 CPUs and watch it spend 100 ms worth of CPU time in the first 50 ms, then stand still until the period ends. This is CPU throttling by the kernel’s CFS quota, and why some teams set CPU requests without limits.',
  minutes: 11,
  versions: 'Kubernetes 1.33 to 1.37 on cgroup v2',
  prerequisites: ['Limits the kernel enforces', 'Requests reserve, limits cap'],
  scene: {
    floors: [
      {
        x: 0,
        y: 0,
        cols: 8,
        rows: 4,
        label: 'node CPUs · tile = 25 ms',
        colLabels: MS,
        rowLabels: ['cpu0', 'cpu1', 'cpu2', 'cpu3'],
      },
    ],
    legend: legend(['pod', 'app runs'], ['later', 'throttled'], ['other', 'other pod']),
    inspector: {
      title: 'CPU time per period',
      hint: 'quota from <code>cpu.max</code>; an example node with 4 CPUs, ideal timings',
      columns: ['container · period', 'CPU time used', 'quota left', 'threads'],
    },
    steps: [
      {
        title: 'A limit is time per period',
        body: `<p>Pod <code>app</code> has a CPU limit of 2. The kernel cannot hand out "2 CPUs", so it hands out time. It splits time into <em>periods</em> of 100 ms and gives the container's cgroup a quota of CPU time in each: 200 ms, written to <code>cpu.max</code> as <code>200000 100000</code> in microseconds.</p>
<p>The quota counts time on every CPU together. The floor shows the node's four CPUs over two periods, 25 ms per tile.</p>`,
        code: `kubectl run app --image=busybox --overrides='{"spec":{"containers":[{"name":"app","image":"busybox",
  "command":["sleep","3600"],"resources":{"limits":{"cpu":"2"}}}]}}'
kubectl exec app -- cat /sys/fs/cgroup/cpu.max
# 200000 100000`,
        blocks: [app(true)],
        rows: [
          r('app · 0–100 ms', '0 ms', '200 ms', '0', 'neutral', 'idle'),
          r('app · 100–200 ms', '0 ms', '200 ms', '0', 'neutral', 'idle'),
        ],
      },
      {
        title: 'One thread stays under it',
        body: `<p>One busy thread can run on only one CPU at a time. In a 100 ms period it uses at most 100 ms of CPU time, half the quota. It runs on <code>cpu0</code> through both periods and never waits.</p>
<p>So for a single-threaded program a limit of 2 changes nothing. The kernel may move the thread between CPUs, but the sum per period stays at 100 ms or less.</p>`,
        code: `kubectl exec app -- timeout 10 sh -c 'while :; do :; done'
kubectl exec app -- grep nr_throttled /sys/fs/cgroup/cpu.stat
# nr_throttled 0`,
        blocks: [app(true), bar('c1-run1', 1, 1, 8, 'run', 'thread 1', true)],
        rows: [
          r('app · 0–100 ms', '100 ms', '100 ms', '1', 'live', 'running'),
          r('app · 100–200 ms', '100 ms', '100 ms', '1', 'live', 'running'),
        ],
      },
      {
        title: 'The app sees four CPUs',
        body: `<p>Inside the container, <code>nproc</code> still prints 4. A CPU limit does not hide any CPU; it only caps time. Programs that size a thread pool from that count start one busy thread per CPU. Some runtimes read the cgroup's limit instead: Java since JDK 10, and Go since 1.25.</p>
<p>Four threads on four CPUs burn the quota four times as fast. After 50 ms, each has run 50 ms, and together they have used all 200 ms of this period.</p>`,
        code: `kubectl exec app -- nproc
# 4   (the node's CPUs, for example)
kubectl exec app -- sh -c 'for i in 1 2 3 4; do timeout 10 sh -c "while :; do :; done" & done; wait'`,
        blocks: [app(true), ...[1, 2, 3, 4].map((c) => bar(`c${c}-run1`, c, 1, 2, 'run', 'run', true))],
        rows: [r('app · 0–100 ms', '200 ms by 50 ms', '0 ms', '4', 'new', 'quota spent')],
      },
      {
        ask: {
          kind: 'choose',
          prompt: 'By 50 ms the four threads have used the whole 200 ms quota. What happens from 50 to 100 ms?',
          options: [
            'All four threads wait for the next period',
            'The kernel kills the container with <code>SIGKILL</code>',
            'Two threads keep running, at the 2 CPU limit',
          ],
          answer: 0,
          explain:
            'A CPU limit is a quota of time per period; once it is spent, the kernel takes the whole group off the CPUs until the quota refills at 100 ms, and kills nothing.',
        },
        title: 'Throttled until the period ends',
        body: `<p>With the quota spent, the kernel takes the whole group off the CPUs until the next period starts. The container is <em>throttled</em>: all four threads wait from 50 ms to 100 ms, even if the other CPUs sit idle.</p>
<p>Nothing is killed and nothing is logged. A request that arrives at 60 ms waits at least 40 ms before any thread of the app can run. Averaged over the period, the app used exactly 2 CPUs, its limit.</p>`,
        code: `kubectl exec app -- cat /sys/fs/cgroup/cpu.max
# 200000 100000   (200 ms of CPU time per 100 ms, across all CPUs)`,
        blocks: [app(), ...throttled(1, 'wait')],
        rows: [r('app · 0–100 ms', '200 ms', '0 ms', '4', 'warning', 'throttled 50 ms')],
      },
      {
        title: 'The next period, the same',
        body: `<p>At 100 ms the kernel refills the quota with another 200 ms. The four threads run again from 100 to 150 ms, spend it, and wait from 150 to 200 ms. The pattern repeats for as long as the threads stay busy.</p>
<p>That is how a CPU limit shows up in production: average CPU use looks fine, at or below the limit, while the slowest requests take tens of milliseconds longer than the work needs, because they land in a pause.</p>`,
        code: `kubectl top pod app
# NAME   CPU(cores)   MEMORY(bytes)
# app    2000m        ...   (needs metrics-server, see "Adding pods when load grows")`,
        blocks: [app(true), ...throttled(2)],
        rows: [
          r('app · 0–100 ms', '200 ms', '0 ms', '4', 'warning', 'throttled 50 ms'),
          r('app · 100–200 ms', '200 ms', '0 ms', '4', 'warning', 'throttled 50 ms'),
        ],
      },
      {
        title: 'cpu.stat counts the pauses',
        body: `<p>The cgroup keeps score in <code>cpu.stat</code>. <code>nr_periods</code> counts the periods that passed while the group was busy, <code>nr_throttled</code> those in which it ran out of quota, and <code>throttled_usec</code> the time it spent waiting, in microseconds.</p>
<p>A ratio of <code>nr_throttled</code> to <code>nr_periods</code> near 1 means the app hits its limit in almost every period. Monitoring tools report the same counters, often as <code>container_cpu_cfs_throttled_periods_total</code>.</p>`,
        code: `kubectl exec app -- grep -E 'nr_periods|nr_throttled|throttled_usec' /sys/fs/cgroup/cpu.stat
# nr_periods 100      (10 s of four busy threads, for example)
# nr_throttled 100
# throttled_usec ...`,
        blocks: [app(), ...throttled(2, 'wait')],
        rows: [
          r('app · 0–100 ms', '200 ms', '0 ms', '4', 'warning', 'throttled'),
          r('app · 100–200 ms', '200 ms', '0 ms', '4', 'warning', 'throttled'),
          r('cpu.stat', '+2 periods', '+2 throttled', '—', 'key', 'counts'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'Now <code>app</code> requests 2 CPUs and sets no limit, beside a pod <code>job</code> with the same request. Both want all four CPUs. How do they share?',
          options: [
            '<code>app</code> takes all four, as it has no limit',
            'Both are throttled at 200 ms per period',
            'About half each, as their requests match',
          ],
          answer: 2,
          explain:
            'Each CPU request becomes a weight, and equal weights split contested CPU time about evenly; with no limit, <code>cpu.max</code> reads <code>max</code>, so neither pod is throttled.',
        },
        title: 'A request sets a weight',
        body: `<p>Recreate <code>app</code> with a request of 2 CPUs and no limit, next to a pod <code>job</code> with the same request. The runtime turns each CPU request into a <em>weight</em> in <code>cpu.weight</code>. The exact number depends on the runtime version; a bigger request always gets a bigger weight.</p>
<p>A weight is not a cap. It only matters when CPUs are short: both pods want all four, so the kernel splits the time by weight, half each. The stage draws each half as two CPUs.</p>`,
        code: `kubectl exec app -- cat /sys/fs/cgroup/cpu.max /sys/fs/cgroup/cpu.weight
# max 100000
# ...   (a number from the request; runc 1.3.2 and crun 1.23 changed the formula)`,
        blocks: [
          app(true),
          job(true),
          bar('c1-run1', 1, 1, 8, 'run', 'app'),
          bar('c2-run1', 2, 1, 8, 'run', 'app'),
          bar('c3-job', 3, 1, 8, 'job', 'job'),
          bar('c4-job', 4, 1, 8, 'job', 'job'),
        ],
        rows: [
          r('app · 0–200 ms', '400 ms', 'no limit', '4', 'live', 'half by weight'),
          r('job · 0–200 ms', '400 ms', 'no limit', '4', 'neutral', 'half by weight'),
        ],
      },
      {
        title: 'No limit, no throttling',
        body: `<p>When <code>job</code> goes idle, <code>app</code> takes all four CPUs and is never throttled. Without a CPU limit a container may use every idle CPU on its node. That is why some teams set CPU requests and leave CPU limits out: they trade a hard cap for no pauses.</p>
<p>The cost is predictability. The app's speed now depends on its neighbours, and a pod without equal limits cannot be <code>Guaranteed</code>. A namespace's LimitRange may also add a default limit.</p>`,
        code: `kubectl get pod app -o jsonpath='{.status.qosClass}'
# Burstable`,
        blocks: [app(true), job(), ...[1, 2, 3, 4].map((c) => bar(`c${c}-run1`, c, 1, 8, 'run', 'app', true))],
        rows: [
          r('app · 0–200 ms', '800 ms', 'no limit', '4', 'live', 'never throttled'),
          r('job · 0–200 ms', '0 ms', 'no limit', '0', 'neutral', 'idle'),
        ],
      },
    ],
  },
  takeaways: [
    'A CPU limit becomes a CFS quota in cpu.max: CPU time per 100 ms period, counted across all CPUs (a limit of 2 is 200 ms).',
    'A multi-threaded app can spend a period’s quota early and then waits, throttled, until the next period starts; nothing is killed.',
    'nproc and similar counts still show every CPU of the node; a limit caps time, not the number of CPUs.',
    'cpu.stat counts nr_periods, nr_throttled and throttled_usec; a throttled ratio near 1 means the limit is hit in almost every period.',
    'A CPU request becomes cpu.weight, a share that only matters under contention; without a limit a container may use every idle CPU.',
  ],
  further: [
    {
      label: 'Resource management: how Kubernetes applies requests and limits',
      href: 'https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/',
    },
    {
      label: 'Assign CPU resources to containers and pods',
      href: 'https://kubernetes.io/docs/tasks/configure-pod-container/assign-cpu-resource/',
    },
    {
      label: 'Linux kernel: cgroup v2, CPU (cpu.max, cpu.stat)',
      href: 'https://docs.kernel.org/admin-guide/cgroup-v2.html',
    },
    {
      label: 'New conversion from cgroup v1 CPU shares to v2 CPU weight',
      href: 'https://kubernetes.io/blog/2026/01/30/new-cgroup-v1-to-v2-cpu-conversion-formula/',
    },
  ],
};

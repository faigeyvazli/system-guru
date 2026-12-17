import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: two floors. The back floor is the container's memory limit, 64 MiB as eight tiles of 8 MiB each; blocks on
 * it are what memory.current counts (anon memory of the processes from the left, page cache from the right). The
 * front floor is one 100 ms CPU period as ten tiles of 10 ms; a block is 10 ms the group ran or waited. The cgroup
 * stands as a pillar left of the memory floor, the processes in it as pillars behind: sleep (PID 1), tail (the
 * memory hog of steps 5–6) and loop (the busy loop of steps 7–8). Numbers are examples.
 */

const CPU_Y = 3;
const MB = ['8M', '16M', '24M', '32M', '40M', '48M', '56M', '64M'];
const MS = ['10', '20', '30', '40', '50', '60', '70', '80', '90', '100'];

const cgroup = (focus = false) => pillar('cg', -1.5, 0.1, 'cgroup', { kind: K.object, h: 1.2, focus });
const proc = (id: 'sleep' | 'tail' | 'loop', opts: { focus?: boolean; gone?: boolean } = {}) =>
  pillar(id, { sleep: 0.6, tail: 3.0, loop: 5.4 }[id], -1.9, id, {
    kind: opts.gone ? K.gone : K.pod,
    h: 1.1,
    focus: opts.focus,
  });
const joins = (...ids: string[]): Link[] => ids.map((id) => ({ id: `in-${id}`, from: id, to: 'cg', kind: 'points' }));

/** Memory of the shell and sleep: well under one tile, drawn as one. */
const base = (focus = false) => tup('anon', 1, K.pod, 'anon', { focus });
/** Page cache of /tmp/f: block n of 5 on tile 3 + n (tiles 4–8). */
const cache = (ns: number[], kind: Block['kind'] = K.data, focus = false) =>
  ns.map((n) => tup(`f${n}`, 3 + n, kind, 'file', { focus }));
/** tail's memory: block n on tile 1 + n (tiles 2–8). */
const hog = (count: number, kind: Block['kind'] = K.pod, focus = false) =>
  Array.from({ length: count }, (_, i) => tup(`t${i + 1}`, i + 2, kind, kind === K.gone ? 'kill' : 'tail', { focus }));
/** One CPU period: `run` tiles of running, then `wait` tiles throttled. */
const period = (run: number, wait: number, focus: 'run' | 'wait' | null = null) => [
  ...Array.from({ length: run }, (_, i) =>
    tup(`c${i + 1}`, i + 1, K.pod, 'run', { y0: CPU_Y, focus: focus === 'run' }),
  ),
  ...Array.from({ length: wait }, (_, i) =>
    tup(`c${run + i + 1}`, run + i + 1, K.later, 'wait', { y0: CPU_Y, focus: focus === 'wait' }),
  ),
];

const file = (name: string, value: string, meaning: string, state: InspectorRow['state'] = 'neutral', pill?: string) =>
  row([name, value, meaning], state, pill);

export const lesson: Lesson = {
  slug: 'cgroups',
  module: 'containers',
  title: 'Limits the kernel enforces',
  summary:
    'Give a container 64 MiB and half a CPU, then fill the memory and spin the CPU: watch the kernel drop cache, kill a process and pause the rest. These limits are cgroups, and Kubernetes writes the same files.',
  minutes: 11,
  versions: 'Kubernetes 1.33 to 1.37 on cgroup v2, Docker 20.10 and later',
  prerequisites: ['A container is a process with walls'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 8, rows: 1, label: 'memory · 64 MiB limit', colLabels: MB },
      { x: 0, y: CPU_Y, cols: 10, rows: 1, label: 'CPU · one 100 ms period', colLabels: MS },
    ],
    legend: legend(
      ['object', 'cgroup'],
      ['pod', 'in use'],
      ['data', 'page cache'],
      ['ending', 'reclaiming'],
      ['gone', 'killed'],
      ['later', 'throttled'],
    ),
    inspector: {
      title: 'Files of the container’s cgroup',
      hint: 'read inside the container from <code>/sys/fs/cgroup</code>; values are examples',
      columns: ['file', 'value', 'what it means'],
    },
    steps: [
      {
        title: 'A cgroup holds the process',
        body: `<p>Lesson 1 showed what a container can see. How much it may use is a separate question, and the kernel answers it with a <em>cgroup</em> (control group): a group of processes that share one set of limits and usage counters. Docker puts every container in a cgroup of its own.</p>
<p>Start a busybox container with 64 MiB of memory, no swap and half a CPU. On the host, <code>/proc/&lt;pid&gt;/cgroup</code> names its group. Inside, the cgroup namespace makes the same group look like the root, <code>/</code>.</p>`,
        code: `docker run -d --name box --memory 64m --memory-swap 64m --cpus 0.5 busybox sleep 3600
cat /proc/$(docker inspect -f '{{.State.Pid}}' box)/cgroup
# 0::/system.slice/docker-3f9a1c2b7d40….scope   (for example)
docker exec box cat /proc/1/cgroup
# 0::/`,
        blocks: [cgroup(true), proc('sleep', { focus: true }), base()],
        links: joins('sleep'),
        rows: [file('/proc/1/cgroup', '0::/', 'this group, seen from inside', 'key', 'cgroup')],
      },
      {
        title: 'One tree of folders',
        body: `<p>With cgroup v2, the <em>unified hierarchy</em>, all cgroups form one tree of directories mounted at <code>/sys/fs/cgroup</code>. Each directory is one cgroup, and the files in it are its settings and counters. Writing a file sets a limit; reading one shows usage.</p>
<p><code>cgroup.procs</code> lists the processes in the group, one PID per line. Inside the container that is <code>sleep</code>, PID 1, and also the <code>cat</code> that reads the file: every <code>docker exec</code> and every child process joins the same group, so one limit covers them all.</p>`,
        code: `docker exec box grep cgroup /proc/mounts
# cgroup /sys/fs/cgroup cgroup2 ro,nosuid,nodev,noexec,relatime 0 0
docker exec box cat /sys/fs/cgroup/cgroup.procs
# 1
# 13    the cat itself (for example)`,
        blocks: [cgroup(true), proc('sleep'), base()],
        links: joins('sleep'),
        rows: [file('cgroup.procs', '1, 13', 'every process in the group', 'key', 'cgroup')],
      },
      {
        title: 'memory.max is the cap',
        body: `<p>The memory limit lives in <em><code>memory.max</code></em>: 64 MiB, written as 67108864 bytes. The group's memory use may not go past it. Without a limit the file holds the word <code>max</code>.</p>
<p><code>memory.current</code> is what the group uses right now, for all its processes together. A sleeping busybox needs well under 1 MiB, so on this stage it takes the first 8 MiB tile and the other seven are free. That use is <code>anon</code> memory: memory the processes asked for, with no file behind it.</p>`,
        code: `docker exec box cat /sys/fs/cgroup/memory.max /sys/fs/cgroup/memory.current
# 67108864
# 352256   (for example)`,
        blocks: [cgroup(), proc('sleep'), base(true)],
        rows: [
          file('memory.max', '67108864', 'hard limit, 64 MiB', 'key', 'limit'),
          file('memory.current', '352256', 'in use now, about 0.3 MiB', 'live', 'in use'),
        ],
      },
      {
        title: 'File cache counts too',
        body: `<p>When a process reads or writes a file, the kernel keeps the file's pages in memory so the next read is fast. This <em>page cache</em> is charged to the cgroup of the process that brought the pages in. Write 40 MiB to a file and <code>memory.current</code> grows by about 40 MiB, though no process holds that memory.</p>
<p><code>memory.stat</code> splits the total: <code>anon</code> for what processes allocated, <code>file</code> for cache. The difference matters at the limit, because the kernel can drop cache, but anon memory needs swap to go anywhere.</p>`,
        code: `docker exec box dd if=/dev/zero of=/tmp/f bs=1M count=40
docker exec box grep -E '^(anon|file) ' /sys/fs/cgroup/memory.stat
# anon 274432       (for example)
# file 41955328`,
        blocks: [cgroup(), proc('sleep'), base(), ...cache([1, 2, 3, 4, 5], K.data, true)],
        rows: [
          file('memory.max', '67108864', 'hard limit, 64 MiB', 'key', 'limit'),
          file('memory.current', '42491904', 'about 40.5 MiB', 'live', 'in use'),
          file('memory.stat: file', '41955328', 'page cache of /tmp/f', 'chunk', 'cache'),
        ],
      },
      {
        title: 'At the cap, reclaim first',
        body: `<p>Now a process asks for more than fits. <code>head -c 100m /dev/zero | tail</code> makes <code>tail</code> hold 100 MiB in memory, because its input never ends a line. Each time the group is about to pass <code>memory.max</code>, the kernel first tries to <em>reclaim</em>: it frees page cache, writing changed pages to disk before it drops them.</p>
<p>The 40 MiB of cache shrinks to make room, and <code>tail</code> keeps growing. The <code>max</code> line in <code>memory.events</code> counts how often the group hit the limit.</p>`,
        code: `docker exec box sh -c 'head -c 100m /dev/zero | tail'
# (tail grows for a moment; the next step shows how it ends)
docker exec box grep max /sys/fs/cgroup/memory.events
# max 1520   (for example)`,
        blocks: [
          cgroup(),
          proc('sleep'),
          proc('tail', { focus: true }),
          base(),
          ...hog(4),
          ...cache([3, 4, 5], K.ending, true),
        ],
        rows: [
          file('memory.current', '67108864', 'at the limit', 'warning', 'full'),
          file('memory.stat: file', '25165824', 'cache being dropped', 'expiring', 'reclaim'),
          file('memory.events: max', '1520', 'times the group hit the limit', 'warning', 'counter'),
        ],
      },
      {
        title: 'Then the OOM killer',
        ask: {
          kind: 'choose',
          prompt:
            'The cache is gone, <code>tail</code> still wants more memory and there is no swap. What does the kernel do?',
          options: [
            'Lets the group go past <code>memory.max</code>',
            'Pauses <code>tail</code> until memory frees up',
            'Kills <code>tail</code>, and <code>sleep</code> keeps running',
          ],
          answer: 2,
          explain:
            'When reclaim cannot keep usage under <code>memory.max</code>, the kernel runs the OOM killer in the cgroup; it picks a victim mostly by memory use, and under Docker kills only that process.',
        },
        body: `<p>Once the cache is gone, <code>tail</code>'s memory has nowhere to go: there is no swap. Reclaim fails, and the kernel runs the <em>OOM killer</em> (out of memory) inside this cgroup. It picks a victim mostly by memory use, here <code>tail</code>, and sends it <code>SIGKILL</code>, which no process can catch. The exit code is 137: 128 plus 9, the signal's number.</p>
<p>Only <code>tail</code> died. <code>sleep</code> is still PID 1, so the container keeps running. <code>oom_kill</code> in <code>memory.events</code> counts the kill.</p>`,
        code: `docker exec box sh -c 'head -c 100m /dev/zero | tail'; echo $?
# 137
docker exec box grep -E '^oom(_kill)? ' /sys/fs/cgroup/memory.events
# oom 1
# oom_kill 1`,
        blocks: [cgroup(), proc('sleep'), proc('tail', { gone: true, focus: true }), base(), ...hog(7, K.gone, true)],
        rows: [
          file('memory.events: oom', '1', 'allocation failed at the limit', 'dead', 'oom'),
          file('memory.events: oom_kill', '1', 'processes killed: tail', 'dead', 'killed'),
          file('/proc/1 (sleep)', 'running', 'the container lives on', 'live', 'alive'),
        ],
      },
      {
        title: 'cpu.max is time per period',
        body: `<p>CPU is limited by time, not by cores. <code>cpu.max</code> holds two numbers in microseconds: a <em>quota</em> and a period. <code>--cpus 0.5</code> wrote <code>50000 100000</code>: in every 100 ms period, the group's processes may run for 50 ms in total, on any cores. Without a limit the file reads <code>max 100000</code>.</p>
<p>Start a busy loop in the container. It wants the CPU all the time, and for the first 50 ms of each period it gets it.</p>`,
        code: `docker exec box cat /sys/fs/cgroup/cpu.max
# 50000 100000
docker exec -d box sh -c 'while :; do :; done'`,
        blocks: [cgroup(), proc('sleep'), proc('loop', { focus: true }), base(), ...period(5, 0, 'run')],
        rows: [
          file('cpu.max', '50000 100000', '50 ms of every 100 ms', 'key', 'limit'),
          file('loop', 'running', 'uses the 50 ms quota', 'live', 'running'),
        ],
      },
      {
        title: 'Throttled, not killed',
        ask: {
          kind: 'choose',
          prompt: 'The loop has used its 50 ms of this period. What happens for the other 50 ms?',
          options: ['The kernel kills the loop', 'The loop waits off the CPU', 'The loop moves to an idle core'],
          answer: 1,
          explain:
            'Once the quota in <code>cpu.max</code> is spent, the group’s threads cannot run again until the next period starts, even when other cores are idle.',
        },
        body: `<p>After 50 ms the quota is spent. The kernel takes the group's processes off the CPU until the next period starts, even if other cores sit idle. This pause is <em>throttling</em>. Nothing is killed and no error appears; the program runs at half speed, and every request it serves waits longer.</p>
<p><code>cpu.stat</code> counts it: <code>nr_periods</code> is periods with work to do, <code>nr_throttled</code> how many of them ran out of quota, <code>throttled_usec</code> the time spent waiting. A later lesson shows what this does to a pod.</p>`,
        code: `docker exec box grep -E '^(nr_periods|nr_throttled|throttled_usec) ' /sys/fs/cgroup/cpu.stat
# nr_periods 600          (for example, after one minute)
# nr_throttled 598
# throttled_usec 29850000`,
        blocks: [cgroup(), proc('sleep'), proc('loop'), base(), ...period(5, 5, 'wait')],
        rows: [
          file('cpu.stat: nr_periods', '600', 'periods with work', 'neutral', 'counter'),
          file('cpu.stat: nr_throttled', '598', 'periods that ran out', 'warning', 'throttled'),
          file('cpu.stat: throttled_usec', '29850000', 'about 30 s spent waiting', 'warning', 'throttled'),
        ],
      },
      {
        title: 'Kubernetes writes the same files',
        body: `<p>Kubernetes uses the same mechanism. The kubelet passes each container's <code>resources.limits</code> to the container runtime, which writes them into the container's cgroup: <code>memory: 64Mi</code> becomes <code>memory.max</code>, <code>cpu: 500m</code> becomes <code>cpu.max</code>. <code>requests.cpu</code> becomes <em><code>cpu.weight</code></em>, a share that only counts when the CPUs are busy.</p>
<p>One difference: on cgroup v2, Kubernetes 1.28 and later tell the kernel to treat each container as one unit, so an OOM kill stops all of its processes, not only the largest.</p>`,
        code: `kubectl apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata: {name: lim}
spec:
  containers:
  - {name: lim, image: busybox:1.36, command: [sleep, "3600"], resources: {limits: {memory: 64Mi, cpu: 500m}}}
EOF
kubectl exec lim -- cat /sys/fs/cgroup/memory.max /sys/fs/cgroup/cpu.max
# 67108864
# 50000 100000`,
        blocks: [cgroup(true), proc('sleep'), base()],
        links: joins('sleep'),
        rows: [
          file('memory.max', '67108864', 'from limits.memory: 64Mi', 'key', 'limit'),
          file('cpu.max', '50000 100000', 'from limits.cpu: 500m', 'key', 'limit'),
          file('cpu.weight', 'from requests.cpu', 'share when CPUs are busy', 'neutral', 'share'),
        ],
      },
    ],
  },
  takeaways: [
    'A cgroup is a group of processes with shared limits and counters; with cgroup v2 every cgroup is a directory under /sys/fs/cgroup.',
    'memory.max is a hard cap that counts page cache too; at the cap the kernel reclaims cache first, then the OOM killer kills a process in the group with SIGKILL (exit code 137).',
    'cpu.max is a quota per period: 50000 100000 means 50 ms of CPU time in every 100 ms, across all cores.',
    'A process over its CPU quota is throttled until the next period, never killed; cpu.stat counts it.',
    'Kubernetes turns limits.memory into memory.max, limits.cpu into cpu.max and requests.cpu into cpu.weight.',
  ],
  further: [
    {
      label: 'Control Group v2 — Linux kernel documentation',
      href: 'https://docs.kernel.org/admin-guide/cgroup-v2.html',
    },
    { label: 'cgroups(7) — Linux manual page', href: 'https://man7.org/linux/man-pages/man7/cgroups.7.html' },
    {
      label: 'Docker: resource constraints',
      href: 'https://docs.docker.com/engine/containers/resource_constraints/',
    },
    { label: 'Kubernetes: about cgroup v2', href: 'https://kubernetes.io/docs/concepts/architecture/cgroups/' },
  ],
};

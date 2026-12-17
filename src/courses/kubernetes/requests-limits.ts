import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: one example node with 4 CPUs and 4 GiB allocatable, drawn as two floors of eight tiles and two rows. The back
 * floor counts CPU (one tile = 500m), the front floor memory (one tile = 512Mi). On each floor the back row sums
 * requests and the front row sums limits: a pod stands on as many request tiles as it requests (a block), and a flat
 * marker covers as many limit tiles as its limit. The tiles are running sums, not places on the machine. Pods: api
 * (1 CPU and 1Gi, limits 2 CPUs and 1Gi), web (500m and 512Mi, no limits), db (limits only, 1 CPU and 1Gi), batch
 * (nothing set; stands beside the node because it reserves nothing) and big (3 CPUs, waits behind the node). The
 * scheduler stands left of the CPU floor, the kubelet left of the memory floor.
 */

const MEM_Y = 4;

type Pod = 'api' | 'web' | 'db';
/** [first tile, tile count] on each row of each floor. */
type Seat = [number, number];
type Place = { cpu: Seat; mem: Seat; cpuLim?: Seat; memLim?: Seat };

/** A run of tiles first..first+n-1 on the row at y. Requests are blocks, limits flat markers. */
const span = (id: string, y: number, [first, n]: Seat, label: string, limit: boolean, focus = false): Block => ({
  id,
  x: first - 1 + 0.14,
  y: y + 0.14,
  w: n - 0.28,
  d: 0.72,
  h: limit ? 0.08 : 0.5,
  kind: limit ? K.later : K.pod,
  label,
  focus,
});

const PLACE: Record<Pod, Place> = {
  api: { cpu: [1, 2], mem: [1, 2], cpuLim: [1, 4], memLim: [1, 2] },
  web: { cpu: [3, 1], mem: [3, 1] },
  db: { cpu: [4, 2], mem: [4, 2], cpuLim: [5, 2], memLim: [3, 2] },
};
/** After the in-place resize, web holds two CPU tiles and db moves up one. */
const RESIZED: Record<Pod, Place> = { ...PLACE, web: { cpu: [3, 2], mem: [3, 1] }, db: { ...PLACE.db, cpu: [5, 2] } };

const pods = (
  shown: Pod[],
  opts: { focus?: Pod[]; limits?: boolean; limitFocus?: Pod[]; place?: Record<Pod, Place> } = {},
): Block[] =>
  shown.flatMap((p) => {
    const at = (opts.place ?? PLACE)[p];
    const f = opts.focus?.includes(p) ?? false;
    const out = [span(`${p}-cpu`, 0, at.cpu, p, false, f), span(`${p}-mem`, MEM_Y, at.mem, p, false, f)];
    if (opts.limits && at.cpuLim && at.memLim) {
      const lf = opts.limitFocus?.includes(p) ?? false;
      out.push(span(`${p}-cpu-lim`, 1, at.cpuLim, p, true, lf));
      out.push(span(`${p}-mem-lim`, MEM_Y + 1, at.memLim, p, true, lf));
    }
    return out;
  });

const sched = (focus = false) => pillar('sched', -1.5, 0.1, 'scheduler', { kind: K.control, h: 1.2, focus });
const kubelet = (focus = false) => pillar('kubelet', -1.5, MEM_Y + 0.1, 'kubelet', { kind: K.control, h: 1.2, focus });
/** big: requests 3 CPUs, waits behind the node. */
const big = (focus = false): Block => ({
  id: 'big',
  x: 2.14,
  y: -1.9,
  w: 5.72,
  d: 0.72,
  h: 0.5,
  kind: K.pending,
  label: 'big',
  focus,
});
/** batch: no requests or limits, so it stands beside the node and holds no tile. */
const batch = (focus = false) => pillar('batch', 8.9, -1.4, 'batch', { kind: K.other, h: 1.0, focus });

const places = (...ids: Pod[]): Link[] =>
  ids.map((p) => ({ id: `s-${p}`, from: 'sched', to: `${p}-cpu`, kind: 'points' }));

type Pill = 'placed' | 'Guaranteed' | 'Burstable' | 'BestEffort' | 'Pending' | 'free';
const STATE: Record<Pill, InspectorRow['state']> = {
  placed: 'live',
  Guaranteed: 'live',
  Burstable: 'live',
  BestEffort: 'neutral',
  Pending: 'new',
  free: 'key',
};
const r = (pod: string, cpu: string, mem: string, pill: Pill) => row([pod, cpu, mem], STATE[pill], pill);
const free = (cpu: string, mem: string) => r('free for requests', cpu, mem, 'free');

export const lesson: Lesson = {
  slug: 'requests-limits',
  module: 'resources',
  title: 'Requests reserve, limits cap',
  summary:
    'Place four pods on one node and watch the scheduler count what they ask for, not what they use, while the kubelet turns their caps into kernel settings. These are resource requests and limits, and the QoS classes that follow from them.',
  minutes: 12,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['Limits the kernel enforces', 'How a pod gets a node'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 8, rows: 2, label: 'CPU · tile = 500m', rowLabels: ['req', 'lim'] },
      { x: 0, y: MEM_Y, cols: 8, rows: 2, label: 'memory · tile = 512Mi', rowLabels: ['req', 'lim'] },
    ],
    legend: legend(
      ['pod', 'reserved'],
      ['later', 'limit'],
      ['pending', 'waiting'],
      ['other', 'reserves nothing'],
      ['control', 'component'],
    ),
    inspector: {
      title: 'Requests and limits',
      hint: 'from <code>kubectl get pod -o yaml</code>; an example node with 4 CPUs and 4 GiB allocatable',
      columns: ['pod', 'CPU request · limit', 'memory request · limit'],
    },
    steps: [
      {
        title: 'A node offers allocatable room',
        body: `<p>Every node reports how much CPU and memory it can give to pods: its <em>allocatable</em> amount. It is the machine's capacity minus what the kubelet keeps back for the operating system, for itself and as an eviction margin, all of which an administrator sets.</p>
<p>The stage shows an example node with 4 CPUs and 4 GiB allocatable. The back floor counts CPU in tiles of half a CPU, the front floor memory in tiles of 512 MiB. On each floor the back row will sum what pods reserve, the front row what they may use at most. Nothing runs yet.</p>`,
        code: `kubectl describe node kind-control-plane | grep -A3 -E '^(Capacity|Allocatable):'
# Capacity:     cpu: 4  memory: ...
# Allocatable:  cpu: 4  memory: ...   (your laptop's numbers)`,
        blocks: [sched(), kubelet()],
        rows: [free('4', '4Gi')],
      },
      {
        title: 'A request reserves room',
        body: `<p>Pod <code>api</code> asks for 1 CPU and 1 GiB. That is a <em>request</em>: the amount the pod is promised. The scheduler adds up the requests of every pod already on a node and places the new pod only if the sum stays within allocatable.</p>
<p>So <code>api</code> takes two tiles on each floor. The manifest also sets limits, a CPU limit of 2 and a memory limit of 1 GiB. The scheduler ignores those; they come back in step 5.</p>`,
        code: `kubectl apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata: {name: api}
spec:
  containers:
  - name: api
    image: nginx
    resources:
      requests: {cpu: "1", memory: 1Gi}
      limits: {cpu: "2", memory: 1Gi}
EOF`,
        blocks: [sched(true), kubelet(), ...pods(['api'], { focus: ['api'] })],
        links: places('api'),
        rows: [r('api', '1 · 2', '1Gi · 1Gi', 'placed'), free('3', '3Gi')],
      },
      {
        title: 'CPU in cores, memory in bytes',
        body: `<p>CPU is counted in cores: <code>1</code> is one physical or virtual core, and <code>500m</code>, five hundred <em>millicpu</em>, is half of one. Kubernetes accepts nothing finer than <code>1m</code>. Pod <code>web</code> requests <code>500m</code>.</p>
<p>Memory is counted in bytes. <code>Mi</code> means 1,048,576 bytes, <code>M</code> means 1,000,000, and a small <code>m</code> means a thousandth of a byte: <code>400m</code> of memory is 0.4 bytes, almost always a typo for <code>400Mi</code>. Pod <code>web</code> requests <code>512Mi</code> and sets no limits.</p>`,
        code: `kubectl get pod web -o jsonpath='{.spec.containers[0].resources}'
# {"requests":{"cpu":"500m","memory":"512Mi"}}`,
        blocks: [sched(true), kubelet(), ...pods(['api', 'web'], { focus: ['web'] })],
        links: places('web'),
        rows: [
          r('api', '1 · 2', '1Gi · 1Gi', 'placed'),
          r('web', '500m · none', '512Mi · none', 'placed'),
          free('2.5', '2.5Gi'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'Pod <code>big</code> requests 3 CPUs, and this is the only node. <code>api</code> and <code>web</code> sit idle. What does the scheduler do?',
          options: [
            'Places it, since the node’s CPUs are idle',
            'Places it and slows <code>api</code> and <code>web</code> down',
            'Leaves it <code>Pending</code>, as 3 CPUs do not fit',
          ],
          answer: 2,
          explain:
            'The scheduler adds up requests, not usage: 1.5 of the 4 CPUs are already requested, so 3 more do not fit however idle the pods are.',
        },
        title: 'Requests decide, not usage',
        body: `<p>Pod <code>big</code> requests 3 CPUs. The requests on this node add up to 1.5 CPUs, so 2.5 are free, and 3 do not fit. The scheduler finds no node with room, and <code>big</code> stays <code>Pending</code> with a <code>FailedScheduling</code> event.</p>
<p>The scheduler compares requests with allocatable, never with what pods use right now. Even if <code>api</code> and <code>web</code> sit idle at almost 0 CPU, their requests still hold the tiles, and a node that looks empty can turn a pod away.</p>`,
        code: `kubectl get events --field-selector reason=FailedScheduling
# ... 0/1 nodes are available: 1 Insufficient cpu. ...`,
        blocks: [sched(true), kubelet(), ...pods(['api', 'web']), big(true)],
        rows: [
          r('api', '1 · 2', '1Gi · 1Gi', 'placed'),
          r('web', '500m · none', '512Mi · none', 'placed'),
          r('big', '3 · none', 'none', 'Pending'),
          free('2.5', '2.5Gi'),
        ],
      },
      {
        ask: {
          kind: 'pick',
          prompt: 'Which component on stage acts on <code>api</code>’s limits, so that they end up in its cgroup?',
          answer: 'kubelet',
          explain:
            'The scheduler counts only requests; the kubelet passes the limits to the container runtime, which writes them into the container’s cgroup as <code>cpu.max</code> and <code>memory.max</code>.',
        },
        title: 'A limit becomes a cgroup file',
        body: `<p>A <em>limit</em> is a cap on what a container may use. The kubelet hands it to the container runtime, which writes it into the container's cgroup. The CPU limit of 2 becomes <code>cpu.max</code>: 200,000 microseconds of CPU time in every 100,000-microsecond period. The memory limit becomes <code>memory.max</code> in bytes.</p>
<p>The front rows show the limits: 4 CPU tiles and 2 memory tiles for <code>api</code>. Pod <code>web</code> has none, so its cgroup files read <code>max</code>: it may use any idle CPU and memory on the node.</p>`,
        code: `kubectl exec api -- cat /sys/fs/cgroup/cpu.max /sys/fs/cgroup/memory.max
# 200000 100000
# 1073741824`,
        blocks: [sched(), kubelet(true), ...pods(['api', 'web'], { limits: true, limitFocus: ['api'] }), big()],
        rows: [
          r('api', '1 · 2', '1Gi · 1Gi', 'placed'),
          r('web', '500m · none', '512Mi · none', 'placed'),
          r('big', '3 · none', 'none', 'Pending'),
          free('2.5', '2.5Gi'),
        ],
      },
      {
        title: 'A limit alone sets the request',
        body: `<p>Pod <code>db</code> sets only limits: 1 CPU and 1 GiB. When a container has a limit and no request, and no admission rule fills one in, Kubernetes copies the limit into the request. So <code>db</code> reserves exactly what it may use, two tiles on each floor.</p>
<p>One CPU fits in the 2.5 that were free, so the scheduler places <code>db</code>, and 1.5 CPUs stay free. Pod <code>big</code> still asks for 3, so it keeps waiting.</p>`,
        code: `kubectl get pod db -o jsonpath='{.spec.containers[0].resources.requests}'
# {"cpu":"1","memory":"1Gi"}`,
        blocks: [
          sched(true),
          kubelet(),
          ...pods(['api', 'web', 'db'], { limits: true, focus: ['db'], limitFocus: ['db'] }),
          big(),
        ],
        links: places('db'),
        rows: [
          r('api', '1 · 2', '1Gi · 1Gi', 'placed'),
          r('web', '500m · none', '512Mi · none', 'placed'),
          r('db', '1 · 1 (copied)', '1Gi · 1Gi (copied)', 'placed'),
          r('big', '3 · none', 'none', 'Pending'),
          free('1.5', '1.5Gi'),
        ],
      },
      {
        title: 'Three QoS classes',
        body: `<p>From requests and limits Kubernetes gives each pod a <em>QoS class</em>. <code>Guaranteed</code>: every container has CPU and memory requests and limits, each limit equal to its request, like <code>db</code>. <code>BestEffort</code>: no container sets any CPU or memory request or limit, like <code>batch</code>, which reserves no tile. <code>Burstable</code>: everything in between, like <code>api</code> and <code>web</code>.</p>
<p>The class is fixed when the pod is created. It decides who goes first when a node runs short of memory, the next lesson.</p>`,
        code: `kubectl get pods -o custom-columns=NAME:.metadata.name,QOS:.status.qosClass
# NAME    QOS
# api     Burstable
# batch   BestEffort
# db      Guaranteed
# web     Burstable`,
        blocks: [sched(), kubelet(), ...pods(['api', 'web', 'db'], { limits: true }), big(), batch(true)],
        rows: [
          r('api', '1 · 2', '1Gi · 1Gi', 'Burstable'),
          r('web', '500m · none', '512Mi · none', 'Burstable'),
          r('db', '1 · 1', '1Gi · 1Gi', 'Guaranteed'),
          r('batch', 'none', 'none', 'BestEffort'),
          r('big', '3 · none', 'none', 'Pending'),
        ],
      },
      {
        title: 'The node adds it all up',
        body: `<p><code>kubectl describe node</code> ends with <em>Allocated resources</em>: the sums of requests and limits of the pods on the node, as amounts and as a share of allocatable. These are the two rows of each floor: 5 CPU tiles of requests are 2.5 CPUs, 62% of 4, and 6 tiles of limits are 3 CPUs.</p>
<p>Limits can add up to more than 100%. Nothing reserves them, so a node can promise every pod a high cap as long as they do not all reach it together. A real kind node also counts its <code>kube-system</code> pods, which this example leaves out.</p>`,
        code: `kubectl describe node kind-control-plane | grep -A6 'Allocated resources'
#   Resource  Requests      Limits
#   cpu       2500m (62%)   3 (75%)
#   memory    2560Mi (62%)  2Gi (50%)   (this example's sums)`,
        blocks: [sched(), kubelet(true), ...pods(['api', 'web', 'db'], { limits: true }), big(), batch()],
        rows: [
          r('api', '1 · 2', '1Gi · 1Gi', 'Burstable'),
          r('web', '500m · none', '512Mi · none', 'Burstable'),
          r('db', '1 · 1', '1Gi · 1Gi', 'Guaranteed'),
          r('batch', 'none', 'none', 'BestEffort'),
          r('requests · limits', '2500m · 3', '2560Mi · 2Gi', 'free'),
        ],
      },
      {
        title: 'Resizing without a restart',
        body: `<p>Requests and limits used to be fixed for a pod's life. With <em>in-place resize</em> you change them on a running pod through its <code>resize</code> subresource, and the kubelet rewrites the cgroup files without restarting the container. It is beta and on by default in Kubernetes 1.33 and 1.34, and stable since 1.35.</p>
<p>Here <code>web</code> grows to 1 CPU and takes a second tile. The resize must keep the pod's QoS class, and the node must still have room for the new request.</p>`,
        code: `kubectl patch pod web --subresource resize --patch \\
  '{"spec":{"containers":[{"name":"web","resources":{"requests":{"cpu":"1"}}}]}}'
kubectl get pod web -o jsonpath='{.status.containerStatuses[0].restartCount}'
# 0`,
        blocks: [
          sched(),
          kubelet(true),
          ...pods(['api', 'web', 'db'], { limits: true, focus: ['web'], place: RESIZED }),
          big(),
          batch(),
        ],
        rows: [
          r('api', '1 · 2', '1Gi · 1Gi', 'Burstable'),
          r('web', '1 · none', '512Mi · none', 'Burstable'),
          r('db', '1 · 1', '1Gi · 1Gi', 'Guaranteed'),
          r('batch', 'none', 'none', 'BestEffort'),
          r('big', '3 · none', 'none', 'Pending'),
          free('1', '1.5Gi'),
        ],
      },
    ],
  },
  takeaways: [
    'The scheduler places a pod only if the sum of requests on a node, its own included, stays within the node’s allocatable amount; actual usage does not count.',
    'Limits are not reserved: the kubelet passes them to the runtime, which writes cpu.max and memory.max in the container’s cgroup.',
    'CPU is counted in cores (500m is half a core); memory in bytes, where Mi is 2^20, M is 10^6 and m is a thousandth.',
    'A limit without a request becomes the request too; equal requests and limits on every container make a pod Guaranteed, none at all make it BestEffort, anything else is Burstable.',
    'In-place resize changes requests and limits of a running pod; it is stable since Kubernetes 1.35.',
  ],
  further: [
    {
      label: 'Resource management for pods and containers',
      href: 'https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/',
    },
    { label: 'Pod quality of service classes', href: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-qos/' },
    {
      label: 'Resize CPU and memory resources assigned to containers',
      href: 'https://kubernetes.io/docs/tasks/configure-pod-container/resize-container-resources/',
    },
    {
      label: 'Linux kernel: cgroup v2 (cpu.max, memory.max)',
      href: 'https://docs.kernel.org/admin-guide/cgroup-v2.html',
    },
  ],
};

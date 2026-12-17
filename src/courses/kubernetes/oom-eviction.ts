import type { Block, InspectorRow, Link, Step } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: the memory of one example node with 4 GiB, as eight tiles of 512 MiB. A pod stands on as many tiles as it
 * uses right now (not what it requests); an empty tile carries a flat "free" marker, so the markers are what the
 * kubelet calls memory.available. Pods: db (Guaranteed, 1Gi request and limit) on tiles 1–2, cart (Burstable, 512Mi
 * request, 1Gi limit) on 3 and growing into 4, cron (BestEffort) on 5, web (Burstable, 256Mi request, no limit) on 6
 * and growing to 8. The kubelet and the kernel stand behind the floor.
 */

type Pod = 'db' | 'cart' | 'cron' | 'web';
type Look = 'run' | 'ending' | 'gone';
const KIND = { run: K.pod, ending: K.ending, gone: K.gone } as const;
const FIRST: Record<Pod, number> = { db: 1, cart: 3, cron: 5, web: 6 };

/** Pod p on tiles FIRST[p] .. FIRST[p] + n - 1. */
const pod = (p: Pod, n: number, look: Look = 'run', focus = false): Block => ({
  id: p,
  x: FIRST[p] - 1 + 0.14,
  y: 0.14,
  w: n - 0.28,
  d: 0.72,
  h: 0.5,
  kind: KIND[look],
  label: p,
  focus,
});
/** cron under the what-if once it grows to 1Gi: tiles 4 and 5 (cart stays on tile 3 there). */
const cron2 = (look: Look = 'run', focus = false): Block => ({ ...pod('cron', 2, look, focus), x: 3 + 0.14 });
const free = (tiles: number[], focus = false): Block[] =>
  tiles.map((t) => tup(`free${t}`, t, K.marker, 'free', { focus }));

const kubelet = (focus = false) => pillar('kubelet', 8.6, -1.3, 'kubelet', { kind: K.control, h: 1.2, focus });
const kernel = (focus = false) => pillar('kernel', 4.2, -1.9, 'kernel', { kind: K.other, h: 1.2, focus });
const hits = (to: Pod | string, from = 'kernel'): Link[] => [{ id: `${from}-${to}`, from, to, kind: 'points' }];

/** Pods as the node first shows them: db 2 tiles, cart 1, cron 1, web 1; tiles 4, 7, 8 free. */
const start = (): Block[] => [pod('db', 2), pod('cart', 1), pod('cron', 1), pod('web', 1), ...free([4, 7, 8])];

const r = (p: string, qos: string, req: string, use: string, state: InspectorRow['state'], pill?: string) =>
  row([p, qos, req, use], state, pill);
const DB = (pill = 'running') => r('db', 'Guaranteed', '1Gi · 1Gi', '900Mi', 'live', pill);
const CART = (use = '512Mi', pill = 'running', state: InspectorRow['state'] = 'live') =>
  r('cart', 'Burstable', '512Mi · 1Gi', use, state, pill);
const CRON = (pill = 'running') => r('cron', 'BestEffort', 'none · none', '512Mi', 'live', pill);
const WEB = (use = '512Mi', pill = 'running', state: InspectorRow['state'] = 'live') =>
  r('web', 'Burstable', '256Mi · none', use, state, pill);
/** web under the what-if: memory request and limit 1.5Gi, CPU request equal to its limit, so Guaranteed. */
const WEB_G = (use = '512Mi', pill = 'running', state: InspectorRow['state'] = 'live') =>
  r('web', 'Guaranteed', '1.5Gi · 1.5Gi', use, state, pill);

/** One of the lesson's own steps with web as Guaranteed: same text and stage, web's row changed, no question. */
const withGuaranteedWeb = (own: Step): Step => {
  const s: Step = { ...own, rows: own.rows?.map((x) => (x.cells[0] === 'web' ? WEB_G() : x)) };
  delete s.ask;
  return s;
};

export const lesson: Lesson = {
  slug: 'oom-eviction',
  module: 'resources',
  title: 'When a node runs out of memory',
  summary:
    'Watch one container cross its own memory limit and get killed by the kernel, then watch a whole node run short and the kubelet pick a pod to remove. These are OOM kills and node-pressure eviction, and they follow different rules.',
  minutes: 12,
  versions: 'Kubernetes 1.33 to 1.37 on cgroup v2',
  prerequisites: ['Requests reserve, limits cap', 'Limits the kernel enforces', 'Why a pod keeps restarting'],
  scene: {
    cols: 8,
    rows: 1,
    floorLabel: 'node memory · tile = 512Mi',
    legend: legend(
      ['pod', 'in use'],
      ['marker', 'free'],
      ['ending', 'being evicted'],
      ['gone', 'killed'],
      ['control', 'kubelet'],
      ['other', 'kernel'],
    ),
    inspector: {
      title: 'Pods on the node',
      hint: 'an example node with 4 GiB; usage from <code>memory.current</code> of each pod, rounded',
      columns: ['pod', 'QoS class', 'request · limit', 'in use'],
    },
    // Steps 1 to 4 read the same when web is Guaranteed; they are added below the lesson with web's row changed.
    whatIf: {
      label: 'web QoS class',
      options: ['Burstable', 'Guaranteed'],
      steps: {
        5: {
          title: 'Usage within the request',
          body: `<p>Pod <code>web</code> sets its memory request and limit both to 1.5 GiB, and its CPU request equal to its CPU limit. When every container's requests equal its limits for memory and CPU, the pod's <em>QoS class</em>, the group Kubernetes files it under, is <code>Guaranteed</code>. Its traffic grows and it now uses 1 GiB.</p>
<p>That is still under its request. The scheduler counted the full 1.5 GiB for <code>web</code> when it placed the pod, so <code>web</code> borrows nothing from other pods. Its cgroup's <code>memory.max</code> is 1.5 GiB, and the node still has room.</p>`,
          code: `kubectl get pod web -o jsonpath='{.status.qosClass}'
# Guaranteed
kubectl exec web -- cat /sys/fs/cgroup/memory.max
# 1610612736    (1.5 GiB)`,
          blocks: [
            kubelet(),
            kernel(),
            pod('db', 2),
            pod('cart', 1),
            pod('cron', 1),
            pod('web', 2, 'run', true),
            ...free([4, 8]),
          ],
          rows: [
            DB(),
            CART(),
            CRON(),
            WEB_G('1Gi', 'within request'),
            r('memory.available', 'node', 'threshold 100Mi', '1Gi', 'key', 'free'),
          ],
        },
        6: {
          title: 'The node is under pressure',
          body: `<p>Now <code>cron</code> grows to 1 GiB and <code>web</code> to 1.5 GiB, all of its request. No tile is free and <code>memory.available</code> drops under 100 MiB. The kubelet sets the node condition <em><code>MemoryPressure</code></em> to <code>True</code>.</p>
<p><code>web</code> uses the most memory, but only what it asked for, and its limit stops it there. <code>cart</code> stays within its 512 MiB request. Only <code>cron</code>, which requested nothing, uses memory beyond a request. A taint on the node now keeps new pods that do not tolerate it from being scheduled here, but the pods already running stay, and the kubelet has to free memory itself.</p>`,
          code: `kubectl describe node | grep MemoryPressure
#   MemoryPressure  True  ...  KubeletHasInsufficientMemory  kubelet has insufficient memory available`,
          blocks: [kubelet(true), kernel(), pod('db', 2), pod('cart', 1), cron2(), pod('web', 3)],
          rows: [
            DB(),
            CART('512Mi', 'at request'),
            r('cron', 'BestEffort', 'none · none', '1Gi', 'new', 'over request'),
            WEB_G('1.5Gi', 'at request'),
            r('memory.available', 'node', 'threshold 100Mi', '< 100Mi', 'warning', 'pressure'),
          ],
        },
        7: {
          title: 'Who goes first',
          body: `<p>The kubelet ranks pods by three things in order: whether a pod uses more than it requested, its <em>priority</em> (a number from its PriorityClass, the same here), and how far its use is above its request. A <code>Guaranteed</code> pod can never pass its request, since its limit is the same number.</p>
<p>Only <code>cron</code> uses more than it requested, so the first test alone puts it first. <code>web</code> uses the most memory, but it waits at the back with <code>db</code> and <code>cart</code>.</p>`,
          code: `kubectl get pods -o custom-columns=NAME:.metadata.name,PRIORITY:.spec.priority,QOS:.status.qosClass
# NAME   PRIORITY   QOS
# cart   0          Burstable
# cron   0          BestEffort
# db     0          Guaranteed
# web    0          Guaranteed`,
          blocks: [kubelet(true), kernel(), pod('db', 2), pod('cart', 1), cron2('ending', true), pod('web', 3)],
          links: hits('cron', 'kubelet'),
          rows: [
            r('cron', 'BestEffort', 'none · none', '1Gi (+1Gi)', 'expiring', '1st'),
            CART('512Mi (= request)', 'within request'),
            WEB_G('1.5Gi (= request)', 'within request'),
            DB('within request'),
          ],
        },
        8: {
          title: 'Evicted, phase Failed',
          body: `<p>The kubelet <em>evicts</em> <code>cron</code>: it stops the pod and marks it with phase <code>Failed</code>, reason <code>Evicted</code> and a message naming memory. On a hard threshold there is no grace period, and the kubelet ignores the pod's <code>terminationGracePeriodSeconds</code> and any PodDisruptionBudget.</p>
<p>Two tiles are free again, so <code>memory.available</code> is back near 1 GiB, above the 100 MiB threshold, and the kubelet evicts nothing more. <code>web</code>, the largest pod, keeps running. If a controller such as a Job owns <code>cron</code>, it creates a new pod, which the scheduler places wherever there is room.</p>`,
          code: `kubectl get pod cron -o jsonpath='{.status.phase} {.status.reason}: {.status.message}'
# Failed Evicted: The node was low on resource: memory. ...`,
          blocks: [kubelet(true), kernel(), pod('db', 2), pod('cart', 1), cron2('gone', true), pod('web', 3)],
          rows: [
            r('cron', 'BestEffort', 'none · none', '0', 'dead', 'Evicted'),
            CART(),
            WEB_G('1.5Gi'),
            DB(),
            r('memory.available', 'node', 'threshold 100Mi', '1Gi', 'key', 'free'),
          ],
        },
        9: {
          title: 'When the kernel is faster',
          body: `<p>Memory can fill up between two kubelet checks. Then the kernel's OOM killer acts for the whole node and kills the process with the highest score: its share of memory, plus an <em><code>oom_score_adj</code></em> the kubelet set from the QoS class.</p>
<p><code>Guaranteed</code> containers get -997, so <code>db</code> and <code>web</code> score lowest here, though <code>web</code> uses the most. A <code>Burstable</code> one gets 1000 minus its memory request as thousandths of the node's memory, between 2 and 999: 875 for <code>cart</code>. With <code>cron</code> gone, <code>cart</code> would die first.</p>`,
          code: `kubectl exec web -- cat /proc/1/oom_score_adj
# -997
kubectl exec cart -- cat /proc/1/oom_score_adj
# 875   (on this 4 GiB example node)`,
          blocks: [kubelet(), kernel(true), pod('db', 2), pod('cart', 1), ...free([4, 5]), pod('web', 3)],
          rows: [
            r('db', 'Guaranteed', 'oom_score_adj', '-997', 'live', 'lowest'),
            r('web', 'Guaranteed', 'oom_score_adj', '-997', 'live', 'lowest'),
            r('cart', 'Burstable', 'oom_score_adj', '875', 'expiring', 'highest'),
          ],
        },
      },
    },
    steps: [
      {
        title: 'Pods share the node’s memory',
        body: `<p>Four pods run on a node with 4 GiB. Each tile is 512 MiB, and a pod covers the tiles it uses right now, which can be more or less than it requested. Empty tiles are free memory.</p>
<p>The kernel counts each container's memory in its cgroup, in <code>memory.current</code>. Two separate guards watch these numbers. The kernel stops a single container that goes over its own limit. The kubelet steps in when the whole node runs short. This lesson takes them one at a time.</p>`,
        code: `kubectl exec cart -- cat /sys/fs/cgroup/memory.current /sys/fs/cgroup/memory.max
# 536870912     (512 MiB in use, for example)
# 1073741824    (the 1 GiB limit)`,
        blocks: [kubelet(), kernel(), ...start()],
        rows: [DB(), CART(), CRON(), WEB()],
      },
      {
        title: 'Over the limit, the kernel kills',
        body: `<p>Pod <code>cart</code> keeps allocating until it reaches its 1 GiB limit, <code>memory.max</code>. The kernel first tries to reclaim page cache inside that cgroup. When nothing more can be freed, the kernel's <em>OOM killer</em> (out of memory) ends the container with <code>SIGKILL</code>, which cannot be caught.</p>
<p>On cgroup v2 the kubelet sets <code>memory.oom.group</code> for each container, so the kernel kills all of its processes together. The rest of the node does not notice: two tiles were still free.</p>`,
        code: `kubectl create namespace mem-example
kubectl apply -f https://k8s.io/examples/pods/resource/memory-request-limit-2.yaml
# a pod with a 100Mi limit that tries to use 250M`,
        blocks: [
          kubelet(),
          kernel(true),
          pod('db', 2),
          pod('cart', 2, 'gone', true),
          pod('cron', 1),
          pod('web', 1),
          ...free([7, 8]),
        ],
        links: hits('cart'),
        rows: [DB(), CART('1Gi', 'killed', 'dead'), CRON(), WEB()],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'The kernel has killed <code>cart</code>’s container, and the pod keeps the default restart policy. What happens next?',
          options: [
            'The kubelet evicts the pod and a new pod is made',
            'The kubelet restarts the container in the same pod',
            'The pod stays stopped, with phase <code>Failed</code>',
          ],
          answer: 1,
          explain:
            'An OOM kill ends one container, not the pod; with <code>restartPolicy: Always</code> the kubelet starts it again in place and records <code>OOMKilled</code> with exit code 137.',
        },
        title: 'OOMKilled, exit code 137',
        body: `<p>The kubelet sees the container end and records why: reason <code>OOMKilled</code> and <em>exit code</em> 137, the number a process returns when it stops. Codes above 128 mean a signal ended it, and 137 is 128 + 9, signal 9 being <code>SIGKILL</code>.</p>
<p>The pod is not removed. Its restart policy, <code>Always</code> by default, restarts the container in place, so <code>cart</code> is back on one tile with a restart count of 1. If it keeps hitting the limit, the restarts back off, as in <code>CrashLoopBackOff</code>.</p>`,
        code: `kubectl get pod memory-demo-2 -n mem-example -o jsonpath=\\
'{.status.containerStatuses[0].lastState.terminated.reason} {.status.containerStatuses[0].lastState.terminated.exitCode}'
# OOMKilled 137`,
        blocks: [
          kubelet(true),
          kernel(),
          pod('db', 2),
          pod('cart', 1, 'run', true),
          pod('cron', 1),
          pod('web', 1),
          ...free([4, 7, 8]),
        ],
        rows: [DB(), CART('512Mi', 'restarted 1×'), CRON(), WEB()],
      },
      {
        title: 'The kubelet watches what is left',
        body: `<p>The kubelet watches the node as a whole through <em>eviction signals</em>. For memory it is <code>memory.available</code>: the node's capacity minus the memory in use, not counting inactive file cache, which the kernel can drop. It checks every 10 seconds by default.</p>
<p>The default hard threshold is <code>memory.available&lt;100Mi</code>. kind replaces the defaults with three disk thresholds at 0%, and a kubelet given any thresholds drops the rest, so a kind node has no memory threshold. There, only the kernel guards memory.</p>`,
        code: `kubectl get --raw /api/v1/nodes/kind-control-plane/proxy/configz | grep -o '"evictionHard":{[^}]*}'
# "evictionHard":{"imagefs.available":"0%","nodefs.available":"0%","nodefs.inodesFree":"0%"}`,
        blocks: [kubelet(true), kernel(), ...start().map((b) => (b.id.startsWith('free') ? { ...b, focus: true } : b))],
        rows: [DB(), CART(), CRON(), WEB(), r('memory.available', 'node', 'threshold 100Mi', '1.5Gi', 'key', 'free')],
      },
      {
        title: 'Usage above the request',
        body: `<p>Pod <code>web</code> requested 256 MiB and set no limit. Its traffic grows and it now uses 1 GiB, four times its request. Nothing stops it: without a limit its cgroup's <code>memory.max</code> reads <code>max</code>, and the node still has room.</p>
<p>The scheduler placed <code>web</code> on the promise of 256 MiB. Every byte above that is borrowed from memory other pods requested but do not use right now, or from memory nobody requested.</p>`,
        code: `kubectl exec web -- cat /sys/fs/cgroup/memory.max
# max`,
        blocks: [
          kubelet(),
          kernel(),
          pod('db', 2),
          pod('cart', 1),
          pod('cron', 1),
          pod('web', 2, 'run', true),
          ...free([4, 8]),
        ],
        rows: [
          DB(),
          CART(),
          CRON(),
          WEB('1Gi', 'over request', 'new'),
          r('memory.available', 'node', 'threshold 100Mi', '1Gi', 'key', 'free'),
        ],
      },
      {
        title: 'The node is under pressure',
        body: `<p>Now <code>cart</code> grows to its 1 GiB limit and <code>web</code> to 1.5 GiB. No tile is free and <code>memory.available</code> drops under 100 MiB. The kubelet sets the node condition <em><code>MemoryPressure</code></em> to <code>True</code>.</p>
<p>The control plane turns that condition into the taint <code>node.kubernetes.io/memory-pressure</code> with effect <code>NoSchedule</code>. The scheduler sends no new pod here unless it tolerates the taint, as DaemonSet pods do, and the kubelet rejects a new <code>BestEffort</code> pod that does not tolerate it. The pods already running stay, and the kubelet has to free memory itself.</p>`,
        code: `kubectl describe node | grep MemoryPressure
#   MemoryPressure  True  ...  KubeletHasInsufficientMemory  kubelet has insufficient memory available`,
        blocks: [kubelet(true), kernel(), pod('db', 2), pod('cart', 2), pod('cron', 1), pod('web', 3)],
        rows: [
          DB(),
          CART('1Gi'),
          CRON(),
          WEB('1.5Gi'),
          r('memory.available', 'node', 'threshold 100Mi', '< 100Mi', 'warning', 'pressure'),
        ],
      },
      {
        ask: {
          kind: 'pick',
          prompt: 'The node is under memory pressure. Which pod will the kubelet evict first?',
          answer: 'web',
          explain:
            'The kubelet ranks pods that use more than they request first, then by priority, then by how far over: <code>web</code> is 1.25 GiB over its 256 MiB request.',
        },
        title: 'Who goes first',
        body: `<p>The kubelet ranks pods by three things in order: whether a pod uses more than it requested, its <em>priority</em> (a number from its PriorityClass, the same here), and how far its use is above its request. Pod <code>db</code> stays under its request, so it comes last.</p>
<p><code>web</code> is 1.25 GiB over its request, <code>cart</code> and <code>cron</code> 512 MiB each, so <code>web</code> goes first. The QoS class is not an input, but it predicts the order: <code>BestEffort</code> requests nothing, so any use is over.</p>`,
        code: `kubectl get pods -o custom-columns=NAME:.metadata.name,PRIORITY:.spec.priority,QOS:.status.qosClass
# NAME    PRIORITY   QOS
# web     0          Burstable   ...`,
        blocks: [kubelet(true), kernel(), pod('db', 2), pod('cart', 2), pod('cron', 1), pod('web', 3, 'ending', true)],
        links: hits('web', 'kubelet'),
        rows: [WEB('1.5Gi (+1.25Gi)', '1st', 'expiring'), CART('1Gi (+512Mi)', '2nd', 'new'), CRON('2nd'), DB('last')],
      },
      {
        title: 'Evicted, phase Failed',
        body: `<p>The kubelet <em>evicts</em> <code>web</code>: it stops the pod and marks it with phase <code>Failed</code>, reason <code>Evicted</code> and a message naming memory. On a hard threshold there is no grace period, and the kubelet ignores the pod's <code>terminationGracePeriodSeconds</code> and any PodDisruptionBudget.</p>
<p>Unlike an OOM kill, the pod is not restarted here. Its Deployment's ReplicaSet creates a new pod, which the scheduler places wherever there is room. The evicted pod object stays until something deletes it.</p>`,
        code: `kubectl get pod web -o jsonpath='{.status.phase} {.status.reason}: {.status.message}'
# Failed Evicted: The node was low on resource: memory. ...`,
        blocks: [kubelet(true), kernel(), pod('db', 2), pod('cart', 2), pod('cron', 1), pod('web', 3, 'gone', true)],
        rows: [WEB('0', 'Evicted', 'dead'), CART('1Gi'), CRON(), DB()],
      },
      {
        title: 'When the kernel is faster',
        body: `<p>Memory can fill up between two kubelet checks. Then the kernel's OOM killer acts for the whole node and kills the process with the highest score: its share of memory, plus an <em><code>oom_score_adj</code></em> the kubelet set from the QoS class.</p>
<p><code>Guaranteed</code> containers get -997, <code>BestEffort</code> 1000. A <code>Burstable</code> one gets 1000 minus its memory request as thousandths of the node's memory, between 2 and 999: 875 for <code>cart</code>. So pods that use far more than they request die first.</p>`,
        code: `kubectl exec db -- cat /proc/1/oom_score_adj
# -997
kubectl exec cart -- cat /proc/1/oom_score_adj
# 875   (on this 4 GiB example node)`,
        blocks: [kubelet(), kernel(true), pod('db', 2), pod('cart', 2), pod('cron', 1), ...free([6, 7, 8])],
        rows: [
          r('db', 'Guaranteed', 'oom_score_adj', '-997', 'live', 'lowest'),
          r('cart', 'Burstable', 'oom_score_adj', '875', 'new', 'middle'),
          r('cron', 'BestEffort', 'oom_score_adj', '1000', 'expiring', 'highest'),
        ],
      },
    ],
  },
  takeaways: [
    'A container over its own memory limit is killed by the kernel’s OOM killer: reason OOMKilled, exit code 137, and the kubelet restarts it in place.',
    'Node-pressure eviction is the kubelet’s job: when memory.available drops under the hard threshold (100Mi by default), it sets MemoryPressure and evicts whole pods.',
    'The kubelet evicts pods that use more than they request first, then by priority, then by how far above the request they are; Guaranteed pods within their requests go last.',
    'An evicted pod ends with phase Failed and reason Evicted, with no grace period on a hard threshold; its controller creates a replacement elsewhere.',
    'If the kernel runs out first, oom_score_adj (-997 Guaranteed, 1000 BestEffort, 2 to 999 Burstable) decides which container dies.',
  ],
  further: [
    {
      label: 'Node-pressure eviction',
      href: 'https://kubernetes.io/docs/concepts/scheduling-eviction/node-pressure-eviction/',
    },
    {
      label: 'Assign memory resources to containers and pods',
      href: 'https://kubernetes.io/docs/tasks/configure-pod-container/assign-memory-resource/',
    },
    {
      label: 'kubelet source: OOM score policy (pkg/kubelet/qos/policy.go)',
      href: 'https://github.com/kubernetes/kubernetes/blob/master/pkg/kubelet/qos/policy.go',
    },
    {
      label: 'kind: kubelet configuration it generates',
      href: 'https://github.com/kubernetes-sigs/kind/blob/main/pkg/cluster/internal/kubeadm/config.go',
    },
    {
      label: 'Pod quality of service classes',
      href: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-qos/',
    },
    {
      label: 'kubelet source: how pods are ranked for eviction (pkg/kubelet/eviction/helpers.go)',
      href: 'https://github.com/kubernetes/kubernetes/blob/master/pkg/kubelet/eviction/helpers.go',
    },
  ],
};

// What-if steps 1 to 4: the lesson's own steps, with web's inspector row as Guaranteed (see withGuaranteedWeb).
for (const n of [1, 2, 3, 4]) lesson.scene.whatIf!.steps[n] = withGuaranteedWeb(lesson.scene.steps[n - 1]!);

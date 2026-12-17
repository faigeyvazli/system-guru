import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: three floors, back to front. The scheduling queue holds pods without a node (web on tile 3, later big on
 * tile 4). The nodes floor has one block per node, a to d, labelled with the CPU it has left to promise (allocatable
 * minus the requests of its pods, in cores; every node has 4). A node a filter rules out turns grey-red. The score
 * floor in front gets one flat block per node that survived filtering, with its total score (example numbers). Once
 * bound, web sits on top of node a, hiding its number. The scheduler stands left of the queue.
 */

const NY = 3;
const SY = 6;
const NODES = ['a', 'b', 'c', 'd'] as const;
type N = (typeof NODES)[number];

const FREE: Record<N, string> = { a: '3.5', b: '1.0', c: '0.2', d: '3.0' };
const WHY: Record<N, string> = {
  a: 'fits',
  b: 'fits',
  c: 'Insufficient cpu',
  d: 'taint not tolerated',
};

const sched = (focus = false) => pillar('sched', -1.5, 0.1, 'scheduler', { kind: K.control, h: 1.3, focus });

/** Node blocks; `out` lists the nodes a filter has ruled out. */
const nodes = (out: N[] = [], focus: N[] = [], free: Partial<Record<N, string>> = {}): Block[] =>
  NODES.map((n, i) =>
    tup(`n-${n}`, i + 1, out.includes(n) ? K.gone : K.node, free[n] ?? FREE[n], { y0: NY, focus: focus.includes(n) }),
  );

const scores = (s: Partial<Record<N, string>>, focus: N[] = []): Block[] =>
  NODES.flatMap((n, i) =>
    s[n] ? [{ ...tup(`s-${n}`, i + 1, K.address, s[n], { y0: SY, focus: focus.includes(n) }), h: 0.08 }] : [],
  );

/** A pod in the queue (tile 3 or 4), or web on top of node a once bound. */
const web = (where: 'queue' | 'bound', focus = false): Block =>
  where === 'queue'
    ? tup('web', 3, K.pending, 'web', { focus })
    : { ...tup('web', 1, K.pod, 'web', { y0: NY, focus }), z: 0.6, h: 0.4 };
const big = (focus = false): Block => tup('big', 4, K.pending, 'big', { focus });

const watch = (to: string): Link => ({ id: `w-${to}`, from: 'sched', to, kind: 'points' });

const nodeRows = (out: N[] | 'unchecked', score: Partial<Record<N, string>> = {}): InspectorRow[] =>
  NODES.map((n) => {
    if (out === 'unchecked') return row([`node ${n}`, `${FREE[n]} CPU`, 'not checked yet', '—'], 'neutral', 'node');
    const cells = [`node ${n}`, `${FREE[n]} CPU`, out.includes(n) ? WHY[n] : 'passed', score[n] ?? '—'];
    if (out.includes(n)) return row(cells, 'dead', 'out');
    return score[n] ? row(cells, 'redirect', 'scored') : row(cells, 'neutral', 'node');
  });

export const lesson: Lesson = {
  slug: 'scheduler',
  module: 'control-plane',
  title: 'How a pod gets a node',
  summary:
    'Follow one pod that asks for half a CPU from the queue to a node: four nodes, two ruled out, two ranked, one chosen and written down. This is the scheduler, with its filtering and scoring.',
  minutes: 10,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['Every change goes through the API server', 'Controllers keep fixing the difference'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 4, rows: 1, numbers: false, label: 'queue' },
      { x: 0, y: NY, cols: 4, rows: 1, label: 'nodes', colLabels: [...NODES] },
      { x: 0, y: SY, cols: 4, rows: 1, label: 'score', colLabels: [...NODES] },
    ],
    legend: legend(
      ['control', 'scheduler'],
      ['pending', 'pod, no node'],
      ['pod', 'pod, bound'],
      'node',
      ['gone', 'ruled out'],
      ['address', 'score'],
    ),
    inspector: {
      title: 'Nodes for pod web (requests 0.5 CPU)',
      hint: 'a four-node cluster; free CPU and scores are examples',
      columns: ['node', 'free CPU', 'filter', 'score'],
    },
    steps: [
      {
        title: 'A pod with no node',
        body: `<p>A new pod is stored with an empty <code>spec.nodeName</code>. Its status is <code>Pending</code>, and no kubelet starts it, because no node is named yet. Normally that lasts only a moment.</p>
<p>To see the state, make a pod that asks for a scheduler that does not exist, through <code>spec.schedulerName</code>. Nothing ever picks it up, so it stays <code>Pending</code> with no node. Delete it when you have looked.</p>`,
        code: `kubectl run wait --image=nginx --overrides='{"spec":{"schedulerName":"nobody"}}'
kubectl get pod wait -o wide
# NAME   READY   STATUS    RESTARTS   AGE   IP       NODE     NOMINATED NODE   READINESS GATES
# wait   0/1     Pending   0          10s   <none>   <none>   <none>           <none>
kubectl delete pod wait`,
        blocks: [sched(), web('queue', true), ...nodes()],
        rows: nodeRows('unchecked'),
      },
      {
        title: 'The scheduler takes one pod',
        body: `<p><code>kube-scheduler</code> watches the API server for pods that have no node and name <code>default-scheduler</code>, the default. It puts each one in its <em>scheduling queue</em>, ordered by the pod's priority and then by arrival, and takes them out one at a time.</p>
<p>This pod, <code>web</code>, requests half a CPU. A request is what the pod reserves, not what it uses. The scheduler places pods by requests only; it does not look at live CPU load.</p>`,
        code: `kubectl run web --image=nginx --overrides='{"spec":{"containers":[{"name":"web","image":"nginx","resources":{"requests":{"cpu":"500m"}}}]}}'
kubectl get pod web -o jsonpath='{.spec.schedulerName}{"\\n"}'
# default-scheduler`,
        blocks: [sched(true), web('queue', true), ...nodes()],
        links: [watch('web')],
        rows: nodeRows('unchecked'),
      },
      {
        title: 'Filter: who could run it',
        ask: {
          kind: 'pick',
          prompt:
            'Each node’s label is the CPU it has left to promise. Pod <code>web</code> requests 0.5 CPU. Which node has too little CPU left for it?',
          answer: 'n-c',
          explain:
            '<code>NodeResourcesFit</code> subtracts the requests of the pods already on a node from its allocatable CPU; node c has 0.2 left, less than 0.5, so it is ruled out.',
        },
        body: `<p>First the scheduler filters. Each filter plugin may rule a node out, and the nodes that pass every filter are <em>feasible</em>. <code>NodeResourcesFit</code> checks that the node's allocatable CPU and memory, minus the requests of the pods already on it, still cover this pod's requests.</p>
<p>Node c has 0.2 CPU left to promise and the pod asks for 0.5, so node c is out. Its real CPU use could be near zero; the filter counts requests, not load.</p>`,
        code: `kubectl describe node kind-control-plane | grep -A 5 'Allocated resources'
# Allocated resources:
#   Resource           Requests     Limits
#   cpu                950m (11%)   100m (1%)    (shortened; numbers for example)`,
        blocks: [sched(true), web('queue'), ...nodes(['c'], ['c'])],
        links: [watch('web')],
        rows: nodeRows(['c']),
      },
      {
        title: 'Taints keep pods away',
        body: `<p>Other filters check other rules. A <em>taint</em> is a mark on a node, such as <code>dedicated=gpu:NoSchedule</code>, that keeps off every pod without a matching toleration. <code>TaintToleration</code> rules out node d. <code>NodeAffinity</code>, <code>NodeUnschedulable</code> and others work the same way.</p>
<p>kubeadm taints control-plane nodes, but kind removes that taint when the cluster has no worker nodes, so pods can run on its single node. Two nodes, a and b, are left.</p>`,
        code: `kubectl get nodes -o custom-columns=NAME:.metadata.name,TAINTS:.spec.taints
# NAME                 TAINTS
# kind-control-plane   <none>`,
        blocks: [sched(true), web('queue'), ...nodes(['c', 'd'], ['d'])],
        links: [watch('web')],
        rows: nodeRows(['c', 'd']),
      },
      {
        title: 'Score: rank the rest',
        body: `<p>Then the scheduler scores. Each score plugin gives every feasible node a number from 0 to 100; each number is multiplied by the plugin's weight, and the totals are added up. Default weights include 3 for <code>TaintToleration</code>, 2 for <code>NodeAffinity</code> and <code>PodTopologySpread</code>, 1 for <code>NodeResourcesFit</code> and <code>ImageLocality</code>.</p>
<p><code>NodeResourcesFit</code> prefers the node with the most room left by default, so node a wins. When two nodes tie, the scheduler picks one at random.</p>`,
        code: `kubectl get pod web -o jsonpath='{.spec.nodeName}{"\\n"}'
# kind-control-plane   (with one node there is nothing to rank)`,
        blocks: [sched(true), web('queue'), ...nodes(['c', 'd']), ...scores({ a: '412', b: '296' }, ['a'])],
        rows: nodeRows(['c', 'd'], { a: '412', b: '296' }),
      },
      {
        title: 'Bind: write the node name',
        ask: {
          kind: 'choose',
          prompt: 'Node a has the highest score. How does the scheduler put pod <code>web</code> there?',
          options: [
            'It starts the containers on node a',
            'It has the API server set the node name',
            'It sends the pod to node a’s kubelet',
          ],
          answer: 1,
          explain:
            'The scheduler only sends a Binding, and the API server writes <code>spec.nodeName</code>; the kubelet on node a sees that through its watch and starts the pod.',
        },
        body: `<p>The scheduler does not start anything. It sends the API server a <em>Binding</em>, a small object that says "pod web goes to node a", and the API server sets <code>spec.nodeName</code>. That write is the whole decision.</p>
<p>The scheduler also records an event named <code>Scheduled</code>. The kubelet on node a sees a pod with its name and starts it, the next lesson. Node a now has 3.0 CPU left to promise to later pods.</p>`,
        code: `kubectl get events --field-selector involvedObject.name=web,reason=Scheduled \\
  -o custom-columns=REASON:.reason,MESSAGE:.message
# REASON      MESSAGE
# Scheduled   Successfully assigned default/web to kind-control-plane`,
        blocks: [sched(), web('bound', true), ...nodes([], ['a'], { a: '' })],
        rows: [
          row(['node a', '3.0 CPU', 'chosen', 'highest, 412'], 'live', 'bound'),
          row(['node b', '1.0 CPU', 'not chosen', '296'], 'neutral', 'node'),
        ],
      },
      {
        title: 'When no node fits',
        body: `<p>Now ask for 100 CPUs. Every node fails <code>NodeResourcesFit</code>, so no node is feasible. The scheduler then tries <em>preemption</em>: removing lower-priority pods to make room. These pods have equal priority, so that finds nothing.</p>
<p>The pod stays <code>Pending</code>, and an event named <code>FailedScheduling</code> counts why each node was ruled out. The scheduler tries the pod again when the cluster changes, for example when a node joins or another pod goes away.</p>`,
        code: `kubectl run big --image=nginx --overrides='{"spec":{"containers":[{"name":"big","image":"nginx","resources":{"requests":{"cpu":"100"}}}]}}'
kubectl get events --field-selector involvedObject.name=big,reason=FailedScheduling -o custom-columns=MESSAGE:.message
# 0/1 nodes are available: 1 Insufficient cpu. preemption: 0/1 nodes are available:
# 1 No preemption victims found for incoming pod.   (for example)`,
        blocks: [sched(true), web('bound'), big(true), ...nodes(['a', 'b', 'c', 'd'], [], { a: '' })],
        links: [watch('big')],
        rows: [
          row(['node a', '3.0 CPU', 'Insufficient cpu', '—'], 'dead', 'out'),
          row(['node b', '1.0 CPU', 'Insufficient cpu', '—'], 'dead', 'out'),
          row(['node c', '0.2 CPU', 'Insufficient cpu', '—'], 'dead', 'out'),
          row(['node d', '3.0 CPU', 'taint not tolerated', '—'], 'dead', 'out'),
        ],
      },
      {
        title: 'Plugins at fixed points',
        body: `<p>Every check in this lesson is a plugin in the <em>scheduling framework</em>, which calls plugins at fixed points: queue sort, pre-filter, filter, post-filter (preemption), pre-score, score, reserve, permit, pre-bind, bind and post-bind. The scheduler decides one pod at a time; binding can run for several pods at once.</p>
<p>A <code>KubeSchedulerConfiguration</code> file can turn plugins off or change their weights, per profile. kind starts the scheduler without one, so the defaults apply.</p>`,
        code: `docker exec kind-control-plane grep -e '- --' /etc/kubernetes/manifests/kube-scheduler.yaml
#     - --kubeconfig=/etc/kubernetes/scheduler.conf
#     - --leader-elect=true   ... and no --config flag
kubectl delete pod web big`,
        blocks: [sched(true), web('bound'), big(), ...nodes([], [], { a: '' })],
        links: [watch('big')],
        rows: [
          row(['node a', '3.0 CPU', 'runs web', '—'], 'live', 'web'),
          row(['node b', '1.0 CPU', '—', '—'], 'neutral', 'node'),
          row(['no node', '—', 'big: none feasible', 'retried on change'], 'new', 'big waits'),
        ],
      },
    ],
  },
  takeaways: [
    'The scheduler watches for pods with no node, takes them one at a time from a queue, and only writes the node name; the kubelet starts the pod.',
    'Filtering rules nodes out (NodeResourcesFit, TaintToleration, NodeAffinity…); scoring ranks the rest with weighted plugin scores, and ties are broken at random.',
    'Placement counts resource requests, not live usage.',
    'When no node is feasible the pod stays Pending, a FailedScheduling event says why, and the scheduler retries when the cluster changes.',
  ],
  further: [
    {
      label: 'Kubernetes scheduler',
      href: 'https://kubernetes.io/docs/concepts/scheduling-eviction/kube-scheduler/',
    },
    {
      label: 'Scheduling framework',
      href: 'https://kubernetes.io/docs/concepts/scheduling-eviction/scheduling-framework/',
    },
    { label: 'Scheduler configuration', href: 'https://kubernetes.io/docs/reference/scheduling/config/' },
    {
      label: 'Default plugins and weights (source)',
      href: 'https://github.com/kubernetes/kubernetes/blob/master/pkg/scheduler/apis/config/v1/default_plugins.go',
    },
  ],
};

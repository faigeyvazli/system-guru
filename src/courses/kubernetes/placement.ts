import type { Block, InspectorRow } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: the three nodes of a kind cluster as three rows of tiles, kind-control-plane at the back (y 0), kind-worker
 * (y 2.5) and kind-worker2 (y 5) in front. Tiles 1–4 of a row hold pods; tiles 5–6 hold what is set on the node
 * itself: the control plane's taint (a flat marker across both), and node labels as flat address blocks (ssd on tile 5
 * of kind-worker2, the zone labels on tile 6). A small floor behind the control plane holds a pod no node accepts.
 * Pod ids stay with one pod: w1..w4 the first web Deployment, tool, db, api, c1..c3 the cache Deployment, side,
 * s1..s6 the spread web Deployment. Placement is an example: the scheduler may pick differently where rules allow.
 */

const WK = 2.5;
const WK2 = 5;
const NOWHERE = -3;

type Where = 'cp' | 'w' | 'w2' | 'none';
const Y = { cp: 0, w: WK, w2: WK2, none: NOWHERE } as const;
const NODE = { cp: 'kind-control-plane', w: 'kind-worker', w2: 'kind-worker2', none: '—' } as const;

const pod = (id: string, where: Where, tile: number, label: string, focus = false): Block =>
  tup(id, tile, where === 'none' ? K.pending : K.pod, label, { y0: Y[where], focus });

const flat = (id: string, tile: number, y0: number, kind: Block['kind'], label: string, focus = false, w = 0.72) => ({
  id,
  x: tile - 1 + 0.14,
  y: y0 + 0.14,
  w,
  d: 0.72,
  h: 0.08,
  kind,
  label,
  focus,
});
const taint = (focus = false): Block => flat('taint', 5, 0, K.marker, 'taint', focus, 1.72);
const ssd = (focus = false): Block => flat('ssd', 5, WK2, K.address, 'ssd', focus);
const zones = (focus = false): Block[] => [
  flat('za', 6, WK, K.address, 'z-a', focus),
  flat('zb', 6, WK2, K.address, 'z-b', focus),
];

const r = (name: string, where: Where, rule: string, result: string, state: InspectorRow['state'], label?: string) =>
  row([name, NODE[where], rule, result], state, label);
const taintRow = (focus = false) =>
  row(
    ['taint', 'kind-control-plane', 'control-plane:NoSchedule', 'set by kubeadm'],
    focus ? 'warning' : 'neutral',
    'taint',
  );

/** The first web Deployment (steps 2–5): two pods on each worker. */
const web1 = (focus = false): Block[] => [
  pod('w1', 'w', 1, 'w-1', focus),
  pod('w2', 'w', 2, 'w-2', focus),
  pod('w3', 'w2', 1, 'w-3', focus),
  pod('w4', 'w2', 2, 'w-4', focus),
];
/** The spread web Deployment (steps 8–10). */
const web2 = (n: 5 | 6, focus: string[] = []): Block[] => [
  pod('s1', 'w', 1, 's-1', focus.includes('s1')),
  pod('s2', 'w', 2, 's-2', focus.includes('s2')),
  pod('s3', 'w', 3, 's-3', focus.includes('s3')),
  pod('s4', 'w2', 1, 's-4', focus.includes('s4')),
  pod('s5', 'w2', 2, 's-5', focus.includes('s5')),
  ...(n === 6 ? [pod('s6', 'w2', 4, 's-6', focus.includes('s6'))] : []),
];

export const lesson: Lesson = {
  slug: 'placement',
  module: 'operations',
  title: 'Keeping pods apart or together',
  summary:
    'Keep pods off a node, send them to the nodes you choose, keep replicas apart and spread them evenly across zones. These are taints and tolerations, node and pod affinity, and topology spread constraints.',
  minutes: 12,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['How a pod gets a node', 'A Deployment is a stack of ReplicaSets'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 6, rows: 1, numbers: false, label: 'kind-control-plane' },
      { x: 0, y: WK, cols: 6, rows: 1, numbers: false, label: 'kind-worker' },
      { x: 0, y: WK2, cols: 6, rows: 1, numbers: false, label: 'kind-worker2' },
      { x: 0, y: NOWHERE, cols: 2, rows: 1, numbers: false, label: 'no node' },
    ],
    legend: legend(['pod', 'running'], ['pending', 'pending'], ['marker', 'taint'], ['address', 'node label']),
    inspector: {
      title: 'Where each pod runs, and why',
      hint: 'from <code>kubectl get pods -o wide</code>; placement is an example where the rules leave a choice',
      columns: ['pod', 'node', 'rule', 'result'],
    },
    steps: [
      {
        title: 'The control plane is tainted',
        body: `<p>Create a kind cluster with one control-plane node and two workers. A <em>taint</em> is a mark on a node that keeps pods away unless they say they accept it. kubeadm, which kind uses, puts <code>node-role.kubernetes.io/control-plane:NoSchedule</code> on the control-plane node, so your apps stay off the machine that runs the API server and etcd.</p>
<p>A one-node kind cluster removes that taint, or nothing could run. With workers, it stays.</p>`,
        code: `cat > kind-2w.yaml <<'EOF'
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes: [{role: control-plane}, {role: worker}, {role: worker}]
EOF
kind create cluster --config kind-2w.yaml
kubectl describe node kind-control-plane | grep Taints
# Taints:  node-role.kubernetes.io/control-plane:NoSchedule`,
        blocks: [taint(true)],
        rows: [taintRow(true)],
      },
      {
        title: 'NoSchedule filters the node out',
        body: `<p>Create a Deployment with four replicas. All four land on the workers, here two on each. The scheduler drops any node with a taint the pod does not accept before it compares nodes at all.</p>
<p>The part after the colon is the taint's <em>effect</em>. <code>NoSchedule</code> keeps new pods off and leaves running ones alone. <code>PreferNoSchedule</code> only asks the scheduler to avoid the node. <code>NoExecute</code> also evicts running pods that do not accept it, and the node controller puts one on a node that stops answering.</p>`,
        code: `kubectl create deployment web --image=nginx --replicas=4
kubectl get pods -l app=web -o wide
# NAME       READY   STATUS    ...   NODE
# web-…      1/1     Running   ...   kind-worker   (and three more on the workers)`,
        blocks: [taint(), ...web1(true)],
        rows: [
          taintRow(),
          r('web (4 pods)', 'w', 'none', 'control plane filtered out', 'live', '2 here'),
          r('web (4 pods)', 'w2', 'none', 'control plane filtered out', 'live', '2 here'),
        ],
      },
      {
        title: 'A toleration permits, not attracts',
        body: `<p>A <em>toleration</em> in the pod spec says the pod accepts a taint. This pod tolerates the control-plane taint, so the control-plane node passes the filter for it.</p>
<p>That is all a toleration does: it makes the node allowed, not chosen. The scheduler still scores all three nodes and could pick any of them; here it picked the control plane. To keep a node for some pods only, pair a taint that keeps others away with a rule that sends those pods there.</p>`,
        code: `kubectl apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata: {name: tool}
spec:
  tolerations:
  - {key: node-role.kubernetes.io/control-plane, operator: Exists, effect: NoSchedule}
  containers: [{name: tool, image: busybox, command: [sleep, "3600"]}]
EOF`,
        blocks: [taint(true), ...web1(), pod('tool', 'cp', 1, 'tool', true)],
        rows: [
          taintRow(true),
          r('tool', 'cp', 'tolerates the taint', 'allowed, then picked', 'live', 'running'),
          r('web (4 pods)', 'w', 'none', '—', 'live', '2 here'),
          r('web (4 pods)', 'w2', 'none', '—', 'live', '2 here'),
        ],
      },
      {
        title: 'nodeSelector picks by label',
        body: `<p>Nodes carry labels, key and value pairs such as <code>kubernetes.io/hostname=kind-worker</code>. Add one of your own: <code>disktype=ssd</code> on <code>kind-worker2</code>.</p>
<p>A pod's <em><code>nodeSelector</code></em> lists labels a node must have. The scheduler keeps only nodes that carry every one of them, so this <code>db</code> pod can run on <code>kind-worker2</code> and nowhere else. If that node is full or gone, the pod waits in <code>Pending</code>; it never falls back to another node.</p>`,
        code: `kubectl label node kind-worker2 disktype=ssd
kubectl run db --image=nginx --overrides='{"spec":{"nodeSelector":{"disktype":"ssd"}}}'
kubectl get pod db -o wide
# db   1/1   Running   ...   kind-worker2`,
        blocks: [taint(), ssd(true), ...web1(), pod('tool', 'cp', 1, 'tool'), pod('db', 'w2', 3, 'db', true)],
        rows: [
          r('db', 'w2', 'nodeSelector disktype=ssd', 'only node with the label', 'live', 'running'),
          r('tool', 'cp', 'tolerates the taint', '—', 'live', 'running'),
          r('web (4 pods)', 'w', 'none', '—', 'live', '2 here'),
          r('web (4 pods)', 'w2', 'none', '—', 'live', '2 here'),
        ],
      },
      {
        title: 'Node affinity: required or preferred',
        body: `<p><em>Node affinity</em> is a longer form of the same idea. Its <code>required…</code> rules filter like <code>nodeSelector</code>, with operators such as <code>In</code>, <code>NotIn</code> and <code>Exists</code>. Its <code>preferred…</code> rules only add a weight from 1 to 100 to a node's score.</p>
<p>The <code>api</code> pod prefers <code>disktype=ssd</code>, so it lands on <code>kind-worker2</code>, but would run elsewhere if it had to. <code>IgnoredDuringExecution</code> in both names means a label removed later does not move a running pod.</p>`,
        code: `kubectl run api --image=nginx --overrides='{"spec":{"affinity":{"nodeAffinity":{
  "preferredDuringSchedulingIgnoredDuringExecution":[{"weight":50,"preference":
  {"matchExpressions":[{"key":"disktype","operator":"In","values":["ssd"]}]}}]}}}}'`,
        blocks: [
          taint(),
          ssd(true),
          ...web1(),
          pod('tool', 'cp', 1, 'tool'),
          pod('db', 'w2', 3, 'db'),
          pod('api', 'w2', 4, 'api', true),
        ],
        rows: [
          r('api', 'w2', 'prefers disktype=ssd, weight 50', 'higher score here', 'live', 'running'),
          r('db', 'w2', 'nodeSelector disktype=ssd', '—', 'live', 'running'),
          r('tool', 'cp', 'tolerates the taint', '—', 'live', 'running'),
          r('web (4 pods)', 'w', 'none', '—', 'live', '2 here'),
          r('web (4 pods)', 'w2', 'none', '—', 'live', '2 here'),
        ],
      },
      {
        title: 'Anti-affinity keeps replicas apart',
        body: `<p>Pod anti-affinity looks at other pods, not node labels: do not run where a pod labelled <code>app=cache</code> already runs. The <em><code>topologyKey</code></em> sets what "where" means; <code>kubernetes.io/hostname</code> makes every node its own place.</p>
<p>After deleting the earlier pods, a <code>cache</code> Deployment with this required rule gets one replica per worker. The third has no node left: the control plane is tainted. It stays <code>Pending</code>, and its event reads <code>FailedScheduling</code>.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'Next, a <code>cache</code> Deployment of 3 pods requires that no two of its pods share a node. Where does the third pod go?',
          options: [
            'On <code>kind-control-plane</code>',
            'Nowhere: it stays <code>Pending</code>',
            'Beside another <code>cache</code> pod',
          ],
          answer: 1,
          explain:
            'The control-plane taint filters out that node, and each worker already runs a <code>cache</code> pod, so no node passes the required rule and the pod waits.',
        },
        code: `kubectl delete deployment web; kubectl delete pod tool api
kubectl apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata: {name: cache}
spec:
  replicas: 3
  selector: {matchLabels: {app: cache}}
  template:
    metadata: {labels: {app: cache}}
    spec:
      affinity:
        podAntiAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:
          - {labelSelector: {matchLabels: {app: cache}}, topologyKey: kubernetes.io/hostname}
      containers: [{name: cache, image: redis}]
EOF
kubectl get pods -l app=cache
# cache-…   0/1   Pending   (one of the three)`,
        blocks: [
          taint(),
          ssd(),
          pod('db', 'w2', 3, 'db'),
          pod('c1', 'w', 1, 'c-1', true),
          pod('c2', 'w2', 1, 'c-2', true),
          pod('c3', 'none', 1, 'c-3', true),
        ],
        rows: [
          r('cache · c-1', 'w', 'anti-affinity app=cache, per node', 'first on this node', 'live', 'running'),
          r('cache · c-2', 'w2', 'anti-affinity app=cache, per node', 'first on this node', 'live', 'running'),
          r('cache · c-3', 'none', 'anti-affinity app=cache, per node', 'every worker taken', 'warning', 'pending'),
          r('db', 'w2', 'nodeSelector disktype=ssd', '—', 'live', 'running'),
        ],
      },
      {
        title: 'Affinity keeps pods together',
        body: `<p>Pod affinity is the same rule turned around: run where a matching pod already runs. This <code>side</code> pod asks for the node of a pod labelled <code>run=db</code>, the label <code>kubectl run</code> gave <code>db</code>, with <code>topologyKey: kubernetes.io/hostname</code>. It lands on <code>kind-worker2</code>, next to <code>db</code>.</p>
<p>Both pod rules take a lot of processing and can slow scheduling down; the docs advise against them in clusters larger than several hundred nodes.</p>`,
        code: `kubectl run side --image=nginx --overrides='{"spec":{"affinity":{"podAffinity":{
  "requiredDuringSchedulingIgnoredDuringExecution":[{"labelSelector":
  {"matchLabels":{"run":"db"}},"topologyKey":"kubernetes.io/hostname"}]}}}}'
kubectl get pod side -o wide
# side   1/1   Running   ...   kind-worker2`,
        blocks: [
          taint(),
          ssd(),
          pod('db', 'w2', 3, 'db', true),
          pod('side', 'w2', 2, 'side', true),
          pod('c1', 'w', 1, 'c-1'),
          pod('c2', 'w2', 1, 'c-2'),
          pod('c3', 'none', 1, 'c-3'),
        ],
        rows: [
          r('side', 'w2', 'affinity run=db, same node', 'where db runs', 'live', 'running'),
          r('db', 'w2', 'nodeSelector disktype=ssd', '—', 'live', 'running'),
          r('cache · c-1, c-2', 'w', 'anti-affinity', 'one per worker', 'live', 'running'),
          r('cache · c-3', 'none', 'anti-affinity', 'every worker taken', 'warning', 'pending'),
        ],
      },
      {
        title: 'Spread evenly across zones',
        body: `<p>Real clusters label nodes with a zone, <code>topology.kubernetes.io/zone</code>; kind does not, so label the workers <code>a</code> and <code>b</code>. A <em>topology spread constraint</em> counts matching pods per zone and limits the difference with <code>maxSkew</code>.</p>
<p>With <code>maxSkew: 1</code>, five <code>web</code> pods end up three in one zone and two in the other, here zone <code>a</code> first. The control plane has no zone label, so the constraint leaves it out.</p>`,
        code: `kubectl delete deployment cache; kubectl delete pod side
kubectl label node kind-worker topology.kubernetes.io/zone=a
kubectl label node kind-worker2 topology.kubernetes.io/zone=b
kubectl apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata: {name: web}
spec:
  replicas: 5
  selector: {matchLabels: {app: web}}
  template:
    metadata: {labels: {app: web}}
    spec:
      topologySpreadConstraints:
      - {maxSkew: 1, topologyKey: topology.kubernetes.io/zone,
         whenUnsatisfiable: DoNotSchedule, labelSelector: {matchLabels: {app: web}}}
      containers: [{name: web, image: nginx}]
EOF`,
        blocks: [taint(), ssd(), ...zones(true), pod('db', 'w2', 3, 'db'), ...web2(5, ['s1', 's2', 's3', 's4', 's5'])],
        rows: [
          r('web (3 pods)', 'w', 'spread by zone, maxSkew 1', 'zone a: 3', 'live', '3 here'),
          r('web (2 pods)', 'w2', 'spread by zone, maxSkew 1', 'zone b: 2, skew 1', 'live', '2 here'),
          r('db', 'w2', 'not app=web', 'not counted', 'neutral', 'running'),
        ],
      },
      {
        title: 'DoNotSchedule makes it a rule',
        body: `<p>Scale to six. Zone <code>a</code> would make 4 against 2, a skew of 2, so the sixth pod can only go to zone <code>b</code>, and the zones end even at three and three.</p>
<p><code>whenUnsatisfiable</code> decides what happens when no node keeps the skew within <code>maxSkew</code>. <code>DoNotSchedule</code>, the default, leaves the pod <code>Pending</code>, as if zone <code>b</code> were full. <code>ScheduleAnyway</code> places it anyway, preferring the nodes that keep the skew lowest.</p>`,
        ask: {
          kind: 'pick',
          prompt:
            'Scale <code>web</code> to six with <code>maxSkew: 1</code> and <code>DoNotSchedule</code>. Which zone label is on the node the sixth pod has to use?',
          answer: 'zb',
          explain:
            'Zone a has 3 pods and zone b has 2, so a fourth in zone a would make a skew of 2; only zone b keeps it within 1.',
        },
        code: `kubectl scale deployment web --replicas=6
kubectl get pods -l app=web -o wide
# three on kind-worker (zone a), three on kind-worker2 (zone b)`,
        blocks: [taint(), ssd(), ...zones(), pod('db', 'w2', 3, 'db'), ...web2(6, ['s6'])],
        rows: [
          r('web · s-6', 'w2', 'spread by zone, maxSkew 1', 'zone a would make skew 2', 'new', 'placed'),
          r('web (3 pods)', 'w', 'spread by zone, maxSkew 1', 'zone a: 3', 'live', '3 here'),
          r('web (3 pods)', 'w2', 'spread by zone, maxSkew 1', 'zone b: 3, skew 0', 'live', '3 here'),
        ],
      },
      {
        title: 'Spreading is on by default',
        body: `<p>The first <code>web</code> pods in this lesson spread two and two with no rule at all. When a pod that belongs to a ReplicaSet (so to a Deployment), a StatefulSet or a Service sets no spread constraint of its own, the scheduler applies built-in ones: <code>maxSkew: 3</code> per node and <code>maxSkew: 5</code> per zone, both <code>ScheduleAnyway</code>.</p>
<p>Those only nudge the score. Rules that must hold, like one replica per node or per zone, have to be written in the pod spec. The defaults can change through the scheduler's configuration file, which kind does not set.</p>`,
        code: `docker exec kind-control-plane grep -e '--config' /etc/kubernetes/manifests/kube-scheduler.yaml
# no output: the scheduler runs with its built-in defaults`,
        blocks: [taint(), ssd(), ...zones(), pod('db', 'w2', 3, 'db'), ...web2(6)],
        rows: [
          row(['default', 'every node', 'kubernetes.io/hostname', 'maxSkew 3, ScheduleAnyway'], 'key', 'built in'),
          row(['default', 'every node', 'topology.kubernetes.io/zone', 'maxSkew 5, ScheduleAnyway'], 'key', 'built in'),
          r('web (3 pods)', 'w', 'own constraint', 'defaults not used', 'live', '3 here'),
          r('web (3 pods)', 'w2', 'own constraint', 'defaults not used', 'live', '3 here'),
        ],
      },
    ],
  },
  takeaways: [
    'A taint keeps pods off a node; a toleration only allows a pod there, it does not send it there.',
    'NoSchedule filters new pods, PreferNoSchedule only lowers the score, NoExecute also evicts running pods.',
    'nodeSelector and required node affinity filter nodes by label; preferred node affinity adds a weight to the score.',
    'Pod affinity and anti-affinity place pods by where other pods run; topologyKey says whether "where" is a node, a zone or another label.',
    'Topology spread constraints cap the difference in matching pods between zones or nodes with maxSkew; without your own, soft built-in defaults apply.',
  ],
  further: [
    {
      label: 'Kubernetes: taints and tolerations',
      href: 'https://kubernetes.io/docs/concepts/scheduling-eviction/taint-and-toleration/',
    },
    {
      label: 'Kubernetes: assigning pods to nodes',
      href: 'https://kubernetes.io/docs/concepts/scheduling-eviction/assign-pod-node/',
    },
    {
      label: 'Kubernetes: pod topology spread constraints',
      href: 'https://kubernetes.io/docs/concepts/scheduling-eviction/topology-spread-constraints/',
    },
    {
      label: 'kind: removing the control-plane taint on one-node clusters (kubeadminit/init.go)',
      href: 'https://github.com/kubernetes-sigs/kind/blob/main/pkg/cluster/internal/create/actions/kubeadminit/init.go',
    },
  ],
};

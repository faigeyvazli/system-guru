import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: two worker nodes of a kind cluster as two rows of tiles, kind-worker at the back (y 0) and kind-worker2 in
 * front (y 3). A pillar left of each row is the node itself: grey while it takes new pods, the terminating colour
 * once it is cordoned. On each node tile 1 holds its DaemonSet pods (kindnet and kube-proxy, drawn as one block). The
 * Deployment `web` has three replicas, w-1 and w-2 on kind-worker, w-3 on kind-worker2; the replacements w-4 and w-5
 * land on kind-worker2. Behind the rows stand kubectl (sending evictions) and the PodDisruptionBudget.
 */

const W2 = 3;

type S = 'run' | 'start' | 'evict';
const PKIND = { run: K.pod, start: K.pending, evict: K.ending } as const;

const node = (id: string, y: number, label: string, cordoned = false, focus = false): Block =>
  pillar(id, -1.4, y + 0.1, label, { kind: cordoned ? K.ending : K.node, h: 1.1, focus });
const nodes = (cordoned = false, focus = false) => [
  node('n1', 0, 'worker', cordoned, focus),
  node('n2', W2, 'worker2'),
];
const kubectl = (focus = false) => pillar('kubectl', 1.2, -1.9, 'kubectl', { kind: K.client, h: 1.3, focus });
const pdb = (focus = false) => pillar('pdb', 3.6, -1.9, 'PDB', { kind: K.object, h: 1.1, focus });

const ds = (): Block[] => [tup('ds1', 1, K.other, 'ds'), tup('ds2', 1, K.other, 'ds', { y0: W2 })];

/** Pods of the Deployment web: id, tile, node row. */
const WHERE = {
  w1: [2, 0],
  w2: [3, 0],
  w3: [2, W2],
  w4: [3, W2],
  w5: [4, W2],
} as const;
type W = keyof typeof WHERE;
const web = (pods: Partial<Record<W, S>>, focus: W[] = []): Block[] =>
  (Object.keys(pods) as W[]).map((id) => {
    const [tile, y0] = WHERE[id];
    return tup(id, tile, PKIND[pods[id]!], `w-${id.slice(1)}`, { y0, focus: focus.includes(id) });
  });

const evict = (to: W): Link => ({ id: `ev-${to}`, from: 'kubectl', to, kind: 'points' });
const guard = (to: W): Link => ({ id: `pdb-${to}`, from: 'pdb', to, kind: 'points' });

const NODE = { w1: 'kind-worker', w2: 'kind-worker', w3: 'kind-worker2', w4: 'kind-worker2', w5: 'kind-worker2' };
const podRow = (id: W, s: S, note: string): InspectorRow =>
  row(
    [`web · w-${id.slice(1)}`, NODE[id], 'ReplicaSet', note],
    s === 'run' ? 'live' : s === 'start' ? 'new' : 'expiring',
    s === 'run' ? 'ready' : s === 'start' ? 'starting' : 'evicting',
  );
const dsRows = (): InspectorRow[] => [
  row(['kindnet, kube-proxy', 'kind-worker', 'DaemonSet', 'one of each per node'], 'neutral', 'running'),
  row(['kindnet, kube-proxy', 'kind-worker2', 'DaemonSet', 'one of each per node'], 'neutral', 'running'),
];
/** What-if "no budget": the row that stands where the budget's row would be. */
const noBudgetRow = (focus = false): InspectorRow =>
  row(['no PDB', '—', '—', 'nothing limits evictions'], focus ? 'warning' : 'neutral', 'none');
/** What-if "no budget": the stage without the PDB pillar. */
const bare = (pods: Partial<Record<W, S>>, focus: W[] = [], kubectlFocus = false): Block[] => [
  ...nodes(true),
  kubectl(kubectlFocus),
  ...ds(),
  ...web(pods, focus),
];
const budgetRow = (allowed: number, healthy: number, focus = false): InspectorRow =>
  row(
    ['web (PDB)', '—', 'minAvailable 2', `${healthy} healthy, ${allowed} allowed`],
    focus ? (allowed === 0 ? 'warning' : 'key') : 'key',
    `allows ${allowed}`,
  );

export const lesson: Lesson = {
  slug: 'drain-pdb',
  module: 'operations',
  title: 'Taking a node out for repair',
  summary:
    'Close a node to new pods, move its pods away one at a time, and watch a budget refuse an eviction that would leave too few replicas. This is cordon, drain and the PodDisruptionBudget.',
  minutes: 10,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: [
    'How a pod gets a node',
    'One pod per node, and work that finishes',
    'Leaving without dropping requests',
  ],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 5, rows: 1, numbers: false, label: 'kind-worker' },
      { x: 0, y: W2, cols: 5, rows: 1, numbers: false, label: 'kind-worker2' },
    ],
    legend: legend(
      ['pod', 'ready'],
      ['pending', 'starting'],
      ['ending', 'evicting'],
      ['other', 'DaemonSet'],
      ['node', 'node'],
      ['client', 'kubectl'],
      ['object', 'budget'],
    ),
    inspector: {
      title: 'Pods and the budget',
      hint: 'from <code>kubectl get pods -o wide</code> and <code>kubectl get pdb</code>; pod placement is an example',
      columns: ['pod', 'node', 'owner', 'note'],
    },
    whatIf: {
      label: 'PodDisruptionBudget',
      options: ['minAvailable 2', 'none'],
      steps: {
        3: {
          title: 'No budget for web',
          body: `<p>A <em>PodDisruptionBudget</em> (PDB) is an object that says how many pods of an app must stay up while someone removes pods on purpose, for example <code>minAvailable: 2</code> for the pods labelled <code>app=web</code>. In this run nobody created one.</p>
<p>So nothing limits how many <code>web</code> pods may be removed at the same time. The API server will accept every request to remove one, and <code>kubectl get pdb</code> finds nothing to list.</p>`,
          code: `kubectl get pdb
# No resources found in default namespace.`,
          blocks: bare({ w1: 'run', w2: 'run', w3: 'run' }, ['w1', 'w2', 'w3']),
          rows: [
            noBudgetRow(true),
            podRow('w1', 'run', 'not guarded'),
            podRow('w2', 'run', 'not guarded'),
            podRow('w3', 'run', 'not guarded'),
          ],
        },
        4: {
          title: 'Drain stops at DaemonSet pods',
          body: `<p><code>kubectl drain</code> cordons the node, then removes every pod on it. Without flags it refuses here: the node runs DaemonSet pods. Their controller ignores the cordon and would start them again at once, so drain will never remove them, and it asks for <code>--ignore-daemonsets</code> to leave them in place.</p>
<p>It also stops at a pod with an <code>emptyDir</code> volume, a scratch directory on the node's disk. <code>--delete-emptydir-data</code> lets it go on, and that data is deleted with the pod.</p>`,
          code: `kubectl drain kind-worker
# node/kind-worker already cordoned
# ... cannot delete DaemonSet-managed Pods (use --ignore-daemonsets to ignore):
#     kube-system/kindnet-…, kube-system/kube-proxy-…   (shortened)`,
          blocks: [
            ...nodes(true),
            kubectl(true),
            tup('ds1', 1, K.other, 'ds', { focus: true }),
            tup('ds2', 1, K.other, 'ds', { y0: W2 }),
            ...web({ w1: 'run', w2: 'run', w3: 'run' }),
          ],
          rows: [
            row(['kindnet, kube-proxy', 'kind-worker', 'DaemonSet', 'blocks the drain'], 'warning', 'blocks'),
            podRow('w1', 'run', 'not touched yet'),
            podRow('w2', 'run', 'not touched yet'),
            podRow('w3', 'run', '—'),
            noBudgetRow(),
          ],
        },
        5: {
          title: 'Both pods are evicted at once',
          body: `<p>With <code>--ignore-daemonsets</code>, drain sends an <em>eviction</em> for each <code>web</code> pod on the node: a request to the API server's <code>pods/&lt;name&gt;/eviction</code> endpoint. It sends them in parallel, one per pod, so the requests for <code>w-1</code> and <code>w-2</code> arrive together.</p>
<p>An eviction is checked against a budget first, but no budget selects these pods. The API server answers <code>200</code> to both and deletes both. They stop gracefully, and the ReplicaSet creates <code>w-4</code> and <code>w-5</code>, both on <code>kind-worker2</code>, the only open worker.</p>`,
          code: `kubectl drain kind-worker --ignore-daemonsets
# Warning: ignoring DaemonSet-managed Pods: kube-system/kindnet-…, kube-system/kube-proxy-…
# evicting pod default/web-…
# evicting pod default/web-…   (names shortened)`,
          blocks: bare({ w1: 'evict', w2: 'evict', w3: 'run', w4: 'start', w5: 'start' }, ['w1', 'w2'], true),
          links: [evict('w1'), evict('w2')],
          rows: [
            podRow('w1', 'evict', 'eviction answered 200'),
            podRow('w2', 'evict', 'eviction answered 200'),
            podRow('w3', 'run', '—'),
            podRow('w4', 'start', 'replacement'),
            podRow('w5', 'start', 'replacement'),
            noBudgetRow(),
          ],
        },
        6: {
          title: 'One pod serves alone',
          body: `<p>Now <code>w-1</code> and <code>w-2</code> are terminating, and a terminating pod gets no new requests. <code>w-4</code> and <code>w-5</code> are not ready yet. So a Service in front of <code>web</code> sends every request to <code>w-3</code>, the one ready pod, until the new pods start.</p>
<p>No eviction was refused with <code>429 Too Many Requests</code>, the answer a budget gives, so drain never had to retry. Had all three replicas run on <code>kind-worker</code>, <code>web</code> would have had no ready pod at all.</p>`,
          code: `kubectl get deployment web
# NAME   READY   UP-TO-DATE   AVAILABLE   AGE
# web    1/3     3            1           4m`,
          blocks: bare({ w1: 'evict', w2: 'evict', w3: 'run', w4: 'start', w5: 'start' }, ['w3']),
          rows: [
            noBudgetRow(true),
            podRow('w1', 'evict', 'terminating, no new requests'),
            podRow('w2', 'evict', 'terminating, no new requests'),
            podRow('w3', 'run', 'the only ready pod'),
            podRow('w4', 'start', 'not ready'),
            podRow('w5', 'start', 'not ready'),
          ],
        },
        7: {
          title: 'Drained in one graceful shutdown',
          body: `<p>Drain waits for the evicted pods to be gone from the node, not for their replacements to be ready. Once <code>w-1</code> and <code>w-2</code> have terminated, it prints <code>node/kind-worker drained</code>, possibly while <code>w-4</code> and <code>w-5</code> are still starting. Only the DaemonSet pods are left on the node.</p>
<p>Here the new pods became ready soon after, and <code>web</code> is back to 3 ready pods. The drain was quicker than with a budget, and the price was the time with one pod serving.</p>`,
          code: `# the end of the same drain command
# pod/web-… evicted
# pod/web-… evicted
# node/kind-worker drained`,
          blocks: bare({ w3: 'run', w4: 'run', w5: 'run' }, ['w4', 'w5'], true),
          rows: [
            podRow('w3', 'run', '—'),
            podRow('w4', 'run', 'ready'),
            podRow('w5', 'run', 'ready'),
            noBudgetRow(),
            ...dsRows(),
          ],
        },
        8: {
          title: 'Without a budget, evict is delete',
          body: `<p>A budget only answers evictions, so it guards <em>voluntary disruptions</em>: removals someone chose, like a drain or a cluster autoscaler shrinking the cluster. With no budget selecting <code>web</code>, an eviction is answered like <code>kubectl delete pod</code>: always <code>200</code>, and the pod starts its graceful shutdown at once.</p>
<p>Involuntary disruptions, such as a node's power failing, are never stopped by a budget. The command below prints the budget that would have kept 2 pods of <code>web</code> up, without creating it.</p>`,
          code: `kubectl create pdb web --selector=app=web --min-available=2 --dry-run=client -o yaml
# apiVersion: policy/v1
# kind: PodDisruptionBudget
# spec:
#   minAvailable: 2
#   selector:
#     matchLabels:
#       app: web   (shortened)`,
          blocks: bare({ w3: 'run', w4: 'run', w5: 'run' }),
          rows: [
            noBudgetRow(true),
            podRow('w3', 'run', '—'),
            podRow('w4', 'run', '—'),
            podRow('w5', 'run', '—'),
            ...dsRows(),
          ],
        },
        9: {
          title: 'Uncordon reopens, nothing moves back',
          body: `<p>After the repair, <code>kubectl uncordon</code> sets <code>spec.unschedulable</code> back to false and the taint goes away. The scheduler may place new pods on <code>kind-worker</code> again.</p>
<p>It does not move the running ones. The scheduler only chooses a node for a pod that has none, so all three <code>web</code> pods stay on <code>kind-worker2</code> until they are replaced for another reason, such as the next rollout. A drain can leave a cluster unbalanced for a long time.</p>`,
          code: `kubectl uncordon kind-worker
# node/kind-worker uncordoned
kubectl get pods -l app=web -o wide
# all three still on kind-worker2`,
          blocks: [
            node('n1', 0, 'worker', false, true),
            node('n2', W2, 'worker2'),
            kubectl(),
            ...ds(),
            ...web({ w3: 'run', w4: 'run', w5: 'run' }),
          ],
          rows: [
            podRow('w3', 'run', 'stays'),
            podRow('w4', 'run', 'stays'),
            podRow('w5', 'run', 'stays'),
            ...dsRows(),
            noBudgetRow(),
          ],
        },
      },
    },
    steps: [
      {
        title: 'Three pods on two workers',
        body: `<p>Start a kind cluster with one control-plane node and two workers, from a small config file. Then create a Deployment named <code>web</code> with three replicas. The scheduler places them, here two on <code>kind-worker</code> and one on <code>kind-worker2</code>.</p>
<p>Each node also runs one pod from each of two DaemonSets, <code>kindnet</code> for the pod network and <code>kube-proxy</code>, drawn as one grey block. The task: take <code>kind-worker</code> out for repair without taking <code>web</code> down.</p>`,
        code: `cat > kind-2w.yaml <<'EOF'
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes: [{role: control-plane}, {role: worker}, {role: worker}]
EOF
kind create cluster --config kind-2w.yaml
kubectl create deployment web --image=nginx --replicas=3
kubectl get pods -o wide`,
        blocks: [...nodes(), ...ds(), ...web({ w1: 'run', w2: 'run', w3: 'run' })],
        rows: [podRow('w1', 'run', '—'), podRow('w2', 'run', '—'), podRow('w3', 'run', '—'), ...dsRows()],
      },
      {
        title: 'Cordon closes the node',
        body: `<p>To <em>cordon</em> a node is to mark it closed to new pods. <code>kubectl cordon</code> sets one field on the Node object, <code>spec.unschedulable: true</code>, and the node controller adds a <code>node.kubernetes.io/unschedulable</code> taint, a mark that keeps new pods away, with the effect <code>NoSchedule</code>. The scheduler now skips the node.</p>
<p>Nothing else changes. The two <code>web</code> pods on <code>kind-worker</code> keep running and keep serving. <code>kubectl get nodes</code> shows the node as <code>Ready,SchedulingDisabled</code>.</p>`,
        code: `kubectl cordon kind-worker
# node/kind-worker cordoned
kubectl get node kind-worker -o jsonpath='{.spec.unschedulable}'
# true`,
        blocks: [...nodes(true, true), ...ds(), ...web({ w1: 'run', w2: 'run', w3: 'run' })],
        rows: [
          podRow('w1', 'run', 'node cordoned, pod stays'),
          podRow('w2', 'run', 'node cordoned, pod stays'),
          podRow('w3', 'run', '—'),
          ...dsRows(),
        ],
      },
      {
        title: 'A budget for planned outages',
        body: `<p>A <em>PodDisruptionBudget</em> (PDB) is an object that says how many pods of an app must stay up while someone removes pods on purpose. This one selects the pods labelled <code>app=web</code> and sets <code>minAvailable: 2</code>.</p>
<p>The PDB controller keeps its status current: 3 healthy pods, 2 needed, so 1 disruption allowed. A budget can say <code>maxUnavailable</code> instead, as a number or a percentage, but only one of the two.</p>`,
        code: `kubectl create pdb web --selector=app=web --min-available=2
kubectl get pdb web
# NAME   MIN AVAILABLE   MAX UNAVAILABLE   ALLOWED DISRUPTIONS   AGE
# web    2               N/A               1                     5s`,
        blocks: [...nodes(true), kubectl(), pdb(true), ...ds(), ...web({ w1: 'run', w2: 'run', w3: 'run' })],
        rows: [
          budgetRow(1, 3, true),
          podRow('w1', 'run', 'counted as healthy'),
          podRow('w2', 'run', 'counted as healthy'),
          podRow('w3', 'run', 'counted as healthy'),
        ],
      },
      {
        title: 'Drain stops at DaemonSet pods',
        body: `<p><code>kubectl drain</code> cordons the node, then removes every pod on it. Without flags it refuses here: the node runs DaemonSet pods. Their controller ignores the cordon and would start them again at once, so drain will never remove them, and it asks for <code>--ignore-daemonsets</code> to leave them in place.</p>
<p>It also stops at a pod with an <code>emptyDir</code> volume, a scratch directory on the node's disk. <code>--delete-emptydir-data</code> lets it go on, and that data is deleted with the pod.</p>`,
        ask: {
          kind: 'pick',
          prompt:
            '<code>kubectl drain kind-worker</code> runs with no flags and stops before it evicts anything. Which block makes it stop?',
          answer: 'ds1',
          explain:
            '<code>ds</code> on kind-worker holds DaemonSet pods, which their controller would start again at once, so drain will not remove them and asks for <code>--ignore-daemonsets</code>.',
        },
        code: `kubectl drain kind-worker
# node/kind-worker already cordoned
# ... cannot delete DaemonSet-managed Pods (use --ignore-daemonsets to ignore):
#     kube-system/kindnet-…, kube-system/kube-proxy-…   (shortened)`,
        blocks: [
          ...nodes(true),
          kubectl(true),
          pdb(),
          tup('ds1', 1, K.other, 'ds', { focus: true }),
          tup('ds2', 1, K.other, 'ds', { y0: W2 }),
          ...web({ w1: 'run', w2: 'run', w3: 'run' }),
        ],
        rows: [
          row(['kindnet, kube-proxy', 'kind-worker', 'DaemonSet', 'blocks the drain'], 'warning', 'blocks'),
          podRow('w1', 'run', 'not touched yet'),
          podRow('w2', 'run', 'not touched yet'),
          podRow('w3', 'run', '—'),
          budgetRow(1, 3),
        ],
      },
      {
        title: 'Each pod gets an eviction',
        body: `<p>With <code>--ignore-daemonsets</code>, drain sends an <em>eviction</em> for each <code>web</code> pod on the node: a request to the API server's <code>pods/&lt;name&gt;/eviction</code> endpoint. Unlike a plain delete, an eviction is checked against the budget first.</p>
<p>The eviction for <code>w-1</code> arrives while 3 pods are healthy and 1 disruption is allowed, so the API server answers <code>200</code> and deletes the pod. It stops gracefully. The ReplicaSet creates <code>w-4</code>, and the only open worker is <code>kind-worker2</code>.</p>`,
        code: `kubectl drain kind-worker --ignore-daemonsets
# Warning: ignoring DaemonSet-managed Pods: kube-system/kindnet-…, kube-system/kube-proxy-…
# evicting pod default/web-…   (one line per pod; names shortened)`,
        blocks: [
          ...nodes(true),
          kubectl(true),
          pdb(),
          ...ds(),
          ...web({ w1: 'evict', w2: 'run', w3: 'run', w4: 'start' }, ['w1']),
        ],
        links: [evict('w1')],
        rows: [
          podRow('w1', 'evict', 'eviction answered 200'),
          podRow('w2', 'run', 'eviction sent'),
          podRow('w3', 'run', '—'),
          podRow('w4', 'start', 'replacement'),
          budgetRow(0, 2),
        ],
      },
      {
        title: 'The budget answers 429',
        body: `<p>Drain sends the eviction for <code>w-2</code> at the same time. Now only 2 pods are healthy: <code>w-1</code> is gone and <code>w-4</code> is not ready yet. Evicting <code>w-2</code> would leave 1, below <code>minAvailable: 2</code>.</p>
<p>So the API server refuses with <code>429 Too Many Requests</code> and the message that the eviction would violate the disruption budget. Drain does not give up: it waits 5 seconds and asks again, until the budget allows it or <code>--timeout</code> runs out (no limit by default).</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'Drain sends the eviction for <code>w-2</code> while <code>w-4</code> is not ready yet. What happens?',
          options: [
            'Refused, and drain gives up on the node',
            'Allowed, and <code>w-2</code> stops at once',
            'Refused, and drain asks again later',
          ],
          answer: 2,
          explain:
            'Only 2 pods are healthy, so evicting <code>w-2</code> would break <code>minAvailable: 2</code>; the API server refuses, and drain retries every 5 seconds until it is allowed or <code>--timeout</code> runs out.',
        },
        code: `# printed by the same drain command
# error when evicting pods/"web-…" -n "default" (will retry after 5s):
#   Cannot evict pod as it would violate the pod's disruption budget.`,
        blocks: [...nodes(true), kubectl(), pdb(true), ...ds(), ...web({ w2: 'run', w3: 'run', w4: 'start' }, ['w2'])],
        links: [guard('w2')],
        rows: [
          budgetRow(0, 2, true),
          podRow('w2', 'run', 'eviction refused, 429'),
          podRow('w3', 'run', '—'),
          podRow('w4', 'start', 'not ready, not counted'),
        ],
      },
      {
        title: 'A ready replacement frees one',
        body: `<p>When <code>w-4</code> becomes ready, the budget counts 3 healthy pods again and allows 1 disruption. Drain's next retry for <code>w-2</code> gets <code>200</code>. The pod stops, and the ReplicaSet starts <code>w-5</code>, again on <code>kind-worker2</code>.</p>
<p>Drain waits for the evicted pods to be gone from the node, not for their replacements to be ready. Once <code>w-2</code> has terminated, it prints <code>node/kind-worker drained</code>. Only the DaemonSet pods are left on it.</p>`,
        code: `# the end of the same drain command
# pod/web-… evicted
# pod/web-… evicted
# node/kind-worker drained`,
        blocks: [
          ...nodes(true),
          kubectl(true),
          pdb(),
          ...ds(),
          ...web({ w2: 'evict', w3: 'run', w4: 'run', w5: 'start' }, ['w2']),
        ],
        links: [evict('w2')],
        rows: [
          podRow('w2', 'evict', 'retry answered 200'),
          podRow('w3', 'run', '—'),
          podRow('w4', 'run', 'ready, counted'),
          podRow('w5', 'start', 'replacement'),
          budgetRow(0, 2),
        ],
      },
      {
        title: 'Deleting skips the budget',
        body: `<p>A budget only answers evictions, so it guards <em>voluntary disruptions</em>: removals someone chose, like a drain or a cluster autoscaler shrinking the cluster. <code>kubectl delete pod</code> and <code>drain --disable-eviction</code> do not ask it at all.</p>
<p>Involuntary disruptions, such as a node's power failing or a kernel panic, are not stopped either. They still count: while a pod is down for any reason, the budget allows fewer evictions. Here all three pods run on <code>kind-worker2</code>, and 1 disruption is allowed again.</p>`,
        code: `kubectl get pdb web
# NAME   MIN AVAILABLE   MAX UNAVAILABLE   ALLOWED DISRUPTIONS   AGE
# web    2               N/A               1                     4m`,
        blocks: [...nodes(true), kubectl(), pdb(true), ...ds(), ...web({ w3: 'run', w4: 'run', w5: 'run' })],
        rows: [
          budgetRow(1, 3, true),
          podRow('w3', 'run', '—'),
          podRow('w4', 'run', '—'),
          podRow('w5', 'run', '—'),
          ...dsRows(),
        ],
      },
      {
        title: 'Uncordon reopens, nothing moves back',
        body: `<p>After the repair, <code>kubectl uncordon</code> sets <code>spec.unschedulable</code> back to false and the taint goes away. The scheduler may place new pods on <code>kind-worker</code> again.</p>
<p>It does not move the running ones. The scheduler only chooses a node for a pod that has none, so all three <code>web</code> pods stay on <code>kind-worker2</code> until they are replaced for another reason, such as the next rollout. A drain can leave a cluster unbalanced for a long time.</p>`,
        code: `kubectl uncordon kind-worker
# node/kind-worker uncordoned
kubectl get pods -l app=web -o wide
# all three still on kind-worker2`,
        blocks: [
          node('n1', 0, 'worker', false, true),
          node('n2', W2, 'worker2'),
          kubectl(),
          pdb(),
          ...ds(),
          ...web({ w3: 'run', w4: 'run', w5: 'run' }),
        ],
        rows: [
          podRow('w3', 'run', 'stays'),
          podRow('w4', 'run', 'stays'),
          podRow('w5', 'run', 'stays'),
          ...dsRows(),
          budgetRow(1, 3),
        ],
      },
    ],
  },
  takeaways: [
    'kubectl cordon sets spec.unschedulable on the Node: no new pods arrive, running pods stay.',
    'kubectl drain cordons the node, then evicts its pods through the Eviction API; it needs --ignore-daemonsets for DaemonSet pods and --delete-emptydir-data for pods with emptyDir volumes, whose data is lost.',
    'A PodDisruptionBudget sets minAvailable or maxUnavailable; an eviction that would break it is refused with 429, and drain retries every 5 seconds.',
    'Budgets only guard evictions: deleting a pod skips them, and crashes are not prevented, though they count against the budget.',
    'Uncordon reopens the node, but pods drained away do not come back on their own.',
  ],
  further: [
    {
      label: 'Kubernetes: safely drain a node',
      href: 'https://kubernetes.io/docs/tasks/administer-cluster/safely-drain-node/',
    },
    { label: 'Kubernetes: disruptions', href: 'https://kubernetes.io/docs/concepts/workloads/pods/disruptions/' },
    {
      label: 'Kubernetes: API-initiated eviction',
      href: 'https://kubernetes.io/docs/concepts/scheduling-eviction/api-eviction/',
    },
    {
      label: 'kubectl drain source (staging/src/k8s.io/kubectl/pkg/drain)',
      href: 'https://github.com/kubernetes/kubernetes/tree/master/staging/src/k8s.io/kubectl/pkg/drain',
    },
  ],
};

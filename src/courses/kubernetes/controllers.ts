import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: the back floor holds API objects (the ReplicaSet on tile 4, the Deployment `web` on tile 5), the front floor
 * the pods, one tile each. Arrows run from each dependent to its owner: they are the ownerReferences, so a pod points
 * at its ReplicaSet and the ReplicaSet at the Deployment. The controller manager (labelled controllers) stands right of the floors. Pods
 * p1..p3 are the first three, p4 the replacement for p1.
 */

const PY = 3;
type P = 'pending' | 'pod' | 'ending' | 'gone';

const kcm = (focus = false) => pillar('kcm', 7.0, 1.6, 'controllers', { kind: K.control, h: 1.4, focus });
const dep = (state: 'object' | 'ending' = 'object', focus = false): Block =>
  tup('dep', 6, K[state], 'dep', { x0: -1, focus });
const rs = (state: 'object' | 'ending' = 'object', focus = false): Block =>
  tup('rs', 5, K[state], 'rs', { x0: -1, focus });
const pod = (n: number, tile: number, state: P, focus = false): Block =>
  tup(`p${n}`, tile, K[state], `p${n}`, { y0: PY, x0: 1, focus });

const owns = (from: string, to: string): Link => ({ id: `own-${from}`, from, to, kind: 'points' });

const r = (
  object: string,
  desired: string,
  actual: string,
  action: string,
  state: InspectorRow['state'],
  pill: string,
) => row([object, desired, actual, action], state, pill);

export const lesson: Lesson = {
  slug: 'controllers',
  module: 'control-plane',
  title: 'Controllers keep fixing the difference',
  summary:
    'Create a Deployment and watch one controller write a ReplicaSet and another write pods, then delete a pod, scale down and delete the lot, and see each loop answer. These are controllers and their reconcile loops.',
  minutes: 10,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['Every change goes through the API server'],
  scene: {
    floors: [
      { x: -1, y: 0, cols: 6, rows: 1, numbers: false, label: 'objects' },
      { x: 1, y: PY, cols: 5, rows: 1, numbers: false, label: 'pods' },
    ],
    legend: legend(
      ['control', 'controllers'],
      ['object', 'Deployment, ReplicaSet'],
      'pending',
      'pod',
      ['ending', 'being deleted'],
      'gone',
    ),
    inspector: {
      title: 'Desired and actual',
      hint: 'from <code>kubectl get deploy,rs,pods</code>',
      columns: ['object', 'desired', 'actual', 'next action'],
    },
    steps: [
      {
        title: 'One program, many loops',
        body: `<p><code>kube-controller-manager</code> is one program that runs the built-in <em>controllers</em>: small loops that each look after one kind of object. There is one for Deployments, one for ReplicaSets, one for Jobs, one for nodes, one for namespaces, a garbage collector and more.</p>
<p>In kind it runs as a pod on the control-plane node, started from a file the next lessons look at. Its <code>--controllers</code> flag picks which loops run; <code>*</code> means every one that is on by default.</p>`,
        code: `kubectl -n kube-system get pods -l component=kube-controller-manager
# kube-controller-manager-kind-control-plane   1/1   Running   ...
docker exec kind-control-plane grep -e --controllers /etc/kubernetes/manifests/kube-controller-manager.yaml
#     - --controllers=*,bootstrapsigner,tokencleaner`,
        blocks: [kcm(true)],
        rows: [],
      },
      {
        title: 'Desired against actual',
        body: `<p>Every controller runs the same <em>reconcile loop</em>: read the desired state from an object's <code>spec</code>, look at the actual state of the cluster, and act to close the gap. Then do it again, for as long as the program runs.</p>
<p>Create a Deployment that asks for 3 copies of nginx. The API server stores it, and that is all it does. Right now 3 pods are wanted and 0 exist. Closing that gap is the controllers' job.</p>`,
        code: `kubectl create deployment web --image=nginx --replicas=3
# deployment.apps/web created`,
        blocks: [kcm(), dep('object', true)],
        rows: [r('Deployment web', '3 pods', '0 pods', 'close the gap', 'new', 'gap')],
      },
      {
        title: 'A Deployment makes a ReplicaSet',
        ask: {
          kind: 'choose',
          prompt:
            'The Deployment controller sees Deployment <code>web</code>, which asks for 3 pods. What does it create?',
          options: ['A ReplicaSet', 'Three pods', 'One pod on each node'],
          answer: 0,
          explain:
            "The Deployment controller writes a ReplicaSet named after the Deployment and a template hash; creating the pods is the ReplicaSet controller's job, one level down.",
        },
        body: `<p>The Deployment controller sees a Deployment with no ReplicaSet for its pod template. It sends the API server a new <em>ReplicaSet</em>, an object that only keeps a number of identical pods running. Its name is the Deployment's name plus a hash of the template, such as <code>web-7c5ddbdf54</code>.</p>
<p>It does not create a single pod. Each controller writes objects one level down and leaves the rest to the next loop. A later lesson shows why a Deployment keeps several ReplicaSets.</p>`,
        code: `kubectl get rs -l app=web
# NAME             DESIRED   CURRENT   READY   AGE
# web-7c5ddbdf54   3         3         3       20s   (hash is an example)`,
        blocks: [kcm(true), dep(), rs('object', true)],
        links: [owns('rs', 'dep')],
        rows: [
          r('Deployment web', '1 ReplicaSet', '1 ReplicaSet', 'none', 'live', 'matches'),
          r('ReplicaSet web-…', '3 pods', '0 pods', 'create 3 pods', 'new', 'gap'),
        ],
      },
      {
        title: 'A ReplicaSet makes pods',
        body: `<p>The ReplicaSet controller counts the pods that match the ReplicaSet's label selector and belong to it: 0, and 3 are wanted. It sends the API server three new pods built from the template, named <code>web-7c5ddbdf54-</code> plus five random characters.</p>
<p>The pods start <code>Pending</code>: they exist as objects, without a node. The controller does not run anything either. The scheduler and the kubelet, the next two lessons, take them from here.</p>`,
        code: `kubectl get pods -l app=web
# NAME                   READY   STATUS              RESTARTS   AGE
# web-7c5ddbdf54-4xk2p   0/1     Pending   0          1s   (right after creation; names are examples)
# ...`,
        blocks: [kcm(true), dep(), rs(), pod(1, 1, 'pending'), pod(2, 2, 'pending'), pod(3, 3, 'pending')],
        links: [owns('rs', 'dep'), owns('p1', 'rs'), owns('p2', 'rs'), owns('p3', 'rs')],
        rows: [
          r('ReplicaSet web-…', '3 pods', '3 pods', 'none', 'live', 'matches'),
          r('pods', 'a node each', 'no node yet', 'scheduler', 'new', 'pending'),
        ],
      },
      {
        title: 'The owner is written down',
        body: `<p>Each pod records its owner in <code>metadata.ownerReferences</code>: the kind, name and UID of the ReplicaSet, with <code>controller: true</code> to say this owner manages it. The ReplicaSet points at the Deployment the same way. The arrows on the stage are these references.</p>
<p>A controller only counts pods it owns, so two ReplicaSets with overlapping labels do not fight over the same pods. When the pods are running, desired and actual match, and every loop has nothing to do.</p>`,
        code: `kubectl get pods -l app=web -o jsonpath='{.items[0].metadata.ownerReferences[0].kind}/{.items[0].metadata.ownerReferences[0].name}{"\\n"}'
# ReplicaSet/web-7c5ddbdf54`,
        blocks: [kcm(), dep(), rs(), pod(1, 1, 'pod', true), pod(2, 2, 'pod', true), pod(3, 3, 'pod', true)],
        links: [owns('rs', 'dep'), owns('p1', 'rs'), owns('p2', 'rs'), owns('p3', 'rs')],
        rows: [
          r('Deployment web', '1 ReplicaSet', '1 ReplicaSet', 'none', 'live', 'matches'),
          r('ReplicaSet web-…', '3 pods', '3 running', 'none', 'live', 'matches'),
        ],
      },
      {
        title: 'Delete a pod, get another',
        ask: {
          kind: 'pick',
          prompt: 'You delete pod <code>p1</code>. Whose controller creates the replacement pod?',
          answer: 'rs',
          explain:
            'The ReplicaSet controller counts the pods the ReplicaSet owns, finds 2 where 3 are wanted and creates one; the Deployment controller only looks after ReplicaSets.',
        },
        body: `<p>Delete one of the pods. The ReplicaSet controller does not need to know who deleted it or why. It counts again: 2 pods, 3 wanted. So it creates one new pod, with a new name, and the count is back to 3.</p>
<p>The same happens when a node dies and takes its pods with it. This is why you rarely create pods by hand: a pod on its own has no controller to replace it.</p>`,
        code: `kubectl delete $(kubectl get pods -l app=web -o name | head -1)
# pod "web-7c5ddbdf54-4xk2p" deleted
kubectl get pods -l app=web
# three pods again, one of them a few seconds old`,
        blocks: [
          kcm(true),
          dep(),
          rs(),
          pod(1, 1, 'gone'),
          pod(2, 2, 'pod'),
          pod(3, 3, 'pod'),
          pod(4, 4, 'pending', true),
        ],
        links: [owns('rs', 'dep'), owns('p2', 'rs'), owns('p3', 'rs'), owns('p4', 'rs')],
        rows: [
          r('ReplicaSet web-…', '3 pods', '2 running', 'create 1 pod', 'new', 'gap'),
          r('pod p1', '—', 'deleted', 'none', 'dead', 'gone'),
        ],
      },
      {
        title: 'Level, not edge',
        body: `<p>Controllers are <em>level-triggered</em>: they act on the state they see now, not on the list of events that led to it. A loop that missed events, because it restarted or fell behind, simply compares again and does the right thing.</p>
<p>Scale to 2. The Deployment controller changes the ReplicaSet's <code>replicas</code> to 2. The ReplicaSet controller sees 3 pods where 2 are wanted, and deletes one. No step in this chain knows about the others.</p>`,
        code: `kubectl scale deployment web --replicas=2
# deployment.apps/web scaled
kubectl get rs -l app=web
# web-7c5ddbdf54   2   2   2   ...`,
        blocks: [kcm(true), dep(), rs('object', true), pod(2, 2, 'ending', true), pod(3, 3, 'pod'), pod(4, 4, 'pod')],
        links: [owns('rs', 'dep'), owns('p2', 'rs'), owns('p3', 'rs'), owns('p4', 'rs')],
        rows: [
          r('Deployment web', 'replicas 2', 'ReplicaSet set to 2', 'none', 'live', 'matches'),
          r('ReplicaSet web-…', '2 pods', '3 pods', 'delete 1 pod', 'warning', 'gap'),
        ],
      },
      {
        title: 'The garbage collector follows owners',
        body: `<p>Delete the Deployment. The API server removes it at once. The <em>garbage collector</em>, another controller, finds objects whose owner no longer exists and deletes them: first the ReplicaSet, then its pods. This is background cascading deletion, the default.</p>
<p><code>--cascade=orphan</code> deletes only the owner and leaves the rest running, with the owner reference removed. Without owner references, every controller would need its own cleanup code.</p>`,
        code: `kubectl delete deployment web
# deployment.apps "web" deleted
kubectl get rs,pods -l app=web
# No resources found in default namespace.   (after a few seconds)`,
        blocks: [kcm(true), rs('ending', true), pod(3, 3, 'ending'), pod(4, 4, 'ending')],
        links: [owns('p3', 'rs'), owns('p4', 'rs')],
        rows: [
          r('Deployment web', '—', 'deleted', 'none', 'dead', 'gone'),
          r('ReplicaSet web-…', '—', 'owner gone', 'garbage collect', 'expiring', 'deleting'),
          r('pods', '—', 'owner going', 'garbage collect', 'expiring', 'deleting'),
        ],
      },
    ],
  },
  takeaways: [
    'kube-controller-manager runs many controllers; each is a loop that compares desired state with actual state and acts on the difference.',
    'A Deployment controller writes ReplicaSets, a ReplicaSet controller writes pods; each acts one level down and only through the API server.',
    'Controllers are level-triggered: they look at the state now, so a missed event or a restart does no harm.',
    'ownerReferences link a pod to its ReplicaSet and a ReplicaSet to its Deployment; the garbage collector deletes dependents whose owner is gone.',
  ],
  further: [
    { label: 'Controllers', href: 'https://kubernetes.io/docs/concepts/architecture/controller/' },
    { label: 'Garbage collection', href: 'https://kubernetes.io/docs/concepts/architecture/garbage-collection/' },
    { label: 'ReplicaSet', href: 'https://kubernetes.io/docs/concepts/workloads/controllers/replicaset/' },
    {
      label: 'Writing controllers (kubernetes/community)',
      href: 'https://github.com/kubernetes/community/blob/master/contributors/devel/sig-api-machinery/controllers.md',
    },
  ],
};

import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: two floors. The back floor holds API objects: the Deployment `web` in the middle and its ReplicaSets on
 * either side, each labelled with the nginx version in its pod template. A ReplicaSet scaled to 0 is drawn grey. The
 * front floor holds the pods, labelled with their nginx version too; a pod that is starting is amber. Pod ids:
 * a1..a6 run nginx 1.27 from the first ReplicaSet, b1..b5 run 1.28, c1..c5 run 1.27 again after the undo. Arrows
 * show owner references, drawn from owner to owned.
 */

const PY = 3;
const H1 = '7c5ddbdf54';
const H2 = '6d4cf56db6';

const OX = 1;
const dep = (focus = false) => tup('dep', 2, K.object, 'web', { focus, x0: OX });
/** The ReplicaSet for template `n` (1: nginx 1.27, 2: nginx 1.28); scaled to 0 when `active` is false. */
const rs = (n: 1 | 2, active: boolean, focus = false) =>
  tup(`rs${n}`, n === 1 ? 1 : 3, active ? K.object : K.other, n === 1 ? '1.27' : '1.28', { focus, x0: OX });

/** A pod on tile `tile` of the front floor. */
const pod = (id: string, tile: number, version: string, opts: { starting?: boolean; focus?: boolean } = {}): Block =>
  tup(id, tile, opts.starting ? K.pending : K.pod, version, { y0: PY, focus: opts.focus });

const owns = (from: string, to: string): Link => ({ id: `${from}-${to}`, from, to, kind: 'points' });

const depRow = (pods: string, note: string): InspectorRow => row(['Deployment', 'web', pods, note], 'key', 'object');
const rsRow = (hash: string, pods: string, note: string, active: boolean): InspectorRow =>
  row(['ReplicaSet', `web-${hash}`, pods, note], active ? 'live' : 'neutral', active ? 'active' : 'scaled to 0');

const first3 = [pod('a1', 1, '1.27'), pod('a2', 2, '1.27'), pod('a3', 3, '1.27')];
const after = [pod('a1', 1, '1.27'), pod('a4', 2, '1.27'), pod('a3', 3, '1.27')];
const new5 = (focus = false) => [1, 2, 3, 4, 5].map((n) => pod(`b${n}`, n, '1.28', { focus: focus && n === 1 }));

export const lesson: Lesson = {
  slug: 'deployments',
  module: 'workloads',
  title: 'A Deployment is a stack of ReplicaSets',
  summary:
    'Create one Deployment and follow what it makes: a ReplicaSet that keeps the pod count, pods that name their owner, and a new ReplicaSet for every new pod template, with the old ones kept as rollout history.',
  minutes: 10,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['Controllers keep fixing the difference', 'What a pod adds to a container'],
  scene: {
    floors: [
      { x: OX, y: 0, cols: 3, rows: 1, numbers: false, label: 'API objects' },
      { x: 0, y: PY, cols: 6, rows: 1, numbers: false, label: 'pods of web' },
    ],
    legend: legend(
      ['object', 'Deployment, ReplicaSet'],
      ['other', 'scaled to 0'],
      ['pod', 'running pod'],
      ['pending', 'starting'],
    ),
    inspector: {
      title: 'Objects of the Deployment',
      hint: 'from <code>kubectl get deploy,rs</code>; hashes are examples',
      columns: ['kind', 'name', 'pods', 'note'],
    },
    steps: [
      {
        title: 'One command, three kinds of object',
        body: `<p>Ask for three copies of nginx with one command. A <em>Deployment</em> is an API object that describes the pods you want: which image, how many copies, and how to replace them. It runs nothing itself.</p>
<p>A few seconds later the cluster holds more than you asked for: the Deployment <code>web</code>, a ReplicaSet named after it, and three pods. The back row of the stage shows the objects, the front row the pods, each labelled with its nginx version. The next steps follow that chain from the top down.</p>`,
        code: `kubectl create deployment web --image=nginx:1.27 --replicas=3
kubectl get deployments,replicasets -l app=web
# NAME                  READY   UP-TO-DATE   AVAILABLE   AGE
# deployment.apps/web   3/3     3            3           20s
# NAME                             DESIRED   CURRENT   READY   AGE
# replicaset.apps/web-7c5ddbdf54   3         3         3       20s
# (the hash and ages are examples)`,
        blocks: [dep(true), rs(1, true), ...first3],
        rows: [depRow('3/3', 'image nginx:1.27'), rsRow(H1, '3', 'made by the Deployment', true)],
      },
      {
        title: 'The ReplicaSet keeps the count',
        ask: {
          kind: 'choose',
          prompt: 'You delete one of the three pods by hand. Which part of Kubernetes creates its replacement?',
          options: ['The Deployment controller', 'The kubelet on that node', 'The ReplicaSet controller'],
          answer: 2,
          explain:
            'The ReplicaSet controller counts the pods that match its selector and creates one to get back to 3; the Deployment only sets that count.',
        },
        body: `<p>A <em>ReplicaSet</em> has one job: keep a set number of identical pods running. Its controller counts the pods that match its label selector, compares them with <code>replicas: 3</code>, and creates or deletes pods to close the gap.</p>
<p>Delete one pod by hand and the count drops to two. The ReplicaSet controller sees the deletion through its watch and creates a replacement with a new random suffix. The Deployment takes no part in this repair; the ReplicaSet handles it alone.</p>`,
        code: `kubectl delete $(kubectl get pods -l app=web -o name | head -n 1)
kubectl get pods -l app=web
# NAME                   READY   STATUS              RESTARTS   AGE
# web-7c5ddbdf54-4mz7q   1/1     Running             0          2m
# web-7c5ddbdf54-k8d2n   1/1     Running             0          2m
# web-7c5ddbdf54-r8wqv   0/1     ContainerCreating   0          1s   the replacement`,
        blocks: [
          dep(),
          rs(1, true, true),
          pod('a1', 1, '1.27'),
          pod('a4', 2, '1.27', { starting: true, focus: true }),
          pod('a3', 3, '1.27'),
        ],
        rows: [depRow('2/3', 'not involved'), rsRow(H1, '3', 'one pod short: creates one', true)],
      },
      {
        title: 'Each object names its owner',
        body: `<p>Every pod carries an <em>owner reference</em>, an entry in <code>metadata.ownerReferences</code> that names the object that made it. The pods name the ReplicaSet, and the ReplicaSet names the Deployment. The arrows on the stage follow those links.</p>
<p>The Deployment controller never creates a pod. It only changes how many pods each ReplicaSet should have. Owner references also drive cleanup: delete the Deployment and the garbage collector deletes the ReplicaSet, then its pods, because their owner is gone.</p>`,
        code: `kubectl get rs -l app=web -o jsonpath='{.items[0].metadata.ownerReferences[0].kind}{"\\n"}'
# Deployment
kubectl get pods -l app=web -o jsonpath='{.items[0].metadata.ownerReferences[0].kind}{"\\n"}'
# ReplicaSet`,
        blocks: [dep(true), rs(1, true, true), ...after],
        links: [owns('dep', 'rs1'), owns('rs1', 'a1'), owns('rs1', 'a4'), owns('rs1', 'a3')],
        rows: [depRow('3/3', 'owns the ReplicaSet'), rsRow(H1, '3', 'owns the three pods', true)],
      },
      {
        title: 'A hash of the template',
        body: `<p>The ReplicaSet's name ends in a string such as <code>7c5ddbdf54</code>. The Deployment controller makes it by hashing the pod template, the part of the spec that describes one pod. It stores the result as the <em><code>pod-template-hash</code></em> label on the ReplicaSet, in its selector, and on every pod it creates.</p>
<p>The label keeps one Deployment's ReplicaSets apart. Each selects only pods with its own hash, so two never claim the same pod. A pod's name is the ReplicaSet's name plus five random characters.</p>`,
        code: `kubectl get pods -l app=web --show-labels
# NAME                   READY   STATUS    RESTARTS   AGE   LABELS
# web-7c5ddbdf54-4mz7q   1/1     Running   0          3m    app=web,pod-template-hash=7c5ddbdf54
# web-7c5ddbdf54-k8d2n   1/1     Running   0          3m    app=web,pod-template-hash=7c5ddbdf54
# web-7c5ddbdf54-r8wqv   1/1     Running   0          1m    app=web,pod-template-hash=7c5ddbdf54`,
        blocks: [dep(), rs(1, true, true), ...after.map((b) => ({ ...b, focus: true }))],
        rows: [
          depRow('3/3', 'template hashes to 7c5ddbdf54'),
          rsRow(H1, '3', 'selects pod-template-hash=7c5ddbdf54', true),
        ],
      },
      {
        title: 'Scaling keeps the same ReplicaSet',
        ask: {
          kind: 'choose',
          prompt: 'You scale <code>web</code> from 3 pods to 5. What happens to its ReplicaSets?',
          options: [
            'A new ReplicaSet with 5 pods replaces the old one',
            'The existing ReplicaSet is set to 5 pods',
            'A second ReplicaSet runs the 2 extra pods',
          ],
          answer: 1,
          explain:
            'The replica count is not part of the pod template, so the hash stays the same and the Deployment only changes the existing ReplicaSet’s count.',
        },
        body: `<p>Now ask for five pods. The replica count sits outside the pod template, so the hash does not change. The Deployment controller sets the existing ReplicaSet's count to 5, and that ReplicaSet creates two more pods.</p>
<p>No new ReplicaSet appears, and the Deployment stays at revision 1. The same holds when an autoscaler changes the count. Only a change inside <code>spec.template</code>, such as the image, an environment variable or a pod label, starts a rollout.</p>`,
        code: `kubectl scale deployment web --replicas=5
kubectl get rs -l app=web
# NAME             DESIRED   CURRENT   READY   AGE
# web-7c5ddbdf54   5         5         3       6m   two pods still starting`,
        blocks: [
          dep(),
          rs(1, true, true),
          ...after,
          pod('a5', 4, '1.27', { starting: true, focus: true }),
          pod('a6', 5, '1.27', { starting: true, focus: true }),
        ],
        rows: [depRow('3/5', 'replicas 3 → 5, revision 1'), rsRow(H1, '5', 'same ReplicaSet, scaled up', true)],
      },
      {
        title: 'A new template, a new ReplicaSet',
        body: `<p>Change the image to <code>nginx:1.28</code>. The template changed, so its hash changed, and no ReplicaSet matches the new hash. The Deployment controller creates a second ReplicaSet and starts a <em>rollout</em>: it scales the new ReplicaSet up and the old one down, a few pods at a time, until the new one holds all five.</p>
<p>The next lesson follows that swap pod by pod. Here is the result: five pods on 1.28, and the old ReplicaSet still in place, scaled to 0 and holding no pods.</p>`,
        code: `kubectl set image deployment/web nginx=nginx:1.28
kubectl rollout status deployment/web
# deployment "web" successfully rolled out
kubectl get rs -l app=web
# NAME             DESIRED   CURRENT   READY   AGE
# web-6d4cf56db6   5         5         5       40s
# web-7c5ddbdf54   0         0         0       8m`,
        blocks: [dep(), rs(1, false), rs(2, true, true), ...new5(true)],
        links: [owns('dep', 'rs1'), owns('dep', 'rs2')],
        rows: [
          depRow('5/5', 'image nginx:1.28, revision 2'),
          rsRow(H2, '5', 'new template, revision 2', true),
          rsRow(H1, '0', 'old template, revision 1', false),
        ],
      },
      {
        title: 'Old ReplicaSets are the history',
        body: `<p>The old ReplicaSet still holds its pod template, so it records how the pods looked before. Each ReplicaSet carries a number in its <code>deployment.kubernetes.io/revision</code> annotation, and <code>kubectl rollout history</code> lists them. That list is the Deployment's <em>revision history</em>.</p>
<p>A Deployment keeps 10 old ReplicaSets by default. <code>spec.revisionHistoryLimit</code> changes the number; the controller deletes the oldest extra ones after a rollout completes. The CHANGE-CAUSE column shows the <code>kubernetes.io/change-cause</code> annotation, which stays empty unless you set it.</p>`,
        code: `kubectl rollout history deployment/web
# REVISION  CHANGE-CAUSE
# 1         <none>
# 2         <none>
kubectl get deployment web -o jsonpath='{.spec.revisionHistoryLimit}{"\\n"}'
# 10`,
        blocks: [dep(), rs(1, false, true), rs(2, true), ...new5()],
        rows: [
          depRow('5/5', 'revisionHistoryLimit 10'),
          rsRow(H2, '5', 'revision 2, current', true),
          rsRow(H1, '0', 'revision 1, kept for rollback', false),
        ],
      },
      {
        title: 'Undo scales the old one back',
        body: `<p><code>kubectl rollout undo</code> copies the previous revision's pod template back into the Deployment. That template hashes to <code>7c5ddbdf54</code> again, so the controller reuses the old ReplicaSet instead of making a new one. It rolls back the same way it rolls forward: 1.27 scales up to five pods, 1.28 down to 0.</p>
<p>The revived ReplicaSet gets the next number, so the history now lists 2 and 3. Undo restores only the template; the replica count stays at 5.</p>`,
        code: `kubectl rollout undo deployment/web
kubectl rollout history deployment/web
# REVISION  CHANGE-CAUSE
# 2         <none>
# 3         <none>
kubectl get rs -l app=web
# NAME             DESIRED   CURRENT   READY   AGE
# web-6d4cf56db6   0         0         0       5m
# web-7c5ddbdf54   5         5         5       13m`,
        blocks: [
          dep(),
          rs(1, true, true),
          rs(2, false),
          ...[1, 2, 3, 4, 5].map((n) => pod(`c${n}`, n, '1.27', { focus: n === 1 })),
        ],
        links: [owns('dep', 'rs1'), owns('dep', 'rs2')],
        rows: [
          depRow('5/5', 'image nginx:1.27, revision 3'),
          rsRow(H1, '5', 'revision 1 is now revision 3', true),
          rsRow(H2, '0', 'revision 2, kept', false),
        ],
      },
    ],
  },
  takeaways: [
    'A Deployment owns ReplicaSets, a ReplicaSet owns pods, and owner references record both links.',
    'A ReplicaSet keeps the pod count; the Deployment only sets each ReplicaSet’s count.',
    'Changing anything in spec.template creates a new ReplicaSet, named with the pod-template-hash; scaling does not.',
    'Old ReplicaSets stay at 0 pods as the revision history, 10 by default (spec.revisionHistoryLimit).',
    'kubectl rollout undo puts an old template back, and the matching old ReplicaSet scales up again.',
  ],
  further: [
    { label: 'Kubernetes: Deployments', href: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/' },
    { label: 'Kubernetes: ReplicaSet', href: 'https://kubernetes.io/docs/concepts/workloads/controllers/replicaset/' },
    {
      label: 'Kubernetes: owners and dependents',
      href: 'https://kubernetes.io/docs/concepts/overview/working-with-objects/owners-dependents/',
    },
    {
      label: 'Deployment controller source (pkg/controller/deployment)',
      href: 'https://github.com/kubernetes/kubernetes/tree/master/pkg/controller/deployment',
    },
  ],
};

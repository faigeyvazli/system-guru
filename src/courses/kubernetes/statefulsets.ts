import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: two floors. The back floor has one place per ordinal (web-0, web-1, web-2); a pod stands on its own
 * ordinal's tile, labelled with its nginx-slim image tag (0.21, later 0.24). The front floor holds each pod's
 * PersistentVolumeClaim (www-web-0 … www-web-2) on the same column. The headless Service `nginx` is a pillar behind the
 * pods. A pod that is replaced gets a new block id (s1 → s1b …), because it is a new pod object with the same name;
 * a claim keeps its id (c0, c1, c2) for the whole lesson because it is the same object throughout.
 */

const CY = 3;
const OLD = '0.21';
const NEW = '0.24';

type S = 'up' | 'starting' | 'ending';
const KIND: Record<S, Block['kind']> = { up: K.pod, starting: K.pending, ending: K.ending };

/** A pod of the StatefulSet on the tile of its ordinal. */
const pod = (id: string, ordinal: number, s: S = 'up', tag = OLD, focus = false): Block =>
  tup(id, ordinal + 1, KIND[s], tag, { focus });
/** The PersistentVolumeClaim www-web-<ordinal>. */
const claim = (ordinal: number, focus = false): Block =>
  tup(`c${ordinal}`, ordinal + 1, K.data, 'www', { y0: CY, focus });
const svc = (focus = false) => pillar('svc', 1.0, -2.0, 'svc nginx', { kind: K.object, h: 1.2, focus });
const dns = (to: string): Link => ({ id: `dns-${to}`, from: 'svc', to, kind: 'points' });

const podRow = (
  ordinal: number,
  status: string,
  image: string,
  state: InspectorRow['state'],
  label: string,
): InspectorRow => row([`web-${ordinal}`, `web-${ordinal}.nginx`, `www-web-${ordinal}`, image, status], state, label);
const up = (o: number, image = OLD) => podRow(o, 'Running, ready', image, 'live', 'ready');
const starting = (o: number, image = OLD) => podRow(o, 'starting', image, 'new', 'starting');
const noPod = (o: number) => row([`web-${o}`, '—', `www-web-${o}`, '—', 'no pod; claim kept'], 'neutral', 'claim only');

export const lesson: Lesson = {
  slug: 'statefulsets',
  module: 'workloads',
  title: 'Pods that keep their names',
  summary:
    'Start a StatefulSet and watch pods appear one at a time as web-0, web-1, each with its own DNS name and its own disk, then delete, scale and update them and see the name and the disk survive. This is a StatefulSet’s stable identity.',
  minutes: 11,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['A Deployment is a stack of ReplicaSets', 'Replacing pods without downtime'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 3, rows: 1, label: 'pods', colLabels: ['web-0', 'web-1', 'web-2'] },
      { x: 0, y: CY, cols: 3, rows: 1, numbers: false, label: 'claims' },
    ],
    legend: legend(
      ['pod', 'ready'],
      ['pending', 'starting'],
      ['ending', 'terminating'],
      ['data', 'claim (disk)'],
      ['object', 'Service'],
    ),
    inspector: {
      title: 'Pods of web',
      hint: 'from <code>kubectl get pods,pvc</code>; image is the nginx-slim tag',
      columns: ['pod', 'DNS name', 'claim', 'image', 'status'],
    },
    steps: [
      {
        title: 'A StatefulSet starts with web-0',
        body: `<p>Apply the example from the Kubernetes docs: a Service named <code>nginx</code> and a <em>StatefulSet</em> named <code>web</code> with 2 replicas. A StatefulSet runs pods that each keep an identity: a fixed name, a DNS name and a disk.</p>
<p>Its pods are not named with a random suffix. They get an ordinal, a number from 0 up: <code>web-0</code>, then <code>web-1</code>. Right after the apply, only <code>web-0</code> exists. A claim for its disk, <code>www-web-0</code>, appears on the front row.</p>`,
        code: `kubectl apply -f https://k8s.io/examples/application/web/web.yaml
# service/nginx created
# statefulset.apps/web created
kubectl get pods -l app=nginx
# only web-0 is listed, not ready yet`,
        blocks: [pod('s0', 0, 'starting', OLD, true), claim(0)],
        rows: [starting(0)],
      },
      {
        title: 'web-1 waits for web-0',
        body: `<p>The default <em>pod management policy</em>, <code>OrderedReady</code>, creates pods one at a time in ordinal order. <code>web-1</code> is not created until <code>web-0</code> is Running and Ready. With 10 replicas, <code>web-9</code> waits for all nine before it.</p>
<p>The order suits apps where later members join earlier ones, such as a database replica that copies from the first pod. <code>podManagementPolicy: Parallel</code> drops the wait and starts every pod at once; the names and disks stay the same.</p>`,
        code: `kubectl get pods -l app=nginx -w
# web-0   1/1   Running             0   20s
# web-1   0/1   Pending             0   0s
# web-1   0/1   ContainerCreating   0   1s
# (ages are examples)`,
        blocks: [pod('s0', 0), pod('s1', 1, 'starting', OLD, true), claim(0), claim(1)],
        rows: [up(0), starting(1)],
      },
      {
        title: 'Each pod has a DNS name',
        body: `<p>The Service <code>nginx</code> has <code>clusterIP: None</code>, which makes it a <em>headless Service</em>: no virtual IP, just DNS records that point at the pods themselves. The StatefulSet names it in <code>serviceName</code>.</p>
<p>So each pod gets its own name in cluster DNS: <code>web-0.nginx.default.svc.cluster.local</code>, or <code>web-0.nginx</code> from the same namespace. Another pod can always reach <code>web-0</code> by that name, whatever its IP is today.</p>`,
        code: `kubectl run -it --rm dns-test --image=busybox:1.28 --restart=Never -- nslookup web-0.nginx
# Name:      web-0.nginx
# Address 1: 10.244.0.6   (the pod's IP, for example)`,
        blocks: [svc(true), pod('s0', 0), pod('s1', 1), claim(0), claim(1)],
        links: [dns('s0'), dns('s1')],
        rows: [up(0), up(1)],
      },
      {
        title: 'Each pod has its own claim',
        body: `<p>The StatefulSet's <em><code>volumeClaimTemplates</code></em> field is a template for a PersistentVolumeClaim, a request for a disk. The controller makes one claim per pod and names it after the template and the pod: <code>www-web-0</code>, <code>www-web-1</code>.</p>
<p>On kind, the default StorageClass <code>standard</code> creates a 1 GiB volume for each claim. Two pods of a Deployment would share one template and one claim; here each ordinal has its own disk.</p>`,
        code: `kubectl get pvc -l app=nginx
# NAME        STATUS   VOLUME     CAPACITY   ACCESS MODES   STORAGECLASS   ...
# www-web-0   Bound    pvc-3f2…   1Gi        RWO            standard       ...
# www-web-1   Bound    pvc-8a1…   1Gi        RWO            standard       ...`,
        blocks: [svc(), pod('s0', 0), pod('s1', 1), claim(0, true), claim(1, true)],
        rows: [up(0), up(1)],
      },
      {
        title: 'Deleted, then back as web-1',
        ask: {
          kind: 'choose',
          prompt: 'You delete the pod <code>web-1</code>. What does the StatefulSet controller create?',
          options: [
            'A pod <code>web-2</code> with a new claim',
            'A pod <code>web-1</code> with a new, empty claim',
            'A pod <code>web-1</code> on the claim <code>www-web-1</code>',
          ],
          answer: 2,
          explain:
            'The identity belongs to the ordinal, so the replacement takes the same name and mounts the same claim, with the files it held.',
        },
        body: `<p>Delete <code>web-1</code>. The StatefulSet controller sees one ordinal missing and creates a new pod with the same name, <code>web-1</code>, mounting the same claim, <code>www-web-1</code>. Files written to that disk are still there.</p>
<p>The new pod usually gets a new IP address, but the DNS name <code>web-1.nginx</code> now points at it. Clients that use the name find it again; the identity lives in the name and the claim, not in the pod object.</p>`,
        code: `kubectl delete pod web-1
kubectl get pod web-1 -o jsonpath='{.spec.volumes[?(@.name=="www")].persistentVolumeClaim.claimName}{"\\n"}'
# www-web-1`,
        blocks: [svc(), pod('s0', 0), pod('s1b', 1, 'starting', OLD, true), claim(0), claim(1, true)],
        links: [dns('s0'), dns('s1b')],
        rows: [up(0), starting(1)],
      },
      {
        title: 'Scaling down keeps the claim',
        body: `<p>Scale to 1 replica. Pods are removed from the highest ordinal down, so <code>web-1</code> goes, and with more replicas <code>web-2</code> would go before it. Each one must be fully gone before the next lower one stops.</p>
<p>The claim <code>www-web-1</code> stays, with its data. By default a StatefulSet never deletes its claims. <code>persistentVolumeClaimRetentionPolicy</code>, stable since Kubernetes 1.32, can set <code>whenScaled</code> or <code>whenDeleted</code> to <code>Delete</code>; both default to <code>Retain</code>.</p>`,
        code: `kubectl scale statefulset web --replicas=1
kubectl get pods,pvc -l app=nginx
# pod/web-0                         1/1   Running
# persistentvolumeclaim/www-web-0   Bound
# persistentvolumeclaim/www-web-1   Bound   no pod uses it now`,
        blocks: [svc(), pod('s0', 0), claim(0), claim(1, true)],
        links: [dns('s0')],
        rows: [up(0), noPod(1)],
      },
      {
        title: 'Scaling up finds the claim',
        body: `<p>Scale to 3. <code>web-1</code> comes back first and mounts the existing <code>www-web-1</code>, so it starts with the files it had. Only when <code>web-1</code> is Running and Ready does <code>web-2</code> start, with a new claim <code>www-web-2</code>.</p>
<p>This is the guarantee a database needs: member 1 is always the pod named <code>web-1</code>, reached at <code>web-1.nginx</code>, holding the disk of member 1. It never comes back with another member's data.</p>`,
        code: `kubectl scale statefulset web --replicas=3
kubectl get pvc -l app=nginx
# www-web-0   Bound   ...
# www-web-1   Bound   ...   the same claim as before
# www-web-2   Bound   ...   new`,
        blocks: [
          svc(),
          pod('s0', 0),
          pod('s1c', 1, 'up', OLD, true),
          pod('s2', 2, 'starting', OLD, true),
          claim(0),
          claim(1, true),
          claim(2),
        ],
        links: [dns('s0'), dns('s1c')],
        rows: [up(0), up(1), starting(2)],
      },
      {
        title: 'A partition updates the top',
        body: `<p>A StatefulSet has no ReplicaSets. Its rolling update deletes a pod and recreates it from the new template, one pod at a time. A <em>partition</em> limits that: only pods with an ordinal at or above it are updated.</p>
<p>Set the partition to 2, then change the image to 0.24. Only <code>web-2</code> is replaced. <code>web-0</code> and <code>web-1</code> keep 0.21, and even if deleted they come back on 0.21. That gives one canary pod.</p>`,
        code: `kubectl patch statefulset web -p '{"spec":{"updateStrategy":{"type":"RollingUpdate","rollingUpdate":{"partition":2}}}}'
kubectl set image statefulset/web nginx=registry.k8s.io/nginx-slim:0.24
kubectl get pods -l app=nginx -o custom-columns=NAME:.metadata.name,IMAGE:.spec.containers[0].image
# web-0   registry.k8s.io/nginx-slim:0.21
# web-1   registry.k8s.io/nginx-slim:0.21
# web-2   registry.k8s.io/nginx-slim:0.24`,
        blocks: [
          svc(),
          pod('s0', 0),
          pod('s1c', 1),
          pod('s2b', 2, 'up', NEW, true),
          claim(0),
          claim(1),
          claim(2, true),
        ],
        rows: [up(0), up(1), up(2, NEW)],
      },
      {
        title: 'Updates run from the top down',
        ask: {
          kind: 'choose',
          prompt: 'You lower the partition from 2 to 0. Which pod does the update replace next?',
          options: [
            '<code>web-0</code>, the lowest ordinal',
            '<code>web-1</code>, the highest still on 0.21',
            'Neither, until you delete them by hand',
          ],
          answer: 1,
          explain:
            'A rolling update goes from the highest ordinal to the lowest, one pod at a time, so <code>web-1</code> goes before <code>web-0</code>.',
        },
        body: `<p>Lower the partition to 0 and the update continues, in reverse ordinal order: <code>web-1</code> next, then <code>web-0</code>, the same order as scaling down. Each updated pod must be Running and Ready before the next lower one is deleted.</p>
<p>Here <code>web-1</code> runs 0.24 and <code>web-0</code> is terminating. Each pod keeps its name and its claim through the update. If a new pod never becomes ready, the update stops there and waits.</p>`,
        code: `kubectl patch statefulset web -p '{"spec":{"updateStrategy":{"rollingUpdate":{"partition":0}}}}'
kubectl get pods -l app=nginx -w
# web-0   1/1   Terminating   0   12m
# (web-1 and web-2 already run 0.24)`,
        blocks: [
          svc(),
          pod('s0', 0, 'ending', OLD, true),
          pod('s1d', 1, 'up', NEW, true),
          pod('s2b', 2, 'up', NEW),
          claim(0),
          claim(1),
          claim(2),
        ],
        rows: [podRow(0, 'terminating, then 0.24', OLD, 'expiring', 'replacing'), up(1, NEW), up(2, NEW)],
      },
    ],
  },
  takeaways: [
    'StatefulSet pods are named <name>-<ordinal> (web-0, web-1) and get the same name back when replaced.',
    'By default (OrderedReady) pods start in ordinal order, each waiting for the previous one to be Running and Ready, and stop in reverse order.',
    'A headless Service gives each pod a DNS name: web-0.nginx.<namespace>.svc.cluster.local.',
    'volumeClaimTemplates make one claim per pod (www-web-0); claims outlive pods and, by default, scale-downs and deletion.',
    'Rolling updates go from the highest ordinal down; a partition updates only ordinals at or above it.',
  ],
  further: [
    {
      label: 'Kubernetes: StatefulSets',
      href: 'https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/',
    },
    {
      label: 'Tutorial: StatefulSet basics',
      href: 'https://kubernetes.io/docs/tutorials/stateful-application/basic-stateful-set/',
    },
    {
      label: 'StatefulSet controller source (pkg/controller/statefulset)',
      href: 'https://github.com/kubernetes/kubernetes/tree/master/pkg/controller/statefulset',
    },
  ],
};

import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: at the back, the control plane, where the API server is one block. In the middle, the stream of changes to
 * pods, one tile per change, numbered by resource version (example numbers 501 to 506): each change is a flat event
 * block, ADD, MOD, DEL or MARK (a bookmark). In front, from step 7, a controller's informer cache (left) and its work
 * queue (right). The client stands right of the stream: kubectl first, then a controller.
 */

const CY = -3;
const FY = 3;
const QX = 4;
const RV = ['501', '502', '503', '504', '505', '506'];

const api = (focus = false): Block => ({ ...tup('api', 2, K.control, 'API server', { y0: CY, focus }), w: 1.72 });
const client = (who: 'kubectl' | 'controller', focus = false) =>
  pillar('client', 7.0, 0.6, who, { kind: who === 'kubectl' ? K.client : K.control, h: 1.4, focus });

type Ev = 'ADD' | 'MOD' | 'DEL' | 'MARK';
/** Event n (1–6) on tile n; expired events are drawn grey-red. */
const ev = (n: number, type: Ev, opts: { focus?: boolean; expired?: boolean } = {}): Block => ({
  ...tup(`e${n}`, n, opts.expired ? K.gone : K.address, type, { focus: opts.focus }),
  h: 0.08,
});
const cached = (id: string, tile: number, focus = false): Block =>
  tup(`c-${id}`, tile, K.object, id, { y0: FY, focus });
const queued = (id: string, tile: number, focus = false): Block =>
  tup(`q-${id}`, tile, K.pending, id, { y0: FY, x0: QX, focus });

const ask: Link = { id: 'ask', from: 'client', to: 'api', kind: 'points' };
const deliver = (n: number): Link => ({ id: `d-e${n}`, from: `e${n}`, to: 'client', kind: 'points' });

const evRow = (type: string, rv: string, what: string, state: InspectorRow['state'], pill?: string) =>
  row([type, rv, what], state, pill);

const STREAM: InspectorRow[] = [
  evRow('ADDED', '501', 'pod web created', 'redirect', 'event'),
  evRow('MODIFIED', '502', 'web bound to a node', 'redirect', 'event'),
  evRow('MODIFIED', '503', 'web Running', 'redirect', 'event'),
];

export const lesson: Lesson = {
  slug: 'watches',
  module: 'control-plane',
  title: 'Watching instead of asking again',
  summary:
    'Open one long request to the API server and see every change to pods arrive as an event, numbered so a client can resume, then see how controllers keep a local copy from it. These are watches, resource versions and informers.',
  minutes: 10,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['Every change goes through the API server', 'Controllers keep fixing the difference'],
  scene: {
    floors: [
      { x: 0, y: CY, cols: 3, rows: 1, numbers: false, label: 'control' },
      { x: 0, y: 0, cols: 6, rows: 1, label: 'pods', colLabels: RV },
      { x: 0, y: FY, cols: 3, rows: 1, numbers: false, label: 'cache' },
      { x: QX, y: FY, cols: 3, rows: 1, numbers: false, label: 'queue' },
    ],
    legend: legend(
      'client',
      ['control', 'component'],
      ['address', 'event'],
      ['gone', 'expired'],
      ['object', 'cached copy'],
      ['pending', 'key to handle'],
    ),
    inspector: {
      title: 'The watch on pods',
      hint: 'resource versions are examples',
      columns: ['event', 'resourceVersion', 'what changed'],
    },
    steps: [
      {
        title: 'Asking again does not scale',
        body: `<p>A client that wants to react to changes could <em>poll</em>: list all pods, wait a few seconds, list them again and compare. Every list returns every pod, whether or not anything changed, and a change between two lists waits for the next one.</p>
<p>The API server serves the scheduler, every kubelet, every controller and every kubectl at once. If all of them polled, most of its work would be resending objects that had not changed.</p>`,
        code: `kubectl get --raw /api/v1/pods | wc -c
# 48213   (bytes for every pod in the cluster, for example; again on every poll)`,
        blocks: [api(), client('kubectl', true)],
        links: [ask],
        rows: [evRow('GET /api/v1/pods', '—', 'every pod, every time', 'neutral', 'list')],
      },
      {
        title: 'One request that stays open',
        body: `<p>A <em>watch</em> is a request the API server keeps open. Instead of one answer it sends a new line each time something it covers changes, for as long as the connection lives. <code>kubectl get --watch</code> uses one.</p>
<p>Start it, then create a pod in a second terminal. Three lines arrive within seconds: created, given a node, running. Nobody asked a second time.</p>`,
        code: `kubectl get pods --watch
# NAME   READY   STATUS              RESTARTS   AGE
# web    0/1     Pending             0          0s
# web    0/1     ContainerCreating   0          0s
# web    1/1     Running             0          4s
kubectl run web --image=nginx   # in a second terminal`,
        blocks: [api(), client('kubectl', true), ev(1, 'ADD'), ev(2, 'MOD'), ev(3, 'MOD', { focus: true })],
        links: [ask, deliver(3)],
        rows: STREAM,
      },
      {
        title: 'Each change is an event',
        body: `<p>Under kubectl, a watch is an HTTP <code>GET</code> with <code>?watch=1</code>. The body never ends; each change arrives as one JSON document with a <code>type</code> and the whole new <code>object</code>. The types are <code>ADDED</code>, <code>MODIFIED</code> and <code>DELETED</code>, plus <code>BOOKMARK</code> and <code>ERROR</code>, below.</p>
<p>Without a starting point the watch first sends an <code>ADDED</code> event for every pod that already exists. Delete the pod and a <code>DELETED</code> event follows.</p>`,
        code: `kubectl proxy --port=8001 &
curl -sN 'http://127.0.0.1:8001/api/v1/namespaces/default/pods?watch=1'
# {"type":"ADDED","object":{"kind":"Pod","metadata":{"name":"web","resourceVersion":"503",...}}}
# {"type":"DELETED","object":{"kind":"Pod","metadata":{"name":"web",...}}}   (after kubectl delete pod web; shortened)`,
        blocks: [
          api(),
          client('kubectl'),
          ev(1, 'ADD'),
          ev(2, 'MOD'),
          ev(3, 'MOD'),
          ev(4, 'MOD'),
          ev(5, 'DEL', { focus: true }),
        ],
        links: [ask, deliver(5)],
        rows: [
          ...STREAM,
          evRow('MODIFIED', '504', 'web marked for deletion', 'redirect', 'event'),
          evRow('DELETED', '505', 'web removed', 'dead', 'event'),
        ],
      },
      {
        title: 'A number marks the place',
        ask: {
          kind: 'pick',
          prompt:
            'Every change gets a number, its resource version, shown under its tile. A client lists pods at 502, then watches from 502. Which event reaches it first?',
          answer: 'e3',
          explain:
            'A watch from an exact version sends only the changes after it, so the first event is version 503; the change at 502 is already in the list.',
        },
        body: `<p>Each write gives the object a new <em>resourceVersion</em>, and a list carries the version it was read at. Within one resource type the numbers only grow, and clients pass them back exactly as received.</p>
<p>That makes list-then-watch exact: list the pods, note the list's version, then watch from that version. The watch sends every change after it, so nothing falls in the gap between the two requests and nothing arrives twice.</p>`,
        code: `kubectl get --raw /api/v1/namespaces/default/pods | grep -o '"resourceVersion":"[0-9]*"' | head -1
# "resourceVersion":"502"   (the list's version, for example)
curl -sN 'http://127.0.0.1:8001/api/v1/namespaces/default/pods?watch=1&resourceVersion=502'
# events for versions after 502 only`,
        blocks: [
          api(),
          client('kubectl', true),
          ev(1, 'ADD'),
          ev(2, 'MOD', { focus: true }),
          ev(3, 'MOD'),
          ev(4, 'MOD'),
          ev(5, 'DEL'),
        ],
        links: [ask],
        rows: [
          evRow('list', '502', 'state up to 502', 'key', 'list'),
          evRow('MODIFIED', '503', 'first event of the watch', 'new', 'next'),
          evRow('MODIFIED', '504', 'web marked for deletion', 'redirect', 'event'),
          evRow('DELETED', '505', 'web removed', 'redirect', 'event'),
        ],
      },
      {
        title: 'Too old: 410 Gone',
        ask: {
          kind: 'choose',
          prompt:
            'A client asks to watch from <code>resourceVersion=1</code>, which the cluster no longer keeps. What does it get back?',
          options: ['Every change since version 1', 'Only the changes it still keeps', 'An error with code 410'],
          answer: 2,
          explain:
            "The server cannot serve versions it has compacted away, so it answers <code>410 Gone</code>; the client must list again and watch from the new list's version.",
        },
        body: `<p>The API server keeps only recent history. With etcd 3, a cluster keeps about the last 5 minutes of changes by default; older versions are compacted away. A watch that asks to start from one of them cannot be served.</p>
<p>The answer carries status code <code>410 Gone</code>. The client must drop what it knows, list again, and watch from the new list's version. A client that was disconnected for a long time pays for one full list.</p>`,
        code: `curl -sN 'http://127.0.0.1:8001/api/v1/namespaces/default/pods?watch=1&resourceVersion=1'
# {"type":"ERROR","object":{"kind":"Status","status":"Failure",
#  "message":"too old resource version: 1 (502)","reason":"Expired","code":410}}   (for example)`,
        blocks: [
          api(true),
          client('kubectl', true),
          ev(1, 'ADD', { expired: true }),
          ev(2, 'MOD', { expired: true }),
          ev(3, 'MOD'),
          ev(4, 'MOD'),
          ev(5, 'DEL'),
        ],
        links: [ask],
        rows: [
          evRow('ADDED', '501', 'compacted', 'dead', 'expired'),
          evRow('MODIFIED', '502', 'compacted', 'dead', 'expired'),
          evRow('ERROR', '—', 'resourceVersion=1 is too old: 410', 'warning', '410'),
        ],
      },
      {
        title: 'Bookmarks move the place',
        body: `<p>A client that watches a few quiet objects may hold an old version for a long time, even though the cluster kept changing. After a reconnect, that old version may already be gone.</p>
<p>With <code>allowWatchBookmarks=true</code> the server may send a <em>bookmark</em>: an event of type <code>BOOKMARK</code> that carries only a newer <code>resourceVersion</code>, meaning "you have every change up to here". The client can resume from it. The server decides when to send one; there is no promised interval.</p>`,
        code: `curl -sN 'http://127.0.0.1:8001/api/v1/namespaces/default/pods?watch=1&allowWatchBookmarks=true'
# {"type":"BOOKMARK","object":{"kind":"Pod","apiVersion":"v1","metadata":{"resourceVersion":"506"}}}   (for example)`,
        blocks: [
          api(),
          client('kubectl', true),
          ev(1, 'ADD', { expired: true }),
          ev(2, 'MOD', { expired: true }),
          ev(3, 'MOD'),
          ev(4, 'MOD'),
          ev(5, 'DEL'),
          ev(6, 'MARK', { focus: true }),
        ],
        links: [ask, deliver(6)],
        rows: [evRow('BOOKMARK', '506', 'nothing for you; resume from here', 'key', 'bookmark')],
      },
      {
        title: 'An informer keeps a copy',
        body: `<p>Controllers do not read the API server for every decision. They use an <em>informer</em>, from the Go client library <code>client-go</code>: it lists once, watches from the list's version, and applies every event to a cache in memory. On a <code>410</code> it lists again.</p>
<p>Reads then come from memory. <code>kube-controller-manager</code> shares one informer per resource type among all its controllers, so all the controllers in it that care about pods share one watch on pods.</p>`,
        code: `kubectl get --raw /metrics | grep 'apiserver_longrunning_requests{' | grep 'resource="pods"' | grep WATCH
# apiserver_longrunning_requests{...,resource="pods",scope="cluster",...,verb="WATCH",version="v1"} 6
#   (open watches on pods, for example)`,
        blocks: [
          api(),
          client('controller', true),
          ev(3, 'MOD'),
          ev(4, 'MOD'),
          ev(5, 'DEL'),
          ev(6, 'MARK'),
          cached('db', 1),
          cached('web', 2, true),
        ],
        links: [ask, deliver(6)],
        rows: [
          evRow('list, then watch', '506', 'the informer’s starting point', 'key', 'informer'),
          evRow('cache', '—', 'db, web: copies in memory', 'live', 'cache'),
        ],
      },
      {
        title: 'A queue of keys to fix',
        body: `<p>When an event arrives, the controller's handler does not act on it. It puts the object's key, such as <code>default/web</code>, in a <em>work queue</em>. Workers take keys off the queue, read the newest copy from the cache, and reconcile.</p>
<p>The same key queued twice is handled once, and never by two workers at the same time. A failed key goes back with a growing delay. This is why controllers are level-triggered: they act on the current object, not on the event.</p>`,
        code: `kubectl get --raw /metrics | grep '^workqueue_depth' | head -3
# workqueue_depth{name="..."} 0   (the API server's own queues, for example)`,
        blocks: [
          api(),
          client('controller', true),
          ev(3, 'MOD'),
          ev(4, 'MOD'),
          ev(5, 'DEL'),
          ev(6, 'MARK'),
          cached('db', 1),
          cached('web', 2),
          queued('web', 1, true),
        ],
        links: [ask, { id: 'enq', from: 'c-web', to: 'q-web', kind: 'points' }],
        rows: [
          evRow('handler', '—', 'pod web changed', 'redirect', 'event'),
          evRow('queue', '—', 'key default/web', 'new', 'queued'),
          evRow('worker', '—', 'reads web from the cache, reconciles', 'live', 'handled'),
        ],
      },
    ],
  },
  takeaways: [
    'A watch is one long HTTP request; the API server sends ADDED, MODIFIED and DELETED events as they happen, instead of clients polling.',
    'Every change has a resourceVersion; list, then watch from the list’s version, and no change is missed or repeated.',
    'History is short (about 5 minutes with etcd 3 by default); a watch from an older version gets 410 Gone and must list again. Bookmarks keep a quiet client’s version fresh.',
    'Controllers use informers: a list plus a watch feeding an in-memory cache, shared per resource type, and a work queue of keys.',
  ],
  further: [
    {
      label: 'Kubernetes API concepts: efficient detection of changes',
      href: 'https://kubernetes.io/docs/reference/using-api/api-concepts/#efficient-detection-of-changes',
    },
    {
      label: 'Resource versions',
      href: 'https://kubernetes.io/docs/reference/using-api/api-concepts/#resource-versions',
    },
    {
      label: 'Writing controllers (kubernetes/community)',
      href: 'https://github.com/kubernetes/community/blob/master/contributors/devel/sig-api-machinery/controllers.md',
    },
    { label: 'client-go tools/cache', href: 'https://pkg.go.dev/k8s.io/client-go/tools/cache' },
  ],
};

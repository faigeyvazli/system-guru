import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: the front floor holds the two ClusterIP Services traffic should reach, `web` (tile 3) and `api` (tile 5).
 * The back floor holds the objects that bring traffic in from outside: the LoadBalancer Service `web-lb` (tile 1),
 * the Ingress `shop` (tile 2), and the Gateway API objects HTTPRoute (4), Gateway (5) and GatewayClass (6). An object
 * nothing has acted on yet is pending; one a controller has programmed is an object block. Pillars: your laptop
 * left of the back floor, and cloud-provider-kind, the controller that plays the cloud in kind, behind it.
 * Addresses are examples.
 */

const SY = 3;
const you = (focus = false) => pillar('you', -1.5, 0.1, 'laptop', { kind: K.client, h: 1.2, focus });
const cpk = (focus = false) => pillar('cpk', 2.4, -1.9, 'cloud-provider-kind', { kind: K.control, h: 1.3, focus });

const svc = (id: 'web' | 'api', focus = false): Block => tup(id, id === 'web' ? 3 : 5, K.object, id, { y0: SY, focus });
const services = (focus: ('web' | 'api')[] = []) => [
  svc('web', focus.includes('web')),
  svc('api', focus.includes('api')),
];

type Obj = 'lb' | 'ing' | 'gwc' | 'gw' | 'rt';
const OBJ: Record<Obj, [number, string]> = {
  lb: [1, 'LB'],
  ing: [2, 'ing'],
  gwc: [6, 'gwc'],
  gw: [5, 'gw'],
  rt: [4, 'rt'],
};
const obj = (o: Obj, ready: boolean, focus = false): Block =>
  tup(o, OBJ[o][0], ready ? K.object : K.pending, OBJ[o][1], { focus });

const to = (from: string, target: string): Link => ({ id: `${from}-${target}`, from, to: target, kind: 'points' });

const svcRows = (): InspectorRow[] => [
  row(['web', 'Service, ClusterIP', '10.96.143.20', 'inside the cluster only'], 'key', 'service'),
  row(['api', 'Service, ClusterIP', '10.96.88.7', 'inside the cluster only'], 'key', 'service'),
];
const lbRow = (ready: boolean) =>
  ready
    ? row(['web-lb', 'Service, LoadBalancer', '172.18.0.5', 'a load balancer in front of web'], 'live', 'ready')
    : row(['web-lb', 'Service, LoadBalancer', '<pending>', 'nothing has made a load balancer'], 'new', 'pending');
const ingRow = row(['shop', 'Ingress', '172.18.0.6', '/web → web, /api → api'], 'live', 'ready');
const gwcRow = row(['cloud-provider-kind', 'GatewayClass', '—', 'names the controller'], 'live', 'accepted');
const gwRow = row(['shop', 'Gateway', '172.18.0.7', 'listens on port 80, HTTP'], 'live', 'programmed');

export const lesson: Lesson = {
  slug: 'ingress-gateway',
  module: 'networking',
  title: 'Traffic from outside the cluster',
  summary:
    'Bring requests from your laptop to two Services in a kind cluster three ways: a load balancer per Service, one Ingress with path rules, and a Gateway with routes. This is LoadBalancer, Ingress and the Gateway API, and the controllers that make each of them real.',
  minutes: 11,
  versions: 'Kubernetes 1.33 to 1.37, Gateway API 1.0 to 1.7',
  prerequisites: ['A stable address for pods that move', 'Controllers keep fixing the difference'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 6, rows: 1, numbers: false, label: 'ways in · objects' },
      { x: 0, y: SY, cols: 6, rows: 1, numbers: false, label: 'Services' },
    ],
    legend: legend(
      ['client', 'laptop'],
      'control',
      ['pending', 'waiting for a controller'],
      ['object', 'object in use'],
    ),
    inspector: {
      title: 'Objects and their addresses',
      hint: 'from <code>kubectl get service,ingress,gatewayclass,gateway</code>; addresses are examples',
      columns: ['name', 'kind', 'address', 'note'],
    },
    steps: [
      {
        title: 'Cluster IPs stop at the edge',
        body: `<p>The cluster has two Services, <code>web</code> and <code>api</code>, each with a cluster IP. Those addresses exist only in the rules kube-proxy writes on the nodes, so a request from your laptop to 10.96.143.20 goes nowhere.</p>
<p>A NodePort gets in, but the client must know a node's IP and a port above 30000, and that node may be drained tomorrow. Real traffic wants one stable public address with a normal port, and something that picks the right Service.</p>`,
        code: `kubectl create deployment api --image=nginx
kubectl expose deployment api --port=80
kubectl get services
# NAME   TYPE        CLUSTER-IP     EXTERNAL-IP   PORT(S)   AGE
# api    ClusterIP   10.96.88.7     <none>        80/TCP    5s
# web    ClusterIP   10.96.143.20   <none>        80/TCP    1h   (addresses are examples)`,
        blocks: [you(true), ...services(['web', 'api'])],
        rows: svcRows(),
      },
      {
        title: 'A LoadBalancer Service waits',
        body: `<p>Service type <em>LoadBalancer</em> asks for a load balancer outside the cluster that sends traffic to the Service's node ports. Kubernetes itself does not build one. A cloud controller, part of the cloud-controller-manager your provider runs, watches for these Services, creates the provider's load balancer and writes its address into the Service.</p>
<p>A kind cluster has no cloud, so nothing answers. The Service works inside the cluster, but its external IP stays <code>&lt;pending&gt;</code> for good.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'In this kind cluster, with no cloud, you create a Service of type <code>LoadBalancer</code>. What does its <code>EXTERNAL-IP</code> show?',
          options: [
            'A node’s IP, picked by kube-proxy',
            '<code>&lt;pending&gt;</code>, with nothing to fill it in',
            'The Service’s own cluster IP',
          ],
          answer: 1,
          explain:
            'Kubernetes does not build load balancers itself; a cloud controller creates one and writes its address into the Service’s status, and plain kind runs no such controller.',
        },
        code: `kubectl expose deployment web --name=web-lb --type=LoadBalancer --port=80
kubectl get service web-lb
# NAME     TYPE           CLUSTER-IP    EXTERNAL-IP   PORT(S)        AGE
# web-lb   LoadBalancer   10.96.31.90   <pending>     80:30412/TCP   1m`,
        blocks: [you(), obj('lb', false, true), ...services()],
        rows: [lbRow(false), ...svcRows()],
      },
      {
        title: 'A controller plays the cloud',
        body: `<p><code>cloud-provider-kind</code> is a program from the Kubernetes project that plays that cloud for kind. Run it on your machine next to the cluster. It sees <code>web-lb</code>, starts a load-balancer container on kind's Docker network, and writes that container's IP into the Service's <code>status.loadBalancer</code>.</p>
<p>Now the laptop reaches <code>web</code> at one address. In a real cloud each such Service gets its own load balancer, its own address and its own bill, so ten Services mean ten.</p>`,
        code: `cloud-provider-kind        # in a second terminal; on macOS it may need sudo
kubectl get service web-lb
# NAME     TYPE           CLUSTER-IP    EXTERNAL-IP   PORT(S)        AGE
# web-lb   LoadBalancer   10.96.31.90   172.18.0.5    80:30412/TCP   3m   (IP is an example)
curl -s 172.18.0.5 | grep title
# <title>Welcome to nginx!</title>`,
        blocks: [you(true), cpk(true), obj('lb', true, true), ...services(['web'])],
        links: [to('you', 'lb'), to('lb', 'web')],
        rows: [lbRow(true), ...svcRows()],
      },
      {
        title: 'One Ingress, many Services',
        body: `<p>An <em>Ingress</em> is an object with HTTP rules: requests for a host or path go to a given Service. One address can then serve <code>/web</code> from <code>web</code> and <code>/api</code> from <code>api</code>.</p>
<p>An Ingress is only data. An Ingress controller, a proxy plus a loop that watches Ingress objects, does the work, and nothing happens until one runs. Since version 0.9, <code>cloud-provider-kind</code> is also an Ingress controller, so <code>shop</code> gets an address.</p>`,
        code: `kubectl create ingress shop --rule="/web*=web:80" --rule="/api*=api:80"
kubectl get ingress shop
# NAME   CLASS    HOSTS   ADDRESS      PORTS   AGE
# shop   <none>   *       172.18.0.6   80      30s   (address is an example)`,
        blocks: [you(true), cpk(), obj('lb', true), obj('ing', true, true), ...services(['web', 'api'])],
        links: [to('you', 'ing'), to('ing', 'web'), to('ing', 'api')],
        rows: [ingRow, lbRow(true), ...svcRows()],
      },
      {
        title: 'The Ingress API is frozen',
        body: `<p>Ingress has been GA since Kubernetes 1.19 and the project has no plans to remove it, but it is frozen: no new fields will be added. It knows hosts, paths and TLS. Header matching, traffic splits or timeouts live in each controller's own annotations, which do not carry over to another controller.</p>
<p>A widely used controller, ingress-nginx, was retired in March 2026 after a notice in November 2025: no more releases or security fixes. The Kubernetes docs recommend the Gateway API instead.</p>`,
        code: `kubectl explain ingress.spec.rules.http.paths
# FIELDS:
#   backend    <IngressBackend> -required-
#   path       <string>
#   pathType   <string> -required-   (shortened)`,
        blocks: [you(), cpk(), obj('lb', true), obj('ing', true, true), ...services(['web', 'api'])],
        links: [to('ing', 'web'), to('ing', 'api')],
        rows: [ingRow, lbRow(true), ...svcRows()],
      },
      {
        title: 'Gateway API names the controller',
        body: `<p>The <em>Gateway API</em> is Ingress's successor: a set of custom resources, object types added to the API server, that you install apart from Kubernetes. Version 1.0 made its core GA in October 2023; 1.7 came out in October 2026.</p>
<p>It splits the job by role. A <code>GatewayClass</code>, usually set up by the platform team, names the controller that will run gateways. <code>cloud-provider-kind</code> installs the resources and a class with its own name.</p>`,
        code: `kubectl get crds | grep gateway.networking.k8s.io
# gatewayclasses.gateway.networking.k8s.io, gateways…, httproutes…, …
kubectl get gatewayclass
# NAME                  CONTROLLER                            ACCEPTED   AGE
# cloud-provider-kind   kind.sigs.k8s.io/gateway-controller   True       10m`,
        blocks: [you(), cpk(true), obj('lb', true), obj('ing', true), obj('gwc', true, true), ...services()],
        links: [to('cpk', 'gwc')],
        rows: [gwcRow, ingRow, lbRow(true)],
      },
      {
        title: 'A Gateway opens a listener',
        body: `<p>A <code>Gateway</code> asks its class's controller for one entry point: here a listener for HTTP on port 80. The controller starts a proxy and reports the address back in the Gateway's status, with <code>PROGRAMMED</code> set to <code>True</code>.</p>
<p>A Gateway alone sends nowhere: it accepts routes, by default only from its own namespace. That split lets a platform team own the Gateway and its address while each app team writes its own routes.</p>`,
        code: `kubectl apply -f - <<EOF
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata: {name: shop}
spec:
  gatewayClassName: cloud-provider-kind
  listeners: [{name: http, protocol: HTTP, port: 80}]
EOF
kubectl get gateway shop
# NAME   CLASS                 ADDRESS      PROGRAMMED   AGE
# shop   cloud-provider-kind   172.18.0.7   True         20s   (address is an example)`,
        blocks: [
          you(),
          cpk(),
          obj('lb', true),
          obj('ing', true),
          obj('gwc', true),
          obj('gw', true, true),
          ...services(),
        ],
        links: [to('gwc', 'gw')],
        rows: [gwRow, gwcRow, ingRow],
      },
      {
        title: 'An HTTPRoute picks the Service',
        body: `<p>An <code>HTTPRoute</code> attaches to a Gateway through <code>parentRefs</code> and holds the rules: <code>/api</code> goes to <code>api</code>, everything else to <code>web</code>. Matching on headers and splitting traffic by weight, say 90 to <code>web</code> and 10 to a new version, are standard fields, not annotations.</p>
<p>The Service, the EndpointSlices and kube-proxy from the earlier lessons still pick the pod. The Gateway API only decides how a request from outside reaches the right Service.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'You want 90% of requests to go to <code>web</code> and 10% to a new version. Where does that split go in the Gateway API?',
          options: [
            'An annotation on the Gateway',
            'A field of the GatewayClass',
            'A weight on each Service in a route',
          ],
          answer: 2,
          explain:
            'An HTTPRoute rule lists its Services in <code>backendRefs</code>, and each entry’s <code>weight</code> sets its share of requests, so the split needs no controller annotations.',
        },
        code: `kubectl apply -f - <<EOF
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata: {name: shop}
spec:
  parentRefs: [{name: shop}]
  rules:
  - matches: [{path: {type: PathPrefix, value: /api}}]
    backendRefs: [{name: api, port: 80}]
  - backendRefs: [{name: web, port: 80}]
EOF
curl -s 172.18.0.7/ | grep title
# <title>Welcome to nginx!</title>   (from web)`,
        blocks: [
          you(),
          cpk(),
          obj('lb', true),
          obj('ing', true),
          obj('gwc', true),
          obj('gw', true),
          obj('rt', true, true),
          ...services(['web', 'api']),
        ],
        links: [to('rt', 'web'), to('rt', 'api')],
        rows: [
          row(['shop', 'HTTPRoute', '—', '/api → api, else → web'], 'live', 'accepted'),
          gwRow,
          gwcRow,
          ...svcRows(),
        ],
      },
    ],
  },
  takeaways: [
    'A cluster IP is reachable only inside the cluster; NodePort, LoadBalancer, Ingress and Gateway bring traffic in.',
    'type: LoadBalancer needs a cloud controller; without one, as in plain kind, EXTERNAL-IP stays <pending>.',
    'An Ingress is only rules; an Ingress controller does the work. The Ingress API is GA but frozen.',
    'The Gateway API (GA core since v1.0, October 2023) splits the job: GatewayClass picks the controller, Gateway opens listeners, HTTPRoute holds the rules.',
    'Whichever way in, a Service and kube-proxy still pick the pod.',
  ],
  further: [
    {
      label: 'Kubernetes: Service type LoadBalancer',
      href: 'https://kubernetes.io/docs/concepts/services-networking/service/#loadbalancer',
    },
    { label: 'Kubernetes: Ingress', href: 'https://kubernetes.io/docs/concepts/services-networking/ingress/' },
    { label: 'Kubernetes: Gateway API', href: 'https://kubernetes.io/docs/concepts/services-networking/gateway/' },
    {
      label: 'Ingress NGINX retirement: what you need to know',
      href: 'https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/',
    },
  ],
};

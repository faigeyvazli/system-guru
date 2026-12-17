import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: the front floor holds the Service's pods, one per tile (1, 3, 5), labelled by the last two parts of their
 * IP (10.244.1.2 shows as 1.2). The back floor is the Service's EndpointSlice: one flat address block per pod, on the
 * same column as its pod. Pillars behind: the client pod `box`, the Service object `web`, kube-proxy and, at the end,
 * a client outside the cluster. Pod `b` (2.2) is deleted in step 7 and replaced by `d` (2.3) on the same column.
 * Pod `c` (1.3) fails its readiness probe in step 6. All names and addresses are examples.
 */

const PY = 3;
interface Pod {
  id: string;
  tile: number;
  ip: string;
  name: string;
  node: string;
}
const A: Pod = { id: 'a', tile: 1, ip: '1.2', name: 'web-…-x7k2p', node: 'kind-worker' };
const B: Pod = { id: 'b', tile: 3, ip: '2.2', name: 'web-…-m4q9d', node: 'kind-worker2' };
const C: Pod = { id: 'c', tile: 5, ip: '1.3', name: 'web-…-r2t6w', node: 'kind-worker' };
const D: Pod = { id: 'd', tile: 3, ip: '2.3', name: 'web-…-h8c3n', node: 'kind-worker2' };

const box = (focus = false) => pillar('box', -0.4, -1.9, 'box', { kind: K.client, h: 1.3, focus });
const svc = (focus = false) => pillar('svc', 1.8, -1.9, 'Service web', { kind: K.object, h: 1.3, focus });
const proxy = (focus = false) => pillar('proxy', 4.4, -1.9, 'kube-proxy', { kind: K.control, h: 1.3, focus });
const ext = (focus = false) => pillar('ext', -1.5, PY + 0.1, 'outside', { kind: K.client, h: 1.3, focus });

const pod = (p: Pod, ready = true, focus = false): Block =>
  tup(p.id, p.tile, ready ? K.pod : K.pending, p.ip, { y0: PY, focus });
/** The pod's entry in the EndpointSlice, a flat block on the same column. */
const ep = (p: Pod, ready = true, focus = false): Block => ({
  ...tup(`ep-${p.id}`, p.tile, ready ? K.address : K.pending, p.ip, { focus }),
  h: 0.08,
});

const toPod = (p: Pod): Link => ({ id: `m-${p.id}`, from: `ep-${p.id}`, to: p.id, kind: 'points' });
const link = (from: string, to: string): Link => ({ id: `${from}-${to}`, from, to, kind: 'points' });

const CIP = '10.96.143.20';
const svcRow = (detail: string, focus = false): InspectorRow =>
  row(['Service web', `${CIP}:80`, detail], focus ? 'new' : 'key', 'service');
const podRow = (p: Pod, inSlice: boolean, ready = true): InspectorRow =>
  row(
    [
      `pod ${p.name}`,
      `10.244.${p.ip}:80`,
      `on ${p.node}${inSlice ? (ready ? ', in the slice' : ', ready=false') : ''}`,
    ],
    ready ? 'live' : 'warning',
    ready ? 'ready' : 'not ready',
  );

export const lesson: Lesson = {
  slug: 'services',
  module: 'networking',
  title: 'A stable address for pods that move',
  summary:
    'Put three pods behind one virtual IP and watch the pieces that keep it working: a selector that finds the pods, a list of their addresses, and rules on every node that pick one pod per connection. This is a Service, its EndpointSlices and kube-proxy.',
  minutes: 11,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: [
    'Every pod gets its own IP',
    'A Deployment is a stack of ReplicaSets',
    'Ready is not the same as alive',
  ],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 6, rows: 1, numbers: false, label: 'EndpointSlice web-6xq2m' },
      { x: 0, y: PY, cols: 6, rows: 1, numbers: false, label: 'pods · app=web' },
    ],
    legend: legend(
      'client',
      ['object', 'Service'],
      ['control', 'kube-proxy'],
      ['address', 'endpoint'],
      ['pod', 'ready pod'],
      ['pending', 'not ready'],
    ),
    inspector: {
      title: 'Service web and its pods',
      hint: 'blocks show the last two parts of each pod IP (1.2 is 10.244.1.2); names and addresses are examples',
      columns: ['object', 'address', 'detail'],
    },
    steps: [
      {
        title: 'Pod addresses do not last',
        body: `<p>Run three copies of nginx with a Deployment, in the cluster from the last lesson. Each pod gets its own IP, and each IP lasts only as long as its pod. A rollout, a crash or a drained node replaces pods, and the replacements get new addresses.</p>
<p>A client such as the pod <code>box</code> cannot keep a list of pod IPs up to date by itself. It needs one address that stays put while the pods behind it come and go.</p>`,
        code: `kubectl create deployment web --image=nginx --replicas=3
kubectl get pods -l app=web -o wide
# NAME                  READY   STATUS    IP           NODE
# web-7c5b8d6f4-x7k2p   1/1     Running   10.244.1.2   kind-worker
# web-7c5b8d6f4-m4q9d   1/1     Running   10.244.2.2   kind-worker2
# web-7c5b8d6f4-r2t6w   1/1     Running   10.244.1.3   kind-worker
#   (columns shortened; names and IPs are examples)`,
        blocks: [box(true), pod(A), pod(B), pod(C)],
        rows: [podRow(A, false), podRow(B, false), podRow(C, false)],
      },
      {
        title: 'A Service gets a fixed IP',
        body: `<p>A <em>Service</em> is an API object that gives a set of pods one stable name and address. <code>kubectl expose</code> creates one named <code>web</code>. Its default type, ClusterIP, takes an address from the service range, 10.96.0.0/16 in kind, and keeps it for the Service's whole life.</p>
<p>That cluster IP is virtual: no interface on any node holds it. It works only because every node rewrites packets sent to it, as the next steps show.</p>`,
        code: `kubectl expose deployment web --port=80
kubectl get service web
# NAME   TYPE        CLUSTER-IP     EXTERNAL-IP   PORT(S)   AGE
# web    ClusterIP   10.96.143.20   <none>        80/TCP    3s   (IP is an example)`,
        blocks: [box(), svc(true), pod(A), pod(B), pod(C)],
        rows: [svcRow('type ClusterIP, selector app=web', true), podRow(A, false), podRow(B, false), podRow(C, false)],
      },
      {
        title: 'The selector finds the pods',
        body: `<p>The Service holds a label selector, <code>app=web</code>, copied from the Deployment. A controller in the control plane watches pods with that label and writes their addresses into an <em>EndpointSlice</em>, an object that lists one Service's endpoints: IP, port, node, and whether each one is ready.</p>
<p>One slice holds up to 100 endpoints by default, a controller-manager flag with a ceiling of 1000; a bigger Service gets several slices. The label <code>kubernetes.io/service-name</code> ties each slice to its Service.</p>`,
        code: `kubectl get endpointslices -l kubernetes.io/service-name=web
# NAME        ADDRESSTYPE   PORTS   ENDPOINTS                          AGE
# web-6xq2m   IPv4          80      10.244.1.2,10.244.2.2,10.244.1.3   5s   (for example)`,
        blocks: [box(), svc(true), pod(A), pod(B), pod(C), ep(A, true, true), ep(B, true, true), ep(C, true, true)],
        links: [toPod(A), toPod(B), toPod(C)],
        rows: [svcRow('selector app=web → 3 endpoints'), podRow(A, true), podRow(B, true), podRow(C, true)],
      },
      {
        title: 'kube-proxy writes the rules',
        body: `<p><em>kube-proxy</em> runs on every node as a DaemonSet. It watches Services and EndpointSlices and turns them into packet rules in the node's kernel, so each node knows what to do with traffic for 10.96.143.20.</p>
<p>It has modes. <code>iptables</code> is the default, and kind uses it. <code>nftables</code>, its successor, became GA in Kubernetes 1.33 and needs Linux 5.13 or later. <code>ipvs</code> is deprecated since 1.35. The docs say a future release will make <code>nftables</code> the default, so name the mode in your config.</p>`,
        code: `kubectl -n kube-system get daemonset kube-proxy
# NAME         DESIRED   CURRENT   READY   ...
# kube-proxy   3         3         3       ...   (one per node)
kubectl -n kube-system get configmap kube-proxy -o yaml | grep 'mode:'
#     mode: iptables`,
        blocks: [box(), svc(), proxy(true), pod(A), pod(B), pod(C), ep(A), ep(B), ep(C)],
        links: [link('proxy', 'ep-c')],
        rows: [svcRow('kube-proxy mode: iptables'), podRow(A, true), podRow(B, true), podRow(C, true)],
      },
      {
        title: 'Each connection picks a pod',
        body: `<p>In <code>iptables</code> mode a Service becomes a chain of rules. A packet to 10.96.143.20:80 jumps to the first endpoint with probability 1/3, else to the second with 1/2, else to the third. Each pod gets an equal share, picked at random.</p>
<p>The chosen rule rewrites the destination to that pod's IP, a <em>DNAT</em>, on the client's own node. Connection tracking keeps every later packet of that connection on the same pod. The pod still sees <code>box</code>'s real pod IP as the source.</p>`,
        code: `docker exec kind-worker iptables-save | grep 'default/web ->'
# -A KUBE-SVC-… -m comment --comment "default/web -> 10.244.1.2:80"
#    -m statistic --mode random --probability 0.33333333349 -j KUBE-SEP-…
# -A KUBE-SVC-… … "default/web -> 10.244.2.2:80" … --probability 0.50000000000 …
# -A KUBE-SVC-… … "default/web -> 10.244.1.3:80" -j KUBE-SEP-…   (shortened)`,
        blocks: [box(true), svc(), proxy(), pod(A, true, true), pod(B), pod(C), ep(A), ep(B), ep(C)],
        links: [link('box', 'ep-a'), toPod(A)],
        rows: [svcRow('this connection: 1 of 3, at random'), podRow(A, true), podRow(B, true), podRow(C, true)],
      },
      {
        title: 'Only ready pods get traffic',
        body: `<p>The pod at 10.244.1.3 fails its readiness probe, the check that says whether a container can take requests. The controller keeps it in the EndpointSlice but sets its <code>ready</code> condition to false. kube-proxy drops it from the rules, so new connections go only to the two ready pods.</p>
<p>The pod keeps running and keeps its IP. When its probe passes again, the slice flips the flag back and kube-proxy adds the pod to the rules again.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'The pod at 10.244.1.3 starts failing its readiness probe. What happens to its entry in the EndpointSlice?',
          options: [
            'It is deleted from the slice',
            'It stays, with <code>ready</code> false',
            'Nothing changes until the pod restarts',
          ],
          answer: 1,
          explain:
            'The controller keeps a not-ready pod in the slice with <code>ready</code> set to false, and kube-proxy leaves it out of the rules, so new connections go to the ready pods.',
        },
        code: `kubectl get endpointslices -l kubernetes.io/service-name=web \\
  -o jsonpath='{range .items[*].endpoints[*]}{.addresses[0]} ready={.conditions.ready}{"\\n"}{end}'
# 10.244.1.2 ready=true
# 10.244.2.2 ready=true
# 10.244.1.3 ready=false`,
        blocks: [box(), svc(), proxy(), pod(A), pod(B), pod(C, false, true), ep(A), ep(B), ep(C, false, true)],
        links: [toPod(A), toPod(B)],
        rows: [svcRow('2 of 3 endpoints ready'), podRow(A, true), podRow(B, true), podRow(C, true, false)],
      },
      {
        title: 'A pod moves, the IP stays',
        body: `<p>Delete the pod at 10.244.2.2. Its ReplicaSet starts a replacement, which gets a new address, 10.244.2.3. The controller swaps the endpoint in the slice, and kube-proxy on every node rewrites its rules as soon as it sees the change. Meanwhile 10.244.1.3 has passed its probe again.</p>
<p>The Service's address never changed. <code>box</code> still connects to 10.96.143.20 and lands on whichever pods exist now. It never learns that a pod was replaced.</p>`,
        ask: {
          kind: 'pick',
          prompt:
            'The pod at 10.244.2.2 is deleted and its ReplicaSet starts a replacement. Which block of the EndpointSlice is swapped for a new one?',
          answer: 'ep-b',
          explain:
            'The slice holds one entry per pod address, so the controller removes 2.2 and adds the replacement’s new address, 2.3, while the Service keeps its own address.',
        },
        code: `kubectl delete pod web-7c5b8d6f4-m4q9d
kubectl get endpointslices -l kubernetes.io/service-name=web
# web-6xq2m   IPv4   80   10.244.1.2,10.244.1.3,10.244.2.3   2m   (for example)
kubectl get service web
# web    ClusterIP   10.96.143.20   <none>   80/TCP   2m   (unchanged)`,
        blocks: [box(), svc(true), proxy(), pod(A), pod(D, true, true), pod(C), ep(A), ep(D, true, true), ep(C)],
        links: [toPod(D)],
        rows: [svcRow('same address, new endpoint'), podRow(A, true), podRow(D, true), podRow(C, true)],
      },
      {
        title: 'Sticky clients with sessionAffinity',
        body: `<p>By default every new connection picks again, so two requests from <code>box</code> can land on different pods. Set <em><code>sessionAffinity: ClientIP</code></em> and kube-proxy sends every connection from one client IP to the same pod.</p>
<p>The choice is forgotten after 10800 seconds (3 hours) without a new connection from that client, the default of <code>timeoutSeconds</code>. It keys on the source IP alone, so many clients behind one NAT address all share one pod.</p>`,
        code: `kubectl patch service web -p '{"spec":{"sessionAffinity":"ClientIP"}}'
kubectl get service web -o jsonpath='{.spec.sessionAffinityConfig.clientIP.timeoutSeconds}'
# 10800`,
        blocks: [box(true), svc(), proxy(), pod(A, true, true), pod(D), pod(C), ep(A), ep(D), ep(C)],
        links: [link('box', 'ep-a'), toPod(A)],
        rows: [
          svcRow('sessionAffinity ClientIP, 10800 s'),
          row(['pod box', '10.244.2.9', 'always sent to 10.244.1.2'], 'neutral', 'client'),
          podRow(A, true),
          podRow(D, true),
          podRow(C, true),
        ],
      },
      {
        title: 'A port on every node',
        body: `<p>A cluster IP works only inside the cluster. Type <em>NodePort</em> also opens one port on every node, picked from 30000–32767 by default. Traffic to any node's IP at that port goes through the same rules to a ready pod, wherever that pod runs.</p>
<p>A NodePort Service keeps its cluster IP too. The next lesson gives the Service a name that hides the IP; the one after brings outside traffic in through node ports and load balancers.</p>`,
        code: `kubectl patch service web -p '{"spec":{"type":"NodePort"}}'
kubectl get service web
# NAME   TYPE       CLUSTER-IP     EXTERNAL-IP   PORT(S)        AGE
# web    NodePort   10.96.143.20   <none>        80:31847/TCP   9m   (port is an example)
docker exec kind-control-plane curl -s 172.18.0.4:31847 | grep title
# <title>Welcome to nginx!</title>   (172.18.0.4 is kind-worker2, for example)`,
        blocks: [box(), svc(true), proxy(), ext(true), pod(A), pod(D), pod(C), ep(A), ep(D), ep(C)],
        links: [link('ext', 'a')],
        rows: [
          svcRow('type NodePort, port 31847 on every node', true),
          podRow(A, true),
          podRow(D, true),
          podRow(C, true),
        ],
      },
    ],
  },
  takeaways: [
    'A Service gives a changing set of pods one virtual IP from the service range, kept for the Service’s life.',
    'A controller lists the selected pods in EndpointSlices (up to 100 endpoints each by default), with a ready flag per endpoint.',
    'kube-proxy on every node turns Services and EndpointSlices into kernel rules; iptables is the default mode, nftables is GA since 1.33, ipvs is deprecated since 1.35.',
    'In iptables mode each new connection picks a ready pod at random; sessionAffinity: ClientIP pins a client IP for 3 hours by default.',
    'NodePort opens the same port (30000–32767 by default) on every node.',
  ],
  further: [
    { label: 'Kubernetes: Service', href: 'https://kubernetes.io/docs/concepts/services-networking/service/' },
    {
      label: 'Kubernetes: EndpointSlices',
      href: 'https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/',
    },
    {
      label: 'Kubernetes: virtual IPs and service proxies',
      href: 'https://kubernetes.io/docs/reference/networking/virtual-ips/',
    },
    {
      label: 'kube-proxy iptables proxier (source)',
      href: 'https://github.com/kubernetes/kubernetes/blob/master/pkg/proxy/iptables/proxier.go',
    },
  ],
};

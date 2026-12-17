import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: the two worker nodes of a kind cluster (control plane + two workers), one floor each. A floor is the node's
 * pod CIDR: tile n is the address 10.244.<node>.<n+1>, so a pod standing on a tile has that IP. The node itself is a
 * pillar left of its floor. `web` starts waiting off the end of kind-worker's row (no address yet), then lands on
 * .2; `box` lives on kind-worker2 at .2; the re-created `web` is a new pod (`web2`) on .3. All addresses are examples.
 */

const W2 = 3;
const octets = ['.2', '.3', '.4', '.5', '.6', '.7'];

const n1 = (focus = false) => pillar('n1', -1.5, 0.1, 'worker', { kind: K.node, h: 1.2, focus });
const n2 = (focus = false) => pillar('n2', -1.5, W2 + 0.1, 'worker2', { kind: K.node, h: 1.2, focus });
const nodes = (focus: (1 | 2)[] = []) => [n1(focus.includes(1)), n2(focus.includes(2))];

/** `web` before it has an address: waiting beside kind-worker's row. */
const webWaiting: Block = { id: 'web', x: 6.4, y: 0.14, kind: K.pending, label: 'web', focus: true };
const web = (focus = false) => tup('web', 1, K.pod, 'web', { focus });
const box = (focus = false) => tup('box', 1, K.pod, 'box', { y0: W2, focus });

const veth: Link = { id: 'veth-web', from: 'web', to: 'n1', kind: 'points' };
const route: Link = { id: 'route', from: 'n2', to: 'n1', kind: 'points' };
const call: Link = { id: 'call', from: 'box', to: 'web', kind: 'points' };

const nodeRow = (name: string, ip: string, cidr: string, focus = false): InspectorRow =>
  row([name, 'node', ip, `pod CIDR ${cidr}`], focus ? 'new' : 'neutral', 'node');
const workers = (focus = false) => [
  nodeRow('kind-worker', '172.18.0.3', '10.244.1.0/24', focus),
  nodeRow('kind-worker2', '172.18.0.4', '10.244.2.0/24', focus),
];
const podRow = (name: string, node: string, ip: string, note: string, state: InspectorRow['state'] = 'live') =>
  row([name, `pod on ${node}`, ip, note], state, state === 'new' ? 'pending' : 'running');

export const lesson: Lesson = {
  slug: 'pod-network',
  module: 'networking',
  title: 'Every pod gets its own IP',
  summary:
    'Start two pods on two nodes and follow how each one gets an address from its node’s range, a virtual cable into the node and a route to the other node, so one pod can call another without any address translation. This is the pod network, built by a CNI plugin.',
  minutes: 9,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['A container is a process with walls', 'What a pod adds to a container'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 6, rows: 1, label: 'kind-worker · 10.244.1.0/24', colLabels: octets },
      { x: 0, y: W2, cols: 6, rows: 1, label: 'kind-worker2 · 10.244.2.0/24', colLabels: octets },
    ],
    legend: legend('node', ['pending', 'no IP yet'], ['pod', 'pod with an IP']),
    inspector: {
      title: 'Nodes and pods',
      hint: 'from <code>kubectl get nodes</code> and <code>kubectl get pods -o wide</code>; addresses are examples',
      columns: ['name', 'what', 'address', 'note'],
    },
    steps: [
      {
        title: 'One network for every pod',
        body: `<p>Kubernetes sets one rule for the network, the <em>network model</em>: every pod gets its own IP address, unique across the whole cluster, and any pod can reach any other pod at that address, on the same node or another, with no address translation (NAT) on the way.</p>
<p>Kubernetes itself does not build this network; it leaves the job to a plugin. To watch one at work, create a kind cluster with a control-plane node and two workers. The stage shows the two workers.</p>`,
        code: `cat <<EOF | kind create cluster --config=-
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
- role: control-plane
- role: worker
- role: worker
EOF
kubectl get nodes -o custom-columns=NAME:.metadata.name,IP:.status.addresses[0].address
# kind-control-plane   172.18.0.2
# kind-worker          172.18.0.3
# kind-worker2         172.18.0.4   (addresses are examples)`,
        blocks: nodes([1, 2]),
        rows: [
          row(['kind-worker', 'node', '172.18.0.3', 'no pods yet'], 'neutral', 'node'),
          row(['kind-worker2', 'node', '172.18.0.4', 'no pods yet'], 'neutral', 'node'),
        ],
      },
      {
        title: 'Each node owns a range',
        body: `<p>The cluster has one pool of pod addresses, 10.244.0.0/16 in kind. The controller manager cuts it into one slice per node, a <em>pod CIDR</em>, and writes it into the node's <code>spec.podCIDR</code>. Each slice is a /24 by default, 256 addresses, and the size is a setting.</p>
<p>Every pod takes its IP from its own node's range. So two nodes never hand out the same address, and with /24 slices the first three numbers of a pod IP name its node. The numbers on each floor are the last part of an address.</p>`,
        code: `kubectl get nodes -o custom-columns=NAME:.metadata.name,POD_CIDR:.spec.podCIDR
# kind-control-plane   10.244.0.0/24
# kind-worker          10.244.1.0/24
# kind-worker2         10.244.2.0/24   (which worker gets which range can differ)`,
        blocks: nodes([1, 2]),
        rows: workers(true),
      },
      {
        title: 'A new pod has no address',
        body: `<p>Start a pod named <code>web</code> and pin it to <code>kind-worker</code>. The kubelet, the agent on each node, asks the container runtime for a <em>pod sandbox</em>: an empty pod with its own network namespace, the <code>net</code> wall from the first lesson.</p>
<p>That namespace starts with only a loopback interface. It has no <code>eth0</code>, no address and no route out. Until something wires it up, the pod waits beside the node with no place in its range.</p>`,
        code: `kubectl run web --image=nginx --overrides='{"spec":{"nodeName":"kind-worker"}}'
kubectl get pod web
# NAME   READY   STATUS              RESTARTS   AGE
# web    0/1     ContainerCreating   0          2s   (for a moment)`,
        blocks: [...nodes([1]), webWaiting],
        rows: [...workers(), podRow('web', 'kind-worker', '—', 'sandbox made, no eth0 yet', 'new')],
      },
      {
        title: 'The CNI plugin wires it',
        body: `<p>Next the runtime runs a <em>CNI plugin</em>, a program that follows the Container Network Interface spec: it receives the pod's network namespace and must give it a working interface and an address. kind installs its own network, kindnet, with its config in <code>/etc/cni/net.d</code> on every node.</p>
<p>kindnet chains standard plugins: <code>ptp</code> builds the interface, <code>host-local</code> picks the next free IP from the node's pod CIDR, and <code>portmap</code> handles host ports. <code>web</code> gets 10.244.1.2.</p>`,
        code: `docker exec kind-worker cat /etc/cni/net.d/10-kindnet.conflist
# ... "type": "ptp" ... "type": "host-local" ... "type": "portmap" ...
kubectl get pod web -o wide
# NAME   READY   STATUS    RESTARTS   AGE   IP           NODE
# web    1/1     Running   0          9s    10.244.1.2   kind-worker   (IP is an example)`,
        blocks: [...nodes(), web(true)],
        rows: [...workers(), podRow('web', 'kind-worker', '10.244.1.2', 'address from host-local')],
      },
      {
        title: 'A cable with two ends',
        body: `<p><code>ptp</code> creates a <em>veth pair</em>: two virtual interfaces joined like the ends of a cable, so a packet sent into one comes out of the other. One end moves into the pod's namespace and becomes <code>eth0</code>. The other end stays on the node with a name such as <code>veth3c1e8a2f</code>.</p>
<p>The plugin then adds a route on the node: traffic for 10.244.1.2 goes down that veth. That one line is how the node finds the pod.</p>`,
        code: `docker exec kind-worker ip route
# default via 172.18.0.1 dev eth0
# 10.244.0.0/24 via 172.18.0.2 dev eth0
# 10.244.1.2 dev veth3c1e8a2f scope host
# 10.244.2.0/24 via 172.18.0.4 dev eth0   (names and addresses are examples)`,
        blocks: [...nodes([1]), web(true)],
        links: [veth],
        rows: [...workers(), podRow('web', 'kind-worker', '10.244.1.2', 'eth0 ↔ veth3c1e8a2f on the node')],
      },
      {
        title: 'Routes to the other nodes',
        body: `<p>A pod on another node needs a path too. kindnet runs a daemon, <code>kindnetd</code>, on every node. It watches the node list and adds one route per other node: that node's pod CIDR goes via that node's IP. All kind nodes share one Docker network, so plain routes are enough.</p>
<p>Other plugins solve this differently: Flannel wraps packets in VXLAN, Calico can share routes over BGP, Cilium uses eBPF programs. The model stays the same. Now <code>box</code> starts on <code>kind-worker2</code> and gets 10.244.2.2.</p>`,
        code: `kubectl run box --image=busybox --overrides='{"spec":{"nodeName":"kind-worker2"}}' -- sleep 3600
docker exec kind-worker2 ip route | grep 10.244
# 10.244.0.0/24 via 172.18.0.2 dev eth0
# 10.244.1.0/24 via 172.18.0.3 dev eth0
# 10.244.2.2 dev veth71b0d4e9 scope host   (for example)`,
        blocks: [...nodes([2]), web(), box(true)],
        links: [route],
        rows: [
          ...workers(),
          podRow('web', 'kind-worker', '10.244.1.2', 'nginx on port 80'),
          podRow('box', 'kind-worker2', '10.244.2.2', 'route to 10.244.1.0/24 via 172.18.0.3'),
        ],
      },
      {
        title: 'Pod to pod, no NAT',
        body: `<p><code>box</code> fetches the nginx page from 10.244.1.2. The packet leaves through <code>box</code>'s <code>eth0</code>, takes the route on <code>kind-worker2</code> to <code>kind-worker</code>, and goes down <code>web</code>'s veth.</p>
<p>The nginx access log shows who connected: 10.244.2.2, <code>box</code>'s own address. Nothing rewrote it on the way. That is the "no NAT" part of the model: a pod sees the real address of the pod that called it, which network policies rely on later in this module.</p>`,
        ask: {
          kind: 'pick',
          prompt: '<code>box</code> fetches <code>http://10.244.1.2</code>. Which block on stage answers that request?',
          answer: 'web',
          explain:
            '10.244.1.2 is column .2 of kind-worker’s range, 10.244.1.0/24, where <code>web</code> stands; <code>box</code> holds 10.244.2.2 on kind-worker2.',
        },
        code: `kubectl exec box -- wget -qO- http://10.244.1.2
# <!DOCTYPE html> ... <title>Welcome to nginx!</title> ...
kubectl logs web --tail=1
# 10.244.2.2 - - [...] "GET / HTTP/1.1" 200 ... "Wget"   (for example)`,
        blocks: [...nodes(), web(true), box(true)],
        links: [call],
        rows: [
          ...workers(),
          podRow('web', 'kind-worker', '10.244.1.2', 'sees the caller as 10.244.2.2'),
          podRow('box', 'kind-worker2', '10.244.2.2', 'calls 10.244.1.2 directly'),
        ],
      },
      {
        title: 'A new pod, a new IP',
        body: `<p>Delete <code>web</code> and start it again. The new pod is a new sandbox with a new veth, and <code>host-local</code> hands out the next free address in the range, here 10.244.1.3. The old address goes back to the pool for some later pod.</p>
<p>So a pod IP is real and routable, but it lasts only as long as that one pod. Anything that stores it breaks the next time the pod is replaced. The next lesson gives a group of pods one address that stays.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'Delete <code>web</code> and run it again on <code>kind-worker</code>. Which address does the new pod get?',
          options: [
            '10.244.1.2 again, kept for the name <code>web</code>',
            'A free address from 10.244.2.0/24',
            'A free address from 10.244.1.0/24',
          ],
          answer: 2,
          explain:
            'The new pod is a new sandbox, so <code>host-local</code> hands it a free address from its own node’s range; nothing ties an IP to a pod’s name.',
        },
        code: `kubectl delete pod web
kubectl run web --image=nginx --overrides='{"spec":{"nodeName":"kind-worker"}}'
kubectl get pod web -o wide
# NAME   READY   STATUS    RESTARTS   AGE   IP           NODE
# web    1/1     Running   0          6s    10.244.1.3   kind-worker   (for example)`,
        blocks: [...nodes(), tup('web2', 2, K.pod, 'web', { focus: true }), box()],
        rows: [
          ...workers(),
          podRow('web', 'kind-worker', '10.244.1.3', 'a new pod, a new address'),
          podRow('box', 'kind-worker2', '10.244.2.2', 'still has the old address stored'),
        ],
      },
    ],
  },
  takeaways: [
    'The Kubernetes network model gives every pod its own cluster-wide IP and lets any pod reach any other without NAT.',
    'Kubernetes does not build the network itself; a CNI plugin, called by the container runtime, wires each pod.',
    'Each node gets its own pod CIDR (spec.podCIDR, a /24 by default), and its pods take their addresses from it.',
    'A veth pair joins the pod’s eth0 to the node, and routes (or an overlay) carry packets between nodes.',
    'A pod IP lasts only as long as the pod; a replacement pod gets a new one.',
  ],
  further: [
    {
      label: 'Kubernetes: Services, load balancing and networking (the network model)',
      href: 'https://kubernetes.io/docs/concepts/services-networking/',
    },
    {
      label: 'Kubernetes: network plugins',
      href: 'https://kubernetes.io/docs/concepts/extend-kubernetes/compute-storage-net/network-plugins/',
    },
    { label: 'CNI specification', href: 'https://github.com/containernetworking/cni/blob/main/SPEC.md' },
    { label: 'veth(4) — Linux manual page', href: 'https://man7.org/linux/man-pages/man4/veth.4.html' },
  ],
};

import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: three floors. At the back, the control plane, where the API server is one block (tiles 2 and 3). In the middle, the node
 * `kind-control-plane`: pod web's sandbox (the pause container) on tile 1, its container web on tile 2, and the
 * container runtime, containerd, across tiles 4 and 5. In front, the node's /etc/kubernetes/manifests folder, one
 * tile per static pod file. The kubelet stands right of the node. Arrows show who asks whom: the kubelet asks the API
 * server (watch, status, heartbeat) and the runtime (CRI calls); the runtime makes the sandbox and the container.
 */

const CY = -3;
const FY = 3;

const api = (focus = false): Block => ({
  ...tup('api', 2, K.control, 'API server', { y0: CY, focus }),
  w: 1.72,
});
const kubelet = (focus = false) => pillar('kubelet', 6.3, 0.6, 'kubelet', { kind: K.control, h: 1.4, focus });
const runtime = (focus = false): Block => ({ ...tup('cri', 4, K.other, 'containerd', { focus }), w: 1.72 });

type S = 'pending' | 'pod';
const sandbox = (s: S, focus = false): Block => ({ ...tup('pause', 1, K[s], 'pause', { focus }), w: 0.86, x: 0.07 });
const web = (s: S, focus = false): Block => tup('web', 2, K[s], 'web', { focus });

const FILES = ['etcd', 'api', 'kcm', 'sch'];
const files = (focus = false): Block[] => FILES.map((f, i) => tup(`f-${f}`, i + 1, K.data, f, { y0: FY, focus }));

const link = (id: string, from: string, to: string): Link => ({ id, from, to, kind: 'points' });

const call = (name: string, by: string, result: string, state: InspectorRow['state'], pill: string) =>
  row([name, by, result], state, pill);

const SO_FAR: InspectorRow[] = [
  call('watch pods on this node', 'kubelet → API server', 'web is bound here', 'live', 'done'),
  call('RunPodSandbox', 'kubelet → containerd', 'pause container, pod IP', 'live', 'done'),
  call('PullImage, CreateContainer, StartContainer', 'kubelet → containerd', 'container web running', 'live', 'done'),
];

export const lesson: Lesson = {
  slug: 'kubelet',
  module: 'control-plane',
  title: 'What runs on every node',
  summary:
    'Follow a pod after the scheduler names its node: the agent on that node sees it, asks the container runtime for a sandbox and a container, and reports back. This is the kubelet, the container runtime and the CRI.',
  minutes: 10,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['What a pod adds to a container', 'How a pod gets a node'],
  scene: {
    floors: [
      { x: 0, y: CY, cols: 3, rows: 1, numbers: false, label: 'control' },
      { x: 0, y: 0, cols: 5, rows: 1, numbers: false, label: 'node' },
      { x: 0, y: FY, cols: 4, rows: 1, numbers: false, label: 'manifests' },
    ],
    legend: legend(
      ['control', 'component'],
      ['other', 'container runtime'],
      ['pending', 'not started'],
      ['pod', 'running'],
      ['data', 'file on the node'],
    ),
    inspector: {
      title: 'What the kubelet does for pod web',
      hint: 'on the node <code>kind-control-plane</code>',
      columns: ['call', 'who asks whom', 'result'],
    },
    steps: [
      {
        title: 'An agent on every node',
        body: `<p>The <em>kubelet</em> is the Kubernetes agent on each node. It is a plain program started by the node's init system, systemd, not a pod. Every node runs one, control-plane nodes included, and it is the only part of Kubernetes that starts containers there.</p>
<p>In kind, each node is a Docker container with its own systemd inside, so the kubelet runs inside the container <code>kind-control-plane</code>. You can reach it with <code>docker exec</code>.</p>`,
        code: `docker exec kind-control-plane systemctl is-active kubelet
# active
docker exec kind-control-plane pgrep -a kubelet
# 245 /usr/bin/kubelet --bootstrap-kubeconfig=... --config=/var/lib/kubelet/config.yaml ...   (for example)`,
        blocks: [api(), kubelet(true)],
        rows: [],
      },
      {
        title: 'It watches for its pods',
        body: `<p>The kubelet keeps a watch open on the API server for pods whose <code>spec.nodeName</code> is its own node. When the scheduler binds <code>web</code> to <code>kind-control-plane</code>, the kubelet there gets the pod within moments. Kubelets on other nodes never see it.</p>
<p>The pod's <code>spec</code> is the kubelet's to-do list: which images, which containers, which volumes, which ports. Nothing runs yet.</p>`,
        code: `kubectl run web --image=nginx
kubectl get pods -A --field-selector spec.nodeName=kind-control-plane
# NAMESPACE     NAME                         READY   STATUS
# default       web                          0/1     ContainerCreating
# kube-system   etcd-kind-control-plane      1/1     Running   ...`,
        blocks: [api(), kubelet(true), web('pending', true)],
        links: [link('watch', 'kubelet', 'api')],
        rows: [call('watch pods on this node', 'kubelet → API server', 'web is bound here', 'new', 'now')],
      },
      {
        title: 'It asks the runtime',
        body: `<p>The kubelet does not create containers itself. It asks a <em>container runtime</em>, here containerd, through the Container Runtime Interface (CRI): a gRPC API on a Unix socket, <code>/run/containerd/containerd.sock</code> in kind. Since Kubernetes 1.26 the kubelet needs version <code>v1</code> of that API.</p>
<p>Any runtime that speaks CRI can sit here, containerd and CRI-O are the common two. <code>crictl</code> is a command-line client for the same API.</p>`,
        code: `docker exec kind-control-plane crictl version
# Version:  0.1.0
# RuntimeName:  containerd
# RuntimeVersion:  v2.1.4   (for example)
# RuntimeApiVersion:  v1`,
        blocks: [api(), kubelet(true), runtime(true), web('pending')],
        links: [link('cri', 'kubelet', 'cri')],
        rows: [
          SO_FAR[0],
          call('CRI over /run/containerd/containerd.sock', 'kubelet → containerd', 'connected', 'new', 'now'),
        ],
      },
      {
        title: 'First the pod sandbox',
        body: `<p>The first CRI call is <code>RunPodSandbox</code>. The runtime creates the <em>pod sandbox</em>: the shared namespaces of the pod, held open by the tiny <code>pause</code> container from the pods lesson. A CNI plugin then gives the sandbox's network namespace an IP address.</p>
<p>Every container of the pod will join this sandbox, which is why they share one IP and can reach each other on <code>localhost</code>.</p>`,
        code: `docker exec kind-control-plane crictl pods --name web
# POD ID          CREATED          STATE   NAME   NAMESPACE   ATTEMPT   RUNTIME
# 5d1c0e8f3a2b9   20 seconds ago   Ready   web    default     0         (default)   (for example)`,
        blocks: [api(), kubelet(), runtime(true), sandbox('pod', true), web('pending')],
        links: [link('sbx', 'cri', 'pause')],
        rows: [SO_FAR[0], { ...SO_FAR[1], state: 'new', label: 'now' }],
      },
      {
        title: 'Then each container',
        body: `<p>For each container the kubelet calls <code>PullImage</code> if the image is missing, then <code>CreateContainer</code> inside the sandbox, then <code>StartContainer</code>. Init containers go first, one at a time, each to completion; the app containers follow.</p>
<p>Now <code>nginx</code> is a process on the node, inside the pod's namespaces and cgroup. <code>crictl ps</code> lists it as a running container in the pod <code>web</code>.</p>`,
        code: `docker exec kind-control-plane crictl ps --name web
# CONTAINER       IMAGE           CREATED          STATE     NAME   ATTEMPT   POD ID   ...
# 9b7e2f1c4d8a0   0d2c1e3b4a5f6   15 seconds ago   Running   web    0         5d1c0e8f3a2b9   (for example)`,
        blocks: [api(), kubelet(), runtime(true), sandbox('pod'), web('pod', true)],
        links: [link('ctr', 'cri', 'web')],
        rows: [SO_FAR[0], SO_FAR[1], { ...SO_FAR[2], state: 'new', label: 'now' }],
      },
      {
        title: 'Status goes back up',
        ask: {
          kind: 'pick',
          prompt:
            'Container <code>web</code> is running. Which block reports that, so that <code>kubectl get pod</code> shows <code>Running</code>?',
          answer: 'kubelet',
          explain:
            "The kubelet compares what the runtime reports with the pods it should run and writes the pod's <code>status</code> through the API server; containerd never talks to the API server.",
        },
        body: `<p>The kubelet keeps comparing the pods it should run with what the runtime reports, and writes what it finds into each pod's <code>status</code> through the API server: the phase, the conditions, each container's state and restart count, and the pod IP.</p>
<p>It also runs the probes a pod defines and restarts containers that exit, as the pod's <code>restartPolicy</code> says; module 4 covers both. If the kubelet stops, the containers keep running, but nobody reports on them.</p>`,
        code: `kubectl get pod web -o jsonpath='{.status.phase} {.status.podIP}{"\\n"}'
# Running 10.244.0.5   (address is an example)`,
        blocks: [api(true), kubelet(true), runtime(), sandbox('pod'), web('pod')],
        links: [link('status', 'kubelet', 'api')],
        rows: [...SO_FAR, call('update pod status', 'kubelet → API server', 'phase Running, pod IP', 'new', 'now')],
      },
      {
        title: 'Pods from a folder',
        ask: {
          kind: 'choose',
          prompt: 'In kind, etcd and the API server run as pods. What starts them, before any API server is up?',
          options: [
            'systemd, as services on the node',
            'The kubelet, from files on the node',
            'The scheduler, onto the control-plane node',
          ],
          answer: 1,
          explain:
            'kubeadm, and so kind, writes them as static pod files in <code>/etc/kubernetes/manifests</code>, and the kubelet runs those itself, without any API server.',
        },
        body: `<p>The kubelet can also run <em>static pods</em>: pods it reads from files on the node, from the folder its <code>staticPodPath</code> setting names. kubeadm, and so kind, sets it to <code>/etc/kubernetes/manifests</code>, and the control plane itself lives there: etcd, the API server, the controller manager and the scheduler.</p>
<p>That is how the API server can start before any API server exists. The kubelet shows each static pod in the API as a <code>mirror pod</code> named after the node, which kubectl can see but not control.</p>`,
        code: `docker exec kind-control-plane ls /etc/kubernetes/manifests
# etcd.yaml  kube-apiserver.yaml  kube-controller-manager.yaml  kube-scheduler.yaml
kubectl -n kube-system get pods -o name | grep kind-control-plane
# pod/etcd-kind-control-plane   ...`,
        blocks: [api(), kubelet(true), runtime(), sandbox('pod'), web('pod'), ...files(true)],
        rows: [
          call('read /etc/kubernetes/manifests', 'kubelet → its own disk', '4 static pods', 'key', 'static'),
          call('create mirror pods', 'kubelet → API server', 'kube-apiserver-kind-control-plane …', 'live', 'done'),
        ],
      },
      {
        title: 'A heartbeat every 10 seconds',
        body: `<p>Each node has a <em>Lease</em> object of the same name in the namespace <code>kube-node-lease</code>. The kubelet renews it about every 10 seconds; that update is the node's heartbeat. Separately it posts the node's <code>status</code> when something changes, or every 5 minutes by default.</p>
<p>If the Lease stops being renewed for too long, the node controller marks the node's <code>Ready</code> condition <code>Unknown</code>, and later starts evicting its pods.</p>`,
        code: `kubectl -n kube-node-lease get lease kind-control-plane -o jsonpath='{.spec.renewTime}{"\\n"}'
# 2026-12-16T10:42:07.123456Z   (run it twice, 10 seconds apart)`,
        blocks: [api(true), kubelet(true), runtime(), sandbox('pod'), web('pod'), ...files()],
        links: [link('beat', 'kubelet', 'api')],
        rows: [
          call('renew Lease kind-control-plane', 'kubelet → API server', 'every 10 s, lease 40 s', 'new', 'heartbeat'),
          call('update node status', 'kubelet → API server', 'on change, or every 5 min', 'live', 'status'),
        ],
      },
    ],
  },
  takeaways: [
    'The kubelet is a program on every node that watches the API server for pods bound to that node.',
    'It never starts containers itself: it asks a container runtime such as containerd through the CRI, a gRPC API.',
    'A pod starts as a sandbox (the pause container holding its namespaces), then its containers, init containers first.',
    'The kubelet writes pod status and renews its node Lease about every 10 seconds; a node that stops renewing becomes Unknown.',
    'Static pods come from files in /etc/kubernetes/manifests; kubeadm and kind run the control plane that way.',
  ],
  further: [
    { label: 'Container Runtime Interface (CRI)', href: 'https://kubernetes.io/docs/concepts/architecture/cri/' },
    { label: 'Create static pods', href: 'https://kubernetes.io/docs/tasks/configure-pod-container/static-pod/' },
    { label: 'Nodes: heartbeats', href: 'https://kubernetes.io/docs/concepts/architecture/nodes/#node-heartbeats' },
    {
      label: 'Kubelet configuration (v1beta1)',
      href: 'https://kubernetes.io/docs/reference/config-api/kubelet-config.v1beta1/',
    },
  ],
};

import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, slot, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: two floors. The back floor is the pod `shop` on a kind node, one tile per container: the pause container
 * that holds the pod sandbox (tile 1), nginx as `web` (tile 3) and busybox as `side` (tile 5), drawn tall so their
 * names stand upright, one tile apart so the names do not crowd. The front floor holds what the containers share or
 * keep apart, one tile each: the net, uts and ipc namespaces (shared, held by pause), the emptyDir volume, then the
 * flat blocks last so no taller block covers them: the pod IP and the pid and mnt namespaces (one per container).
 * IPs, IDs and namespace numbers are examples.
 */

const SHARE_Y = 3;

type Ctr = 'pause' | 'web' | 'side';
const CTR_TILE = { pause: 1, web: 3, side: 5 } as const;
const ctr = (id: Ctr, opts: { focus?: boolean; kind?: Block['kind'] } = {}): Block => ({
  id,
  ...slot(CTR_TILE[id]),
  w: 0.72,
  d: 0.72,
  h: 1,
  kind: opts.kind ?? (id === 'pause' ? K.other : K.pod),
  label: id,
  focus: opts.focus ?? false,
});
const apps = (focus: Ctr[] = []) => (['web', 'side'] as const).map((c) => ctr(c, { focus: focus.includes(c) }));

type Part = 'net' | 'ip' | 'uts' | 'ipc' | 'pid' | 'mnt' | 'vol';
const PART_TILE: Record<Part, number> = { net: 1, uts: 2, ipc: 3, vol: 4, ip: 5, pid: 6, mnt: 7 };
const PART_KIND: Record<Part, Block['kind']> = {
  net: K.object,
  ip: K.address,
  uts: K.object,
  ipc: K.object,
  pid: K.marker,
  mnt: K.marker,
  vol: K.data,
};
const PART_LABEL: Record<Part, string> = {
  net: 'net',
  ip: 'IP',
  uts: 'uts',
  ipc: 'ipc',
  pid: 'pid',
  mnt: 'mnt',
  vol: 'vol',
};
const parts = (shown: Part[], focus: Part[] = []): Block[] =>
  shown.map((p) => tup(`p-${p}`, PART_TILE[p], PART_KIND[p], PART_LABEL[p], { y0: SHARE_Y, focus: focus.includes(p) }));

const to = (from: string, target: string): Link => ({ id: `${from}-${target}`, from, to: target, kind: 'points' });

const NET: Part[] = ['net', 'ip'];
const SHARED: Part[] = ['net', 'ip', 'uts', 'ipc'];
const ALL: Part[] = ['net', 'ip', 'uts', 'ipc', 'pid', 'mnt'];

const r = (cells: [string, string, string], state: InspectorRow['state'], pill: string) => row(cells, state, pill);
const rows: Record<Part, InspectorRow> = {
  net: r(['net namespace', 'all containers', 'held by pause'], 'key', 'shared'),
  ip: r(['pod IP', 'all containers', '10.244.0.5'], 'redirect', 'one IP'),
  uts: r(['uts namespace', 'all containers', 'hostname: shop'], 'key', 'shared'),
  ipc: r(['ipc namespace', 'all containers', 'shared memory, queues'], 'key', 'shared'),
  pid: r(['pid namespace', 'one per container', 'each sees its own PID 1'], 'unused', 'own'),
  mnt: r(['mnt namespace', 'one per container', 'each sees its own image'], 'unused', 'own'),
  vol: r(['volume shared', 'web and side', 'emptyDir at /shared'], 'chunk', 'mounted'),
};
const rowsFor = (shown: Part[]) => shown.map((p) => rows[p]);

export const lesson: Lesson = {
  slug: 'pods',
  module: 'containers',
  title: 'What a pod adds to a container',
  summary:
    'Run two containers in one pod and find a third that holds them together: they share one IP, localhost, the hostname and a volume, but keep their own files and processes. This is the pod and its sandbox.',
  minutes: 10,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['A container is a process with walls'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 5, rows: 1, numbers: false, label: 'pod shop · containers' },
      { x: 0, y: SHARE_Y, cols: 7, rows: 1, numbers: false, label: 'shared or kept apart' },
    ],
    legend: legend(
      ['pod', 'container'],
      ['other', 'pause'],
      ['object', 'shared namespace'],
      ['marker', 'one per container'],
      ['address', 'pod IP'],
      ['data', 'volume'],
    ),
    inspector: {
      title: 'What the containers of shop share',
      hint: 'from <code>kubectl</code> and <code>crictl</code> on the kind node; addresses are examples',
      columns: ['part', 'used by', 'detail'],
    },
    steps: [
      {
        title: 'A pod runs two containers',
        body: `<p>A <em>pod</em> is the smallest thing Kubernetes runs: one or more containers that always land on the same node and start together. This one, <code>shop</code>, runs nginx as <code>web</code> and a busybox shell as <code>side</code>, and declares a volume that step 7 uses.</p>
<p>Every command here runs against a local kind cluster. <code>READY 2/2</code> means both containers run. Lesson 1 showed that each container is a process with its own namespaces. The pod decides which of those namespaces the two containers share.</p>`,
        code: `kubectl apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata: {name: shop}
spec:
  volumes: [{name: shared, emptyDir: {}}]
  containers:
  - {name: web, image: nginx:1.27, volumeMounts: [{name: shared, mountPath: /shared}]}
  - {name: side, image: busybox:1.36, command: [sleep, "3600"], volumeMounts: [{name: shared, mountPath: /shared}]}
EOF
kubectl get pod shop
# NAME   READY   STATUS    RESTARTS   AGE
# shop   2/2     Running   0          20s   (for example)`,
        blocks: apps(['web', 'side']),
        rows: [
          r(['web', 'nginx:1.27', 'running'], 'live', 'running'),
          r(['side', 'busybox:1.36', 'sleep 3600'], 'live', 'running'),
        ],
      },
      {
        title: 'A container you never asked for',
        body: `<p>Look on the node itself. The kind node is a Docker container, and inside it the container runtime, containerd, answers <code>crictl</code>. <code>crictl pods</code> lists one pod <em>sandbox</em>: the environment the runtime builds for a pod before any of its containers start.</p>
<p>containerd holds the sandbox with a tiny extra container from the <code>pause</code> image. Its process does almost nothing: it sleeps until it is stopped. <code>crictl ps</code> lists only <code>web</code> and <code>side</code>, both tagged with the sandbox's pod ID.</p>`,
        code: `docker exec kind-control-plane crictl pods --name shop
# one sandbox: shop, namespace default, state Ready
docker exec kind-control-plane crictl ps --name 'web|side'
# web and side, with the sandbox's POD ID
docker exec kind-control-plane crictl images | grep pause
# registry.k8s.io/pause   (the tag depends on the version)`,
        blocks: [ctr('pause', { focus: true }), ...apps()],
        rows: [
          r(['pause', 'registry.k8s.io/pause', 'holds the sandbox'], 'neutral', 'sandbox'),
          r(['web', 'nginx:1.27', 'running'], 'live', 'running'),
          r(['side', 'busybox:1.36', 'sleep 3600'], 'live', 'running'),
        ],
      },
      {
        title: 'The sandbox owns the network',
        body: `<p>The order matters. The kubelet first asks the runtime for the sandbox, so the pause container starts with a new network namespace, and the runtime calls the cluster's network plugin to give it an interface and an IP address. Only then do <code>web</code> and <code>side</code> start, and each joins the namespace pause already holds.</p>
<p>So a pod has one IP, here 10.244.0.5 (one per address family on a dual-stack cluster), and every container in it sees the same <code>eth0</code>. Other pods reach any of its containers at that one address.</p>`,
        code: `kubectl get pod shop -o jsonpath='{.status.podIP}{"\\n"}'
# 10.244.0.5   (for example)
kubectl exec shop -c side -- ip addr show eth0
# inet 10.244.0.5/…   (the same address)`,
        blocks: [ctr('pause', { focus: true }), ...apps(), ...parts(NET, ['net', 'ip'])],
        links: [to('pause', 'p-net')],
        rows: rowsFor(NET),
      },
      {
        title: 'Containers meet on localhost',
        ask: {
          kind: 'pick',
          prompt: '<code>side</code> connects to <code>localhost</code> port 80. Which container answers?',
          answer: 'web',
          explain:
            'All containers of a pod share one network namespace, so <code>localhost</code> port 80 is nginx in <code>web</code>; pause holds the namespace but listens on no port.',
        },
        body: `<p>Because both containers sit in one network namespace, they share one loopback interface and one set of ports. When <code>side</code> connects to <code>localhost</code> port 80, nginx in <code>web</code> answers, with no Service and no pod IP in between.</p>
<p>The flip side: two containers in a pod cannot both listen on the same port. If <code>side</code> also tried to bind port 80, it would fail with "address in use". Containers of one pod divide the ports between them.</p>`,
        code: `kubectl exec shop -c side -- wget -qO- localhost | grep title
# <title>Welcome to nginx!</title>`,
        blocks: [ctr('pause'), ...apps(['web', 'side']), ...parts(NET, ['net'])],
        rows: [...rowsFor(NET), r(['localhost:80', 'web listens, side calls', 'one port space'], 'live', 'served')],
      },
      {
        title: 'One hostname, shared memory',
        body: `<p>The sandbox holds two more namespaces that every container joins. The <code>uts</code> namespace holds the hostname, which Kubernetes sets to the pod's name, so both containers answer <code>shop</code>. The <code>ipc</code> namespace holds System V and POSIX shared memory, so two processes in the pod can share memory without a network call.</p>
<p>Each namespace has an ID number in <code>/proc/self/ns</code>. Both containers print the same numbers, which proves they share it.</p>`,
        code: `for c in web side; do kubectl exec shop -c $c -- readlink /proc/self/ns/uts /proc/self/ns/ipc; done
# uts:[4026532601]
# ipc:[4026532602]   (for example; the same two lines for both)
kubectl exec shop -c web -- cat /proc/sys/kernel/hostname
# shop`,
        blocks: [ctr('pause'), ...apps(), ...parts(SHARED, ['uts', 'ipc'])],
        rows: rowsFor(SHARED),
      },
      {
        title: 'Files stay separate',
        body: `<p>The <code>mnt</code> namespace is not shared. Each container gets its own mounts, with its own image as <code>/</code>, so <code>web</code> sees Debian and nginx while <code>side</code> sees busybox. Neither can open the other's files by path.</p>
<p>This is why one pod can mix images built on different bases. It also means a file one container writes to its own <code>/</code> stays in its own writable layer, out of reach of the other container.</p>`,
        code: `kubectl exec shop -c web -- ls /usr/share/nginx
# html
kubectl exec shop -c side -- ls /usr/share/nginx
# ls: /usr/share/nginx: No such file or directory`,
        blocks: [ctr('pause'), ...apps(['web', 'side']), ...parts(ALL, ['mnt'])],
        rows: rowsFor(ALL),
      },
      {
        title: 'A volume both can mount',
        body: `<p>To share files, a pod declares a volume and each container mounts it. This one is an <em>emptyDir</em>: an empty directory the kubelet creates on the node when the pod is assigned to it. Both containers mount it at <code>/shared</code>, so a file <code>side</code> writes, <code>web</code> can read at once.</p>
<p>An emptyDir lives as long as the pod. It survives a container restart, and the kubelet deletes it when the pod is removed from the node.</p>`,
        code: `kubectl exec shop -c side -- sh -c 'echo hello > /shared/note'
kubectl exec shop -c web -- cat /shared/note
# hello`,
        blocks: [ctr('pause'), ...apps(['web', 'side']), ...parts([...ALL, 'vol'], ['vol'])],
        rows: rowsFor([...ALL, 'vol']),
      },
      {
        title: 'Processes stay separate too',
        body: `<p>By default each container also gets its own <code>pid</code> namespace. In <code>side</code>, <code>ps</code> shows only <code>sleep</code> as PID 1 and <code>ps</code> itself, nothing from nginx.</p>
<p>Setting <code>shareProcessNamespace: true</code> in the pod spec gives all containers one PID namespace. Then pause is PID 1, every container sees the others' processes and can signal them with the right permission. It helps debugging tools, but each process's arguments and environment become readable to the other containers, guarded only by file permissions.</p>`,
        code: `kubectl exec shop -c side -- ps
# PID   USER     TIME  COMMAND
#     1 root      0:00 sleep 3600
#    13 root      0:00 ps   (PID for example)`,
        blocks: [ctr('pause'), ...apps(['side']), ...parts([...ALL, 'vol'], ['pid'])],
        rows: rowsFor([...ALL, 'vol']),
      },
      {
        title: 'A restart keeps the IP',
        ask: {
          kind: 'choose',
          prompt:
            'The <code>side</code> container stops and the kubelet starts a new one. What happens to the pod’s IP?',
          options: [
            'The new container gets a new IP',
            'The pod has no IP until <code>side</code> runs',
            'It stays the same as before',
          ],
          answer: 2,
          explain:
            'The IP belongs to the pod’s sandbox, held by pause, and a new <code>side</code> joins that same sandbox; only a new sandbox, as for a new pod, gets a new IP.',
        },
        body: `<p>Stop <code>side</code> on the node. The kubelet sees it exit and starts a new <code>side</code> container, because a pod's default restart policy is <code>Always</code>. The new container joins the same sandbox: same namespaces, same IP, same volume, with <code>/shared/note</code> still there.</p>
<p>The IP belongs to the sandbox, not to a container. It changes only when the pod itself is replaced, which is why other pods should find a pod through a Service rather than its address.</p>`,
        code: `docker exec kind-control-plane sh -c 'crictl stop $(crictl ps --name side -q)'
kubectl get pod shop -o wide
# RESTARTS 1, and the same IP as before`,
        blocks: [
          ctr('pause', { focus: true }),
          ctr('web'),
          ctr('side', { focus: true, kind: K.pending }),
          ...parts([...ALL, 'vol'], ['ip']),
        ],
        links: [to('pause', 'p-net')],
        rows: [r(['side', 'restart 1', 'new container, same sandbox'], 'new', 'starting'), rows.ip, rows.vol],
      },
    ],
  },
  takeaways: [
    'A pod is one or more containers that run on the same node and start together.',
    'The runtime builds a sandbox first, held by a pause container; it owns the pod’s network namespace and its one IP.',
    'Containers in a pod share net, uts and ipc namespaces: one IP, localhost, one port space, one hostname.',
    'They keep their own mnt and pid namespaces unless shareProcessNamespace is set; files are shared through volumes such as emptyDir.',
    'A container restart keeps the sandbox, so the IP stays; only a new pod gets a new IP.',
  ],
  further: [
    { label: 'Kubernetes: Pods', href: 'https://kubernetes.io/docs/concepts/workloads/pods/' },
    {
      label: 'Kubernetes: share process namespace between containers in a pod',
      href: 'https://kubernetes.io/docs/tasks/configure-pod-container/share-process-namespace/',
    },
    { label: 'Kubernetes: emptyDir volumes', href: 'https://kubernetes.io/docs/concepts/storage/volumes/#emptydir' },
    {
      label: 'CRI API: RunPodSandbox and NamespaceOption',
      href: 'https://github.com/kubernetes/cri-api/blob/master/pkg/apis/runtime/v1/api.proto',
    },
  ],
};

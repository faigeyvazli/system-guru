import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: a row of five broken pods at the back (y 0), one per tile: img (a bad image tag), cfg (a missing ConfigMap),
 * big (asks for more CPU than any node has), crsh (exits with an error) and oom (goes over its memory limit). Right of
 * it, a small floor holds the containers of a healthy pod `web`: its app container, then a debug container. In front
 * (y 3), the events row: each event block stands in the column of the pod it is about, with an arrow to it. Waiting
 * pods are amber, crashed ones red, running ones teal; events are stored data and sink out when they expire.
 */

const EV = 3;
const WEB_X = 6;

type P = 'img' | 'cfg' | 'big' | 'crsh' | 'oom';
const PODS: P[] = ['img', 'cfg', 'big', 'crsh', 'oom'];
const PKIND: Record<P, Block['kind']> = {
  img: K.pending,
  cfg: K.pending,
  big: K.pending,
  crsh: K.gone,
  oom: K.gone,
};

const pods = (focus: P[] = [], fixed: P[] = []): Block[] =>
  PODS.map((p, i) => tup(p, i + 1, fixed.includes(p) ? K.pod : PKIND[p], p, { focus: focus.includes(p) }));
const web = (debug: 'none' | 'start' | 'run' = 'none', focus = false): Block[] => [
  tup('app', 1, K.pod, 'web', { x0: WEB_X }),
  ...(debug === 'none' ? [] : [tup('dbg', 2, debug === 'start' ? K.pending : K.pod, 'dbg', { x0: WEB_X, focus })]),
];
const events = (shown: P[], focus: P[] = []): Block[] =>
  shown.map((p) => tup(`e-${p}`, PODS.indexOf(p) + 1, K.data, 'Warn', { y0: EV, focus: focus.includes(p) }));
const about = (shown: P[]): Link[] => shown.map((p) => ({ id: `a-${p}`, from: `e-${p}`, to: p, kind: 'points' }));

const STATUS: Record<P, string> = {
  img: 'ImagePullBackOff',
  cfg: 'CreateContainerConfigError',
  big: 'Pending',
  crsh: 'CrashLoopBackOff',
  oom: 'OOMKilled',
};
const status = (p: P, meaning: string, state: InspectorRow['state'] = 'warning'): InspectorRow =>
  row([p, STATUS[p], 'kubectl get pods', meaning], state, p === 'crsh' || p === 'oom' ? 'crashed' : 'waiting');
const event = (p: P, reason: string, from: string, text: string): InspectorRow =>
  row([`event → ${p}`, reason, from, text], 'chunk', 'Warning');

export const lesson: Lesson = {
  slug: 'debugging-pods',
  module: 'operations',
  title: 'Reading what went wrong',
  summary:
    'Five pods fail in five different ways. Read each one from the STATUS column, the events at the end of kubectl describe, the logs of the run before, and a debug container added to a running pod.',
  minutes: 11,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['Why a pod keeps restarting', 'How a pod gets a node', 'When a node runs out of memory'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 5, rows: 1, numbers: false, label: 'pods' },
      { x: WEB_X, y: 0, cols: 2, rows: 1, numbers: false, label: 'pod web' },
      { x: 0, y: EV, cols: 5, rows: 1, numbers: false, label: 'events · kept 1 h' },
    ],
    legend: legend(['pending', 'waiting'], ['gone', 'crashed'], ['pod', 'running'], ['data', 'event']),
    inspector: {
      title: 'What the cluster says',
      hint: 'from <code>kubectl get pods</code>, <code>describe</code> and <code>events</code>; messages shortened',
      columns: ['object', 'status or reason', 'from', 'meaning'],
    },
    steps: [
      {
        title: 'Start with the STATUS column',
        body: `<p>Five pods are broken, each in its own way, and one pod, <code>web</code>, runs fine. The commands in the next steps create each broken pod on a default kind cluster.</p>
<p><code>kubectl get pods</code> is the first look. Its STATUS column shows the pod's phase, or, when a container is stuck, the <em>reason</em> the kubelet gave: a short CamelCase word such as <code>ImagePullBackOff</code>. Each reason points to a different place to look next.</p>`,
        code: `kubectl get pods
# NAME   READY   STATUS                       RESTARTS
# big    0/1     Pending                      0
# cfg    0/1     CreateContainerConfigError   0
# crsh   0/1     CrashLoopBackOff             4
# img    0/1     ImagePullBackOff             0
# oom    0/1     OOMKilled                    3
# web    1/1     Running                      0     (restart counts are examples)`,
        blocks: [...pods(), ...web()],
        rows: [
          status('img', 'cannot get the image'),
          status('cfg', 'cannot build the container'),
          status('big', 'no node chosen yet'),
          status('crsh', 'starts, then exits'),
          status('oom', 'killed for memory'),
          row(['web', 'Running', 'kubectl get pods', 'healthy'], 'live', 'running'),
        ],
      },
      {
        title: 'Describe ends with events',
        body: `<p>An <em>event</em> is a small API object that records something that happened to another object: who reported it, a reason, a message, a count. <code>kubectl describe pod</code> prints the pod's events at the bottom.</p>
<p>For <code>img</code>, the kubelet reports that the pull failed because the tag does not exist (<code>ErrImagePull</code>). It then waits longer between tries, up to 5 minutes, and the status reads <code>ImagePullBackOff</code> while it waits. Check the image name and tag, and the registry credentials.</p>`,
        code: `kubectl run img --image=nginx:no-such-tag
kubectl describe pod img
# Events:
#   Type     Reason   From     Message
#   Warning  Failed   kubelet  Failed to pull image "nginx:no-such-tag": ... not found
#   Warning  Failed   kubelet  Error: ErrImagePull
#   Normal   BackOff  kubelet  Back-off pulling image "nginx:no-such-tag"
#   Warning  Failed   kubelet  Error: ImagePullBackOff        (columns shortened)`,
        blocks: [...pods(['img']), ...web(), ...events(['img'], ['img'])],
        links: about(['img']),
        rows: [
          status('img', 'waiting between pulls'),
          event('img', 'Failed', 'kubelet', 'Failed to pull image … not found'),
          row(['event → img', 'BackOff', 'kubelet', 'Back-off pulling image'], 'neutral', 'Normal'),
        ],
      },
      {
        title: 'Events for one object',
        body: `<p><em><code>kubectl events</code></em> lists events sorted by time, and <code>--for</code> keeps only those about one object. It is shorter than <code>describe</code> when you only want the story.</p>
<p>The <code>cfg</code> pod reads its settings from a ConfigMap named <code>app-config</code> that does not exist. The image pulled fine, but the kubelet cannot build the container's environment, so it never creates the container: <code>CreateContainerConfigError</code>. A missing Secret or a missing key gives the same reason.</p>`,
        code: `kubectl apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata: {name: cfg}
spec:
  containers: [{name: cfg, image: nginx, envFrom: [{configMapRef: {name: app-config}}]}]
EOF
kubectl events --for pod/cfg
# TYPE      REASON   OBJECT    MESSAGE
# Warning   Failed   Pod/cfg   Error: configmap "app-config" not found   (columns shortened)`,
        blocks: [...pods(['cfg']), ...web(), ...events(['img', 'cfg'], ['cfg'])],
        links: about(['cfg']),
        rows: [
          status('cfg', 'no container created'),
          event('cfg', 'Failed', 'kubelet', 'configmap "app-config" not found'),
        ],
      },
      {
        title: 'Pending means no node fits',
        body: `<p>A pod in <code>Pending</code> with no node has not reached any kubelet, so only the scheduler writes about it. Its event has the reason <code>FailedScheduling</code> and counts why each node was rejected.</p>
<p>The <code>big</code> pod requests 100 CPUs, more than the one kind node has, so the message says <code>Insufficient cpu</code>. Other common messages name an untolerated taint, an affinity rule or an unbound volume claim. The pod stays <code>Pending</code> until something changes, such as a new node joining.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'Next, the <code>big</code> pod asks for 100 CPUs and stays <code>Pending</code>. Which component reports the events about it?',
          options: ["The kind node's kubelet", 'The scheduler', 'The controller manager'],
          answer: 1,
          explain:
            'No node was chosen, so no kubelet has the pod yet; the scheduler records a <code>FailedScheduling</code> event that says why each node was rejected.',
        },
        code: `kubectl apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata: {name: big}
spec:
  containers: [{name: big, image: nginx, resources: {requests: {cpu: "100"}}}]
EOF
kubectl events --for pod/big
# Warning   FailedScheduling   Pod/big   0/1 nodes are available: 1 Insufficient cpu. ...`,
        blocks: [...pods(['big']), ...web(), ...events(['img', 'cfg', 'big'], ['big'])],
        links: about(['big']),
        rows: [
          status('big', 'no node has 100 CPUs free'),
          event('big', 'FailedScheduling', 'default-scheduler', '0/1 nodes are available: 1 Insufficient cpu'),
        ],
      },
      {
        title: 'Logs of the run before',
        body: `<p><code>crsh</code> starts, prints one line and exits with code 1. The kubelet restarts it, waits longer each time, and the status reads <code>CrashLoopBackOff</code> between tries. The event only says <code>Back-off restarting failed container</code>; the cause is in the program's own output.</p>
<p>Plain <code>kubectl logs</code> shows the container running now, which may have printed nothing yet. <em><code>--previous</code></em> shows the output of the last run that ended, usually where the error is.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            '<code>crsh</code> prints a line, exits with code 1 and is restarted again and again. Which command shows the line from the run that ended?',
          options: [
            '<code>kubectl describe pod crsh</code>',
            '<code>kubectl events --for pod/crsh</code>',
            '<code>kubectl logs crsh --previous</code>',
          ],
          answer: 2,
          explain:
            'Events and <code>describe</code> only report the restarts and the exit code; <code>--previous</code> prints what the container wrote in its last finished run.',
        },
        code: `kubectl run crsh --image=busybox -- sh -c 'echo starting; sleep 2; exit 1'
kubectl logs crsh --previous
# starting`,
        blocks: [...pods(['crsh']), ...web(), ...events(['img', 'cfg', 'big', 'crsh'], ['crsh'])],
        links: about(['crsh']),
        rows: [
          status('crsh', 'exit code 1, restarted'),
          event('crsh', 'BackOff', 'kubelet', 'Back-off restarting failed container'),
          row(['crsh, last run', 'starting', 'kubectl logs --previous', 'the program’s own output'], 'neutral', 'log'),
        ],
      },
      {
        title: 'OOMKilled lives in the status',
        body: `<p>The <code>oom</code> container has a 20 MiB memory limit and keeps allocating. The kernel kills it, and the kubelet records the end in the pod's status, not as an event: the last state is <code>Terminated</code> with the reason <em><code>OOMKilled</code></em> and exit code 137, which is 128 plus signal 9, <code>SIGKILL</code>.</p>
<p><code>describe</code> shows it under <code>Last State</code>. The restarts then add <code>BackOff</code> events like any crash. Raise the limit or find what grows.</p>`,
        code: `kubectl apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata: {name: oom}
spec:
  containers:
  - {name: oom, image: busybox, command: [sh, -c, "tail /dev/zero"], resources: {limits: {memory: 20Mi}}}
EOF
kubectl get pod oom -o jsonpath='{.status.containerStatuses[0].lastState.terminated.reason}'
# OOMKilled`,
        blocks: [...pods(['oom']), ...web(), ...events(['img', 'cfg', 'big', 'crsh', 'oom'], ['oom'])],
        links: about(['oom']),
        rows: [
          row(['oom', 'OOMKilled, exit 137', 'pod status', 'over its memory limit'], 'warning', 'crashed'),
          event('oom', 'BackOff', 'kubelet', 'Back-off restarting failed container'),
        ],
      },
      {
        title: 'A debug container joins',
        body: `<p>Many images have no shell or tools, so <code>kubectl exec</code> has nothing to run. <code>kubectl debug</code> adds an <em>ephemeral container</em> to a running pod: a temporary container with an image you choose, here busybox. Ephemeral containers are stable since Kubernetes 1.25.</p>
<p>With <code>--target=web</code>, it joins the process namespace of the <code>web</code> container, so <code>ps</code> shows nginx's processes. The pod is not restarted, and the debug container cannot be removed again; it ends when you leave its shell.</p>`,
        code: `kubectl run web --image=nginx
kubectl debug -it web --image=busybox --target=web
# / # ps
# PID   USER     TIME  COMMAND
#     1 root      0:00 nginx: master process nginx -g daemon off;
#    ...   (for example)`,
        blocks: [...pods(), ...web('run', true), ...events(['img', 'cfg', 'big', 'crsh', 'oom'])],
        links: [{ id: 'dbg-app', from: 'dbg', to: 'app', kind: 'points' }],
        rows: [
          row(['web · web', 'Running', 'pod status', 'the app container'], 'live', 'running'),
          row(['web · debugger-…', 'Running', 'kubectl debug', 'ephemeral, sees web’s processes'], 'new', 'debug'),
        ],
      },
      {
        title: 'Events are gone after an hour',
        body: `<p>Events are stored in etcd with a time to live. The API server deletes each event one hour after it was last written, set by its <code>--event-ttl</code> flag; kind keeps the default.</p>
<p>Create the missing ConfigMap and <code>cfg</code> starts. Its <code>Failed</code> events stop being repeated, and an hour later they are deleted, so <code>describe</code> no longer shows that it ever failed. Pods that keep failing keep refreshing theirs. To keep events longer, copy them out of the cluster as they arrive.</p>`,
        code: `kubectl create configmap app-config --from-literal=MODE=prod
docker exec kind-control-plane grep -e '--event-ttl' /etc/kubernetes/manifests/kube-apiserver.yaml
# no output: the default, 1h, applies`,
        blocks: [...pods([], ['cfg']), ...web('run'), ...events(['img', 'big', 'crsh', 'oom'])],

        rows: [
          row(['cfg', 'Running', 'kubectl get pods', 'ConfigMap exists now'], 'live', 'running'),
          row(['event → cfg', 'Failed', 'kubelet', 'deleted 1 h after its last update'], 'dead', 'expired'),
          event('img', 'BackOff', 'kubelet', 'still repeating, kept'),
        ],
      },
    ],
  },
  takeaways: [
    'Start at the STATUS column of kubectl get pods: the reason says where to look next.',
    'Events are API objects about other objects; kubectl describe prints them at the end, kubectl events --for lists them in time order.',
    'A Pending pod without a node has only scheduler events (FailedScheduling); waiting reasons like ImagePullBackOff and CreateContainerConfigError come from the kubelet.',
    'kubectl logs --previous shows the output of the last run that ended; OOMKilled with exit code 137 is in the container status, not in an event.',
    'The API server deletes events one hour after their last update by default (--event-ttl), so read or export them early.',
  ],
  further: [
    {
      label: 'Kubernetes: debug pods',
      href: 'https://kubernetes.io/docs/tasks/debug/debug-application/debug-pods/',
    },
    {
      label: 'Kubernetes: debug running pods (kubectl debug, ephemeral containers)',
      href: 'https://kubernetes.io/docs/tasks/debug/debug-application/debug-running-pod/',
    },
    {
      label: 'kube-apiserver reference: --event-ttl',
      href: 'https://kubernetes.io/docs/reference/command-line-tools-reference/kube-apiserver/',
    },
    {
      label: 'kubelet event reasons (pkg/kubelet/events/event.go)',
      href: 'https://github.com/kubernetes/kubernetes/blob/master/pkg/kubelet/events/event.go',
    },
  ],
};

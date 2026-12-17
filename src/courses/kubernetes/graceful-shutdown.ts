import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: two floors. The back floor is the Service's EndpointSlice, one flat address per pod, labelled with the last
 * part of the pod's IP (examples from kind's 10.244.0.0/16 range). The front floor holds the pods of the Deployment
 * `web` (nginx). Pod a is deleted; its ReplicaSet creates pod d on tile 4. Pillars: kube-proxy (it runs on every
 * node and routes Service traffic) left of the endpoints, the kubelet of pod a's node right of the pods. A `points`
 * link from kube-proxy to pod a means "this node still sends new connections to a".
 */

const EY = 0;
const PY = 3;

type Pod = 'a' | 'b' | 'c' | 'd';
/** Pod on stage: running and ready, starting, terminating, gone. */
type S = 'run' | 'start' | 'term' | 'gone';
const TILE: Record<Pod, number> = { a: 1, b: 2, c: 3, d: 4 };
const IP: Record<Pod, string> = { a: '.11', b: '.12', c: '.13', d: '.14' };
const PKIND = { run: K.pod, start: K.pending, term: K.ending, gone: K.gone } as const;

const pod = (p: Pod, s: S, focus = false): Block => tup(`p${p}`, TILE[p], PKIND[s], p, { y0: PY, focus });
/** An endpoint, drawn flat: the address colour while ready, grey while ready is false. */
const endpoint = (p: Pod, ready: boolean, focus = false): Block => ({
  ...tup(`e${p}`, TILE[p], ready ? K.address : K.other, IP[p], { y0: EY, focus }),
  h: 0.08,
});

const proxy = (focus = false) => pillar('proxy', -1.5, EY + 0.1, 'kube-proxy', { kind: K.control, h: 1.2, focus });
const kubelet = (focus = false) => pillar('kubelet', 5.2, PY + 0.4, 'kubelet', { kind: K.control, h: 1.2, focus });

const route: Link = { id: 'route-a', from: 'proxy', to: 'pa', kind: 'points' };

/** Pod a in state `a`, its endpoint (or none), pods b and c running, and pod d when it exists. */
const stage = (
  a: S,
  ea: boolean | null,
  d: S | null,
  focus: { a?: boolean; ea?: boolean; d?: boolean } = {},
): Block[] => [
  ...(a === 'gone' && ea === null ? [] : [pod('a', a, focus.a)]),
  ...(ea === null ? [] : [endpoint('a', ea, focus.ea)]),
  pod('b', 'run'),
  endpoint('b', true),
  pod('c', 'run'),
  endpoint('c', true),
  ...(d ? [pod('d', d, focus.d)] : []),
  ...(d && d !== 'start' ? [endpoint('d', true)] : d === 'start' ? [endpoint('d', false)] : []),
];

const A = (status: string, ep: string, note: string, state: InspectorRow['state'], label: string) =>
  row(['web-…a', status, ep, note], state, label);
const D = (status: string, ep: string, note: string, state: InspectorRow['state'], label: string) =>
  row(['web-…d', status, ep, note], state, label);
const others = row(['web-…b, c', 'Running', 'ready', 'serve every new request'], 'live', 'serving');

export const lesson: Lesson = {
  slug: 'graceful-shutdown',
  module: 'health',
  title: 'Leaving without dropping requests',
  summary:
    'Delete a pod that is serving traffic and follow what happens next: the Service forgets it, a hook runs, the process gets a signal, and after a deadline a hard kill. This is graceful termination with SIGTERM and a preStop hook.',
  minutes: 11,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['Replacing pods without downtime', 'Ready is not the same as alive', 'Why a pod keeps restarting'],
  scene: {
    floors: [
      { x: 0, y: EY, cols: 4, rows: 1, numbers: false, label: 'endpoints' },
      { x: 0, y: PY, cols: 4, rows: 1, numbers: false, label: 'pods of web' },
    ],
    legend: legend(
      ['pod', 'running'],
      ['pending', 'starting'],
      ['ending', 'terminating'],
      ['gone', 'gone'],
      ['address', 'endpoint'],
      ['other', 'endpoint off'],
    ),
    inspector: {
      title: 'Pod a on its way out',
      hint: 'from <code>kubectl get pods</code> and the EndpointSlice; names and IPs are examples',
      columns: ['pod', 'status', 'endpoint', 'what happens'],
    },
    steps: [
      {
        title: 'Deleting a pod starts a clock',
        body: `<p>Three nginx pods serve a Service. Delete pod a. The API server does not remove it yet: it stamps the pod with a deletion time and a <em>grace period</em>, the seconds the pod gets to stop on its own. The default is 30.</p>
<p><code>kubectl get pods</code> now shows a as <code>Terminating</code>. Its ReplicaSet no longer counts it, so it creates pod d at once. Everything that follows runs inside those 30 seconds.</p>`,
        code: `kubectl create deployment web --image=nginx --replicas=3 && kubectl expose deployment web --port=80
POD=$(kubectl get pods -l app=web -o name | head -n 1)
kubectl delete $POD --wait=false
kubectl get $POD -o jsonpath='{.metadata.deletionGracePeriodSeconds}'
# 30`,
        blocks: [proxy(), kubelet(), ...stage('term', true, 'start', { a: true, d: true })],
        rows: [
          A('Terminating', 'ready', 'deletion time set, 30 s on the clock', 'expiring', 'terminating'),
          D('Pending', '—', 'created to replace a', 'new', 'starting'),
          others,
        ],
      },
      {
        title: 'Two watchers react at once',
        ask: {
          kind: 'pick',
          prompt:
            'Pod a now has a deletion time. Which block on stage holds the flag the Service reads to stop picking pod a for new requests?',
          answer: 'ea',
          explain:
            'The EndpointSlice controller marks a’s endpoint <code>ready: false</code> as soon as the pod is terminating, while the kubelet starts shutting the pod down.',
        },
        body: `<p>Two parts of the cluster watch the pod and act on the change on their own. The kubelet on a's node starts shutting it down. The <em>EndpointSlice controller</em>, which keeps each Service's list of pod addresses, marks a's endpoint <code>ready: false</code> and <code>terminating: true</code>, so the Service stops picking it for new requests.</p>
<p>Nothing orders these two. The docs say they happen at the same time, and the shutdown does not wait for the endpoint change to reach anyone.</p>`,
        code: `kubectl get endpointslices -l kubernetes.io/service-name=web \\
  -o jsonpath='{range .items[*].endpoints[*]}{.targetRef.name} ready={.conditions.ready} terminating={.conditions.terminating}{"\\n"}{end}'
# web-…a ready=false terminating=true   (names are examples)`,
        blocks: [proxy(), kubelet(true), ...stage('term', false, 'start', { ea: true })],

        rows: [
          A('Terminating', 'ready: false', 'kubelet starts the shutdown', 'expiring', 'terminating'),
          D('Pending', 'ready: false', 'starting', 'new', 'starting'),
          others,
        ],
      },
      {
        title: 'Every node updates its routes',
        body: `<p>The EndpointSlice is only data. <em>kube-proxy</em>, a program on every node, watches it and rewrites that node's packet rules, which send connections for the Service's IP to one of its pods. Ingress controllers and cloud load balancers keep their own copies too.</p>
<p>Each one learns about the change a little later; how much later depends on the load on the API server and on the size of the cluster. Until a node has caught up, it still sends new connections to pod a.</p>`,
        code: `kubectl -n kube-system get pods -l k8s-app=kube-proxy -o wide
# one kube-proxy pod per node`,
        blocks: [proxy(true), kubelet(), ...stage('term', false, 'start', { a: true })],
        links: [route],
        rows: [
          A('Terminating', 'ready: false', 'some nodes still route here', 'warning', 'still routed'),
          D('Pending', 'ready: false', 'starting', 'new', 'starting'),
          others,
        ],
      },
      {
        title: 'The preStop hook runs first',
        body: `<p>Before it signals the app, the kubelet runs the container's <em>preStop hook</em>, if it has one: a command inside the container, an HTTP request to it, or a pause. The kubelet waits for the hook to finish, and only then sends the stop signal.</p>
<p>The hook's time comes out of the same grace period. A hook that hangs keeps the pod <code>Terminating</code> until the 30 seconds run out. This pod has no hook yet, so the kubelet goes straight to the signal.</p>`,
        code: `kubectl explain pod.spec.containers.lifecycle.preStop
# FIELDS: exec, httpGet, sleep, tcpSocket (deprecated)`,
        blocks: [proxy(), kubelet(true), ...stage('term', false, 'start', { a: true })],
        links: [route],
        rows: [
          A('Terminating', 'ready: false', 'no preStop hook: signal next', 'expiring', 'terminating'),
          D('Pending', 'ready: false', 'starting', 'new', 'starting'),
          others,
        ],
      },
      {
        title: 'The stop signal reaches PID 1',
        body: `<p>The container runtime now sends the <em>stop signal</em> to process 1 of each container. It is <code>SIGTERM</code> unless the image sets another with <code>STOPSIGNAL</code>. The nginx image sets <code>SIGQUIT</code>, which nginx treats as "finish open requests, then exit".</p>
<p>A well-behaved app stops accepting new connections, finishes the requests it holds and exits. Meanwhile pod d has started; it has no readiness probe, so its endpoint is ready at once and takes a's share of the traffic.</p>`,
        code: `docker pull -q nginx && docker image inspect nginx -f '{{.Config.StopSignal}}'
# SIGQUIT`,
        blocks: [proxy(), kubelet(true), ...stage('term', false, 'run', { a: true, d: true })],
        links: [route],
        rows: [
          A('Terminating', 'ready: false', 'got SIGQUIT, finishing requests', 'expiring', 'terminating'),
          D('Running', 'ready', 'serving', 'live', 'serving'),
          others,
        ],
      },
      {
        title: 'The race drops requests',
        body: `<p>nginx has few open requests, so it exits within a moment. But a node whose kube-proxy has not caught up still sends new connections to a's address, where nothing listens now. Those clients get <em>connection refused</em> or a timeout.</p>
<p>That is the race: the app stopped before every router stopped sending it traffic. It shows up as a few failed requests on every deploy, and it is easy to miss on a quiet test cluster.</p>`,
        code: `kubectl run load --image=busybox --restart=Never -- \\
  sh -c 'while true; do wget -q -O /dev/null -T 1 http://web || echo failed; done'
kubectl logs -f load   # delete a web pod meanwhile; "failed" can appear`,
        blocks: [proxy(true), kubelet(), ...stage('gone', false, 'run', { a: true })],
        links: [route],
        rows: [
          A('Terminating', 'ready: false', 'process gone, still routed here', 'dead', 'refused'),
          D('Running', 'ready', 'serving', 'live', 'serving'),
          others,
        ],
      },
      {
        title: 'A short sleep closes the gap',
        body: `<p>The usual fix is a preStop hook that waits a few seconds, so routers stop sending traffic before the app gets its signal. Kubernetes has a built-in <em>sleep action</em> for this, so the image needs no <code>sleep</code> binary. It was beta and on by default from 1.30 and became GA in 1.34.</p>
<p>The patch gives the hook to every new pod. On the stage, pod a now sleeps 5 seconds while routers drop it, then gets <code>SIGQUIT</code>. Pick the pause from how long your routers take to update.</p>`,
        code: `kubectl patch deployment web -p '{"spec":{"template":{"spec":{"containers":[{"name":"nginx",
  "lifecycle":{"preStop":{"sleep":{"seconds":5}}}}]}}}}'`,
        blocks: [proxy(), kubelet(true), ...stage('term', false, 'run', { a: true })],

        rows: [
          A('Terminating', 'ready: false', 'sleeping 5 s, no longer routed', 'expiring', 'sleeping'),
          D('Running', 'ready', 'serving', 'live', 'serving'),
          others,
        ],
      },
      {
        title: 'Thirty seconds, then SIGKILL',
        ask: {
          kind: 'choose',
          prompt:
            'Pod a sleeps 5 seconds in its preStop hook, then the app needs 40 seconds to finish its requests. The grace period is 30 seconds. When does <code>SIGKILL</code> come?',
          options: [
            '30 seconds after the shutdown began',
            'Never: the app exits on its own',
            '35 seconds: 30 more after the hook',
          ],
          answer: 0,
          explain:
            'The grace period counts from the start of the shutdown and includes the hook, so the app gets 25 seconds before <code>SIGKILL</code> at 30.',
        },
        body: `<p>The grace period covers the hook and the app's shutdown together. When it runs out, the runtime sends <code>SIGKILL</code> to every process still running, which none can catch, and the container ends with exit code 137. A hook still running at that point gets one extra 2 seconds.</p>
<p>Set <code>terminationGracePeriodSeconds</code> in the pod spec when shutdown needs longer. Once the containers are gone, the kubelet removes the pod from the API server, and its endpoint disappears.</p>`,
        code: `kubectl get deployment web -o jsonpath='{.spec.template.spec.terminationGracePeriodSeconds}'
# 30`,
        blocks: [proxy(), kubelet(), ...stage('gone', null, 'run')],
        rows: [
          A('—', '—', 'removed from the API', 'dead', 'gone'),
          D('Running', 'ready', 'serving', 'live', 'serving'),
          others,
        ],
      },
      {
        title: 'Shell form swallows SIGTERM',
        body: `<p>The signal reaches only process 1. An image whose <code>CMD</code> is a plain string, the shell form, runs <code>/bin/sh -c "…"</code>, so PID 1 can be a shell with the app as its child. The shell does not pass <code>SIGTERM</code> on, and Linux drops signals PID 1 has no handler for.</p>
<p>The app hears nothing, the pod waits the full 30 seconds, and <code>SIGKILL</code> ends it with 137. Use the exec form, <code>CMD ["app"]</code>, or <code>exec app</code> as a script's last line.</p>`,
        code: `kubectl exec deploy/web -- cat /proc/1/cmdline | tr '\\0' ' '
# nginx: master process nginx -g daemon off;   (nginx is PID 1)`,
        blocks: [proxy(), kubelet(), ...stage('gone', null, 'run', { d: true })],
        rows: [D('Running', 'ready', 'nginx is PID 1, gets the signal', 'live', 'serving'), others],
      },
    ],
  },
  takeaways: [
    'Deleting a pod sets a deletion time and a grace period (30 seconds by default); the pod shows Terminating.',
    'The kubelet’s shutdown and the endpoint change start together, and routers on every node learn about it a little later.',
    'The kubelet runs the preStop hook first, then sends the stop signal (SIGTERM unless the image sets STOPSIGNAL) to PID 1.',
    'A short preStop sleep (the built-in sleep action is GA since 1.34) keeps the app serving until routers stop sending traffic.',
    'When the grace period ends, SIGKILL stops what is left (exit code 137); a shell-form CMD as PID 1 never passes SIGTERM on.',
  ],
  further: [
    {
      label: 'Kubernetes: termination of pods',
      href: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-termination/',
    },
    {
      label: 'Container lifecycle hooks',
      href: 'https://kubernetes.io/docs/concepts/containers/container-lifecycle-hooks/',
    },
    {
      label: 'pid_namespaces(7): signals and the init process',
      href: 'https://man7.org/linux/man-pages/man7/pid_namespaces.7.html',
    },
    {
      label: 'Dockerfile reference: shell and exec form',
      href: 'https://docs.docker.com/reference/dockerfile/#shell-and-exec-form',
    },
  ],
};

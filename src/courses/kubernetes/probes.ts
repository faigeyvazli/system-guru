import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: two floors. The back floor is the Service's EndpointSlice, one flat address per pod, labelled with the last
 * part of the pod's IP (examples from kind's 10.244.0.0/16 pod range). The front floor holds the pods of the
 * Deployment `web` (nginx). Pods a, b, c have no probes; the patch in step 3 replaces them with d, e, f, which have a
 * readiness probe on / and a liveness probe on /50x.html. Pillars: the Service left of its endpoints, the kubelet
 * right of the pods, and in the last step a database the app depends on.
 */

const EY = 0;
const PY = 3;

type Pod = 'a' | 'b' | 'c' | 'd' | 'e' | 'f';
/** Pod state on stage: ready, starting or not ready, killed. */
type S = 'ready' | 'not' | 'killed';
const TILE: Record<Pod, number> = { a: 1, b: 2, c: 3, d: 1, e: 2, f: 3 };
const IP: Record<Pod, string> = { a: '.11', b: '.12', c: '.13', d: '.14', e: '.15', f: '.16' };
const PKIND = { ready: K.pod, not: K.pending, killed: K.gone } as const;

const pod = (p: Pod, s: S, focus = false): Block => tup(`p${p}`, TILE[p], PKIND[s], p, { y0: PY, focus });
/** An endpoint is drawn flat: the address colour while ready, grey while not. */
const endpoint = (p: Pod, s: S, focus = false): Block => ({
  ...tup(`e${p}`, TILE[p], s === 'ready' ? K.address : K.other, IP[p], { y0: EY, focus }),
  h: 0.08,
});

const svc = (focus = false) => pillar('svc', -1.5, EY + 0.1, 'Service', { kind: K.object, h: 1.2, focus });
const kubelet = (focus = false) => pillar('kubelet', 4.2, PY + 0.4, 'kubelet', { kind: K.control, h: 1.2, focus });
const db = (focus = false) => pillar('db', 2.6, -1.9, 'database', { kind: K.gone, h: 1.1, focus });

const set = (pods: [Pod, S][], focus: Pod[] = []): Block[] =>
  pods.flatMap(([p, s]) => [pod(p, s, focus.includes(p)), endpoint(p, s, focus.includes(p))]);

const probe = (p: Pod): Link => ({ id: `probe-${p}`, from: 'kubelet', to: `p${p}`, kind: 'points' });

const r = (p: Pod, s: S, restarts: string): InspectorRow =>
  row(
    [`web-…${p}`, s === 'ready' ? '1/1' : '0/1', restarts, s === 'ready' ? 'true' : 'false'],
    s === 'ready' ? 'live' : s === 'not' ? 'new' : 'dead',
    s === 'ready' ? 'ready' : s === 'not' ? 'not ready' : 'killed',
  );

const NEW: [Pod, S][] = [
  ['d', 'ready'],
  ['e', 'ready'],
  ['f', 'ready'],
];

export const lesson: Lesson = {
  slug: 'probes',
  module: 'health',
  title: 'Ready is not the same as alive',
  summary:
    'Give a Deployment two health checks, then break each one: a pod that fails one leaves the Service but keeps running, a pod that fails the other is restarted. These are readiness, liveness and startup probes.',
  minutes: 11,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['What runs on every node', 'Replacing pods without downtime'],
  scene: {
    floors: [
      { x: 0, y: EY, cols: 3, rows: 1, numbers: false, label: 'endpoints' },
      { x: 0, y: PY, cols: 3, rows: 1, numbers: false, label: 'pods of web' },
    ],
    legend: legend(
      ['pod', 'ready'],
      ['pending', 'not ready'],
      ['gone', 'killed'],
      ['address', 'endpoint'],
      ['other', 'endpoint off'],
    ),
    inspector: {
      title: 'Pods behind the Service',
      hint: 'from <code>kubectl get pods</code> and the EndpointSlice; names and IPs are examples',
      columns: ['pod', 'READY', 'RESTARTS', 'endpoint ready'],
    },
    steps: [
      {
        title: 'Running is not ready',
        body: `<p>Create a Deployment of three nginx pods and a Service in front of them. A pod is <em>ready</em> when the Service may send it requests. The Service keeps its list of pod addresses in an EndpointSlice, and each address carries a <code>ready</code> flag.</p>
<p>These containers have no health checks, so each one counts as ready the moment it starts. An app that needs 20 seconds to load its cache would get requests during those 20 seconds and fail them.</p>`,
        code: `kubectl create deployment web --image=nginx --replicas=3
kubectl expose deployment web --port=80
kubectl get endpointslices -l kubernetes.io/service-name=web \\
  -o jsonpath='{range .items[*].endpoints[*]}{.addresses[0]} {.conditions.ready}{"\\n"}{end}'
# 10.244.0.11 true   (addresses are examples)`,
        blocks: [
          svc(true),
          kubelet(),
          ...set([
            ['a', 'ready'],
            ['b', 'ready'],
            ['c', 'ready'],
          ]),
        ],
        rows: [r('a', 'ready', '0'), r('b', 'ready', '0'), r('c', 'ready', '0')],
      },
      {
        title: 'The kubelet runs the checks',
        ask: {
          kind: 'pick',
          prompt: 'You add health checks to these pods. Which block on stage will send the checks to them?',
          answer: 'kubelet',
          explain:
            'The kubelet on each pod’s node runs the probes; the Service sends none and only follows the <code>ready</code> flag of each endpoint.',
        },
        body: `<p>A <em>probe</em> is a small check that the kubelet on the pod's node runs against one container, again and again. It can send an HTTP GET (any status from 200 to 399 passes), open a TCP connection, run a command inside the container (exit code 0 passes), or call the gRPC health service.</p>
<p>Nothing outside the node takes part. The kubelet turns the results into the container's status, and the rest of the cluster reacts to that status through the API server.</p>`,
        code: `kubectl explain pod.spec.containers.readinessProbe
# FIELDS: exec, failureThreshold, grpc, httpGet, initialDelaySeconds,
#   periodSeconds, successThreshold, tcpSocket, timeoutSeconds, ...`,
        blocks: [
          svc(),
          kubelet(true),
          ...set([
            ['a', 'ready'],
            ['b', 'ready'],
            ['c', 'ready'],
          ]),
        ],
        links: [probe('a'), probe('b'), probe('c')],
        rows: [r('a', 'ready', '0'), r('b', 'ready', '0'), r('c', 'ready', '0')],
      },
      {
        title: 'Two probes, two questions',
        body: `<p>Add two probes. The <em>readiness probe</em> asks "may this pod get traffic now?" and here fetches <code>/</code>. The liveness probe asks "is this process still working?" and fetches <code>/50x.html</code>, a page the nginx image ships.</p>
<p>Changing the pod template rolls out new pods d, e and f. Each new pod counts as not ready until its readiness probe first passes, and the rollout waits for that before it removes an old pod.</p>`,
        code: `kubectl patch deployment web -p '{"spec":{"template":{"spec":{"containers":[{"name":"nginx",
  "readinessProbe":{"httpGet":{"path":"/","port":80}},
  "livenessProbe":{"httpGet":{"path":"/50x.html","port":80}}}]}}}}'
kubectl rollout status deployment web
# deployment "web" successfully rolled out`,
        blocks: [svc(), kubelet(true), ...set(NEW)],
        links: [probe('d'), probe('e'), probe('f')],
        rows: [r('d', 'ready', '0'), r('e', 'ready', '0'), r('f', 'ready', '0')],
      },
      {
        title: 'Five numbers set the timing',
        body: `<p>The API server filled in the probe settings left out. <code>periodSeconds</code> is 10: one check every 10 seconds. <code>timeoutSeconds</code> is 1: no answer within a second counts as a failure. <code>initialDelaySeconds</code> is 0, so checks start at once.</p>
<p>The key one is the <em>failure threshold</em>: <code>failureThreshold</code> is 3, so a probe fails only after 3 failed checks in a row. With the defaults a broken pod is noticed 20 to 30 seconds after it breaks. <code>successThreshold</code> is 1.</p>`,
        code: `kubectl get deployment web -o jsonpath='{.spec.template.spec.containers[0].readinessProbe}'
# {"failureThreshold":3,"httpGet":{"path":"/","port":80,"scheme":"HTTP"},
#  "periodSeconds":10,"successThreshold":1,"timeoutSeconds":1}`,
        blocks: [svc(), kubelet(true), ...set(NEW)],
        links: [probe('d')],
        rows: [r('d', 'ready', '0'), r('e', 'ready', '0'), r('f', 'ready', '0')],
      },
      {
        title: 'Not ready: out of the Service',
        body: `<p>Delete <code>index.html</code> in pod d. nginx now answers <code>/</code> with 403, and after three failed checks the kubelet marks the container not ready. The EndpointSlice controller sets d's endpoint to <code>ready: false</code>, and the Service stops sending it new requests.</p>
<p>Nothing else happens. The container keeps running, its restart count stays 0, and the kubelet keeps probing it every 10 seconds. A readiness probe runs for the container's whole life, not only at start.</p>`,
        code: `POD=$(kubectl get pods -l app=web -o name | head -n 1)
kubectl exec $POD -- rm /usr/share/nginx/html/index.html
kubectl get pods -l app=web
# NAME          READY   STATUS    RESTARTS   AGE
# web-…d        0/1     Running   0          4m   (for example)`,
        blocks: [
          svc(true),
          kubelet(),
          ...set(
            [
              ['d', 'not'],
              ['e', 'ready'],
              ['f', 'ready'],
            ],
            ['d'],
          ),
        ],
        links: [probe('d')],
        rows: [r('d', 'not', '0'), r('e', 'ready', '0'), r('f', 'ready', '0')],
      },
      {
        title: 'One pass brings it back',
        body: `<p>Put a page back. The next check gets 200, and because <code>successThreshold</code> is 1, a single pass is enough: the container is ready again, and its endpoint returns to <code>ready: true</code>.</p>
<p>This is what readiness is for. A pod that is overloaded, warming a cache or waiting for a dependency can step out of the Service and come back on its own, with no restart and no lost state. The pod kept its IP the whole time.</p>`,
        code: `kubectl exec $POD -- sh -c 'echo ok > /usr/share/nginx/html/index.html'
kubectl get pods -l app=web
# web-…d        1/1     Running   0          5m   (for example)`,
        blocks: [svc(), kubelet(), ...set(NEW, ['d'])],
        links: [probe('d')],
        rows: [r('d', 'ready', '0'), r('e', 'ready', '0'), r('f', 'ready', '0')],
      },
      {
        title: 'Not alive: restarted',
        ask: {
          kind: 'choose',
          prompt:
            'Delete <code>50x.html</code> in pod e, so its liveness probe fails 3 times in a row. What happens to pod e?',
          options: [
            'It leaves the Service but keeps running',
            'Its container restarts inside the same pod',
            'The pod is deleted and replaced by a new one',
          ],
          answer: 1,
          explain:
            'A failed liveness probe makes the kubelet kill the container and start it again in the same pod, which keeps its name and IP.',
        },
        body: `<p>Now break the liveness probe: delete <code>50x.html</code> in pod e. The <em>liveness probe</em> gets 404 three times in a row, and the kubelet kills the container and starts it again, as the pod's restart policy says.</p>
<p>The kill is graceful: the container gets a stop signal and up to 30 seconds by default to exit. The pod and its IP stay; only the container is replaced. The pod's events record both the failures and the kill.</p>`,
        code: `POD=$(kubectl get pods -l app=web -o name | sed -n 2p)
kubectl exec $POD -- rm /usr/share/nginx/html/50x.html
kubectl events --for $POD
# Warning  Unhealthy  Liveness probe failed: HTTP probe failed with statuscode: 404   (shortened)
# Normal   Killing    Container nginx failed liveness probe, will be restarted`,
        blocks: [
          svc(),
          kubelet(true),
          ...set(
            NEW.map(([p]) => [p, p === 'e' ? 'killed' : 'ready']),
            ['e'],
          ),
        ],
        links: [probe('e')],
        rows: [r('d', 'ready', '0'), r('e', 'killed', '0'), r('f', 'ready', '0')],
      },
      {
        title: 'A new container starts over',
        body: `<p>The kubelet creates a new container from the image, so <code>50x.html</code> is back and the probes pass again. <code>RESTARTS</code> shows 1. A restart throws away every file the old container wrote, except in volumes.</p>
<p>A slow app is at risk here: if it needs 2 minutes to start, liveness kills it after about 30 seconds, again and again. A <em>startup probe</em> fixes that. Until it passes once, the kubelet runs neither liveness nor readiness checks; with <code>failureThreshold: 30</code> and 10-second periods, the app gets 300 seconds.</p>`,
        code: `kubectl get pods -l app=web
# web-…e        0/1     Running   1 (5s ago)   7m   (for example)
kubectl explain pod.spec.containers.startupProbe`,
        blocks: [
          svc(),
          kubelet(true),
          ...set(
            NEW.map(([p]) => [p, p === 'e' ? 'not' : 'ready']),
            ['e'],
          ),
        ],
        links: [probe('e')],
        rows: [r('d', 'ready', '0'), r('e', 'not', '1'), r('f', 'ready', '0')],
      },
      {
        title: 'Do not probe your dependencies',
        body: `<p>Suppose the liveness endpoint also checked the database. When the database goes down, every pod fails liveness within the same 30 seconds, and the kubelets restart all of them. Restarting cannot fix the database, so the pods restart in a loop and none can serve even the pages that do not need it.</p>
<p>The Kubernetes docs warn that wrong liveness probes cause such cascading failures. Make liveness check only the process itself, and let readiness, which never restarts anything, react to missing dependencies.</p>`,
        code: `kubectl get events --field-selector reason=Unhealthy
# Liveness probe failed: ... for every pod at once   (what the bad design shows)`,
        blocks: [
          svc(),
          kubelet(),
          db(true),
          ...set([
            ['d', 'killed'],
            ['e', 'killed'],
            ['f', 'killed'],
          ]),
        ],
        rows: [r('d', 'killed', '3'), r('e', 'killed', '4'), r('f', 'killed', '3')],
      },
    ],
  },
  takeaways: [
    'The kubelet runs probes on its own node: HTTP GET (200 to 399 passes), TCP connect, a command (exit 0 passes) or gRPC health.',
    'A failed readiness probe takes the pod out of its Services (endpoint ready: false) and restarts nothing; one pass brings it back.',
    'A failed liveness or startup probe makes the kubelet kill the container and restart it under the pod’s restart policy.',
    'Defaults: a check every 10 s, 1 s timeout, no initial delay, 3 failures in a row to fail, 1 success to pass.',
    'A startup probe holds back the other two until it passes; liveness should never check a dependency.',
  ],
  further: [
    {
      label: 'Kubernetes: liveness, readiness and startup probes',
      href: 'https://kubernetes.io/docs/concepts/workloads/pods/probes/',
    },
    {
      label: 'Configure liveness, readiness and startup probes',
      href: 'https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/',
    },
    {
      label: 'EndpointSlices: conditions',
      href: 'https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/#conditions',
    },
  ],
};

import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: the back floor is the API server's request path, one tile per stage (authentication, authorization,
 * mutating admission, the checks that can only refuse, the write to etcd). The request to create pod `web` is one
 * block, `req`, that moves along it. The front floor is etcd, one tile per stored record: the default namespace,
 * its default ServiceAccount, and later the pod. kubectl stands left of the path, the API server right of it.
 * The scheduler and the kubelet stand behind the API server and appear in the first and last steps as other clients of the same API server.
 */

const EY = 3;
const STAGES = ['authn', 'authz', 'mut', 'val', 'etcd'];

const kubectl = (focus = false) => pillar('kubectl', -1.5, 0.1, 'kubectl', { kind: K.client, h: 1.2, focus });
const api = (focus = false) => pillar('api', 6.3, 1.0, 'API server', { kind: K.control, h: 1.4, focus });
const others = (focus = false): Block[] => [
  pillar('sched', 4.0, -2.6, 'scheduler', { kind: K.control, h: 1.1, focus }),
  pillar('kubelet', 6.0, -2.6, 'kubelet', { kind: K.control, h: 1.1, focus }),
];

/** The create request for pod web, standing on stage n (1–5) of the path. */
const req = (n: number, label = 'pod', focus = true): Block => tup('req', n, K.pending, label, { focus });

/** Records already in etcd, and the pod once it is stored. */
const records = (pod: 'none' | 'new' | 'run' = 'none', focus = false): Block[] => [
  tup('r-ns', 2, K.data, 'ns', { y0: EY }),
  tup('r-sa', 3, K.data, 'sa', { y0: EY }),
  ...(pod === 'none' ? [] : [tup('r-pod', 5, pod === 'new' ? K.pending : K.pod, 'web', { y0: EY, focus })]),
];

const link = (id: string, from: string, to: string): Link => ({ id, from, to, kind: 'points' });
const send = link('send', 'kubectl', 'api');

const PASSED: InspectorRow[] = [
  row(['authentication', 'who is asking?', 'kubernetes-admin'], 'live', 'passed'),
  row(['authorization', 'may they create pods here?', 'yes, by RBAC'], 'live', 'passed'),
  row(['mutating admission', 'what should be added?', 'service account, 2 tolerations'], 'live', 'passed'),
  row(['validation', 'is it allowed and well formed?', 'yes'], 'live', 'passed'),
  row(['etcd', 'store it', '/registry/pods/default/web'], 'live', 'stored'),
];
/** Inspector rows once the request reached stage n: earlier stages passed, stage n under way. */
const upTo = (n: number): InspectorRow[] =>
  PASSED.slice(0, n).map((r, i) => (i === n - 1 ? { ...r, state: 'new', label: 'now' } : r));

export const lesson: Lesson = {
  slug: 'api-server',
  module: 'control-plane',
  title: 'Every change goes through the API server',
  summary:
    'Follow one kubectl command as an HTTP request through the API server: who sent it, whether they may, what gets added, what gets refused, and where it is stored. This is the API server, desired state and etcd.',
  minutes: 10,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['What a pod adds to a container'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 5, rows: 1, label: 'request path', colLabels: STAGES },
      { x: 0, y: EY, cols: 5, rows: 1, numbers: false, label: 'etcd · /registry' },
    ],
    legend: legend(
      'client',
      ['control', 'component'],
      ['pending', 'request, not running'],
      ['data', 'stored record'],
      ['pod', 'running'],
    ),
    inspector: {
      title: 'The request to create pod web',
      hint: 'stages of <code>POST /api/v1/namespaces/default/pods</code>',
      columns: ['stage', 'question', 'answer'],
    },
    steps: [
      {
        title: 'One front door',
        body: `<p>The <em>API server</em>, <code>kube-apiserver</code>, is the one program every part of Kubernetes talks to. kubectl, the scheduler, the controllers and the kubelet on each node all send it HTTP requests and read its answers.</p>
<p>Only the API server reads and writes etcd, the key-value database that holds every object in the cluster. In a kind cluster the API server runs as a pod on the node <code>kind-control-plane</code>, on port 6443, and kind forwards a random port on your laptop to it.</p>`,
        code: `kubectl cluster-info
# Kubernetes control plane is running at https://127.0.0.1:52301   (port is an example)
kubectl -n kube-system get pods -l component=kube-apiserver
# NAME                                READY   STATUS    RESTARTS   AGE
# kube-apiserver-kind-control-plane   1/1     Running   0          5m`,
        blocks: [kubectl(), api(true), ...others(), ...records()],
        links: [send],
        rows: [],
      },
      {
        title: 'Every command is an HTTP request',
        body: `<p>kubectl is an HTTP client. <code>kubectl get pods</code> becomes <code>GET /api/v1/namespaces/default/pods</code>. Every object has such a path: the API group and version, the namespace, the <em>resource</em> type in the plural, then the name. Pods sit in the core group under <code>/api/v1</code>; Deployments under <code>/apis/apps/v1</code>.</p>
<p>The flag <code>-v=6</code> makes kubectl print each request it sends, with its URL and status code. Creating an object is a <code>POST</code> to the same path.</p>`,
        code: `kubectl get pods -v=6 2>&1 | grep GET
# ... GET https://127.0.0.1:52301/api/v1/namespaces/default/pods?limit=500 200 OK   (for example)
kubectl get --raw /api/v1/namespaces/default/pods
# {"kind":"PodList","apiVersion":"v1","metadata":{"resourceVersion":"..."},"items":[]}`,
        blocks: [kubectl(true), api(), ...records()],
        links: [send],
        rows: [],
      },
      {
        title: 'First: who is asking',
        body: `<p>Now create a pod: <code>kubectl run web --image=nginx</code> sends a <code>POST</code> with the pod in its body. The first stage, <em>authentication</em>, works out who sent it, from a client certificate, a bearer token or another method the cluster has configured. Each method is tried in turn until one recognises the request.</p>
<p>kind wrote a client certificate into your kubeconfig, so you are <code>kubernetes-admin</code>. If no method recognises a request, the answer is <code>401 Unauthorized</code> and no later stage runs.</p>`,
        code: `kubectl run web --image=nginx
kubectl auth whoami
# ATTRIBUTE   VALUE
# Username    kubernetes-admin
# Groups      [kubeadm:cluster-admins system:authenticated]   (for example)`,
        blocks: [kubectl(), api(), req(1), ...records()],
        links: [link('k-req', 'kubectl', 'req')],
        rows: upTo(1),
      },
      {
        title: 'Then: may they do it',
        ask: {
          kind: 'choose',
          prompt:
            'The API server knows who you are, but no rule lets you create pods in this namespace. What comes back?',
          options: ['<code>401 Unauthorized</code>', '<code>404 Not Found</code>', '<code>403 Forbidden</code>'],
          answer: 2,
          explain:
            'Authentication passed, so it is not 401; authorization asks every module, and when none allows the request the answer is <code>403 Forbidden</code> and nothing is stored.',
        },
        body: `<p>The second stage, <em>authorization</em>, takes the user, the verb (<code>create</code>), the resource (<code>pods</code>) and the namespace, and asks each configured module whether that is allowed. One yes is enough; if every module says no, the answer is <code>403 Forbidden</code>.</p>
<p>A kind cluster, like any cluster built with kubeadm, uses the <code>Node</code> and <code>RBAC</code> modules. RBAC rules say which users may use which verbs on which resources; a later lesson covers them. <code>kubectl auth can-i</code> asks the same question without doing anything.</p>`,
        code: `kubectl auth can-i create pods
# yes
kubectl auth can-i create pods --as=someone
# no`,
        blocks: [kubectl(), api(), req(2), ...records()],
        rows: upTo(2),
      },
      {
        title: 'Admission may change it',
        body: `<p>Next comes <em>admission</em>: plugins that see a write before it is stored and may change it or refuse it. Reads skip them. The mutating plugins run first. Two on by default fill in a pod you did not finish: <code>ServiceAccount</code> sets <code>serviceAccountName: default</code>, and <code>DefaultTolerationSeconds</code> adds two tolerations of 300 seconds for a node that is not ready or unreachable.</p>
<p>A cluster can add its own through webhooks, for example one that adds a sidecar container to every pod.</p>`,
        code: `kubectl get pod web -o jsonpath='{.spec.serviceAccountName}{"\\n"}{.spec.tolerations[*].key}{"\\n"}'
# default
# node.kubernetes.io/not-ready node.kubernetes.io/unreachable`,
        blocks: [kubectl(), api(true), req(3, 'pod+'), ...records()],
        rows: upTo(3),
      },
      {
        title: 'Checks that can only refuse',
        body: `<p>Then come the checks that may refuse but not change anything. The object's own <em>validation</em> checks field types and formats: a pod's name must be lowercase letters, digits, <code>-</code> and <code>.</code>. Validating admission plugins, such as <code>ResourceQuota</code> and <code>PodSecurity</code>, check it against the cluster's rules. A refusal comes back as an error and nothing is stored.</p>
<p><code>--dry-run=server</code> sends a request through every stage and stops before the write, so you can test a manifest safely.</p>`,
        code: `kubectl run Web_1 --image=nginx --dry-run=server
# The Pod "Web_1" is invalid: metadata.name: Invalid value: "Web_1": ...   (shortened)
kubectl run web2 --image=nginx --dry-run=server
# pod/web2 created (server dry run)`,
        blocks: [kubectl(), api(), req(4, 'pod+'), ...records()],
        rows: upTo(4),
      },
      {
        title: 'Stored under /registry',
        ask: {
          kind: 'pick',
          prompt: 'Every check has passed. Which block writes the pod into etcd?',
          answer: 'api',
          explain:
            'Only the API server reads and writes etcd; kubectl only sent the request, and the pod is stored under <code>/registry/pods/default/web</code>.',
        },
        body: `<p>Last, the API server writes the pod to etcd under the key <code>/registry/pods/default/web</code>. The prefix comes from the <code>--etcd-prefix</code> flag, <code>/registry</code> by default. It then answers <code>201 Created</code> with the stored object, which now carries a <em>resourceVersion</em>: a number that changes with every write to the object.</p>
<p>Built-in objects are stored as protobuf, so etcd's own tool prints the values as binary. Listing only the keys works.</p>`,
        code: `kubectl -n kube-system exec etcd-kind-control-plane -- etcdctl \\
  --endpoints=https://127.0.0.1:2379 --cacert=/etc/kubernetes/pki/etcd/ca.crt \\
  --cert=/etc/kubernetes/pki/etcd/healthcheck-client.crt \\
  --key=/etc/kubernetes/pki/etcd/healthcheck-client.key \\
  get /registry/pods/default --prefix --keys-only
# /registry/pods/default/web`,
        blocks: [kubectl(), api(true), ...records('new', true)],
        links: [link('to-pod', 'api', 'r-pod')],
        rows: upTo(5),
      },
      {
        title: 'Spec is the wish',
        body: `<p>What you stored is <em>desired state</em>: the <code>spec</code> says what you want, and nothing runs yet. At the moment of the write, <code>spec.nodeName</code> is empty and <code>status.phase</code> is <code>Pending</code>.</p>
<p>Other components fill in the rest, and they too only write through the API server. The scheduler picks a node and sets <code>nodeName</code>; the kubelet on that node starts the containers and writes <code>status</code>. Ask a few seconds later and both are set. Nobody reaches into etcd or into each other.</p>`,
        code: `kubectl get pod web -o jsonpath='{.spec.nodeName} {.status.phase}{"\\n"}'
# kind-control-plane Running   (set by the scheduler, then the kubelet)`,
        blocks: [kubectl(), api(), ...others(true), ...records('run', true)],
        links: [link('to-pod', 'api', 'r-pod')],
        rows: [
          row(['spec', 'written by you', 'image nginx, 1 container'], 'key', 'desired'),
          row(['spec.nodeName', 'written by the scheduler', 'kind-control-plane'], 'live', 'set'),
          row(['status', 'written by the kubelet', 'phase Running'], 'live', 'actual'),
        ],
      },
    ],
  },
  takeaways: [
    'Every component, kubectl included, changes the cluster only by sending HTTP requests to the API server.',
    'A write passes authentication (401 if unknown), authorization (403 if not allowed), mutating admission, then validation and validating admission, before it is stored.',
    'Only the API server talks to etcd; objects live under keys like /registry/pods/default/web.',
    '--dry-run=server runs every stage without storing anything.',
    'spec is the desired state you write; status is what other components report back, also through the API server.',
  ],
  further: [
    {
      label: 'Controlling access to the Kubernetes API',
      href: 'https://kubernetes.io/docs/concepts/security/controlling-access/',
    },
    {
      label: 'Admission control in Kubernetes',
      href: 'https://kubernetes.io/docs/reference/access-authn-authz/admission-controllers/',
    },
    {
      label: 'kube-apiserver reference (--etcd-prefix)',
      href: 'https://kubernetes.io/docs/reference/command-line-tools-reference/kube-apiserver/',
    },
    { label: 'Kubernetes API concepts', href: 'https://kubernetes.io/docs/reference/using-api/api-concepts/' },
  ],
};

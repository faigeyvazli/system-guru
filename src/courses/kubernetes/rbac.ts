import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: one row of two floors and a third floor behind. Left: pod web, with the pod on tile 1 and its mounted
 * token on tile 2. Middle: the namespace default with the ServiceAccount `app` (tile 1), the RoleBinding
 * `app-reads-pods` (tile 2), the Role `pod-reader` (tile 3) and later the RoleBinding `app-view` (tile 4). Behind it,
 * the cluster-wide floor holds the built-in ClusterRole `view`, on its right-hand tile, so the arrow from the binding that grants it misses the floor label. The API server stands behind as a pillar. Arrows run
 * between neighbours only, so none crosses a label.
 */

const NSX = 3;
const CY = -3;

const api = (focus = false) => pillar('api', 2.0, -1.9, 'API server', { kind: K.control, h: 1.3, focus });

const pod = (focus = false): Block => tup('web', 1, K.pod, 'web', { focus });
const tok = (focus = false): Block => tup('tok', 2, K.data, 'jwt', { focus });
const sa = (focus = false): Block => tup('sa', 1, K.object, 'sa', { x0: NSX, focus });
const rb = (focus = false): Block => tup('rb', 2, K.object, 'bind', { x0: NSX, focus });
const role = (focus = false): Block => tup('role', 3, K.object, 'role', { x0: NSX, focus });
const rb2 = (focus = false): Block => tup('rb2', 4, K.object, 'bind', { x0: NSX, focus });
const cr = (focus = false): Block => tup('cr', 4, K.object, 'view', { x0: 4, y0: CY, focus });

const to = (from: string, target: string): Link => ({ id: `${from}-${target}`, from, to: target, kind: 'points' });

const saRow = row(['ServiceAccount', 'app', 'user system:serviceaccount:default:app'], 'key', 'object');
const tokRow = (says: string): InspectorRow => row(['token in pod web', 'token', says], 'chunk', 'mounted');
const roleRow = row(['Role', 'pod-reader', 'get, list, watch on pods'], 'key', 'object');
const rbRow = row(['RoleBinding', 'app-reads-pods', 'pod-reader → app'], 'key', 'object');
const ask = (what: string, yes: boolean): InspectorRow =>
  row(['can-i', what, yes ? 'yes' : 'no'], yes ? 'live' : 'dead', yes ? 'allowed' : 'denied');

const AS = '--as=system:serviceaccount:default:app';

export const lesson: Lesson = {
  slug: 'rbac',
  module: 'config',
  title: 'Who is allowed to do what',
  summary:
    'Give a pod its own identity, watch the API server refuse its first request, then grant it exactly one permission and see what it can and cannot do. These are ServiceAccounts and RBAC.',
  minutes: 11,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['Every change goes through the API server', 'Settings and secrets as objects'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 2, rows: 1, numbers: false, label: 'pod web' },
      { x: NSX, y: 0, cols: 4, rows: 1, numbers: false, label: 'ns default' },
      { x: 4, y: CY, cols: 4, rows: 1, numbers: false, label: 'cluster' },
    ],
    legend: legend(['object', 'API object'], ['data', 'token'], ['pod', 'pod'], ['control', 'API server']),
    inspector: {
      title: 'Identity and permissions',
      hint: 'from <code>kubectl get</code> and <code>kubectl auth can-i</code>',
      columns: ['object', 'name', 'what it says'],
    },
    steps: [
      {
        title: 'Every pod runs as someone',
        body: `<p>Every request to the API server comes from someone, and that includes programs in pods. A <em>ServiceAccount</em> is an identity for such programs: an object in a namespace. Every namespace gets one named <code>default</code>, and a pod that names no account runs as it.</p>
<p>Giving each app its own account keeps their permissions apart. Here the namespace <code>default</code> gets a ServiceAccount named <code>app</code>.</p>`,
        code: `kubectl get serviceaccounts
# NAME      SECRETS   AGE
# default   0         ...
kubectl create serviceaccount app
# serviceaccount/app created`,
        blocks: [api(), sa(true)],
        rows: [row(['ServiceAccount', 'default', 'used when a pod names none'], 'key', 'object'), saRow],
      },
      {
        title: 'A token is mounted',
        body: `<p>Pod <code>web</code> runs as <code>app</code>. When the pod is created, the API server adds a volume to it, and the kubelet fills it with three files in a directory under <code>/var/run/secrets</code>: a <em>token</em>, the cluster's certificate authority and the namespace name.</p>
<p>The token is a signed string that proves the holder is <code>app</code>. Client libraries find it at this path on their own. A pod that never calls the API can turn the mount off with <code>automountServiceAccountToken: false</code>.</p>`,
        code: `kubectl run web --image=busybox \\
  --overrides='{"spec":{"serviceAccountName":"app"}}' -- sleep 86400
kubectl exec web -- ls /var/run/secrets/kubernetes.io/serviceaccount
# ca.crt
# namespace
# token`,
        blocks: [api(), pod(true), tok(true), sa()],
        links: [to('tok', 'sa')],
        rows: [saRow, tokRow('signed for app, in pod web')],
      },
      {
        title: 'The token expires',
        body: `<p>The kubelet asks the API server for the token through the TokenRequest API. The token is a <em>bound token</em>: it is tied to this pod and stops working when the pod is deleted. The kubelet asks for 3607 seconds, about an hour, and swaps in a fresh token once the current one is 80% through its life.</p>
<p>By default the API server stretches these automatic tokens up to a year for old clients, but still rejects them once the pod is gone.</p>`,
        code: `kubectl get pod web -o \\
  jsonpath='{.spec.volumes[0].projected.sources[0].serviceAccountToken.expirationSeconds}'
# 3607`,
        blocks: [api(), pod(), tok(true), sa()],
        links: [to('tok', 'sa')],
        rows: [saRow, tokRow('bound to pod web, renewed by the kubelet')],
      },
      {
        title: 'The token names a user',
        body: `<p>The API server checks the token's signature and turns it into a user name, <code>system:serviceaccount:default:app</code>, with groups for all service accounts and for those of this namespace. Permissions can be granted to that name or to a group.</p>
<p><code>--as</code> makes kubectl send a request as another user, so an admin can test an account without its token. On kind, the default user may do anything, including this.</p>`,
        code: `kubectl auth whoami ${AS}
# ATTRIBUTE   VALUE
# Username    system:serviceaccount:default:app
# Groups      [system:serviceaccounts system:serviceaccounts:default system:authenticated]`,
        blocks: [api(true), pod(), tok(true), sa()],
        links: [to('tok', 'api')],
        rows: [saRow, row(['group', 'system:serviceaccounts:default', 'every account in default'], 'neutral', 'group')],
      },
      {
        title: 'At first it may do nothing',
        body: `<p>After it knows who is asking, the API server asks an authorizer whether this user may do this. kind, like most clusters, uses <em>RBAC</em>, role-based access control: a request is allowed only if some role bound to the user allows it.</p>
<p>A new ServiceAccount has no roles beyond a few for discovery and for checking its own access. So <code>app</code> cannot even list the pods in its own namespace, and the API server answers <code>403 Forbidden</code>.</p>`,
        code: `kubectl auth can-i list pods ${AS}
# no
kubectl get pods ${AS}
# Error from server (Forbidden): pods is forbidden: User "system:serviceaccount:default:app"
#   cannot list resource "pods" in API group "" in the namespace "default"`,
        blocks: [api(true), pod(), tok(), sa(true)],
        links: [to('tok', 'api')],
        rows: [saRow, ask('list pods', false)],
      },
      {
        title: 'A Role lists allowed actions',
        body: `<p>A <em>Role</em> is a list of rules in one namespace. Each rule names resources, such as <code>pods</code>, and verbs, such as <code>get</code>, <code>list</code>, <code>watch</code>, <code>create</code> or <code>delete</code>. Role <code>pod-reader</code> allows reading pods and nothing else.</p>
<p>A Role on its own grants nothing to anyone. It is a description of permissions, and <code>app</code> still gets <code>no</code>.</p>`,
        code: `kubectl create role pod-reader --verb=get,list,watch --resource=pods
# role.rbac.authorization.k8s.io/pod-reader created
kubectl auth can-i list pods ${AS}
# no`,
        blocks: [api(), pod(), tok(), sa(), role(true)],
        rows: [saRow, roleRow, ask('list pods', false)],
      },
      {
        title: 'A RoleBinding grants it',
        body: `<p>A <em>RoleBinding</em> connects a role to subjects: users, groups or ServiceAccounts. <code>app-reads-pods</code> grants <code>pod-reader</code> to <code>app</code>, and the next request is allowed. No restart is needed: the API server checks every request against the current bindings.</p>
<p>The grant is exactly what the role says. <code>app</code> may list pods in <code>default</code>, but not delete them, and not list them in <code>kube-system</code>.</p>`,
        code: `kubectl create rolebinding app-reads-pods --role=pod-reader --serviceaccount=default:app
kubectl auth can-i list pods ${AS}
# yes
kubectl auth can-i delete pods ${AS}
# no
kubectl auth can-i list pods -n kube-system ${AS}
# no`,
        ask: {
          kind: 'pick',
          prompt:
            'Role <code>pod-reader</code> grants nothing yet. Which block can a RoleBinding grant it to, so the program in pod web may list pods?',
          answer: 'sa',
          explain:
            'A RoleBinding grants a role to users, groups or ServiceAccounts, never to a pod, so it names <code>app</code>, the account pod web runs as.',
        },
        blocks: [api(), pod(), tok(), sa(), rb(true), role()],
        links: [to('rb', 'sa'), to('rb', 'role')],
        rows: [saRow, roleRow, rbRow, ask('list pods', true), ask('delete pods', false)],
      },
      {
        title: 'Rules only add, never deny',
        body: `<p>RBAC has no deny rules. A user's permissions are the sum of every role bound to it, so the only way to take a permission away is to delete or change a binding or a role.</p>
<p>It also guards itself. A binding's role reference cannot be changed after creation; it must be deleted and created again. And a user may create a role or binding only with permissions it already holds, unless it has the <code>escalate</code> or <code>bind</code> verb.</p>`,
        code: `kubectl auth can-i --list ${AS} | grep -E '^(Resources|pods)'
# Resources   Non-Resource URLs   Resource Names   Verbs
# pods        []                  []               [get list watch]`,
        blocks: [api(), pod(), tok(), sa(true), rb(), role()],
        links: [to('rb', 'sa'), to('rb', 'role')],
        rows: [saRow, roleRow, rbRow, row(['sum for app', 'pods', 'get, list, watch'], 'live', 'allowed')],
      },
      {
        title: 'ClusterRoles reach every namespace',
        body: `<p>A <em>ClusterRole</em> is a role that belongs to no namespace. Clusters ship with ready ones: <code>view</code>, <code>edit</code>, <code>admin</code> and <code>cluster-admin</code>. A RoleBinding can grant a ClusterRole inside its own namespace only; a ClusterRoleBinding grants it in every namespace.</p>
<p>Binding <code>view</code> in <code>default</code> lets <code>app</code> read most objects there, Deployments included, but not Secrets. It still cannot read anything in <code>kube-system</code>.</p>`,
        code: `kubectl create rolebinding app-view --clusterrole=view --serviceaccount=default:app
kubectl auth can-i list deployments ${AS}
# yes
kubectl auth can-i list secrets ${AS}
# no`,
        ask: {
          kind: 'choose',
          prompt:
            'A ClusterRole is a role that belongs to no namespace. A RoleBinding in <code>default</code> grants the ClusterRole <code>view</code> to <code>app</code>. Can <code>app</code> then list pods in <code>kube-system</code>?',
          options: [
            'No, the binding grants it in <code>default</code> only',
            'Yes, a ClusterRole applies in every namespace',
            'Yes, since <code>view</code> only reads',
          ],
          answer: 0,
          explain:
            "A RoleBinding grants a ClusterRole only inside the binding's own namespace; reaching every namespace takes a ClusterRoleBinding.",
        },
        blocks: [api(), pod(), tok(), sa(), rb(), role(), rb2(true), cr(true)],
        links: [to('rb2', 'cr')],
        rows: [
          rbRow,
          row(['RoleBinding', 'app-view', 'ClusterRole view → app, in default'], 'key', 'object'),
          ask('list deployments', true),
          ask('list secrets', false),
        ],
      },
    ],
  },
  takeaways: [
    'A ServiceAccount is the identity of the programs in a pod; every namespace has one named default.',
    'The kubelet mounts a short-lived token bound to the pod, which the API server reads as system:serviceaccount:<namespace>:<name>.',
    'A Role lists verbs on resources; a RoleBinding grants it to subjects; nothing is allowed until something is bound.',
    'RBAC only adds permissions; to remove one, delete or change the binding or the role.',
    'kubectl auth can-i with --as tests what any user or ServiceAccount may do.',
  ],
  further: [
    {
      label: 'Kubernetes: Using RBAC authorization',
      href: 'https://kubernetes.io/docs/reference/access-authn-authz/rbac/',
    },
    { label: 'Kubernetes: Service accounts', href: 'https://kubernetes.io/docs/concepts/security/service-accounts/' },
    {
      label: 'Kubernetes: Managing service accounts (bound tokens)',
      href: 'https://kubernetes.io/docs/reference/access-authn-authz/service-accounts-admin/',
    },
  ],
};

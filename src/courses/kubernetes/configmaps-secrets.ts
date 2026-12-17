import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: two floors. The back floor is etcd, where the API server stores objects: the ConfigMap `app-config` on
 * tile 1, the Secret `db-pass` on tile 3. The front floor is what containers see: the environment variable
 * LOG_LEVEL in pod web (tile 1), the file /etc/config/LOG_LEVEL in pod web (tile 2), the file /etc/secret/password
 * in pod db (tile 3). Labels on the front floor are the values the container reads. Pillars: kubectl behind etcd,
 * the kubelet left of the pods. When pod web is created again, its env and file get new ids (a new container).
 */

const PY = 3;

const kubectl = (focus = false) => pillar('kubectl', 0.4, -1.9, 'kubectl', { kind: K.client, h: 1.3, focus });
const kubelet = (focus = false) => pillar('kubelet', -1.5, PY + 0.1, 'kubelet', { kind: K.control, h: 1.2, focus });

type CmState = 'plain' | 'frozen';
const cm = (focus = false, state: CmState = 'plain'): Block =>
  tup('cm', 1, state === 'frozen' ? K.layer : K.object, 'cm', { focus });
const sec = (focus = false): Block => tup('sec', 3, K.data, 'sec', { focus });

type V = 'info' | 'warn';
type Look = 'current' | 'waiting' | 'stale';
const LOOK = { current: K.pod, waiting: K.pending, stale: K.ending } as const;
/** The environment variable LOG_LEVEL as the container in pod web sees it. */
const env = (id: string, v: V, look: Look = 'current', focus = false): Block =>
  tup(id, 1, LOOK[look], v, { y0: PY, focus });
/** The file /etc/config/LOG_LEVEL in pod web. */
const file = (id: string, v: V, look: Look = 'current', focus = false): Block =>
  tup(id, 2, LOOK[look], v, { y0: PY, focus });
/** The file /etc/secret/password in pod db. */
const pass = (focus = false): Block => tup('pass', 3, K.pod, 'pass', { y0: PY, focus });

const to = (from: string, target: string): Link => ({ id: `${from}-${target}`, from, to: target, kind: 'points' });

const cmRow = (v: V | 'warn, frozen'): InspectorRow =>
  row(
    ['ConfigMap app-config', 'LOG_LEVEL', v],
    v === 'warn, frozen' ? 'frozen' : 'key',
    v === 'warn, frozen' ? 'immutable' : 'object',
  );
const secRow = row(['Secret db-pass', 'password', 'czNjcmV0 (base64)'], 'chunk', 'stored');
const envRow = (v: V, look: Look = 'current'): InspectorRow =>
  row(['pod web · env', 'LOG_LEVEL', v], look === 'stale' ? 'expiring' : 'live', look === 'stale' ? 'stale' : 'in use');
const fileRow = (v: V, look: Look = 'current'): InspectorRow =>
  row(
    ['pod web · file', '/etc/config/LOG_LEVEL', v],
    look === 'waiting' ? 'new' : 'live',
    look === 'waiting' ? 'not yet' : 'in use',
  );
const passRow = row(['pod db · file', '/etc/secret/password', 's3cret'], 'live', 'in use');

const WEB_YAML = `cat > web.yaml <<'EOF'
apiVersion: v1
kind: Pod
metadata: {name: web}
spec:
  containers:
  - name: app
    image: busybox
    command: ["sleep", "86400"]
    envFrom: [{configMapRef: {name: app-config}}]
    volumeMounts: [{name: config, mountPath: /etc/config}]
  volumes: [{name: config, configMap: {name: app-config}}]
EOF
kubectl apply -f web.yaml`;

export const lesson: Lesson = {
  slug: 'configmaps-secrets',
  module: 'config',
  title: 'Settings and secrets as objects',
  summary:
    'Store a setting and a password in the cluster, hand them to a pod as a variable and as files, then change them and see which copy follows. These are ConfigMaps and Secrets.',
  minutes: 11,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['Every change goes through the API server', 'What runs on every node'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 3, rows: 1, numbers: false, label: 'etcd · objects' },
      { x: 0, y: PY, cols: 3, rows: 1, numbers: false, label: 'inside the pods' },
    ],
    legend: legend(
      ['object', 'ConfigMap'],
      ['data', 'Secret'],
      ['pod', 'value in use'],
      ['pending', 'not updated yet'],
      ['ending', 'stale'],
      ['layer', 'immutable'],
    ),
    inspector: {
      title: 'Where the value lives',
      hint: 'from <code>kubectl get</code> and <code>kubectl exec</code>',
      columns: ['where', 'key or path', 'value'],
    },
    steps: [
      {
        title: 'A ConfigMap holds plain settings',
        body: `<p>A <em>ConfigMap</em> is an API object that holds settings as key-value pairs, so they live outside the image. <code>kubectl create configmap</code> sends one to the API server, which stores it in etcd like any other object. This one holds one key, <code>LOG_LEVEL</code>, set to <code>info</code>.</p>
<p>A ConfigMap is for data that is not secret, and its data cannot exceed 1 MiB. It belongs to a namespace, and only pods in that namespace can use it.</p>`,
        code: `kubectl create configmap app-config --from-literal=LOG_LEVEL=info
# configmap/app-config created
kubectl get configmap app-config -o jsonpath='{.data}'
# {"LOG_LEVEL":"info"}`,
        blocks: [kubectl(true), kubelet(), cm(true)],
        links: [to('kubectl', 'cm')],
        rows: [cmRow('info')],
      },
      {
        title: 'Variables are copied at start',
        body: `<p>A pod can read a ConfigMap in two ways, and pod <code>web</code> uses both. The first is <code>envFrom</code>: every key becomes an <em>environment variable</em>, a name and value the process receives when it starts. The kubelet reads the ConfigMap and passes the values to the container runtime.</p>
<p>That copy happens once, as the container starts. From then on <code>LOG_LEVEL=info</code> is part of the process's environment, like <code>PATH</code> or <code>HOME</code>.</p>`,
        code: `${WEB_YAML}
kubectl exec web -- printenv LOG_LEVEL
# info`,
        ask: {
          kind: 'pick',
          prompt:
            'Pod web will read <code>app-config</code> as it starts. Which block copies the values into its container?',
          answer: 'kubelet',
          explain:
            "The kubelet on the pod's node reads the ConfigMap when it starts the container and hands the values to the container runtime; kubectl only talks to the API server.",
        },
        blocks: [kubectl(), kubelet(true), cm(), env('env', 'info', 'current', true), file('file', 'info')],
        links: [to('cm', 'env')],
        rows: [cmRow('info'), envRow('info')],
      },
      {
        title: 'Files come from a volume',
        body: `<p>The second way is a <em>volume</em>: a directory the kubelet fills and mounts into the container. For a ConfigMap, each key becomes a file named after the key, holding the value. Pod <code>web</code> mounts it at <code>/etc/config</code>.</p>
<p>The app reads <code>/etc/config/LOG_LEVEL</code> like any other file. This is how larger settings usually arrive, such as a whole <code>nginx.conf</code> stored under one key. Kubernetes mounts these files read-only.</p>`,
        code: `kubectl exec web -- ls /etc/config
# LOG_LEVEL
kubectl exec web -- cat /etc/config/LOG_LEVEL
# info`,
        blocks: [kubectl(), kubelet(true), cm(), env('env', 'info'), file('file', 'info', 'current', true)],
        links: [to('cm', 'file')],
        rows: [cmRow('info'), envRow('info'), fileRow('info')],
      },
      {
        title: 'Change the ConfigMap',
        body: `<p>Now change the value to <code>warn</code>. The API server stores the new version at once, but nothing pushes it into the running container.</p>
<p>The kubelet keeps a cache of the ConfigMaps its pods use, and by default a watch on the API server keeps that cache current. It rewrites a pod's ConfigMap files only when it next syncs that pod. So the delay can be as long as the kubelet's sync period, one minute by default (<code>syncFrequency</code>), plus the time the change takes to reach its cache.</p>`,
        code: `kubectl patch configmap app-config -p '{"data":{"LOG_LEVEL":"warn"}}'
# configmap/app-config patched
kubectl exec web -- cat /etc/config/LOG_LEVEL
# info   (for up to about a minute)`,
        blocks: [kubectl(true), kubelet(), cm(true), env('env', 'info'), file('file', 'info', 'waiting', true)],
        links: [to('kubectl', 'cm')],
        rows: [cmRow('warn'), envRow('info'), fileRow('info', 'waiting')],
      },
      {
        title: 'File updates, variable stays',
        body: `<p>Soon the file says <code>warn</code>. The environment variable still says <code>info</code> and always will: a process's environment is fixed when it starts, and Kubernetes never rewrites it.</p>
<p>One kind of file never updates either. A container that mounts a single key with <code>subPath</code> gets a plain copy, and the kubelet does not refresh it. And when a file does change, the app still has to read it again; many apps read their configuration only once, at start.</p>`,
        code: `kubectl exec web -- cat /etc/config/LOG_LEVEL
# warn
kubectl exec web -- printenv LOG_LEVEL
# info`,
        ask: {
          kind: 'choose',
          prompt:
            'Once the kubelet rewrites the file with <code>warn</code>, what does <code>printenv LOG_LEVEL</code> print in pod web?',
          options: [
            '<code>warn</code>, updated along with the file',
            '<code>info</code>, until the container starts again',
            'Nothing, the variable is removed',
          ],
          answer: 1,
          explain:
            "A process's environment is fixed when its container starts, so Kubernetes never updates a variable taken from a ConfigMap; only a new container reads the new value.",
        },
        blocks: [
          kubectl(),
          kubelet(true),
          cm(),
          env('env', 'info', 'stale', true),
          file('file', 'warn', 'current', true),
        ],
        links: [to('cm', 'file')],
        rows: [cmRow('warn'), envRow('info', 'stale'), fileRow('warn')],
      },
      {
        title: 'A new container reads it again',
        body: `<p>To pick up a changed variable, the container has to start again. Here pod <code>web</code> is deleted and created from the same file; for a Deployment, <code>kubectl rollout restart</code> replaces its pods one by one. The new container starts with <code>LOG_LEVEL=warn</code>.</p>
<p>Tools such as Kustomize avoid the stale state another way. They add a hash of the content to the ConfigMap's name, so each change is a new ConfigMap, and the pods that use it roll out again.</p>`,
        code: `kubectl delete pod web
kubectl apply -f web.yaml
kubectl exec web -- printenv LOG_LEVEL
# warn`,
        blocks: [kubectl(true), kubelet(), cm(), env('env2', 'warn', 'current', true), file('file2', 'warn')],
        links: [to('cm', 'env2')],
        rows: [cmRow('warn'), envRow('warn'), fileRow('warn')],
      },
      {
        title: 'A Secret is only base64',
        body: `<p>A <em>Secret</em> is the same kind of object, meant for passwords, tokens and keys. It has the same 1 MiB limit and reaches pods the same two ways. Its values are stored base64-encoded: <code>s3cret</code> becomes <code>czNjcmV0</code>.</p>
<p>Base64 is an encoding, not encryption. Anyone allowed to read the Secret decodes it with one command. And anyone allowed to create a pod in the namespace can mount any Secret there and read it from inside.</p>`,
        code: `kubectl create secret generic db-pass --from-literal=password=s3cret
# secret/db-pass created
kubectl get secret db-pass -o jsonpath='{.data.password}'
# czNjcmV0
kubectl get secret db-pass -o jsonpath='{.data.password}' | base64 -d
# s3cret`,
        blocks: [kubectl(true), kubelet(), cm(), sec(true), env('env2', 'warn'), file('file2', 'warn')],
        links: [to('kubectl', 'sec')],
        rows: [cmRow('warn'), secRow],
      },
      {
        title: 'Secret files stay in memory',
        body: `<p>Mounted as a volume, a Secret looks like a ConfigMap: one file per key. The difference is on the node. The kubelet writes Secret files to <em>tmpfs</em>, a filesystem kept in memory, so the value never reaches the node's disk. It deletes its copy when the pod goes away.</p>
<p>A node also receives a Secret only when a pod on it needs one. Here pod <code>db</code> mounts <code>db-pass</code> at <code>/etc/secret</code>.</p>`,
        code: `kubectl apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata: {name: db}
spec:
  containers:
  - name: db
    image: busybox
    command: ["sleep", "86400"]
    volumeMounts: [{name: pass, mountPath: /etc/secret}]
  volumes: [{name: pass, secret: {secretName: db-pass}}]
EOF
kubectl exec db -- mount | grep /etc/secret
# tmpfs on /etc/secret type tmpfs (ro,...)   (options vary)`,
        blocks: [kubectl(), kubelet(true), cm(), sec(true), env('env2', 'warn'), file('file2', 'warn'), pass(true)],
        rows: [secRow, passRow],
      },
      {
        title: 'etcd keeps it readable',
        body: `<p>By default the API server writes Secrets to etcd unencrypted. Anyone who can read etcd's files, or a backup of them, finds <code>s3cret</code> as plain bytes, with no API permission check on the way. The command reads it from the etcd pod of a kind cluster.</p>
<p><em>Encryption at rest</em> changes that: an <code>EncryptionConfiguration</code> file, passed with <code>--encryption-provider-config</code>, makes the API server encrypt the resources it lists before writing them. Secrets written earlier stay readable until they are written again.</p>`,
        code: `kubectl -n kube-system exec etcd-kind-control-plane -- etcdctl \\
  --cacert /etc/kubernetes/pki/etcd/ca.crt \\
  --cert /etc/kubernetes/pki/etcd/server.crt \\
  --key /etc/kubernetes/pki/etcd/server.key \\
  get /registry/secrets/default/db-pass | grep -a -o s3cret
# s3cret`,
        blocks: [kubectl(), kubelet(), cm(), sec(true), env('env2', 'warn'), file('file2', 'warn'), pass()],
        rows: [
          row(['etcd /registry/secrets/default/db-pass', 'password', 's3cret, readable'], 'warning', 'plain'),
          secRow,
        ],
      },
      {
        title: 'Immutable objects cannot change',
        body: `<p>Setting <code>immutable: true</code> on a ConfigMap or Secret freezes its data, stable since Kubernetes 1.21. The API server rejects any change, and the flag cannot be turned off again. To change the value, delete the object and create it again, then recreate the pods that use it.</p>
<p>That guards against one edit reaching every running pod at once. It also saves work: the kubelet stops watching immutable objects, which matters in clusters with tens of thousands of them mounted.</p>`,
        code: `kubectl patch configmap app-config -p '{"immutable":true}'
# configmap/app-config patched
kubectl patch configmap app-config -p '{"data":{"LOG_LEVEL":"debug"}}'
# The ConfigMap "app-config" is invalid: data: Forbidden: field is immutable when \`immutable\` is set`,
        blocks: [
          kubectl(true),
          kubelet(),
          cm(true, 'frozen'),
          sec(),
          env('env2', 'warn'),
          file('file2', 'warn'),
          pass(),
        ],
        links: [to('kubectl', 'cm')],
        rows: [cmRow('warn, frozen'), envRow('warn'), fileRow('warn')],
      },
    ],
  },
  takeaways: [
    'ConfigMaps hold plain settings and Secrets hold sensitive ones; both are API objects stored in etcd, up to 1 MiB each.',
    'Environment variables are copied once when a container starts; only a new container sees a changed value.',
    'Files from a ConfigMap or Secret volume update on the kubelet’s next sync (up to about a minute by default); subPath mounts never update.',
    'Secret values are base64, not encrypted; etcd stores them readable unless the API server has encryption at rest configured.',
    'Immutable ConfigMaps and Secrets cannot be edited, only deleted and created again.',
  ],
  further: [
    { label: 'Kubernetes: ConfigMaps', href: 'https://kubernetes.io/docs/concepts/configuration/configmap/' },
    { label: 'Kubernetes: Secrets', href: 'https://kubernetes.io/docs/concepts/configuration/secret/' },
    {
      label: 'Kubernetes: Encrypting confidential data at rest',
      href: 'https://kubernetes.io/docs/tasks/administer-cluster/encrypt-data/',
    },
  ],
};

import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: two floors in one row. The left floor holds API objects: the StorageClass `standard` (tile 1), the claim
 * `data` (tile 2) and the PersistentVolume made for it (tile 3). The right floor is the kind node: the volume's
 * directory under /var/local-path-provisioner on its tile 1, next to the PV, and pod db on its tile 3. Arrows run
 * along the row, so none crosses a floor label. Pillars: kubectl behind the objects, the local-path provisioner behind
 * the node. Pod db is created twice; the second one is `db2`.
 */

const NX = 4;

const kubectl = (focus = false) => pillar('kubectl', 0.4, -1.9, 'kubectl', { kind: K.client, h: 1.3, focus });
const prov = (focus = false) => pillar('prov', 4.6, -1.9, 'local-path', { kind: K.control, h: 1.2, focus });

const sc = (focus = false): Block => tup('sc', 1, K.object, 'sc', { focus });
const pvc = (bound: boolean, focus = false): Block => tup('pvc', 2, bound ? K.object : K.pending, 'pvc', { focus });
const pv = (released = false, focus = false): Block => tup('pv', 3, released ? K.ending : K.object, 'pv', { focus });
const dir = (focus = false): Block => tup('dir', 1, K.data, 'dir', { x0: NX, focus });
type PodState = 'starting' | 'running';
const POD = { starting: K.pending, running: K.pod } as const;
const pod = (id: string, state: PodState, focus = false): Block => tup(id, 3, POD[state], 'db', { x0: NX, focus });

const to = (from: string, target: string): Link => ({ id: `${from}-${target}`, from, to: target, kind: 'points' });

const scRow = row(['StorageClass', 'standard', 'default', 'rancher.io/local-path'], 'key', 'object');
const pvcRow = (status: string, detail: string, state: InspectorRow['state'] = 'key') =>
  row(['PVC', 'data', status, detail], state, status === 'Pending' ? 'pending' : 'object');
const pvRow = (status: string, detail: string, state: InspectorRow['state'] = 'key') =>
  row(['PV', 'pvc-3f1c…', status, detail], state, status === 'Released' ? 'released' : 'object');
const podRow = (status: string, state: InspectorRow['state']) =>
  row(['Pod', 'db', status, 'claim at /data'], state, status === 'Running' ? 'running' : 'starting');
const dirRow = (detail: string) => row(['directory', 'pvc-3f1c…_default_data', '—', detail], 'chunk', 'files');

export const lesson: Lesson = {
  slug: 'persistent-volumes',
  module: 'config',
  title: 'Disks that outlive a pod',
  summary:
    'Ask for 1 GiB of storage, watch the cluster create a disk only once a pod needs it, then delete the pod and the claim and see what stays behind. These are PersistentVolumes, claims and StorageClasses.',
  minutes: 11,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['How a pod gets a node', 'Settings and secrets as objects'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 3, rows: 1, numbers: false, label: 'API objects' },
      { x: NX, y: 0, cols: 3, rows: 1, numbers: false, label: 'the node' },
    ],
    legend: legend(
      ['object', 'object'],
      ['pending', 'pending'],
      ['pod', 'running'],
      ['data', 'files'],
      ['ending', 'released'],
    ),
    inspector: {
      title: 'Storage objects',
      hint: 'from <code>kubectl get pvc,pv</code>; the PV name is an example',
      columns: ['object', 'name', 'status', 'detail'],
    },
    whatIf: {
      label: 'reclaim policy',
      options: ['Retain', 'Delete'],
      steps: {
        8: {
          title: 'Delete or Retain',
          body: `<p>A PV's <em>reclaim policy</em> says what happens to the storage when its claim is deleted. <code>Delete</code> removes the PV and the storage itself. <code>Retain</code> keeps both. A dynamically created PV takes the policy of its StorageClass, which is <code>Delete</code> unless the class says otherwise.</p>
<p>Class <code>standard</code> says <code>Delete</code>, so this PV has <code>Delete</code> too, and here nobody changes it. Deleting the claim will now delete the directory and the file in it.</p>`,
          code: `PV=$(kubectl get pvc data -o jsonpath='{.spec.volumeName}')
kubectl get pv "$PV" -o jsonpath='{.spec.persistentVolumeReclaimPolicy}'
# Delete`,
          blocks: [kubectl(true), prov(), sc(), pvc(true), pv(false, true), pod('db2', 'running'), dir()],
          links: [to('kubectl', 'pv')],
          rows: [
            pvcRow('Bound', '—'),
            pvRow('Bound', 'reclaim policy: Delete'),
            podRow('Running', 'live'),
            dirRow('holds note: hello'),
          ],
        },
        9: {
          title: 'The claim goes, the disk goes too',
          body: `<p>Delete the pod, then the claim. While a pod still uses a claim, Kubernetes holds its deletion back, so the data cannot disappear under a running pod. Now the claim is gone, and the PV turns <code>Released</code>: the claim it was bound to no longer exists.</p>
<p>Because of <code>Delete</code>, the local-path provisioner then cleans up. It starts a short helper pod on the node that removes the directory, and then it deletes the PV object. A few seconds later both are gone, and the note with them.</p>`,
          code: `kubectl delete pod db
kubectl delete pvc data
kubectl wait --for=delete pv/"$PV" --timeout=60s
# persistentvolume/pvc-3f1c… condition met
docker exec kind-control-plane ls /var/local-path-provisioner
# (no output: the directory is gone)`,
          blocks: [kubectl(), prov(true), sc()],
          links: [],
          rows: [
            row(['PV', 'pvc-3f1c…', '—', 'deleted after the directory'], 'dead', 'deleted'),
            row(['directory', 'pvc-3f1c…_default_data', '—', 'removed by a helper pod'], 'dead', 'deleted'),
          ],
        },
      },
    },
    steps: [
      {
        title: 'A claim asks for storage',
        body: `<p>A pod's own files vanish with its container. For data that must stay, a pod uses a <em>PersistentVolumeClaim</em> (PVC): an object in a namespace that asks for storage of a size and an access mode, here 1 GiB that one node can mount for writing.</p>
<p>The claim describes a need, not a disk. Right after creation its status is <code>Pending</code>: no storage is attached to it yet.</p>`,
        code: `kubectl apply -f - <<'EOF'
apiVersion: v1
kind: PersistentVolumeClaim
metadata: {name: data}
spec:
  accessModes: [ReadWriteOnce]
  resources: {requests: {storage: 1Gi}}
EOF
kubectl get pvc data -o jsonpath='{.status.phase}'
# Pending`,
        blocks: [kubectl(true), prov(), sc(), pvc(false, true)],
        links: [to('kubectl', 'pvc')],
        rows: [pvcRow('Pending', '1Gi, ReadWriteOnce', 'new')],
      },
      {
        title: 'A StorageClass says how',
        body: `<p>A <em>StorageClass</em> is a cluster-wide object that names a provisioner, the program that creates volumes, and the settings it uses. A claim names its class in <code>storageClassName</code>. This claim named none, so the API server filled in the class marked as default.</p>
<p>kind installs one class, <code>standard</code>, whose provisioner is <code>rancher.io/local-path</code>. It makes volumes from directories on the node. A cloud cluster usually has a class that creates the cloud's network disks instead.</p>`,
        code: `kubectl get storageclass
# NAME                 PROVISIONER             RECLAIMPOLICY   VOLUMEBINDINGMODE      ...
# standard (default)   rancher.io/local-path   Delete          WaitForFirstConsumer   ...
kubectl get pvc data -o jsonpath='{.spec.storageClassName}'
# standard`,
        blocks: [kubectl(), prov(), sc(true), pvc(false)],
        links: [to('pvc', 'sc')],
        rows: [scRow, pvcRow('Pending', 'class standard', 'new')],
      },
      {
        title: 'It waits for a pod',
        body: `<p>The class's <em>volume binding mode</em> says when to create the volume. With <code>Immediate</code>, the default when a class sets none, it happens as soon as the claim exists. <code>standard</code> uses <code>WaitForFirstConsumer</code>: nothing happens until a pod that uses the claim is created.</p>
<p>The reason is place. A directory on a node, or a disk in one zone, only works for pods on that node or in that zone. Waiting lets the scheduler choose the node first.</p>`,
        code: `kubectl describe pvc data | grep -i consumer
# Normal  WaitForFirstConsumer  ...  waiting for first consumer to be created before binding`,
        blocks: [kubectl(), prov(), sc(true), pvc(false, true)],
        links: [to('pvc', 'sc')],
        rows: [scRow, pvcRow('Pending', 'waiting for first consumer', 'new')],
      },
      {
        title: 'A pod starts the provisioner',
        body: `<p>Pod <code>db</code> mounts the claim at <code>/data</code>. The scheduler places the pod on a node, here kind's only node, and records that node on the claim. That is the signal the provisioner waits for.</p>
<p>The local-path provisioner runs as a Deployment in the <code>local-path-storage</code> namespace. It creates a directory for the volume under <code>/var/local-path-provisioner</code> on that node. It also ignores the 1 GiB: this provisioner does not enforce a size.</p>`,
        code: `cat > db.yaml <<'EOF'
apiVersion: v1
kind: Pod
metadata: {name: db}
spec:
  containers:
  - name: db
    image: busybox
    command: ["sleep", "86400"]
    volumeMounts: [{name: data, mountPath: /data}]
  volumes: [{name: data, persistentVolumeClaim: {claimName: data}}]
EOF
kubectl apply -f db.yaml
docker exec kind-control-plane ls /var/local-path-provisioner
# pvc-3f1c…_default_data   (the name is an example)`,
        ask: {
          kind: 'pick',
          prompt: 'Pod db, which uses the claim, has just been created. Which block will now create the volume?',
          answer: 'prov',
          explain:
            'The StorageClass only names the local-path provisioner, which watches for claims and creates a directory on the chosen node once a pod needs one; kubectl only sends objects to the API server.',
        },
        blocks: [kubectl(), prov(true), sc(), pvc(false), pod('db', 'starting', true), dir(true)],
        links: [to('prov', 'dir')],
        rows: [pvcRow('Pending', 'node chosen', 'new'), podRow('ContainerCreating', 'new'), dirRow('just created')],
      },
      {
        title: 'A PersistentVolume names the disk',
        body: `<p>The provisioner then creates a <em>PersistentVolume</em> (PV): a cluster-wide object that describes one real piece of storage, here that directory on that node. Its name is <code>pvc-</code> followed by the claim's ID.</p>
<p>A controller binds the claim to the PV, one to one: the claim records the volume's name and the PV records the claim. Both turn <code>Bound</code>, and the kubelet mounts the directory into the container, so pod <code>db</code> starts.</p>`,
        code: `kubectl get pv -o custom-columns=NAME:.metadata.name,STATUS:.status.phase,CLAIM:.spec.claimRef.name
# NAME        STATUS   CLAIM
# pvc-3f1c…   Bound    data     (the name is an example)
kubectl get pvc data -o jsonpath='{.status.phase}'
# Bound`,
        blocks: [kubectl(), prov(), sc(), pvc(true, true), pv(false, true), pod('db', 'running'), dir()],
        links: [to('pvc', 'pv'), to('pv', 'dir')],
        rows: [
          pvcRow('Bound', 'volume pvc-3f1c…'),
          pvRow('Bound', 'claim default/data'),
          podRow('Running', 'live'),
          dirRow('mounted at /data'),
        ],
      },
      {
        title: 'Access modes say who mounts',
        body: `<p>An <em>access mode</em> says how a volume may be mounted. <code>ReadWriteOnce</code> (RWO) means read-write by a single node; several pods on that node can still share it. <code>ReadOnlyMany</code> (ROX) and <code>ReadWriteMany</code> (RWX) allow many nodes. <code>ReadWriteOncePod</code> (RWOP), stable since 1.29, allows a single pod in the whole cluster.</p>
<p>Kubernetes uses the modes to match claims to volumes and to place pods. Each storage type supports only some of them; a node directory cannot serve many nodes.</p>`,
        code: `kubectl get pvc data -o jsonpath='{.spec.accessModes}'
# ["ReadWriteOnce"]`,
        blocks: [kubectl(), prov(), sc(), pvc(true, true), pv(), pod('db', 'running'), dir()],
        links: [to('db', 'dir')],
        rows: [pvcRow('Bound', 'RWO: one node at a time'), pvRow('Bound', 'RWO'), podRow('Running', 'live')],
      },
      {
        title: 'The pod goes, data stays',
        body: `<p>Pod <code>db</code> writes a file to <code>/data</code>, and then it is deleted. The claim, the PV and the directory do not change: they have their own lives, separate from any pod.</p>
<p>A new pod that names the same claim gets the same directory and finds the file. This is how a database pod survives a restart or a move. With network disks, a move to another node detaches the disk from the old node and attaches it to the new one.</p>`,
        code: `kubectl exec db -- sh -c 'echo hello > /data/note'
kubectl delete pod db
kubectl apply -f db.yaml
kubectl exec db -- cat /data/note
# hello`,
        ask: {
          kind: 'choose',
          prompt:
            'Pod db writes a file to <code>/data</code>, then the pod is deleted. What happens to the claim and its directory?',
          options: [
            'Both are deleted with the pod',
            'The claim stays, the directory is emptied',
            'Both stay, and the file is still there',
          ],
          answer: 2,
          explain:
            'A claim and its volume live apart from any pod, so deleting the pod changes neither, and the next pod that names the claim finds the same file.',
        },
        blocks: [kubectl(true), prov(), sc(), pvc(true), pv(), pod('db2', 'running', true), dir(true)],
        links: [to('db2', 'dir'), to('pv', 'dir')],
        rows: [
          pvcRow('Bound', 'unchanged'),
          pvRow('Bound', 'unchanged'),
          podRow('Running', 'live'),
          dirRow('holds note: hello'),
        ],
      },
      {
        title: 'Delete or Retain',
        body: `<p>A PV's <em>reclaim policy</em> says what happens to the storage when its claim is deleted. <code>Delete</code> removes the PV and the storage itself. <code>Retain</code> keeps both. A dynamically created PV takes the policy of its StorageClass, which is <code>Delete</code> unless the class says otherwise.</p>
<p>So by default, deleting the claim deletes the data. A PV's policy can be changed after it exists; here this one is switched to <code>Retain</code> before the claim goes.</p>`,
        code: `PV=$(kubectl get pvc data -o jsonpath='{.spec.volumeName}')
kubectl patch pv "$PV" -p '{"spec":{"persistentVolumeReclaimPolicy":"Retain"}}'
kubectl get pv "$PV" -o jsonpath='{.spec.persistentVolumeReclaimPolicy}'
# Retain`,
        blocks: [kubectl(true), prov(), sc(), pvc(true), pv(false, true), pod('db2', 'running'), dir()],
        links: [to('kubectl', 'pv')],
        rows: [pvcRow('Bound', '—'), pvRow('Bound', 'reclaim policy: Retain'), podRow('Running', 'live')],
      },
      {
        title: 'The claim goes, the disk stays',
        body: `<p>Delete the pod, then the claim. While a pod still uses a claim, Kubernetes holds its deletion back, so the data cannot disappear under a running pod. Now the claim is gone, and because of <code>Retain</code> the PV turns <code>Released</code> and the directory stays.</p>
<p>A released PV is not given to a new claim, since it still holds the old data. An administrator decides: copy the data out, then delete the PV and the directory by hand.</p>`,
        code: `kubectl delete pod db
kubectl delete pvc data
kubectl get pv "$PV" -o jsonpath='{.status.phase}'
# Released
docker exec kind-control-plane ls /var/local-path-provisioner
# pvc-3f1c…_default_data   still there`,
        blocks: [kubectl(), prov(), sc(), pv(true, true), dir(true)],
        links: [to('pv', 'dir')],
        rows: [pvRow('Released', 'claim deleted, data kept', 'expiring'), dirRow('still holds note')],
      },
    ],
  },
  takeaways: [
    'A PersistentVolumeClaim asks for storage; a PersistentVolume is the storage; a controller binds them one to one.',
    'A StorageClass names the provisioner that creates volumes; a claim without a class gets the default one.',
    'WaitForFirstConsumer delays creating the volume until a pod is scheduled, so it lands where the pod runs.',
    'Deleting a pod leaves its claim and data alone; deleting the claim deletes the data when the reclaim policy is Delete, the default for dynamic volumes.',
  ],
  further: [
    {
      label: 'Kubernetes: Persistent Volumes',
      href: 'https://kubernetes.io/docs/concepts/storage/persistent-volumes/',
    },
    { label: 'Kubernetes: Storage Classes', href: 'https://kubernetes.io/docs/concepts/storage/storage-classes/' },
    {
      label: 'kind: default StorageClass (const_storage.go)',
      href: 'https://github.com/kubernetes-sigs/kind/blob/main/pkg/build/nodeimage/const_storage.go',
    },
  ],
};

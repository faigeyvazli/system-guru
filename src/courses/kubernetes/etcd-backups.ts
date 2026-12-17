import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: a control plane with three etcd members, one row of tiles each (etcd-1 at the back, y 0; etcd-2, y 2.5;
 * etcd-3, y 5). A pillar left of each row is the member itself (its node); the API server stands behind them
 * on the left. A lost member's keys turn red: they cannot be reached. Every member holds the same keys: ns (a namespace), dep (a Deployment), pod (a pod, current version), old
 * (that pod's older version, until compaction), cm (a ConfigMap written in step 2) and job (written after the backup,
 * while one member is down). A small floor beside etcd-3 holds the snapshot file. kind itself runs one member; the
 * three here show what a majority means.
 */

const Y = [0, 2.5, 5] as const;
type M = 0 | 1 | 2;
type Rec = 'ns' | 'dep' | 'pod' | 'old' | 'cm' | 'job';
const TILE: Record<Rec, number> = { ns: 1, dep: 2, pod: 3, old: 4, cm: 5, job: 6 };

type St = 'ok' | 'wait' | 'down' | 'aged';
const KIND: Record<St, Block['kind']> = { ok: K.data, wait: K.pending, down: K.gone, aged: K.ending };

const recs = (m: M, items: Partial<Record<Rec, St>>, focus: Rec[] = []): Block[] =>
  (Object.keys(items) as Rec[]).map((r) =>
    tup(`m${m + 1}-${r}`, TILE[r], KIND[items[r]!], r, { y0: Y[m], focus: focus.includes(r) }),
  );
const all = (items: Partial<Record<Rec, St>>, focus: Rec[] = []): Block[] =>
  ([0, 1, 2] as M[]).flatMap((m) => recs(m, items, focus));

const node = (m: M, up = true, focus = false): Block =>
  pillar(`cp${m + 1}`, -1.4, Y[m] + 0.1, `etcd-${m + 1}`, {
    kind: up ? K.node : K.gone,
    h: 1.1,
    focus,
  });
const nodes = (up: [boolean, boolean, boolean] = [true, true, true], focus: M[] = []): Block[] =>
  ([0, 1, 2] as M[]).map((m) => node(m, up[m], focus.includes(m)));
const api = (focus = false) => pillar('api', -4.4, -0.8, 'API server', { kind: K.control, h: 1.3, focus });
const snap = (focus = false): Block => ({
  id: 'snap',
  x: 6.64,
  y: Y[2] + 0.14,
  w: 1.72,
  d: 0.72,
  h: 0.6,
  kind: K.layer,
  label: 'snap',
  focus,
});

const write: Link = { id: 'write', from: 'api', to: 'cp1', kind: 'points' };

const BASE = { ns: 'ok', dep: 'ok', pod: 'ok', old: 'aged' } as const;
const COMPACTED = { ns: 'ok', dep: 'ok', pod: 'ok' } as const;

const member = (m: M, state: string, note: string, s: InspectorRow['state'], pill: string) =>
  row([`etcd-${m + 1}`, state, note], s, pill);

export const lesson: Lesson = {
  slug: 'etcd-backups',
  module: 'operations',
  title: 'Lose etcd and you lose the cluster',
  summary:
    'Every object the cluster knows is a key in etcd. Watch a write wait for a majority of members, old versions get compacted, one lost member change nothing and a second stop every change, then bring it back from a snapshot. This is etcd quorum and backups.',
  minutes: 11,
  versions: 'Kubernetes 1.33 to 1.37, etcd 3.5 to 3.7',
  prerequisites: ['Every change goes through the API server', 'Watching instead of asking again'],
  scene: {
    floors: [
      { x: 0, y: Y[0], cols: 6, rows: 1, numbers: false, label: 'etcd-1 · keys' },
      { x: 0, y: Y[1], cols: 6, rows: 1, numbers: false, label: 'etcd-2 · keys' },
      { x: 0, y: Y[2], cols: 6, rows: 1, numbers: false, label: 'etcd-3 · keys' },
      { x: 6.5, y: Y[2], cols: 2, rows: 1, numbers: false, label: 'backup' },
    ],
    legend: legend(
      ['data', 'stored'],
      ['pending', 'not yet'],
      ['ending', 'old version'],
      ['gone', 'lost'],
      ['layer', 'snapshot'],
      ['node', 'member'],
    ),
    inspector: {
      title: 'etcd members',
      hint: 'from <code>etcdctl endpoint status</code> on a real three-member cluster; kind runs one member',
      columns: ['member', 'state', 'note'],
    },
    steps: [
      {
        title: 'Every object is a key',
        body: `<p><em>etcd</em> is the key-value database where the API server keeps every object: each namespace, Deployment, pod and Secret is one key under <code>/registry/</code>. No other component writes to it. Lose etcd's data and the cluster forgets everything it was told.</p>
<p>kind runs one etcd member as a static pod on its control-plane node. Production control planes run three or five, each a full copy, and the stage draws three. The function below runs <code>etcdctl</code> inside kind's etcd pod.</p>`,
        code: `etcdctl() { kubectl -n kube-system exec etcd-kind-control-plane -- etcdctl \\
  --endpoints=https://127.0.0.1:2379 --cacert=/etc/kubernetes/pki/etcd/ca.crt \\
  --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key "$@"; }
etcdctl get /registry/namespaces --prefix --keys-only
# /registry/namespaces/default
# /registry/namespaces/kube-system   ... one key per namespace`,
        blocks: [api(), ...nodes(), ...all(BASE)],
        rows: [
          member(0, 'leader', 'holds every key', 'live', 'healthy'),
          member(1, 'follower', 'the same keys', 'live', 'healthy'),
          member(2, 'follower', 'the same keys', 'live', 'healthy'),
        ],
      },
      {
        title: 'A write needs a majority',
        body: `<p>The members agree through the Raft protocol. One member is the leader and takes every write. It sends the write to the others and commits it once a <em>quorum</em>, a majority of members, has stored it: 2 of 3. Only then does the API server answer.</p>
<p>Here <code>cm</code> is committed on etcd-1 and etcd-2 while etcd-3 still catches up. RabbitMQ's quorum queues use the same idea, in the messaging lesson "A queue that survives a lost node".</p>`,
        code: `kubectl create configmap demo --from-literal=a=1
etcdctl endpoint status --write-out=table
# one row per member; IS LEADER is true for the single kind member`,
        blocks: [
          api(true),
          ...nodes([true, true, true], [0]),
          ...recs(0, { ...BASE, cm: 'ok' }, ['cm']),
          ...recs(1, { ...BASE, cm: 'ok' }, ['cm']),
          ...recs(2, { ...BASE, cm: 'wait' }, ['cm']),
        ],
        links: [write],
        rows: [
          member(0, 'leader', 'stored cm, committed', 'live', 'healthy'),
          member(1, 'follower', 'stored cm: 2 of 3', 'live', 'healthy'),
          member(2, 'follower', 'catching up', 'new', 'behind'),
        ],
      },
      {
        title: 'Old versions are compacted',
        body: `<p>etcd keeps older versions of each key, so a watch that fell behind can still read the changes it missed. Left alone, that history would grow forever.</p>
<p><em>Compaction</em> drops versions older than a given point. The API server asks etcd for it every 5 minutes, its <code>--etcd-compaction-interval</code> default, keeping roughly the last interval of history. The old version of <code>pod</code> is gone from every member; the space it used stays inside the database file for now.</p>`,
        code: `docker exec kind-control-plane grep -e '--etcd-compaction-interval' \\
  /etc/kubernetes/manifests/kube-apiserver.yaml
# no output: the default, 5m, applies`,
        blocks: [api(true), ...nodes(), ...all({ ...COMPACTED, cm: 'ok' })],
        rows: [
          member(0, 'leader', 'old versions dropped', 'live', 'healthy'),
          member(1, 'follower', 'old versions dropped', 'live', 'healthy'),
          member(2, 'follower', 'old versions dropped', 'live', 'healthy'),
        ],
      },
      {
        title: 'A quota caps the database',
        body: `<p>Each member's database file has a size <em>quota</em>, 2 GiB by default, set with etcd's <code>--quota-backend-bytes</code>; kind and kubeadm keep the default. When a member goes over it, etcd raises a <code>NOSPACE</code> alarm and accepts only reads and deletes, so every change through the API server fails.</p>
<p>Compaction frees space inside the file. <code>etcdctl defrag</code> gives it back to the disk, but blocks that member while it runs, so defragment one member at a time.</p>`,
        code: `etcdctl endpoint status --write-out=table
# the DB SIZE column shows the database file's size
etcdctl defrag
# Finished defragmenting etcd member[https://127.0.0.1:2379]. took …`,
        blocks: [api(), ...nodes([true, true, true], [0, 1, 2]), ...all({ ...COMPACTED, cm: 'ok' })],
        rows: [
          member(0, 'leader', 'well under 2 GiB', 'live', 'healthy'),
          member(1, 'follower', 'well under 2 GiB', 'live', 'healthy'),
          member(2, 'follower', 'well under 2 GiB', 'live', 'healthy'),
        ],
      },
      {
        title: 'A snapshot is the backup',
        body: `<p><code>etcdctl snapshot save</code> asks a member for a <em>snapshot</em>: one file holding every key at one moment. It works against a running member, with no downtime.</p>
<p>In kind, <code>/var/lib/etcd</code> is the etcd pod's folder on the node, so save there and copy the file off the node. A snapshot is only a backup once it sits somewhere that would survive losing every control-plane node; take one on a schedule and keep several.</p>`,
        code: `etcdctl snapshot save /var/lib/etcd/snapshot.db
# Snapshot saved at /var/lib/etcd/snapshot.db
docker cp kind-control-plane:/var/lib/etcd/snapshot.db ./etcd-snapshot.db`,
        blocks: [api(), ...nodes([true, true, true], [0]), ...all({ ...COMPACTED, cm: 'ok' }), snap(true)],
        rows: [
          member(0, 'leader', 'snapshot taken from here', 'live', 'healthy'),
          member(1, 'follower', '—', 'live', 'healthy'),
          member(2, 'follower', '—', 'live', 'healthy'),
          row(['snapshot.db', 'saved', 'ns, dep, pod, cm'], 'frozen', 'backup'),
        ],
      },
      {
        title: 'One member down, still writing',
        body: `<p>The node running etcd-3 fails. Two of three members remain, still a majority, so the leader keeps committing writes: the new <code>job</code> object lands on etcd-1 and etcd-2.</p>
<p>A cluster of <code>n</code> members survives <code>(n − 1) / 2</code> failures, rounded down: 3 members survive 1, 5 survive 2. A fourth member adds nothing, since 4 still need 3 for a majority. That is why control planes run an odd number, and the Kubernetes docs recommend five in production.</p>`,
        code: `etcdctl member list --write-out=table
# one row per member: ID, STATUS, NAME, PEER ADDRS ...   (kind lists one)`,
        blocks: [
          api(true),
          ...nodes([true, true, false], [2]),
          ...recs(0, { ...COMPACTED, cm: 'ok', job: 'ok' }, ['job']),
          ...recs(1, { ...COMPACTED, cm: 'ok', job: 'ok' }, ['job']),
          ...recs(2, { ns: 'down', dep: 'down', pod: 'down', cm: 'down' }),
          snap(),
        ],
        links: [write],
        rows: [
          member(0, 'leader', 'stored job, committed', 'live', 'healthy'),
          member(1, 'follower', 'stored job: 2 of 3', 'live', 'healthy'),
          member(2, 'down', 'no answer', 'dead', 'lost'),
          row(['snapshot.db', 'saved', 'has no job'], 'frozen', 'backup'),
        ],
      },
      {
        title: 'Two down: no majority, no change',
        body: `<p>Now etcd-2 fails as well. One member out of three is not a majority, so nothing can be committed. Every change sent to the API server fails after a timeout: no deploy, no scale, no new pod scheduled.</p>
<p>Pods that already run keep running, because the kubelets do not need etcd to keep containers alive. But the cluster can no longer react to anything. If the lost members come back, etcd recovers by itself. If their disks are gone for good, only the snapshot is left.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'Now etcd-2 fails as well, leaving one member of three. What happens to a <code>kubectl scale</code> sent to the API server?',
          options: [
            'etcd-1 commits it on its own',
            'The API server holds it for later',
            'It fails: nothing can be committed',
          ],
          answer: 2,
          explain:
            'One member of three is not a majority, so etcd-1 cannot commit anything, and every change through the API server fails until a majority is back.',
        },
        code: `kubectl get --raw='/readyz?verbose' | grep etcd
# [+]etcd ok        on a healthy cluster
# [-]etcd failed    when etcd cannot answer   (for example)`,
        blocks: [
          api(true),
          ...nodes([true, false, false], [1]),
          ...recs(0, { ...COMPACTED, cm: 'ok', job: 'ok' }),
          ...recs(1, { ns: 'down', dep: 'down', pod: 'down', cm: 'down', job: 'down' }),
          ...recs(2, { ns: 'down', dep: 'down', pod: 'down', cm: 'down' }),
          snap(),
        ],
        rows: [
          member(0, 'no leader', '1 of 3: no quorum', 'warning', 'stuck'),
          member(1, 'down', 'disk lost', 'dead', 'lost'),
          member(2, 'down', 'disk lost', 'dead', 'lost'),
          row(['snapshot.db', 'saved', 'the way back'], 'frozen', 'backup'),
        ],
      },
      {
        title: 'Restore starts a new cluster',
        body: `<p><code>etcdutl snapshot restore</code> writes a fresh data directory from the snapshot, with a new cluster ID, so the restored members can never join the old cluster by mistake. etcd 3.6 removed the older <code>etcdctl snapshot restore</code>, and the etcd image kind and kubeadm use has no <code>etcdutl</code>; it comes in the etcd release archive.</p>
<p>Stop every API server first, restore each member, then restart them. Everything written after the snapshot, <code>job</code> here, is lost.</p>`,
        ask: {
          kind: 'pick',
          prompt: 'The cluster is rebuilt from the snapshot. Which key on etcd-1 will not come back?',
          answer: 'm1-job',
          explain:
            'The snapshot was saved before <code>job</code> was written, so a restore brings back every key except <code>job</code>.',
        },
        code: `# on each control-plane node, with etcdutl from the etcd release archive
etcdutl snapshot restore etcd-snapshot.db --data-dir /var/lib/etcd-restored
# then point etcd's static pod manifest at the new directory`,
        blocks: [api(), ...nodes(), ...all({ ...COMPACTED, cm: 'ok' }), snap(true)],
        rows: [
          member(0, 'leader', 'new cluster ID, from the snapshot', 'live', 'restored'),
          member(1, 'follower', 'new cluster ID, from the snapshot', 'live', 'restored'),
          member(2, 'follower', 'new cluster ID, from the snapshot', 'live', 'restored'),
          row(['job', 'lost', 'written after the snapshot'], 'dead', 'gone'),
        ],
      },
    ],
  },
  takeaways: [
    'etcd holds every object of the cluster as a key under /registry/; the API server is the only component that talks to it.',
    'A write commits once a majority of members has it: 3 members survive 1 failure, 5 survive 2, and an even number adds nothing.',
    'Without a majority nothing can change: running pods keep running, but no deploy, scale or scheduling succeeds.',
    'The API server compacts old versions every 5 minutes by default; the database has a 2 GiB quota by default, and defrag returns freed space one member at a time.',
    'etcdctl snapshot save makes the backup; etcdutl snapshot restore builds a new cluster from it, and everything written after the snapshot is lost.',
  ],
  further: [
    {
      label: 'Kubernetes: operating etcd clusters for Kubernetes',
      href: 'https://kubernetes.io/docs/tasks/administer-cluster/configure-upgrade-etcd/',
    },
    { label: 'etcd: disaster recovery', href: 'https://etcd.io/docs/v3.6/op-guide/recovery/' },
    {
      label: 'etcd: maintenance (compaction, defragmentation, quota)',
      href: 'https://etcd.io/docs/v3.6/op-guide/maintenance/',
    },
    { label: 'etcd FAQ: failure tolerance', href: 'https://etcd.io/docs/v3.6/faq/' },
  ],
};

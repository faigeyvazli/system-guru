import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: two floors. The back floor has one place per node; the nodes themselves stand behind it as pillars (cp is
 * the control-plane node, w1..w3 are workers; w3 joins in step 3), each straight above its place on screen. The pod
 * on each place is that node's kube-proxy pod (label kp), made by the kube-proxy DaemonSet. The front floor holds the pods of Jobs, labelled with the Job's
 * name: pi, then batch (bat), then fail, then the CronJob's runs (tick). Teal is running, amber starting, grey
 * completed, grey-red failed. A default kind cluster has one node; the stage draws three or four so the pattern
 * shows.
 */

const JY = 3;
const NODES = ['cp', 'w1', 'w2', 'w3'];

const node = (i: number, focus = false) =>
  pillar(`node-${i}`, i - 1.62, -1.62, NODES[i], { kind: K.node, h: 1, focus });
const proxy = (i: number, opts: { starting?: boolean; focus?: boolean } = {}): Block =>
  tup(`kp-${i}`, i + 1, opts.starting ? K.pending : K.pod, 'kp', { focus: opts.focus });

/** The cluster's nodes and their kube-proxy pods: three nodes, or four once w3 has joined. */
const cluster = (opts: { four?: boolean; focusPods?: boolean; newFocus?: boolean } = {}): Block[] => {
  const n = opts.four ? 4 : 3;
  const out: Block[] = [];
  for (let i = 0; i < n; i++) {
    const isNew = i === 3;
    out.push(node(i, isNew && opts.newFocus));
    out.push(proxy(i, { starting: isNew && opts.newFocus, focus: opts.focusPods || (isNew && opts.newFocus) }));
  }
  return out;
};

type J = 'run' | 'starting' | 'done' | 'failed';
const JKIND: Record<J, Block['kind']> = { run: K.pod, starting: K.pending, done: K.other, failed: K.gone };
const jobPod = (id: string, tile: number, label: string, s: J, focus = false): Block =>
  tup(id, tile, JKIND[s], label, { y0: JY, focus });

const dsRow = (nodes: number, note: string): InspectorRow =>
  row(['DaemonSet kube-proxy', `${nodes} (one per node)`, `${nodes}`, note], 'live', 'running');

export const lesson: Lesson = {
  slug: 'daemonsets-jobs',
  module: 'workloads',
  title: 'One pod per node, and work that finishes',
  summary:
    'Look at the pod Kubernetes keeps on every node, then run pods that are meant to stop: one that succeeds, six that share the work, one that keeps failing. These are DaemonSets, Jobs and CronJobs.',
  minutes: 11,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['A Deployment is a stack of ReplicaSets', 'How a pod gets a node'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 4, rows: 1, numbers: false, label: 'one per node' },
      { x: 0, y: JY, cols: 5, rows: 1, numbers: false, label: 'pods of Jobs' },
    ],
    legend: legend(
      ['node', 'node'],
      ['pod', 'running'],
      ['pending', 'starting'],
      ['other', 'completed'],
      ['gone', 'failed'],
    ),
    inspector: {
      title: 'Workloads',
      hint: 'from <code>kubectl get ds,jobs</code>; the stage’s cluster has three or four nodes',
      columns: ['object', 'wanted', 'pods now', 'note'],
    },
    steps: [
      {
        title: 'One pod on every node',
        body: `<p>Some programs must run on every node: a network proxy, a log collector, a monitoring agent. A <em>DaemonSet</em> keeps one copy of a pod on each eligible node. Every cluster has one already: <code>kube-proxy</code>, which programs each node's packet rules for Services (<code>kp</code> on the stage).</p>
<p>There is no replica count to set. The count is the number of eligible nodes: 3 on this stage, 1 on a default kind cluster. kind also runs <code>kindnet</code>, its network plugin, as a DaemonSet.</p>`,
        code: `kubectl -n kube-system get daemonset kube-proxy
# NAME         DESIRED   CURRENT   READY   UP-TO-DATE   AVAILABLE   NODE SELECTOR            AGE
# kube-proxy   1         1         1       1            1           kubernetes.io/os=linux   10m
# (1 on a default kind cluster, one per node)`,
        blocks: cluster({ focusPods: true }),
        rows: [dsRow(3, 'every node runs one')],
      },
      {
        title: 'The scheduler still binds them',
        body: `<p>The DaemonSet controller creates one pod per node, and writes the target node into the pod as <em>node affinity</em>: a rule that this pod may run only on the node whose <code>metadata.name</code> matches. Then the default scheduler binds the pod, as it does any other.</p>
<p>So DaemonSet pods go through the same checks as other pods. The controller also adds tolerations, so its pods still land on nodes that are not ready or are marked unschedulable.</p>`,
        code: `kubectl -n kube-system get pods -l k8s-app=kube-proxy -o jsonpath='{.items[0].spec.affinity}{"\\n"}'
# {"nodeAffinity":{"requiredDuringSchedulingIgnoredDuringExecution":{"nodeSelectorTerms":
#   [{"matchFields":[{"key":"metadata.name","operator":"In","values":["kind-control-plane"]}]}]}}}`,
        blocks: cluster({ focusPods: true }),
        rows: [dsRow(3, 'each pod pinned to one node by affinity')],
      },
      {
        title: 'A new node gets one',
        ask: {
          kind: 'choose',
          prompt: 'A fourth node, <code>w3</code>, joins the cluster. What happens to the kube-proxy DaemonSet?',
          options: [
            'It creates a kube-proxy pod for <code>w3</code>',
            'Nothing until someone raises its count to 4',
            'One of its 3 pods moves over to <code>w3</code>',
          ],
          answer: 0,
          explain:
            'The DaemonSet controller watches nodes, sees one without a kube-proxy pod and creates one for it, so its wanted count follows the node count.',
        },
        body: `<p>Add a worker, <code>w3</code>. The DaemonSet controller watches nodes as well as pods. It sees a node without a kube-proxy pod and creates one for it, so DESIRED goes from 3 to 4 without anyone editing the DaemonSet.</p>
<p>The reverse holds too: when a node leaves the cluster, its DaemonSet pods are garbage collected. A <code>nodeSelector</code> or node affinity in the pod template limits which nodes count as eligible, for example only Linux nodes.</p>`,
        code: `kubectl -n kube-system get daemonset kube-proxy -w
# NAME         DESIRED   CURRENT   READY ...
# kube-proxy   3         3         3     ...
# kube-proxy   4         4         3     ...   a node joined; its pod is starting`,
        blocks: cluster({ four: true, newFocus: true }),
        rows: [dsRow(4, 'w3 joined: one more pod')],
      },
      {
        title: 'A Job counts successful pods',
        body: `<p>A Deployment restarts a pod that exits. A <em>Job</em> does the opposite: it runs pods until enough of them exit with code 0, then stops. Each pod that succeeds counts as one completion. The Job needs <code>completions</code> of them, and the default is 1.</p>
<p>This one computes 2,000 digits of pi with Perl. When the pod exits 0, the Job gets the condition <code>Complete</code>. The pod stays, with status <code>Completed</code>, so you can still read its logs.</p>`,
        code: `kubectl create job pi --image=perl:5.34.0 -- perl -Mbignum=bpi -wle 'print bpi(2000)'
kubectl wait --for=condition=complete job/pi --timeout=180s
# job.batch/pi condition met
kubectl logs job/pi | head -c 20
# 3.141592653589793238`,
        blocks: [...cluster({ four: true }), jobPod('pi', 1, 'pi', 'done', true)],
        rows: [dsRow(4, '—'), row(['Job pi', '1 completion', '1 done', 'Complete'], 'neutral', 'complete')],
      },
      {
        title: 'Six completions, two at a time',
        body: `<p>A Job can also split work across pods. Here it needs 6 completions, and <em><code>parallelism</code></em>, the number of pods it runs at once, is 2. Each pod sleeps for 5 seconds and exits 0.</p>
<p>The Job controller keeps 2 pods running until enough have succeeded. On the stage two are done, two are running, and two more will follow. <code>kubectl create job</code> has no flags for these fields, so the Job is applied as JSON.</p>`,
        code: `kubectl apply -f - <<'EOF'
{"apiVersion": "batch/v1", "kind": "Job", "metadata": {"name": "batch"},
 "spec": {"completions": 6, "parallelism": 2, "template": {"spec": {"restartPolicy": "Never",
  "containers": [{"name": "work", "image": "busybox:1.36", "command": ["sleep", "5"]}]}}}}
EOF
kubectl get job batch -o jsonpath='{.status.succeeded} done, {.status.active} running{"\\n"}'
# 2 done, 2 running   (at this moment)`,
        blocks: [
          ...cluster({ four: true }),
          jobPod('pi', 1, 'pi', 'done'),
          jobPod('b1', 2, 'bat', 'done'),
          jobPod('b2', 3, 'bat', 'done'),
          jobPod('b3', 4, 'bat', 'run', true),
          jobPod('b4', 5, 'bat', 'run', true),
        ],
        rows: [
          dsRow(4, '—'),
          row(['Job pi', '1 completion', '1 done', 'Complete'], 'neutral', 'complete'),
          row(['Job batch', '6, 2 at a time', '2 done, 2 running', 'running'], 'live', 'running'),
        ],
      },
      {
        title: 'A failed pod is replaced',
        body: `<p>Now a Job whose command always exits 1. A Job's pod template must set <em><code>restartPolicy</code></em> to <code>Never</code> or <code>OnFailure</code>; <code>Always</code> is rejected. With <code>OnFailure</code>, the kubelet restarts the container inside the same pod.</p>
<p>With <code>Never</code>, as here, the failed pod stays on the stage as Failed and the Job controller creates a new pod. It waits first: 10 seconds after the first failure, then 20, then 40, doubling each time.</p>`,
        code: `kubectl apply -f - <<'EOF'
{"apiVersion": "batch/v1", "kind": "Job", "metadata": {"name": "fail"},
 "spec": {"backoffLimit": 2, "template": {"spec": {"restartPolicy": "Never",
  "containers": [{"name": "work", "image": "busybox:1.36", "command": ["sh", "-c", "exit 1"]}]}}}}
EOF
kubectl get pods -l batch.kubernetes.io/job-name=fail
# fail-7xk2p   0/1   Error               0   15s
# fail-q9m4d   0/1   ContainerCreating   0   2s    (names are examples)`,
        blocks: [
          ...cluster({ four: true }),
          jobPod('f1', 1, 'fail', 'failed', true),
          jobPod('f2', 2, 'fail', 'starting', true),
        ],
        rows: [dsRow(4, '—'), row(['Job fail', '1 completion', '1 failed, 1 starting', 'retrying'], 'new', 'retrying')],
      },
      {
        title: 'Too many failures fail the Job',
        body: `<p>The Job stops retrying once its failed pods outnumber <em><code>backoffLimit</code></em>. The default is 6, so a Job gets one try plus 6 retries. This one sets 2, so the third failed pod ends it.</p>
<p>The Job gets the condition <code>Failed</code> with reason <code>BackoffLimitExceeded</code>, and no new pod starts. <code>activeDeadlineSeconds</code> is a second limit, a time limit on the whole Job; it wins over <code>backoffLimit</code> when both are set.</p>`,
        code: `kubectl get job fail -o jsonpath='{.status.conditions[?(@.type=="Failed")].reason}{"\\n"}'
# BackoffLimitExceeded
kubectl get pods -l batch.kubernetes.io/job-name=fail
# three pods, all Error`,
        blocks: [
          ...cluster({ four: true }),
          jobPod('f1', 1, 'fail', 'failed'),
          jobPod('f2', 2, 'fail', 'failed'),
          jobPod('f3', 3, 'fail', 'failed', true),
        ],
        rows: [
          dsRow(4, '—'),
          row(['Job fail', '1 completion', '3 failed', 'BackoffLimitExceeded'], 'warning', 'failed'),
        ],
      },
      {
        title: 'Finished Jobs stay until removed',
        ask: {
          kind: 'choose',
          prompt: 'The Job <code>fail</code> has failed for good. If nobody touches it, when is it deleted?',
          options: [
            'At once, together with its pods',
            'After 600 seconds, the default timer',
            'Never, until someone deletes it',
          ],
          answer: 2,
          explain:
            'A finished Job and its pods stay so you can read status and logs; <code>ttlSecondsAfterFinished</code>, a timer that deletes them, is unset by default.',
        },
        body: `<p>A finished Job is not deleted on its own, and neither are its pods. They stay so you can read status and logs, and they pile up. <em><code>ttlSecondsAfterFinished</code></em> sets a timer that starts when the Job becomes <code>Complete</code> or <code>Failed</code>.</p>
<p>When it runs out, the TTL-after-finished controller deletes the Job, and the garbage collector deletes its pods with it. The field is unset by default, and you can add it to a Job that has already finished.</p>`,
        code: `kubectl patch job fail -p '{"spec":{"ttlSecondsAfterFinished":30}}'
sleep 40; kubectl get job fail
# Error from server (NotFound): jobs.batch "fail" not found`,
        blocks: [...cluster({ four: true })],
        rows: [dsRow(4, '—'), row(['Job fail', '—', '—', 'deleted 30 s after it failed'], 'unused', 'deleted')],
      },
      {
        title: 'A CronJob makes Jobs on schedule',
        body: `<p>A <em>CronJob</em> creates a Job at times written in cron syntax. This one runs <code>date</code> every minute, as Jobs named <code>tick-</code> followed by a number from the scheduled time.</p>
<p>It keeps the last 3 successful and the last 1 failed Jobs by default, and lets runs overlap unless <code>concurrencyPolicy</code> says <code>Forbid</code> or <code>Replace</code>. The docs say "approximately once" per scheduled time, so a run can be missed or, rarely, doubled. Write the work so a repeat does no harm.</p>`,
        code: `kubectl create cronjob tick --image=busybox:1.36 --schedule='*/1 * * * *' -- date
sleep 130; kubectl get jobs -o name
# job.batch/tick-29573400
# job.batch/tick-29573401   (the numbers are examples)`,
        blocks: [...cluster({ four: true }), jobPod('t1', 1, 'tick', 'done'), jobPod('t2', 2, 'tick', 'run', true)],
        rows: [
          dsRow(4, '—'),
          row(['CronJob tick', 'a Job every minute', '1 done, 1 running', 'keeps 3 done, 1 failed'], 'key', 'object'),
        ],
      },
    ],
  },
  takeaways: [
    'A DaemonSet keeps one pod on every eligible node; nodes that join get one, nodes that leave lose theirs.',
    'The DaemonSet controller pins each pod to its node with node affinity, and the default scheduler binds it.',
    'A Job runs pods until completions of them exit 0, at most parallelism at a time; restartPolicy must be Never or OnFailure.',
    'Failed pods are retried with a growing delay until failures exceed backoffLimit (default 6); then the Job is Failed.',
    'Finished Jobs and their pods stay until deleted or until ttlSecondsAfterFinished; a CronJob creates Jobs on a schedule.',
  ],
  further: [
    { label: 'Kubernetes: DaemonSet', href: 'https://kubernetes.io/docs/concepts/workloads/controllers/daemonset/' },
    { label: 'Kubernetes: Jobs', href: 'https://kubernetes.io/docs/concepts/workloads/controllers/job/' },
    {
      label: 'Kubernetes: automatic cleanup for finished Jobs',
      href: 'https://kubernetes.io/docs/concepts/workloads/controllers/ttlafterfinished/',
    },
    { label: 'Kubernetes: CronJob', href: 'https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/' },
  ],
};

import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: two rows of time, read left to right. The back floor holds the container's runs, one tile per run of the
 * same container in the pod `crash` (busybox, exits with code 1 after 5 seconds); a crashed run is labelled with its
 * exit code. The front floor holds the wait the kubelet keeps before the next run: tile n is the wait after run n.
 * The kubelet stands beside the runs. Waits are the kubelet's default back-off: 0, 10, 20, 40, 80, 160, 300 seconds.
 */

const WY = 3;
const WAIT = ['0s', '10s', '20s', '40s', '80s', '160s', '300s'];

/** Runs 1..crashed have exited with code 1; `running` adds the next run, still going. */
const runs = (crashed: number, running = false, focus: number[] = []): Block[] => [
  ...Array.from({ length: crashed }, (_, i) => tup(`r${i + 1}`, i + 1, K.gone, '1', { focus: focus.includes(i + 1) })),
  ...(running ? [tup(`r${crashed + 1}`, crashed + 1, K.pod, 'run', { focus: focus.includes(crashed + 1) })] : []),
];

/** The waits after runs 1..n; the last one is the wait in progress unless `done`. */
const waits = (n: number, done = false): Block[] =>
  WAIT.slice(0, n).map((label, i) => tup(`w${i + 1}`, i + 1, K.later, label, { y0: WY, focus: !done && i === n - 1 }));

const kubelet = (focus = false) => pillar('kubelet', -1.5, 0.1, 'kubelet', { kind: K.control, h: 1.2, focus });

const run = (n: number, wait: string, state: 'gone' | 'live' | 'waiting'): InspectorRow =>
  row(
    [`${n}`, state === 'live' ? '—' : '1', wait, state === 'live' ? 'Running' : 'Terminated'],
    state === 'live' ? 'live' : state === 'waiting' ? 'new' : 'dead',
    state === 'live' ? 'running' : state === 'waiting' ? 'backing off' : 'exited',
  );

/** Inspector rows for runs 1..crashed; the last wait is in progress unless a run follows it. */
const history = (crashed: number, running = false): InspectorRow[] => [
  ...Array.from({ length: crashed }, (_, i) =>
    run(i + 1, WAIT[i] ?? '300s', !running && i === crashed - 1 ? 'waiting' : 'gone'),
  ),
  ...(running ? [run(crashed + 1, '—', 'live')] : []),
];

export const lesson: Lesson = {
  slug: 'crashloop',
  module: 'health',
  title: 'Why a pod keeps restarting',
  summary:
    'Run a container that exits after 5 seconds and watch the kubelet start it again, waiting longer each time, up to five minutes. Then read why it died from the run before. This is the restart policy and CrashLoopBackOff.',
  minutes: 10,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['What runs on every node', 'Ready is not the same as alive'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 7, rows: 1, label: 'runs of the container' },
      { x: 0, y: WY, cols: 7, rows: 1, numbers: false, label: 'wait before the next run' },
    ],
    legend: legend(['pod', 'running'], ['gone', 'exited (exit code)'], ['later', 'back-off wait']),
    inspector: {
      title: 'Runs of the container',
      hint: 'from <code>kubectl describe pod crash</code>; waits are the kubelet’s defaults',
      columns: ['run', 'exit code', 'wait after', 'container state'],
    },
    steps: [
      {
        title: 'A container that exits',
        body: `<p>Start a pod whose only container prints a line, sleeps 5 seconds and exits. When a process ends it returns an <em>exit code</em>, a number from 0 to 255: 0 means success, anything else means failure. This one returns 1.</p>
<p>Many real crashes look like this from the outside: a missing setting, a database that refuses the connection, a bug at startup. The process ends, and the container ends with it, because a container lives exactly as long as its main process.</p>`,
        code: `kubectl run crash --image=busybox -- sh -c 'echo starting; sleep 5; exit 1'
kubectl get pod crash
# NAME    READY   STATUS    RESTARTS   AGE
# crash   1/1     Running   0          3s`,
        blocks: [kubelet(), ...runs(0, true, [1])],
        rows: history(0, true),
      },
      {
        title: 'The restart policy decides',
        body: `<p>The container exits. What happens next depends on the pod's <em>restart policy</em>, <code>spec.restartPolicy</code>. <code>Always</code>, the default, restarts it after any exit. <code>OnFailure</code> restarts it only after a non-zero exit code. <code>Never</code> leaves it stopped.</p>
<p>Pods of a Deployment may only use <code>Always</code>; Jobs use <code>OnFailure</code> or <code>Never</code>. The kubelet restarts the container inside the same pod on the same node. It is not a new pod: name, IP and volumes stay. The first restart comes at once.</p>`,
        code: `kubectl get pod crash -o jsonpath='{.spec.restartPolicy}'
# Always`,
        blocks: [kubelet(true), ...runs(1, true, [2]), ...waits(1, true)],
        rows: history(1, true),
      },
      {
        title: 'Each wait doubles',
        body: `<p>The second run also exits after 5 seconds. Now the kubelet waits before it starts the container again: 10 seconds, then 20, then 40. This growing pause is the <em>back-off</em>, and it doubles after each crash.</p>
<p>It protects the node and the things the app talks to. Without it, a container that crashes at once would restart hundreds of times a minute, each time pulling its config, opening connections and writing logs. The <code>RESTARTS</code> column counts every restart.</p>`,
        code: `kubectl get pod crash -w
# crash   0/1   Error              2 (15s ago)   40s
# crash   0/1   CrashLoopBackOff   2 (12s ago)   52s   (times are examples)`,
        blocks: [kubelet(true), ...runs(4), ...waits(4)],
        rows: history(4),
      },
      {
        title: 'CrashLoopBackOff is a waiting reason',
        ask: {
          kind: 'choose',
          prompt: 'The container is waiting out the 40-second pause. What is the pod’s phase now?',
          options: ['<code>CrashLoopBackOff</code>', '<code>Failed</code>', '<code>Running</code>'],
          answer: 2,
          explain:
            '<code>CrashLoopBackOff</code> is the container’s waiting reason; the pod’s phase stays <code>Running</code>, which includes a container that is restarting.',
        },
        body: `<p>During a wait, <code>kubectl get pods</code> shows the status <code>CrashLoopBackOff</code>. It is not a pod phase: the pod's phase is still <code>Running</code>. It is the <em>waiting reason</em> of the container, which is in the state <code>Waiting</code> until the kubelet starts it again.</p>
<p>A container is always in one of three states: <code>Waiting</code>, <code>Running</code> or <code>Terminated</code>. The <code>STATUS</code> column of <code>kubectl get pods</code> shows whichever is most telling, so it can flip between <code>Error</code> and <code>CrashLoopBackOff</code>.</p>`,
        code: `kubectl get pod crash -o jsonpath='{.status.phase} {.status.containerStatuses[0].state.waiting.reason}'
# Running CrashLoopBackOff`,
        blocks: [kubelet(), ...runs(4), ...waits(4)],
        rows: history(4),
      },
      {
        title: 'The wait stops at five minutes',
        body: `<p>The wait doubles up to a cap of 300 seconds: 80, 160, then 300 rather than 320. From then on the container gets one try every 5 minutes, for as long as the pod exists. The default <em>back-off cap</em> is 300 seconds in every version from 1.33 to 1.37.</p>
<p>Two newer kubelet settings can lower it. <code>maxContainerRestartPeriod</code>, under <code>crashLoopBackOff</code> in the kubelet's config, sets a per-node cap; its feature gate became beta and on in 1.35. The alpha gate <code>ReduceDefaultCrashLoopBackOffDecay</code> (1.33) starts at 1 second and caps at 60. A default kind cluster sets neither.</p>`,
        code: `docker exec kind-control-plane grep -i crashloop /var/lib/kubelet/config.yaml
# (no output: the kubelet uses the defaults, 10 s doubling to 300 s)`,
        blocks: [kubelet(true), ...runs(7), ...waits(7)],
        rows: history(7),
      },
      {
        title: 'Last State keeps the evidence',
        ask: {
          kind: 'pick',
          prompt:
            'The kubelet is waiting out the 300-second pause. <code>kubectl describe pod</code> shows a Last State with exit code 1. Which run does it describe?',
          answer: 'r7',
          explain:
            'Last State is how the run before the current one ended, so during a wait it is the run that crashed most recently, run 7.',
        },
        body: `<p>Kubernetes keeps the facts of the last run. <code>kubectl describe pod</code> shows the current <code>State</code>, the <em>Last State</em> (how the run before ended, with its exit code and its start and finish times) and the <code>Restart Count</code>.</p>
<p>Read it from the top: <code>Waiting</code> with <code>CrashLoopBackOff</code> means a wait is in progress; <code>Terminated</code>, <code>Error</code>, exit code 1 says the app chose to stop. The events at the bottom repeat <code>Back-off restarting failed container</code> for every wait.</p>`,
        code: `kubectl describe pod crash
#     State:          Waiting
#       Reason:       CrashLoopBackOff
#     Last State:     Terminated
#       Reason:       Error
#       Exit Code:    1
#     Restart Count:  6   (abridged)`,
        blocks: [kubelet(), ...runs(7, false, [7]), ...waits(7)],
        rows: history(7),
      },
      {
        title: 'Logs of the run before',
        body: `<p>The exit code tells you that it failed, the logs tell you why. During a wait the container is not running, and the new run has written nothing yet. <code>kubectl logs --previous</code> reads the logs of the <em>previous container</em>, the run that crashed last.</p>
<p><code>kubectl logs</code> reaches only the current run and the one before it, not older runs. Once the pod is deleted, the node removes its logs, so copy the lines you need first. Here the app printed only <code>starting</code>; a real app usually prints the error that ended it.</p>`,
        code: `kubectl logs crash --previous
# starting`,
        blocks: [kubelet(), ...runs(7, false, [7]), ...waits(7)],
        rows: history(7),
      },
      {
        title: 'Exit code 137 means killed',
        body: `<p>Exit codes above 128 mean a signal ended the process: the code is 128 plus the <em>signal number</em>. 137 is 128 + 9, <code>SIGKILL</code>, which no process can catch. 143 is 128 + 15, <code>SIGTERM</code>, a request to stop.</p>
<p>137 with the reason <code>OOMKilled</code> means the kernel killed the process for using more memory than its limit. 137 with <code>Error</code> often means something else sent <code>SIGKILL</code>, such as the kubelet when a stop took longer than the grace period. Exit code 1 is the app's own choice.</p>`,
        code: `kubectl get pod crash -o jsonpath='{.status.containerStatuses[0].lastState.terminated.exitCode} {.status.containerStatuses[0].lastState.terminated.reason}'
# 1 Error`,
        blocks: [kubelet(), ...runs(7, false, [1, 2, 3, 4, 5, 6, 7]), ...waits(7)],
        rows: history(7),
      },
      {
        title: 'Ten quiet minutes reset it',
        body: `<p>The back-off belongs to this container in this pod on this node. Once a run lasts 10 minutes without a crash, the kubelet forgets the back-off, and the next crash is treated as the first one again. The 10 minutes are twice the 5-minute cap.</p>
<p>Restarting never fixes a bug, so fix the cause. A pod's command cannot be changed in place: delete the pod and create a fixed one. In a Deployment, change the template; the new pods start with no restart history.</p>`,
        code: `kubectl delete pod crash
kubectl run crash --image=busybox -- sh -c 'echo starting; sleep 3600'
kubectl get pod crash
# crash   1/1     Running   0          5s`,
        blocks: [kubelet(), tup('r8', 1, K.pod, 'ok', { focus: true })],
        rows: [row(['1', '—', '—', 'Running'], 'live', 'running')],
      },
    ],
  },
  takeaways: [
    'The restart policy decides whether a container that exits starts again: Always (the default), OnFailure or Never.',
    'The kubelet restarts the container in the same pod at once, then after 10, 20, 40 … seconds, capped at 300 seconds by default.',
    'CrashLoopBackOff is a container’s waiting reason during that pause, not a pod phase; the phase stays Running.',
    'kubectl describe shows the Last State and exit code; kubectl logs --previous shows what the crashed run printed.',
    'Exit codes above 128 are 128 plus a signal: 137 is SIGKILL (OOMKilled if the memory limit was hit), 143 is SIGTERM.',
  ],
  further: [
    {
      label: 'Kubernetes: pod lifecycle, container restarts',
      href: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#restart-policy',
    },
    {
      label: 'kubelet back-off source (doBackOff)',
      href: 'https://github.com/kubernetes/kubernetes/blob/master/pkg/kubelet/kuberuntime/kuberuntime_manager.go',
    },
    {
      label: 'KEP-4603: tune CrashLoopBackOff',
      href: 'https://github.com/kubernetes/enhancements/tree/master/keps/sig-node/4603-tune-crashloopbackoff',
    },
  ],
};

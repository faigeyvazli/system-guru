import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: the php-apache Deployment's replicas as a row of ten tiles, one per allowed replica (the HPA's maxReplicas is
 * 10). A pod's label is its CPU use as a share of its 200m request. Pods p1..p6 keep their ids. Behind the row stand
 * the load generator, metrics-server and the HPA controller; links show who reads or sends to whom. A flat "later"
 * block marks the scale-down stabilization window in step 8. Percentages are examples.
 */

type Look = 'run' | 'new' | 'ending';
const KIND = { run: K.pod, new: K.pending, ending: K.ending } as const;

/** Pods p1..pn with their CPU labels; `looks` defaults to running. */
const pods = (labels: string[], looks: Look[] = [], focus: number[] = []): Block[] =>
  labels.map((l, i) => tup(`p${i + 1}`, i + 1, KIND[looks[i] ?? 'run'], l, { focus: focus.includes(i + 1) }));
const same = (n: number, label: string) => Array.from({ length: n }, () => label);

const load = (focus = false) => pillar('load', 2.2, -1.9, 'load', { kind: K.client, h: 1.2, focus });
const metrics = (focus = false) => pillar('metrics', 5.2, -1.9, 'metrics', { kind: K.control, h: 1.2, focus });
const hpa = (focus = false) => pillar('hpa', 8.2, -1.9, 'HPA', { kind: K.control, h: 1.4, focus });
const link = (from: string, to: string): Link => ({ id: `${from}-${to}`, from, to, kind: 'points' });

/** The scale-down stabilization window, lying on the empty tiles 7–10. */
const windowBlock = (focus = false): Block => ({
  id: 'window',
  x: 6.14,
  y: 0.14,
  w: 3.72,
  d: 0.72,
  h: 0.08,
  kind: K.later,
  label: 'wait 5 min',
  focus,
});

const r = (replicas: string, cpu: string, sum: string, next: string, state: InspectorRow['state'], pill: string) =>
  row([replicas, cpu, sum, next], state, pill);

export const lesson: Lesson = {
  slug: 'autoscaling',
  module: 'resources',
  title: 'Adding pods when load grows',
  summary:
    'Point load at one pod and watch a controller compare its CPU use with a target every 15 seconds, add pods until the average fits, then wait five minutes before taking them away. This is the HorizontalPodAutoscaler.',
  minutes: 12,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: [
    'Requests reserve, limits cap',
    'Controllers keep fixing the difference',
    'A Deployment is a stack of ReplicaSets',
  ],
  scene: {
    cols: 10,
    rows: 1,
    floorLabel: 'php-apache replicas · max 10',
    legend: legend(
      ['pod', 'running'],
      ['pending', 'starting'],
      ['ending', 'terminating'],
      ['later', 'waiting'],
      ['client', 'load'],
      ['control', 'component'],
    ),
    inspector: {
      title: 'The autoscaler’s view',
      hint: 'from <code>kubectl get hpa php-apache -o yaml</code>; CPU as a share of the 200m request, example values',
      columns: ['replicas', 'average CPU', 'formula', 'desired'],
    },
    steps: [
      {
        title: 'A target, not a replica count',
        body: `<p>The Deployment <code>php-apache</code> runs one pod that requests 200m CPU. A <em>HorizontalPodAutoscaler</em> (HPA) is an object that sets its replica count for you: keep the average CPU near 50% of the request, with at least 1 pod and at most 10.</p>
<p>The HPA controller, part of <code>kube-controller-manager</code>, does the work. It changes only the <code>replicas</code> field of the Deployment, through its <code>scale</code> subresource; the Deployment and its ReplicaSet do the rest.</p>`,
        code: `kubectl apply -f https://k8s.io/examples/application/php-apache.yaml
kubectl autoscale deployment php-apache --cpu=50% --min=1 --max=10
# kubectl older than 1.34: --cpu-percent=50`,
        blocks: [hpa(true), ...pods(['?'])],
        rows: [r('1', 'unknown', '—', '—', 'new', 'no metrics')],
      },
      {
        title: 'kind ships no metrics',
        body: `<p>The HPA reads CPU use from the <em>resource metrics API</em>, <code>metrics.k8s.io</code>. A separate add-on, metrics-server, serves it: it asks every kubelet for CPU and memory figures, every 15 seconds in its default manifest. kind does not install it, so the HPA shows the target as unknown.</p>
<p>Install it, then let it skip checking the kubelets' certificates, which on kind are self-signed. Do that only on a test cluster.</p>`,
        code: `kubectl apply -f https://github.com/kubernetes-sigs/metrics-server/releases/latest/download/components.yaml
kubectl -n kube-system patch deployment metrics-server --type=json \\
  -p '[{"op":"add","path":"/spec/template/spec/containers/0/args/-","value":"--kubelet-insecure-tls"}]'`,
        blocks: [metrics(true), hpa(), ...pods(['?'])],
        rows: [r('1', 'unknown', '—', '—', 'new', 'no metrics')],
      },
      {
        title: 'Use as a share of request',
        body: `<p>Metrics in, the HPA computes <em>utilization</em>: CPU used divided by CPU requested, averaged over the pods. The idle pod uses close to 0 of its 200m, so 0%. The 50% target therefore means 100m per pod.</p>
<p>Because the share is of the request, a pod whose container sets no CPU request has no utilization, and the HPA takes no action on that metric. Requests matter here as much as for the scheduler.</p>`,
        code: `kubectl get hpa php-apache -o jsonpath='{.status.currentMetrics[0].resource.current.averageUtilization}'
# 0`,
        blocks: [metrics(true), hpa(), ...pods(['0%'], [], [1])],
        links: [link('metrics', 'p1')],
        rows: [r('1', '0%', 'ceil(1 × 0 / 50) → min 1', '1', 'live', 'steady')],
      },
      {
        title: 'Load arrives',
        body: `<p>A second pod sends requests to the <code>php-apache</code> Service in a loop. Each request burns CPU, and the one pod climbs to 250%: 500m, which is its CPU limit. It cannot go higher, so it is throttled and real demand may be larger still.</p>
<p>Nothing changes yet. The HPA does not react to events; it wakes up on a timer, reads the metrics again and recomputes.</p>`,
        code: `kubectl run -i --tty load-generator --rm --image=busybox:1.28 --restart=Never -- \\
  /bin/sh -c "while sleep 0.01; do wget -q -O- http://php-apache; done"`,
        blocks: [load(true), metrics(), hpa(), ...pods(['250%'], [], [1])],
        links: [link('load', 'p1')],
        rows: [r('1', '250%', '—', '—', 'warning', 'over target')],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'The target is 50% and the one pod runs at 250% of its request. How many replicas will the HPA ask for on its next run?',
          options: [
            '2, one more pod per run',
            '5, so the average comes down to 50%',
            '10, its maximum, until load drops',
          ],
          answer: 1,
          explain:
            'Desired replicas = ceil(1 × 250 ÷ 50) = 5, and the default scale-up policy allows adding up to 4 pods per 15 seconds, so all four start at once.',
        },
        title: 'Every 15 s, one formula',
        body: `<p>Every 15 seconds by default (the <code>--horizontal-pod-autoscaler-sync-period</code> flag) the controller runs one formula: desired replicas = ceil(current replicas × current metric ÷ target). Here ceil(1 × 250 ÷ 50) = 5.</p>
<p>The default scale-up policy allows, per 15 seconds, adding 4 pods or doubling, whichever is more, so 5 is allowed at once. The HPA writes 5 into the Deployment, and four new pods start.</p>`,
        code: `kubectl get hpa php-apache -o jsonpath='{.status.desiredReplicas}'
# 5`,
        blocks: [
          load(),
          metrics(),
          hpa(true),
          ...pods(['250%', 'new', 'new', 'new', 'new'], ['run', 'new', 'new', 'new', 'new'], [2, 3, 4, 5]),
        ],
        links: [link('hpa', 'metrics')],
        rows: [r('1', '250%', 'ceil(1 × 250 / 50)', '5', 'new', 'scale up')],
      },
      {
        title: 'One more round',
        body: `<p>The four new pods start and the Service spreads the load over five. While a pod starts, the HPA sets aside its first CPU samples (the defaults are a 5-minute initialization period and a 30-second readiness delay), so a burst during startup does not count.</p>
<p>Now the real demand shows: 58% per pod. The formula gives ceil(5 × 58 ÷ 50) = ceil(5.8) = 6, so one more pod.</p>`,
        code: `kubectl get hpa php-apache --watch
# TARGETS shows the average CPU against 50%, REPLICAS moves from 5 to 6`,
        blocks: [
          load(),
          metrics(),
          hpa(true),
          ...pods([...same(5, '58%'), 'new'], ['run', 'run', 'run', 'run', 'run', 'new'], [6]),
        ],
        links: [link('load', 'p3')],
        rows: [r('5', '58%', 'ceil(5 × 58 / 50)', '6', 'new', 'scale up')],
      },
      {
        title: 'Close enough is left alone',
        body: `<p>With six pods the average is 48%. The ratio of metric to target is 0.96, and the controller skips any change while the ratio stays within 0.1 of 1.0, the default <em>tolerance</em>. Small swings do not add and remove pods.</p>
<p>The cluster default comes from <code>--horizontal-pod-autoscaler-tolerance</code>. Since Kubernetes 1.37 an HPA can also set its own tolerance per direction in <code>behavior</code>; in 1.33 to 1.36 that field sits behind a feature gate that is off by default.</p>`,
        code: `kubectl get hpa php-apache -o jsonpath='{.status.currentReplicas} {.status.desiredReplicas}'
# 6 6`,
        blocks: [load(), metrics(), hpa(true), ...pods(same(6, '48%'))],
        rows: [r('6', '48%', '48 / 50 = 0.96, within 0.1', '6', 'live', 'steady')],
      },
      {
        ask: {
          kind: 'choose',
          prompt: 'The load generator stops and every pod drops to 0%. What does the HPA do in the first minute?',
          options: [
            'Removes five pods at once, back to the minimum',
            'Removes one pod per run, every 15 seconds',
            'Keeps all six pods running for now',
          ],
          answer: 2,
          explain:
            'For scaling down the HPA follows the highest recommendation of the last 300 seconds, its default stabilization window, and that is still 6.',
        },
        title: 'Scaling down waits five minutes',
        body: `<p>Stop the load generator and every pod drops to 0%. The formula now says 0, and the minimum makes it 1. But the HPA does not act on that alone: for scaling down it takes the highest recommendation of the last 300 seconds, its <em>stabilization window</em>.</p>
<p>For five minutes that highest value is still 6, so all six pods stay. If the load comes back within the window, nothing was removed for nothing.</p>`,
        code: `kubectl describe hpa php-apache | grep -A3 Conditions
# AbleToScale  True  ScaleDownStabilized  recent recommendations were higher than current one ...`,
        blocks: [metrics(), hpa(true), ...pods(same(6, '0%')), windowBlock(true)],
        rows: [
          r('6', '0%', 'ceil(6 × 0 / 50) → min 1', '1', 'neutral', 'recommended'),
          r('6', '0%', 'highest in 300 s', '6', 'live', 'kept'),
        ],
      },
      {
        title: 'Back to the minimum',
        body: `<p>After five minutes the higher recommendations have aged out. The default scale-down policy lets the HPA remove up to 100% of the pods per 15 seconds, so it goes straight to 1 and five pods terminate.</p>
<p>The <code>behavior</code> field changes all of this per HPA: the window, how many pods or what percentage per period. Scaling to 0 needs <code>minReplicas: 0</code>, works only with object or external metrics, not CPU, and its feature gate is beta and on by default since 1.37.</p>`,
        code: `kubectl get deployment php-apache
# NAME         READY   UP-TO-DATE   AVAILABLE   AGE
# php-apache   1/1     1            1           ...`,
        blocks: [
          metrics(),
          hpa(true),
          ...pods(['0%', ...same(5, '0%')], ['run', 'ending', 'ending', 'ending', 'ending', 'ending'], [2, 3, 4, 5, 6]),
        ],
        rows: [r('6 → 1', '0%', 'window over', '1', 'expiring', 'scale down')],
      },
    ],
  },
  takeaways: [
    'An HPA keeps a metric near a target by changing a workload’s replicas; its controller runs every 15 seconds by default.',
    'desiredReplicas = ceil(currentReplicas × currentMetric ÷ target), and no change happens while the ratio is within the tolerance (0.1 by default).',
    'CPU utilization is a share of the pods’ CPU requests, so pods without requests cannot be scaled on it; the numbers come from metrics-server, which kind does not install.',
    'Scaling up is immediate within its policies; scaling down waits for a 300-second stabilization window by default, and behavior changes both.',
    'Scaling to zero needs object or external metrics; the HPAScaleToZero gate is beta and on by default since Kubernetes 1.37.',
  ],
  further: [
    {
      label: 'Horizontal Pod Autoscaling: algorithm and behavior',
      href: 'https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/',
    },
    {
      label: 'HorizontalPodAutoscaler walkthrough',
      href: 'https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale-walkthrough/',
    },
    { label: 'metrics-server', href: 'https://github.com/kubernetes-sigs/metrics-server' },
    {
      label: 'HPA controller source (pkg/controller/podautoscaler)',
      href: 'https://github.com/kubernetes/kubernetes/tree/master/pkg/controller/podautoscaler',
    },
  ],
};

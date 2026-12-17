import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: one floor of six pod places for the Deployment `web` (replicas: 4). Behind it stand its ReplicaSets as
 * pillars, labelled with the image in their pod template: 1.27 (the first), 1.28, a broken tag. A
 * ReplicaSet scaled to 0 is grey. Pods are labelled with their nginx version: teal is ready, amber is starting or
 * not ready, dashed is terminating. Pod ids: o1..o4 run 1.27, n1..n5 run 1.28, x1..x2 use the broken tag. The
 * sequence follows the Deployment controller's rolling logic (pkg/controller/deployment/rolling.go) with the
 * default maxSurge 25% (1 of 4, rounded up) and maxUnavailable 25% (1 of 4, rounded down).
 */

type S = 'up' | 'starting' | 'ending';
const KIND: Record<S, Block['kind']> = { up: K.pod, starting: K.pending, ending: K.ending };

const pod = (id: string, tile: number, version: string, s: S = 'up', focus = false): Block =>
  tup(id, tile, KIND[s], version, { focus });

const rsPillar = (id: string, x: number, label: string, active: boolean, focus = false) =>
  pillar(id, x, -2.5, label, { kind: active ? K.object : K.other, h: 1.2, focus });

const rs1 = (active: boolean, focus = false) => rsPillar('rs1', 0.2, 'rs 1.27', active, focus);
const rs2 = (active: boolean, focus = false) => rsPillar('rs2', 1.8, 'rs 1.28', active, focus);
const rs3 = (active: boolean, focus = false) => rsPillar('rs3', 3.4, 'rs bad tag', active, focus);

const depRow = (note: string): InspectorRow => row(['web (Deployment)', '—', '4', note], 'key', 'object');
const rsRow = (image: string, replicas: string, ready: string, active: boolean): InspectorRow =>
  row([`ReplicaSet ${image}`, image, replicas, ready], active ? 'live' : 'neutral', active ? 'active' : 'scaled to 0');

export const lesson: Lesson = {
  slug: 'rolling-updates',
  module: 'workloads',
  title: 'Replacing pods without downtime',
  summary:
    'Change the image of a four-pod Deployment and watch the swap one pod at a time: one extra pod allowed, one missing pod allowed, each step gated on readiness. These are rolling updates with maxSurge and maxUnavailable.',
  minutes: 11,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['A Deployment is a stack of ReplicaSets'],
  scene: {
    floors: [{ x: 0, y: 0, cols: 6, rows: 1, numbers: false, label: 'pods of web' }],
    legend: legend(
      ['object', 'ReplicaSet'],
      ['other', 'scaled to 0'],
      ['pod', 'ready'],
      ['pending', 'not ready'],
      ['ending', 'terminating'],
    ),
    inspector: {
      title: 'Rollout of web',
      hint: 'from <code>kubectl get deploy,rs</code>; replicas is the ReplicaSet’s target count',
      columns: ['object', 'image', 'replicas', 'ready'],
    },
    whatIf: {
      label: 'maxUnavailable',
      options: ['25%', '0'],
      steps: {
        1: {
          title: 'Four pods on 1.27, none to spare',
          body: `<p>The Deployment <code>web</code> runs four nginx 1.27 pods from one ReplicaSet. When its pod template changes, the default strategy is a <em>rolling update</em>: replace the pods a few at a time, so some always serve traffic.</p>
<p>Two settings bound how far the rollout may stray from four pods while it works. Both default to <code>25%</code>. Here <code>maxSurge</code> keeps 25% and <code>maxUnavailable</code> is set to 0, so all four must stay available. The two may not both be 0, or the rollout could never move. The next two steps turn each into a pod count.</p>`,
          code: `kubectl create deployment web --image=nginx:1.27 --replicas=4
kubectl patch deployment web -p '{"spec":{"strategy":{"rollingUpdate":{"maxUnavailable":0}}}}'
kubectl get deployment web -o jsonpath='{.spec.strategy}{"\\n"}'
# {"rollingUpdate":{"maxSurge":"25%","maxUnavailable":0},"type":"RollingUpdate"}`,
          blocks: [
            rs1(true, true),
            pod('o1', 1, '1.27'),
            pod('o2', 2, '1.27'),
            pod('o3', 3, '1.27'),
            pod('o4', 4, '1.27'),
          ],
          rows: [depRow('maxSurge 25%, maxUnavailable 0'), rsRow('1.27', '4', '4', true)],
        },
        3: {
          title: 'No pod below four',
          body: `<p>In the same pass, the controller turns to the old ReplicaSet. <em><code>maxUnavailable</code></em> caps how many of the wanted pods may be unavailable. Here it is 0, so all 4 must stay available.</p>
<p>Four old pods are available and the new one is not, so none of them may go. The new ReplicaSet cannot grow either: 4 + 1 = 5 pods is already the cap. This is the cost of 0: the cluster needs room for one extra pod. If no node has room for it, that pod is never scheduled and the rollout stops here.</p>`,
          code: `kubectl get rs -l app=web
# NAME             DESIRED   CURRENT   READY   AGE
# web-6d4cf56db6   1         1         0       4s
# web-7c5ddbdf54   4         4         4       5m`,
          blocks: [
            rs1(true, true),
            rs2(true),
            pod('o1', 1, '1.27'),
            pod('o2', 2, '1.27'),
            pod('o3', 3, '1.27'),
            pod('o4', 4, '1.27', 'up', true),
            pod('n1', 5, '1.28', 'starting'),
          ],
          rows: [depRow('4 available, the minimum'), rsRow('1.27', '4', '4', true), rsRow('1.28', '1', '0', true)],
        },
        4: {
          title: 'Ready opens the next slot',
          body: `<p>Now the rollout waits. The controller moves again only when a new pod becomes <em>ready</em>: its containers run and its readiness probe, if it has one, passes. A pod without a probe counts as ready once its containers start.</p>
<p>The 1.28 pod turns ready, so 5 pods are available, one more than needed. Only now may one 1.27 pod stop: the old ReplicaSet drops to 3, and on the next pass the new one rises to 2. Had the probe never passed, the rollout would have stopped one step earlier, with all four old pods serving.</p>`,
          code: `kubectl rollout status deployment/web
# Waiting for deployment "web" rollout to finish: 2 out of 4 new replicas have been updated...`,
          blocks: [
            rs1(true),
            rs2(true, true),
            pod('o1', 1, '1.27'),
            pod('o2', 2, '1.27'),
            pod('o3', 3, '1.27'),
            pod('o4', 4, '1.27', 'ending', true),
            pod('n1', 5, '1.28', 'up', true),
            pod('n2', 6, '1.28', 'starting', true),
          ],
          rows: [depRow('4 available, 5 asked for'), rsRow('1.27', '3', '3', true), rsRow('1.28', '2', '1', true)],
        },
        6: {
          title: 'Four pods on 1.28',
          body: `<p>The same moves repeat: a new pod becomes ready, one old pod stops, one more new pod starts. It ends when the new ReplicaSet holds 4 ready pods and the old one holds none. At no point were fewer than 4 pods available, and the two ReplicaSets never asked for more than 5 between them.</p>
<p>Each new pod starts only after the one before it is ready, so the swap takes four pod start-ups in a row. <code>kubectl rollout status</code> exits with code 0 at this moment. The old ReplicaSet stays at 0 as history.</p>`,
          code: `kubectl rollout status deployment/web
# deployment "web" successfully rolled out
echo $?
# 0`,
          blocks: [
            rs1(false),
            rs2(true, true),
            pod('n4', 3, '1.28', 'up', true),
            pod('n3', 4, '1.28', 'up', true),
            pod('n1', 5, '1.28'),
            pod('n2', 6, '1.28'),
          ],
          rows: [depRow('rollout complete'), rsRow('1.27', '0', '0', false), rsRow('1.28', '4', '4', true)],
        },
        7: {
          title: 'A bad image stops at one pod',
          body: `<p>Now push a tag that does not exist. The new ReplicaSet gets one pod, the one extra that <code>maxSurge</code> allows, and that pod never becomes ready. With <code>maxUnavailable</code> at 0, no 1.28 pod may stop before a new one is available, so the rollout halts at once. All four 1.28 pods keep serving.</p>
<p>After <em><code>progressDeadlineSeconds</code></em>, 600 by default, the controller marks the Deployment <code>Progressing=False</code> with reason <code>ProgressDeadlineExceeded</code>, and <code>kubectl rollout status</code> exits with an error. Kubernetes only reports this; it does not roll back on its own.</p>`,
          code: `kubectl set image deployment/web nginx=nginx:no-such-tag
kubectl rollout status deployment/web
# Waiting for deployment "web" rollout to finish: 1 out of 4 new replicas have been updated...
# error: deployment "web" exceeded its progress deadline   (once the deadline passes)`,
          blocks: [
            rs1(false),
            rs2(true),
            rs3(true, true),
            pod('x1', 1, 'bad', 'starting', true),
            pod('n4', 3, '1.28'),
            pod('n3', 4, '1.28'),
            pod('n1', 5, '1.28'),
            pod('n2', 6, '1.28'),
          ],
          rows: [
            depRow('Progressing=False after 600 s'),
            rsRow('1.28', '4', '4', true),
            rsRow('no-such-tag', '1', '0', true),
          ],
        },
      },
    },
    steps: [
      {
        title: 'Four pods on 1.27',
        body: `<p>The Deployment <code>web</code> runs four nginx 1.27 pods from one ReplicaSet. When its pod template changes, the default strategy is a <em>rolling update</em>: replace the pods a few at a time, so some always serve traffic.</p>
<p>Two settings bound how far the rollout may stray from four pods while it works. Both default to <code>25%</code>, and both appear in the Deployment's spec. The next two steps turn each percentage into a pod count.</p>`,
        code: `kubectl create deployment web --image=nginx:1.27 --replicas=4
kubectl get deployment web -o jsonpath='{.spec.strategy}{"\\n"}'
# {"rollingUpdate":{"maxSurge":"25%","maxUnavailable":"25%"},"type":"RollingUpdate"}`,
        blocks: [
          rs1(true, true),
          pod('o1', 1, '1.27'),
          pod('o2', 2, '1.27'),
          pod('o3', 3, '1.27'),
          pod('o4', 4, '1.27'),
        ],
        rows: [depRow('maxSurge 25%, maxUnavailable 25%'), rsRow('1.27', '4', '4', true)],
      },
      {
        title: 'One pod above four',
        ask: {
          kind: 'choose',
          prompt:
            'You set the image to 1.28, with both limits at the default <code>25%</code>. What does the controller do first?',
          options: [
            'Starts one 1.28 pod beside the four',
            'Starts four 1.28 pods at once',
            'Stops one 1.27 pod to make room',
          ],
          answer: 0,
          explain:
            'The controller scales the new ReplicaSet up before it scales the old one down, and <code>maxSurge</code> allows one pod above four.',
        },
        body: `<p>Set the image to 1.28. The Deployment controller creates a ReplicaSet for the new template and first tries to scale it up. <em><code>maxSurge</code></em> caps how many pods the ReplicaSets may ask for above the wanted count. 25% of 4 is 1, and the controller rounds this one up, so they may ask for at most 5.</p>
<p>Four already do, so the new ReplicaSet gets one pod. That pod is not ready yet: its image is being pulled and nginx is starting. Nothing old has stopped.</p>`,
        code: `kubectl set image deployment/web nginx=nginx:1.28
kubectl get rs -l app=web
# NAME             DESIRED   CURRENT   READY   AGE
# web-6d4cf56db6   1         1         0       2s     1.28
# web-7c5ddbdf54   4         4         4       5m     1.27
# (hashes and ages are examples)`,
        blocks: [
          rs1(true),
          rs2(true, true),
          pod('o1', 1, '1.27'),
          pod('o2', 2, '1.27'),
          pod('o3', 3, '1.27'),
          pod('o4', 4, '1.27'),
          pod('n1', 5, '1.28', 'starting', true),
        ],
        rows: [depRow('at most 5 asked for'), rsRow('1.27', '4', '4', true), rsRow('1.28', '1', '0', true)],
      },
      {
        title: 'One pod below four',
        body: `<p>In the same pass, the controller scales the old ReplicaSet down. <em><code>maxUnavailable</code></em> caps how many of the wanted pods may be unavailable. 25% of 4 is 1, rounded down this time, so at least 3 pods must stay available.</p>
<p>Four old pods are available and the new one is not, so one old pod may go. The ReplicaSet drops to 3 and one 1.27 pod starts terminating. The two ReplicaSets now ask for 3 + 1 = 4 pods, under the cap of 5, so the next pass raises the new one to 2 at once: <code>maxSurge</code> counts pods asked for, ready or not.</p>`,
        code: `kubectl get rs -l app=web
# NAME             DESIRED   CURRENT   READY   AGE
# web-6d4cf56db6   1         1         0       4s
# web-7c5ddbdf54   3         3         3       5m`,
        blocks: [
          rs1(true, true),
          rs2(true),
          pod('o1', 1, '1.27'),
          pod('o2', 2, '1.27'),
          pod('o3', 3, '1.27'),
          pod('o4', 4, '1.27', 'ending', true),
          pod('n1', 5, '1.28', 'starting'),
        ],
        rows: [depRow('3 available, the minimum'), rsRow('1.27', '3', '3', true), rsRow('1.28', '1', '0', true)],
      },
      {
        title: 'Ready opens the next slot',
        body: `<p>The second 1.28 pod started without waiting. What waits is the next stop. An old pod may go only while at least 3 pods stay available, and a new pod counts only once it is <em>ready</em>: its containers run and its readiness probe, if it has one, passes. A pod without a probe counts as ready once its containers start.</p>
<p>The first 1.28 pod turns ready, so 4 pods are available, one above the minimum of 3. On its next pass the controller scales the old ReplicaSet to 2. A probe that never passes stops the rollout right here.</p>`,
        code: `kubectl rollout status deployment/web
# Waiting for deployment "web" rollout to finish: 2 out of 4 new replicas have been updated...`,
        blocks: [
          rs1(true),
          rs2(true, true),
          pod('o1', 1, '1.27'),
          pod('o2', 2, '1.27'),
          pod('o3', 3, '1.27'),
          pod('n1', 5, '1.28', 'up', true),
          pod('n2', 6, '1.28', 'starting', true),
        ],
        rows: [depRow('4 available, 5 pods'), rsRow('1.27', '3', '3', true), rsRow('1.28', '2', '1', true)],
      },
      {
        title: 'Available means ready long enough',
        body: `<p><code>maxUnavailable</code> counts <em>available</em> pods, not ready ones. A pod is available once it has been ready for <code>minReadySeconds</code> without a container crashing. The default is 0, so ready and available are the same moment.</p>
<p>Set it to 10 and each new pod must stay ready for 10 seconds before it counts, which catches a version that passes its probe and then crashes. The swap continues here: two 1.28 pods are up, a third is starting where the fourth old pod stood.</p>`,
        code: `kubectl explain deployment.spec.minReadySeconds
# Minimum number of seconds for which a newly created pod should be ready
# without any of its container crashing, for it to be considered available.
# Defaults to 0 (pod will be considered available as soon as it is ready)`,
        blocks: [
          rs1(true),
          rs2(true),
          pod('o1', 1, '1.27'),
          pod('o2', 2, '1.27'),
          pod('n3', 4, '1.28', 'starting', true),
          pod('n1', 5, '1.28'),
          pod('n2', 6, '1.28'),
        ],
        rows: [depRow('4 available, 5 pods'), rsRow('1.27', '2', '2', true), rsRow('1.28', '3', '2', true)],
      },
      {
        title: 'Four pods on 1.28',
        body: `<p>The same pair of moves repeats, one pod up and one pod down, until the new ReplicaSet holds 4 ready pods and the old one holds none. At no point did the ReplicaSets ask for more than 5 pods, or fewer than 3 stay available.</p>
<p><code>kubectl rollout status</code> blocks until this moment and exits with code 0, which is why a pipeline can run it after <code>kubectl apply</code> and trust the result. The old ReplicaSet stays at 0 as history.</p>`,
        code: `kubectl rollout status deployment/web
# deployment "web" successfully rolled out
echo $?
# 0`,
        blocks: [
          rs1(false),
          rs2(true, true),
          pod('n4', 3, '1.28', 'up', true),
          pod('n3', 4, '1.28', 'up', true),
          pod('n1', 5, '1.28'),
          pod('n2', 6, '1.28'),
        ],
        rows: [depRow('rollout complete'), rsRow('1.27', '0', '0', false), rsRow('1.28', '4', '4', true)],
      },
      {
        title: 'A bad image stops halfway',
        ask: {
          kind: 'choose',
          prompt: 'You set an image tag that does not exist. What happens to the four 1.28 pods?',
          options: [
            'Kubernetes undoes the bad tag on its own',
            'Most keep serving while the rollout stalls',
            'All four stop, and the app goes down',
          ],
          answer: 1,
          explain:
            'New pods that never become ready hold the rollout at its limits, so three 1.28 pods keep serving, and Kubernetes only reports the stall.',
        },
        body: `<p>Now push a tag that does not exist. The new pods never become ready, so the limits hold the rollout: the old ReplicaSet drops to 3, the new one rises to 2, and then neither moves. Three 1.28 pods keep serving.</p>
<p>After <em><code>progressDeadlineSeconds</code></em>, 600 by default, the controller marks the Deployment <code>Progressing=False</code> with reason <code>ProgressDeadlineExceeded</code>, and <code>kubectl rollout status</code> exits with an error. Kubernetes only reports this; it does not roll back on its own.</p>`,
        code: `kubectl set image deployment/web nginx=nginx:no-such-tag
kubectl rollout status deployment/web
# Waiting for deployment "web" rollout to finish: 2 out of 4 new replicas have been updated...
# error: deployment "web" exceeded its progress deadline   (once the deadline passes)`,
        blocks: [
          rs1(false),
          rs2(true),
          rs3(true, true),
          pod('x1', 1, 'bad', 'starting', true),
          pod('x2', 2, 'bad', 'starting', true),
          pod('n4', 3, '1.28'),
          pod('n1', 5, '1.28'),
          pod('n2', 6, '1.28'),
        ],
        rows: [
          depRow('Progressing=False after 600 s'),
          rsRow('1.28', '3', '3', true),
          rsRow('no-such-tag', '2', '0', true),
        ],
      },
      {
        title: 'Recreate stops everything first',
        body: `<p>Undo back to 1.28, then switch the strategy to <em><code>Recreate</code></em> and set the image to 1.29. Recreate scales the old ReplicaSet to 0 at once, waits until every old pod has terminated, and only then creates the 1.29 ReplicaSet and scales it up.</p>
<p>So there is a gap with no pod serving. Recreate suits an app that must never run two versions side by side, such as one that changes a database schema on start. For everything else, the rolling update avoids the gap.</p>`,
        code: `kubectl rollout undo deployment/web
kubectl patch deployment web -p '{"spec":{"strategy":{"type":"Recreate","rollingUpdate":null}}}'
kubectl set image deployment/web nginx=nginx:1.29
kubectl get pods -l app=web
# four 1.28 pods Terminating; no 1.29 ReplicaSet until they are gone`,
        blocks: [
          rs1(false),
          rs2(false),
          rs3(false),
          pod('n4', 3, '1.28', 'ending'),
          pod('n5', 4, '1.28', 'ending'),
          pod('n1', 5, '1.28', 'ending'),
          pod('n2', 6, '1.28', 'ending'),
        ],
        rows: [depRow('Recreate: 1.29 waits for old pods to go'), rsRow('1.28', '0', '0', false)],
      },
    ],
  },
  takeaways: [
    'A rolling update scales a new ReplicaSet up and the old one down, a few pods at a time.',
    'maxSurge (default 25%, rounded up) caps extra pods; maxUnavailable (default 25%, rounded down) caps missing ones.',
    'Once the limits are reached, the rollout moves only when new pods become available: ready, and ready for minReadySeconds (default 0).',
    'A rollout that cannot progress stops at those limits; after progressDeadlineSeconds (600) it is reported, not rolled back.',
    'Recreate removes every old pod before starting new ones, so the app is down in between.',
  ],
  further: [
    {
      label: 'Kubernetes: Deployments, rolling update and progress deadline',
      href: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/',
    },
    {
      label: 'Deployment controller: rolling.go',
      href: 'https://github.com/kubernetes/kubernetes/blob/master/pkg/controller/deployment/rolling.go',
    },
    {
      label: 'kubectl rollout reference',
      href: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_rollout/',
    },
  ],
};

// On maxUnavailable 0 the 1.28 pod on tile 4 is n3, which never stopped (step 7), so step 8 keeps its id.
const recreate = lesson.scene.steps[7];
lesson.scene.whatIf!.steps[8] = {
  ...recreate,
  blocks: recreate.blocks.map((b) => (b.id === 'n5' ? { ...b, id: 'n3' } : b)),
};

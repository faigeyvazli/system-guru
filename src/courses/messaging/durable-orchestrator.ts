import type { Block, Link, RowState } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: one row of 10 tiles, the Event History of Workflow Execution order-42, one tile per event that matters
 * (the Workflow Task events between them are left out). Block ids: e-start, e-rsv/e-rsvd (ReserveStock scheduled /
 * completed), e-pay/e-paid (ChargeCard), e-tmr/e-fire (the 3-day timer), e-ship/e-shpd (ShipOrder), e-end.
 * Behind the row: the Temporal Service (svc) and two workers (wA, wB).
 */

const svc = (focus = false) => pillar('svc', 0.4, -1.8, 'service', { kind: M.broker, h: 1.8, focus });
const wA = (state: 'up' | 'down' = 'up', focus = false) =>
  pillar('wA', 3.6, -1.7, 'wkr A', { kind: state === 'up' ? M.consumer : M.gone, focus });
const wB = (focus = false) => pillar('wB', 6.6, -1.7, 'wkr B', { kind: M.consumer, focus });

type Ev = { id: string; n: number; label: string; type: string; detail: string };
const EV: Record<string, Ev> = {
  start: { id: 'e-start', n: 1, label: 'strt', type: 'WorkflowExecutionStarted', detail: 'input {"orderId": 42}' },
  rsv: { id: 'e-rsv', n: 2, label: 'rsv', type: 'ActivityTaskScheduled', detail: 'ReserveStock' },
  rsvd: { id: 'e-rsvd', n: 3, label: 'rsvd', type: 'ActivityTaskCompleted', detail: 'result r-17' },
  pay: { id: 'e-pay', n: 4, label: 'pay', type: 'ActivityTaskScheduled', detail: 'ChargeCard' },
  paid: { id: 'e-paid', n: 5, label: 'paid', type: 'ActivityTaskCompleted', detail: 'result p-981' },
  tmr: { id: 'e-tmr', n: 6, label: 'tmr', type: 'TimerStarted', detail: 'fires in 3 days' },
  fire: { id: 'e-fire', n: 7, label: 'fire', type: 'TimerFired', detail: '3 days later' },
  ship: { id: 'e-ship', n: 8, label: 'ship', type: 'ActivityTaskScheduled', detail: 'ShipOrder' },
  shpd: { id: 'e-shpd', n: 9, label: 'shpd', type: 'ActivityTaskCompleted', detail: 'attempt 4' },
  end: { id: 'e-end', n: 10, label: 'end', type: 'WorkflowExecutionCompleted', detail: 'result "shipped"' },
};

type Name = keyof typeof EV;
/** History events on the stage: saved events are records; `running` ones are activities in progress, `waiting` a timer. */
const hist = (names: Name[], opts: { focus?: Name[]; running?: Name[]; waiting?: Name[] } = {}): Block[] =>
  names.map((name) => {
    const e = EV[name];
    const kind = opts.running?.includes(name) ? M.inflight : opts.waiting?.includes(name) ? M.parked : M.record;
    return tup(e.id, e.n, kind, e.label, { focus: opts.focus?.includes(name) ?? false });
  });

const ev = (name: Name, state: RowState = 'live', pill = 'saved') => row([EV[name].type, EV[name].detail], state, pill);

const reads = (from: string, to: string): Link => ({ id: `r-${from}-${to}`, from, to, kind: 'sees' });
const writes = (from: string, to: string): Link => ({ id: `w-${from}-${to}`, from, to, kind: 'points' });

export const lesson: Lesson = {
  slug: 'durable-orchestrator',
  module: 'coordination',
  title: 'An orchestrator that survives a crash',
  summary:
    'Follow one order through Temporal: every step is saved to an event history before the next one starts, a worker crashes, a new worker replays the history and carries on, a 3-day wait survives restarts and a hung call times out and retries. This is durable workflow state, with durable timers and timeouts.',
  minutes: 12,
  versions: 'Temporal Server 1.32, Temporal CLI 1.10',
  prerequisites: [
    'Who decides what happens next',
    'Undoing half a business transaction',
    'Making the consumer safe to repeat',
  ],
  scene: {
    cols: 10,
    rows: 1,
    floorLabel: 'event history · order-42',
    legend: legend(
      ['record', 'event in the history'],
      ['inflight', 'activity running'],
      ['parked', 'timer waiting'],
      ['broker', 'Temporal Service'],
      ['consumer', 'worker'],
      ['gone', 'crashed worker'],
    ),
    inspector: {
      title: 'Event History',
      hint: 'what <code>temporal workflow show</code> lists, key events only',
      columns: ['event type', 'detail'],
    },
    steps: [
      {
        title: 'One order, one Workflow Execution',
        body: `<p>An orchestrator that keeps its place in memory loses every open order when its process dies. Temporal takes another route. You write the order flow as ordinary code, and each run of that code for one order is a <em>Workflow Execution</em>, named here by its Workflow Id, <code>order-42</code>.</p>
<p>Starting it makes the Temporal Service record the first event, <code>WorkflowExecutionStarted</code>, with the input. No worker has run any of the code yet.</p>`,
        code: `temporal server start-dev     # local service on port 7233; keep it running
# in another terminal:
temporal workflow start --type OrderWorkflow --task-queue orders \\
  --workflow-id order-42 --input '{"orderId": 42}'`,
        blocks: [svc(true), wA(), ...hist(['start'], { focus: ['start'] })],
        links: [writes('svc', 'e-start')],
        rows: [ev('start', 'new', 'new')],
      },
      {
        title: 'Each request is written down first',
        body: `<p>Worker A, a process that runs your code and polls the <code>orders</code> task queue, picks up the execution. The code asks to run <code>ReserveStock</code>. The worker does not call it right away; it sends the request to the service, which appends <code>ActivityTaskScheduled</code>.</p>
<p>The <em>Event History</em> is that append-only log, which the service keeps in its database. Events 2 to 4 record the worker's turn; the stage leaves such events out.</p>`,
        code: `temporal workflow show --workflow-id order-42
# Progress:
#   ID  Time                  Type
#    1  2026-12-16T10:00:00Z  WorkflowExecutionStarted
#    2  2026-12-16T10:00:00Z  WorkflowTaskScheduled
#    3  2026-12-16T10:00:00Z  WorkflowTaskStarted
#    4  2026-12-16T10:00:00Z  WorkflowTaskCompleted
#    5  2026-12-16T10:00:00Z  ActivityTaskScheduled`,
        blocks: [svc(), wA('up', true), ...hist(['start', 'rsv'], { focus: ['rsv'], running: ['rsv'] })],
        links: [writes('wA', 'e-rsv')],
        rows: [ev('start'), ev('rsv', 'new', 'new')],
      },
      {
        title: 'Activities do the outside work',
        body: `<p>An <em>Activity</em> is a function that does one piece of work with side effects, such as calling the stock service. A worker runs it, and the service records the outcome in <code>ActivityTaskCompleted</code>, here with the reservation id. <code>ActivityTaskStarted</code> is written only when the attempt ends.</p>
<p>The same happens for <code>ChargeCard</code>. The workflow code moves on only after each result is safe in the history.</p>`,
        code: `temporal workflow show --workflow-id order-42
#    5  ...  ActivityTaskScheduled
#    6  ...  ActivityTaskStarted
#    7  ...  ActivityTaskCompleted
#   ...
#   11  ...  ActivityTaskScheduled
#   12  ...  ActivityTaskStarted
#   13  ...  ActivityTaskCompleted`,
        blocks: [svc(), wA(), ...hist(['start', 'rsv', 'rsvd', 'pay', 'paid'], { focus: ['rsvd', 'paid'] })],
        links: [writes('wA', 'e-paid')],
        rows: [ev('start'), ev('rsv'), ev('rsvd'), ev('pay'), ev('paid', 'new', 'new')],
      },
      {
        title: 'The worker crashes',
        body: `<p>Worker A dies right after the payment. Everything it held in memory is gone: local variables, the reservation id, its place in the code. A hand-written orchestrator that kept its state in memory would now have lost order 42.</p>
<p>Here nothing that matters lived only in memory. The history is in the service's database, and the execution is still open. When a worker takes a turn and stops answering, the service waits out the <em>Workflow Task Timeout</em>, the time a worker has to finish one turn, 10 seconds by default, then hands the turn to another worker.</p>`,
        code: `kill -9 <pid of worker A>
temporal workflow list --query "WorkflowId = 'order-42'"
# Status   WorkflowId  Type           StartTime
# Running  order-42    OrderWorkflow  ...`,
        blocks: [svc(), wA('down', true), ...hist(['start', 'rsv', 'rsvd', 'pay', 'paid'])],
        rows: [ev('start'), ev('rsv'), ev('rsvd'), ev('pay'), ev('paid')],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'Worker B picks up order 42 after the crash. What happens to <code>ReserveStock</code> and <code>ChargeCard</code>, which already completed?',
          options: [
            'B takes both results from the history',
            'B calls both services again',
            'B asks each service for its state',
          ],
          answer: 0,
          explain:
            'An Activity that already completed does not run again during replay; the workflow code gets the result recorded in the Event History.',
        },
        title: 'A new worker replays the history',
        body: `<p>Worker B polls the same task queue and gets the next turn. It has never seen order 42, so it rebuilds it by <em>replay</em>: it runs the workflow code from the first line, checking it against the history. When the code asks for <code>ReserveStock</code>, the history already holds the result, so B takes it from there instead of calling the stock service again.</p>
<p>The same for <code>ChargeCard</code>. B reaches the next line with the same variables A had.</p>`,
        code: `# watch new events arrive as worker B carries on
temporal workflow show --workflow-id order-42 --follow`,
        blocks: [
          svc(),
          wA('down'),
          wB(true),
          ...hist(['start', 'rsv', 'rsvd', 'pay', 'paid'], { focus: ['rsvd', 'paid'] }),
        ],
        links: [reads('wB', 'e-rsvd'), reads('wB', 'e-paid')],
        rows: [
          ev('start', 'live', 'replayed'),
          ev('rsv', 'live', 'replayed'),
          ev('rsvd', 'live', 'replayed'),
          ev('pay', 'live', 'replayed'),
          ev('paid', 'live', 'replayed'),
        ],
      },
      {
        ask: {
          kind: 'pick',
          prompt:
            'Replay reaches the line that asks for <code>ChargeCard</code>. Which event does the worker compare that request with?',
          answer: 'e-pay',
          explain:
            'Each request is compared with the event at the same place in the history, here <code>ActivityTaskScheduled</code> for <code>ChargeCard</code>; the completed event after it records the result, not the request.',
        },
        title: 'Replay needs the same decisions',
        body: `<p>Replay works only if the workflow code is <em>deterministic</em>: given the same history, it makes the same requests in the same order. The worker compares each request with the next event. If the code asks for something different, for example after a careless code change, the execution fails with a non-determinism error.</p>
<p>So workflow code does not read the clock, draw random numbers or call the network itself. It uses the SDK's versions of those, and puts all outside work in Activities.</p>`,
        code: `# save the history to test new workflow code against it
temporal workflow show --workflow-id order-42 --output json > order-42.json
# the SDK's replayer runs the code against this file`,
        blocks: [
          svc(),
          wA('down'),
          wB(true),
          ...hist(['start', 'rsv', 'rsvd', 'pay', 'paid'], { focus: ['rsv', 'pay'] }),
        ],
        links: [reads('wB', 'e-rsv'), reads('wB', 'e-pay')],
        rows: [ev('rsv', 'live', 'matches'), ev('pay', 'live', 'matches')],
      },
      {
        title: 'Wait three days, durably',
        body: `<p>The flow now waits 3 days before shipping, so the customer can still cancel. The code calls the SDK's sleep, and the service records <code>TimerStarted</code>. That is a <em>durable timer</em>: the service keeps it, not the worker.</p>
<p>Temporal's docs say workers use no resources while a timer waits, and if no worker is up when it fires, the execution continues once one is back. Restarting every worker during those 3 days changes nothing.</p>`,
        code: `temporal workflow show --workflow-id order-42
#   ...
#   ...  WorkflowTaskCompleted
#   ...  TimerStarted`,
        blocks: [
          svc(true),
          wA('down'),
          wB(),
          ...hist(['start', 'rsv', 'rsvd', 'pay', 'paid', 'tmr'], { focus: ['tmr'], waiting: ['tmr'] }),
        ],
        links: [writes('svc', 'e-tmr')],
        rows: [ev('paid'), ev('tmr', 'expiring', 'waiting')],
      },
      {
        title: 'A hung call times out',
        body: `<p>The timer fires, and the code schedules <code>ShipOrder</code>. The courier API hangs. Each Activity has a <em>Start-To-Close Timeout</em>, the longest one attempt may run; here it is set to 30 seconds. When it passes, the service gives up on that attempt and, if the retry policy allows, schedules another.</p>
<p>The first attempt may still be running on its worker and may even succeed. So an Activity must be safe to run twice, like a consumer under at-least-once delivery.</p>`,
        code: `temporal workflow describe --workflow-id order-42
# Pending Activities: 1
#   Type      ShipOrder
#   State     Scheduled
#   Attempt   3`,
        blocks: [
          svc(),
          wA('down'),
          wB(true),
          ...hist(['start', 'rsv', 'rsvd', 'pay', 'paid', 'tmr', 'fire', 'ship'], {
            focus: ['ship'],
            running: ['ship'],
          }),
        ],
        links: [writes('wB', 'e-ship')],
        rows: [ev('tmr'), ev('fire'), ev('ship', 'warning', 'attempt 3')],
      },
      {
        title: 'Retries back off, then it finishes',
        body: `<p>A <em>retry policy</em> decides when the next attempt starts. Temporal's default for Activities waits 1 second, then doubles the wait each time up to 100 seconds, and never stops trying. Set a maximum number of attempts or a Schedule-To-Close Timeout if the flow should give up and compensate instead.</p>
<p>Attempt 4 books the courier. The workflow returns, and the service writes <code>WorkflowExecutionCompleted</code>.</p>`,
        code: `temporal workflow show --workflow-id order-42
#   ...  ActivityTaskCompleted
#   ...
#   ...  WorkflowExecutionCompleted
# Results:
#   Status  COMPLETED`,
        blocks: [
          svc(),
          wA('down'),
          wB(),
          ...hist(['start', 'rsv', 'rsvd', 'pay', 'paid', 'tmr', 'fire', 'ship', 'shpd', 'end'], {
            focus: ['shpd', 'end'],
          }),
        ],
        links: [writes('svc', 'e-end')],
        rows: [ev('ship'), ev('shpd'), ev('end', 'new', 'completed')],
      },
    ],
  },
  takeaways: [
    'A Workflow Execution is one run of your orchestration code, for example one order. The Temporal Service appends every step to its Event History before the code moves on.',
    'After a crash, another worker replays the history: it reruns the workflow code and takes completed Activity results from the history instead of running them again. That only works if the workflow code is deterministic.',
    'Durable timers live in the service, so a 3-day wait survives any worker restart and costs no worker resources.',
    'Activities have timeouts (Start-To-Close per attempt, Schedule-To-Close overall) and a retry policy that by default backs off from 1 s to 100 s and never stops. An attempt can run twice, so Activities must be safe to repeat.',
  ],
  further: [
    { label: 'Temporal: Event History', href: 'https://docs.temporal.io/workflow-execution/event' },
    {
      label: 'Temporal: Activity timeouts',
      href: 'https://docs.temporal.io/encyclopedia/detecting-activity-failures',
    },
    { label: 'Temporal: Retry Policies', href: 'https://docs.temporal.io/encyclopedia/retry-policies' },
    { label: 'Temporal CLI: workflow commands', href: 'https://docs.temporal.io/cli/workflow' },
  ],
};

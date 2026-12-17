import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: two rows. The back row holds the saga's steps T1..T4, one tile per local transaction (ids t1..t4).
 * The front row holds their compensations C1..C3 (ids c1..c3); the last step needs none. The saga orchestrator
 * (saga) and, in one step, another customer (other) stand behind as pillars.
 */

const UNDO_Y = 3;

const saga = (focus = false) => pillar('saga', 1.6, -1.7, 'saga', { kind: M.broker, h: 1.8, focus });
const other = pillar('other', 4.2, -1.7, 'other', { kind: M.consumer, h: 1.1, focus: true });

type State = 'planned' | 'running' | 'done' | 'failed' | 'undone';
const KIND = {
  planned: M.marker,
  running: M.inflight,
  done: M.message,
  failed: M.gone,
  undone: M.gone,
} as const;

const T = [
  { id: 't1', label: 'stk', action: 'reserve 2 items', undo: 'release them' },
  { id: 't2', label: 'pay', action: 'charge 59.90 EUR', undo: 'refund 59.90 EUR' },
  { id: 't3', label: 'ship', action: 'book a courier', undo: 'cancel the booking' },
  { id: 't4', label: 'mail', action: 'email the customer', undo: 'none (last step)' },
];
const C = [
  { id: 'c1', label: 'rel' },
  { id: 'c2', label: 'rfnd' },
  { id: 'c3', label: 'cncl' },
];

/** The four steps in the given states, focusing the listed ones. */
const steps = (states: State[], focus: number[] = []): Block[] =>
  T.map((t, i) => tup(t.id, i + 1, KIND[states[i]], t.label, { focus: focus.includes(i + 1) }));

/** Compensations: 'planned' (known, not run) or 'done' (committed). */
const comps = (states: ('planned' | 'done' | null)[], focus: number[] = []): Block[] =>
  C.flatMap((c, i) =>
    states[i]
      ? [
          tup(c.id, i + 1, states[i] === 'done' ? M.record : M.marker, c.label, {
            y0: UNDO_Y,
            focus: focus.includes(i + 1),
          }),
        ]
      : [],
  );

const PILL: Record<State, [InspectorRow['state'], string]> = {
  planned: ['neutral', 'planned'],
  running: ['new', 'running'],
  done: ['live', 'committed'],
  failed: ['dead', 'failed'],
  undone: ['chunk', 'compensated'],
};
const rows = (states: State[]): InspectorRow[] =>
  T.map((t, i) => row([`T${i + 1}`, t.action, t.undo], PILL[states[i]][0], PILL[states[i]][1]));

const undoes = (c: string, t: string): Link => ({ id: `u-${c}`, from: c, to: t, kind: 'points' });

export const lesson: Lesson = {
  slug: 'sagas',
  module: 'coordination',
  title: 'Undoing half a business transaction',
  summary:
    'Watch an order run as four small commits, fail at the third, and get undone by new actions in reverse order: a refund, then a release of stock. These are sagas and compensating actions.',
  minutes: 10,
  versions: 'Kafka 4.0 to 4.4; the pattern is from Garcia-Molina and Salem, 1987',
  prerequisites: [
    'Who decides what happens next',
    'Making the consumer safe to repeat',
    'A database transaction (BEGIN, COMMIT)',
  ],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 4, rows: 1, label: 'steps', colLabels: ['T1', 'T2', 'T3', 'T4'] },
      { x: 0, y: UNDO_Y, cols: 3, rows: 1, label: 'undo', colLabels: ['C1', 'C2', 'C3'] },
    ],
    legend: legend(
      ['marker', 'planned'],
      ['message', 'committed'],
      ['gone', 'failed or undone'],
      ['record', 'compensation, committed'],
      ['broker', 'saga orchestrator'],
      ['consumer', 'another customer'],
    ),
    inspector: {
      title: 'Order 42 as a saga',
      hint: 'each step is one local transaction in one service',
      columns: ['step', 'does', 'undo'],
    },
    steps: [
      {
        title: 'No transaction spans three databases',
        body: `<p>Order 42 touches three services, each with its own database: stock, payment and shipping, plus an email at the end. A <em>local transaction</em> is a normal <code>BEGIN</code> … <code>COMMIT</code> inside one of those databases. None of them can cover the others.</p>
<p>Even inside one database, a transaction that lasts minutes holds its locks for minutes and makes other work wait. Garcia-Molina and Salem called these long-lived transactions in 1987 and proposed a way to split them up.</p>`,
        code: `for t in stock-commands payment-commands shipping-commands email-commands order-replies; do
  kafka-topics.sh --bootstrap-server localhost:9092 --create --topic $t
done`,
        blocks: [saga(true), ...steps(['planned', 'planned', 'planned', 'planned'])],
        rows: rows(['planned', 'planned', 'planned', 'planned']),
      },
      {
        title: 'A saga is many small commits',
        body: `<p>A <em>saga</em> is a long transaction written as a sequence of local transactions, T1 to Tn, that each commit on their own. Other work can run between them, so no lock is held for the whole order.</p>
<p>The orchestrator sends <code>ReserveStock</code>. The stock service runs T1 as one local transaction: it lowers the free count by 2, saves a reservation, commits and replies.</p>`,
        code: `kafka-console-producer.sh --bootstrap-server localhost:9092 --topic stock-commands
> {"type":"ReserveStock","orderId":42,"items":2}`,
        blocks: [saga(), ...steps(['done', 'planned', 'planned', 'planned'], [1])],
        links: [{ id: 'run-t1', from: 'saga', to: 't1', kind: 'points' }],
        rows: rows(['done', 'planned', 'planned', 'planned']),
      },
      {
        title: 'Every step brings its undo',
        body: `<p>For each Ti the saga defines a <em>compensating transaction</em> Ci that undoes it in business terms. C1 releases the reservation. The paper is precise: Ci does not restore the old state. It cannot write back the old stock count, because other orders may have changed it since.</p>
<p>T2 charges the card and commits. Its reply carries the payment id that a refund would need, so the saga can run C2 later.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic order-replies --group saga --from-beginning
# {"type":"StockReserved","orderId":42,"reservationId":"r-17"}
# {"type":"PaymentCharged","orderId":42,"paymentId":"p-981"}`,
        blocks: [saga(), ...steps(['done', 'done', 'planned', 'planned'], [2]), ...comps(['planned', 'planned', null])],
        links: [{ id: 'run-t2', from: 'saga', to: 't2', kind: 'points' }],
        rows: rows(['done', 'done', 'planned', 'planned']),
      },
      {
        ask: {
          kind: 'pick',
          prompt:
            'Another customer opens the page of the item order 42 reserved. Which committed step already changed what they see?',
          answer: 't1',
          explain:
            'T1 committed in the stock database, so every other reader already sees two fewer free items, though the saga has not finished.',
        },
        title: 'Others see the half-done order',
        body: `<p>T1 and T2 are committed, so the rest of the world sees them now. Another customer sees two fewer items in stock; the card statement shows the charge. A saga gives up <em>isolation</em>, the promise that others never see unfinished work.</p>
<p>The paper says so plainly: other transactions may see a partial saga, and when a compensation runs, nobody tells them. Design for it, for example by showing items as reserved rather than sold.</p>`,
        code: `# any other reader of the replies sees T1 and T2 already
kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic order-replies --group reporting --from-beginning
# {"type":"StockReserved","orderId":42,"reservationId":"r-17"}`,
        blocks: [
          saga(),
          other,
          ...steps(['done', 'done', 'planned', 'planned'], [1, 2]),
          ...comps(['planned', 'planned', null]),
        ],
        links: [{ id: 'sees-t1', from: 'other', to: 't1', kind: 'sees' }],
        rows: rows(['done', 'done', 'planned', 'planned']),
      },
      {
        title: 'Step three fails',
        body: `<p>The orchestrator sends <code>BookCourier</code>. The shipping service finds no courier for the address and rejects it. T3 rolls back inside its own database like any failed transaction, so it leaves nothing behind.</p>
<p>T1 and T2 are already committed and cannot be rolled back. The saga now runs <em>backward recovery</em>: it compensates the steps that committed, instead of finishing the ones that are missing.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic order-replies --group saga
# {"type":"CourierRejected","orderId":42,"reason":"no courier"}`,
        blocks: [
          saga(true),
          ...steps(['done', 'done', 'failed', 'planned'], [3]),
          ...comps(['planned', 'planned', null]),
        ],
        links: [{ id: 'run-t3', from: 'saga', to: 't3', kind: 'points' }],
        rows: rows(['done', 'done', 'failed', 'planned']),
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            "T3 has failed, and T1 and T2 are committed. In the paper's definition, which compensation runs first?",
          options: ['C1, the stock release', 'C3, the courier cancel', 'C2, the refund'],
          answer: 2,
          explain:
            "In the paper's definition a failed saga ends as T1 … Tj, Cj … C1; T3 aborted on its own, so j is 2 and the refund C2 comes first.",
        },
        title: 'Undo the last commit first',
        body: `<p>Compensations run in the reverse order of the steps, C2 before C1. That is how the paper defines a saga's outcome: either T1 … Tn runs, or T1 … Tj runs followed by Cj … C1.</p>
<p>C2 is a refund, a new local transaction in the payment database. The original charge stays in the history and a refund of 59.90 EUR is added next to it. The customer may see both lines on the card statement.</p>`,
        code: `kafka-console-producer.sh --bootstrap-server localhost:9092 --topic payment-commands
> {"type":"RefundPayment","orderId":42,"paymentId":"p-981"}`,
        blocks: [saga(), ...steps(['done', 'undone', 'failed', 'planned']), ...comps(['planned', 'done', null], [2])],
        links: [undoes('c2', 't2')],
        rows: rows(['done', 'undone', 'failed', 'planned']),
      },
      {
        title: 'Then C1, and the saga ends',
        body: `<p>After the refund is confirmed, the orchestrator sends <code>ReleaseStock</code>. C1 adds the 2 items back to the free count, whatever that count is now. When C1 commits, the saga is over.</p>
<p>T4, the confirmation email, never ran, so there is nothing to undo there. The paper also notes that the last step needs no compensation at all: once it commits, the saga is complete and cannot fail any more.</p>`,
        code: `kafka-console-producer.sh --bootstrap-server localhost:9092 --topic stock-commands
> {"type":"ReleaseStock","orderId":42,"reservationId":"r-17"}`,
        blocks: [saga(), ...steps(['undone', 'undone', 'failed', 'planned']), ...comps(['done', 'done', null], [1])],
        links: [undoes('c1', 't1')],
        rows: rows(['undone', 'undone', 'failed', 'planned']),
      },
      {
        title: 'A compensation must not give up',
        body: `<p>A compensation cannot be allowed to fail for good. The paper asks what happens when one keeps failing, say on a bug: the system is stuck, since it can neither complete the compensation nor skip it. So retry it until it succeeds, and alert a person if it cannot.</p>
<p>Retrying means it may run twice, for example when the reply to the first refund is lost. Make each compensation safe to repeat: the payment service refunds <code>p-981</code> once and ignores the second command.</p>`,
        code: `# the same command again, after a lost reply
kafka-console-producer.sh --bootstrap-server localhost:9092 --topic payment-commands
> {"type":"RefundPayment","orderId":42,"paymentId":"p-981"}
# payment service: refund for p-981 already recorded, nothing to do`,
        blocks: [saga(), ...steps(['undone', 'undone', 'failed', 'planned']), ...comps(['done', 'done', null], [2])],
        links: [undoes('c2', 't2')],
        rows: rows(['undone', 'undone', 'failed', 'planned']),
      },
    ],
  },
  takeaways: [
    'A saga splits one long business transaction into local transactions T1 … Tn that each commit on their own, so nothing holds locks across services.',
    'Each step has a compensating transaction Ci that undoes it in business terms (a refund, a release), not by restoring old values.',
    'When a step fails, the committed steps are compensated in reverse order: T1 … Tj, then Cj … C1. The last step needs no compensation.',
    'Sagas give up isolation: others see the half-done order. Compensations must be retried until they succeed, so make them safe to repeat.',
  ],
  further: [
    {
      label: 'Garcia-Molina and Salem: Sagas (SIGMOD 1987)',
      href: 'https://www.cs.cornell.edu/andru/cs711/2002fa/reading/sagas.pdf',
    },
    { label: 'Kafka quickstart: producer and consumer tools', href: 'https://kafka.apache.org/quickstart' },
  ],
};

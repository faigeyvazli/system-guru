import type { Block, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage, back: Kafka partition orders-0 (one tile per offset) and the parking topic orders-parked (one tile per
 * offset). Front: a RabbitMQ quorum queue `orders` (one tile per position, head on the left) and its dead-letter
 * queue orders.dlq. Block ids: k0..k5 Kafka records, p0 the parked copy, q1..q3 queue messages, d1 the
 * dead-lettered copy. `ship` consumes the Kafka partition, `pack` the RabbitMQ queue.
 */

const P_X = 7;
const Q_X = 2;
const Q_Y = 4;
const D_X = 8;

const ship = (focus = false) => pillar('ship', 2.4, -1.9, 'ship', { kind: M.consumer, focus });
const pack = (focus = false) => pillar('pack', 0.3, 2.6, 'pack', { kind: M.consumer, focus });

type Opts = { kind?: Block['kind']; focus?: boolean };
const k = (n: number, label: string, o: Opts = {}) => tup(`k${n}`, n + 1, o.kind ?? M.message, label, o);
const kafka = (count: number, poison: Opts = {}) =>
  ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'].slice(0, count).map((l, i) => (i === 2 ? k(i, l, poison) : k(i, l)));

const parkedCopy = (focus = false): Block => ({ ...tup('p0', 1, M.parked, 'o3', { x0: P_X, focus }), h: 0.6 });
const q = (n: number, label: string, o: Opts = {}) =>
  tup(`q${label.slice(1)}`, n, o.kind ?? M.message, label, { x0: Q_X, y0: Q_Y, focus: o.focus });
const dlq = (focus = false): Block => ({ ...tup('d1', 1, M.parked, 'o7', { x0: D_X, y0: Q_Y, focus }), h: 0.6 });

const sees = (from: string, to: string): Link => ({ id: `s-${from}-${to}`, from, to, kind: 'sees' });
const moves = (from: string, to: string): Link => ({ id: `m-${from}-${to}`, from, to, kind: 'ctid' });

const r = (where: string, what: string, value: string, state: Parameters<typeof row>[1], label?: string) =>
  row([where, what, value], state, label);

export const lesson: Lesson = {
  slug: 'poison-messages',
  module: 'delivery',
  title: 'One bad message stops the line',
  summary:
    'One order with a broken field fails every time. Watch it hold up a whole Kafka partition and spin in a RabbitMQ queue, then watch it set aside with its error so everything behind it moves again. These are poison messages and parking.',
  minutes: 10,
  versions: 'Kafka 4.0 to 4.4, RabbitMQ 4.0 to 4.4',
  prerequisites: [
    'Where failed messages go',
    'Sharing a topic between consumers',
    'Why a consumer says "done"',
    'Retrying without a storm',
  ],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 6, rows: 1, label: 'orders · p0', colLabels: ['0', '1', '2', '3', '4', '5'] },
      { x: P_X, y: 0, cols: 3, rows: 1, label: 'parked · p0', colLabels: ['0', '1', '2'] },
      { x: Q_X, y: Q_Y, cols: 5, rows: 1, numbers: false, label: 'RabbitMQ · orders' },
      { x: D_X, y: Q_Y, cols: 3, rows: 1, numbers: false, label: 'orders.dlq' },
    ],
    legend: legend(
      ['message', 'message'],
      ['inflight', 'being handled'],
      ['gone', 'handled'],
      ['parked', 'parked with its error'],
      'consumer',
    ),
    inspector: {
      title: 'Where things stand',
      hint: 'o3 and o7 carry <code>"qty": "two"</code>, which the handler cannot parse',
      columns: ['where', 'what', 'value'],
    },
    steps: [
      {
        title: 'A message that always fails',
        body: `<p>The consumer <code>ship</code> has handled <code>o1</code> and <code>o2</code> and committed offset 2. The next record, <code>o3</code>, has a quantity of <code>"two"</code> instead of a number, and the handler throws.</p>
<p>Retrying will not help: the fault is in the message, not in a network or a busy service. A message that fails every time it is handled, because of what it contains, is a <em>poison message</em>.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --partition 0 --offset 2 --max-messages 1
# {"order":"o3","qty":"two"}`,
        blocks: [...kafka(5, { kind: M.inflight, focus: true }), ship(true)],
        links: [sees('ship', 'k2')],
        rows: [
          r('orders-0', 'offset 2', 'o3: "qty": "two"', 'new', 'failing'),
          r('ship', 'committed offset', '2', 'redirect', 'committed'),
        ],
      },
      {
        title: 'The partition stops behind it',
        body: `<p>Whatever the handler does next, it meets <code>o3</code> again. If it retries in place, it never finishes. If it crashes, the restarted consumer resumes at the committed offset, 2.</p>
<p>A consumer reads a partition in offset order, so <code>o4</code>, <code>o5</code> and the new <code>o6</code> all wait, and the lag grows. Other partitions keep moving: only the orders whose key lands on partition 0 are stuck, which is what makes this easy to miss.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group ship
# GROUP  TOPIC   PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG ...
# ship   orders  0          2               6               4`,
        blocks: [...kafka(6, { kind: M.inflight, focus: true }), ship(true)],
        links: [sees('ship', 'k2')],
        rows: [
          r('orders-0', 'offsets 3 to 5', 'o4, o5, o6', 'warning', 'waiting'),
          r('ship', 'lag on partition 0', '4', 'warning', 'growing'),
        ],
      },
      {
        title: 'Park it, then move on',
        body: `<p>The handler gives each record a few attempts, here 3. After the last one fails it sends a copy of <code>o3</code> to a separate topic, <code>orders-parked</code>, with the error and the original partition and offset in headers. Only when that send is acknowledged does it commit offset 3.</p>
<p>Setting a message aside like this is called <em>parking</em>; a parking topic is also called a dead-letter topic. The partition flows again.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders-parked --from-beginning \\
  --property print.headers=true
# error:qty is not a number,from:orders-0@2	{"order":"o3","qty":"two"}`,
        blocks: [...kafka(6), parkedCopy(true), ship()],
        links: [moves('k2', 'p0'), sees('ship', 'k3')],
        rows: [
          r('orders-parked', 'offset 0', 'o3 + error headers', 'frozen', 'parked'),
          r('ship', 'committed offset', '3', 'redirect', 'committed'),
        ],
      },
      {
        ask: {
          kind: 'pick',
          prompt:
            '<code>o5</code> has the same key as <code>o3</code>. Once <code>o3</code> is parked, which of the two takes effect first?',
          answer: 'k4',
          explain:
            '<code>o5</code> is handled as soon as <code>ship</code> reaches offset 4, while <code>o3</code> waits parked until someone fixes and replays it, so their key’s order is reversed.',
        },
        title: 'What skipping costs',
        body: `<p>Two shortcuts look similar and lose the message. Catching the error and carrying on lets the next commit move past <code>o3</code> with only a log line. Moving the group's offset by hand, which works only while the group has no active members, does the same.</p>
<p>Parking keeps <code>o3</code> and its error. It still has a cost: <code>o4</code>, <code>o5</code> and <code>o6</code> are handled before <code>o3</code>, so per-key order is broken for any of them that share its key.</p>`,
        code: `# skips o3 with no copy anywhere: avoid
kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --group ship --topic orders:0 \\
  --reset-offsets --to-offset 3 --dry-run`,
        blocks: [
          k(0, 'o1', { kind: M.gone }),
          k(1, 'o2', { kind: M.gone }),
          k(2, 'o3'),
          k(3, 'o4', { kind: M.gone, focus: true }),
          k(4, 'o5', { kind: M.gone, focus: true }),
          k(5, 'o6', { kind: M.gone, focus: true }),
          parkedCopy(),
          ship(),
        ],
        rows: [
          r('ship', 'committed offset', '6', 'redirect', 'caught up'),
          r('orders-parked', 'offset 0', 'o3', 'frozen', 'parked'),
          r('per-key order', 'o3 vs later orders', 'not kept', 'warning', 'trade-off'),
        ],
      },
      {
        title: 'A requeue loop in RabbitMQ',
        body: `<p>On a RabbitMQ queue the same message, <code>o7</code>, meets a consumer <code>pack</code> that rejects it with <code>requeue</code> set. RabbitMQ puts it back at its old position, the head, and delivers it again straight away.</p>
<p>The guide warns that such a loop costs network bandwidth and CPU and gets nowhere. On a classic queue nothing stops it: classic queues have no limit on deliveries, so <code>o7</code> can spin for as long as the consumer runs. This one is a quorum queue, which does keep count.</p>`,
        code: `rabbitmqctl list_queues name type messages_ready messages_unacknowledged
# orders      quorum  2  1   (o7 out, back, out, back ...)
# orders.dlq  quorum  0  0`,
        blocks: [
          ...kafka(6).map((b) => ({ ...b, kind: b.id === 'k2' ? M.message : M.gone, focus: false })),
          parkedCopy(),
          q(1, 'o7', { kind: M.inflight, focus: true }),
          q(2, 'o8'),
          q(3, 'o9'),
          pack(true),
        ],
        links: [sees('pack', 'q7')],
        rows: [
          r('orders', 'head', 'o7, rejected and requeued', 'new', 'looping'),
          r('orders', 'behind it', 'o8, o9', 'warning', 'waiting'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            '<code>pack</code> keeps rejecting <code>o7</code> with requeue on this quorum queue, which has no dead-letter exchange. What happens once <code>o7</code> passes the delivery limit?',
          options: [
            'It goes to the back of the queue',
            'It stays at the head, still counted',
            'RabbitMQ removes it from the queue',
          ],
          answer: 2,
          explain:
            'Past the delivery limit a quorum queue stops redelivering and drops the message, unless a dead-letter exchange is set, in which case it dead-letters it instead.',
        },
        title: 'Quorum queues count failures',
        body: `<p>A quorum queue counts each failed delivery of a message and shows the number in the <code>x-delivery-count</code> header. Past a <em>delivery limit</em> it stops redelivering: the message is dropped, or dead-lettered if the queue has a dead-letter exchange. Since RabbitMQ 4.0 the limit defaults to 20.</p>
<p>A <code>basic.reject</code> with requeue counts. Since 4.3, a <code>basic.nack</code> with requeue does not, so a consumer relying on the limit should reject.</p>`,
        code: `rabbitmqctl set_policy orders-limit '^orders$' \\
  '{"delivery-limit":5}' \\
  --apply-to quorum_queues`,
        blocks: [
          ...kafka(6).map((b) => ({ ...b, kind: b.id === 'k2' ? M.message : M.gone, focus: false })),
          parkedCopy(),
          q(1, 'o7', { kind: M.inflight, focus: true }),
          q(2, 'o8'),
          q(3, 'o9'),
          pack(),
        ],
        links: [sees('pack', 'q7')],
        rows: [
          r('o7', 'x-delivery-count', '4 of 5', 'new', 'counting'),
          r('orders', 'delivery-limit', '20 by default, 5 here', 'neutral', 'policy'),
        ],
      },
      {
        title: 'Dead-lettered, not dropped',
        body: `<p>Without a dead-letter exchange, the limit deletes <code>o7</code>. The docs recommend that every quorum queue has a dead-letter setting so nothing is lost by accident.</p>
<p>With one, the queue sends <code>o7</code> to <code>orders.dlq</code> once its count passes the limit. Its <code>x-death</code> header records the queue it came from and the reason, <code>delivery_limit</code>. <code>pack</code> moves on to <code>o8</code>.</p>`,
        code: `rabbitmqctl set_policy orders-limit '^orders$' \\
  '{"delivery-limit":5,"dead-letter-exchange":"","dead-letter-routing-key":"orders.dlq"}' \\
  --apply-to quorum_queues`,
        blocks: [
          ...kafka(6).map((b) => ({ ...b, kind: b.id === 'k2' ? M.message : M.gone, focus: false })),
          parkedCopy(),
          q(1, 'o8', { kind: M.inflight }),
          q(2, 'o9'),
          dlq(true),
          pack(),
        ],
        links: [sees('pack', 'q8')],
        rows: [
          r('orders.dlq', 'o7', 'x-death: orders, delivery_limit', 'frozen', 'parked'),
          r('orders', 'head', 'o8', 'new', 'unacked'),
        ],
      },
      {
        title: 'A parked message is an alert',
        body: `<p>Parking keeps the line moving, but each parked message is a customer order that did not happen. Treat any message in a parking topic or dead-letter queue as an alert, not as a log entry.</p>
<p>Watch the count, look at the error headers, fix the code or the data, and then send the message back to the main queue or topic. If nobody watches the parking place, the failure has only been made quieter.</p>`,
        code: `rabbitmqctl list_queues name messages
# orders.dlq  1

kafka-get-offsets.sh --bootstrap-server localhost:9092 \\
  --topic orders-parked
# orders-parked:0:1      (one parked record)`,
        blocks: [
          ...kafka(6).map((b) => ({ ...b, kind: b.id === 'k2' ? M.message : M.gone, focus: false })),
          parkedCopy(true),
          q(1, 'o8', { kind: M.gone }),
          q(2, 'o9', { kind: M.gone }),
          dlq(true),
          pack(),
          ship(),
        ],
        rows: [
          r('orders-parked', 'end offset', '1', 'warning', 'alert'),
          r('orders.dlq', 'messages', '1', 'warning', 'alert'),
          r('orders-0, orders', 'everything else', 'handled', 'dead', 'done'),
        ],
      },
    ],
  },
  takeaways: [
    'A poison message fails because of its content, so retrying it never succeeds.',
    'In Kafka it holds up its whole partition: the consumer cannot move past it without committing past it.',
    'Park it: copy it with its error to a parking topic, then commit. Skipping it silently loses it.',
    'RabbitMQ requeues loop forever on classic queues; quorum queues stop at a delivery limit (20 by default since 4.0) and dead-letter or drop the message.',
    'Alert on every parked message and replay it once fixed.',
  ],
  further: [
    {
      label: 'RabbitMQ: quorum queues, poison message handling',
      href: 'https://www.rabbitmq.com/docs/quorum-queues#poison-message-handling',
    },
    { label: 'RabbitMQ: dead letter exchanges', href: 'https://www.rabbitmq.com/docs/dlx' },
    { label: 'RabbitMQ: negative acknowledgement and requeuing', href: 'https://www.rabbitmq.com/docs/confirms' },
    {
      label: 'Kafka design: the consumer and its position',
      href: 'https://kafka.apache.org/44/design/design/#the-consumer',
    },
  ],
};

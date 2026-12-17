import type { Block, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: one row of 8 tiles, each message on the tile in front of the service it concerns. Services stand behind the row
 * as pillars (orders, stock, pay, ship); the orchestrator (orch) stands further back in the second half.
 * Choreography events are e1..e4; orchestration commands are c1..c3 and their replies r1..r3.
 */

const SY = -1.7;
const orders = (focus = false) => pillar('orders', 0.2, SY, 'orders', { kind: M.producer, focus });
const orch = (focus = false) => pillar('orch', 0.45, -4.45, 'orch', { kind: M.broker, h: 1.8, focus });
const stock = (focus = false) => pillar('stock', 2.2, SY, 'stock', { kind: M.producer, focus });
const pay = (focus = false) => pillar('pay', 4.2, SY, 'pay', { kind: M.producer, focus });
const ship = (focus = false) => pillar('ship', 6.2, SY, 'ship', { kind: M.producer, focus });
const services = (f: string[] = []): Block[] => [
  orders(f.includes('orders')),
  stock(f.includes('stock')),
  pay(f.includes('pay')),
  ship(f.includes('ship')),
];

const ev = (id: string, n: number, label: string, focus = false) => tup(id, n, M.message, label, { focus });
const cmd = (id: string, n: number, label: string, focus = false) => tup(id, n, M.key, label, { focus });

const sends = (from: string, to: string): Link => ({ id: `s-${from}-${to}`, from, to, kind: 'points' });
const reads = (from: string, to: string): Link => ({ id: `r-${from}-${to}`, from, to, kind: 'sees' });

const E1 = row(['1', 'OrderPlaced', 'event', 'orders', 'anyone listening'], 'live', 'event');
const E2 = row(['2', 'StockReserved', 'event', 'stock', 'anyone listening'], 'live', 'event');
const E3 = row(['3', 'PaymentCharged', 'event', 'pay', 'anyone listening'], 'live', 'event');
const E4 = row(['4', 'OrderShipped', 'event', 'ship', 'anyone listening'], 'live', 'event');
const C1 = row(['1', 'ReserveStock', 'command', 'orch', 'stock'], 'key', 'command');
const R1 = row(['2', 'StockReserved', 'reply', 'stock', 'orch'], 'live', 'reply');
const C2 = row(['3', 'ChargeCard', 'command', 'orch', 'pay'], 'key', 'command');
const R2 = row(['4', 'PaymentCharged', 'reply', 'pay', 'orch'], 'live', 'reply');
const C3 = row(['5', 'ShipOrder', 'command', 'orch', 'ship'], 'key', 'command');
const R3 = row(['6', 'OrderShipped', 'reply', 'ship', 'orch'], 'live', 'reply');

const orchestrated = (focus: string[] = []): Block[] => [
  cmd('c1', 3, 'rsv?', focus.includes('c1')),
  ev('r1', 4, 'rsvd', focus.includes('r1')),
  cmd('c2', 5, 'pay?', focus.includes('c2')),
  ev('r2', 6, 'paid', focus.includes('r2')),
  cmd('c3', 7, 'shp?', focus.includes('c3')),
  ev('r3', 8, 'shpd', focus.includes('r3')),
];

export const lesson: Lesson = {
  slug: 'choreography-orchestration',
  module: 'coordination',
  title: 'Who decides what happens next',
  summary:
    'Follow one order through three services twice: first each service reacts to the events of the others, then one service sends commands and collects the replies. This is choreography vs orchestration.',
  minutes: 10,
  versions: 'Kafka 4.0 to 4.4, Temporal CLI 1.10',
  prerequisites: ['One event, many listeners', 'What "at least once" really promises'],
  scene: {
    cols: 8,
    rows: 1,
    floorLabel: 'messages for order 42',
    legend: legend(
      ['producer', 'service'],
      ['broker', 'orchestrator'],
      ['message', 'event or reply'],
      ['key', 'command'],
    ),
    inspector: {
      title: 'Messages for order 42',
      hint: 'what the consumers print; one topic per sender',
      columns: ['#', 'message', 'type', 'from', 'to'],
    },
    steps: [
      {
        title: 'An order needs three services',
        body: `<p>A customer places order 42. Three things must happen, in this order: the stock service reserves the items, the payment service charges the card, the shipping service books a courier. Each service has its own database, and they talk through Kafka topics.</p>
<p>The order service starts by publishing an <em>event</em>, a message that states a fact that already happened: <code>OrderPlaced</code>. It does not say who should act on it or what comes next.</p>`,
        code: `for t in orders stock payments shipping; do
  kafka-topics.sh --bootstrap-server localhost:9092 --create --topic $t
done
kafka-console-producer.sh --bootstrap-server localhost:9092 --topic orders
> {"type":"OrderPlaced","orderId":42}`,
        blocks: [...services(['orders']), ev('e1', 1, 'plcd', true)],
        links: [sends('orders', 'e1')],
        rows: [E1],
      },
      {
        title: 'Stock reacts on its own',
        body: `<p>The stock service reads the <code>orders</code> topic. When it sees <code>OrderPlaced</code>, it reserves two items in its own database and publishes its own event, <code>StockReserved</code>. Nobody told it to; it decided from the event.</p>
<p>This is <em>choreography</em>: every service listens for the events it cares about and decides for itself what to do next. No single service owns the flow, like dancers who each know their own cue.</p>`,
        code: `# the stock service reads as its own consumer group
kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --group stock --from-beginning
# {"type":"OrderPlaced","orderId":42}`,
        blocks: [...services(['stock']), ev('e1', 1, 'plcd'), ev('e2', 3, 'rsvd', true)],
        links: [reads('e1', 'stock'), sends('stock', 'e2')],
        rows: [E1, row(E2.cells, 'new', 'just sent')],
      },
      {
        title: 'Payment listens to stock',
        body: `<p>The payment service reads the <code>stock</code> topic. On <code>StockReserved</code> it charges the card and publishes <code>PaymentCharged</code>. It never calls the stock service, and the order service does not know the payment service exists.</p>
<p>That is the strength of choreography. Each service depends only on the events it reads, not on the services that sent them. A team can add another listener, such as a loyalty-points service, without changing any sender.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic stock --group payments --from-beginning
# {"type":"StockReserved","orderId":42}`,
        blocks: [...services(['pay']), ev('e1', 1, 'plcd'), ev('e2', 3, 'rsvd'), ev('e3', 5, 'paid', true)],
        links: [reads('e2', 'pay'), sends('pay', 'e3')],
        rows: [E1, E2, row(E3.cells, 'new', 'just sent')],
      },
      {
        ask: {
          kind: 'choose',
          prompt: 'Shipping publishes <code>OrderShipped</code>. How does that event reach the order service?',
          options: [
            'The order service subscribes to it',
            'Shipping sends it to the order service',
            'Kafka forwards it to the order service',
          ],
          answer: 0,
          explain:
            "Shipping only writes <code>OrderShipped</code> to its own topic; the order service's consumer group reads that topic, so shipping need not know who listens.",
        },
        title: 'Shipping ends the flow',
        body: `<p>The shipping service reads <code>PaymentCharged</code>, books a courier and publishes <code>OrderShipped</code>. The order service listens for that event and marks order 42 as shipped. Four services, four events, and the order is done.</p>
<p>Each arrow on the stage is a subscription that some team wrote into its own code. Taken together, those subscriptions are the business process: reserve, then charge, then ship.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic shipping --group orders --from-beginning
# {"type":"OrderShipped","orderId":42}`,
        blocks: [
          ...services(['ship', 'orders']),
          ev('e1', 1, 'plcd'),
          ev('e2', 3, 'rsvd'),
          ev('e3', 5, 'paid'),
          ev('e4', 7, 'shpd', true),
        ],
        links: [reads('e3', 'ship'), sends('ship', 'e4'), reads('e4', 'orders')],
        rows: [E1, E2, E3, row(E4.cells, 'new', 'just sent')],
      },
      {
        ask: {
          kind: 'pick',
          prompt:
            'A fraud check must now run between stock and payment. Besides the new fraud service, which service has to change its code?',
          answer: 'pay',
          explain:
            'Payment must stop reading <code>StockReserved</code> and read the fraud event instead; stock keeps publishing as before and never learns that a new reader exists.',
        },
        title: 'Where is the flow written down',
        body: `<p>Nowhere in one place. To answer "why is order 42 stuck?" someone reads the logs of four services. To add a fraud check between stock and payment, two teams change code: the fraud service reads <code>StockReserved</code>, and payment must now wait for the fraud event instead.</p>
<p>The closest thing to a map is the list of consumer groups and the topics they read. It shows who listens to what, but not the order of the steps or what should happen when one fails.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 --list
# stock
# payments
# shipping
# orders
kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group payments
# one row per partition it reads, all of topic stock`,
        blocks: [
          ...services(['orders', 'stock', 'pay', 'ship']),
          ev('e1', 1, 'plcd'),
          ev('e2', 3, 'rsvd'),
          ev('e3', 5, 'paid'),
          ev('e4', 7, 'shpd'),
        ],
        links: [reads('e1', 'stock'), reads('e2', 'pay'), reads('e3', 'ship'), reads('e4', 'orders')],
        rows: [E1, E2, E3, E4],
      },
      {
        title: 'One service gives the orders',
        body: `<p>The other way is <em>orchestration</em>: one service, the orchestrator, holds the whole flow and tells each service what to do. It sends a command, a message addressed to one service that asks for one action, here <code>ReserveStock</code> on the stock service's command topic. Then it waits for the reply.</p>
<p>The stock service no longer needs to know that orders exist. It does what a command asks and answers whoever sent it.</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 --create --topic stock-commands
kafka-console-producer.sh --bootstrap-server localhost:9092 --topic stock-commands
> {"type":"ReserveStock","orderId":42,"replyTo":"order-replies"}`,
        blocks: [...services(), orch(true), cmd('c1', 3, 'rsv?', true)],
        links: [sends('orch', 'c1'), reads('c1', 'stock')],
        rows: [row(C1.cells, 'new', 'waiting')],
      },
      {
        title: 'Replies come back to one place',
        body: `<p>Stock replies <code>StockReserved</code> on the orchestrator's reply topic. Only then does the orchestrator send <code>ChargeCard</code> to payment, and after that reply, <code>ShipOrder</code> to shipping. The three services never hear from each other.</p>
<p>Now the order of the steps lives in one place, the orchestrator's code. Adding the fraud check is one change there. To see where order 42 is, you ask the orchestrator instead of reading four logs.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic order-replies --group orch --from-beginning
# {"type":"StockReserved","orderId":42}
# {"type":"PaymentCharged","orderId":42}
# {"type":"OrderShipped","orderId":42}`,
        blocks: [...services(), orch(true), ...orchestrated(['r3'])],
        links: [reads('r1', 'orch'), reads('r2', 'orch'), reads('r3', 'orch')],
        rows: [C1, R1, C2, R2, C3, R3],
      },
      {
        title: 'The orchestrator becomes a dependency',
        body: `<p>One place to look is also one more thing that must stay up. If the orchestrator is down, no order moves, even though stock, payment and shipping are healthy. It must also remember, for every open order, which step it reached, or a restart loses that.</p>
<p>Workflow engines such as Temporal keep that state for you, per order. Choose choreography for loose reactions to a fact; choose orchestration when the steps have an order and may need to be undone together.</p>`,
        code: `# with Temporal as the orchestrator: one Workflow Execution per order
temporal workflow describe --workflow-id order-42
# Execution Info:
#   WorkflowId  order-42
#   Type        OrderWorkflow
#   TaskQueue   orders`,
        blocks: [...services(), orch(true), ...orchestrated()],
        rows: [C1, R1, C2, R2, C3, R3],
      },
    ],
  },
  takeaways: [
    'An event states a fact that already happened; a command asks one named service to do one thing.',
    'Choreography: each service reacts to events and publishes its own. Senders stay unaware of readers, but the flow is spread over many subscriptions and is hard to see or change.',
    'Orchestration: one orchestrator sends commands and waits for replies. The flow lives in one place, and that place is now a dependency that must stay up and remember every open order.',
    'Use choreography for loose reactions and orchestration for steps with a fixed order, deadlines or undo.',
  ],
  further: [
    { label: 'Kafka quickstart: topics, producer, consumer', href: 'https://kafka.apache.org/quickstart' },
    {
      label: 'Kafka operations: managing consumer groups',
      href: 'https://kafka.apache.org/44/operations/basic-kafka-operations/',
    },
    { label: 'Temporal: Workflow Execution', href: 'https://docs.temporal.io/workflow-execution' },
    { label: 'Temporal CLI: workflow commands', href: 'https://docs.temporal.io/cli/workflow' },
  ],
};

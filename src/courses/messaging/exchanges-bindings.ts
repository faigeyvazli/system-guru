import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: three queues, one floor each (billing, email, audit). On every floor the first three tiles hold the
 * binding to the exchange on stage (a wide flat key block with its binding key); tiles 4 to 7 are the queue's
 * message positions, filled in arrival order. One exchange pillar stands left of the queues at a time
 * (ex-orders, ex-events, ex-notices, ex-default); the producer stands behind it.
 * Ids: `<queue>-<n>` is the copy of message n in that queue (label m<n>); `bind-<exchange>-<queue>` a binding;
 * m6 is the unroutable message, dropped beside the exchange.
 */

type Q = 'billing' | 'email' | 'audit';
type Ex = 'orders' | 'events' | 'notices' | 'default';

const FLOOR: Record<Q, { x: number; y: number }> = {
  billing: { x: 0, y: 0 },
  email: { x: 0, y: 3 },
  audit: { x: 0, y: 6 },
};
const QUEUES: Q[] = ['billing', 'email', 'audit'];

/** Arrival order of message copies in each queue (message numbers). */
const ARRIVALS: Record<Q, number[]> = {
  billing: [1, 2, 4, 5],
  email: [1, 2, 4],
  audit: [2, 3, 4],
};

const EX_LABEL: Record<Ex, string> = {
  orders: 'orders · direct',
  events: 'events · topic',
  notices: 'notices · fanout',
  default: '"" · default',
};

const BINDING: Record<Ex, Partial<Record<Q, string>>> = {
  orders: { billing: 'order.paid', email: 'order.paid', audit: 'order.refund' },
  events: { billing: '*.paid', email: 'order.*', audit: '#' },
  notices: { billing: '(ignored)', email: '(ignored)', audit: '(ignored)' },
  default: { billing: 'billing', email: 'email', audit: 'audit' },
};

const producer = (focus = false): Block => pillar('prod', -5.2, 1.4, 'checkout', { kind: M.producer, h: 1.3, focus });
const exchange = (ex: Ex, focus = false): Block =>
  pillar(`ex-${ex}`, -1.9, 3.1, EX_LABEL[ex], { kind: M.broker, h: 1.5, focus });

/** The binding block of `ex` on queue `q`: a wide flat key across tiles 1 to 3. */
const binding = (ex: Ex, q: Q, focus = false): Block => ({
  id: `bind-${ex}-${q}`,
  x: FLOOR[q].x + 0.15,
  y: FLOOR[q].y + 0.14,
  w: 2.7,
  d: 0.72,
  h: 0.3,
  kind: M.key,
  label: BINDING[ex][q],
  focus,
});
const bindings = (ex: Ex | null, bound: Q[] = QUEUES, focus = false): Block[] =>
  ex ? bound.map((q) => binding(ex, q, focus)) : [];

/** Copies of messages 1..upTo in every queue; `fresh` copies are focused. */
const copies = (upTo: number, fresh: number[] = []): Block[] =>
  QUEUES.flatMap((q) =>
    ARRIVALS[q]
      .map((n, i) => ({ n, tile: i + 4 }))
      .filter(({ n }) => n <= upTo)
      .map(({ n, tile }) =>
        tup(`${q}-${n}`, tile, M.message, `m${n}`, { x0: FLOOR[q].x, y0: FLOOR[q].y, focus: fresh.includes(n) }),
      ),
  );

/** Arrows for one publish: producer to exchange, exchange to each new copy of message n. */
const route = (ex: Ex, n: number): Link[] => [
  { id: `pub-${n}`, from: 'prod', to: `ex-${ex}`, kind: 'points' },
  ...QUEUES.filter((q) => ARRIVALS[q].includes(n)).map((q): Link => ({
    id: `r-${q}-${n}`,
    from: `ex-${ex}`,
    to: `${q}-${n}`,
    kind: 'points',
  })),
];

/** Inspector: one row per queue with the binding key of the exchange on stage and the queue depth. */
const depth = (q: Q, upTo: number) => ARRIVALS[q].filter((n) => n <= upTo).length;
const queueRows = (ex: Ex | null, upTo: number, got: number | null = null): InspectorRow[] =>
  QUEUES.map((q) => {
    const key = ex ? (BINDING[ex][q] ?? '—') : '—';
    const cells = [q, key, String(depth(q, upTo))];
    if (got === null) return row(cells, ex ? 'key' : 'neutral', ex ? 'bound' : 'not bound');
    return ARRIVALS[q].includes(got) ? row(cells, 'new', `got m${got}`) : row(cells, 'unused', 'no match');
  });

export const lesson: Lesson = {
  slug: 'exchanges-bindings',
  module: 'queue',
  title: 'How a message finds its queue',
  summary:
    'Publish a few orders and watch each one go to an exchange, which copies it into every queue whose binding matches its routing key and drops it when none does. These are exchanges, bindings and routing keys.',
  minutes: 10,
  versions: 'RabbitMQ 4.0 to 4.4',
  prerequisites: ['Calling a service vs leaving it a message', 'A queue forgets, a log remembers'],
  scene: {
    floors: QUEUES.map((q) => ({ ...FLOOR[q], cols: 7, rows: 1, numbers: false, label: `queue · ${q}` })),
    legend: legend(
      'producer',
      ['broker', 'exchange'],
      ['key', 'binding'],
      ['message', 'message in a queue'],
      ['gone', 'dropped'],
    ),
    inspector: {
      title: 'Queues and bindings',
      hint: 'binding keys of the exchange on stage; depth from <code>rabbitmqctl list_queues name messages_ready</code>',
      columns: ['queue', 'binding key', 'messages'],
    },
    steps: [
      {
        title: 'Producers publish to an exchange',
        body: `<p>A producer never writes into a queue. It hands every message to an <em>exchange</em>, a named routing step inside RabbitMQ that decides which queues get a copy. The exchange stores nothing: it routes and moves on. Queues are where messages wait.</p>
<p>Here a checkout service publishes to the exchange <code>orders</code>, of type direct. Three queues exist, <code>billing</code>, <code>email</code> and <code>audit</code>, but nothing connects them to <code>orders</code> yet, so a message published now would reach none of them.</p>`,
        code: `rabbitmqadmin exchanges declare --name orders --type direct --durable true
rabbitmqadmin queues declare --name billing --durable true
rabbitmqadmin queues declare --name email --durable true
rabbitmqadmin queues declare --name audit --durable true`,
        blocks: [producer(), exchange('orders', true)],
        rows: queueRows(null, 0),
      },
      {
        title: 'A binding connects them',
        body: `<p>A <em>binding</em> is a rule that tells an exchange to send matching messages to a queue. It can carry a binding key, a string the exchange compares with each message. Bindings live in the broker, not in the producer, so you can add a queue later without touching the code that publishes.</p>
<p>Here <code>billing</code> and <code>email</code> bind to <code>orders</code> with the key <code>order.paid</code>, and <code>audit</code> binds with <code>order.refund</code>.</p>`,
        code: `rabbitmqadmin bindings declare --source orders --destination-type queue \\
  --destination billing --routing-key order.paid
rabbitmqadmin bindings declare --source orders --destination-type queue \\
  --destination email --routing-key order.paid
rabbitmqadmin bindings declare --source orders --destination-type queue \\
  --destination audit --routing-key order.refund`,
        blocks: [producer(), exchange('orders'), ...bindings('orders', QUEUES, true)],
        rows: queueRows('orders', 0),
      },
      {
        title: 'Direct: the keys must be equal',
        body: `<p>The producer attaches a <em>routing key</em> to each message, a short string such as <code>order.paid</code> that says what it is about. A direct exchange compares that string with each binding key and routes the message to every queue whose key is exactly equal.</p>
<p>Two bindings match, so RabbitMQ puts one copy of message 1 into <code>billing</code> and another into <code>email</code>. Each queue now owns its copy, consumed and deleted on its own. <code>audit</code> gets nothing.</p>`,
        code: `rabbitmqadmin publish message --exchange orders --routing-key order.paid \\
  --payload '{"order":1001}'
rabbitmqctl list_queues name messages_ready
# billing  1
# email    1
# audit    0`,
        blocks: [producer(true), exchange('orders'), ...bindings('orders'), ...copies(1, [1])],
        links: route('orders', 1),
        rows: queueRows('orders', 1, 1),
      },
      {
        title: 'Topic: * stands for one word',
        body: `<p>A <em>topic exchange</em> matches routing keys against patterns. A key is a list of words separated by dots. In a binding key, <code>*</code> matches exactly one word and <code>#</code> matches zero or more words.</p>
<p>On the topic exchange <code>events</code>, <code>billing</code> binds with <code>*.paid</code>, <code>email</code> with <code>order.*</code> and <code>audit</code> with <code>#</code>. Message 2 has the key <code>order.paid</code>. It matches all three patterns, so all three queues get a copy.</p>`,
        code: `rabbitmqadmin exchanges declare --name events --type topic --durable true
rabbitmqadmin bindings declare --source events --destination-type queue \\
  --destination billing --routing-key '*.paid'
# email: 'order.*'   audit: '#'
rabbitmqadmin publish message --exchange events --routing-key order.paid \\
  --payload '{"order":1002}'`,
        blocks: [producer(true), exchange('events', true), ...bindings('events'), ...copies(2, [2])],
        links: route('events', 2),
        rows: queueRows('events', 2, 2),
      },
      {
        ask: {
          kind: 'pick',
          prompt:
            'Message 3 goes to <code>events</code> with the routing key <code>order.refund.eu</code>. Which binding matches it?',
          answer: 'bind-events-audit',
          explain:
            'The key has three words, so <code>order.*</code> and <code>*.paid</code> fail, each <code>*</code> taking exactly one word, while <code>#</code> matches any number of words.',
        },
        title: '# stands for any number',
        body: `<p>Message 3 has the routing key <code>order.refund.eu</code>, three words. <code>order.*</code> fails: its <code>*</code> takes exactly one word, and two are left. <code>*.paid</code> fails too. Only <code>#</code> matches, so only <code>audit</code> gets a copy.</p>
<p>A binding of <code>order.#</code> would match it, and would also match a bare <code>order</code>, because <code>#</code> can stand for no words at all. A binding of <code>#</code> alone receives every message the exchange sees.</p>`,
        code: `rabbitmqadmin publish message --exchange events --routing-key order.refund.eu \\
  --payload '{"order":1003}'
rabbitmqctl list_bindings source_name destination_name routing_key
# events  billing  *.paid
# events  email    order.*
# events  audit    #`,
        blocks: [producer(true), exchange('events'), ...bindings('events'), ...copies(3, [3])],
        links: route('events', 3),
        rows: queueRows('events', 3, 3),
      },
      {
        title: 'Fanout: a copy for every queue',
        body: `<p>A <em>fanout exchange</em> ignores the routing key completely. It routes a copy of every message to every queue bound to it. Use it when every listener needs every message, such as a price change that several services cache.</p>
<p>All three queues bind to the fanout exchange <code>notices</code>. Message 4 arrives and RabbitMQ puts three copies in three queues. A fourth listener needs one more queue and one more binding; the producer does not change.</p>`,
        code: `rabbitmqadmin exchanges declare --name notices --type fanout --durable true
rabbitmqadmin bindings declare --source notices --destination-type queue \\
  --destination billing --routing-key ""
# the same for email and audit
rabbitmqadmin publish message --exchange notices --routing-key anything \\
  --payload '{"order":1004}'`,
        blocks: [producer(true), exchange('notices', true), ...bindings('notices'), ...copies(4, [4])],
        links: route('notices', 4),
        rows: queueRows('notices', 4, 4),
      },
      {
        title: 'The exchange with no name',
        body: `<p>Code that seems to publish straight to a queue is using the <em>default exchange</em>: a direct exchange whose name is the empty string. RabbitMQ binds every queue to it automatically, with the queue's own name as the binding key.</p>
<p>So publishing message 5 with the routing key <code>billing</code> and no exchange name puts it in the queue <code>billing</code>. It still went through an exchange. RabbitMQ does not let you add or remove bindings on the default exchange.</p>`,
        code: `# --exchange defaults to "", the default exchange
rabbitmqadmin publish message --routing-key billing --payload '{"order":1005}'
rabbitmqctl list_queues name messages_ready
# billing  4
# email    3
# audit    3`,
        blocks: [producer(true), exchange('default', true), ...bindings('default'), ...copies(5, [5])],
        links: route('default', 5),
        rows: queueRows('default', 5, 5),
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'Message 6 goes to <code>orders</code> with the key <code>order.shipped</code>, and no binding matches. What does RabbitMQ do by default?',
          options: [
            'It keeps the message in the exchange until a binding matches',
            'It returns an error to the producer',
            'It drops the message without an error',
          ],
          answer: 2,
          explain:
            'An exchange stores nothing, so by default RabbitMQ discards a message that no binding matches and reports no error.',
        },
        title: 'No match: the message is dropped',
        body: `<p>Message 6 goes to <code>orders</code> with the key <code>order.shipped</code>, and no binding matches. By default RabbitMQ drops it without an error. A producer using publisher confirms still gets a confirm, because the broker is done with the message.</p>
<p>Two settings catch it instead. The <em>mandatory</em> flag on a publish asks RabbitMQ to return an unroutable message to the producer. An alternate exchange, set by policy, receives every message its exchange could not route.</p>`,
        code: `rabbitmqadmin publish message --exchange orders --routing-key order.shipped \\
  --payload '{"order":1006}'
# no binding matches: not routed, dropped

rabbitmqctl set_policy AE "^orders$" \\
  '{"alternate-exchange":"unrouted"}' --apply-to exchanges`,
        blocks: [
          producer(true),
          exchange('orders'),
          ...bindings('orders'),
          ...copies(5),
          { id: 'm6', x: -1.9, y: 4.7, kind: M.gone, label: 'm6', focus: true },
        ],
        links: [
          { id: 'pub-6', from: 'prod', to: 'ex-orders', kind: 'points' },
          { id: 'drop-6', from: 'ex-orders', to: 'm6', kind: 'points' },
        ],
        rows: [...queueRows('orders', 5), row(['(none)', 'order.shipped', '—'], 'dead', 'dropped')],
      },
    ],
  },
  takeaways: [
    'Producers publish to exchanges, never to queues. An exchange routes and stores nothing; queues hold the messages.',
    'A binding links an exchange to a queue. Direct exchanges match the routing key exactly, topic exchanges match patterns where * is one word and # is zero or more, fanout exchanges ignore the key.',
    'Every queue whose binding matches gets its own copy of the message.',
    'The default exchange has an empty name and binds every queue under its own name.',
    'A message that matches no binding is dropped, unless the publish is mandatory or the exchange has an alternate exchange.',
  ],
  further: [
    { label: 'Exchanges', href: 'https://www.rabbitmq.com/docs/exchanges' },
    { label: 'AMQP 0-9-1 model explained', href: 'https://www.rabbitmq.com/tutorials/amqp-concepts' },
    { label: 'Publishers: unroutable messages', href: 'https://www.rabbitmq.com/docs/publishers' },
    { label: 'Alternate exchanges', href: 'https://www.rabbitmq.com/docs/ae' },
  ],
};

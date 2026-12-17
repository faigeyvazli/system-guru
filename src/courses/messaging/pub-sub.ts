import type { Block, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: the back floor is a Kafka topic with one partition, one tile per offset. The three front floors are
 * RabbitMQ queues, one per subscriber, one tile per waiting message. Copies of the same event share its order
 * number as a label: b41, s41, e43 are copies in q.billing, q.shipping, q.email; k0…k3 are Kafka offsets.
 * Pillars: shop (the publisher), the fanout exchange `orders`, and the three subscribers, which stand at
 * their queues in the RabbitMQ steps and move behind the topic in the Kafka steps.
 */

const Q = { billing: 3, shipping: 6, email: 9 } as const;
const QX = 1;

const shop = (focus = false) => pillar('shop', -1.3, 0.1, 'shop', { kind: M.producer, focus });
const exchange = (focus = false) => pillar('ex', -0.9, 6.1, 'orders', { kind: M.broker, h: 1.2, focus });

/** A subscriber standing at the end of its RabbitMQ queue. */
const atQueue = (name: keyof typeof Q, focus = false) =>
  pillar(name, 4.4, Q[name] + 0.1, name, { kind: M.consumer, focus });
/** A subscriber as a Kafka consumer group, behind the topic. */
const TOPIC_SPOT = { billing: [0.2, 1.9], shipping: [1.7, 1.5], email: [3.2, 1.1] } as const;
const atTopic = (name: keyof typeof Q, focus = false) =>
  pillar(name, TOPIC_SPOT[name][0], -1.9, name, { kind: M.consumer, h: TOPIC_SPOT[name][1], focus });

/** A copy of order `n` on tile `t` of a subscriber's queue. */
const copy = (name: keyof typeof Q, n: number, t: number, kind: Block['kind'] = M.message, focus = false) =>
  tup(`${name[0]}${n}`, t, kind, String(n), { x0: QX, y0: Q[name], focus });
/** The event at Kafka offset `o`. */
const kmsg = (o: number, focus = false) => tup(`k${o}`, o + 1, M.message, String(41 + o), { focus });

const pts = (from: string, to: string): Link => ({ id: `${from}-${to}`, from, to, kind: 'points' });
const sees = (from: string, to: string): Link => ({ id: `${from}-${to}`, from, to, kind: 'sees' });

export const lesson: Lesson = {
  slug: 'pub-sub',
  module: 'events',
  title: 'One event, many listeners',
  summary:
    'One OrderPlaced event has to reach billing, shipping and email. Watch RabbitMQ copy it into a queue per subscriber, then Kafka keep one copy that each consumer group reads at its own pace, and see what a subscriber that arrives late gets in each. This is pub-sub, or fan-out.',
  minutes: 10,
  versions: 'RabbitMQ 4.3 and 4.4, Kafka 4.2 to 4.4',
  prerequisites: ['How a message finds its queue', 'Sharing a topic between consumers'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 4, rows: 1, label: 'kafka · orders · p0', colLabels: ['0', '1', '2', '3'] },
      { x: QX, y: Q.billing, cols: 3, rows: 1, numbers: false, label: 'q.billing' },
      { x: QX, y: Q.shipping, cols: 3, rows: 1, numbers: false, label: 'q.shipping' },
      { x: QX, y: Q.email, cols: 3, rows: 1, numbers: false, label: 'q.email' },
    ],
    legend: legend(
      ['producer', 'publisher'],
      ['broker', 'exchange'],
      ['message', 'event'],
      ['inflight', 'unacked'],
      ['gone', 'acked'],
      ['consumer', 'subscriber'],
    ),
    inspector: {
      title: 'Subscribers',
      hint: 'from <code>rabbitmqctl list_queues</code> and <code>kafka-consumer-groups.sh --describe</code>',
      columns: ['subscriber', 'reads from', 'waiting'],
    },
    steps: [
      {
        title: 'One event, three services',
        body: `<p>A shop's checkout service saves an order and announces it with an <code>OrderPlaced</code> event. Billing charges the card, shipping packs the box, email sends a receipt. Checkout should not know these three services exist, and should not wait for any of them.</p>
<p>The pattern is <em>publish-subscribe</em>, or pub-sub: a publisher sends each event once, and the broker gets it to every subscriber. The three front floors will be RabbitMQ queues; the back floor is a Kafka topic, used from step 6 on.</p>`,
        code: `rabbitmqadmin list exchanges
# only the built-in exchanges so far: amq.direct, amq.fanout, amq.topic …`,
        blocks: [shop(true), atQueue('billing'), atQueue('shipping'), atQueue('email')],
        rows: [
          row(['billing', '—', '—'], 'unused', 'not subscribed'),
          row(['shipping', '—', '—'], 'unused', 'not subscribed'),
          row(['email', '—', '—'], 'unused', 'not subscribed'),
        ],
      },
      {
        title: 'A fanout exchange, a queue each',
        body: `<p>In RabbitMQ, checkout publishes to an exchange, never straight to a queue. A <em>fanout exchange</em> puts a copy of each message into every queue bound to it and ignores the routing key. So each subscriber declares a queue of its own and binds it to the exchange.</p>
<p>Billing and shipping subscribe now; email will come later. A topic exchange works the same way for a subscriber that wants only some event types, picked by a routing key pattern.</p>`,
        code: `rabbitmqadmin declare exchange --name orders --type fanout --durable true
rabbitmqadmin declare queue --name q.billing --type quorum --durable true
rabbitmqadmin declare binding --source orders --destination-type queue \\
  --destination q.billing --routing-key ""
# the same queue and binding again for q.shipping`,
        blocks: [shop(), exchange(true), atQueue('billing', true), atQueue('shipping', true), atQueue('email')],
        rows: [
          row(['billing', 'q.billing', '0'], 'live', 'bound'),
          row(['shipping', 'q.shipping', '0'], 'live', 'bound'),
          row(['email', '—', '—'], 'unused', 'not subscribed'),
        ],
      },
      {
        title: 'Publish once, get a copy each',
        body: `<p>Checkout publishes order 41 once. The exchange stores nothing itself: it routes the message at once, and each bound queue gets its own copy. Copying one message into many places is called <em>fan-out</em>.</p>
<p>The publisher's work does not grow with the number of subscribers; the broker's storage does. A message that matches no binding at all is dropped, or returned to the publisher if it asked for that with the <code>mandatory</code> flag.</p>`,
        code: `rabbitmqadmin publish message --exchange orders --routing-key "" \\
  --payload '{"type":"OrderPlaced","orderId":41}'
rabbitmqctl list_queues name messages_ready
# q.billing    1
# q.shipping   1`,
        blocks: [
          shop(),
          exchange(),
          atQueue('billing'),
          atQueue('shipping'),
          atQueue('email'),
          copy('billing', 41, 1, M.message, true),
          copy('shipping', 41, 1, M.message, true),
        ],
        links: [pts('shop', 'ex'), pts('ex', 'b41'), pts('ex', 's41')],
        rows: [
          row(['billing', 'q.billing', '1'], 'live', 'ready'),
          row(['shipping', 'q.shipping', '1'], 'live', 'ready'),
          row(['email', '—', '—'], 'unused', 'not subscribed'),
        ],
      },
      {
        ask: {
          kind: 'pick',
          prompt: 'Billing acknowledges order 41; shipping has not taken it yet. Which copy does RabbitMQ delete?',
          answer: 'b41',
          explain:
            "Each bound queue holds its own copy, so billing's ack removes only the copy in <code>q.billing</code>, and shipping's copy keeps waiting.",
        },
        title: 'Each copy lives its own life',
        body: `<p>Order 42 follows. Billing is quick: it has acknowledged 41, and RabbitMQ deleted that copy from <code>q.billing</code>; 42 is delivered and waiting for its ack. Shipping is slow and has not taken either message yet.</p>
<p>Neither affects the other. A slow or stopped subscriber only lets its own queue grow, so it cannot hold up billing. That queue does take memory and disk on the broker until shipping catches up.</p>`,
        code: `rabbitmqctl list_queues name messages_ready messages_unacknowledged
# q.billing    0   1
# q.shipping   2   0`,
        blocks: [
          shop(),
          exchange(),
          atQueue('billing'),
          atQueue('shipping', true),
          atQueue('email'),
          copy('billing', 41, 1, M.gone),
          copy('billing', 42, 2, M.inflight, true),
          copy('shipping', 41, 1),
          copy('shipping', 42, 2, M.message, true),
        ],
        links: [sees('billing', 'b42')],
        rows: [
          row(['billing', 'q.billing', '0 ready, 1 unacked'], 'new', 'unacked'),
          row(['shipping', 'q.shipping', '2 ready'], 'warning', 'behind'),
          row(['email', '—', '—'], 'unused', 'not subscribed'),
        ],
      },
      {
        title: 'A late subscriber misses the past',
        body: `<p>The email service starts a week later. It declares <code>q.email</code> and binds it, and from that moment the exchange copies new events into it too. Order 43 reaches all three queues.</p>
<p>Orders 41 and 42 never reach email. When they were published there was no binding for <code>q.email</code>, and an exchange keeps no history to replay. In RabbitMQ a subscriber exists from its binding onwards.</p>`,
        code: `rabbitmqadmin declare queue --name q.email --type quorum --durable true
rabbitmqadmin declare binding --source orders --destination-type queue \\
  --destination q.email --routing-key ""
rabbitmqctl list_queues name messages_ready
# q.billing    1
# q.shipping   3
# q.email      1`,
        blocks: [
          shop(),
          exchange(),
          atQueue('billing'),
          atQueue('shipping'),
          atQueue('email', true),
          copy('billing', 43, 1, M.message, true),
          copy('shipping', 41, 1),
          copy('shipping', 42, 2),
          copy('shipping', 43, 3, M.message, true),
          copy('email', 43, 1, M.message, true),
        ],
        links: [pts('ex', 'b43'), pts('ex', 's43'), pts('ex', 'e43')],
        rows: [
          row(['billing', 'q.billing', '1 ready'], 'live', 'ready'),
          row(['shipping', 'q.shipping', '3 ready'], 'warning', 'behind'),
          row(['email', 'q.email', '1 ready (43 only)'], 'live', 'ready'),
        ],
      },
      {
        title: 'Kafka keeps one copy',
        body: `<p>Now the same story on Kafka. Checkout writes each event once to the topic <code>orders</code>, here with one partition. Events 41, 42 and 43 sit at offsets 0, 1 and 2, and there are no per-subscriber copies.</p>
<p>Each subscriber is a <em>consumer group</em>: a name under which Kafka stores how far that subscriber has read. Billing and shipping use one group each, so each reads every event. Two consumers in the same group would split the events between them instead.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --group billing --from-beginning
# {"type":"OrderPlaced","orderId":41}
# {"type":"OrderPlaced","orderId":42}
# {"type":"OrderPlaced","orderId":43}`,
        blocks: [shop(), kmsg(0, true), kmsg(1, true), kmsg(2, true), atTopic('billing', true), atTopic('shipping')],
        links: [pts('shop', 'k2'), sees('shipping', 'k1')],
        rows: [
          row(['billing', 'orders p0, next offset 3', '0'], 'live', 'lag 0'),
          row(['shipping', 'orders p0, next offset 1', '2'], 'warning', 'lag 2'),
          row(['email', '—', '—'], 'unused', 'not subscribed'),
        ],
      },
      {
        title: 'Each group keeps its own place',
        body: `<p>Billing has read all three events and committed offset 3, the next one it will read. Shipping committed offset 1. Both read the same stored bytes, and reading deletes nothing.</p>
<p>The gap between a group's committed offset and the end of the log is its <em>lag</em>. Shipping is 2 behind. In RabbitMQ that backlog was extra copies in its queue; in Kafka it is only a smaller number, and the events stay until the topic's retention removes them.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group shipping
# GROUP     TOPIC   PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG
# shipping  orders  0          1               3               2`,
        blocks: [shop(), kmsg(0), kmsg(1), kmsg(2), atTopic('billing'), atTopic('shipping', true)],
        links: [sees('shipping', 'k1')],
        rows: [
          row(['billing', 'orders p0, next offset 3', '0'], 'live', 'lag 0'),
          row(['shipping', 'orders p0, next offset 1', '2'], 'warning', 'lag 2'),
          row(['email', '—', '—'], 'unused', 'not subscribed'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'Email joins Kafka late, as a new consumer group with no committed offset and the default <code>auto.offset.reset</code>. What does it read?',
          options: [
            'Everything the topic keeps, from 41',
            'Only events written after it joins',
            'From offset 1, where shipping is',
          ],
          answer: 1,
          explain:
            'The default, <code>latest</code>, starts a group without an offset at the end of the log, so email would miss 41 to 43 unless it sets <code>earliest</code>.',
        },
        title: 'A new group reads the past',
        body: `<p>Email starts late here too, as a new group with no committed offset. Where it begins is set by the consumer setting <code>auto.offset.reset</code>. The default, <code>latest</code>, starts at the end of the log: email would see only events from now on, as in RabbitMQ.</p>
<p>With <code>earliest</code> it starts at the oldest offset still kept, so email reads 41, 42 and 43 and can send receipts it missed. The console consumer's <code>--from-beginning</code> sets exactly that for a group without an offset.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --group email --from-beginning
# --from-beginning: start at the earliest offset if the group has none
# in your own consumer: auto.offset.reset=earliest`,
        blocks: [shop(), kmsg(0), kmsg(1), kmsg(2), atTopic('billing'), atTopic('shipping'), atTopic('email', true)],
        links: [sees('shipping', 'k1'), sees('email', 'k0')],
        rows: [
          row(['billing', 'orders p0, next offset 3', '0'], 'live', 'lag 0'),
          row(['shipping', 'orders p0, next offset 1', '2'], 'warning', 'lag 2'),
          row(['email', 'orders p0, from offset 0', '3'], 'new', 'new group'),
        ],
      },
      {
        title: 'Copies or positions',
        body: `<p>Event 44 arrives and Kafka appends it once, at offset 3. Three groups will read it, at three different moments, from one stored copy.</p>
<p>Both brokers give every subscriber every event. RabbitMQ does it with a copy per queue, deleted on ack, so a subscriber sees only what was published after it bound its queue. Kafka does it with one log and a position per group, so a new subscriber can start from the oldest event the topic still keeps.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 --list
# billing
# email
# shipping`,
        blocks: [
          shop(),
          kmsg(0),
          kmsg(1),
          kmsg(2),
          kmsg(3, true),
          atTopic('billing'),
          atTopic('shipping'),
          atTopic('email'),
        ],
        links: [pts('shop', 'k3'), sees('billing', 'k3'), sees('shipping', 'k1'), sees('email', 'k0')],
        rows: [
          row(['billing', 'orders p0, next offset 3', '1'], 'warning', 'lag 1'),
          row(['shipping', 'orders p0, next offset 1', '3'], 'warning', 'lag 3'),
          row(['email', 'orders p0, next offset 0', '4'], 'warning', 'lag 4'),
        ],
      },
    ],
  },
  takeaways: [
    'Pub-sub means the publisher sends an event once and every subscriber gets it; the publisher does not know who listens.',
    'RabbitMQ fans out with an exchange (fanout, or topic for a subset) and one queue per subscriber: a copy each, deleted on ack.',
    'An exchange keeps no history. A RabbitMQ subscriber gets only messages published after its queue was bound.',
    'Kafka stores the event once; each subscriber is a consumer group with its own committed offset and lag.',
    'A new Kafka group starts at the end of the log by default; auto.offset.reset=earliest makes it read everything the topic still retains.',
  ],
  further: [
    { label: 'RabbitMQ: AMQP 0-9-1 model, exchange types', href: 'https://www.rabbitmq.com/tutorials/amqp-concepts' },
    { label: 'RabbitMQ tutorial: publish/subscribe', href: 'https://www.rabbitmq.com/tutorials/tutorial-three-python' },
    {
      label: 'Kafka: introduction (topics are multi-subscriber)',
      href: 'https://kafka.apache.org/documentation/#introduction',
    },
    {
      label: 'Kafka consumer configs: auto.offset.reset',
      href: 'https://kafka.apache.org/documentation/#consumerconfigs_auto.offset.reset',
    },
  ],
};

import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: the quorum queue `orders` as one row of tiles, one tile per message (m1 on tile 1 … m6 on tile 6).
 * A message stays on its tile while it is delivered but not acked, because RabbitMQ keeps it until the ack;
 * it recolours from ready to in flight and back, and sinks out once acked. The worker (w1, later w2) is a
 * pillar behind the queue; arrows run from each unacked message to the consumer holding it.
 */

type State = 'ready' | 'unacked' | 'acked';
interface Msg {
  n: number;
  state: State;
  /** Delivery tag while unacked. */
  tag?: number;
  redelivered?: boolean;
  focus?: boolean;
}

const KIND = { ready: M.message, unacked: M.inflight, acked: M.gone } as const;

const worker = (focus = false): Block => pillar('w1', 2.6, -1.8, 'worker', { kind: M.consumer, h: 1.3, focus });
const worker2 = (focus = false): Block => pillar('w2', 2.6, -1.8, 'worker 2', { kind: M.consumer, h: 1.3, focus });

const blocks = (msgs: Msg[]): Block[] =>
  msgs.map((m) => tup(`m${m.n}`, m.n, KIND[m.state], `m${m.n}`, { focus: m.focus ?? false }));

const held = (msgs: Msg[], consumer: string): Link[] =>
  msgs
    .filter((m) => m.state === 'unacked')
    .map((m) => ({ id: `d${m.n}`, from: `m${m.n}`, to: consumer, kind: 'points' }));

const rows = (msgs: Msg[]): InspectorRow[] =>
  msgs.map((m) => {
    const cells = [`m${m.n}`, m.tag ? String(m.tag) : '—', m.redelivered ? 'true' : 'false'];
    if (m.state === 'unacked') return row(cells, 'new', 'unacked');
    if (m.state === 'acked') return row(cells, 'dead', 'deleted');
    return row(cells, 'live', 'ready');
  });

const step = (msgs: Msg[], consumer: Block | null) => ({
  blocks: [...blocks(msgs), ...(consumer ? [consumer] : [])],
  links: consumer ? held(msgs, consumer.id) : [],
  rows: rows(msgs),
});

const ready = (n: number, extra: Partial<Msg> = {}): Msg => ({ n, state: 'ready', ...extra });
const unacked = (n: number, tag: number, extra: Partial<Msg> = {}): Msg => ({ n, state: 'unacked', tag, ...extra });

export const lesson: Lesson = {
  slug: 'acks-prefetch',
  module: 'queue',
  title: 'Why a consumer says "done"',
  summary:
    'Watch a worker take messages from a queue, hold them while it works and confirm each one, then see what a limit, a refusal and a crash change. These are consumer acknowledgements and prefetch.',
  minutes: 10,
  versions: 'RabbitMQ 4.0 to 4.4',
  prerequisites: ['What "at least once" really promises', 'How a message finds its queue'],
  scene: {
    floors: [{ x: 0, y: 0, cols: 6, rows: 1, numbers: false, label: 'queue · orders' }],
    legend: legend(
      ['message', 'ready'],
      ['inflight', 'delivered, not acked'],
      ['gone', 'acked, deleted'],
      ['consumer', 'worker'],
    ),
    inspector: {
      title: 'Messages in orders',
      hint: 'delivery tags as the worker sees them; counts from <code>rabbitmqctl list_queues</code>',
      columns: ['message', 'delivery tag', 'redelivered'],
    },
    whatIf: {
      label: 'prefetch',
      options: ['3', '0'],
      steps: {
        2: {
          title: 'All six delivered, none done',
          body: `<p>The worker subscribes without setting a limit, so RabbitMQ pushes all six messages to it at once. The worker uses manual <em>acknowledgements</em>: for each delivery it will send back an ack, a short reply that means "done, delete it". Until the ack arrives, RabbitMQ keeps the message and counts it as unacked.</p>
<p>The other mode, automatic acknowledgement, treats a message as done the moment it is sent. If the worker then crashes, the message is gone. The RabbitMQ docs call that mode unsafe for many workloads.</p>`,
          code: `rabbitmqctl list_queues name messages_ready messages_unacknowledged
# orders  0  6
rabbitmqctl list_consumers
# one row per consumer: ack required (true here) and its prefetch (0: none)`,
          ...step(
            [1, 2, 3, 4, 5, 6].map((n) => unacked(n, n, { focus: true })),
            worker(),
          ),
        },
        3: {
          title: 'Each delivery gets a tag, 1 to 6',
          body: `<p>Every delivery carries a <em>delivery tag</em>, a positive integer that grows by one with each delivery on the channel: 1, 2, 3 and on to 6. The worker acks by tag, not by message id. Tags belong to one channel, so an ack must go back on the channel that received the delivery.</p>
<p><code>list_channels</code> shows the worker's channel with one consumer and six unacknowledged deliveries. The queue has nothing ready: every message is now waiting in the worker's memory.</p>`,
          code: `rabbitmqctl list_channels name consumer_count messages_unacknowledged prefetch_count
# the worker's channel: 1 consumer, 6 unacknowledged, prefetch 0`,
          ...step(
            [1, 2, 3, 4, 5, 6].map((n) => unacked(n, n)),
            worker(true),
          ),
        },
        4: {
          title: 'Ack: now RabbitMQ deletes it',
          body: `<p>The worker finishes messages 1 and 2 and sends <code>basic.ack</code> with tag 2 and the <em>multiple</em> flag set. Multiple means "every tag up to and including this one", so one ack confirms both deliveries.</p>
<p>Only now does RabbitMQ delete messages 1 and 2. Messages 3 to 6 are still unacked: the worker holds four deliveries and has not finished any of them. Had it crashed a moment before the ack, all six would still be in the queue.</p>`,
          code: `# the worker sends: basic.ack delivery-tag=2 multiple=true
rabbitmqctl list_queues name messages_ready messages_unacknowledged
# orders  0  4`,
          ...step(
            [
              { n: 1, state: 'acked', tag: 1, focus: true },
              { n: 2, state: 'acked', tag: 2, focus: true },
              unacked(3, 3),
              unacked(4, 4),
              unacked(5, 5),
              unacked(6, 6),
            ],
            worker(),
          ),
        },
        5: {
          title: 'Prefetch 0: nothing caps what is in flight',
          body: `<p>Why did the worker get all six at once? A <em>prefetch</em> count, set with <code>basic.qos</code>, caps how many unacknowledged deliveries a consumer may hold. This worker's prefetch is 0, which means no limit. It is also what a consumer gets on a default server when it never calls <code>basic.qos</code>.</p>
<p>So the ack frees nothing: no message is left to send. A second worker joining now would get no work. On a quorum queue such as <code>orders</code>, RabbitMQ turns "no limit" into 2,000. The docs report that values from 100 to 300 usually give the best throughput.</p>`,
          code: `# the worker, before subscribing: basic.qos prefetch-count=0, or no basic.qos at all
rabbitmqctl list_queues name messages_ready messages_unacknowledged
# orders  0  4`,
          ...step([unacked(3, 3), unacked(4, 4), unacked(5, 5), unacked(6, 6)], worker(true)),
        },
        6: {
          title: 'Nack: back to the same worker',
          body: `<p>Message 4 cannot be processed now: the database it needs is down. The worker sends a <em>negative acknowledgement</em>, <code>basic.nack</code>, with requeue set to true. RabbitMQ puts the message back in the queue, at its old place if it can.</p>
<p>The worker has room, so RabbitMQ delivers it straight back to the same worker, with the redelivered flag set and a new tag, 7. If the database is still down, the two pass message 4 back and forth in a loop. With requeue set to false, RabbitMQ drops or dead-letters it instead.</p>`,
          code: `# the worker sends: basic.nack delivery-tag=4 requeue=true
# and receives m4 again at once: delivery-tag=7 redelivered=true
rabbitmqctl list_queues name messages_ready messages_unacknowledged
# orders  0  4`,
          ...step(
            [unacked(3, 3), unacked(4, 7, { redelivered: true, focus: true }), unacked(5, 5), unacked(6, 6)],
            worker(),
          ),
        },
        7: {
          title: 'A crash returns all four',
          body: `<p>The worker crashes while it holds messages 3, 4, 5 and 6. Its connection closes, and RabbitMQ requeues every delivery on it that was never acked. No message is lost, but all four come back marked as redelivered, message 6 too, though the worker may never have started it.</p>
<p>The worker may also have finished message 3 and died just before the ack. The next worker receives it again, so processing must be safe to repeat. Delivery tags start again from 1 on the new channel.</p>`,
          code: `rabbitmqctl close_all_connections "simulated crash"
rabbitmqctl list_queues name messages_ready messages_unacknowledged
# orders  4  0`,
          ...step(
            [
              ready(3, { redelivered: true, focus: true }),
              ready(4, { redelivered: true, focus: true }),
              ready(5, { redelivered: true, focus: true }),
              ready(6, { redelivered: true, focus: true }),
            ],
            null,
          ),
        },
        8: {
          title: 'A worker that never answers',
          body: `<p>A second worker runs the same code, so it has no limit either. It takes all four messages, tags 1 to 4, and hangs without an ack. RabbitMQ waits for the <em>delivery acknowledgement timeout</em>, 30 minutes by default (<code>consumer_timeout</code>). The four arrived together, so they time out together and return to the queue: up to 4.2 by closing the worker's channel, since 4.3 by cancelling the consumer, or closing the channel if the client cannot take a cancel notification.</p>
<p>One queue can have its own value with the <code>consumer-timeout</code> policy key. Since RabbitMQ 4.3, only quorum queues enforce this timeout.</p>`,
          code: `# rabbitmq.conf: the default, in milliseconds
consumer_timeout = 1800000

# one hour for the orders queue only
rabbitmqctl set_policy orders-timeout "^orders$" \\
  '{"consumer-timeout":3600000}' --apply-to quorum_queues`,
          ...step(
            [
              unacked(3, 1, { redelivered: true, focus: true }),
              unacked(4, 2, { redelivered: true, focus: true }),
              unacked(5, 3, { redelivered: true, focus: true }),
              unacked(6, 4, { redelivered: true, focus: true }),
            ],
            worker2(true),
          ),
        },
      },
    },
    steps: [
      {
        title: 'Six messages, one worker',
        body: `<p>The queue <code>orders</code> holds six messages, all ready: stored and waiting for a consumer. A worker process connects and opens a <em>channel</em>, a lightweight session inside its connection. Everything the worker does, subscribing, receiving and confirming, happens on that channel.</p>
<p>For each queue RabbitMQ keeps two counts: messages ready to deliver, and messages delivered but not yet confirmed. The worker has not subscribed yet, so the second count is zero.</p>`,
        code: `rabbitmqadmin queues declare --name orders --type quorum --durable true
rabbitmqctl list_queues name messages_ready messages_unacknowledged
# orders  6  0`,
        ...step(
          [1, 2, 3, 4, 5, 6].map((n) => ready(n)),
          worker(true),
        ),
      },
      {
        title: 'Delivered is not done',
        body: `<p>The worker subscribes and RabbitMQ pushes messages 1, 2 and 3 to it. The worker uses manual <em>acknowledgements</em>: for each delivery it will send back an ack, a short reply that means "done, delete it". Until the ack arrives, RabbitMQ keeps the message and counts it as unacked.</p>
<p>The other mode, automatic acknowledgement, treats a message as done the moment it is sent. If the worker then crashes, the message is gone. The RabbitMQ docs call that mode unsafe for many workloads.</p>`,
        code: `rabbitmqctl list_queues name messages_ready messages_unacknowledged
# orders  3  3
rabbitmqctl list_consumers
# one row per consumer: ack required (true here) and its prefetch`,
        ...step(
          [
            unacked(1, 1, { focus: true }),
            unacked(2, 2, { focus: true }),
            unacked(3, 3, { focus: true }),
            ready(4),
            ready(5),
            ready(6),
          ],
          worker(),
        ),
      },
      {
        title: 'Each delivery gets a tag',
        body: `<p>Every delivery carries a <em>delivery tag</em>, a positive integer that grows by one with each delivery on the channel: 1, 2, 3. The worker acks by tag, not by message id. Tags belong to one channel, so an ack must go back on the channel that received the delivery.</p>
<p><code>list_channels</code> shows the worker's channel with one consumer and three unacknowledged deliveries. The queue counts the same three as unacked and three as ready.</p>`,
        code: `rabbitmqctl list_channels name consumer_count messages_unacknowledged prefetch_count
# the worker's channel: 1 consumer, 3 unacknowledged, prefetch 3`,
        ...step([unacked(1, 1), unacked(2, 2), unacked(3, 3), ready(4), ready(5), ready(6)], worker(true)),
      },
      {
        title: 'Ack: now RabbitMQ deletes it',
        body: `<p>The worker finishes messages 1 and 2 and sends <code>basic.ack</code> with tag 2 and the <em>multiple</em> flag set. Multiple means "every tag up to and including this one", so one ack confirms both deliveries.</p>
<p>Only now does RabbitMQ delete messages 1 and 2. Message 3 is still unacked, because the worker is still busy with it. Had the worker crashed a moment before the ack, both messages would still be in the queue.</p>`,
        code: `# the worker sends: basic.ack delivery-tag=2 multiple=true
rabbitmqctl list_queues name messages_ready messages_unacknowledged
# orders  3  1`,
        ...step(
          [
            { n: 1, state: 'acked', tag: 1, focus: true },
            { n: 2, state: 'acked', tag: 2, focus: true },
            unacked(3, 3),
            ready(4),
            ready(5),
            ready(6),
          ],
          worker(),
        ),
      },
      {
        ask: {
          kind: 'pick',
          prompt:
            'The worker accepts at most 3 unacknowledged deliveries at a time, and now holds one. Which ready message does RabbitMQ not send yet?',
          answer: 'm6',
          explain:
            'With one delivery unacked there is room for two more, so RabbitMQ sends messages 4 and 5 in queue order and holds message 6 back.',
        },
        title: 'Prefetch caps what is in flight',
        body: `<p>Why only three at a time? Before subscribing, the worker set a <em>prefetch</em> count of 3 with <code>basic.qos</code>: the most unacknowledged deliveries it will hold at once. The ack freed two places, so RabbitMQ sends messages 4 and 5. Message 6 waits.</p>
<p>A prefetch of 0 means no limit: RabbitMQ would push the whole queue into one worker's memory and leave nothing for a second worker. The docs report that values from 100 to 300 usually give the best throughput.</p>`,
        code: `# the worker, before subscribing: basic.qos prefetch-count=3
rabbitmqctl list_queues name messages_ready messages_unacknowledged
# orders  1  3`,
        ...step([unacked(3, 3), unacked(4, 4, { focus: true }), unacked(5, 5, { focus: true }), ready(6)], worker()),
      },
      {
        title: 'Nack: put it back, or not',
        body: `<p>Message 4 cannot be processed now: the database it needs is down. The worker sends a <em>negative acknowledgement</em>, <code>basic.nack</code> or <code>basic.reject</code>, with requeue set to true. RabbitMQ puts the message back near the front of the queue. The worker now holds two of its three, so RabbitMQ delivers message 4 straight back to it, with the redelivered flag set and a new tag, 6.</p>
<p>With requeue set to false, RabbitMQ drops the message instead, or dead-letters it if the queue has a dead-letter exchange. The next lesson follows those messages.</p>`,
        code: `# the worker sends: basic.nack delivery-tag=4 requeue=true
# and receives m4 again at once: delivery-tag=6 redelivered=true
rabbitmqctl list_queues name messages_ready messages_unacknowledged
# orders  1  3`,
        ...step([unacked(3, 3), unacked(4, 6, { redelivered: true, focus: true }), unacked(5, 5), ready(6)], worker()),
      },
      {
        ask: {
          kind: 'choose',
          prompt: 'The worker crashes while it holds messages 3, 4 and 5, all unacked. What happens to them?',
          options: [
            'RabbitMQ puts all three back in the queue at once',
            'They are lost, since RabbitMQ already delivered them',
            'They stay unacked until a 30-minute timeout',
          ],
          answer: 0,
          explain:
            'When the connection closes, RabbitMQ requeues every delivery on it that was never acked and marks them as redelivered.',
        },
        title: 'A crash returns every unacked message',
        body: `<p>The worker crashes while it holds messages 3, 4 and 5. Its connection closes, and RabbitMQ requeues every delivery on it that was never acked. No message is lost.</p>
<p>But the worker may have finished message 3 and died just before the ack. The next worker receives it again, marked as redelivered, so processing must be safe to repeat. Delivery tags start again from 1 on the new channel.</p>`,
        code: `rabbitmqctl close_all_connections "simulated crash"
rabbitmqctl list_queues name messages_ready messages_unacknowledged
# orders  4  0`,
        ...step(
          [
            ready(3, { redelivered: true, focus: true }),
            ready(4, { redelivered: true, focus: true }),
            ready(5, { redelivered: true, focus: true }),
            ready(6),
          ],
          null,
        ),
      },
      {
        title: 'A worker that never answers',
        body: `<p>A second worker with the same prefetch of 3 takes messages 3, 4 and 5 and hangs without an ack. RabbitMQ waits for the <em>delivery acknowledgement timeout</em>, 30 minutes by default (<code>consumer_timeout</code>). Then it returns the three messages to the queue: up to 4.2 by closing the worker's channel, since 4.3 by cancelling the consumer, or closing the channel if the client cannot take a cancel notification.</p>
<p>One queue can have its own value with the <code>consumer-timeout</code> policy key. Since RabbitMQ 4.3, only quorum queues enforce this timeout.</p>`,
        code: `# rabbitmq.conf: the default, in milliseconds
consumer_timeout = 1800000

# one hour for the orders queue only
rabbitmqctl set_policy orders-timeout "^orders$" \\
  '{"consumer-timeout":3600000}' --apply-to quorum_queues`,
        ...step(
          [
            unacked(3, 1, { redelivered: true, focus: true }),
            unacked(4, 2, { redelivered: true, focus: true }),
            unacked(5, 3, { redelivered: true, focus: true }),
            ready(6),
          ],
          worker2(true),
        ),
      },
    ],
  },
  takeaways: [
    'With manual acknowledgements RabbitMQ keeps every delivered message, counted as unacked, until the consumer acks it. Automatic acks treat a message as done as soon as it is sent.',
    'Delivery tags number deliveries per channel; an ack with multiple set confirms every tag up to the one given.',
    'Prefetch, set with basic.qos, caps the unacknowledged deliveries a consumer holds; 0 means no limit.',
    'A nack or reject with requeue puts a message back; without requeue it is dropped or dead-lettered. A closed channel or connection requeues all its unacked deliveries, so consumers must handle redeliveries.',
    'A consumer that holds a delivery past consumer_timeout, 30 minutes by default, loses it back to the queue.',
  ],
  further: [
    { label: 'Consumer acknowledgements and publisher confirms', href: 'https://www.rabbitmq.com/docs/confirms' },
    { label: 'Consumers: delivery acknowledgement timeout', href: 'https://www.rabbitmq.com/docs/consumers' },
    { label: 'Consumer prefetch', href: 'https://www.rabbitmq.com/docs/consumer-prefetch' },
  ],
};

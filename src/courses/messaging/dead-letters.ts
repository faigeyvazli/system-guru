import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: two queues as rows of tiles. Back: the quorum queue `orders`, one tile per message in arrival order
 * (m1 on tile 1 … m7 on tile 7). Front: the dead-letter queue `orders.dlq`, filled in the order messages are
 * dead-lettered. A dead-lettered message keeps its id (m1 stays m1), so it glides from `orders` to
 * `orders.dlq`. The dead-letter exchange `orders.dlx` is a pillar left of the dead-letter queue; the worker
 * stands behind `orders` while it runs.
 */

const DLQ = { x: 0, y: 3 };

type Reason = 'rejected' | 'expired' | 'maxlen' | 'delivery_limit';
interface Msg {
  n: number;
  /** ready in orders, delivered to the worker, or dead-lettered (with its slot in the DLQ and reason). */
  at: 'orders' | 'delivered' | { dlq: number; reason: Reason };
  focus?: boolean;
}

const dlx = (focus = false): Block => pillar('dlx', -1.9, 3.1, 'orders.dlx', { kind: M.broker, h: 1.4, focus });
const worker = (focus = false): Block => pillar('worker', 2.6, -1.8, 'worker', { kind: M.consumer, h: 1.3, focus });

const block = (m: Msg): Block => {
  if (m.at === 'orders') return tup(`m${m.n}`, m.n, M.message, `m${m.n}`, { focus: m.focus ?? false });
  if (m.at === 'delivered') return tup(`m${m.n}`, m.n, M.inflight, `m${m.n}`, { focus: m.focus ?? false });
  return tup(`m${m.n}`, m.at.dlq, M.parked, `m${m.n}`, { x0: DLQ.x, y0: DLQ.y, focus: m.focus ?? false });
};

const inspect = (m: Msg): InspectorRow => {
  if (m.at === 'orders') return row([`m${m.n}`, 'orders', '—'], 'live', 'ready');
  if (m.at === 'delivered') return row([`m${m.n}`, 'orders', '—'], 'new', 'delivered');
  return row([`m${m.n}`, 'orders.dlq', m.at.reason], 'warning', 'dead-lettered');
};

const step = (
  msgs: Msg[],
  opts: { worker?: boolean; focusWorker?: boolean; focusDlx?: boolean; fresh?: number[] } = {},
) => {
  const blocks: Block[] = [...msgs.map(block), dlx(opts.focusDlx)];
  if (opts.worker) blocks.push(worker(opts.focusWorker));
  const links: Link[] = [
    ...(opts.fresh ?? []).map((n): Link => ({ id: `dl${n}`, from: 'dlx', to: `m${n}`, kind: 'points' })),
    ...(opts.worker
      ? msgs
          .filter((m) => m.at === 'delivered')
          .map((m): Link => ({ id: `d${m.n}`, from: `m${m.n}`, to: 'worker', kind: 'points' }))
      : []),
  ];
  return { blocks, links, rows: msgs.map(inspect) };
};

const q = (n: number, focus = false): Msg => ({ n, at: 'orders', focus });
const dead = (n: number, dlq: number, reason: Reason, focus = false): Msg => ({ n, at: { dlq, reason }, focus });

const m1 = dead(1, 1, 'rejected');
const m2 = dead(2, 2, 'expired');
const m3 = dead(3, 3, 'maxlen');
const m4 = dead(4, 4, 'delivery_limit');
/** What-if (classic queue): message 4 is never dead-lettered; it goes round between orders and the worker. */
const m4loop = (focus = false): Msg => ({ n: 4, at: 'delivered', focus });

export const lesson: Lesson = {
  slug: 'dead-letters',
  module: 'queue',
  title: 'Where failed messages go',
  summary:
    'Follow four messages out of a queue: one the worker rejects, one that waits too long, one pushed out of a full queue and one that fails too many times. Each lands in a second queue with a note of why. These are dead-letter exchanges.',
  minutes: 11,
  versions: 'RabbitMQ 4.0 to 4.4',
  prerequisites: ['How a message finds its queue', 'Why a consumer says "done"'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 7, rows: 1, numbers: false, label: 'queue · orders' },
      { x: DLQ.x, y: DLQ.y, cols: 5, rows: 1, numbers: false, label: 'queue · orders.dlq' },
    ],
    legend: legend(
      ['message', 'in orders'],
      ['parked', 'dead-lettered'],
      ['broker', 'dead-letter exchange'],
      ['consumer', 'worker'],
    ),
    inspector: {
      title: 'Where each message is',
      hint: 'the reason is the <code>reason</code> field of the <code>x-death</code> header',
      columns: ['message', 'queue', 'x-death reason'],
    },
    whatIf: {
      label: 'x-queue-type',
      options: ['quorum', 'classic'],
      steps: {
        4: {
          title: 'Too old: the TTL runs out',
          body: `<p>The worker is stopped for a deploy. Messages can have a <em>TTL</em>, a time to live in milliseconds: the <code>message-ttl</code> policy key sets one for every message in a queue, the <code>expiration</code> property sets one per message, and the lower of the two wins. Message 2 waited longer than its 60 seconds.</p>
<p>It is dead-lettered with reason <code>expired</code>. A classic queue checks for expired messages when one reaches the head of the queue, and also when a policy that affects the queue changes, like the one below.</p>`,
          code: `# a queue has one policy at a time, so the keys go together
rabbitmqctl set_policy orders-dlx "^orders$" \\
  '{"dead-letter-exchange":"orders.dlx","message-ttl":60000}' --apply-to queues
# or per message, 5 seconds:
rabbitmqadmin publish message --routing-key orders --payload '{"order":1008}' \\
  --properties '{"expiration":"5000"}'`,
          ...step([m1, { ...m2, focus: true }, q(3), q(4)], { fresh: [2] }),
        },
        6: {
          title: 'No limit on tries',
          body: `<p>The worker is back, but message 4 makes it crash. Each time, its connection drops and the message returns to <code>orders</code>, which delivers it again, marked only as redelivered. A quorum queue would count these failures against a <em>delivery limit</em>, a cap on tries. A classic queue keeps no such count.</p>
<p>So nothing dead-letters message 4 for failing, and the worker crashes on it again and again. Here the 60-second TTL is the way out: a requeued message keeps its original expiry, so once it is older than that it is dead-lettered as <code>expired</code>. With no TTL, the loop lasts until the worker's code is fixed.</p>`,
          code: `rabbitmqctl list_queues name messages_ready messages_unacknowledged
# orders      3  1
# orders.dlq  3  0`,
          ...step([m1, m2, m3, m4loop(true), q(5), q(6), q(7)], { worker: true, focusWorker: true }),
        },
        7: {
          title: 'At most once, and no way to ask',
          body: `<p>By default RabbitMQ republishes a dead letter without publisher confirms and removes it from <code>orders</code> straight away. If the DLX does not exist, the message is silently dropped; if the target queue cannot accept it, it can be lost.</p>
<p>Quorum queues offer an <em>at-least-once dead-letter strategy</em> that waits for the target queue to confirm. A classic queue ignores the <code>dead-letter-strategy</code> policy key. A queue's type is fixed when it is declared, so getting that strategy means a new quorum queue in place of <code>orders</code>.</p>`,
          code: `rabbitmqctl list_queues name type messages
# orders      classic  4
# orders.dlq  quorum   3`,
          ...step([m1, m2, m3, m4loop(), q(5), q(6), q(7)], { worker: true, focusDlx: true }),
        },
        8: {
          title: 'Someone has to read the DLQ',
          body: `<p><code>orders.dlq</code> is a normal queue: it keeps its three messages until something consumes them, and nothing retries them on its own. Watch its depth, read each message's <code>x-first-death-reason</code>, fix the cause, then publish the ones worth another try back to <code>orders</code>.</p>
<p>Message 4 is not there. A classic queue never dead-letters a message for being redelivered too often, so it stays in <code>orders</code>, crashing the worker, until its TTL runs out or a fix in the worker ends the loop. Watch the redelivery rate of <code>orders</code> too.</p>`,
          code: `rabbitmqctl list_queues name messages
# orders      4
# orders.dlq  3`,
          ...step(
            [{ ...m1, focus: true }, { ...m2, focus: true }, { ...m3, focus: true }, m4loop(), q(5), q(6), q(7)],
            { worker: true },
          ),
        },
      },
    },
    steps: [
      {
        title: 'A place for messages that fail',
        body: `<p>A <em>dead-letter exchange</em>, or DLX, is an ordinary exchange that RabbitMQ republishes a message to when its queue gives up on it. Here a policy gives the queue <code>orders</code> the DLX <code>orders.dlx</code>, a fanout exchange bound to the queue <code>orders.dlq</code>.</p>
<p>RabbitMQ dead-letters a message for four reasons: a consumer rejects it without requeue, it expires, its queue goes over a length limit, or a quorum queue has delivered it too many times.</p>`,
        code: `rabbitmqadmin exchanges declare --name orders.dlx --type fanout --durable true
rabbitmqadmin queues declare --name orders.dlq --type quorum --durable true
rabbitmqadmin bindings declare --source orders.dlx --destination-type queue \\
  --destination orders.dlq --routing-key ""
rabbitmqctl set_policy orders-dlx "^orders$" \\
  '{"dead-letter-exchange":"orders.dlx"}' --apply-to queues`,
        ...step([q(1), q(2), q(3), q(4)], { worker: true, focusDlx: true }),
      },
      {
        title: 'Rejected without requeue',
        body: `<p>The worker takes message 1, finds a field it cannot parse and gives up on it: <code>basic.reject</code> with requeue set to false. Without a DLX, RabbitMQ would delete the message. With one, it republishes the message to <code>orders.dlx</code>, which routes it into <code>orders.dlq</code>.</p>
<p>A dead-lettered message keeps its original routing key, unless the queue sets <code>dead-letter-routing-key</code>. Here that does not matter: a fanout exchange ignores keys.</p>`,
        code: `# the worker sends: basic.reject requeue=false
# by hand, the same for the first ready message:
rabbitmqadmin get messages --queue orders --count 1 --ack-mode reject_requeue_false`,
        ...step([{ ...m1, focus: true }, q(2), q(3), q(4)], { worker: true, focusWorker: true, fresh: [1] }),
      },
      {
        title: 'A note on why',
        body: `<p>RabbitMQ adds an <em>x-death</em> header to every dead-lettered message: a list with one entry per queue and reason, each holding the queue, the reason, a count, the exchange, the routing keys and the time. It also sets <code>x-first-death-reason</code> and <code>x-last-death-reason</code>.</p>
<p>For message 1 the reason is <code>rejected</code>. Whoever reads <code>orders.dlq</code> later can tell a broken message from a slow worker without guessing.</p>`,
        code: `# look at the message and leave it in the queue
rabbitmqadmin get messages --queue orders.dlq --count 1 --ack-mode ack_requeue_true
# headers: x-death: [{count: 1, reason: rejected, queue: orders, ...}]
#          x-first-death-reason: rejected`,
        ...step([{ ...m1, focus: true }, q(2), q(3), q(4)], { worker: true }),
      },
      {
        title: 'Too old: the TTL runs out',
        body: `<p>The worker is stopped for a deploy. Messages can have a <em>TTL</em>, a time to live in milliseconds: the <code>message-ttl</code> policy key sets one for every message in a queue, the <code>expiration</code> property sets one per message, and the lower of the two wins. Message 2 waited longer than its 60 seconds.</p>
<p>It is dead-lettered with reason <code>expired</code>. A quorum queue does this only when the message reaches the head of the queue, so an expired message behind others waits its turn.</p>`,
        code: `# a queue has one policy at a time, so the keys go together
rabbitmqctl set_policy orders-dlx "^orders$" \\
  '{"dead-letter-exchange":"orders.dlx","message-ttl":60000}' --apply-to queues
# or per message, 5 seconds:
rabbitmqadmin publish message --routing-key orders --payload '{"order":1008}' \\
  --properties '{"expiration":"5000"}'`,
        ...step([m1, { ...m2, focus: true }, q(3), q(4)], { fresh: [2] }),
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'A policy limits <code>orders</code> to 4 messages, with no other overflow setting. Messages 5, 6 and 7 arrive, one too many. What happens?',
          options: [
            'RabbitMQ refuses message 7, the newest',
            'RabbitMQ dead-letters message 3, the oldest',
            'RabbitMQ dead-letters message 7, the newest',
          ],
          answer: 1,
          explain:
            'By default a full queue drops the message at its head, the oldest one, and dead-letters it when the queue has a DLX.',
        },
        title: 'Too many: the length limit',
        body: `<p>A queue can have a <em>length limit</em>, set with the <code>max-length</code> policy key. When a new message would take the queue over it, RabbitMQ by default drops the oldest message from the head, and dead-letters it if the queue has a DLX.</p>
<p>The limit here is 4. Messages 5, 6 and 7 arrive while the worker is still stopped. Message 7 is one too many, so message 3, the oldest, goes to <code>orders.dlq</code> with reason <code>maxlen</code>.</p>`,
        code: `rabbitmqctl set_policy orders-dlx "^orders$" \\
  '{"dead-letter-exchange":"orders.dlx","message-ttl":60000,"max-length":4}' \\
  --apply-to queues
rabbitmqctl list_queues name messages
# orders      4
# orders.dlq  3`,
        ...step([m1, m2, { ...m3, focus: true }, q(4), q(5, true), q(6, true), q(7, true)], { fresh: [3] }),
      },
      {
        title: 'Too many tries: the delivery limit',
        body: `<p>The worker is back, but message 4 makes it crash. Each time, its connection drops and the message returns to the queue. A quorum queue counts these failed deliveries in the <code>x-delivery-count</code> header. Since RabbitMQ 4.0 it has a <em>delivery limit</em> of 20 by default; this queue sets 5.</p>
<p>Past the limit, the queue dead-letters the message with reason <code>delivery_limit</code>, or drops it without a DLX. Since 4.3, a <code>basic.nack</code> with requeue no longer counts; a crash always does.</p>`,
        code: `# 5 instead of the default 20; -1 turns the limit off
rabbitmqctl set_policy orders-dlx "^orders$" \\
  '{"dead-letter-exchange":"orders.dlx","message-ttl":60000,"max-length":4,"delivery-limit":5}' \\
  --apply-to queues`,
        ...step([m1, m2, m3, { ...m4, focus: true }, q(5), q(6), q(7)], {
          worker: true,
          focusWorker: true,
          fresh: [4],
        }),
      },
      {
        title: 'At most once, unless you ask',
        body: `<p>By default RabbitMQ republishes a dead letter without publisher confirms and removes it from <code>orders</code> straight away. If the DLX does not exist, the message is silently dropped; if the target queue cannot accept it, it can be lost.</p>
<p>Quorum queues offer an <em>at-least-once dead-letter strategy</em> that waits for the target queue to confirm. It needs <code>dead-letter-strategy</code> set to <code>at-least-once</code> and <code>overflow</code> set to <code>reject-publish</code>: a full queue then refuses new messages instead of dead-lettering its oldest.</p>`,
        code: `rabbitmqctl set_policy orders-dlx "^orders$" \\
  '{"dead-letter-exchange":"orders.dlx","dead-letter-strategy":"at-least-once",
    "overflow":"reject-publish","max-length":4,"delivery-limit":5}' \\
  --apply-to queues`,
        ...step([m1, m2, m3, m4, q(5), q(6), q(7)], { worker: true, focusDlx: true }),
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            '<code>orders.dlq</code> has no policy of its own. What happens to its four messages if nobody reads it?',
          options: [
            'RabbitMQ moves them back to <code>orders</code> after a delay',
            'They expire after the 60-second TTL of <code>orders</code>',
            'They wait there until something consumes them',
          ],
          answer: 2,
          explain:
            'A dead-letter queue is an ordinary queue with no TTL of its own, so its messages stay until a consumer takes them, and nothing retries them on its own.',
        },
        title: 'Someone has to read the DLQ',
        body: `<p><code>orders.dlq</code> is a normal queue: it keeps its four messages until something consumes them, and nothing retries them on its own. Watch its depth, read each message's <code>x-first-death-reason</code>, fix the cause, then publish the ones worth another try back to <code>orders</code>.</p>
<p>Take care if a DLX routes back into the queue that dead-lettered the message. RabbitMQ detects such a cycle and drops the message, unless a rejection happened somewhere along it.</p>`,
        code: `rabbitmqctl list_queues name messages
# orders      3
# orders.dlq  4`,
        ...step(
          [
            { ...m1, focus: true },
            { ...m2, focus: true },
            { ...m3, focus: true },
            { ...m4, focus: true },
            q(5),
            q(6),
            q(7),
          ],
          {
            worker: true,
          },
        ),
      },
    ],
  },
  takeaways: [
    'A dead-letter exchange is an ordinary exchange that receives messages a queue gives up on; set it with the dead-letter-exchange policy key.',
    'Four events dead-letter a message: a reject or nack without requeue, an expired TTL, a length limit with drop-head, and a quorum queue delivery limit (20 by default since RabbitMQ 4.0).',
    'The x-death header records the queue, reason, count and time of every dead-lettering, so the reader of the dead-letter queue knows why.',
    'Dead-lettering is at most once by default. Quorum queues can do it at least once with dead-letter-strategy at-least-once and overflow reject-publish.',
  ],
  further: [
    { label: 'Dead letter exchanges', href: 'https://www.rabbitmq.com/docs/dlx' },
    { label: 'Time-to-live and expiration', href: 'https://www.rabbitmq.com/docs/ttl' },
    { label: 'Queue length limit', href: 'https://www.rabbitmq.com/docs/maxlength' },
    { label: 'Quorum queues: poison message handling', href: 'https://www.rabbitmq.com/docs/quorum-queues' },
  ],
};

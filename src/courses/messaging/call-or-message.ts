import type { Block, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: the RabbitMQ queue `payments` as one row of 6 tiles; one tile is one place in the line, the head on
 * tile 1. Behind it stand the orders service (sender), the broker and the payments service (receiver).
 * Block ids: m41, m42, m43 are the messages for orders 41 to 43; orders, broker, payments are the pillars.
 */

const orders = (focus = false) => pillar('orders', 0.3, -1.8, 'orders', { kind: M.producer, focus });
const broker = (focus = false) => pillar('broker', 2.7, -1.8, 'broker', { kind: M.broker, focus });
/** The payments service: a consumer when it runs, grey when it is stopped. */
const payments = (up: boolean, focus = false) =>
  pillar('payments', 5.1, -1.8, 'payments', { kind: up ? M.consumer : M.gone, focus });

const call: Link = { id: 'call', from: 'orders', to: 'payments', kind: 'points' };

const msg = (id: string, n: number, label: string, inflight = false, focus = false): Block =>
  tup(id, n, inflight ? M.inflight : M.message, label, { focus });

const svc = (what: string, state: string, note: string, s: Parameters<typeof row>[1], pill: string) =>
  row([what, state, note], s, pill);
const paymentsDown = svc('payments', 'stopped', 'restarting for a deploy', 'dead', 'down');
const queue = (ready: number, unacked: number, note: string) =>
  svc('queue payments', `${ready} ready · ${unacked} unacked`, note, ready + unacked ? 'live' : 'neutral', 'queue');

export const lesson: Lesson = {
  slug: 'call-or-message',
  module: 'why',
  title: 'Calling a service vs leaving it a message',
  summary:
    'Watch an orders service call a payments service directly and fail while payments is down, then leave the same request with a broker that keeps it until payments is back. This is asynchronous messaging through a broker.',
  minutes: 9,
  versions: 'RabbitMQ 4.3 and 4.4, rabbitmqadmin 2.x',
  prerequisites: ['One service calling another over HTTP', 'Running commands in a shell'],
  scene: {
    cols: 6,
    rows: 1,
    floorLabel: 'RabbitMQ · queue payments',
    legend: legend(
      ['producer', 'sending service'],
      ['consumer', 'receiving service'],
      ['gone', 'stopped'],
      'broker',
      ['message', 'ready in the queue'],
      ['inflight', 'delivered, not acked'],
    ),
    inspector: {
      title: 'Services and queue',
      hint: 'queue counts from <code>rabbitmqctl list_queues</code>',
      columns: ['what', 'state', 'note'],
    },
    steps: [
      {
        title: 'A direct call',
        body: `<p>The orders service needs a payment for order 41. It sends an HTTP request to the payments service and waits for the reply. This is a <em>synchronous call</em>: the caller stops at that line of code until the answer arrives or a timeout fires.</p>
<p>When both services are up and fast, this is the simplest design there is. The reply tells orders at once whether the card was charged, and the code reads top to bottom.</p>`,
        code: `curl -X POST http://payments.internal:8080/charges \\
  -H 'Content-Type: application/json' \\
  -d '{"order": 41, "amount": 2500}'
# 201 Created   (orders waited for this line)`,
        blocks: [orders(true), payments(true)],
        links: [call],
        rows: [
          svc('orders', 'waiting', 'for the reply about order 41', 'warning', 'waiting'),
          svc('payments', 'running', 'charging the card', 'live', 'up'),
        ],
      },
      {
        title: 'Its time becomes your time',
        body: `<p>Every millisecond payments spends, orders spends too. If payments needs 300 ms, order 41 needs at least 300 ms plus the network. If payments in turn calls a bank that takes 2 seconds, the customer's checkout takes 2 seconds.</p>
<p>While it waits, orders also holds a thread or a connection open. Under load, slow replies pile up on the caller's side as open requests, even though the caller itself has nothing to do.</p>`,
        code: `curl -s -o /dev/null -w '%{time_total}\\n' \\
  -X POST http://payments.internal:8080/charges \\
  -d '{"order": 41, "amount": 2500}'
# 0.312   seconds orders spent waiting`,
        blocks: [orders(), payments(true, true)],
        links: [call],
        rows: [
          svc('orders', 'waiting', '0.312 s for one reply', 'warning', 'waiting'),
          svc('payments', 'running', 'calling the bank', 'live', 'up'),
        ],
      },
      {
        title: 'Payments is down',
        body: `<p>Now payments restarts for a deploy. The call from orders fails at once with a refused connection, or hangs until its timeout. Orders has to choose: fail the order, or retry and hope payments is back in time.</p>
<p>This is <em>temporal coupling</em>: two services that talk by direct calls must both be running at the same moment. Every service you call adds one more thing that has to be up for your own request to succeed.</p>`,
        code: `curl -X POST http://payments.internal:8080/charges \\
  -d '{"order": 41, "amount": 2500}'
# curl: (7) Failed to connect to payments.internal port 8080 ...`,
        blocks: [orders(), payments(false, true)],
        rows: [svc('orders', 'error', 'order 41 not paid', 'dead', 'failed'), paymentsDown],
      },
      {
        title: 'A broker in between',
        body: `<p>A <em>message broker</em> is a separate server whose job is to accept messages from one program and keep them until another program takes them. RabbitMQ and Kafka are the two brokers this course uses.</p>
<p>With a broker, orders no longer talks to payments at all. Both talk only to the broker. The broker is one more server to run and watch, so it has to be at least as reliable as the services that depend on it.</p>`,
        code: `rabbitmq-diagnostics ping
# ...
# Ping succeeded`,
        blocks: [orders(), broker(true), payments(false)],
        rows: [svc('broker', 'running', 'one RabbitMQ node', 'live', 'up'), paymentsDown],
      },
      {
        title: 'A queue for payments',
        body: `<p>Inside RabbitMQ, messages wait in a <em>queue</em>: a named, ordered line where messages leave in the order they arrived, first in, first out. We declare one called <code>payments</code>. Each tile on the stage is one place in that line, the head on the left.</p>
<p><code>--durable true</code> makes the queue itself survive a broker restart. The quorum type keeps copies of it on several nodes; a later lesson shows how.</p>`,
        code: `rabbitmqadmin queues declare --name payments \\
  --type quorum --durable true

rabbitmqctl list_queues name messages_ready messages_unacknowledged
# payments  0  0`,
        blocks: [orders(), broker(), payments(false)],
        rows: [queue(0, 0, 'empty'), paymentsDown],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'Payments is still down. Orders publishes the message for order 41 to the queue <code>payments</code>. What does the broker tell orders?',
          options: [
            'That payments has charged the card',
            'That the publish failed, as no consumer is connected',
            'Only that the message reached the queue',
          ],
          answer: 2,
          explain:
            'A queue accepts messages while no consumer is connected, and the broker can only report that the message is stored, because nobody has charged the card yet.',
        },
        title: 'Leave a message, move on',
        body: `<p>Orders publishes a message for order 41 to the queue and carries on with its work. It does not wait for payments, and it does not care that payments is down. This is <em>asynchronous messaging</em>: the sender hands the work over and the receiver picks it up later.</p>
<p>The broker's answer to orders only says the message reached the queue. It says nothing about the card, because nobody has charged it yet.</p>`,
        code: `rabbitmqadmin publish message --routing-key payments \\
  --payload '{"order": 41, "amount": 2500}'
# with no --exchange, the routing key names the queue`,
        blocks: [orders(true), broker(), payments(false), msg('m41', 1, '41', false, true)],
        links: [{ id: 'pub41', from: 'orders', to: 'm41', kind: 'points' }],
        rows: [queue(1, 0, 'order 41 waits'), paymentsDown],
      },
      {
        title: 'The queue absorbs the outage',
        body: `<p>Payments is still down, and orders keeps taking orders: 42 and 43 join the line behind 41. Customers see "order received", and checkout is as fast as the broker, not as slow as payments.</p>
<p>All three messages are <em>ready</em>: stored in the queue and not yet handed to any consumer. RabbitMQ counts them in <code>messages_ready</code>. The work is not done, only kept safe until someone can do it.</p>`,
        code: `rabbitmqctl list_queues name messages_ready messages_unacknowledged
# payments  3  0`,
        blocks: [
          orders(),
          broker(),
          payments(false),
          msg('m41', 1, '41'),
          msg('m42', 2, '42', false, true),
          msg('m43', 3, '43', false, true),
        ],
        rows: [queue(3, 0, 'orders 41, 42, 43 wait'), paymentsDown],
      },
      {
        ask: {
          kind: 'pick',
          prompt: 'Payments comes back and consumes from the queue. Which message does RabbitMQ deliver to it first?',
          answer: 'm41',
          explain:
            'A queue hands out messages first in, first out, so the oldest one, 41 at the head, goes first while 42 and 43 wait.',
        },
        title: 'Payments comes back',
        body: `<p>Payments restarts and registers as a <em>consumer</em> of the queue: a program that asks the broker to push it messages as they arrive. RabbitMQ delivers 41, the oldest. Until payments confirms it, the broker keeps 41 as unacknowledged: delivered, but not finished.</p>
<p>42 and 43 are still ready. Payments works through the backlog at its own pace, not at the pace orders sends.</p>`,
        code: `rabbitmqctl list_queues name messages_ready \\
  messages_unacknowledged consumers
# payments  2  1  1`,
        blocks: [
          orders(),
          broker(),
          payments(true, true),
          msg('m41', 1, '41', true, true),
          msg('m42', 2, '42'),
          msg('m43', 3, '43'),
        ],
        links: [{ id: 'del41', from: 'm41', to: 'payments', kind: 'points' }],
        rows: [queue(2, 1, '41 delivered to payments'), svc('payments', 'running', 'charging order 41', 'live', 'up')],
      },
      {
        title: 'Done means deleted',
        body: `<p>When payments has charged the card, it sends the broker an <em>acknowledgement</em>, a short "done" for that one message. RabbitMQ then deletes 41 from the queue and delivers 42, now at the head.</p>
<p>The price of this design: orders no longer learns the result in a reply. If it needs to know, payments must tell it, often with a message of its own. The rest of this course is about what can go wrong in between.</p>`,
        code: `rabbitmqctl list_queues name messages_ready \\
  messages_unacknowledged consumers
# payments  1  1  1`,
        blocks: [orders(), broker(), payments(true), msg('m42', 1, '42', true, true), msg('m43', 2, '43')],
        links: [{ id: 'del42', from: 'm42', to: 'payments', kind: 'points' }],
        rows: [
          queue(1, 1, '41 acked and deleted, 42 delivered'),
          svc('payments', 'running', 'charging order 42', 'live', 'up'),
        ],
      },
    ],
  },
  takeaways: [
    'A synchronous call makes the caller wait, so the callee’s time and outages become the caller’s too.',
    'A broker sits in between: the sender only needs the broker to be up, and the receiver reads when it can.',
    'A message waits in the queue as ready, is unacknowledged while a consumer works on it, and is deleted once acknowledged.',
    'Asynchronous messaging trades the immediate answer for independence: results have to travel back another way.',
  ],
  further: [
    { label: 'RabbitMQ: Queues', href: 'https://www.rabbitmq.com/docs/queues' },
    {
      label: 'RabbitMQ: Consumer acknowledgements and publisher confirms',
      href: 'https://www.rabbitmq.com/docs/confirms',
    },
    { label: 'RabbitMQ: rabbitmqadmin v2', href: 'https://www.rabbitmq.com/docs/management-cli' },
    { label: 'RabbitMQ: rabbitmqctl (list_queues)', href: 'https://www.rabbitmq.com/docs/man/rabbitmqctl.8' },
  ],
};

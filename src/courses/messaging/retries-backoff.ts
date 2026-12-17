import type { Block, Link } from '@/lib/iso/types';
import { pillar, row } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage, back: a time grid. Each row is one client (A, B, C) calling the payments service; each column is one
 * second, so a block's x position is the moment of a call. Front: a RabbitMQ queue `orders` (head on the left)
 * and its wait queue `orders.wait`, one tile per message.
 * Block ids: `A0`..`C4` calls (row letter + attempt number), `A0s1`.. per-second bundles of a tight loop,
 * o1..o4 messages in the queues, `svc` the payments service, `worker` the queue's consumer.
 */

const Q_X = 1;
const Q_Y = 6;
const W_X = 6;

const ROWS = ['A', 'B', 'C'] as const;
type Client = (typeof ROWS)[number];

const svc = (focus = false) => pillar('svc', 3.6, -1.9, 'payments', { kind: M.other, focus });
const worker = (focus = false) => pillar('worker', 0.1, 4.5, 'worker', { kind: M.consumer, focus });

/** One call by client `c` at time `t` seconds; fails unless `ok`. */
const call = (c: Client, n: number, t: number, ok = false, focus = false): Block => ({
  id: `${c}${n}`,
  x: t + 0.05,
  y: ROWS.indexOf(c) + 0.3,
  w: 0.4,
  d: 0.4,
  kind: ok ? M.message : M.gone,
  label: String(n + 1),
  focus,
});

/** Calls at the given times; those at or after `upAt` succeed. */
const calls = (c: Client, times: number[], upAt = Infinity, focus = false) =>
  times.map((t, n) => call(c, n, t, t >= upAt, focus));

/** A tight loop: one block per second, labelled with the number of calls in it. */
const loop = (c: Client, seconds: number): Block[] =>
  Array.from({ length: seconds }, (_, s) => ({
    id: `${c}0s${s}`,
    x: s + 0.14,
    y: ROWS.indexOf(c) + 0.14,
    kind: M.gone,
    label: '50',
    focus: s === 0,
  }));

const DOUBLING = [0, 1, 3, 7];
const UP_AT = 4;
const JITTER: Record<Client, number[]> = {
  A: [0, 0.7, 2.2, 5.0],
  B: [0, 0.5, 1.9, 2.6, 6.1],
  C: [0, 0.9, 1.4, 4.4],
};

const q = (n: number, id: string, kind: Block['kind'], focus = false): Block => ({
  id,
  x: Q_X + n - 1 + 0.14,
  y: Q_Y + 0.14,
  kind,
  label: id,
  focus,
});
const wait = (n: number, id: string, focus = false): Block => ({
  id,
  x: W_X + n - 1 + 0.14,
  y: Q_Y + 0.14,
  kind: M.parked,
  h: 0.6,
  label: id,
  focus,
});

const link = (id: string, from: string, to: string, kind: Link['kind'] = 'points'): Link => ({ id, from, to, kind });
const r = (who: string, when: string, what: string, state: Parameters<typeof row>[1], label?: string) =>
  row([who, when, what], state, label);

export const lesson: Lesson = {
  slug: 'retries-backoff',
  module: 'delivery',
  title: 'Retrying without a storm',
  summary:
    'A service goes down and every client calls it again at once, then again, in step. Watch calls spread out as the waits double and turn random, and watch a failed message wait in a side queue instead of blocking the rest. These are retries with backoff and jitter, and retry queues.',
  minutes: 11,
  versions: 'Kafka 4.0 to 4.4, RabbitMQ 4.0 to 4.4',
  prerequisites: ['What "at least once" really promises', 'Why a consumer says "done"', 'Where failed messages go'],
  scene: {
    floors: [
      {
        x: 0,
        y: 0,
        cols: 8,
        rows: 3,
        label: 'calls over time',
        colLabels: ['0s', '1s', '2s', '3s', '4s', '5s', '6s', '7s'],
        rowLabels: ['A', 'B', 'C'],
      },
      { x: Q_X, y: Q_Y, cols: 4, rows: 1, numbers: false, label: 'orders' },
      { x: W_X, y: Q_Y, cols: 3, rows: 1, numbers: false, label: 'orders.wait' },
    ],
    legend: legend(
      ['gone', 'failed call'],
      ['message', 'worked · message'],
      ['inflight', 'being handled'],
      ['parked', 'waiting to retry'],
      ['other', 'payments'],
      'consumer',
    ),
    inspector: {
      title: 'Who calls when',
      hint: 'the service is down from 0 s to 4 s; times are examples',
      columns: ['who', 'when', 'what'],
    },
    steps: [
      {
        title: 'Calls fail at the same moment',
        body: `<p>Three consumers, A, B and C, each handle a message by calling the payments service. Each row of the grid is one consumer; each column is one second. At 0 s the service restarts and every call fails.</p>
<p>The failure is probably temporary, so each consumer will make a <em>retry</em>: the same call again, a little later. How much later decides whether the service can come back.</p>`,
        code: `curl -s -o /dev/null -w '%{http_code}\\n' \\
  http://payments.internal/health
# 503`,
        blocks: [...calls('A', [0]), ...calls('B', [0]), ...calls('C', [0]), svc(true)],
        links: [link('down', 'A0', 'svc')],
        rows: [
          r('A, B, C', '0 s', 'first call fails', 'dead', 'failed'),
          r('payments', '0 s to 4 s', 'restarting', 'warning', 'down'),
        ],
      },
      {
        title: 'Retrying at once',
        body: `<p>The simplest code retries in a loop with no pause. Suppose a refused call fails in 20 ms: each consumer then makes 50 calls a second, and the three together 150.</p>
<p>Each block here is one second of one consumer: 50 failed calls. The service spends its restart answering errors, and every extra consumer adds 50 more calls a second. Retrying immediately turns a short outage into a load spike.</p>`,
        code: `# a tight retry loop: never do this
until curl -sf http://payments.internal/charge; do :; done`,
        blocks: [...loop('A', 4), ...loop('B', 4), ...loop('C', 4), svc(true)],
        rows: [
          r('A, B, C', '0 s to 4 s', '50 calls a second each', 'dead', 'failed'),
          r('payments', '0 s to 4 s', '150 calls a second', 'warning', 'overloaded'),
        ],
      },
      {
        title: 'Wait longer after each failure',
        body: `<p>With <em>exponential backoff</em>, the wait doubles after each failure: 1 s, then 2 s, then 4 s. A cap, here 8 s, stops it from growing without end.</p>
<p>Each consumer now calls at 0, 1, 3 and 7 seconds: four calls instead of about 200. The service is back at 4 s, so the call at 7 s works. Each wait costs the service one call, not fifty a second.</p>`,
        code: `delay=1
until curl -sf http://payments.internal/charge; do
  sleep "$delay"
  delay=$(( delay * 2 > 8 ? 8 : delay * 2 ))   # 1, 2, 4, 8, 8 ...
done`,
        blocks: [...calls('A', DOUBLING, UP_AT), ...calls('B', DOUBLING, UP_AT), ...calls('C', DOUBLING, UP_AT), svc()],
        rows: [
          r('A', '0, 1, 3, 7 s', '3 failed, 1 worked', 'live', 'backoff'),
          r('B', '0, 1, 3, 7 s', '3 failed, 1 worked', 'live', 'backoff'),
          r('C', '0, 1, 3, 7 s', '3 failed, 1 worked', 'live', 'backoff'),
        ],
      },
      {
        title: 'Backoff alone stays in step',
        body: `<p>Look down the columns. A, B and C failed at the same moment, so they wait the same times and call again at the same moments: three calls at 1 s, three at 3 s, three at 7 s.</p>
<p>With three consumers that is harmless. With 3,000 it is a wave every few seconds and silence in between. Marc Brooker's simulation on the AWS Architecture Blog shows the same: backoff spaces the calls out, but they still arrive in clusters.</p>`,
        code: `# every consumer computes the same waits: 1, 2, 4 s
# so they all call at 1 s, 3 s and 7 s`,
        blocks: [
          ...calls('A', DOUBLING, UP_AT, true),
          ...calls('B', DOUBLING, UP_AT, true),
          ...calls('C', DOUBLING, UP_AT, true),
          svc(),
        ],
        rows: [
          r('1 s', 'A, B, C', '3 calls together', 'warning', 'cluster'),
          r('3 s', 'A, B, C', '3 calls together', 'warning', 'cluster'),
          r('7 s', 'A, B, C', '3 calls together', 'live', 'cluster'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'Each consumer now sleeps a random time between zero and its current backoff. What happens to the three calls at 1 s?',
          options: [
            'They still arrive together, only earlier',
            'They spread out to different moments',
            'They all move to the 8 s cap',
          ],
          answer: 1,
          explain:
            'Each consumer draws its own random wait, so calls that failed together no longer retry together, and the clusters break up.',
        },
        title: 'Add randomness to the wait',
        body: `<p><em>Jitter</em> is randomness in the wait. With "full jitter", each consumer sleeps a random time between zero and its current backoff: up to 1 s, then up to 2 s, then up to 4 s.</p>
<p>The calls no longer line up. In Brooker's simulation with 100 contending clients, full jitter cut the number of calls by more than half compared with plain backoff, and the work finished sooner. Here B is unlucky and needs a fifth call.</p>`,
        code: `delay=1
until curl -sf http://payments.internal/charge; do
  ms=$(( RANDOM % (delay * 1000) ))          # 0 .. delay s
  sleep "$(( ms / 1000 )).$(printf '%03d' $(( ms % 1000 )))"
  delay=$(( delay * 2 > 8 ? 8 : delay * 2 ))
done`,
        blocks: [
          ...calls('A', JITTER.A, UP_AT, true),
          ...calls('B', JITTER.B, UP_AT, true),
          ...calls('C', JITTER.C, UP_AT, true),
          svc(),
        ],
        rows: [
          r('A', '0, 0.7, 2.2, 5.0 s', 'worked at 5.0 s', 'live', 'jitter'),
          r('B', '0, 0.5, 1.9, 2.6, 6.1 s', 'worked at 6.1 s', 'live', 'jitter'),
          r('C', '0, 0.9, 1.4, 4.4 s', 'worked at 4.4 s', 'live', 'jitter'),
        ],
      },
      {
        title: "Kafka's producer already does this",
        body: `<p>The Kafka producer retries failed sends on its own, with the same recipe. It waits <code>retry.backoff.ms</code>, 100 ms by default, doubles the wait after each failure up to <code>retry.backoff.max.ms</code>, 1 second by default, and moves each wait randomly up to 20% either way.</p>
<p>It stops when <code>delivery.timeout.ms</code>, 2 minutes by default, runs out. Raise the cap if your brokers need longer to recover; the defaults already include jitter.</p>`,
        code: `kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic orders \\
  --producer-property retry.backoff.ms=100 \\
  --producer-property retry.backoff.max.ms=5000
# waits about 100, 200, 400 ms ... up to 5 s, each ±20%`,
        blocks: [...calls('A', JITTER.A, UP_AT), ...calls('B', JITTER.B, UP_AT), ...calls('C', JITTER.C, UP_AT), svc()],
        rows: [
          r('retry.backoff.ms', 'first wait', '100 ms', 'neutral', 'default'),
          r('retry.backoff.max.ms', 'cap', '1000 ms', 'neutral', 'default'),
          r('jitter', 'every wait', '±20%', 'neutral', 'built in'),
          r('delivery.timeout.ms', 'give up after', '120000 ms', 'neutral', 'default'),
        ],
      },
      {
        title: 'Waiting inside the handler',
        body: `<p>Now a queue. The consumer <code>worker</code> gets <code>o1</code>, and the payment call for it fails. If the handler sleeps and retries, it holds <code>o1</code> unacknowledged the whole time.</p>
<p>With one consumer and a prefetch of 1, nothing behind <code>o1</code> moves while it waits, even messages that would work. On a Kafka partition it is the same: the consumer cannot move past a record it has not finished. A long backoff inside the handler stalls the line.</p>`,
        code: `rabbitmqctl list_queues name messages_ready messages_unacknowledged
# orders       3  1     o1 held while the handler sleeps
# orders.wait  0  0`,
        blocks: [
          q(1, 'o1', M.inflight, true),
          q(2, 'o2', M.message),
          q(3, 'o3', M.message),
          q(4, 'o4', M.message),
          worker(true),
        ],
        links: [link('h1', 'worker', 'o1', 'sees')],
        rows: [
          r('orders', 'now', 'o1 unacked, sleeping', 'new', 'held'),
          r('orders', 'now', 'o2, o3, o4', 'warning', 'stuck'),
        ],
      },
      {
        title: 'Send it to a wait queue',
        body: `<p>Instead, the handler rejects <code>o1</code> without requeueing it. A policy on <code>orders</code> dead-letters it to <code>orders.wait</code>, a <em>retry queue</em> with no consumers. Its message TTL is 5 seconds, and its own dead-letter settings point back to <code>orders</code>.</p>
<p>The worker is free at once and moves on to <code>o2</code>, while <code>o1</code> waits on the side. The rejection matters: RabbitMQ drops a message that loops between queues with no rejection anywhere in the loop, and this loop has one.</p>`,
        code: `rabbitmqctl set_policy orders-retry '^orders$' \\
  '{"dead-letter-exchange":"","dead-letter-routing-key":"orders.wait"}' \\
  --apply-to queues
rabbitmqctl set_policy orders-wait '^orders\\.wait$' \\
  '{"message-ttl":5000,"dead-letter-exchange":"","dead-letter-routing-key":"orders"}' \\
  --apply-to queues`,
        blocks: [
          q(2, 'o2', M.inflight, true),
          q(3, 'o3', M.message),
          q(4, 'o4', M.message),
          wait(1, 'o1', true),
          worker(),
        ],
        links: [link('h2', 'worker', 'o2', 'sees')],
        rows: [
          r('orders.wait', '0 s to 5 s', 'o1', 'frozen', 'waiting'),
          r('orders', 'now', 'o2 being handled', 'new', 'unacked'),
          r('orders', 'now', 'o3, o4', 'live', 'ready'),
        ],
      },
      {
        ask: {
          kind: 'pick',
          prompt:
            'After 5 seconds <code>o1</code> expires in <code>orders.wait</code> and is dead-lettered back to <code>orders</code>. Which message will it be right behind?',
          answer: 'o4',
          explain:
            'A dead-lettered message is published to <code>orders</code> like a new one, so it joins the tail behind <code>o4</code>, not its old place at the head.',
        },
        title: 'Back in line after the delay',
        body: `<p>After 5 seconds <code>o1</code> expires in the wait queue and is dead-lettered back to <code>orders</code>, at the tail. Its <code>x-death</code> header counts how often it was rejected from <code>orders</code>, so the handler knows which attempt this is.</p>
<p>For a longer wait the next time, use one wait queue per delay, such as 5 s, 30 s and 5 min. Expired messages leave a queue only from its head, so mixed delays in one queue would hold each other up.</p>`,
        code: `rabbitmqctl list_queues name messages_ready messages_unacknowledged
# orders       3  0     o3, o4, o1
# orders.wait  0  0`,
        blocks: [q(1, 'o3', M.message), q(2, 'o4', M.message), q(3, 'o1', M.message, true), worker()],
        rows: [
          r('orders', 'after 5 s', 'o3, o4, o1', 'live', 'ready'),
          r('o1 x-death', 'queue orders', 'reason rejected, count 1', 'neutral', 'header'),
        ],
      },
      {
        title: 'Other ways to wait',
        body: `<p>Since RabbitMQ 4.3, quorum queues can delay a returned message themselves, with linear back-off: the wait grows with each failed delivery, up to a maximum. The docs recommend it over the dead-letter cycle shown here.</p>
<p>Kafka has no per-message delay. Teams build the same idea with retry topics: the handler copies a failing record to a topic such as <code>orders-retry-5s</code> and commits, and a separate consumer handles it once it is 5 seconds old.</p>`,
        code: `# RabbitMQ 4.3 and later, on a quorum queue:
#   x-delayed-retry-type  failed
#   x-delayed-retry-min   1000    (ms)
#   x-delayed-retry-max   30000   (ms)
kafka-topics.sh --bootstrap-server localhost:9092 \\
  --create --topic orders-retry-5s --partitions 3`,
        blocks: [q(1, 'o3', M.message), q(2, 'o4', M.message), q(3, 'o1', M.message), worker()],
        rows: [
          r('RabbitMQ 4.3+', 'quorum queue', 'delay = min(min × count, max)', 'live', 'built in'),
          r('Kafka', 'retry topic', 'commit, retry from another topic', 'neutral', 'pattern'),
        ],
      },
    ],
  },
  takeaways: [
    'Retrying at once multiplies the load on a service that is already failing.',
    'Exponential backoff doubles the wait after each failure, up to a cap.',
    'Backoff alone keeps clients in step; full jitter (a random wait between zero and the backoff) spreads their calls and cuts the total.',
    'The Kafka producer already backs off from retry.backoff.ms to retry.backoff.max.ms with ±20% jitter.',
    'Do not sleep inside a consumer: move the message to a wait queue or retry topic so the rest keeps flowing.',
  ],
  further: [
    {
      label: 'Kafka producer configs: retry.backoff.ms, retry.backoff.max.ms',
      href: 'https://kafka.apache.org/44/configuration/producer-configs/',
    },
    { label: 'RabbitMQ: dead letter exchanges and delayed retries', href: 'https://www.rabbitmq.com/docs/dlx' },
    { label: 'RabbitMQ: quorum queues, delayed retry', href: 'https://www.rabbitmq.com/docs/quorum-queues' },
    {
      label: 'Marc Brooker: Exponential Backoff And Jitter (AWS Architecture Blog)',
      href: 'https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/',
    },
  ],
};

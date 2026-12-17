import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: the topic `payments` as a grid, one row per partition (p0 at the back) and one tile per offset. Block ids
 * are positions: p1m2 = partition 1, offset 2. Labels are key and sequence: c2.3 is the third event for customer
 * c2. The flat `hash` block behind the floor is the producer's partitioner; the shop pillar produces, the bill
 * pillar consumes. The partitions in this lesson are the real murmur2 results for keys c2, c3 and c5.
 */

/** The message each offset holds, per partition, by the end of the lesson. */
const P = [
  ['c5.1', 'c5.2'],
  ['c2.1', 'c2.2', 'c2.3', 'c2.4', 'c2.5', 'c3.3'],
  ['c3.1', 'c3.2', 'n1', 'n2', 'n3'],
];

/** How many messages each partition holds in a step, and which offsets are still in flight. */
const topic = (counts: [number, number, number], focus: string[] = [], inflight: string[] = []): Block[] =>
  P.flatMap((msgs, p) =>
    msgs.slice(0, counts[p]).map((v, i) => {
      const id = `p${p}m${i}`;
      return tup(id, i + 1, inflight.includes(id) ? M.inflight : M.message, v, { y0: p, focus: focus.includes(id) });
    }),
  );

const shop = (focus = false) => pillar('shop', 0.6, -1.9, 'shop', { kind: M.producer, h: 1.5, focus });
const hash = (focus = false): Block => ({
  id: 'hash',
  x: 2.1,
  y: -1.6,
  w: 0.9,
  d: 0.72,
  h: 0.5,
  kind: M.key,
  label: 'hash',
  focus,
});
const bill = (focus = false) => pillar('bill', 5.4, -1.9, 'bill', { kind: M.consumer, h: 1.2, focus });

const via = (to: string): Link[] => [
  { id: 'send', from: 'shop', to: 'hash', kind: 'points' },
  { id: `route-${to}`, from: 'hash', to, kind: 'points' },
];
const reads = (to: string): Link => ({ id: `read-${to}`, from: 'bill', to, kind: 'sees' });

const msg = (
  key: string,
  partition: string,
  offset: string,
  note: string,
  state: InspectorRow['state'] = 'live',
  label?: string,
) => row([key, partition, offset, note], state, label);

const offsets = ['0', '1', '2', '3', '4', '5'];

export const lesson: Lesson = {
  slug: 'keys-ordering',
  module: 'log',
  title: 'Same key, same order',
  summary:
    'Watch a producer hash each message key to pick a partition, see every event of one customer line up in one log, and see what breaks that order: no key, careless retries, and adding partitions. These are message keys and per-partition order.',
  minutes: 10,
  versions: 'Kafka 4.2 to 4.4',
  prerequisites: ['A topic is a set of append-only files', 'Sharing a topic between consumers'],
  scene: {
    floors: [{ x: 0, y: 0, cols: 6, rows: 3, label: 'payments', colLabels: offsets, rowLabels: ['p0', 'p1', 'p2'] }],
    legend: legend(
      ['message', 'stored message'],
      ['inflight', 'sent, not confirmed'],
      ['key', 'partitioner'],
      ['producer', 'producer'],
      ['consumer', 'consumer'],
    ),
    inspector: {
      title: 'Where each key goes',
      hint: 'partition = (murmur2(key) &amp; 0x7fffffff) % partitions, computed for these keys',
      columns: ['key', 'partition', 'offset', 'note'],
    },
    steps: [
      {
        title: 'A message can carry a key',
        body: `<p>Besides its value, a Kafka message can carry a <em>key</em>: a few bytes the producer chooses, usually the ID of the thing the message is about. Here the shop sends payment events and uses the customer ID as the key.</p>
<p>The console producer reads the key before the colon. The first event for customer <code>c2</code> lands in partition 1 at offset 0. Why partition 1 is the next step.</p>`,
        code: `kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic payments --reader-property parse.key=true \\
  --reader-property key.separator=:
> c2:paid 40`,
        blocks: [...topic([0, 1, 0], ['p1m0']), shop(true), hash()],
        links: via('p1m0'),
        rows: [msg('c2', '1', '0', 'paid 40', 'new', 'written')],
      },
      {
        title: 'The partitioner hashes the key',
        body: `<p>Before sending, the producer's <em>partitioner</em> picks the partition. With a key and no custom partitioner, it runs the murmur2 hash over the key bytes, clears the sign bit, and takes the remainder after dividing by the number of partitions.</p>
<p>For <code>c2</code> that remainder is 1, for <code>c3</code> it is 2 and for <code>c5</code> it is 0. The result depends only on the key bytes and the partition count, so every producer in every language that uses this hash makes the same choice.</p>`,
        code: `kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic payments --reader-property parse.key=true \\
  --reader-property key.separator=:
> c3:paid 15
> c5:paid 99`,
        blocks: [...topic([1, 1, 1], ['p0m0', 'p2m0']), shop(), hash(true)],
        links: via('p0m0'),
        rows: [
          msg('c2', '292140517 % 3 = 1', '0', 'paid 40'),
          msg('c3', '1044721541 % 3 = 2', '0', 'paid 15', 'new', 'written'),
          msg('c5', '1872739959 % 3 = 0', '0', 'paid 99', 'new', 'written'),
        ],
      },
      {
        title: 'Same key, same partition',
        body: `<p>More events arrive: a refund for <code>c2</code>, a second payment for <code>c5</code>, a refund for <code>c3</code>, then a third event for <code>c2</code>. Each one hashes to the same partition as that customer's earlier events.</p>
<p>So the whole history of one customer sits in one log, in the order the producer sent it. Customers share partitions: many keys hash to each one. The guarantee is about one key, not about one key per partition.</p>`,
        code: `> c2:refund 40
> c5:paid 12
> c3:refund 15
> c2:paid 25`,
        blocks: [...topic([2, 3, 2], ['p1m1', 'p1m2']), shop(), hash()],
        links: via('p1m2'),
        rows: [
          msg('c2', '1', '0, 1, 2', 'paid, refund, paid', 'key', 'same partition'),
          msg('c3', '2', '0, 1', 'paid, refund', 'key', 'same partition'),
          msg('c5', '0', '0, 1', 'paid, paid', 'key', 'same partition'),
        ],
      },
      {
        title: 'Order holds inside a partition',
        body: `<p>A billing consumer reads partition 1. It always gets the messages in offset order: <code>c2.1</code>, then <code>c2.2</code>, then <code>c2.3</code>. This is <em>per-partition order</em>: Kafka promises that a consumer of one partition reads its messages in exactly the order they were written.</p>
<p>That is why the key matters. A refund can never overtake the payment it refunds, as long as both carry the same key and the producer sent them in that order.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic payments --partition 1 --offset earliest \\
  --formatter-property print.key=true
# c2\tpaid 40
# c2\trefund 40
# c2\tpaid 25`,
        blocks: [...topic([2, 3, 2], ['p1m0', 'p1m1', 'p1m2']), bill(true)],
        links: [reads('p1m0')],
        rows: [
          msg('c2', '1', '0', 'paid 40', 'live', 'read 1st'),
          msg('c2', '1', '1', 'refund 40', 'live', 'read 2nd'),
          msg('c2', '1', '2', 'paid 25', 'live', 'read 3rd'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'The producer sent <code>c5.2</code> before <code>c2.3</code>. A consumer reads the whole topic. Which does it get first?',
          options: [
            '<code>c5.2</code>, because it was sent first',
            '<code>c2.3</code>, because its offset is higher',
            'Either one: the order is not fixed',
          ],
          answer: 2,
          explain:
            'The two messages sit in different partitions, and Kafka keeps order only inside a partition, so a consumer of the whole topic may get either one first.',
        },
        title: 'No order across partitions',
        body: `<p>The producer sent <code>c5.2</code> before <code>c2.3</code>. A consumer that reads the whole topic may still get <code>c2.3</code> first. Kafka records order only inside a partition. Between partitions there is no order to keep, so the consumer may hand them over in any mix.</p>
<p>This is fine when events about different customers are independent. When two events must stay in order, give them the same key, or put them in a topic with one partition and accept one reader.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic payments --from-beginning \\
  --formatter-property print.partition=true \\
  --formatter-property print.key=true
# partitions interleave in any order; each one stays in order`,
        blocks: [...topic([2, 3, 2], ['p0m1', 'p1m2']), bill(true)],
        links: [reads('p0m1'), reads('p1m2'), reads('p2m1')],
        rows: [
          msg('c5', '0', '1', 'sent before c2.3', 'neutral', 'any order'),
          msg('c2', '1', '2', 'sent after c5.2', 'neutral', 'any order'),
        ],
      },
      {
        title: 'No key: one partition per batch',
        body: `<p>Messages without a key have no hash to follow. The producer uses <em>sticky partitioning</em>: it sends keyless messages to one partition until at least <code>batch.size</code> bytes, 16384 by default, have gone there, then picks another.</p>
<p>Here three keyless events land together in partition 2. By default the producer also sends more to partitions whose brokers answer faster. Keyless messages spread over the topic in time, with no order between them across partitions.</p>`,
        code: `kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic payments
> heartbeat
> heartbeat
> heartbeat`,
        blocks: [...topic([2, 3, 5], ['p2m2', 'p2m3', 'p2m4']), shop(true), hash()],
        links: via('p2m4'),
        rows: [
          msg('(none)', '2', '2, 3, 4', 'sticky partition', 'new', 'no key'),
          msg('batch.size', '16384', '—', 'bytes before switching', 'neutral', 'default'),
        ],
      },
      {
        title: 'Retries that keep the order',
        body: `<p>A producer can have up to 5 requests in flight per connection (<code>max.in.flight.requests.per.connection</code>). If the first one fails and is retried while the second succeeds, the second could land first.</p>
<p>The <em>idempotent producer</em>, on by default, prevents that: the producer sends a sequence number with every batch, and the broker writes a producer's batches to a partition only in that sequence. With idempotence turned off and more than one request in flight, a retry can reorder messages, even with the same key.</p>`,
        code: `kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic payments --reader-property parse.key=true \\
  --reader-property key.separator=: \\
  --command-property enable.idempotence=true
> c2:paid 10
> c2:paid 20`,
        blocks: [...topic([2, 5, 5], ['p1m3', 'p1m4'], ['p1m3', 'p1m4']), shop(true), hash()],
        links: via('p1m4'),
        rows: [
          msg('c2', '1', '3', 'paid 10, retried', 'new', 'in flight'),
          msg('c2', '1', '4', 'paid 20, waits for 3', 'new', 'in flight'),
          msg('enable.idempotence', 'true', '—', 'keeps order on retry', 'neutral', 'default'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt: 'The topic grows from 3 to 4 partitions. What happens to the keys and their stored messages?',
          options: [
            'Old messages move so each key stays in one partition',
            'Some keys go to other partitions; old messages stay put',
            'Nothing: every key keeps its partition for good',
          ],
          answer: 1,
          explain:
            'The partitioner divides the same hash by 4 instead of 3, so some keys land elsewhere, and Kafka does not move messages already written.',
        },
        title: 'More partitions move keys',
        body: `<p>The topic grows from 3 to 4 partitions. The hash of each key stays the same, but the remainder after dividing by 4 is different: <code>c3</code> now goes to partition 1, <code>c5</code> to the new partition 3. Kafka does not move old messages.</p>
<p>So <code>c3.3</code> lands in partition 1 while <code>c3.1</code> and <code>c3.2</code> stay in partition 2, and a consumer can read <code>c3.3</code> before them. Plan the partition count before relying on key order.</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 --alter \\
  --topic payments --partitions 4
# (partition 3 is new; the stage does not draw it)`,
        blocks: [...topic([2, 6, 5], ['p1m5', 'p2m0', 'p2m1']), shop(), hash(true)],
        links: via('p1m5'),
        rows: [
          msg('c2', '292140517 % 4 = 1', '0–4', 'stays in 1'),
          msg('c3', '1044721541 % 4 = 1', '5', 'was 2, now 1', 'warning', 'moved'),
          msg('c5', '1872739959 % 4 = 3', '—', 'was 0, now 3', 'warning', 'moved'),
        ],
      },
    ],
  },
  takeaways: [
    'With a key, the default partitioner picks murmur2(key) modulo the partition count, so the same key always goes to the same partition while the count stays the same.',
    'Kafka keeps order within a partition only. Events that must stay in order need the same key; across partitions there is no order.',
    'Messages without a key are sent to one partition at a time (sticky partitioning) and switch after batch.size bytes, 16384 by default.',
    'The idempotent producer, on by default, keeps order through retries with up to 5 requests in flight.',
    'Adding partitions changes where keys go, and old messages stay put, so one key’s history can end up split across two partitions.',
  ],
  further: [
    {
      label: 'Kafka docs: producer configs (partitioner, acks, idempotence)',
      href: 'https://kafka.apache.org/44/configuration/producer-configs/',
    },
    {
      label: 'Kafka docs: introduction (keys and order)',
      href: 'https://kafka.apache.org/44/getting-started/introduction/',
    },
    { label: 'Kafka docs: modifying topics', href: 'https://kafka.apache.org/44/operations/basic-kafka-operations/' },
    {
      label: 'BuiltInPartitioner.java (partitionForKey)',
      href: 'https://github.com/apache/kafka/blob/4.4/clients/src/main/java/org/apache/kafka/clients/producer/internals/BuiltInPartitioner.java',
    },
  ],
};

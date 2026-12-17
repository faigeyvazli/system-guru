import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: one partition, `orders` p0, replicated on three brokers, one floor per broker (broker 1 at the back), one
 * tile per offset. Block ids are broker and offset: b2m4 = broker 2's copy of offset 4. On the leader, teal is
 * below the high watermark (committed), amber is written but not yet on every in-sync replica. Grey copies sit on
 * followers. The shop pillar produces, the bill pillar consumes.
 */

const Y = { 1: 0, 2: 3, 3: 6 } as const;
type Broker = keyof typeof Y;
const VALUES = ['o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'o7'];

const ids = (b: Broker, count: number) => VALUES.slice(0, count).map((v, i) => ({ id: `b${b}m${i}`, v, i }));

/** The leader's log: offsets below `hw` are committed, the rest are written but not committed. */
const leader = (b: Broker, count: number, hw: number, focus: number[] = []): Block[] =>
  ids(b, count).map(({ id, v, i }) =>
    tup(id, i + 1, i < hw ? M.message : M.inflight, v, { y0: Y[b], focus: focus.includes(i) }),
  );
/** A follower's copy. */
const follower = (b: Broker, count: number, focus: number[] = []): Block[] =>
  ids(b, count).map(({ id, v, i }) => tup(id, i + 1, M.replica, v, { y0: Y[b], focus: focus.includes(i) }));
/** A broker that is down: its copy is on disk but nobody can reach it. */
const down = (b: Broker, count: number): Block[] =>
  ids(b, count).map(({ id, v, i }) => tup(id, i + 1, M.gone, v, { y0: Y[b] }));

const shop = (focus = false) => pillar('shop', 0.6, -1.8, 'shop', { kind: M.producer, h: 1.5, focus });
const bill = (focus = false) => pillar('bill', 6.2, -1.8, 'bill', { kind: M.consumer, h: 1.2, focus });

const write = (to: string): Link => ({ id: `w-${to}`, from: 'shop', to, kind: 'points' });
const copy = (from: string, to: string): Link => ({ id: `f-${to}`, from, to, kind: 'sees' });
const read = (to: string): Link => ({ id: `r-${to}`, from: 'bill', to, kind: 'sees' });

const who = (name: string, role: string, offsets: string, note: string, state: InspectorRow['state'], label?: string) =>
  row([name, role, offsets, note], state, label);

const offsets = ['0', '1', '2', '3', '4', '5', '6'];

export const lesson: Lesson = {
  slug: 'replication-isr',
  module: 'log',
  title: 'When the broker says "written"',
  summary:
    'Follow one partition copied to three brokers: a leader takes each write, followers copy it, and the producer hears "written" only when enough copies exist. Then lose a follower and the leader, and see what Kafka refuses to do. This is replication with in-sync replicas and acks=all.',
  minutes: 12,
  versions: 'Kafka 4.2 to 4.4',
  prerequisites: ['A topic is a set of append-only files', 'What "at least once" really promises'],
  scene: {
    floors: [
      { x: 0, y: Y[1], cols: 7, rows: 1, label: 'broker 1 · p0', colLabels: offsets },
      { x: 0, y: Y[2], cols: 7, rows: 1, label: 'broker 2 · p0', colLabels: offsets },
      { x: 0, y: Y[3], cols: 7, rows: 1, label: 'broker 3 · p0', colLabels: offsets },
    ],
    legend: legend(
      ['message', 'committed'],
      ['inflight', 'not committed yet'],
      ['replica', 'follower copy'],
      ['gone', 'broker down'],
      ['producer', 'producer'],
      ['consumer', 'consumer'],
    ),
    inspector: {
      title: 'Partition orders-0',
      hint: 'roles and ISR as <code>kafka-topics.sh --describe</code> shows them; order values are examples',
      columns: ['who', 'role', 'offsets', 'note'],
    },
    whatIf: {
      label: 'acks',
      options: ['all', '1'],
      steps: {
        2: {
          title: 'The leader takes every write',
          body: `<p>One copy is the <em>leader</em>: producers send writes to it, and by default consumers read from it too. Here broker 1 leads. The other two copies never take writes from clients.</p>
<p>The shop sends order 4 with <code>acks=1</code>, a producer setting that asks the leader to reply as soon as the write is in its own log. Broker 1 appends it at offset 3 and replies "written". Yet order 4 is on one broker only: if broker 1's disk died right now, order 4 would be gone.</p>`,
          code: `kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic orders --command-property acks=1
> o4`,
          blocks: [...leader(1, 4, 3, [3]), ...follower(2, 3), ...follower(3, 3), shop(true)],
          links: [write('b1m3')],
          rows: [
            who('broker 1', 'leader', '0–3', 'offset 3 here only, reply sent', 'new', 'leader'),
            who('broker 2', 'follower', '0–2', '', 'frozen', 'replica'),
            who('broker 3', 'follower', '0–2', '', 'frozen', 'replica'),
          ],
        },
        6: {
          title: 'What acks waits for',
          body: `<p>The producer's <em><code>acks</code></em> setting says when the leader replies. With <code>acks=0</code> the producer does not wait at all. With <code>acks=all</code> the leader replies only when every in-sync replica has the message. This shop uses <code>acks=1</code>: the leader replies once the message is in its own log.</p>
<p>So the shop heard "written" for order 4 before any follower had fetched it. The high watermark did not move any sooner: it passed order 4 only when every in-sync replica had it. Since Kafka 3.0 the producer default is <code>acks=all</code>.</p>`,
          code: `kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic orders --command-property acks=1
> o4`,
          blocks: [...leader(1, 4, 4, [3]), ...follower(2, 4), ...follower(3, 4), shop(true)],
          links: [write('b1m3')],
          rows: [
            who('acks=0', 'no reply', '—', 'lost if anything fails', 'warning', 'fastest'),
            who('acks=1', 'leader only', '—', 'this shop; lost if the leader dies now', 'warning', 'leader'),
            who('acks=all', 'every ISR copy', '—', 'default since Kafka 3.0', 'live', 'safest'),
          ],
        },
        7: {
          title: 'A follower falls behind',
          body: `<p>Broker 3 has a network problem and stops fetching. Orders 5 and 6 reach the leader and broker 2 only. After 30 seconds without catching up, the leader removes broker 3 from the ISR, which is now 1, 2.</p>
<p>With <code>acks=1</code> the shop waits for none of this: broker 1 replies to each order once it is in its own log. The shop has just sent order 7, and broker 1 replied, but broker 2 has not fetched it yet. The high watermark still follows the ISR: it stays at 6, so order 7, at offset 6, is not committed.</p>`,
          code: `kafka-topics.sh --bootstrap-server localhost:9092 \\
  --describe --topic orders
# Topic: orders  Partition: 0  Leader: 1  Replicas: 1,2,3  Isr: 1,2 ...`,
          blocks: [...leader(1, 7, 6, [6]), ...follower(2, 6, [4, 5]), ...follower(3, 4), shop(true)],
          links: [write('b1m6'), copy('b1m5', 'b2m5')],
          rows: [
            who('broker 1', 'leader', '0–6', 'high watermark 6; offset 6 acked', 'live', 'leader'),
            who('broker 2', 'follower', '0–5', 'in ISR, lacks offset 6', 'frozen', 'in sync'),
            who('broker 3', 'follower', '0–3', 'out of ISR', 'warning', 'behind'),
          ],
        },
        8: {
          title: 'The leader dies: an acknowledged write is lost',
          body: `<p>Broker 1 crashes. The controller, the part of the cluster that tracks brokers, picks a new leader from the ISR: broker 2. It has every committed message, offsets 0 to 5, so consumers lose nothing they could read.</p>
<p>The shop loses order 7. Broker 1 replied "written" for it, but only broker 1 had it. Broker 2 will give offset 6 to the next order, and when broker 1 returns it deletes its own offset 6 to match. This is the risk <code>acks=1</code> takes: with <code>acks=all</code> the shop would have had no reply for order 7, so it would have known to send it again.</p>`,
          code: `kafka-topics.sh --bootstrap-server localhost:9092 \\
  --describe --topic orders
# Topic: orders  Partition: 0  Leader: 2  Replicas: 1,2,3  Isr: 2 ...`,
          blocks: [
            ...down(1, 6),
            tup('b1m6', 7, M.gone, 'o7', { y0: Y[1], focus: true }),
            ...leader(2, 6, 6, [4, 5]),
            ...follower(3, 4),
            shop(),
          ],
          rows: [
            who('broker 1', 'down', '0–6', 'order 7 was only here', 'dead', 'down'),
            who('broker 2', 'leader', '0–5', 'new leader, no order 7', 'live', 'leader'),
            who('broker 3', 'follower', '0–3', 'not eligible to lead', 'warning', 'behind'),
          ],
        },
        9: {
          title: 'Too few copies: writes go on',
          body: `<p>The ISR is now only broker 2, fewer than <code>min.insync.replicas=2</code>. That setting refuses only <code>acks=all</code> writes, so broker 2 accepts order 8 at offset 6 and replies "written". It exists on one disk only: if broker 2's disk died now, it would be lost too.</p>
<p>Consumers still cannot read it. Kafka shows a message to consumers only once every in-sync replica has it and the ISR has at least <code>min.insync.replicas</code> members. The high watermark stays at 6 until broker 3 catches up and rejoins, or broker 1 returns.</p>`,
          code: `kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic orders --command-property acks=1
> o8`,
          blocks: [
            ...down(1, 7),
            ...leader(2, 6, 6),
            tup('b2m6', 7, M.inflight, 'o8', { y0: Y[2], focus: true }),
            ...follower(3, 4),
            shop(true),
            bill(),
          ],
          links: [write('b2m6'), read('b2m5')],
          rows: [
            who('ISR', '2', '1 of 3', 'min.insync.replicas = 2', 'warning', 'too few'),
            who('acks=1 write', 'accepted', '6', 'on broker 2 only', 'new', 'not committed'),
            who('reads', 'allowed', '0–5', 'below the high watermark', 'live', 'ok'),
          ],
        },
      },
    },
    steps: [
      {
        title: 'Three copies of one partition',
        body: `<p>A topic's <em>replication factor</em> is how many brokers keep a copy of each partition. With 3, partition 0 of <code>orders</code> lives on brokers 1, 2 and 3, and up to two of them can fail without losing data.</p>
<p>Kafka copies per partition, not per topic. This topic also sets <code>min.insync.replicas=2</code>, which matters later; its default is 1. All three copies hold the same messages at the same offsets, 0 to 2.</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 --create \\
  --topic orders --partitions 1 --replication-factor 3 \\
  --config min.insync.replicas=2`,
        blocks: [...leader(1, 3, 3), ...follower(2, 3), ...follower(3, 3), shop()],
        rows: [
          who('broker 1', 'replica', '0–2', 'copy 1 of 3', 'live'),
          who('broker 2', 'replica', '0–2', 'copy 2 of 3', 'frozen', 'replica'),
          who('broker 3', 'replica', '0–2', 'copy 3 of 3', 'frozen', 'replica'),
        ],
      },
      {
        title: 'The leader takes every write',
        body: `<p>One copy is the <em>leader</em>: producers send writes to it, and by default consumers read from it too. Here broker 1 leads. The other two copies never take writes from clients.</p>
<p>The shop sends order 4. Broker 1 appends it at offset 3 in its own log. It is written once, on one broker, and not yet safe: if broker 1's disk died right now, order 4 would be gone.</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 \\
  --describe --topic orders
# Topic: orders  Partition: 0  Leader: 1  Replicas: 1,2,3  Isr: 1,2,3 ...`,
        blocks: [...leader(1, 4, 3, [3]), ...follower(2, 3), ...follower(3, 3), shop(true)],
        links: [write('b1m3')],
        rows: [
          who('broker 1', 'leader', '0–3', 'offset 3 written here only', 'new', 'leader'),
          who('broker 2', 'follower', '0–2', '', 'frozen', 'replica'),
          who('broker 3', 'follower', '0–2', '', 'frozen', 'replica'),
        ],
      },
      {
        title: 'Followers fetch from the leader',
        body: `<p>The other copies are <em>followers</em>. Each one fetches new messages from the leader, the same way a consumer does, and appends them to its own log at the same offsets.</p>
<p>Broker 2 has fetched offset 3 already. Broker 3 has not yet; its next fetch will bring it. Nothing is pushed: followers pull, so a slow follower asks less often and falls behind.</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 \\
  --describe --topic orders
# Topic: orders  Partition: 0  Leader: 1  Replicas: 1,2,3  Isr: 1,2,3 ...`,
        blocks: [...leader(1, 4, 3), ...follower(2, 4, [3]), ...follower(3, 3), shop()],
        links: [copy('b1m3', 'b2m3')],
        rows: [
          who('broker 1', 'leader', '0–3', '', 'new', 'leader'),
          who('broker 2', 'follower', '0–3', 'fetched offset 3', 'frozen', 'replica'),
          who('broker 3', 'follower', '0–2', 'not yet', 'frozen', 'replica'),
        ],
      },
      {
        title: 'In-sync replicas',
        body: `<p>The leader tracks which copies are keeping up: the <em>in-sync replicas</em>, or ISR. A follower stays in the ISR while it fetches regularly and reaches the end of the leader's log within <code>replica.lag.time.max.ms</code>, 30 seconds by default.</p>
<p>Brokers 2 and 3 are both caught up, so the ISR is 1, 2, 3. Broker 3 now fetches offset 3 too.</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 \\
  --describe --topic orders
# Topic: orders  Partition: 0  Leader: 1  Replicas: 1,2,3  Isr: 1,2,3 ...`,
        blocks: [...leader(1, 4, 3), ...follower(2, 4), ...follower(3, 4, [3]), shop()],
        links: [copy('b1m3', 'b3m3')],
        rows: [
          who('broker 1', 'leader', '0–3', 'in ISR', 'new', 'leader'),
          who('broker 2', 'follower', '0–3', 'in ISR', 'frozen', 'in sync'),
          who('broker 3', 'follower', '0–3', 'in ISR', 'frozen', 'in sync'),
        ],
      },
      {
        title: 'The high watermark moves',
        body: `<p>Every in-sync replica now has offset 3, so the leader counts it as committed and moves the <em>high watermark</em> to 4: the first offset that is not yet on every in-sync replica.</p>
<p>Consumers read only below the high watermark. So the billing consumer can now get order 4, and it never sees a message that a leader failure could take back. Order 4 turns teal on the leader.</p>`,
        code: `kafka-get-offsets.sh --bootstrap-server localhost:9092 \\
  --topic orders
# orders:0:4`,
        blocks: [...leader(1, 4, 4, [3]), ...follower(2, 4), ...follower(3, 4), shop(), bill(true)],
        links: [read('b1m3')],
        rows: [
          who('high watermark', '—', '4', 'consumers read offsets 0–3', 'live', 'committed'),
          who('broker 2', 'follower', '0–3', 'in ISR', 'frozen', 'in sync'),
          who('broker 3', 'follower', '0–3', 'in ISR', 'frozen', 'in sync'),
        ],
      },
      {
        title: 'What acks waits for',
        body: `<p>The producer's <em><code>acks</code></em> setting says when the leader replies. With <code>acks=0</code> the producer does not wait at all. With <code>acks=1</code> the leader replies once the message is in its own log. With <code>acks=all</code> it replies only when every in-sync replica has it, here at the same moment the high watermark passed order 4.</p>
<p>Since Kafka 3.0 the producer default is <code>acks=all</code>.</p>`,
        code: `kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic orders --command-property acks=all
> o4`,
        blocks: [...leader(1, 4, 4, [3]), ...follower(2, 4, [3]), ...follower(3, 4, [3]), shop(true)],
        links: [write('b1m3')],
        rows: [
          who('acks=0', 'no reply', '—', 'lost if anything fails', 'warning', 'fastest'),
          who('acks=1', 'leader only', '—', 'lost if the leader dies now', 'warning', 'leader'),
          who('acks=all', 'every ISR copy', '—', 'default since Kafka 3.0', 'live', 'safest'),
        ],
      },
      {
        title: 'A follower falls behind',
        body: `<p>Broker 3 has a network problem and stops fetching. Orders 5 and 6 reach the leader and broker 2 only. After 30 seconds without catching up, the leader removes broker 3 from the ISR.</p>
<p>The ISR is now 1, 2. That is still at least <code>min.insync.replicas</code>, 2, so <code>acks=all</code> writes go on: they wait for brokers 1 and 2, and the high watermark moves to 6 without broker 3.</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 \\
  --describe --topic orders
# Topic: orders  Partition: 0  Leader: 1  Replicas: 1,2,3  Isr: 1,2 ...`,
        blocks: [...leader(1, 6, 6, [4, 5]), ...follower(2, 6, [4, 5]), ...follower(3, 4), shop()],
        links: [copy('b1m5', 'b2m5')],
        rows: [
          who('broker 1', 'leader', '0–5', 'high watermark 6', 'live', 'leader'),
          who('broker 2', 'follower', '0–5', 'in ISR', 'frozen', 'in sync'),
          who('broker 3', 'follower', '0–3', 'out of ISR', 'warning', 'behind'),
        ],
      },
      {
        ask: {
          kind: 'pick',
          prompt:
            'Broker 1 crashes. With default settings, which copy of order 4 does the billing consumer read after that?',
          answer: 'b2m3',
          explain:
            'The controller picks the new leader from the ISR, so broker 2 leads and serves reads; broker 3 also has order 4 but is out of the ISR.',
        },
        title: 'The leader dies',
        body: `<p>Broker 1 crashes. The controller, the part of the cluster that tracks brokers, picks a new leader from the ISR: broker 2. It has every committed message, offsets 0 to 5, so nothing the producer was told about is lost.</p>
<p>Broker 3 is not eligible: it lacks orders 5 and 6. Electing it anyway is an <em>unclean leader election</em>, which loses data. It is off by default (<code>unclean.leader.election.enable=false</code>).</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 \\
  --describe --topic orders
# Topic: orders  Partition: 0  Leader: 2  Replicas: 1,2,3  Isr: 2 ...`,
        blocks: [...down(1, 6), ...leader(2, 6, 6, [4, 5]), ...follower(3, 4), shop()],
        rows: [
          who('broker 1', 'down', '0–5', 'unreachable', 'dead', 'down'),
          who('broker 2', 'leader', '0–5', 'new leader, in ISR', 'live', 'leader'),
          who('broker 3', 'follower', '0–3', 'not eligible to lead', 'warning', 'behind'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'Broker 1 is down, the ISR is only broker 2, and <code>min.insync.replicas</code> is 2. The shop sends an <code>acks=all</code> write. What happens?',
          options: [
            'Broker 2 stores it alone and replies',
            'Broker 2 stores it, then waits for broker 3',
            'Broker 2 refuses it: too few in-sync copies',
          ],
          answer: 2,
          explain:
            'An <code>acks=all</code> write needs at least <code>min.insync.replicas</code> in-sync copies, so with one the leader rejects it with <code>NOT_ENOUGH_REPLICAS</code> and the producer retries.',
        },
        title: 'Too few copies: writes refused',
        body: `<p>The ISR is now only broker 2, fewer than <code>min.insync.replicas=2</code>. A write with <code>acks=all</code> would exist on one disk only, so the leader refuses it with <code>NOT_ENOUGH_REPLICAS</code>.</p>
<p>The producer retries until <code>delivery.timeout.ms</code>, 2 minutes by default, runs out, then reports the error. Reads still work. Writes resume when broker 3 catches up and rejoins the ISR, or broker 1 returns: Kafka chose refusing writes over losing them.</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 \\
  --describe --under-min-isr-partitions
# Topic: orders  Partition: 0  Leader: 2  Replicas: 1,2,3  Isr: 2 ...
# producer: Messages are rejected since there are fewer
#           in-sync replicas than required.`,
        blocks: [...down(1, 6), ...leader(2, 6, 6), ...follower(3, 4), shop(true), bill()],
        links: [read('b2m5')],
        rows: [
          who('ISR', '2', '1 of 3', 'min.insync.replicas = 2', 'warning', 'too few'),
          who('acks=all write', 'refused', '—', 'NOT_ENOUGH_REPLICAS', 'dead', 'rejected'),
          who('reads', 'allowed', '0–5', 'below the high watermark', 'live', 'ok'),
        ],
      },
    ],
  },
  takeaways: [
    'Each partition has one leader that takes writes and followers that fetch from it. The replication factor is how many copies exist.',
    'The in-sync replicas (ISR) are the copies that keep up within replica.lag.time.max.ms, 30 s by default. A message is committed when every ISR member has it; the high watermark marks that point, and consumers read only below it.',
    'acks=all, the producer default since Kafka 3.0, waits for every in-sync replica. With min.insync.replicas=2 and replication factor 3, one broker can fail without stopping writes or losing acknowledged ones.',
    'A new leader comes from the ISR. Unclean leader election, which could lose data, is off by default.',
    'If the ISR shrinks below min.insync.replicas, acks=all writes fail with NOT_ENOUGH_REPLICAS: Kafka prefers refusing writes to losing them.',
  ],
  further: [
    { label: 'Kafka docs: replication and the ISR', href: 'https://kafka.apache.org/44/design/design/' },
    {
      label: 'Kafka docs: topic configs (min.insync.replicas, unclean.leader.election.enable)',
      href: 'https://kafka.apache.org/44/configuration/topic-configs/',
    },
    {
      label: 'Kafka docs: producer configs (acks)',
      href: 'https://kafka.apache.org/44/configuration/producer-configs/',
    },
    {
      label: 'Kafka 3.0 upgrade notes (acks=all default)',
      href: 'https://kafka.apache.org/30/getting-started/upgrade/',
    },
  ],
};

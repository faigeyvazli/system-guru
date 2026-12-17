import type { Block, InspectorRow } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Two topics, one partition each. Back: `clicks` (cleanup.policy=delete) drawn as a grid with one row per segment
 * (the row label is the segment's first offset) and one tile per message inside it; c7 is the message at offset 7.
 * Front: `prices` (cleanup.policy=compact), one tile per offset; v3 is the message at offset 3, labelled key=value.
 * The flat block t6 is a tombstone: key B with no value.
 */

const PRICES_Y = 7;

/** clicks: the messages at offsets `from`..`to`, in their segment row (4 per segment). */
const clicks = (from: number, to: number, opts: { gone?: number[]; focus?: number[] } = {}): Block[] =>
  Array.from({ length: to - from + 1 }, (_, k) => from + k).map((o) =>
    tup(`c${o}`, (o % 4) + 1, opts.gone?.includes(o) ? M.gone : M.message, String(o), {
      y0: Math.floor(o / 4),
      focus: opts.focus?.includes(o) ?? false,
    }),
  );

const PRICES = ['A=5', 'B=7', 'A=6', 'C=2', 'B=8', 'A=9'];
/** prices: offsets in `keep`, with some drawn as compacted away. */
const prices = (keep: number[], opts: { gone?: number[]; focus?: number[] } = {}): Block[] =>
  keep.map((o) =>
    tup(`v${o}`, o + 1, opts.gone?.includes(o) ? M.gone : M.message, PRICES[o], {
      y0: PRICES_Y,
      focus: opts.focus?.includes(o) ?? false,
    }),
  );
const tombstone = (focus = false): Block => ({ ...tup('t6', 7, M.marker, 'B', { y0: PRICES_Y, focus }), h: 0.12 });

const seg = (where: string, offsets: string, note: string, state: InspectorRow['state'] = 'live', label?: string) =>
  row([where, offsets, note], state, label);

export const lesson: Lesson = {
  slug: 'retention-compaction',
  module: 'log',
  title: 'How long a log keeps messages',
  summary:
    'Watch Kafka delete a log’s oldest files once they pass an age or size limit, then watch a second topic keep only the newest value for each key, and remove a key with a tombstone. These are retention and log compaction.',
  minutes: 11,
  versions: 'Kafka 4.2 to 4.4',
  prerequisites: ['A topic is a set of append-only files', 'Same key, same order'],
  scene: {
    floors: [
      {
        x: 0,
        y: 0,
        cols: 4,
        rows: 4,
        label: 'clicks · p0',
        colLabels: ['+0', '+1', '+2', '+3'],
        rowLabels: ['s0', 's4', 's8', 's12'],
      },
      {
        x: 0,
        y: PRICES_Y,
        cols: 8,
        rows: 1,
        label: 'prices · p0',
        colLabels: ['0', '1', '2', '3', '4', '5', '6', '7'],
      },
    ],
    legend: legend(['message', 'kept'], ['gone', 'expired or replaced'], ['marker', 'tombstone (no value)']),
    inspector: {
      title: 'What the broker keeps',
      hint: 'from <code>kafka-configs.sh</code> and <code>kafka-get-offsets.sh</code>; ages and sizes are examples',
      columns: ['where', 'offsets', 'note'],
    },
    steps: [
      {
        title: 'Messages stay after reading',
        body: `<p>Reading a Kafka log removes nothing, so something else must free the disk. That is <em>retention</em>: a per-topic rule for how long messages stay. By default <code>retention.ms</code> is 604800000, 7 days, and <code>retention.bytes</code> is -1, no size limit.</p>
<p>The topic <code>clicks</code> keeps the default. Its partition has three segments, each row here: offsets 0–3, 4–7, and 8–10 in the active segment.</p>`,
        code: `kafka-configs.sh --bootstrap-server localhost:9092 --describe \\
  --all --entity-type topics --entity-name clicks | grep retention
#   retention.bytes=-1 sensitive=false synonyms={...}
#   retention.ms=604800000 sensitive=false synonyms={...}`,
        blocks: clicks(0, 10),
        rows: [
          seg('segment s0', '0–3', 'messages 9 to 6 days old', 'live', 'kept'),
          seg('segment s4', '4–7', 'messages 6 to 3 days old', 'live', 'kept'),
          seg('segment s8', '8–10', 'active, being written', 'new', 'active'),
        ],
      },
      {
        ask: {
          kind: 'pick',
          prompt: "A day passes. Which message's age decides whether segment s0 expires?",
          answer: 'c3',
          explain:
            'Kafka judges a segment by the largest timestamp in it, here the message at offset 3, so s0 expires only when even that message is past <code>retention.ms</code>.',
        },
        title: 'Retention judges whole segments',
        body: `<p>Kafka does not expire messages one by one. Every 5 minutes (<code>log.retention.check.interval.ms</code>) it checks the partition's segments. A segment's age is the newest timestamp in it, so a segment expires only when even its newest message is past <code>retention.ms</code>.</p>
<p>A day later, segment s0's newest message is just over 7 days old: the whole segment is due. Segment s4 is not, even though its first message is older than its last.</p>`,
        code: `kafka-configs.sh --bootstrap-server localhost:9092 --describe \\
  --all --entity-type brokers --entity-name 1 \\
  | grep log.retention.check
#   log.retention.check.interval.ms=300000 sensitive=false ...`,
        blocks: clicks(0, 10, { gone: [0, 1, 2, 3], focus: [3] }),
        rows: [
          seg('segment s0', '0–3', 'newest message 7 days old', 'dead', 'expired'),
          seg('segment s4', '4–7', 'newest message 4 days old', 'live', 'kept'),
          seg('segment s8', '8–10', 'active, being written', 'new', 'active'),
        ],
      },
      {
        title: 'The oldest segment is deleted',
        body: `<p>Kafka drops the expired segment from the log and deletes its files a minute later (<code>file.delete.delay.ms</code>). The partition now starts at offset 4: its <em>log start offset</em>, the oldest offset still stored.</p>
<p>A consumer that asks for offset 2 now gets an out-of-range error, and its <code>auto.offset.reset</code> setting decides where it goes instead. Retention is a deadline for readers: a consumer more than 7 days behind loses messages.</p>`,
        code: `kafka-get-offsets.sh --bootstrap-server localhost:9092 \\
  --topic clicks --time earliest
# clicks:0:4`,
        blocks: clicks(4, 10, { focus: [4] }),
        rows: [
          seg('log start offset', '4', 'oldest offset still stored', 'live', 'start'),
          seg('segment s4', '4–7', 'kept', 'live', 'kept'),
          seg('segment s8', '8–10', 'active, being written', 'new', 'active'),
        ],
      },
      {
        title: 'A size limit per partition',
        body: `<p>Set <code>retention.bytes</code> and Kafka also deletes by size. The limit counts per partition, so a topic with 6 partitions can hold six times as much. Kafka deletes the oldest segment only if the partition would still hold at least the limit without it.</p>
<p>Picture each full segment as 1 GiB here. With a 1 GiB limit and about 2.5 GiB stored, s4 goes. Kafka always keeps at least one segment to write to.</p>`,
        code: `kafka-configs.sh --bootstrap-server localhost:9092 --alter \\
  --entity-type topics --entity-name clicks \\
  --add-config retention.bytes=1073741824
# Completed updating config for topic clicks.`,
        blocks: clicks(4, 13, { gone: [4, 5, 6, 7], focus: [12, 13] }),
        rows: [
          seg('segment s4', '4–7', 'over the size limit', 'dead', 'deleting'),
          seg('segment s8', '8–11', 'closed, 1 GiB', 'live', 'kept'),
          seg('segment s12', '12–13', 'active, being written', 'new', 'active'),
        ],
      },
      {
        title: 'Keep the latest value per key',
        body: `<p>Some topics hold the current state of things: the price of each product, keyed by product. Old prices are useless, but the newest one must stay however old it is. For that, set <code>cleanup.policy=compact</code> and Kafka uses <em>log compaction</em>: it keeps at least the latest message for every key.</p>
<p>The topic <code>prices</code> has six messages for three products, <code>A</code>, <code>B</code> and <code>C</code>.</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 --create \\
  --topic prices --partitions 1 --replication-factor 1 \\
  --config cleanup.policy=compact`,
        blocks: [...clicks(8, 13), ...prices([0, 1, 2, 3, 4, 5], { focus: [2, 4, 5] })],
        rows: [
          seg('A', '0, 2, 5', 'latest: A=9 at offset 5', 'key', '3 values'),
          seg('B', '1, 4', 'latest: B=8 at offset 4', 'key', '2 values'),
          seg('C', '3', 'latest: C=2 at offset 3', 'key', '1 value'),
        ],
      },
      {
        title: 'The cleaner copies what is newest',
        body: `<p>A background <em>log cleaner</em> compacts the log. It builds a map of the last offset of each key, then copies the closed segments, leaving out every message whose key appears again later. The active segment is never compacted.</p>
<p>It runs once enough of the log is uncompacted, half by default (<code>min.cleanable.dirty.ratio</code> 0.5). Here offsets 0 to 5 sit in closed segments, so <code>A=5</code>, <code>B=7</code> and <code>A=6</code> are left out.</p>`,
        code: `kafka-configs.sh --bootstrap-server localhost:9092 --describe \\
  --all --entity-type topics --entity-name prices \\
  | grep -E 'cleanup.policy|dirty'
#   cleanup.policy=compact sensitive=false synonyms={...}
#   min.cleanable.dirty.ratio=0.5 sensitive=false synonyms={...}`,
        blocks: [...clicks(8, 13), ...prices([0, 1, 2, 3, 4, 5], { gone: [0, 1, 2] })],
        rows: [
          seg('A=5, A=6', '0, 2', 'A appears again at 5', 'dead', 'replaced'),
          seg('B=7', '1', 'B appears again at 4', 'dead', 'replaced'),
          seg('C=2, B=8, A=9', '3, 4, 5', 'latest per key', 'live', 'kept'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt: 'After cleaning, a consumer asks <code>prices</code> for offset 0. What does it get?',
          options: [
            'An out-of-range error for offset 0',
            '<code>C=2</code>, still at offset 3',
            '<code>C=2</code>, renumbered to offset 0',
          ],
          answer: 1,
          explain:
            'Compaction never renumbers, and a removed offset is still a valid position, so the read starts at the next message that exists, <code>C=2</code> at offset 3.',
        },
        title: 'Offsets stay, gaps appear',
        body: `<p>After cleaning, offsets 3, 4 and 5 remain. Compaction never renumbers or reorders: each message keeps the offset it was written at, and the survivors stay in their original order.</p>
<p>The removed offsets are still valid positions. A consumer that asks for offset 0 gets the next message that exists, <code>C=2</code> at offset 3. A new consumer that reads from the start rebuilds the latest price of every product.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic prices --from-beginning \\
  --formatter-property print.offset=true
# Offset:3\tC=2
# Offset:4\tB=8
# Offset:5\tA=9`,
        blocks: [...clicks(8, 13), ...prices([3, 4, 5], { focus: [3, 4, 5] })],
        rows: [
          seg('C', '3', 'C=2', 'live', 'latest'),
          seg('B', '4', 'B=8', 'live', 'latest'),
          seg('A', '5', 'A=9', 'live', 'latest'),
        ],
      },
      {
        title: 'A tombstone deletes a key',
        body: `<p>To remove product B, the producer sends key <code>B</code> with no value at all, a null. That message is a <em>tombstone</em>. When the cleaner next runs, it drops every earlier message for B, here <code>B=8</code>.</p>
<p>The tombstone itself stays for a while, so consumers learn that B is gone. The console producer below turns the text <code>NULL</code> into a null value.</p>`,
        code: `kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic prices --reader-property parse.key=true \\
  --reader-property key.separator=: \\
  --reader-property null.marker=NULL
> B:NULL`,
        blocks: [...clicks(8, 13), ...prices([3, 4, 5], { gone: [4] }), tombstone(true)],
        rows: [
          seg('B=8', '4', 'replaced by the tombstone', 'dead', 'replaced'),
          seg('B (null)', '6', 'tombstone', 'unused', 'tombstone'),
          seg('C, A', '3, 5', 'latest per key', 'live', 'kept'),
        ],
      },
      {
        title: 'Tombstones expire too',
        body: `<p>A tombstone stays for at least <code>delete.retention.ms</code>, 1 day by default; then the cleaner removes it as well. A consumer that reads the topic from the start within that day sees the delete. One that falls further behind can miss it and go on showing B.</p>
<p>Kafka uses compaction itself: <code>__consumer_offsets</code> is compacted, so it keeps the latest committed offset for each group and partition.</p>`,
        code: `kafka-configs.sh --bootstrap-server localhost:9092 --describe \\
  --all --entity-type topics --entity-name prices \\
  | grep delete.retention
#   delete.retention.ms=86400000 sensitive=false synonyms={...}`,
        blocks: [...clicks(8, 13), ...prices([3, 5], { focus: [3, 5] })],
        rows: [
          seg('C', '3', 'C=2', 'live', 'latest'),
          seg('A', '5', 'A=9', 'live', 'latest'),
          seg('B', '—', 'tombstone removed after 1 day', 'dead', 'gone'),
        ],
      },
    ],
  },
  takeaways: [
    'Retention frees disk, not reading: retention.ms defaults to 7 days and retention.bytes, which counts per partition, to no limit.',
    'Kafka deletes whole closed segments, oldest first. A segment expires when its newest message passes retention.ms, so messages can live a little longer than the limit.',
    'Consumers that fall behind the log start offset lose messages; auto.offset.reset decides where they continue.',
    'cleanup.policy=compact keeps at least the latest message per key. Offsets and order never change; the active segment is never compacted.',
    'A tombstone (a key with a null value) deletes a key and is itself removed after delete.retention.ms, 1 day by default.',
  ],
  further: [
    {
      label: 'Kafka docs: topic configs (retention, cleanup)',
      href: 'https://kafka.apache.org/44/configuration/topic-configs/',
    },
    { label: 'Kafka docs: log compaction', href: 'https://kafka.apache.org/44/design/design/' },
    { label: 'Kafka docs: log deletes', href: 'https://kafka.apache.org/44/implementation/log/' },
    {
      label: 'UnifiedLog.java (segment deletion)',
      href: 'https://github.com/apache/kafka/blob/4.4/storage/src/main/java/org/apache/kafka/storage/internals/log/UnifiedLog.java',
    },
  ],
};

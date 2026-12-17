import type { Block, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: a read-process-write app. Back left, the input partition payments-0 (one tile per offset). Back right,
 * the partition of __consumer_offsets that holds this group's commits (one tile per commit record; label `@N` means
 * "next offset to read is N"). Front, the output partition ledger-0 (one tile per offset), where the app writes
 * one ledger entry per payment and the coordinator writes transaction markers (CMT, ABT).
 * Block ids: i0..i3 input records, c0..c4 offsets-partition records, o0..o5 ledger records. `app` is the
 * application (consumer and producer in one), `coord` the transaction coordinator.
 */

const OFF_X = 5;
const OUT_X = 2;
const OUT_Y = 4;

const app = (focus = false) => pillar('app', 1.4, -1.9, 'app', { kind: M.producer, focus });
const coord = (focus = false) => pillar('coord', 6.6, -1.9, 'coord', { kind: M.broker, focus });

type Opts = { kind?: Block['kind']; focus?: boolean };
const inp = (n: number, label: string, o: Opts = {}) =>
  tup(`i${n}`, n + 1, o.kind ?? M.message, label, { focus: o.focus });
const off = (n: number, label: string, o: Opts = {}) =>
  tup(`c${n}`, n + 1, o.kind ?? M.offset, label, { x0: OFF_X, focus: o.focus });
const out = (n: number, label: string, o: Opts = {}) =>
  tup(`o${n}`, n + 1, o.kind ?? M.message, label, { x0: OUT_X, y0: OUT_Y, focus: o.focus });

const input = [inp(0, 'p1'), inp(1, 'p2'), inp(2, 'p3'), inp(3, 'p4')];

const reads = (id: string, to: string): Link => ({ id, from: 'app', to, kind: 'sees' });
const makes = (id: string, from: string, to: string): Link => ({ id, from, to, kind: 'points' });

const r = (where: string, offset: string, value: string, state: Parameters<typeof row>[1], label?: string) =>
  row([where, offset, value], state, label);

/** Steps 8 to 10 after the abort: every input, offsets and ledger record up to the ABORT marker; `focus` by id. */
const afterAbort = (...focus: string[]) => {
  const f = (id: string) => ({ focus: focus.includes(id) });
  return [
    ...input,
    off(0, '@1'),
    off(1, '@3'),
    off(2, 'CMT', { kind: M.record }),
    off(3, '@4', { kind: M.gone }),
    off(4, 'ABT', { kind: M.record }),
    out(0, 'L1', f('o0')),
    out(1, 'L2', f('o1')),
    out(2, 'L2', f('o2')),
    out(3, 'L3', f('o3')),
    out(4, 'CMT', { kind: M.record }),
    out(5, 'L4', { kind: M.gone, ...f('o5') }),
    out(6, 'ABT', { kind: M.record }),
  ];
};

export const lesson: Lesson = {
  slug: 'kafka-transactions',
  module: 'delivery',
  title: 'Exactly once, inside Kafka',
  summary:
    'An app reads payments, writes ledger entries and records how far it got. Watch a crash between those writes produce a duplicate, then watch Kafka tie all three into one unit that commits or aborts together, and see where the promise ends. These are Kafka transactions and read_committed consumers.',
  minutes: 12,
  versions: 'Kafka 4.0 to 4.4',
  prerequisites: [
    'Sending twice without writing twice',
    'Sharing a topic between consumers',
    'A topic is a set of append-only files',
  ],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 4, rows: 1, label: 'payments · p0', colLabels: ['0', '1', '2', '3'] },
      { x: OFF_X, y: 0, cols: 5, rows: 1, label: 'group offsets', numbers: false },
      {
        x: OUT_X,
        y: OUT_Y,
        cols: 8,
        rows: 1,
        label: 'ledger · p0',
        colLabels: ['0', '1', '2', '3', '4', '5', '6', '7'],
      },
    ],
    legend: legend(
      ['message', 'committed record'],
      ['inflight', 'in an open transaction'],
      ['gone', 'aborted record'],
      ['offset', 'offset commit'],
      ['record', 'transaction marker'],
      ['producer', 'app'],
      ['broker', 'transaction coordinator'],
    ),
    inspector: {
      title: 'What each partition holds',
      hint: 'offsets of the ledger partition; <code>@N</code> is a committed position',
      columns: ['partition', 'offset', 'record'],
    },
    steps: [
      {
        title: 'Three writes that must agree',
        body: `<p>The app reads payment <code>p1</code> from <code>payments</code>, writes a ledger entry for it to <code>ledger</code>, then commits its offset: a record in the internal topic <code>__consumer_offsets</code> saying "next, read offset 1". This loop is called <em>read-process-write</em>.</p>
<p>Look at what it really is: a read and two separate writes, to two different partitions. Nothing so far makes them succeed or fail together.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group ledger-writer
# GROUP          TOPIC     PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG ...
# ledger-writer  payments  0          1               4               3`,
        blocks: [...input, off(0, '@1', { focus: true }), out(0, 'L1', { focus: true }), app(true)],
        links: [reads('r1', 'i0'), makes('m1', 'i0', 'o0')],
        rows: [
          r('payments-0', '0', 'p1 read', 'live', 'done'),
          r('ledger-0', '0', 'L1 for p1', 'live', 'written'),
          r('__consumer_offsets', '—', 'ledger-writer @1', 'redirect', 'committed'),
        ],
      },
      {
        ask: {
          kind: 'pick',
          prompt:
            'The app writes <code>L2</code> for <code>p2</code>, then dies before it commits offset 2. Which payment does the new instance read first?',
          answer: 'i1',
          explain:
            'A new instance starts from the last committed offset, 1, which holds <code>p2</code>, so it reads <code>p2</code> again and writes a second <code>L2</code>.',
        },
        title: 'A crash between the writes',
        body: `<p>The app processes <code>p2</code> and writes <code>L2</code> to the ledger. Before it commits offset 2, the process dies. A new instance takes over the partition and starts from the last committed offset, 1.</p>
<p>It reads <code>p2</code> again and writes a second <code>L2</code>. The idempotent producer cannot help: the new instance is a new producer session, and the record is a new send. The ledger now books one payment twice.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic ledger --from-beginning --property print.offset=true
# Offset:0  L1
# Offset:1  L2
# Offset:2  L2`,
        blocks: [...input, off(0, '@1'), out(0, 'L1'), out(1, 'L2'), out(2, 'L2', { focus: true }), app(true)],
        links: [reads('r2', 'i1'), makes('m2', 'i1', 'o2')],
        rows: [
          r('ledger-0', '1', 'L2 for p2', 'live', 'written'),
          r('ledger-0', '2', 'L2 for p2 again', 'warning', 'duplicate'),
          r('__consumer_offsets', '—', 'ledger-writer @1', 'redirect', 'still 1'),
        ],
      },
      {
        title: 'A transactional id',
        body: `<p>The fix starts with a producer setting, <code>transactional.id</code>, a name that stays the same when the app restarts. On startup the producer calls <code>initTransactions()</code>, which goes to a broker acting as the <em>transaction coordinator</em> for that name.</p>
<p>The coordinator keeps its state in another internal topic, <code>__transaction_state</code>. It hands back the producer id and raises an epoch number. A crashed instance still holding the old epoch is now fenced: its writes are refused, and any transaction it left open is aborted.</p>`,
        code: `# producer config
transactional.id=ledger-writer-0

kafka-transactions.sh --bootstrap-server localhost:9092 list
# TransactionalId   Coordinator  ProducerId  TransactionState
# ledger-writer-0   1            4001        Empty`,
        blocks: [...input, off(0, '@1'), out(0, 'L1'), out(1, 'L2'), out(2, 'L2'), app(), coord(true)],
        links: [makes('init', 'app', 'coord')],
        rows: [
          r('__transaction_state', '—', 'ledger-writer-0: Empty', 'neutral', 'coordinator'),
          r('__consumer_offsets', '—', 'ledger-writer @1', 'redirect', 'committed'),
        ],
      },
      {
        title: 'Writes inside a transaction',
        body: `<p>For the next payment the app calls <code>beginTransaction()</code>, reads <code>p3</code> and sends <code>L3</code>. Before the first write to a partition, the coordinator learns that the partition joins the transaction, and logs it.</p>
<p><code>L3</code> lands in the ledger log at offset 3 straight away, marked as part of a <em>transaction</em>: a group of writes that will all count, or none will. Whether it counts is not decided yet.</p>`,
        code: `kafka-transactions.sh --bootstrap-server localhost:9092 \\
  describe --transactional-id ledger-writer-0
# ... TransactionState  ...  TopicPartitions
#     Ongoing                ledger-0`,
        blocks: [
          ...input,
          off(0, '@1'),
          out(0, 'L1'),
          out(1, 'L2'),
          out(2, 'L2'),
          out(3, 'L3', { kind: M.inflight, focus: true }),
          app(),
          coord(),
        ],
        links: [reads('r3', 'i2'), makes('m3', 'i2', 'o3')],
        rows: [
          r('ledger-0', '3', 'L3, transactional', 'new', 'open'),
          r('__transaction_state', '—', 'Ongoing: ledger-0', 'neutral', 'coordinator'),
        ],
      },
      {
        title: 'The offset joins the transaction',
        body: `<p>Instead of committing its offset the usual way, the app calls <code>sendOffsetsToTransaction()</code>. The coordinator adds this group's partition of <code>__consumer_offsets</code> to the transaction, and the offset record <code>@3</code> is written there as part of it.</p>
<p>The group's committed position does not move yet. It is still 1 to anyone who asks. Now the ledger entry and the new position belong to one transaction.</p>`,
        code: `# consumer config for this pattern
enable.auto.commit=false
isolation.level=read_committed

# app: producer.sendOffsetsToTransaction(offsets,
#        consumer.groupMetadata())`,
        blocks: [
          ...input,
          off(0, '@1'),
          off(1, '@3', { kind: M.inflight, focus: true }),
          out(0, 'L1'),
          out(1, 'L2'),
          out(2, 'L2'),
          out(3, 'L3', { kind: M.inflight }),
          app(),
          coord(),
        ],
        links: [makes('so', 'app', 'c1')],
        rows: [
          r('ledger-0', '3', 'L3, transactional', 'new', 'open'),
          r('__consumer_offsets', '—', 'ledger-writer @3', 'new', 'open'),
          r('__transaction_state', '—', 'Ongoing: ledger-0, offsets', 'neutral', 'coordinator'),
        ],
      },
      {
        title: 'Commit writes a marker everywhere',
        body: `<p><code>commitTransaction()</code> asks the coordinator to finish. It first writes PrepareCommit to <code>__transaction_state</code>; from that point the transaction will complete. Then it writes a <em>transaction marker</em>, a small control record saying COMMIT, into every partition the transaction touched, and finally records CompleteCommit.</p>
<p>The marker takes an offset of its own, 4 in the ledger. <code>L3</code> and <code>@3</code> now count together: the group's position is 3. With Kafka 4.x clients and <code>transaction.version=2</code> on the cluster, the epoch also goes up after every transaction, so a late retry cannot land in the next one.</p>`,
        code: `kafka-dump-log.sh --print-data-log \\
  --files /var/lib/kafka/data/ledger-0/00000000000000000000.log
# baseOffset: 3 ... isTransactional: true isControl: false
# baseOffset: 4 ... isTransactional: true isControl: true
#   ... endTxnMarker: COMMIT coordinatorEpoch: 0`,
        blocks: [
          ...input,
          off(0, '@1'),
          off(1, '@3'),
          off(2, 'CMT', { kind: M.record, focus: true }),
          out(0, 'L1'),
          out(1, 'L2'),
          out(2, 'L2'),
          out(3, 'L3'),
          out(4, 'CMT', { kind: M.record, focus: true }),
          app(),
          coord(true),
        ],
        links: [makes('k1', 'coord', 'c2'), makes('k2', 'coord', 'o4')],
        rows: [
          r('ledger-0', '3', 'L3', 'live', 'committed'),
          r('ledger-0', '4', 'COMMIT marker', 'chunk', 'control'),
          r('__consumer_offsets', '—', 'ledger-writer @3', 'redirect', 'committed'),
          r('__transaction_state', '—', 'CompleteCommit', 'neutral', 'coordinator'),
        ],
      },
      {
        title: 'Abort leaves records behind',
        body: `<p>The app reads <code>p4</code>, writes <code>L4</code> at offset 5 and sends offset <code>@4</code>, then hits an error and calls <code>abortTransaction()</code>. A log is append-only, so <code>L4</code> stays where it is. The coordinator writes ABORT markers instead.</p>
<p>The offset record is ignored, so the group's position stays at 3. The app must also move its consumer back to offset 3 itself, because the consumer does not rewind on its own. Then it retries <code>p4</code> in a new transaction.</p>`,
        code: `# app, on an error inside the transaction:
#   producer.abortTransaction();
#   consumer.seek(partition, 3);   // back to the committed offset

kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group ledger-writer
# GROUP          TOPIC     PARTITION  CURRENT-OFFSET ...
# ledger-writer  payments  0          3`,
        blocks: [
          ...input,
          off(0, '@1'),
          off(1, '@3'),
          off(2, 'CMT', { kind: M.record }),
          off(3, '@4', { kind: M.gone }),
          off(4, 'ABT', { kind: M.record, focus: true }),
          out(0, 'L1'),
          out(1, 'L2'),
          out(2, 'L2'),
          out(3, 'L3'),
          out(4, 'CMT', { kind: M.record }),
          out(5, 'L4', { kind: M.gone, focus: true }),
          out(6, 'ABT', { kind: M.record, focus: true }),
          app(),
          coord(true),
        ],
        links: [makes('k3', 'coord', 'c4'), makes('k4', 'coord', 'o6')],
        rows: [
          r('ledger-0', '5', 'L4', 'dead', 'aborted'),
          r('ledger-0', '6', 'ABORT marker', 'chunk', 'control'),
          r('__consumer_offsets', '—', 'ledger-writer @3', 'redirect', 'still 3'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'A consumer reads <code>ledger</code> from the start with the default <code>isolation.level</code>. Does it get the aborted <code>L4</code>?',
          options: [
            'Yes, the default returns aborted records too',
            'No, the ABORT marker hides it from every reader',
            'No, the broker deletes it at the next segment roll',
          ],
          answer: 0,
          explain:
            'The default is <code>read_uncommitted</code>, which returns every record in the log, aborted ones included; only <code>read_committed</code> skips them.',
        },
        title: 'read_committed skips aborted records',
        body: `<p>Aborted records are still in the log, so readers must choose. The consumer setting <code>isolation.level</code> defaults to <code>read_uncommitted</code>, which returns every record, aborted ones included. With <em>read_committed</em>, the consumer returns only records from committed transactions, plus any record written outside a transaction.</p>
<p>Markers are never handed to your code; they only tell the consumer what to keep. A downstream reader with read_committed sees <code>L1</code>, <code>L2</code>, <code>L2</code> and <code>L3</code>, but not <code>L4</code>.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic ledger --from-beginning \\
  --isolation-level read_committed
# L1
# L2
# L2
# L3`,
        blocks: [
          ...input,
          off(0, '@1'),
          off(1, '@3'),
          off(2, 'CMT', { kind: M.record }),
          off(3, '@4', { kind: M.gone }),
          off(4, 'ABT', { kind: M.record }),
          out(0, 'L1', { focus: true }),
          out(1, 'L2', { focus: true }),
          out(2, 'L2', { focus: true }),
          out(3, 'L3', { focus: true }),
          out(4, 'CMT', { kind: M.record }),
          out(5, 'L4', { kind: M.gone }),
          out(6, 'ABT', { kind: M.record }),
        ],
        rows: [
          r('ledger-0', '0–3', 'L1, L2, L2, L3', 'live', 'returned'),
          r('ledger-0', '4', 'COMMIT marker', 'chunk', 'hidden'),
          r('ledger-0', '5', 'L4', 'dead', 'skipped'),
          r('ledger-0', '6', 'ABORT marker', 'chunk', 'hidden'),
        ],
      },
      {
        title: 'Waiting at the last stable offset',
        body: `<p>Records come back in offset order, so an open transaction holds up everything behind it. A read_committed consumer reads only up to the <em>last stable offset</em>, just before the first record of the oldest open transaction, and waits there until that transaction commits or aborts.</p>
<p>Here a transaction writing <code>L4</code> again is open at offset 7. A transaction left open blocks readers until the coordinator aborts it after <code>transaction.timeout.ms</code>, 1 minute by default.</p>`,
        code: `kafka-transactions.sh --bootstrap-server localhost:9092 \\
  describe --transactional-id ledger-writer-0
# ... TransactionState  TransactionTimeoutMs  ...
#     Ongoing           60000`,
        blocks: [
          ...input,
          off(0, '@1'),
          off(1, '@3'),
          off(2, 'CMT', { kind: M.record }),
          off(3, '@4', { kind: M.gone }),
          off(4, 'ABT', { kind: M.record }),
          out(0, 'L1'),
          out(1, 'L2'),
          out(2, 'L2'),
          out(3, 'L3'),
          out(4, 'CMT', { kind: M.record }),
          out(5, 'L4', { kind: M.gone }),
          out(6, 'ABT', { kind: M.record }),
          out(7, 'L4', { kind: M.inflight, focus: true }),
          app(),
          coord(),
        ],
        links: [reads('r4', 'i3'), makes('m4', 'i3', 'o7')],
        rows: [
          r('ledger-0', '0–6', 'up to the ABORT marker', 'live', 'readable'),
          r('ledger-0', '7', 'L4, open transaction', 'new', 'LSO'),
        ],
      },
      {
        title: 'Where exactly once ends',
        body: `<p>Exactly once here means one thing: reading from Kafka, processing and writing back to Kafka, with the offset in the same transaction. The Kafka docs scope it this way, and Kafka Streams uses the same mechanism.</p>
<p>Anything else the app does is outside. If processing <code>p4</code> also sent an email or updated a database, an abort does not undo it, and the retry does it again. For those effects you still need the techniques in the next lesson.</p>`,
        code: `# Kafka Streams turns all of this on with one setting
processing.guarantee=exactly_once_v2`,
        blocks: [
          ...input,
          off(0, '@1'),
          off(1, '@3'),
          off(2, 'CMT', { kind: M.record }),
          off(3, '@4', { kind: M.gone }),
          off(4, 'ABT', { kind: M.record }),
          out(0, 'L1'),
          out(1, 'L2'),
          out(2, 'L2'),
          out(3, 'L3'),
          out(4, 'CMT', { kind: M.record }),
          out(5, 'L4', { kind: M.gone }),
          out(6, 'ABT', { kind: M.record }),
          app(true),
          coord(),
        ],
        rows: [
          r('Kafka to Kafka', '—', 'records and offsets', 'live', 'atomic'),
          r('email, HTTP, database', '—', 'side effects', 'warning', 'not covered'),
        ],
      },
    ],
    whatIf: {
      label: 'reader isolation.level',
      options: ['read_committed', 'read_uncommitted'],
      steps: {
        8: {
          title: 'read_uncommitted returns aborted records',
          body: `<p>Aborted records are still in the log, so readers must choose. The consumer setting <code>isolation.level</code> decides. Its default, <em>read_uncommitted</em>, returns every record in the log: committed, aborted or still in an open transaction. The other value, read_committed, returns only records from committed transactions and records written outside one.</p>
<p>Markers are never handed to your code, in either mode. So a downstream reader with read_uncommitted sees <code>L1</code>, <code>L2</code>, <code>L2</code>, <code>L3</code> and also <code>L4</code>. It books payment <code>p4</code> although the transaction that wrote <code>L4</code> aborted.</p>`,
          code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic ledger --from-beginning \\
  --isolation-level read_uncommitted
# L1
# L2
# L2
# L3
# L4`,
          blocks: afterAbort('o0', 'o1', 'o2', 'o3', 'o5'),
          rows: [
            r('ledger-0', '0–3', 'L1, L2, L2, L3', 'live', 'returned'),
            r('ledger-0', '4', 'COMMIT marker', 'chunk', 'hidden'),
            r('ledger-0', '5', 'L4, aborted', 'warning', 'returned'),
            r('ledger-0', '6', 'ABORT marker', 'chunk', 'hidden'),
          ],
        },
        9: {
          title: 'No wait at the last stable offset',
          body: `<p>Records come back in offset order. A read_committed consumer stops at the <em>last stable offset</em>, just before the first record of the oldest open transaction, and waits there. A read_uncommitted consumer does not wait: it reads on to the high watermark, the first offset not yet on every in-sync replica.</p>
<p>Here the app's retry writes <code>L4</code> again at offset 7, in a transaction that is still open. This reader gets it at once, before anyone knows whether it will commit. It now holds <code>L4</code> twice: the aborted one at offset 5 and the open one at 7.</p>`,
          code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic ledger --partition 0 --offset 5 \\
  --isolation-level read_uncommitted --property print.offset=true
# Offset:5  L4
# Offset:7  L4`,
          blocks: [...afterAbort('o5'), out(7, 'L4', { kind: M.inflight, focus: true }), app(), coord()],
          links: [reads('r4', 'i3'), makes('m4', 'i3', 'o7')],
          rows: [
            r('ledger-0', '5', 'L4, aborted', 'warning', 'returned'),
            r('ledger-0', '6', 'ABORT marker', 'chunk', 'hidden'),
            r('ledger-0', '7', 'L4, open transaction', 'new', 'returned'),
          ],
        },
        10: {
          title: 'Exactly once stops at the log',
          body: `<p>Exactly once covers reading from Kafka, processing and writing back to Kafka, with the offset in the same transaction. The writer's half still holds: each entry and its offset commit or abort together. The other half is the reader. The Kafka docs say a reader without <code>read_committed</code> sees records from aborted and open transactions.</p>
<p>This reader got <code>L4</code> from the aborted transaction, and keeps the second <code>L4</code> if the retry commits: one payment booked twice. Side effects outside Kafka, such as an email, can also run twice. The next lesson covers both.</p>`,
          code: `# every downstream consumer of ledger
isolation.level=read_committed`,
          blocks: [...afterAbort('o5'), out(7, 'L4', { kind: M.inflight, focus: true }), app(), coord()],
          rows: [
            r('Kafka to Kafka', '—', 'records and offsets', 'live', 'atomic'),
            r('read_uncommitted reader', '—', 'L4 aborted, L4 retried', 'warning', 'twice'),
            r('email, HTTP, database', '—', 'side effects', 'warning', 'not covered'),
          ],
        },
      },
    },
  },
  takeaways: [
    'Read-process-write is three writes: the output, the offset commit, and nothing ties them together by default.',
    'With transactional.id, the producer writes to several partitions and commits the consumer offset with sendOffsetsToTransaction, all in one transaction.',
    'The transaction coordinator writes COMMIT or ABORT markers into every partition involved; aborted records stay in the log.',
    'Consumers need isolation.level=read_committed to skip aborted records; they stop at the last stable offset while a transaction is open.',
    'Exactly once covers Kafka-to-Kafka processing only. Side effects outside Kafka can still run twice.',
  ],
  further: [
    {
      label: 'Kafka design: message delivery semantics and using transactions',
      href: 'https://kafka.apache.org/44/design/design/#message-delivery-semantics',
    },
    {
      label: 'KIP-98: exactly once delivery and transactional messaging',
      href: 'https://cwiki.apache.org/confluence/display/KAFKA/KIP-98+-+Exactly+Once+Delivery+and+Transactional+Messaging',
    },
    {
      label: 'Kafka consumer configs: isolation.level',
      href: 'https://kafka.apache.org/44/configuration/consumer-configs/',
    },
    {
      label: 'Kafka operations: transaction protocol',
      href: 'https://kafka.apache.org/44/operations/transaction-protocol/',
    },
  ],
};

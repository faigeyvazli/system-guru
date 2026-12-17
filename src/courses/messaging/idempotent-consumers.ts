import type { Block, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: back, Kafka partition payments-0, one tile per offset; each message carries a message id (e17, e18, e19)
 * and adds money to account 42. Front left, the consumer's database table processed_messages, one tile per stored
 * id. Front right, the accounts table: one block, the balance of account 42.
 * Block ids: m0..m2 messages, d17/d18 processed ids, `bal` the balance, `billing` the consumer.
 */

const IDS_X = 1;
const DB_Y = 4;
const ACC_X = 6;

const billing = (focus = false) => pillar('billing', 2.4, -1.9, 'billing', { kind: M.consumer, focus });

const msgs = (focus?: number, inflight?: number): Block[] =>
  ['e17', 'e18', 'e19'].map((id, i) =>
    tup(`m${i}`, i + 1, i === inflight ? M.inflight : M.message, id, { focus: i === focus }),
  );
const id = (n: number, label: string, focus = false) =>
  tup(`d${label.slice(1)}`, n, M.record, label, { x0: IDS_X, y0: DB_Y, focus });
const bal = (value: string, focus = false) => tup('bal', 1, M.other, value, { x0: ACC_X, y0: DB_Y, focus });

const reads = (to: string): Link => ({ id: `r-${to}`, from: 'billing', to, kind: 'sees' });
const applies = (from: string, to: string): Link => ({ id: `a-${from}-${to}`, from, to, kind: 'points' });

const r = (where: string, key: string, value: string, state: Parameters<typeof row>[1], label?: string) =>
  row([where, key, value], state, label);
const committed = (n: string, label = 'committed') => r('payments-0', 'group offset', n, 'redirect', label);
const balance = (v: string, state: Parameters<typeof row>[1] = 'live', label = 'stored') =>
  r('accounts', 'id 42', `balance ${v}`, state, label);

export const lesson: Lesson = {
  slug: 'idempotent-consumers',
  module: 'delivery',
  title: 'Making the consumer safe to repeat',
  summary:
    'A payment arrives twice and the balance goes up twice. Watch the consumer store each message id in the same database transaction as the payment, so a repeat finds its id already there and changes nothing. These are idempotency keys and deduplication.',
  minutes: 11,
  versions: 'Kafka 4.0 to 4.4, RabbitMQ 4.0 to 4.4, PostgreSQL 14 to 18',
  prerequisites: [
    'What "at least once" really promises',
    'Why a consumer says "done"',
    'Sharing a topic between consumers',
    'Exactly once, inside Kafka',
  ],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 5, rows: 1, label: 'payments · p0', colLabels: ['0', '1', '2', '3', '4'] },
      { x: IDS_X, y: DB_Y, cols: 4, rows: 1, numbers: false, label: 'processed ids' },
      { x: ACC_X, y: DB_Y, cols: 2, rows: 1, numbers: false, label: 'acct 42' },
    ],
    legend: legend(
      ['message', 'message'],
      ['inflight', 'delivered again'],
      ['record', 'processed id'],
      ['other', 'account balance'],
      'consumer',
    ),
    inspector: {
      title: 'Log, offset and database',
      hint: 'amounts: e17 adds 20, e18 adds 50, e19 adds 30; the balance starts at 100',
      columns: ['where', 'key', 'value'],
    },
    steps: [
      {
        title: 'A crash after the payment',
        body: `<p>The consumer <code>billing</code> reads <code>e17</code>, adds 20 to account 42 and commits offset 1. It reads <code>e18</code>, adds 50 and commits that to its database: the balance is 170.</p>
<p>Then the process is killed, before it commits offset 2 to Kafka. The database says the payment is done; Kafka says the group has only finished offset 0. At-least-once delivery means the next owner of the partition starts again at offset 1.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group billing
# GROUP    TOPIC     PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG ...
# billing  payments  0          1               3               2`,
        blocks: [...msgs(1), bal('170', true), billing(true)],
        links: [reads('m1'), applies('m1', 'bal')],
        rows: [r('payments-0', 'offset 1', 'e18: +50', 'live', 'applied'), committed('1', 'still 1'), balance('170')],
      },
      {
        title: 'The same payment, twice',
        body: `<p>A new instance of <code>billing</code> takes over the partition, reads from the committed offset, 1, and gets <code>e18</code> again. Nothing in the message says it was handled before, so the handler adds 50 a second time.</p>
<p>The balance is now 220 instead of 170. The broker did what it promised: no message was lost. Making a repeat harmless is the consumer's job, in Kafka and in RabbitMQ alike.</p>`,
        lang: 'sql',
        code: `SELECT balance FROM accounts WHERE id = 42;
-- 220   (should be 170)`,
        blocks: [...msgs(1, 1), bal('220', true), billing()],
        links: [reads('m1'), applies('m1', 'bal')],
        rows: [
          r('payments-0', 'offset 1', 'e18: +50', 'new', 'again'),
          committed('2'),
          balance('220', 'warning', 'wrong'),
        ],
      },
      {
        title: 'Give every message an id',
        body: `<p>The fix needs a name for each payment that stays the same however often it is delivered. The producer creates it once, when the payment happens, and sends it with the message: in Kafka as a header, in RabbitMQ in the <code>message_id</code> property. This is an <em>idempotency key</em>.</p>
<p>The offset is not enough. A producer that resends after a lost reply writes the same payment at a new offset, and only an id from the producer shows both are one payment.</p>`,
        code: `kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic payments --property parse.headers=true
> msg-id:e19	{"account":42,"amount":30}
# headers, a tab, then the value`,
        blocks: [...msgs(2), bal('220'), billing()],
        rows: [
          r('payments-0', 'offset 0', 'msg-id: e17', 'key', 'id'),
          r('payments-0', 'offset 1', 'msg-id: e18', 'key', 'id'),
          r('payments-0', 'offset 2', 'msg-id: e19', 'key', 'id'),
        ],
      },
      {
        title: 'A table that refuses repeats',
        body: `<p>The consumer gets a table of the ids it has processed, with the id as primary key. The database itself now refuses a second row with the same id, even when two consumers try at the same moment.</p>
<p>To see it work, we reset the balance to 100 and the group's offset to 0, and run the same three messages through a new handler. The table starts empty.</p>`,
        lang: 'sql',
        code: `CREATE TABLE processed_messages (
  message_id   text PRIMARY KEY,
  processed_at timestamptz NOT NULL DEFAULT now()
);
UPDATE accounts SET balance = 100 WHERE id = 42;`,
        blocks: [...msgs(), bal('100', true), billing()],
        rows: [committed('0', 'reset'), balance('100'), r('processed_messages', '—', 'empty', 'unused', 'empty')],
      },
      {
        title: 'Record the id, then pay',
        body: `<p>For each message the handler opens one database transaction. It inserts the message id first. <code>ON CONFLICT DO NOTHING</code> turns a duplicate into "0 rows inserted" instead of an error. One row inserted means this id is new, so the handler applies the payment and commits both together.</p>
<p>Only after that commit does the consumer commit the offset to Kafka. <code>e17</code> and <code>e18</code> go through: two ids stored, balance 170.</p>`,
        lang: 'sql',
        code: `BEGIN;
INSERT INTO processed_messages (message_id) VALUES ('e18')
ON CONFLICT (message_id) DO NOTHING;
-- INSERT 0 1: new, so apply it
UPDATE accounts SET balance = balance + 50 WHERE id = 42;
COMMIT;`,
        blocks: [...msgs(1), id(1, 'e17'), id(2, 'e18', true), bal('170', true), billing()],
        links: [reads('m1'), applies('m1', 'd18')],
        rows: [
          r('processed_messages', 'e17', 'stored', 'chunk', 'processed'),
          r('processed_messages', 'e18', 'stored', 'new', 'processed'),
          balance('170'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'The transaction for <code>e18</code> commits, the process dies before the Kafka offset commit, and <code>e18</code> arrives again. What is the balance after the handler runs?',
          options: [
            '170, because <code>e18</code> is already stored',
            '220, because <code>e18</code> is paid again',
            '120, because the conflict undoes a payment',
          ],
          answer: 0,
          explain:
            'The insert hits the primary key and reports <code>INSERT 0 0</code>, so the handler skips the payment and the balance stays at 170.',
        },
        title: 'The repeat changes nothing',
        body: `<p>The same crash happens again: the database transaction for <code>e18</code> committed, the Kafka offset did not. The next owner reads <code>e18</code> again.</p>
<p>This time the insert finds <code>e18</code> already in the table and reports <code>INSERT 0 0</code>. The handler skips the payment, ends the transaction and commits offset 2. The balance stays at 170. Handling the message twice had the same effect as handling it once; this is <em>deduplication</em> done by the consumer.</p>`,
        lang: 'sql',
        code: `BEGIN;
INSERT INTO processed_messages (message_id) VALUES ('e18')
ON CONFLICT (message_id) DO NOTHING;
-- INSERT 0 0: seen before, skip the payment
COMMIT;`,
        blocks: [...msgs(1, 1), id(1, 'e17'), id(2, 'e18', true), bal('170'), billing(true)],
        links: [reads('m1'), applies('m1', 'd18')],
        rows: [
          r('payments-0', 'offset 1', 'e18 again', 'new', 'redelivered'),
          r('processed_messages', 'e18', 'already there', 'chunk', 'conflict'),
          balance('170', 'live', 'unchanged'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'Suppose the handler pays in one transaction and stores the id in a second. It crashes between the two, and <code>e19</code> is delivered again. What happens?',
          options: [
            'It is skipped, since its id was found',
            'It is paid twice, since no id was stored',
            'It is lost, since the offset moved past it',
          ],
          answer: 1,
          explain:
            'The payment committed but the id did not, so the redelivery finds no row and pays again; one transaction for both writes prevents this.',
        },
        title: 'Why one transaction, not two',
        body: `<p>Split the two writes and each crash point breaks something. Store the id first and crash before the payment: the redelivery is skipped and the payment is lost. Pay first and crash before storing the id: the payment happens twice.</p>
<p>Checking with a <code>SELECT</code> before acting has a gap too. A consumer that was too slow and lost its partition may still be working on a message while the new owner reads it again: both find no row and both pay. One transaction plus the primary key closes every one of these gaps.</p>`,
        lang: 'sql',
        code: `-- unsafe: the check and the write are separate
SELECT 1 FROM processed_messages WHERE message_id = 'e19';
-- (no row) ... another consumer pays e19 here ...
UPDATE accounts SET balance = balance + 30 WHERE id = 42;`,
        blocks: [...msgs(2), id(1, 'e17'), id(2, 'e18'), bal('170'), billing(true)],
        links: [reads('m2')],
        rows: [
          r('id, then pay', 'crash between', 'payment lost', 'dead', 'bug'),
          r('pay, then id', 'crash between', 'paid twice', 'warning', 'bug'),
          r('one transaction', 'crash anywhere', 'all or nothing', 'live', 'safe'),
        ],
      },
      {
        title: 'Effects outside the database',
        body: `<p>The trick needs the effect and the id in the same database. A charge through a payment provider's HTTP API, or an email, cannot join your transaction.</p>
<p>For those, pass the message id along. Some APIs accept an idempotency key of their own and ignore a repeat. Where the other side offers nothing like that, a crash between the call and your commit can still cause a second call. Know which of your effects are in that group.</p>`,
        code: `curl -X POST https://payments.example/charges \\
  -H 'Idempotency-Key: e19' \\
  -d '{"account":42,"amount":30}'
# the provider stores e19 and ignores a repeat`,
        blocks: [...msgs(2), id(1, 'e17'), id(2, 'e18'), id(3, 'e19', true), bal('200', true), billing()],
        links: [reads('m2'), applies('m2', 'd19')],
        rows: [
          r('processed_messages', 'e19', 'stored', 'new', 'processed'),
          balance('200'),
          r('external API', 'e19', 'sent as a header', 'warning', 'its own check'),
        ],
      },
      {
        title: 'Hints and housekeeping',
        body: `<p>RabbitMQ marks a message it delivers again with <code>redelivered</code> set. If the flag is not set, the guide guarantees the message was not seen before, so a consumer may skip the lookup for those. A set flag only means "maybe".</p>
<p>The id table grows forever unless you trim it. Keep each id for longer than the message could come back: in Kafka, a group reset can replay anything still retained, 7 days with the default <code>retention.ms</code>.</p>`,
        lang: 'sql',
        code: `-- payments keeps 7 days (retention.ms default); keep ids longer
DELETE FROM processed_messages
WHERE processed_at < now() - interval '8 days';`,
        blocks: [...msgs(), id(1, 'e17'), id(2, 'e18'), id(3, 'e19'), bal('200'), billing()],
        rows: [
          r('processed_messages', 'older than 8 days', 'deleted', 'dead', 'trimmed'),
          r('payments-0', 'retention.ms', '604800000 (7 days)', 'neutral', 'default'),
          r('RabbitMQ delivery', 'redelivered=false', 'first time', 'live', 'skip check'),
        ],
      },
    ],
  },
  takeaways: [
    'At-least-once delivery means every handler will sometimes see the same message twice; the broker does not prevent it.',
    'Give each message an id from the producer (a Kafka header, the RabbitMQ message_id); offsets change when a producer resends.',
    'Store the id under a primary key in the same transaction as the effect, and commit the offset or ack only afterwards.',
    'INSERT … ON CONFLICT DO NOTHING tells you in one statement whether the message is new.',
    'Effects outside your database need their own idempotency key, or remain at risk of running twice.',
  ],
  further: [
    {
      label: 'Kafka design: message delivery semantics',
      href: 'https://kafka.apache.org/44/design/design/#message-delivery-semantics',
    },
    {
      label: 'RabbitMQ reliability guide: data safety on the consumer side',
      href: 'https://www.rabbitmq.com/docs/reliability',
    },
    { label: 'PostgreSQL: INSERT … ON CONFLICT', href: 'https://www.postgresql.org/docs/current/sql-insert.html' },
  ],
};

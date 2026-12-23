import type { Situation } from '../types';

export const stuckOnOneMessage: Situation = {
  slug: 'stuck-on-one-message',
  title: 'The payment consumer restarts every few seconds',
  topic: 'Failures',
  level: 'Mid',
  minutes: 5,
  summary: 'Part of the payments stopped at 03:12, and restarting the service does not help.',
  prompt: `<p>At 03:12 our payments consumer began to crash and restart in a loop. About a quarter of payments are not handled; the rest are fine. The team on call restarted everything twice, and it made no difference.</p><p>What has happened, how do you get payments moving again, and what do you change afterwards?</p>`,
  evidence: [
    {
      label: 'The error at every restart, and the group (4 partitions)',
      text: `RecordDeserializationException: Error deserializing VALUE for partition
payments-2 at offset 88213. If needed, please seek past the record to
continue consumption.

PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG
0          90455           90457           2
1          87920           87921           1
2          88213           91774           3561
3          89102           89104           2`,
    },
  ],
  hint: 'Every restart begins at the same offset. Why that one, and would a tenth try end differently?',
  covers: [
    'The message at offset 88213 cannot be read: a poison message',
    'The offset is never committed past it, so each restart reads it again and fails',
    'Only partition 2 is stopped, and everything behind the message waits',
    'Now: save a copy, then move the group to offset 88214',
    'Afterwards: catch the error, park the message with its details, commit and alert',
  ],
  answer: `<p>Offset 88213 in partition 2 holds bytes the consumer cannot turn into a payment. It fails, the process exits, and after the restart it continues from the last committed offset, which is the same message. Trying again never helps, because the content is wrong. That is a <em>poison message</em>. The other partitions are fine, and 3,560 good payments wait behind it.</p><p>To get moving, I would first save that record with its partition and offset, because it may be a real payment. Then I would stop the group, move its offset for partition 2 to 88214, and start it again.</p><p>After that I would change the consumer. When a record cannot be read or fails for a permanent reason, it copies the raw bytes and the error to a parking topic, commits, and goes on. Every parked message raises an alert, and someone repairs and replays it. Errors that pass by themselves, such as a timeout, are retried with a growing wait instead.</p><p>Last, I would find out who wrote it. A schema check at the producer stops most of these before they enter the topic.</p>`,
  proof: {
    intro: 'Save the record, then step over it. The group must have no running members.',
    code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic payments --partition 2 --offset 88213 \\
  --max-messages 1 > payments-2-88213.bin

# prints the plan; run again with --execute to apply it
kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --group payments --topic payments:2 \\
  --reset-offsets --to-offset 88214 --dry-run`,
  },
  weak: {
    says: '"I would reset the group to the latest offset."',
    why: 'It gets the consumer running, and silently skips 3,560 good payments along with the bad one. Move past one message, not all of them.',
  },
  followUps: [
    {
      q: 'What would the same message do in RabbitMQ?',
      a: 'It depends on the queue. A classic queue can requeue it for ever. A quorum queue counts failed deliveries and, past a limit of 20 by default, dead-letters the message, or drops it if no dead-letter exchange is set.',
    },
    {
      q: 'You park a message and later ones for the same customer go through. Is that a problem?',
      a: 'It can be, if they depend on it, such as a refund before its payment. Then I would park later messages with the same key too, until the first one is fixed.',
    },
    {
      q: 'Nobody notices for ten days. What happens?',
      a: 'With the default retention of 7 days, Kafka deletes the waiting messages whether they were read or not. So I alert on lag well before retention.',
    },
  ],
  lessons: ['poison-messages', 'consumer-lag', 'dead-letters'],
  sources: [
    {
      label: 'Kafka: managing consumer groups',
      href: 'https://kafka.apache.org/44/operations/basic-kafka-operations/',
    },
    {
      label: 'RabbitMQ: poison message handling',
      href: 'https://www.rabbitmq.com/docs/quorum-queues#poison-message-handling',
    },
  ],
};

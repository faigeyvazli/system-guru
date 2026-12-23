import type { Situation } from '../types';

export const endlessRebalance: Situation = {
  slug: 'endless-rebalance',
  title: 'The consumers are busy, but the offset never moves',
  topic: 'Consumers',
  level: 'Senior',
  minutes: 6,
  summary: 'After a small release the group works non-stop, and handles the same messages again and again.',
  prompt: `<p>On Monday we added a fraud check to our Kafka order consumer. It calls another service and takes about 0.8 seconds for each order. Since then the consumers are busy all the time, the lag only grows, and the fraud team says we ask about the same orders over and over.</p><p>No consumer crashes. What is going on?</p>`,
  evidence: [
    {
      label: 'Consumer log and settings',
      text: `max.poll.records     = 500       (default)
max.poll.interval.ms = 300000    (default)

09:00:00  poll returned 500 records, orders-1 offsets 7000-7499
09:05:00  WARN consumer poll timeout has expired ... leaving the group
09:06:40  finished 500 records, committing offset 7500
09:06:40  ERROR CommitFailedException: the group has already rebalanced
09:06:41  rejoined the group
09:06:44  poll returned 500 records, orders-1 offsets 7000-7499`,
    },
  ],
  hint: 'How long does one batch take now? Compare that with the two settings at the top.',
  covers: [
    '500 records at 0.8 seconds each take 400 seconds, and the limit between polls is 300',
    'Past <code>max.poll.interval.ms</code> the consumer leaves the group and its partitions move',
    'The commit then fails, so the next owner starts from the old offset and repeats the batch',
    'Quick fix: a smaller <code>max.poll.records</code>, so a batch fits well inside the limit',
    'Longer term: make the work faster, and safe to repeat',
  ],
  answer: `<p>A Kafka consumer must call <code>poll()</code> at least every <code>max.poll.interval.ms</code>, 5 minutes by default. If it does not, it is treated as stuck: it leaves the group, and its partitions go to another member. That is a <em>rebalance</em>.</p><p>One poll returns up to 500 records. Before Monday that was quick. Now each takes 0.8 seconds, so a batch needs 400 seconds and the limit passes at 300. The consumer finishes the work, but its commit is refused because it no longer owns the partition. The next owner starts at offset 7000 again, and it is just as slow. The group works all day and never moves.</p><p>To stop it now, I would set <code>max.poll.records</code> to 50. A batch then takes 40 seconds, and progress is committed. That ends the loop, but one consumer still handles only 1.25 orders a second. So next I would run fraud checks in parallel, ask for many orders in one call, or add consumers up to the number of partitions. I would also make the handler safe to repeat, since a rebalance can always cause some repeats.</p>`,
  proof: {
    intro: 'Watch the committed offset stand still, then change one setting.',
    code: `# CURRENT-OFFSET stays at 7000 while LOG-END-OFFSET grows
kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group fraud

# is the group stable, or rebalancing?
kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group fraud --state

# consumer.properties: 50 records x 0.8 s = 40 s, well under 300 s
# max.poll.records=50`,
  },
  weak: {
    says: '"I would raise <code>session.timeout.ms</code>," or "I would add more consumers."',
    why: 'The session timeout is about heartbeats, which a background thread still sends. More consumers get the same batches of 500 and run into the same limit.',
  },
  followUps: [
    {
      q: 'Why not just raise max.poll.interval.ms to an hour?',
      a: 'It stops the loop too. But a consumer that really hangs then keeps its partitions for up to an hour before anyone takes over. I would raise it a little and shrink the batch first.',
    },
    {
      q: 'Every deploy also causes rebalances. Can you avoid them?',
      a: 'Give each instance a fixed <code>group.instance.id</code>. A static member that returns within the session timeout gets its partitions back without a rebalance. The newer consumer protocol (<code>group.protocol=consumer</code>) also moves only the partitions that must move.',
    },
  ],
  lessons: ['consumer-groups', 'backpressure', 'consumer-lag'],
  sources: [
    { label: 'Kafka consumer settings', href: 'https://kafka.apache.org/44/configuration/consumer-configs/' },
    {
      label: 'KafkaConsumer: detecting consumer failures',
      href: 'https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaConsumer.html',
    },
  ],
};

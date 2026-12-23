import type { Situation } from '../types';

export const shippedBeforePaid: Situation = {
  slug: 'shipped-before-paid',
  title: '"Shipped" arrives before "paid"',
  topic: 'Ordering',
  level: 'Mid',
  minutes: 6,
  summary: 'Events of the same order sometimes reach the consumer in the wrong sequence.',
  prompt: `<p>Our reporting service follows orders through Kafka: placed, paid, shipped. Since Tuesday it sometimes sees "shipped" before "paid" and rejects the order. The producer sends them in the right sequence, always with the order id as the key.</p><p>"Kafka guarantees order," says the team. Does it? What happened on Tuesday?</p>`,
  evidence: [
    {
      label: 'Two events of order 4711, and the change log',
      text: `partition  offset   key   event    written
1          550120   4711  paid     Tue 09:58:41
7          12       4711  shipped  Tue 10:06:15

Tue 10:00  platform team, to prepare for the sale:
  kafka-topics.sh --alter --topic orders --partitions 12     (was 6)`,
    },
  ],
  hint: 'The same key is in two different partitions. How does a producer choose the partition?',
  covers: [
    'Kafka keeps order within a partition, not across a topic',
    'The partition is the hash of the key modulo the number of partitions, and that number changed',
    'The history of order 4711 is now split over partitions 1 and 7, read independently',
    'New partitions are almost empty, so their events overtake those waiting in the old ones',
    'Next time: enough partitions from the start, or a new topic and a controlled switch',
  ],
  answer: `<p>Kafka guarantees order only within one partition. The usual trick is to give related events the same key, because the same key goes to the same partition. But the producer computes that as a hash of the key modulo the number of partitions. On Tuesday the number went from 6 to 12, and order 4711 moved from partition 1 to partition 7. Kafka does not move old messages, so "paid" stayed behind.</p><p>Two consumers now read the two halves. Partition 7 is nearly empty, so "shipped" is read at once, while "paid" waits behind a backlog in partition 1.</p><p>Kafka cannot reduce the number of partitions, so I would not try to go back. The problem ends by itself once every order that began before the change is finished. Until then the reporting service should hold a "shipped" that comes too early and try it again, instead of rejecting it.</p><p>Next time I would create a new topic with more partitions, stop the producers for a moment, let consumers finish the old topic, and then switch. Better still, choose a generous number at the start.</p>`,
  proof: {
    intro: 'Describe the topic before and after a change, and grow by replacing it when order matters.',
    code: `kafka-topics.sh --bootstrap-server localhost:9092 \\
  --describe --topic orders

# when order per key matters, do not use --alter; create a new topic
kafka-topics.sh --bootstrap-server localhost:9092 \\
  --create --topic orders-v2 --partitions 48 --replication-factor 3

# switch the consumers once LAG on the old topic is 0
kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group reporting`,
  },
  weak: {
    says: '"I would sort the events by timestamp in the consumer."',
    why: 'To sort, you must know that nothing earlier is still on its way, and the consumer cannot know that. Clocks on different producers also disagree.',
  },
  followUps: [
    {
      q: 'What if we need order across the whole topic?',
      a: 'Then one partition, which means one consumer at a time and the throughput of one broker. I would first ask who needs it; usually it is order for each customer or order.',
    },
    {
      q: 'Can order break inside a single partition?',
      a: 'With the idempotent producer, on by default, its resends keep their order. It can still break above Kafka: a consumer that handles records in parallel threads, or a retry topic that lets later messages pass.',
    },
    {
      q: 'How can a consumer protect itself?',
      a: 'Put a version number for each order in the event. The consumer ignores versions it has already passed and holds one that skips ahead.',
    },
  ],
  lessons: ['adding-partitions', 'keys-ordering', 'partitions-offsets'],
  sources: [
    { label: 'Kafka: modifying topics', href: 'https://kafka.apache.org/44/operations/basic-kafka-operations/' },
    { label: 'Kafka producer settings', href: 'https://kafka.apache.org/44/configuration/producer-configs/' },
  ],
};

import type { Situation } from '../types';

export const oneSlowPartition: Situation = {
  slug: 'one-slow-partition',
  title: 'We doubled the consumers and the lag did not change',
  topic: 'Partitions',
  level: 'Mid',
  minutes: 6,
  summary: 'The consumer group is hours behind, and new instances have nothing to do.',
  prompt: `<p>Our order consumer is falling behind, so we went from 6 instances to 12. Nothing changed. Merchants complain that some orders show up hours late, while others say everything is instant.</p><p>Messages use the merchant id as their key. What do you see here, and what would you do?</p>`,
  evidence: [
    {
      label: 'kafka-consumer-groups.sh --describe, some columns left out',
      text: `TOPIC   PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG      CONSUMER-ID
orders  0          2011840         2011902         62       app-1
orders  1          1987310         1987355         45       app-2
orders  2          2040077         2040160         83       app-3
orders  3          12560000        14400000        1840000  app-4
orders  4          1996514         1996570         56       app-5
orders  5          2023409         2023461         52       app-6`,
    },
  ],
  hint: 'Compare the LOG-END-OFFSET column between rows, then count the consumers in the last one.',
  covers: [
    'Only partition 3 lags; the other five are up to date',
    'Within a group a partition has one consumer at a time, so 6 of the 12 instances are idle',
    'Partition 3 received about seven times more messages: one merchant is a hot key',
    'More partitions do not split one key either',
    'Fix: a finer key such as the order id, if order is only needed within an order',
  ],
  answer: `<p>The group is not slow; one partition is. Five partitions are a few dozen messages behind, and partition 3 is 1.84 million behind. That is why some merchants see no delay.</p><p>Within a consumer group, each partition goes to one member at a time. With 6 partitions, only 6 instances get work, and the other 6 are spares. The one reading partition 3 is on its own, however many we start.</p><p>Partition 3 also received about 14 million messages, against 2 million for each of the others. Messages are placed by a hash of the key, and the key is the merchant, so one very large merchant fills one partition. That is a <em>hot key</em>.</p><p>I would ask what order we really need. If it is only the events of one order, I would use the order id as the key, and the large merchant spreads over all partitions. If we need order per merchant, I would keep the key and speed up the consumer: handle different orders in parallel inside the instance, and commit only up to the last offset below which everything is done.</p>`,
  proof: {
    intro: 'Confirm that one key dominates: sample partition 3 and count its keys.',
    code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --partition 3 --offset 14300000 \\
  --max-messages 100000 \\
  --formatter-property print.key=true \\
  --formatter-property print.value=false \\
  | sort | uniq -c | sort -rn | head -5
# before Kafka 4.2 the option is called --property`,
  },
  weak: {
    says: '"I would add partitions so all 12 consumers have work."',
    why: 'All messages of one key still go to one partition, so the large merchant stays with one consumer. It also moves other keys to new partitions and breaks their order.',
  },
  followUps: [
    {
      q: 'How do you change the key on a running topic?',
      a: 'Old messages stay where they are, so for a while the events of one order can sit in two partitions. I would create a new topic with the new key, let consumers finish the old one, then switch them.',
    },
    {
      q: 'Is a lag of 1.84 million bad?',
      a: 'The number alone does not say. At 10,000 messages a second it is three minutes; at 100 a second it is five hours. I would alert on the age of the oldest unread message, and on lag that keeps growing.',
    },
    {
      q: 'Can Kafka let several consumers share one partition?',
      a: 'Share groups do that, and are ready for production since Kafka 4.2. They hand out single records like a queue, so they give up order within the partition. They suit independent jobs.',
    },
  ],
  lessons: ['consumer-lag', 'consumer-groups', 'keys-ordering'],
  sources: [
    {
      label: 'Kafka: checking consumer position',
      href: 'https://kafka.apache.org/44/operations/basic-kafka-operations/',
    },
    { label: 'Kafka design: the consumer', href: 'https://kafka.apache.org/44/design/design/#the-consumer' },
    { label: 'Kafka upgrade notes (share groups)', href: 'https://kafka.apache.org/44/getting-started/upgrade/' },
  ],
};

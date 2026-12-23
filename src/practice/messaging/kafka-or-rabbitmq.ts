import type { Situation } from '../types';

export const kafkaOrRabbitmq: Situation = {
  slug: 'kafka-or-rabbitmq',
  title: 'Kafka or RabbitMQ: you have to choose',
  topic: 'Design',
  level: 'Senior',
  minutes: 8,
  summary: 'A company with no broker yet has two jobs for one, and wants your recommendation.',
  prompt: `<p>You join a shop with 20 developers. There is no message broker yet, and two teams need one. Half the company says Kafka, because "it scales". The other half says RabbitMQ, because "it is simpler".</p><p>These are the two needs. What do you recommend, and what do you ask before you decide?</p>`,
  evidence: [
    {
      label: 'What the two teams wrote down',
      text: `A. Documents    Create PDF invoices, 5 to 60 seconds each, 30,000 a day.
                Any worker may take any job. Failed jobs are tried
                again later. Urgent ones should go first.

B. Clickstream  Page events, 4,000 a second at peak. Read by analytics,
                recommendations and fraud, each at its own pace.
                Analytics wants to run last week again after a bug fix.`,
    },
  ],
  hint: 'For each need, ask what should happen to a message after one reader has finished with it.',
  covers: [
    'The core difference: a queue deletes a message once it is handled, a log keeps it for every reader',
    'A is a work queue: single acknowledgements, retries, priorities, any number of workers',
    'B is a log: several independent readers, and replay from last week',
    'Volume does not decide it: both needs are well within reach of either product',
    'Two brokers mean two systems to run, so ask who will operate them',
  ],
  answer: `<p>I would not start with "it scales". The question is what happens to a message after it is read. A <em>queue</em> gives it to one worker and deletes it when the work is acknowledged. A <em>log</em> keeps it for a set time, and each reader remembers its own position.</p><p>A is a work queue. The jobs are independent and slow, and each needs its own acknowledgement, retry and priority. That is RabbitMQ. In a Kafka consumer group, a 60-second job holds up everything behind it in its partition. 30,000 jobs a day is a small load.</p><p>B is a log. Three teams read the same events at their own speed, and one wants last week again. That is Kafka: three consumer groups, 14 days of retention, and a reset of the offset to replay.</p><p>But I would not run two brokers for 20 developers without asking. Who is on call for them? Is there a managed service? If only one is possible, I would take Kafka for B, because replay is hard to add later, and put A in a PostgreSQL table with <code>SKIP LOCKED</code>. That is enough for 30,000 jobs a day.</p>`,
  proof: {
    intro: 'What makes B a log: replaying last week for one group, while the others go on.',
    code: `kafka-topics.sh --bootstrap-server localhost:9092 --create \\
  --topic page-events --partitions 12 --replication-factor 3 \\
  --config retention.ms=1209600000      # 14 days

# stop the analytics group first; the other groups are not affected
kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --group analytics --topic page-events \\
  --reset-offsets --to-datetime 2026-12-16T00:00:00.000 --execute`,
  },
  weak: {
    says: '"Kafka, because it is faster and we may grow."',
    why: 'It answers a question nobody asked. Neither need is limited by throughput, and team A would have to build retries and priorities by hand.',
  },
  followUps: [
    {
      q: 'RabbitMQ has streams. Do they change your answer?',
      a: 'They might. A stream is a log inside RabbitMQ: readers do not remove messages and can start from an earlier point. If B stays this size, one RabbitMQ could serve both. I would look at the tools analytics uses, since many connect to Kafka directly.',
    },
    {
      q: 'And Kafka has share groups. Could Kafka serve A?',
      a: 'Closer than before. Since Kafka 4.2 share groups are ready for production and hand out single records with their own acknowledgement. There are still no priorities, and delayed retries are yours to build.',
    },
    {
      q: 'When would you use no broker at all?',
      a: 'When the caller needs the answer to continue, as in a price check. Then a direct call with a timeout is simpler. A broker helps when the work can finish later.',
    },
  ],
  lessons: ['queue-vs-log', 'call-or-message', 'pub-sub'],
  sources: [
    { label: 'RabbitMQ: queues', href: 'https://www.rabbitmq.com/docs/queues' },
    { label: 'RabbitMQ: streams', href: 'https://www.rabbitmq.com/docs/streams' },
    { label: 'Kafka: introduction', href: 'https://kafka.apache.org/44/getting-started/introduction/' },
  ],
};

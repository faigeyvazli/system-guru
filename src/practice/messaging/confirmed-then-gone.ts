import type { Situation } from '../types';

export const confirmedThenGone: Situation = {
  slug: 'confirmed-then-gone',
  title: 'Kafka said "written", and the messages are gone',
  topic: 'Replication',
  level: 'Senior',
  minutes: 7,
  summary: 'One broker of three died, and some confirmed messages died with it.',
  prompt: `<p>We run three Kafka brokers, and every topic has three copies. Last night one machine lost its disk. Kafka recovered within seconds, but about 200 payment events are missing. Our producer logged a successful send for each one.</p><p>We thought three copies meant we could lose one broker. What did we miss?</p>`,
  evidence: [
    {
      label: 'Topic, producer settings and timeline',
      text: `Topic: payments   ReplicationFactor: 3   min.insync.replicas=1

producer:  acks=1

02:14:07.300  broker 1 (leader of payments-0) confirms offsets up to 70512
02:14:07.310  broker 1 loses its disk
02:14:09.020  broker 2 becomes leader of payments-0, last offset is 70311`,
    },
  ],
  hint: 'Who had the message at the moment the producer was told "written"?',
  covers: [
    'With <code>acks=1</code> the leader confirms after its own write, before any follower has a copy',
    'Followers fetch a moment later; the last 201 messages existed only on broker 1',
    'The replication factor says how many copies there will be, not how many exist at the confirmation',
    'Fix: <code>acks=all</code> together with <code>min.insync.replicas=2</code>',
    'The price: a little latency, and writes are refused when only one copy is in sync',
  ],
  answer: `<p>The setting that matters is <code>acks=1</code>. It tells the leader to confirm as soon as it has the message itself. Followers copy from the leader a moment later. Broker 1 confirmed up to 70512, and broker 2 had copied up to 70311 when broker 1 died. Broker 2 became leader, and the difference, 201 messages, was only on the lost disk.</p><p>Three copies protect a message only once they exist. With <code>acks=all</code> the leader confirms after every <em>in-sync replica</em>, every copy that is keeping up, has the message. The new leader is chosen from those, so it has everything that was confirmed.</p><p>I would add <code>min.insync.replicas=2</code>. The default is 1, and then "all" can mean the leader alone when both followers have fallen behind. With 3 copies and a minimum of 2, we can lose one broker without losing data or stopping writes. If a second one fails, Kafka refuses writes. For payments I want that: an error we can see is better than a confirmation that is not true.</p><p>The 200 events must be published again from the payments database.</p>`,
  proof: {
    intro: 'Raise the minimum on the topic, and change the producer.',
    code: `kafka-configs.sh --bootstrap-server localhost:9092 --alter \\
  --entity-type topics --entity-name payments \\
  --add-config min.insync.replicas=2

# producer.properties: acks=all is the default, so remove acks=1
# or state it, so that nobody lowers it by accident
# acks=all
# enable.idempotence=true

kafka-topics.sh --bootstrap-server localhost:9092 \\
  --describe --topic payments`,
  },
  weak: {
    says: '"I would raise the replication factor to 5."',
    why: 'With <code>acks=1</code> the leader still confirms before any of the four followers has the message. More copies do not help with the moment before they exist.',
  },
  followUps: [
    {
      q: 'Does Kafka write each message to disk before it confirms?',
      a: 'It writes to the operating system page cache and by default does not force it to disk. Its safety comes from copies on several machines, so put replicas on machines that do not share power or a rack.',
    },
    {
      q: 'The producer gets NotEnoughReplicas. What should it do?',
      a: 'The client retries by itself until <code>delivery.timeout.ms</code>, 2 minutes by default. After that the application must keep the event somewhere, for example in an outbox table, and not drop it.',
    },
    {
      q: 'What is the equivalent in RabbitMQ?',
      a: 'A quorum queue with publisher confirms. The confirm is sent once a majority of the members has the message. Without confirms, the publisher does not know whether it arrived at all.',
    },
  ],
  lessons: ['replication-isr', 'idempotent-producers', 'quorum-queues'],
  sources: [
    { label: 'Kafka producer settings: acks', href: 'https://kafka.apache.org/44/configuration/producer-configs/' },
    {
      label: 'Kafka topic settings: min.insync.replicas',
      href: 'https://kafka.apache.org/44/configuration/topic-configs/',
    },
    { label: 'Kafka design: replication', href: 'https://kafka.apache.org/44/design/design/' },
  ],
};

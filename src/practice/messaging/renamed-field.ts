import type { Situation } from '../types';

export const renamedField: Situation = {
  slug: 'renamed-field',
  title: 'A renamed field broke three teams, and rolling back did not help',
  topic: 'Events',
  level: 'Mid',
  minutes: 6,
  summary: 'The producer went back to the old version within ten minutes, and consumers kept failing.',
  prompt: `<p>The orders team cleaned up its event and renamed <code>total</code> to <code>amount_cents</code>. Three other teams read that topic, and their consumers began to fail. The orders team rolled back within ten minutes, but the consumers are still failing an hour later.</p><p>Why did the rollback not fix it? How should a change like this be made?</p>`,
  evidence: [
    {
      label: 'Kafka topic orders, partition 0',
      text: `offset  written  value
9000    13:59    {"order_id": 811, "total": 80.00}
9001    14:01    {"order_id": 812, "amount_cents": 4500}
9002    14:06    {"order_id": 813, "amount_cents": 1999}
9003    14:12    {"order_id": 814, "total": 25.50}

invoice service, 15:10:
  KeyError: 'total'   partition 0, offset 9001`,
    },
  ],
  hint: 'The invoice service is not failing on a new message. Which one is it reading?',
  covers: [
    'Events stay in the topic: rolling back the code does not change messages already written',
    'Consumers stop at offset 9001 and must be able to read it before they can go on',
    'Now: release consumers that accept both forms, and convert the unit as well as the name',
    'Safe change: add the new field beside the old one, move the readers, then remove the old one',
    'A schema registry with a compatibility rule refuses such a change before it is published',
  ],
  answer: `<p>The rollback changed what is written from now on. The events from those ten minutes are still in the topic, and every consumer has to get past them. The invoice service is stuck at offset 9001, an event without <code>total</code>.</p><p>To get going, I would have the three teams release a reader that accepts both forms: use <code>total</code> if it is there, otherwise <code>amount_cents</code> divided by 100. The unit changed along with the name, so copying the value would create invoices 100 times too high. If a team cannot release quickly, it can park those few events and replay them later.</p><p>An event is a public contract. For a change like this I would first add <code>amount_cents</code> and keep <code>total</code>. Then each team moves at its own pace. When all have moved, and events with only the old field have left the topic, the producer stops sending <code>total</code>.</p><p>So that nobody has to remember this, I would put a <em>schema registry</em> in front of the topic, with a check in the build. It compares a new schema with the earlier one and refuses a change that breaks readers.</p>`,
  proof: {
    intro: 'Ask the registry in the build, before anything is released.',
    code: `# strictest rule: old and new readers can both read old and new events
curl -X PUT -H "Content-Type: application/vnd.schemaregistry.v1+json" \\
  --data '{"compatibility": "FULL"}' \\
  http://localhost:8081/config/orders-value

curl -X POST -H "Content-Type: application/vnd.schemaregistry.v1+json" \\
  --data "{\\"schema\\": $(jq -Rs . < order-placed.avsc)}" \\
  http://localhost:8081/compatibility/subjects/orders-value/versions/latest
# {"is_compatible":false}   total was removed without a default`,
  },
  weak: {
    says: '"All four teams should release at the same time."',
    why: 'Even a perfect joint release leaves old events in the topic, and new consumers must read those too. It also makes four teams wait for each other at every change.',
  },
  followUps: [
    {
      q: 'What do BACKWARD and FORWARD compatibility mean?',
      a: 'Backward: new readers can read old events, so upgrade consumers first. Forward: old readers can read new events, so upgrade the producer first. Full means both.',
    },
    {
      q: 'The change really cannot be made compatible. What then?',
      a: 'A new topic, such as <code>orders-v2</code>. The producer writes to both for a while, consumers move one by one, and the old topic is removed at the end.',
    },
    {
      q: 'Does Kafka itself check the schema?',
      a: "No. To Apache Kafka a message is bytes. The check happens in the producer's serializer, which asks the registry, and a producer that does not use it can still write anything.",
    },
  ],
  lessons: ['event-schemas', 'poison-messages', 'pub-sub'],
  sources: [
    {
      label: 'Confluent: schema evolution and compatibility',
      href: 'https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html',
    },
    {
      label: 'Confluent: Schema Registry API',
      href: 'https://docs.confluent.io/platform/current/schema-registry/develop/api.html',
    },
  ],
};

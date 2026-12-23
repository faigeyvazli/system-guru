import type { Situation } from '../types';

export const chargedTwice: Situation = {
  slug: 'charged-twice',
  title: 'A customer was charged twice for one order',
  topic: 'Delivery',
  level: 'Mid',
  minutes: 6,
  summary: 'One order, one message, and two charges on the card eleven seconds apart.',
  prompt: `<p>Our payment service reads orders from a RabbitMQ queue and charges the card. Yesterday a customer was charged twice for one order. The checkout service swears it published one message, and its logs agree.</p><p>Here is what the payment workers logged. How can one message become two charges, and how do you make sure it cannot happen again?</p>`,
  evidence: [
    {
      label: 'Payment workers, order 4711',
      text: `14:02:07  worker-1  received  order=4711 redelivered=false
14:02:08  worker-1  charged   order=4711 charge=ch_81
14:02:08  worker-1  killed (out of memory)
14:02:18  worker-2  received  order=4711 redelivered=true
14:02:19  worker-2  charged   order=4711 charge=ch_82
14:02:19  worker-2  acked     order=4711`,
    },
  ],
  hint: 'List what worker-1 did, and what it did not get to do before it died.',
  covers: [
    'Worker-1 charged the card and died before it acknowledged the message',
    'RabbitMQ cannot tell "not done" from "done, not acknowledged", so it delivers again',
    'This is at-least-once delivery working as designed; acknowledging first would lose payments instead',
    'Fix: make the consumer idempotent, with an id stored in the same transaction as the effect',
    'The card provider is outside our database, so it needs an idempotency key as well',
  ],
  answer: `<p>Worker-1 charged the card and was killed before it sent the acknowledgement. RabbitMQ keeps a message until the consumer acknowledges it, so when the connection closed it put the message back, and worker-2 did the work again. The checkout service is right: it published once.</p><p>This is <em>at-least-once</em> delivery. Acknowledging before the work would remove the duplicate, but then a crash at the wrong moment loses a payment. I prefer duplicates, because I can make them harmless.</p><p>That means an <em>idempotent</em> consumer: running it twice has the same effect as running it once. I would record the order id in a table with a primary key and skip a message whose charge is already recorded. The charge itself happens at the card provider, outside my transaction, so I would also send an idempotency key built from the order id. Then a repeated call returns the first charge instead of making a new one. Acknowledge only after both are done.</p>`,
  proof: {
    intro: 'Claim the order, call the provider with a key that never changes for it, then record the result.',
    lang: 'sql',
    code: `CREATE TABLE payments (
  order_id  bigint PRIMARY KEY,
  charge_id text                -- null until the provider has answered
);

INSERT INTO payments (order_id) VALUES (4711)
ON CONFLICT (order_id) DO NOTHING;

SELECT charge_id FROM payments WHERE order_id = 4711;
-- not null: already charged, so acknowledge and stop
-- null: call the provider with idempotency key 'order-4711', then

UPDATE payments SET charge_id = 'ch_81' WHERE order_id = 4711;
-- acknowledge the message only now`,
  },
  weak: {
    says: '"I would check the <code>redelivered</code> flag and skip those messages."',
    why: 'The flag says the message was handed out before, not that the work was done. If worker-1 had died before the charge, skipping would lose the payment.',
  },
  followUps: [
    {
      q: 'Would Kafka with exactly-once turned on solve this?',
      a: 'No. Kafka transactions cover reading from Kafka and writing back to Kafka. A call to a card provider is outside them, so it still needs an idempotency key.',
    },
    {
      q: 'Which id would you use to recognise a duplicate?',
      a: 'One that the producer sets and that belongs to the business action, such as the order id. A Kafka offset or a delivery tag is not enough: a message the producer sends twice gets two of them.',
    },
    {
      q: 'How long do you keep the ids?',
      a: 'Longer than a message can come back: at least the retention of the topic, or the longest time a message can wait in a dead-letter queue before someone replays it.',
    },
  ],
  lessons: ['at-least-once', 'idempotent-consumers', 'acks-prefetch'],
  sources: [
    { label: 'RabbitMQ: consumer acknowledgements', href: 'https://www.rabbitmq.com/docs/confirms' },
    { label: 'RabbitMQ: reliability guide', href: 'https://www.rabbitmq.com/docs/reliability' },
    {
      label: 'Kafka: message delivery semantics',
      href: 'https://kafka.apache.org/44/design/design/#message-delivery-semantics',
    },
  ],
};

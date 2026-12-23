import type { Situation } from '../types';

export const orderWithoutEvent: Situation = {
  slug: 'order-without-event',
  title: 'The order is in the database, but nobody shipped it',
  topic: 'Events',
  level: 'Senior',
  minutes: 7,
  summary: 'A few orders a week are saved and paid, and the warehouse never hears about them.',
  prompt: `<p>Checkout saves the order in PostgreSQL, then publishes <code>OrderPlaced</code> to Kafka. The warehouse ships whatever it reads. A few times a week an order is in our database, but the warehouse never got the event.</p><p>Kafka had no outage. This is the code and one of the bad days. What is wrong, and how would you fix it?</p>`,
  evidence: [
    {
      label: 'Checkout, and its log for order 5120',
      text: `db.begin()
db.insert(order)
db.commit()
producer.send("orders", OrderPlaced(order))   # returns before the broker replies

11:40:02.114  db commit          order=5120
11:40:02.115  SIGTERM received, deploy of checkout 3.8.1
11:40:02.131  process exited`,
    },
  ],
  hint: 'Two systems are written one after the other. What if the process stops between the two?',
  covers: [
    'This is a dual write: two systems, no shared transaction',
    'A crash between commit and send loses the event for good, because nothing remembers it is owed',
    'Swapping the order only changes the failure: an event for an order that does not exist',
    'Fix: the transactional outbox, an event row written in the same transaction as the order',
    'A relay publishes from the outbox at least once, so consumers must handle duplicates',
  ],
  answer: `<p>The code writes to two systems, one after the other. That is a <em>dual write</em>. The deploy stopped the process after the commit and before the event had left it. The order exists, the event does not, and nothing in the system knows that one is missing.</p><p>Publishing first does not help. Then a failed commit leaves an event for an order that was never saved. A retry does not help either, because the process that would retry is gone.</p><p>I would use the <em>transactional outbox</em>. In the same transaction, checkout inserts the order and a row in an <code>outbox</code> table. Either both exist or neither does. A separate relay reads the outbox, publishes each row to Kafka, and deletes it only after the broker confirms. If the relay crashes between the two, it publishes again, so the warehouse must recognise an event id it has already seen.</p><p>For the orders already lost, I would compare the two systems and publish what is missing.</p>`,
  proof: {
    intro: 'One transaction for both rows, and the relay that empties the outbox.',
    lang: 'sql',
    code: `BEGIN;
INSERT INTO orders (id, total) VALUES (5120, 80);
INSERT INTO outbox (event_id, topic, key, payload)
VALUES (gen_random_uuid(), 'orders', '5120',
        '{"type": "OrderPlaced", "order_id": 5120, "total": 80}');
COMMIT;

-- the relay, in a loop
BEGIN;
SELECT event_id, topic, key, payload FROM outbox
ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED;
-- publish these rows, wait for acks=all, then delete exactly them
DELETE FROM outbox WHERE event_id = ANY ($1);
COMMIT;`,
  },
  weak: {
    says: '"I would wait for the send to finish, and call <code>flush()</code> on shutdown."',
    why: 'It makes the gap smaller and does not close it. A killed container, a lost machine or a Kafka outage still leaves an order without its event.',
  },
  followUps: [
    {
      q: 'Can you avoid writing a relay?',
      a: 'Yes, with change data capture. Debezium reads the outbox inserts from the PostgreSQL WAL and publishes them, with no polling. In return you operate a connector and a replication slot, which keeps WAL while the connector is down.',
    },
    {
      q: 'Several relays run at once with SKIP LOCKED. What do you lose?',
      a: 'Order. Two relays can publish two events of the same order in either sequence. If order matters, run one relay, or split the work by key.',
    },
    {
      q: 'Why not one distributed transaction over both systems?',
      a: 'Both would have to take part in the same two-phase commit, and while it runs each waits for the other. The outbox needs only a local transaction, and checkout keeps working when Kafka is down.',
    },
  ],
  lessons: ['outbox', 'change-data-capture', 'idempotent-consumers'],
  sources: [
    {
      label: 'Debezium: outbox event router',
      href: 'https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html',
    },
    {
      label: 'PostgreSQL: FOR UPDATE SKIP LOCKED',
      href: 'https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE',
    },
    { label: 'Kafka producer settings', href: 'https://kafka.apache.org/44/configuration/producer-configs/' },
  ],
};

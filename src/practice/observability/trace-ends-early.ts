import type { Situation } from '../types';

export const traceEndsEarly: Situation = {
  slug: 'trace-ends-early',
  title: 'The trace ends in the middle of the order',
  topic: 'Tracing',
  level: 'Senior',
  minutes: 7,
  summary: 'Every service is instrumented and every span arrives, but an order never shows as one trace.',
  prompt: `<p>Customers sometimes get their order mail late, and we want to see why in Jaeger. Every service uses OpenTelemetry, and the Kafka client is instrumented too. But the trace of an order always stops at the database. The mail is in another trace that nobody can find from the order.</p><p>The team thinks the Kafka instrumentation loses the header. Is that right? How would you fix it?</p>`,
  evidence: [
    {
      label: 'Two traces for order 1042, as Jaeger shows them',
      text: `trace 8f3c1be24a7d4c0e9b6652d1f07a21aa
  shop          POST /orders            46 ms
  shop            INSERT orders          6 ms
  shop            INSERT outbox          4 ms

trace d04b97a1c35e4f82a6107be8925c7e19
  outbox-relay  send orders              5 ms
  mailer          process orders     2,310 ms
  mailer            POST /send       2,290 ms`,
    },
    {
      label: 'The Kafka message with its headers, and the outbox table',
      text: `traceparent:00-d04b97a1c35e4f82a6107be8925c7e19-6e0c63257de34c92-01
{"order_id":1042}

outbox (id, topic, key, payload, created_at, sent_at)
-- outbox-relay reads unsent rows every second and publishes them`,
    },
  ],
  hint: 'The message does carry a header. Whose trace is it, and what did that process know about the customer?',
  covers: [
    'Kafka works: the header is there, and relay and mailer share one trace',
    'The break is before Kafka, between the shop and the relay',
    'The trace context lives in memory and travels in headers; a row in the outbox table has neither',
    'Fix: store <code>traceparent</code> in the outbox row, and let the relay use it when it sends',
    'A relay that sends many rows at once needs span links, since a span has only one parent',
  ],
  answer: `<p>Kafka is not the problem. The message has a <code>traceparent</code> header, and the mailer continued that trace correctly. But the id in it is the relay's, not the shop's.</p><p>The gap is the outbox table. The shop writes a row in the same transaction as the order, and the relay, another process, reads it later. The <em>trace context</em>, meaning the current trace id and span id, lives in memory and travels in request or message headers. A table row has no headers, so the context ends there. The relay finds none and starts a new trace.</p><p>I would add a <code>traceparent</code> column to the outbox. The shop fills it from its current span. The relay reads it, sets it as the context for that message, and puts it in the Kafka header. New orders then show in one trace, including the time the row waited, which may be the delay we look for.</p><p>If the relay sends rows in batches, one span covers many orders and can have only one parent. Then I would use <em>span links</em>, references to other traces.</p><p>The cost is one more column and a little code of our own, because automatic instrumentation cannot know what our table means.</p>`,
  proof: {
    intro: 'Give the context a place in the row. The relay sends it on as the message header.',
    lang: 'sql',
    code: `ALTER TABLE outbox ADD COLUMN traceparent text;

-- the shop, in the same transaction as the order
INSERT INTO outbox (topic, key, payload, traceparent)
VALUES ('orders', '1042', '{"order_id": 1042}',
        '00-8f3c1be24a7d4c0e9b6652d1f07a21aa-51c2e07d9a3b4f68-01');

-- the relay: extract each traceparent, start the send span from it
SELECT id, key, payload, traceparent
FROM outbox
WHERE sent_at IS NULL
ORDER BY id
LIMIT 100;`,
  },
  weak: {
    says: '"I would update the Kafka instrumentation, or set the propagators again."',
    why: 'The message proves that both work: the header is well formed, and the mailer uses it. The relay had no context from the shop to pass on, so no Kafka setting can bring it back.',
  },
  followUps: [
    {
      q: 'The two traces are sampled at 10%. What does that mean for this problem?',
      a: "Each trace makes its own decision, so both halves of an order are kept only 1 time in 100. Once the relay continues the context, it can follow the shop's decision in the sampled flag, and an order is kept whole or not at all.",
    },
    {
      q: 'Rows sometimes wait an hour. Does tail sampling in the Collector still work?',
      a: 'Not as one decision. The Collector decides about 30 seconds after it first sees a trace, by default. Spans that come an hour later are usually judged again on their own. For long waits, two linked traces are the cleaner design.',
    },
    {
      q: 'Where else does the context get lost like this?',
      a: 'Wherever work changes hands without headers: a thread pool, a scheduled job, a file, a cache, or a proxy that removes headers it does not know. I look for traces that start in a service that should never be first.',
    },
  ],
  lessons: ['context-propagation', 'spans', 'trace-sampling'],
  sources: [
    { label: 'W3C Trace Context', href: 'https://www.w3.org/TR/trace-context/' },
    {
      label: 'OpenTelemetry: messaging spans',
      href: 'https://opentelemetry.io/docs/specs/semconv/messaging/messaging-spans/',
    },
    {
      label: 'OpenTelemetry: context propagation',
      href: 'https://opentelemetry.io/docs/concepts/context-propagation/',
    },
  ],
};

import type { Situation } from '../types';

export const oneOrderFourLogs: Situation = {
  slug: 'one-order-four-logs',
  title: 'It takes three hours to explain one failed order',
  topic: 'Logs',
  level: 'Mid',
  minutes: 6,
  summary: 'Every service logs, all logs are in one place, and support still waits half a day for an answer.',
  prompt: `<p>Support asks why order A-1042 failed "just after two". All services send their logs to one place, and the logs are complete. Still, a developer needs about three hours for each question like this.</p><p>One team wants to buy a faster log tool. These are the lines that turned out to belong to the order. What would you do?</p>`,
  evidence: [
    {
      label: 'Four services, 23 December (servers run in different zones)',
      text: `gateway   203.0.113.7 - - [23/Dec/2026:14:05:11 +0000]
          "POST /orders HTTP/1.1" 502 157

orders    2026-12-23 15:05:11,480 ERROR OrderService -
          could not place order for customer 88213

payments  {"ts":1798034710.913,"lvl":"warn","orderNo":"A-1042",
          "msg":"card provider timeout, giving up after 3 tries"}

stock     Dec 23 14:05:12 stock[811]: released 2 items (cart c91e)`,
    },
  ],
  hint: 'Pick any two of these lines. What would you search for to get from one to the other?',
  covers: [
    'No value appears in all four lines: one has an order number, one a customer, one a cart, one nothing',
    'Time does not join them either: three formats, one clock an hour ahead, and other orders in the same second',
    'A faster search tool still needs something to search for',
    'Fix: one trace id per request, passed from service to service and written in every line',
    'Structured lines with the same field names everywhere, and times in UTC',
  ],
  answer: `<p>A faster tool would not help much, because we do not know what to search for. Only the payments line has the order number. Orders logs a customer, stock logs a cart, and the gateway logs neither. The times do not match on paper either: orders writes local time, one hour ahead, and payments writes seconds since 1970.</p><p>So someone joins them by hand, and guesses. In this case the card provider timed out, payments gave up, orders failed, and the gateway answered 502.</p><p>I would give every request one id. OpenTelemetry does this: the first service creates a <em>trace id</em>, and each call passes it on in a header called <code>traceparent</code>. The logging library then writes it into every line. After that, one search shows the whole story in order.</p><p>I would also agree on the shape: JSON or key=value lines, UTC, and the same names everywhere, such as <code>trace_id</code> and <code>order_id</code>. And support should see the id, for example on the error page.</p><p>The work is in every service, so I would start with these four. The lines get a little longer, and old logs stay as they are.</p>`,
  proof: {
    intro: 'The same order once every line carries the id. One filter, four services.',
    code: `cat gateway.log orders.log payments.log stock.log |
  jq -c 'select(.trace_id == "4bf92f3577b34da6a3ce929d0e0e4736")
         | [.time, .service, .msg]' | sort
# ["2026-12-23T14:05:10.913Z","payments","card provider timeout …"]
# ["2026-12-23T14:05:11.480Z","orders","could not place order"]
# ["2026-12-23T14:05:11.492Z","gateway","POST /orders 502"]
# ["2026-12-23T14:05:12.007Z","stock","released 2 items"]`,
  },
  weak: {
    says: '"I would put the order number in every log line."',
    why: 'It helps, and I would do it too. But the gateway does not know the number, a request that fails early never gets one, and one order can be several requests. An id for the request exists from the first line.',
  },
  followUps: [
    {
      q: 'Should trace_id become a label in a store such as Loki?',
      a: 'No. Such a store indexes labels, and every new value starts a new stream, so one per request would break it. Keep the id inside the line and filter for it, after narrowing by service and time.',
    },
    {
      q: 'Only 1 trace in 100 is kept. Is the id in the logs still useful?',
      a: 'Yes. A trace that is not kept still has an id, and it is passed along like any other. The logs of that request can be joined, even though the tracing tool has nothing to show.',
    },
    {
      q: 'Payments publishes a message and a worker handles it later. Does the id survive?',
      a: 'Only if it travels in the message headers. The HTTP header ends with the HTTP call. Many client libraries can be instrumented to do it, but I would check with a real message.',
    },
  ],
  lessons: ['structured-logs', 'context-propagation', 'log-indexing'],
  sources: [
    {
      label: 'OpenTelemetry: trace context in log formats',
      href: 'https://opentelemetry.io/docs/specs/otel/compatibility/logging_trace_context/',
    },
    {
      label: 'OpenTelemetry: context propagation',
      href: 'https://opentelemetry.io/docs/concepts/context-propagation/',
    },
    { label: 'W3C Trace Context', href: 'https://www.w3.org/TR/trace-context/' },
  ],
};

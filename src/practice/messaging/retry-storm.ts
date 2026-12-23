import type { Situation } from '../types';

export const retryStorm: Situation = {
  slug: 'retry-storm',
  title: 'The payment service is repaired, and falls over again',
  topic: 'Failures',
  level: 'Senior',
  minutes: 6,
  summary: 'A two-minute outage lasted forty, because the service could not stay up once it was back.',
  prompt: `<p>The payment API was down for two minutes. We restarted it, and it fell over at once. We restarted it again, with the same result. It took 40 minutes and a full stop of our workers to recover.</p><p>The workers read orders from a queue and call the API. When a call fails, they try it again up to five times. What kept the API down, and how should the workers behave?</p>`,
  evidence: [
    {
      label: 'Calls per second to the payment API, which can handle 500',
      text: `time    calls/s  answered  note
09:58   300      300       normal day
10:00   1800     0         API down
10:02   1800     ~500      API restarted; the rest time out
10:03   1800     0         API out of memory
10:38   0        -         workers stopped by hand
10:41   300      300       workers started again`,
    },
  ],
  hint: 'Divide 1,800 by 300. Where does that number come from?',
  covers: [
    'Each failed call becomes six: 300 a second, times one try and five retries, is 1,800',
    'The retries come at once, so a service that can handle 500 is hit hardest when it is weakest',
    'Wait longer after each failure (exponential backoff), up to a cap',
    'Add jitter, a random part, so the workers do not all come back at the same moment',
    'Stop calling for a while when most calls fail, and let the messages wait in the queue',
  ],
  answer: `<p>Our workers kept it down. Normally they make 300 calls a second. When every call fails, each becomes six: the first try and five retries, with no wait between them. That is 1,800 a second against an API that can handle 500. After the restart it could answer some, the rest timed out, and each timeout produced more retries. This is a <em>retry storm</em>.</p><p>I would change three things. First, exponential backoff: wait 1 second, then 2, 4, 8, up to a cap. Second, <em>jitter</em>: pick a random time between zero and that wait. Without it, workers that failed together retry together, and the load arrives in waves. Third, a circuit breaker: when most calls fail, stop calling for a while, then let a few through to test.</p><p>We have a queue, so nothing is urgent for the worker. Rather than sleep with a message in its hands, it can move the message to a wait queue that returns it after 30 seconds. After several rounds it goes to a dead-letter queue, where a person looks at it. When the API is back, the prefetch limit and the number of workers cap how fast we drain the backlog.</p>`,
  proof: {
    intro: 'A wait queue in RabbitMQ: no consumers, and messages return to <code>payments</code> after 30 seconds.',
    code: `rabbitmqadmin queues declare --name payments.wait.30s \\
  --type quorum --durable true \\
  --arguments '{"x-message-ttl": 30000,
    "x-dead-letter-exchange": "",
    "x-dead-letter-routing-key": "payments"}'

# in the worker, for calls it retries itself:
#   wait = random(0, min(60 s, 1 s * 2^attempt))`,
  },
  weak: {
    says: '"I would add more instances of the payment API."',
    why: 'It would need almost four times the capacity, only to survive our own retries. The next longer outage builds a larger wave.',
  },
  followUps: [
    {
      q: 'The worker, the HTTP client and the gateway each try three times. How many calls is that?',
      a: 'Up to 27 for one message, because the attempts multiply. I would retry in one layer, the one that knows whether the action is safe to repeat, and turn it off in the others.',
    },
    {
      q: 'Which errors should not be retried?',
      a: 'Those that will not change: a declined card, bad input, missing permission. Retry timeouts, 503 and 429, and respect <code>Retry-After</code> when it is sent.',
    },
    {
      q: 'A call timed out. Is it safe to try again?',
      a: 'Only with an idempotency key. The first call may have charged the card, with just the answer lost.',
    },
  ],
  lessons: ['retries-backoff', 'dead-letters', 'backpressure'],
  sources: [
    {
      label: 'AWS: exponential backoff and jitter',
      href: 'https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/',
    },
    { label: 'RabbitMQ: time to live', href: 'https://www.rabbitmq.com/docs/ttl' },
    { label: 'RabbitMQ: dead-letter exchanges', href: 'https://www.rabbitmq.com/docs/dlx' },
  ],
};

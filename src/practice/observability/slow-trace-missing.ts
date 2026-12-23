import type { Situation } from '../types';

export const slowTraceMissing: Situation = {
  slug: 'slow-trace-missing',
  title: 'We keep every slow trace, but this one is not there',
  topic: 'Sampling',
  level: 'Senior',
  minutes: 7,
  summary: 'The Collector has a rule for slow requests, and Jaeger still has almost none of them.',
  prompt: `<p>A customer complains about a search that took 8 seconds. We have its trace id from the log, but Jaeger says the trace does not exist. Last week the logs show 40 searches over 5 seconds, and Jaeger has 2 of them.</p><p>The Collector has a rule that keeps every trace over 5 seconds, and it was healthy all week. What happened to the other 38?</p>`,
  evidence: [
    {
      label: 'The log line, and the settings of every service',
      text: `{"msg":"search done","duration_ms":8412,"trace_flags":"00",
 "trace_id":"a1f09c5e7b3d42688e14cc0d95b7f362"}

OTEL_TRACES_SAMPLER=parentbased_traceidratio
OTEL_TRACES_SAMPLER_ARG=0.05`,
    },
    {
      label: 'The Collector (one instance, 500 requests/s, 12 spans each)',
      text: `processors:
  tail_sampling:
    decision_wait: 30s
    num_traces: 50000
    policies:
      - { name: errors, type: status_code,
          status_code: { status_codes: [ERROR] } }
      - { name: slow, type: latency,
          latency: { threshold_ms: 5000 } }
      - { name: rest, type: probabilistic,
          probabilistic: { sampling_percentage: 20 } }`,
    },
  ],
  hint: 'Follow the trace from the first service to Jaeger. How many places decide whether it goes on?',
  covers: [
    'There are two samplers: one in the services, at the start, and one in the Collector, at the end',
    'The first keeps 5% at random, before anyone knows a request will be slow; 2 of 40 is that 5%',
    '<code>trace_flags</code> 00 says this trace was dropped at the start and never sent',
    'Fix: let the services send everything, and let only the Collector decide',
    'The price: 20 times more spans to send, memory for 30 seconds of traces, one Collector per trace',
  ],
  answer: `<p>The Collector never saw them. Two places decide here, and the first one is blind.</p><p>The services use <em>head sampling</em>: when a request starts, a hash of its trace id decides whether it is recorded. We keep 5%. At that moment nobody knows that a search will take 8 seconds. The log line proves it: flags <code>00</code> means "not sampled", so its spans were never sent. And 2 of 40 is exactly 5%.</p><p>The Collector does <em>tail sampling</em>: it waits until a trace is complete and then looks at its duration. The rule is good, but it can only choose from what arrives.</p><p>I would set the services to <code>parentbased_always_on</code> and lower the "rest" rule from 20% to 1%. Today we store 5% of 20%, which is 1% of normal traffic. So Jaeger keeps about the same amount, plus every slow and failed trace.</p><p>The price is in between. The Collector now gets 6,000 spans a second instead of 300, and holds 30 seconds of them: 180,000 spans in 15,000 traces. That fits the limit of 50,000 traces, but I would measure memory first. If we need several Collectors, all spans of a trace must reach the same one, so a load-balancing layer goes in front.</p>`,
  proof: {
    intro: 'Decide in one place only. Size the Collector before you change the services.',
    code: `# spans per second, spans held, traces held
echo $((500 * 12)) $((500 * 12 * 30)) $((500 * 30))
# 6000 180000 15000

# 1. Collector first: in the "rest" policy
#      probabilistic: { sampling_percentage: 1 }
# 2. then the services, one at a time from the entry point:
export OTEL_TRACES_SAMPLER=parentbased_always_on
unset OTEL_TRACES_SAMPLER_ARG`,
  },
  weak: {
    says: '"I would raise the ratio in the services from 5% to 20%."',
    why: 'You would keep about 8 of the 40, and pay for four times more normal traces. Any fixed share at the start loses most rare events, because the choice is made before they happen.',
  },
  followUps: [
    {
      q: 'Is head sampling then always wrong?',
      a: 'No. It is cheap, because dropped requests are never recorded or sent. At very high traffic I would keep a head sampler to limit the volume and accept that some slow traces are lost. The two can work together, if everyone knows it.',
    },
    {
      q: 'Can you count slow requests in Jaeger after this change?',
      a: 'Not as a share of traffic. We keep all slow ones and 1% of the rest, so the picture is skewed on purpose. Rates and percentiles come from metrics, which count every request.',
    },
    {
      q: 'What happens to a request that runs longer than 30 seconds?',
      a: 'The Collector decides 30 seconds after it first saw the trace, with the spans it has so far. Spans that end later may miss that decision. I would set <code>decision_wait</code> above the longest normal request, and pay for it in memory.',
    },
  ],
  lessons: ['trace-sampling', 'otel-collector', 'exemplars'],
  sources: [
    { label: 'OpenTelemetry: sampling', href: 'https://opentelemetry.io/docs/concepts/sampling/' },
    {
      label: 'OpenTelemetry: SDK sampler settings',
      href: 'https://opentelemetry.io/docs/languages/sdk-configuration/general/',
    },
    {
      label: 'Collector: tail sampling processor',
      href: 'https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/processor/tailsamplingprocessor',
    },
  ],
};

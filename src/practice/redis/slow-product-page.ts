import type { Situation } from '../types';

export const slowProductPage: Situation = {
  slug: 'slow-product-page',
  title: 'Every product is in Redis, and the page still takes half a second',
  topic: 'Latency',
  level: 'Mid',
  minutes: 5,
  summary: 'The cache is full of hits, the server is almost idle, and the category page is slow.',
  prompt: `<p>Our category page shows 236 products. All of them are cached in Redis, and the hit rate is close to 100%. Still, loading the products takes about half a second.</p><p>The team says Redis is too slow for this and wants a bigger server. Here is what we measured. Do you agree?</p>`,
  evidence: [
    {
      label: 'Trace of one page load, on the app server',
      text: `GET product:1001    2.1 ms
GET product:1002    2.1 ms
GET product:1003    2.1 ms
...                          236 calls, one after another
total             496   ms`,
    },
    {
      label: 'INFO commandstats on the server, and redis-cli --latency from the app server (Redis 8.10)',
      text: `cmdstat_get:calls=88214003,usec=158785205,usec_per_call=1.80, ...

min: 1.874, max: 3.120, avg: 2.043 (1204 samples)`,
    },
  ],
  hint: 'One number is in milliseconds and another is in microseconds. Where does the rest of the time go?',
  covers: [
    'Redis spends 1.8 microseconds on each <code>GET</code>, about 0.4 ms for all 236',
    'Each call waits for a round trip of about 2 ms, and 236 of them in a row make the 496 ms',
    'A bigger server shortens only the 0.4 ms',
    'Fix: ask for all keys at once, with <code>MGET</code> or a pipeline',
    'Keep batches bounded, because one very large reply delays other clients',
  ],
  answer: `<p>I do not agree, because Redis is hardly working. <code>commandstats</code> says a <code>GET</code> takes 1.8 microseconds on the server. For 236 products that is about 0.4 milliseconds. The app measures 2.1 milliseconds for each call.</p><p>The difference is the <em>round trip</em>: the time for a command to reach the server and the reply to come back. <code>redis-cli --latency</code> shows the same 2 milliseconds for a plain <code>PING</code>. The page sends one <code>GET</code>, waits, sends the next, and does that 236 times. That is the 496 milliseconds.</p><p>So I would stop waiting between commands. The product ids are known at the start, so one <code>MGET</code> can fetch all of them. If the commands differ, I would use a <em>pipeline</em>: send them together, then read all the replies. Either way we pay for about one round trip, and the page needs a few milliseconds.</p><p>The trade-off is size. <code>MGET</code> is one command, so thousands of keys in one call would make other clients wait. I would split such lists into batches of a few hundred. I would also ask why the round trip is 2 milliseconds, since servers close together usually need less than one.</p>`,
  proof: {
    intro: 'Measure the round trip from the app server, then fetch the products in one command.',
    code: `# on the app server: the time that every single command pays
redis-cli -h redis-1 --latency

# on the server's side: microseconds per call
redis-cli -h redis-1 INFO commandstats | grep cmdstat_get

# one round trip for many keys
redis-cli -h redis-1 MGET product:1001 product:1002 product:1003

# different commands: send them together, then read the replies
printf 'GET product:1001\\nTTL product:1001\\nGET stock:1001\\n' \\
  | redis-cli -h redis-1`,
  },
  weak: {
    says: '"I would add a replica and spread the reads," or "I would take a faster server."',
    why: 'Both make the server do its 0.4 ms faster or in two places. The page would still wait 236 times for the network.',
  },
  followUps: [
    {
      q: 'Is a pipeline a transaction?',
      a: 'No. Commands of other clients can run between yours. If they must run with nothing in between, put <code>MULTI</code> and <code>EXEC</code> around them, which can still travel in one round trip.',
    },
    {
      q: 'What changes if we move to Redis Cluster?',
      a: 'One <code>MGET</code> may only name keys of one hash slot, and 236 products are in many slots. The client has to group the commands by node and send one pipeline to each. Many cluster clients can do that.',
    },
    {
      q: 'The second lookup needs the result of the first. Can a pipeline help?',
      a: 'No, because the app sees no reply until it has sent everything. Either accept two round trips, or run the logic inside Redis with a short script.',
    },
  ],
  lessons: ['pipelining', 'event-loop', 'slow-commands'],
  sources: [
    { label: 'Redis pipelining', href: 'https://redis.io/docs/latest/develop/using-commands/pipelining/' },
    { label: 'MGET', href: 'https://redis.io/docs/latest/commands/mget/' },
    { label: 'INFO (commandstats)', href: 'https://redis.io/docs/latest/commands/info/' },
  ],
};

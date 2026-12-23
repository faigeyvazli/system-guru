import type { Situation } from '../types';

export const everyFiveMinutes: Situation = {
  slug: 'every-five-minutes',
  title: 'The database falls over every five minutes, for one second',
  topic: 'Caching',
  level: 'Senior',
  minutes: 6,
  summary: 'The cache answers almost every request, and the database still gets sharp bursts of load.',
  prompt: `<p>Our home page gets 2,000 requests a second. The product list on it comes from Redis, and the hit rate is above 99%. The query behind it takes 0.4 seconds when PostgreSQL is calm.</p><p>Still, every five minutes PostgreSQL runs out of connections for about a second, and some users see an error. What causes it, and what would you change?</p>`,
  evidence: [
    {
      label: 'What each request does, and how often that query starts',
      text: `GET home:top                          # a hit: use it
# a miss:
#   run the product query in PostgreSQL
#   SET home:top <result> EX 300

second      same query started
12:00:00    1236
12:00:01       0
...            0
12:05:01    1251
12:05:02       0
...            0
12:10:02    1244`,
    },
  ],
  hint: 'What happens to the request that arrives just after the key is gone? And to the ones that arrive before the first is done?',
  covers: [
    'The key expires every 300 seconds, and every request misses until one has written it back',
    'At 2,000 requests a second, a 0.4-second query is already started 800 times',
    'All those queries slow each other down, the gap grows, and the count passes 1,200',
    'Fix: one request rebuilds, the others get the old value meanwhile',
    'Or refresh before the deadline, so that the key is never missing',
  ],
  answer: `<p>This is a <em>cache stampede</em>. The list is one key with a TTL of 300 seconds. When it expires, the next request misses and starts the query. But 2,000 requests arrive each second, and all of them miss too until somebody writes the key back. At 0.4 seconds that is already 800 equal queries. They compete with each other and get slower, so the log shows more than 1,200. The hit rate hides it, because 1,200 misses are few against 600,000 requests in five minutes.</p><p>I would let one request do the work. On a miss, the app tries <code>SET lock:home:top &lt;id&gt; NX PX 5000</code>. Only one gets <code>OK</code>, and it runs the query. The others return a second copy of the list that we keep longer, for example an hour. The time limit frees the lock if that request crashes.</p><p>For a key as busy as this one I would go further and never let it expire under load. A small job rebuilds it every minute, or a request refreshes it when little time is left.</p><p>The trade-off is age: some users see a list that is a few seconds older. For a home page that is fine. For a price in the checkout I would read the database.</p>`,
  proof: {
    intro: 'One winner rebuilds, and the others use the older copy.',
    code: `redis-cli GET home:top                              # (nil)

redis-cli SET lock:home:top a1f3 NX PX 5000         # OK: rebuild
redis-cli SET lock:home:top b7c2 NX PX 5000         # (nil): do not

# the others answer with the older copy
redis-cli GET home:top:stale

# the winner, after its query
redis-cli SET home:top '[1001,1002]' EX 300
redis-cli SET home:top:stale '[1001,1002]' EX 3600
# then release the lock, only if it still holds a1f3

# or refresh early: how much time is left, in milliseconds?
redis-cli PTTL home:top`,
  },
  weak: {
    says: '"I would add a random part to the TTL," or "I would cache it for an hour."',
    why: 'Random TTLs help when many keys expire together. This is one key, and it still disappears for everyone at once. An hour makes the burst rarer, not smaller, and the list older.',
  },
  followUps: [
    {
      q: 'Redis restarts empty, and every key is missing. What then?',
      a: 'The lock per key helps, but thousands of different keys still miss. I would limit how many rebuild queries may run at once, warm the most used keys before sending traffic, and give them TTLs with a random part.',
    },
    {
      q: 'Can you solve it without Redis locks?',
      a: 'Partly. Each app server can let one request rebuild and make its other requests wait for that result. With 20 servers that is 20 queries instead of 1,200, which may be enough and is simpler.',
    },
    {
      q: 'There is no old copy yet. What do the losers do?',
      a: 'Wait about 50 ms, read the key again, and give up after a limit with a simple fallback. They must not all go to the database after the wait, or the burst only comes later.',
    },
  ],
  lessons: ['cache-stampede', 'expiry', 'distributed-locks'],
  sources: [
    { label: 'SET (NX, PX, EX)', href: 'https://redis.io/docs/latest/commands/set/' },
    { label: 'PTTL', href: 'https://redis.io/docs/latest/commands/pttl/' },
    {
      label: 'Vattani et al.: probabilistic cache stampede prevention',
      href: 'https://www.vldb.org/pvldb/vol8/p886-vattani.pdf',
    },
  ],
};

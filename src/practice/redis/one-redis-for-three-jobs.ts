import type { Situation } from '../types';

export const oneRedisForThreeJobs: Situation = {
  slug: 'one-redis-for-three-jobs',
  title: 'One Redis for the cache, the sessions and the job queue',
  topic: 'Design',
  level: 'Senior',
  minutes: 8,
  summary: 'Three needs, one server that is already there, and a team that wants to keep it simple.',
  prompt: `<p>You join a shop with a team of six. They have PostgreSQL and one Redis server with 32 GB, used as a cache with default settings. Now they also want to keep sessions and a job queue in it. "It is fast, and it is already there."</p><p>These are the needs they wrote down. What do you put where, and with which settings?</p>`,
  evidence: [
    {
      label: 'What the team wrote down',
      text: `A. Page cache  Copies of data from PostgreSQL. Any entry can be built
               again. Should use as much memory as it can get.

B. Sessions    2 million, about 1 KB each. Must survive a restart.
               Losing the last second or two is acceptable.
               Nobody should be logged out because the cache is full.

C. Invoices    40,000 jobs a day. Each belongs to an order that was
               just saved in PostgreSQL. No job may be lost.`,
    },
  ],
  hint: 'For each need, ask what happens when memory is full, and what happens when the power fails.',
  covers: [
    'The memory limit, the eviction policy and persistence apply to the whole server, not to a key or a database',
    'A: <code>maxmemory</code> with <code>allkeys-lru</code>, and no persistence',
    'B: its own instance with <code>noeviction</code>, a TTL on every key, the append-only file and a replica',
    'C: a table in PostgreSQL, because the job must be saved together with the order',
    'Speed decides nothing here: 40,000 jobs a day is one every two seconds',
  ],
  answer: `<p>Speed is no problem for any of the three, so I look at failure. What may disappear when memory is full, and what when the power fails? The answers differ, and Redis has one memory limit, one <em>eviction policy</em> and one persistence setting for the whole server.</p><p>A may lose anything. I would give it a limit and <code>allkeys-lru</code>, so the least used pages make room, and save nothing to disk.</p><p>B must stay. It gets its own instance, about 2 GB of data plus overhead. The policy is <code>noeviction</code>, with an alert long before it is full, and every session has a TTL. The <em>append-only file</em>, a log of every write, is flushed to disk each second, so a crash costs about a second. A replica covers a dead machine.</p><p>C does not belong in Redis. The order and its job must be saved together or not at all, and a PostgreSQL transaction does exactly that. Workers take rows with <code>FOR UPDATE SKIP LOCKED</code>. 40,000 a day is about one every two seconds.</p><p>The trade-off is a second Redis process to watch. Both can start on the same machine if the limits leave room, for example 20 GB and 4 GB of 32.</p>`,
  proof: {
    intro: 'Two instances with opposite settings. What is right for one is wrong for the other.',
    code: `cat > cache.conf <<'EOF'
port 6379
maxmemory 20gb
maxmemory-policy allkeys-lru
save ""
appendonly no
EOF

cat > sessions.conf <<'EOF'
port 6380
maxmemory 4gb
maxmemory-policy noeviction
appendonly yes
appendfsync everysec
EOF

# C, in PostgreSQL: one transaction for the order and its job
# BEGIN;
# INSERT INTO orders ...;
# INSERT INTO invoice_jobs (order_id) VALUES (...);
# COMMIT;`,
  },
  weak: {
    says: '"One Redis with three numbered databases, so the data is separate."',
    why: 'Numbered databases separate only the key names. They share the memory limit, the policy, the disk settings and the thread, so a full cache still evicts sessions or blocks them.',
  },
  followUps: [
    {
      q: 'When would you put the jobs in Redis after all?',
      a: 'When they come fast and can be created again, such as resizing images. I would use a stream with a consumer group, so that a job stays pending until its worker confirms it, and make each job safe to repeat.',
    },
    {
      q: 'Could appendfsync always make Redis safe enough for the invoices?',
      a: 'It closes the gap on one server: the write is on disk before the reply. But the order is in another system. If the app dies after the commit and before the write to Redis, the job is missing, whatever the setting.',
    },
    {
      q: 'The sessions instance is down. What do users see?',
      a: 'With Sentinel or a managed service, a replica takes over, and sessions written in the last moment may be gone, so a few people log in again. Without a replica nobody can log in until the server is back, so I would not start without one.',
    },
  ],
  lessons: ['eviction-policies', 'what-a-crash-costs', 'pubsub-vs-streams'],
  sources: [
    { label: 'Key eviction', href: 'https://redis.io/docs/latest/develop/reference/eviction/' },
    {
      label: 'Redis persistence',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/',
    },
    { label: 'Redis Streams', href: 'https://redis.io/docs/latest/develop/data-types/streams/' },
  ],
};

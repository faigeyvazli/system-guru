import type { Situation } from '../types';

export const writesRefused: Situation = {
  slug: 'writes-refused',
  title: 'Eviction is switched on, and Redis still refuses writes',
  topic: 'Memory',
  level: 'Senior',
  minutes: 7,
  summary: 'A cache that has cleaned up after itself for two years suddenly answers with OOM errors.',
  prompt: `<p>One Redis serves as our page cache and also holds carts and feature flags. It has a memory limit and an eviction policy, and for two years old pages simply made room for new ones.</p><p>Since this morning every write fails, although reads still work. In the days before, the hit rate of the page cache had been falling. What happened, and what do you do first?</p>`,
  evidence: [
    {
      label: 'The error, and what Redis reports (a few lines of each)',
      text: `(error) OOM command not allowed when used memory > 'maxmemory'.

$ redis-cli INFO
maxmemory_human:12.00G
maxmemory_policy:volatile-lru
evicted_keys:6120344
db0:keys=9402118,expires=0,avg_ttl=0

$ redis-cli --scan --pattern 'rec:*' | wc -l
9380455
$ redis-cli TTL rec:77120
(integer) -1`,
    },
  ],
  hint: 'Which keys may this policy remove? How many of those are left?',
  covers: [
    '<code>volatile-lru</code> removes only keys that have a TTL, and <code>expires=0</code> says there are none',
    'With nothing to remove, it acts like <code>noeviction</code>: writes fail, reads and deletes work',
    '9.38 of 9.40 million keys are <code>rec:*</code>, written without a TTL; they pushed the pages out',
    'Now: raise <code>maxmemory</code> if the machine has room, then give <code>rec:*</code> a TTL',
    'For good: the cache and the data that must stay belong in separate instances',
  ],
  answer: `<p>The policy is <code>volatile-lru</code>. It removes the least recently used key, but only among keys with a <em>time to live</em>, or TTL. <code>INFO</code> says <code>expires=0</code>: no key has one. Redis finds nothing it may remove, so it refuses writes.</p><p>9.38 million of the 9.4 million keys start with <code>rec:</code>, and the one I checked has no TTL. Somebody started to store recommendations and forgot the deadline. As they grew, Redis made room by removing the only keys it could, the cached pages. That is the falling hit rate. This morning the last page was gone.</p><p>First I want writes back. If the machine has free memory, I raise <code>maxmemory</code> a little. Then I give the <code>rec:</code> keys a TTL, after asking their owner. <code>EXPIRE</code> is allowed at the limit, and from then on Redis can evict them. The job that writes them must set a TTL too, or this returns.</p><p>I would not switch to <code>allkeys-lru</code> here, because it may delete carts and flags. For good, I would split them: one instance for the cache with <code>allkeys-lru</code>, one for carts and flags with <code>noeviction</code> and an alert on memory. That is one more server to run, but a cache can then never block a cart.</p>`,
  proof: {
    intro: 'Make room, then make the new keys removable.',
    code: `# only if the machine has the memory to spare
redis-cli CONFIG SET maxmemory 14gb

# after asking the owner: these keys expire within 1 to 2 days,
# and Redis may evict them earlier from now on
redis-cli --scan --pattern 'rec:*' \\
  | awk '{ print "EXPIRE", $0, 86400 + int(rand() * 86400), "NX" }' \\
  | redis-cli --pipe

# expires should now be close to keys
redis-cli INFO keyspace
redis-cli INFO stats | grep evicted_keys`,
  },
  weak: {
    says: '"I would restart Redis," or "I would run <code>FLUSHALL</code>, since it is only a cache."',
    why: 'With persistence on, a restart loads the same keys again. <code>FLUSHALL</code> brings writes back and deletes every cart and feature flag, and the recommendations fill the memory again.',
  },
  followUps: [
    {
      q: 'Which number would have warned you days earlier?',
      a: 'The share of keys with a TTL, <code>expires</code> divided by <code>keys</code>, going down while memory sat at the limit. The rate of <code>evicted_keys</code> and the hit rate from <code>keyspace_hits</code> and <code>keyspace_misses</code> moved as well.',
    },
    {
      q: 'Could two numbered databases replace two instances?',
      a: 'No. <code>maxmemory</code> and the policy apply to the whole server, so database 0 and database 1 share one limit. Separate settings need separate processes.',
    },
    {
      q: 'maxmemory is 12 GB. How much memory should the machine have?',
      a: 'Clearly more. The limit leaves out the buffers for replicas and for the append-only file, and it does not see fragmentation or the pages copied during a snapshot. With heavy writes during a snapshot, the process can need close to double.',
    },
  ],
  lessons: ['eviction-policies', 'approximate-lru', 'expiry'],
  sources: [
    { label: 'Key eviction', href: 'https://redis.io/docs/latest/develop/reference/eviction/' },
    { label: 'EXPIRE', href: 'https://redis.io/docs/latest/commands/expire/' },
    { label: 'INFO', href: 'https://redis.io/docs/latest/commands/info/' },
  ],
};

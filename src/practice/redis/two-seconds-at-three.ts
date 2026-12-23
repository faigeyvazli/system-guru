import type { Situation } from '../types';

export const twoSecondsAtThree: Situation = {
  slug: 'two-seconds-at-three',
  title: 'At 03:00 every request to Redis times out for two seconds',
  topic: 'Stalls',
  level: 'Mid',
  minutes: 6,
  summary: 'Once a night all clients hang together, and then everything is normal again.',
  prompt: `<p>Every night at 03:00 all our services get timeouts from Redis for about two seconds. Then it is fine until the next night. The CPU is not busy, there is plenty of memory, and the network team sees nothing.</p><p>The only job at that time is a small clean-up script that sends one command. Here is what Redis recorded. What is happening?</p>`,
  evidence: [
    {
      label: 'SLOWLOG GET 1, first six fields; then the key that is due tomorrow',
      text: `$ redis-cli SLOWLOG GET 1
1) 1) (integer) 341
   2) (integer) 1797908402
   3) (integer) 2314067
   4) 1) "DEL"
      2) "views:2026-12-20"
   5) "10.0.3.9:51422"
   6) "cleanup"

$ redis-cli ZCARD views:2026-12-21
(integer) 14203377`,
    },
  ],
  hint: 'The third field is in microseconds. What did Redis have to do in that time, and who could run a command meanwhile?',
  covers: [
    'Redis runs commands on one thread, so one long command makes every client wait',
    '<code>DEL</code> took 2.3 seconds: it frees a sorted set of about 14 million members, one by one',
    'The waiting <code>GET</code>s are not in the slow log, which counts only the time a command runs',
    'Fix: <code>UNLINK</code>, which removes the name at once and frees the memory on another thread',
    'For good: smaller keys, since reading such a key in one go also stops everyone',
  ],
  answer: `<p>Redis runs commands on one thread, one after another. The slow log shows a <code>DEL</code> that took 2,314,067 microseconds, so 2.3 seconds. For that time nobody else was served.</p><p>The command is short, but the key is not. It is a sorted set with one entry per visitor, about 14 million a day. <code>DEL</code> frees every member before it replies. The <code>GET</code>s that timed out are not in the slow log, because it counts only the time a command runs, not the time it waits.</p><p>The fix for tonight is one word: <code>UNLINK</code> instead of <code>DEL</code>. It takes the key out of the keyspace at once, and a background thread frees the memory. I can also set <code>lazyfree-lazy-user-del</code> to <code>yes</code>, and then every <code>DEL</code> works like that. The memory comes back a little later, which is fine here.</p><p>But I would not keep a key of this size. Reading all of it in one command would block in the same way. I would split each day over many keys, for example by a hash of the visitor id. If we only need the number of visitors, a <em>HyperLogLog</em> gives it within about 1%, in 12 KB.</p>`,
  proof: {
    intro: 'Remove the key without the pause, and look for others like it.',
    code: `# deletes the data, like DEL, but frees it on a background thread
redis-cli UNLINK views:2026-12-21

# or make every DEL behave like this (default: no)
redis-cli CONFIG SET lazyfree-lazy-user-del yes

# other big keys; uses SCAN, and -i pauses between batches
redis-cli --bigkeys -i 0.1

# anything over 10 ms is recorded by default
redis-cli SLOWLOG GET 10`,
  },
  weak: {
    says: '"I would run the clean-up at 05:00, when fewer people are online."',
    why: 'The pause moves to another hour and grows with the number of visitors. Everyone who is online at 05:00 still waits.',
  },
  followUps: [
    {
      q: 'What if we set a TTL on the key and drop the script?',
      a: 'By default the pause would come back at the moment the key expires. <code>lazyfree-lazy-expire</code> is <code>no</code>, so the main thread frees an expired key itself. Set it to <code>yes</code> first.',
    },
    {
      q: 'Another night the slow log is empty, but the clients still hang. What now?',
      a: 'Look for stalls that are not commands. Starting a snapshot forks the process on the main thread; <code>latest_fork_usec</code> in <code>INFO stats</code> shows how long that took. The latency monitor records such events once you set a threshold.',
    },
    {
      q: 'Someone runs KEYS * to look for big keys. Good idea?',
      a: 'No. <code>KEYS</code> reads every key name in one command, so it causes the same kind of pause. <code>SCAN</code> does it in small steps, and other clients run in between.',
    },
  ],
  lessons: ['big-keys', 'slow-commands', 'event-loop'],
  sources: [
    { label: 'UNLINK', href: 'https://redis.io/docs/latest/commands/unlink/' },
    { label: 'SLOWLOG GET', href: 'https://redis.io/docs/latest/commands/slowlog-get/' },
    {
      label: 'Diagnosing latency issues',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/',
    },
  ],
};

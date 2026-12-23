import type { Situation } from '../types';

export const sessionsThatStay: Situation = {
  slug: 'sessions-that-stay',
  title: 'Sessions should end after 30 minutes, and some are weeks old',
  topic: 'Sessions',
  level: 'Mid',
  minutes: 6,
  summary: 'The login code sets a time limit, yet users stay logged in and memory keeps growing.',
  prompt: `<p>We keep user sessions in Redis. A session should end after 30 minutes without activity. The security team found sessions that are three weeks old and still work, and the memory of this Redis grows every day.</p><p>The developer showed me the login code, and it does set 30 minutes. What is going wrong, and how do you clean up?</p>`,
  evidence: [
    {
      label: 'Commands for one session, then two checks',
      text: `09:00:00  SET session:9f2c {"user":812} EX 1800
09:00:04  GET session:9f2c
09:00:04  SET session:9f2c {"user":812,"cart":[31]}

$ redis-cli TTL session:9f2c
(integer) -1

$ redis-cli INFO keyspace        # some fields left out
db0:keys=4180233,expires=61204,avg_ttl=902118`,
    },
  ],
  hint: 'Compare the two <code>SET</code> commands, then look up what a TTL of -1 means.',
  covers: [
    'A plain <code>SET</code> replaces the value and removes the deadline of the key',
    '<code>TTL</code> answers -1: the key exists and has no deadline',
    'It is not one session: only 61,204 of 4,180,233 keys have a deadline',
    'Fix: send <code>EX 1800</code> on every write, and renew the deadline on every request',
    'Give the old keys a deadline too; the code fix does not reach sessions nobody uses',
  ],
  answer: `<p>The login code is right, and the next write undoes it. A plain <code>SET</code> replaces the whole key, and that includes its <em>time to live</em>, or TTL. Four seconds after login the app saves the cart into the session with a <code>SET</code> that has no <code>EX</code>. From then on <code>TTL</code> answers -1, which means the key has no deadline.</p><p><code>INFO keyspace</code> shows how common this is. Of 4.18 million keys, about 61,000 have a deadline. The other 4.12 million stay until someone deletes them.</p><p>We want 30 minutes without activity, so every write should carry <code>EX 1800</code>, and a request that only reads should renew the deadline with <code>GETEX</code> or <code>EXPIRE</code>. <code>KEEPTTL</code> would keep the old deadline, which gives 30 minutes from login instead. I would put this in one function, so nobody writes a session by hand.</p><p>After that is live, I would walk the keys with <code>SCAN</code> and set a deadline only where there is none. Users who are active get a new one with their next request. The cost is that people who relied on staying logged in must log in again, so I would tell support first.</p>`,
  proof: {
    intro: 'Write with a deadline, renew it on reads, then give the old sessions one.',
    code: `redis-cli SET session:9f2c '{"user":812,"cart":[31]}' EX 1800
redis-cli GETEX session:9f2c EX 1800     # read and renew in one command
redis-cli TTL session:9f2c               # (integer) 1800

# only after the fixed code is live: idle users will be logged out.
# NX sets a deadline only where there is none; the random part
# spreads the deletes over half an hour
redis-cli --scan --pattern 'session:*' \\
  | awk '{ print "EXPIRE", $0, 1800 + int(rand() * 1800), "NX" }' \\
  | redis-cli --pipe`,
  },
  weak: {
    says: '"I would run a nightly job that deletes old sessions."',
    why: 'It hides the fault and leaves sessions valid for up to a day. The value also does not say when it was last used, so the job cannot know which ones are old.',
  },
  followUps: [
    {
      q: 'Which other commands remove a deadline, and which keep it?',
      a: 'Commands that replace the value remove it, such as <code>SET</code> and <code>GETSET</code>. Commands that change it in place keep it, such as <code>INCR</code>, <code>HSET</code> or <code>LPUSH</code>. A session stored as a hash would keep its deadline when one field changes.',
    },
    {
      q: 'Would setting maxmemory with an eviction policy solve it?',
      a: 'It would cap the memory, but not end a session on time. With a <code>volatile</code> policy it would even remove the 61,204 correct sessions first, because those policies only look at keys with a deadline.',
    },
    {
      q: 'After the clean-up, is the memory free at the exact second of the deadline?',
      a: 'No. An expired key is removed when a client touches it, or when a timer job finds it, ten times a second by default. No client can read it after its deadline, but its memory may come back a little later.',
    },
  ],
  lessons: ['expiry', 'eviction-policies'],
  sources: [
    { label: 'SET', href: 'https://redis.io/docs/latest/commands/set/' },
    { label: 'EXPIRE', href: 'https://redis.io/docs/latest/commands/expire/' },
    { label: 'GETEX', href: 'https://redis.io/docs/latest/commands/getex/' },
  ],
};

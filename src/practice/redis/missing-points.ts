import type { Situation } from '../types';

export const missingPoints: Situation = {
  slug: 'missing-points',
  title: 'A customer earned 120 points, and they are gone',
  topic: 'Concurrency',
  level: 'Mid',
  minutes: 5,
  summary: 'Two changes to one balance both succeeded, and only one of them can be seen.',
  prompt: `<p>We keep loyalty points in Redis, one key per customer. Customer 812 had 500 points, earned 120 with an order, and spent 50 in the app at almost the same moment. The balance should be 570. It says 450.</p><p>The developer says, "Redis runs one command at a time, so there cannot be a race." Here is the log. What do you say?</p>`,
  evidence: [
    {
      label: 'Commands on points:812, from both web servers',
      text: `10:15:02.101  web-1  GET points:812        -> "500"
10:15:02.103  web-2  GET points:812        -> "500"
10:15:02.108  web-1  SET points:812 620    -> OK     (earned 120)
10:15:02.110  web-2  SET points:812 450    -> OK     (spent 50)`,
    },
  ],
  hint: 'What does web-2 know about the balance at the moment it sends its <code>SET</code>?',
  covers: [
    'Each command is atomic, but the read, the calculation and the write are three steps',
    'Both servers read 500, and the second <code>SET</code> overwrote the first: a lost update',
    'Fix: let Redis do the sum, with <code>INCRBY</code> and <code>DECRBY</code>',
    'Spending needs a check as well, so the check and the write go into one script',
    '<code>WATCH</code> also works: the write is refused if the key changed, and the app tries again',
  ],
  answer: `<p>It is true that Redis runs one command at a time. But this code does its work in three steps: read, calculate in the app, write. Other commands can run between them. Both servers read 500. The first wrote 620. The second still believed in 500 and wrote 450. This is a <em>lost update</em>, and neither server got an error.</p><p>The fix is to send the change instead of the result. <code>INCRBY points:812 120</code> and <code>DECRBY points:812 50</code> give 570 in either order, because Redis reads and writes inside one command.</p><p>Spending has a rule: the balance must not go below zero. A plain <code>DECRBY</code> does not check that. I would use a short Lua script that reads the balance, compares it and subtracts. Redis runs a script from start to end with no other command in between.</p><p>For logic that must stay in the app there is <code>WATCH</code>: if the key changes before <code>EXEC</code>, nothing is written, and the app starts over. That is fine when conflicts are rare.</p><p>Points are close to money, so I would also record every change in the database. Then we can correct customer 812, and find the others.</p>`,
  proof: {
    intro: 'Send the change, not the result. Check and subtract in one script.',
    code: `redis-cli SET points:812 500
redis-cli INCRBY points:812 120        # (integer) 620

# returns the new balance, or -1 when there are too few points
redis-cli EVAL "
  local balance = tonumber(redis.call('GET', KEYS[1]) or '0')
  local cost = tonumber(ARGV[1])
  if balance < cost then return -1 end
  return redis.call('DECRBY', KEYS[1], cost)
" 1 points:812 50                      # (integer) 570`,
  },
  weak: {
    says: '"I would put the <code>SET</code> into <code>MULTI</code> and <code>EXEC</code>."',
    why: 'The transaction writes 450 just the same, because the app calculated it from an old read. A transaction alone does not notice that the key has changed; that takes <code>WATCH</code>.',
  },
  followUps: [
    {
      q: 'The app sends INCRBY, and the connection times out. Can it send it again?',
      a: 'Not safely. The first one may have run, and then the points are added twice. Give each change an id, and let one script check the id, store it and add the points.',
    },
    {
      q: 'Can one command compare and write?',
      a: 'Since Redis 8.4, yes: <code>SET points:812 450 IFEQ 500</code> writes only if the value is still 500. Otherwise it answers nil, and the app reads again. Before that, use <code>WATCH</code> or a script.',
    },
    {
      q: 'Why not take a lock around the three steps?',
      a: 'It can work, but it costs extra round trips, and the lock can expire while its owner is slow. One atomic command has no such state, so I would use a lock only when the work cannot run inside Redis.',
    },
  ],
  lessons: ['watch', 'scripts-functions', 'multi-exec'],
  sources: [
    { label: 'Redis transactions', href: 'https://redis.io/docs/latest/develop/using-commands/transactions/' },
    { label: 'INCRBY', href: 'https://redis.io/docs/latest/commands/incrby/' },
    { label: 'SET (IFEQ)', href: 'https://redis.io/docs/latest/commands/set/' },
  ],
};

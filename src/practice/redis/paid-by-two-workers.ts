import type { Situation } from '../types';

export const paidByTwoWorkers: Situation = {
  slug: 'paid-by-two-workers',
  title: 'The payout job has a lock, and suppliers were paid twice',
  topic: 'Locks',
  level: 'Senior',
  minutes: 7,
  summary: 'Three workers, one lock in Redis, and an hour of phone calls with suppliers.',
  prompt: `<p>Every night one worker pays our suppliers, skipping those already marked as paid. Three workers try to start the job, and a lock in Redis should let only one in. Last night 38 suppliers were paid twice.</p><p>The job usually takes 20 seconds, and last night the bank was slow. Every worker logged that it had the lock. Can you show me where the lock failed, and how you would make this safe?</p>`,
  evidence: [
    {
      label: 'Lock commands with their replies, from the three workers',
      text: `02:00:00  worker-1  SET lock:payout 1 NX PX 30000   -> OK
02:00:31  worker-2  SET lock:payout 1 NX PX 30000   -> OK
02:00:43  worker-1  done; DEL lock:payout           -> (integer) 1
02:00:44  worker-3  SET lock:payout 1 NX PX 30000   -> OK
02:01:10  worker-2  done; DEL lock:payout           -> (integer) 1`,
    },
  ],
  hint: 'For each <code>DEL</code>, ask whose lock it removed. There are two separate faults.',
  covers: [
    'The lock lasts 30 seconds and worker-1 needed 43, so worker-2 got it while worker-1 still worked',
    'Worker-1 then deleted the lock of worker-2, and that let worker-3 in',
    'Release only your own lock: a unique value per worker, checked and deleted in one step',
    'A longer or renewed TTL makes the overlap rarer, not impossible',
    'The real protection is where the money moves: one payout per supplier and day, enforced there',
  ],
  answer: `<p>There are two faults. First, the lock expires after 30 seconds, and last night worker-1 needed 43. At 02:00:31 the key was gone, worker-2 got the lock, and both were paying.</p><p>Second, the release. All workers store the same value, 1, and delete the key without looking. At 02:00:43 worker-1 deleted a lock that belonged to worker-2. One second later worker-3 got in.</p><p>The second fault is easy to fix. Each worker stores its own random value, and deletes the key only if that value is still there. Check and delete must be one step, in a script, or with <code>DELEX</code> since Redis 8.4.</p><p>For the first, I would use a longer time and renew it while the job runs. But a worker can stop for a minute, wake up, and go on paying before it learns that its lock is gone. No timeout rules that out.</p><p>So the lock only avoids useless work. The safeguard is a table with a unique key on supplier and date: claim the row, then call the bank with the same id as an <em>idempotency key</em>, so that a repeated call does not pay again. The price is some checking by hand when a claimed row never got its result.</p>`,
  proof: {
    intro: 'Release and renew only your own lock, and let the database refuse a second payout.',
    code: `redis-cli SET lock:payout w1-7f3a NX PX 60000

# release: delete only if the value is still mine
redis-cli EVAL "
  if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
  end
  return 0
" 1 lock:payout w1-7f3a
# Redis 8.4 and later: DELEX lock:payout IFEQ w1-7f3a

# renew every 20 seconds; a reply of 0 means: stop working
redis-cli EVAL "
  if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('PEXPIRE', KEYS[1], ARGV[2])
  end
  return 0
" 1 lock:payout w1-7f3a 60000

# in PostgreSQL: PRIMARY KEY (supplier_id, payout_date), and
# INSERT ... ON CONFLICT DO NOTHING before the call to the bank`,
  },
  weak: {
    says: '"I would set the lock to 10 minutes."',
    why: 'It makes the overlap less likely, and after a crash nobody pays for 10 minutes. A job that takes 11 minutes, or a worker that stops for a while, brings the same fault back.',
  },
  followUps: [
    {
      q: 'What is a fencing token?',
      a: 'A number that grows with every grant of the lock. The worker sends it with each write, and the storage refuses a number lower than one it has seen. It works only if the storage can check it, and a bank usually cannot.',
    },
    {
      q: 'Would Redlock, with five Redis servers, have helped?',
      a: 'Not here. It protects against losing one Redis server. The lock still has a time limit, and a job that runs past it overlaps with the next worker in the same way.',
    },
    {
      q: 'Do you need Redis for this at all?',
      a: 'For one job per night, probably not. The table with the unique key already decides who pays. With a PostgreSQL advisory lock held by the worker, the lock is released when its session ends, so there is no time to guess.',
    },
  ],
  lessons: ['distributed-locks', 'scripts-functions', 'sentinel-failover'],
  sources: [
    {
      label: 'Distributed locks with Redis',
      href: 'https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/',
    },
    { label: 'DELEX', href: 'https://redis.io/docs/latest/commands/delex/' },
    {
      label: 'Martin Kleppmann: how to do distributed locking',
      href: 'https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html',
    },
  ],
};

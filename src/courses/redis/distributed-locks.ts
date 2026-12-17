import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: at the back, Redis nodes n1 to n5, one tile each, holding the lock key lock:report (its label is the
 * holder's value). Steps 1 to 6 use n1 only; step 7 makes n2 n1's replica; steps 8 and 9 use all five as independent
 * primaries (Redlock). In front, the storage the lock protects, with the writes that reach it (labelled with their
 * fencing token in step 6). Worker A stands far left, worker B far right. Values and tokens are examples.
 */

const STORE_X = 0;
const STORE_Y = 3;

const workerA = (focus = false): Block => pillar('cA', -3.2, -1.9, 'worker A', { kind: R.client, h: 1.3, focus });
const workerB = (focus = false): Block => pillar('cB', 4.6, -1.9, 'worker B', { kind: R.client, h: 1.3, focus });
const workers = (focus: ('A' | 'B')[] = []) => [workerA(focus.includes('A')), workerB(focus.includes('B'))];

/** The lock key on node n (1..5). */
const lock = (n: number, label: string, kind: Block['kind'] = R.ttl, focus = false): Block =>
  tup(`lock${n}`, n, kind, label, { focus });
/** A write that reached storage (tile 1: A's, tile 2: B's). */
const write = (who: 'A' | 'B', label: string, kind: Block['kind'] = R.file, focus = false): Block =>
  tup(`w${who}`, who === 'A' ? 1 : 2, kind, label, { y0: STORE_Y, x0: STORE_X, focus });

const to = (who: 'A' | 'B', id: string, kind: Link['kind'] = 'points'): Link => ({
  id: `${who}-${id}`,
  from: `c${who}`,
  to: id,
  kind,
});

const cmd = (who: string, text: string, reply: string, state: InspectorRow['state'], pill: string) =>
  row([who, text, reply], state, pill);

export const lesson: Lesson = {
  slug: 'distributed-locks',
  module: 'atomic',
  title: 'A lock that expires on its own',
  summary:
    'Watch two workers share a lock that is one Redis key with a deadline, then see a paused worker lose it without knowing, a failover hand it out twice, and what fencing tokens and Redlock do about it. This is SET NX PX and its limits.',
  minutes: 12,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['A key with a deadline', 'Running logic next to the data'],
  scene: {
    floors: [
      {
        x: 0,
        y: 0,
        cols: 5,
        rows: 1,
        label: 'lock key · node',
        colLabels: ['n1', 'n2', 'n3', 'n4', 'n5'],
      },
      { x: STORE_X, y: STORE_Y, cols: 2, rows: 1, numbers: false, label: 'storage' },
    ],
    legend: legend(['client', 'worker'], ['ttl', 'lock key'], ['file', 'write'], ['gone', 'expired or refused']),
    inspector: {
      title: 'Commands and replies',
      hint: 'replies as <code>redis-cli</code> prints them; tokens and timings are examples',
      columns: ['who', 'command', 'reply'],
    },
    steps: [
      {
        title: 'A lock is one key',
        body: `<p>Workers A and B must not build the same nightly report at once. A <em>lock</em> here is a key whose existence means "taken". A sends <code>SET lock:report tokA NX PX 30000</code>. <code>NX</code> sets the key only if it does not exist yet, and <code>PX 30000</code> gives it a time to live of 30,000 ms.</p>
<p>The key did not exist, so Redis replies <code>OK</code>. A holds the lock for at most 30 seconds.</p>`,
        code: `redis-cli SET lock:report tokA NX PX 30000
# OK
redis-cli PTTL lock:report
# for example: (integer) 29874`,
        blocks: [...workers(['A']), lock(1, 'tokA', R.ttl, true)],
        links: [to('A', 'lock1')],
        rows: [cmd('A', 'SET lock:report tokA NX PX 30000', 'OK', 'expiring', 'holds lock')],
      },
      {
        title: 'The second SET gets nil',
        body: `<p>B sends the same command with its own value: <code>SET lock:report tokB NX PX 30000</code>. The key exists, so <code>NX</code> makes Redis skip the write and reply <code>(nil)</code>. B does not have the lock.</p>
<p>One command both checks and sets, so two workers can never both see "free" and both take it. B waits and tries again. The Redis docs suggest a random delay before each retry, so that workers do not keep colliding.</p>`,
        code: `redis-cli SET lock:report tokB NX PX 30000
# (nil)
redis-cli GET lock:report
# "tokA"`,
        blocks: [...workers(['B']), lock(1, 'tokA')],
        rows: [
          cmd('A', 'SET lock:report tokA NX PX 30000', 'OK', 'expiring', 'holds lock'),
          cmd('B', 'SET lock:report tokB NX PX 30000', '(nil)', 'warning', 'refused'),
        ],
      },
      {
        title: 'A paused holder loses it',
        body: `<p>The time to live is what frees a lock when its holder crashes and never deletes the key. But it also frees the lock when the holder is only slow. Here A's process stops for 40 seconds, for example in a long garbage-collection pause.</p>
<p>After 30 seconds the key expires. B's next <code>SET ... NX</code> succeeds, and B now holds the lock with <code>tokB</code>. A is still paused and, when it resumes, has no way to know any of this happened.</p>`,
        code: `# 30 seconds later
redis-cli PTTL lock:report
# (integer) -2   the key is gone
redis-cli SET lock:report tokB NX PX 30000
# OK`,
        blocks: [...workers(['B']), lock(1, 'tokB', R.ttl, true)],
        links: [to('B', 'lock1')],
        rows: [
          cmd('A', 'paused for 40 s', '—', 'neutral', 'paused'),
          cmd('—', 'lock:report expires', '—', 'dead', 'expired'),
          cmd('B', 'SET lock:report tokB NX PX 30000', 'OK', 'expiring', 'holds lock'),
        ],
      },
      {
        title: 'Both workers write',
        body: `<p>A resumes and carries on where it stopped: it writes its report to storage. B, which really holds the lock, writes its report too. Two workers have now written at the same time, which is exactly what the lock was meant to prevent.</p>
<p>A cannot fix this by checking the lock just before writing. The pause can strike right after the check, and the write then lands late anyway. The lock alone cannot protect the storage.</p>`,
        code: `# what A would see if it checked; the pause can still hit after this line
redis-cli GET lock:report
# "tokB"`,
        blocks: [...workers(['A', 'B']), lock(1, 'tokB'), write('A', 'A', R.file, true), write('B', 'B', R.file, true)],
        links: [to('A', 'wA')],
        rows: [
          cmd('A', 'write report', 'accepted', 'warning', 'no lock'),
          cmd('B', 'write report', 'accepted', 'chunk', 'holds lock'),
        ],
      },
      {
        title: 'Delete only your own lock',
        body: `<p>A finishes and releases the lock. A plain <code>DEL lock:report</code> would delete B's lock, and a third worker could then take it. So each worker stores a value that is unique to it and deletes the key only if the value is still its own.</p>
<p>The check and the delete must run as one step, in a script, or in Redis 8.4 and later with <code>DELEX ... IFEQ</code>. A's release returns 0, and B keeps its lock.</p>`,
        code: `redis-cli EVAL "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end" 1 lock:report tokA
# (integer) 0
# Redis 8.4 and later, the same check in one command:
redis-cli DELEX lock:report IFEQ tokA
# (integer) 0`,
        ask: {
          kind: 'choose',
          prompt:
            'A finishes its report and releases the lock with a plain <code>DEL lock:report</code>. What does that delete?',
          options: [
            "B's lock, so B no longer holds it",
            'Nothing: Redis checks that A owns the key',
            "Nothing: A's lock has already expired",
          ],
          answer: 0,
          explain:
            "<code>DEL</code> removes the key whatever its value, and the key now holds B's <code>tokB</code>; only a release that first checks the value is safe.",
        },
        blocks: [...workers(['A']), lock(1, 'tokB', R.ttl, true), write('A', 'A'), write('B', 'B')],
        links: [to('A', 'lock1', 'sees')],
        rows: [
          cmd('A', 'release if value = tokA', '(integer) 0', 'neutral', 'not A’s'),
          cmd('B', 'GET lock:report', '"tokB"', 'expiring', 'holds lock'),
        ],
      },
      {
        title: 'A number that only grows',
        body: `<p>The fix is on the storage side. Each time the lock is granted, the worker also gets a <em>fencing token</em>, a number that only grows: A got 33, B got 34. Every write carries its token, and storage refuses a token lower than one it has already seen.</p>
<p>A's late write with 33 arrives after B's 34, so storage refuses it. One script takes the lock and the next number together, so tokens follow the order of the grants.</p>`,
        code: `redis-cli EVAL "if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) then return redis.call('INCR', KEYS[2]) end return nil" 2 lock:report fence:report tokB 30000
# (integer) 34
# storage: accept a write only if its token is the highest seen so far`,
        ask: {
          kind: 'pick',
          prompt:
            "From now on each grant of the lock also hands out a number that only grows: A got 33, B got 34, and every write carries its number. B's write reaches storage first. Click the write storage should refuse.",
          answer: 'wA',
          explain:
            "A's 33 is lower than the 34 storage has already seen, so storage knows A's grant is the older one and refuses its late write.",
        },
        blocks: [
          ...workers(['A', 'B']),
          lock(1, 'tokB'),
          write('A', '33', R.gone, true),
          write('B', '34', R.file, true),
        ],
        links: [to('A', 'wA')],
        rows: [
          cmd('B', 'lock + INCR fence:report', '(integer) 34', 'live', 'token 34'),
          cmd('B', 'write report, token 34', 'accepted', 'chunk', 'stored'),
          cmd('A', 'write report, token 33', 'refused: 33 < 34', 'dead', 'refused'),
        ],
      },
      {
        title: 'Failover can grant it twice',
        body: `<p>One Redis node is a single point of failure, so add a replica? Redis copies writes to replicas <em>asynchronously</em>: the primary replies first and sends the write on afterwards. Here n2 is n1's replica.</p>
<p>A takes the lock on n1. n1 crashes before the key reaches n2, and n2 is promoted to primary. The key is not there, so B's <code>SET ... NX</code> succeeds. Both workers hold the lock. The Redis docs give this exact case.</p>`,
        code: `redis-cli -p 6379 SET lock:report tokA NX PX 30000   # n1, the primary
# OK
# n1 crashes before its replica copies the key; n2 (port 6380) is promoted
redis-cli -p 6380 SET lock:report tokB NX PX 30000
# OK`,
        blocks: [...workers(['A', 'B']), lock(1, 'tokA', R.gone, true), lock(2, 'tokB', R.ttl, true)],
        links: [to('B', 'lock2')],
        rows: [
          cmd('A', 'SET … NX PX on n1', 'OK', 'expiring', 'holds lock'),
          cmd('—', 'n1 crashes, n2 promoted', '—', 'dead', 'lost key'),
          cmd('B', 'SET … NX PX on n2', 'OK', 'warning', 'holds it too'),
        ],
      },
      {
        title: 'Redlock asks a majority',
        body: `<p>The Redis docs propose <em>Redlock</em>: five independent primaries with no replication between them. A sets the same key and value on all five, with a short timeout per node, and holds the lock only if at least 3 say <code>OK</code> within the lock's time to live.</p>
<p>The time left is the time to live minus the time those calls took. If A gets fewer than 3, it releases the lock on every node and retries after a random delay.</p>`,
        code: `for port in 7001 7002 7003 7004 7005; do
  redis-cli -p $port SET lock:report tokA NX PX 30000
done
# for example: OK, no reply in time, OK, OK, no reply
# 3 of 5: A holds the lock`,
        blocks: [
          ...workers(['A']),
          lock(1, 'tokA', R.ttl, true),
          lock(2, '—', R.gone),
          lock(3, 'tokA', R.ttl, true),
          lock(4, 'tokA', R.ttl, true),
          lock(5, '—', R.gone),
        ],
        rows: [
          cmd('A', 'SET on n1, n3, n4', 'OK', 'expiring', '3 of 5'),
          cmd('A', 'SET on n2', 'too slow', 'dead', 'timed out'),
          cmd('A', 'SET on n5', 'no reply', 'dead', 'down'),
        ],
      },
      {
        title: 'Where the promise ends',
        body: `<p>Martin Kleppmann's 2016 article "How to do distributed locking" argues that Redlock is not safe when the lock protects correctness. It depends on timing, such as clocks that do not jump and pauses shorter than the lock, and it cannot hand out fencing tokens. For locks that only save duplicate work, he says one Redis node is enough.</p>
<p>antirez, Redis's creator, replied and disputed parts of this. The Redis page now advises fencing tokens, and warns that expiry follows the wall clock.</p>`,
        code: `redis-cli TIME
# the server's wall clock, which expiry follows, for example:
# 1) "1765880000"
# 2) "123456"`,
        blocks: [
          ...workers(['A']),
          lock(1, 'tokA'),
          lock(2, '—', R.gone),
          lock(3, 'tokA'),
          lock(4, 'tokA'),
          lock(5, '—', R.gone),
          write('A', '33', R.gone, true),
          write('B', '34', R.file, true),
        ],
        rows: [
          cmd('—', 'saves duplicate work', 'one node, SET NX PX', 'live', 'efficiency'),
          cmd('—', 'protects correctness', 'fencing tokens at the storage', 'warning', 'correctness'),
        ],
      },
    ],
  },
  takeaways: [
    'SET key value NX PX ms takes a lock in one command: it writes only if the key is missing, and the time to live frees the lock if the holder dies.',
    'Give each holder a unique value and release with a check (a script, or DELEX key IFEQ value from Redis 8.4), never with a plain DEL.',
    'A holder that pauses longer than the time to live loses the lock without knowing; only a fencing token checked by the storage stops its late writes.',
    'Replication is asynchronous, so a failover can grant the same lock twice; Redlock asks a majority of five independent primaries instead.',
    'Kleppmann argues Redlock is not safe for correctness because it relies on timing and has no fencing tokens; antirez disputes this, and the Redis page now advises fencing tokens.',
  ],
  further: [
    {
      label: 'Distributed locks with Redis',
      href: 'https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/',
    },
    { label: 'SET (NX, PX)', href: 'https://redis.io/docs/latest/commands/set/' },
    {
      label: 'Martin Kleppmann: How to do distributed locking (2016)',
      href: 'https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html',
    },
    { label: 'antirez: Is Redlock safe?', href: 'http://antirez.com/news/101' },
  ],
};

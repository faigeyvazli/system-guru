import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: two floors. At the back, three Sentinel processes S1–S3 stand on the first row (each on its own machine);
 * the flat block in front of each one is what it has concluded: SD (subjectively down), OD (objectively down), its
 * vote, or "lead" for the elected leader. In front, the Redis servers redis-a, redis-b and redis-c (blocks a, b, c),
 * coloured by role: primary, replica, or down. The app stands left of the Sentinels.
 */

const RY = 4;
type Srv = 'a' | 'b' | 'c';
type Role = 'primary' | 'replica' | 'down';
const TILE: Record<Srv, number> = { a: 1, b: 2, c: 3 };
const KIND = { primary: R.server, replica: R.replica, down: R.gone } as const;

const servers = (roles: Record<Srv, Role>, focus: Srv[] = []): Block[] =>
  (['a', 'b', 'c'] as const).map((s) => tup(s, TILE[s], KIND[roles[s]], s, { y0: RY, focus: focus.includes(s) }));

const sentinel = (n: 1 | 2 | 3, focus = false): Block =>
  pillar(`s${n}`, n - 1 + 0.22, 0.22, `S${n}`, { kind: R.helper, h: 1.1, focus });
const sentinels = (focus: (1 | 2 | 3)[] = []) => ([1, 2, 3] as const).map((n) => sentinel(n, focus.includes(n)));

const app = (focus = false) => pillar('app', -1.5, 0.1, 'app', { kind: R.client, h: 1.3, focus });

/** What Sentinel n has concluded, on the tile in front of it: a down verdict or a vote. */
const verdict = (n: 1 | 2 | 3, label: string, focus = false): Block =>
  tup(`m${n}`, n, R.later, label, { y0: 1, focus });
const vote = (n: 1 | 2 | 3, label: string, focus = false): Block => ({
  ...tup(`m${n}`, n, R.value, label, { y0: 1, focus }),
  h: 0.08,
});

const who = (name: string, role: string, note: string, state: InspectorRow['state'], label?: string) =>
  row([name, role, note], state, label);

const START = { a: 'primary', b: 'replica', c: 'replica' } as const;
const CRASHED = { a: 'down', b: 'replica', c: 'replica' } as const;
const AFTER = { a: 'down', b: 'primary', c: 'replica' } as const;

export const lesson: Lesson = {
  slug: 'sentinel-failover',
  module: 'replication',
  title: 'Who promotes a new primary',
  summary:
    'Watch three Sentinel processes notice that a primary is gone, agree on it, elect one of themselves to act, and promote the replica with the most data, while clients ask them where to connect. This is Redis Sentinel: quorum, leader election and failover.',
  minutes: 11,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['How a replica catches up', 'A replica can miss the last writes'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 3, rows: 2, numbers: false, label: 'sentinels' },
      { x: 0, y: RY, cols: 3, rows: 1, numbers: false, label: 'redis' },
    ],
    legend: legend(
      ['helper', 'Sentinel'],
      ['later', 'verdict'],
      ['value', 'vote'],
      ['server', 'primary'],
      ['replica', 'replica'],
      ['gone', 'down'],
    ),
    inspector: {
      title: 'What each process knows',
      hint: 'from the Sentinel log and <code>SENTINEL</code> commands; addresses and offsets are examples',
      columns: ['who', 'role', 'note'],
    },
    steps: [
      {
        title: 'Three Sentinels watch the primary',
        body: `<p><em>Redis Sentinel</em> is a separate process that watches a primary and its replicas, and promotes a replica when the primary fails. Here three Sentinels, S1 to S3, run on three different machines. They watch the primary redis-a and its replicas redis-b and redis-c.</p>
<p>Each Sentinel listens on port 26379 and pings every server about once a second. Sentinels learn about the replicas by asking the primary, and find each other through a Pub/Sub channel on the servers they watch.</p>`,
        code: `# sentinel.conf on each Sentinel machine
sentinel monitor mymaster 10.0.0.1 6379 2
redis-sentinel /etc/redis/sentinel.conf`,
        blocks: [app(), ...sentinels([1, 2, 3]), ...servers(START, ['a'])],
        rows: [
          who('S1, S2, S3', 'Sentinel', 'watching mymaster', 'chunk', 'ok'),
          who('redis-a', 'primary', '10.0.0.1:6379', 'live', 'primary'),
          who('redis-b', 'replica', '10.0.0.2:6379', 'frozen', 'replica'),
          who('redis-c', 'replica', '10.0.0.3:6379', 'frozen', 'replica'),
        ],
      },
      {
        title: 'The quorum is two',
        body: `<p>The last number in <code>sentinel monitor</code>, 2 here, is the <em>quorum</em>: how many Sentinels must agree that the primary is unreachable before anyone acts. One Sentinel with a bad network link cannot start a failover on its own.</p>
<p><code>SENTINEL CKQUORUM</code> checks that enough Sentinels are reachable for both steps that follow: reaching the quorum, and the majority vote that a failover needs. The Redis docs suggest running it from your monitoring.</p>`,
        code: `redis-cli -p 26379 SENTINEL CKQUORUM mymaster
# OK 3 usable Sentinels. Quorum and failover authorization can be reached`,
        blocks: [app(), ...sentinels([1, 2, 3]), ...servers(START)],
        rows: [
          who('quorum', '2', 'Sentinels that must agree it is down', 'chunk', 'detect'),
          who('majority', '2 of 3', 'votes needed to run a failover', 'chunk', 'act'),
          who('redis-a', 'primary', 'reachable', 'live', 'primary'),
        ],
      },
      {
        title: 'Clients ask where the primary is',
        body: `<p>Clients do not hard-code the primary's address. A client library that supports Sentinel first asks any Sentinel where the primary of <code>mymaster</code> is, then connects there. Each Sentinel answers from what it knows now.</p>
<p>Right now the answer is redis-a at <code>10.0.0.1:6379</code>. When a failover happens, the answer changes, and clients that ask again find the new primary. That is how a failover reaches the application without anyone editing its configuration.</p>`,
        code: `redis-cli -p 26379 SENTINEL get-master-addr-by-name mymaster
# 1) "10.0.0.1"
# 2) "6379"`,
        blocks: [app(true), ...sentinels([1]), ...servers(START, ['a'])],
        rows: [
          who('app', 'client', 'asks S1 for mymaster', 'neutral', 'asking'),
          who('S1', 'Sentinel', 'answers 10.0.0.1:6379', 'chunk', 'ok'),
          who('redis-a', 'primary', 'clients connect here', 'live', 'primary'),
        ],
      },
      {
        title: 'One Sentinel stops hearing it',
        body: `<p>redis-a's machine loses power. A Sentinel that gets no valid reply to its pings for <code>down-after-milliseconds</code>, 30 seconds by default, marks the server <em>subjectively down</em> (SDOWN): down in the eyes of this one Sentinel.</p>
<p>S2 reaches that point first. On its own, SDOWN changes nothing: it could just as well be S2's own network that failed. The docs' tutorial uses 5 seconds: a lower value fails over sooner, but risks false alarms.</p>`,
        code: `# sentinel.conf
sentinel down-after-milliseconds mymaster 30000
# S2's log:
# +sdown master mymaster 10.0.0.1 6379`,
        blocks: [app(), ...sentinels([2]), verdict(2, 'SD', true), ...servers(CRASHED, ['a'])],
        rows: [
          who('S2', 'Sentinel', 'redis-a: no reply for 30 s', 'warning', 'sdown'),
          who('S1, S3', 'Sentinel', 'still waiting', 'chunk', 'ok'),
          who('redis-a', 'primary', 'not answering', 'dead', 'down'),
        ],
      },
      {
        title: 'Enough agree: ODOWN',
        body: `<p>S2 asks the other Sentinels whether they also see redis-a as down, with <code>SENTINEL is-master-down-by-addr</code>. S1 and S3 agree. Three Sentinels now agree, which meets the quorum of 2, so S2 marks redis-a <em>objectively down</em> (ODOWN): down by agreement, not by one opinion.</p>
<p>This agreement is a count of recent answers, not a formal vote. It only decides that something is wrong. Who may fix it is decided next, by a stricter rule.</p>`,
        code: `# S2's log:
# +odown master mymaster 10.0.0.1 6379 #quorum 3/2
redis-cli -p 26379 SENTINEL master mymaster | grep -A1 flags
# flags
# s_down,o_down,master,...`,
        blocks: [
          app(),
          ...sentinels([2]),
          verdict(1, 'SD'),
          verdict(2, 'OD', true),
          verdict(3, 'SD'),
          ...servers(CRASHED),
        ],
        rows: [
          who('S2', 'Sentinel', '3 agree, quorum is 2', 'warning', 'odown'),
          who('S1, S3', 'Sentinel', 'also see it down', 'warning', 'sdown'),
          who('redis-a', 'primary', 'objectively down', 'dead', 'down'),
        ],
      },
      {
        title: 'A majority elects a leader',
        body: `<p>Only one Sentinel should run the failover, so S2 asks the others to elect it <em>leader</em> for this attempt. It needs votes from a majority of all Sentinels, here 2 of 3, and at least the quorum. S2 votes for itself; S1 and S3 vote for it too.</p>
<p>The majority rule is why you need at least three Sentinels on separate machines. A Sentinel cut off with a minority can never collect enough votes, so no failover starts on the small side of a network split.</p>`,
        code: `# S2's log:
# +try-failover master mymaster 10.0.0.1 6379
# +elected-leader master mymaster 10.0.0.1 6379`,
        blocks: [
          app(),
          ...sentinels([2]),
          vote(1, 'S2', true),
          vote(2, 'S2', true),
          vote(3, 'S2', true),
          ...servers(CRASHED),
        ],
        rows: [
          who('S2', 'Sentinel', '3 votes of 3, needs 2', 'live', 'leader'),
          who('S1', 'Sentinel', 'voted for S2', 'chunk', 'voted'),
          who('S3', 'Sentinel', 'voted for S2', 'chunk', 'voted'),
        ],
      },
      {
        title: 'The best replica is chosen',
        body: `<p>S2 now picks a replica. It skips any replica cut off from the primary for too long, then sorts the rest: lowest <em>replica priority</em> first (<code>replica-priority</code>, 100 by default, and 0 means never promote), then the largest replication offset, so the one with the most data, then the smaller run ID.</p>
<p>Both replicas have priority 100. redis-b has applied a little more of the old primary's stream than redis-c, so S2 chooses redis-b.</p>`,
        code: `redis-cli -h 10.0.0.2 INFO replication | grep -E '^(slave_priority|slave_repl_offset)'
# slave_priority:100
# slave_repl_offset:5320        (for example; redis-c: 5268)`,
        ask: {
          kind: 'choose',
          prompt:
            'Both replicas have <code>replica-priority</code> 100. redis-b has replication offset 5320 and redis-c has 5268. Which one does S2 promote?',
          options: [
            'redis-c, with the smaller offset',
            'redis-b, with the larger offset',
            'The one with the smaller run ID',
          ],
          answer: 1,
          explain:
            "With equal priority, Sentinel prefers the larger offset, the replica that applied more of the old primary's stream; the run ID only breaks a tie in offsets.",
        },
        blocks: [app(), ...sentinels([2]), vote(2, 'lead'), ...servers(CRASHED, ['b'])],
        rows: [
          who('redis-b', 'replica', 'priority 100, offset 5320', 'live', 'chosen'),
          who('redis-c', 'replica', 'priority 100, offset 5268', 'frozen', 'replica'),
          who('redis-a', 'primary', 'down', 'dead', 'down'),
        ],
      },
      {
        title: 'REPLICAOF NO ONE promotes it',
        body: `<p>S2 sends <code>REPLICAOF NO ONE</code> to redis-b, which stops copying and becomes a primary with a new replication ID. Then S2 tells redis-c to copy from redis-b. redis-b still remembers the old ID, so redis-c can catch up with a partial resync instead of a full copy.</p>
<p>Once S2 sees redis-b report itself as primary, the failover counts as done, and every Sentinel publishes the new address with a <code>+switch-master</code> event.</p>`,
        code: `# S2 sends REPLICAOF NO ONE to 10.0.0.2, then REPLICAOF 10.0.0.2 6379 to 10.0.0.3
redis-cli -h 10.0.0.2 ROLE
# 1) "master"
# 2) (integer) 5320
# 3) ...
# Sentinel log: +switch-master mymaster 10.0.0.1 6379 10.0.0.2 6379`,
        blocks: [app(), ...sentinels([2]), vote(2, 'lead'), ...servers(AFTER, ['b', 'c'])],
        rows: [
          who('redis-b', 'primary', 'promoted, new replication ID', 'live', 'primary'),
          who('redis-c', 'replica', 'now copies redis-b', 'frozen', 'replica'),
          who('redis-a', 'primary', 'still down', 'dead', 'down'),
        ],
      },
      {
        title: 'Clients follow, the old primary rejoins',
        body: `<p>Clients that ask a Sentinel now get redis-b's address, and writes go there. When redis-a comes back, the Sentinels see that it still calls itself a primary, and they turn it into a replica of redis-b.</p>
<p>redis-a then copies redis-b's data and discards its own. Any write it took that never reached redis-b is gone: the loss from asynchronous replication in the previous lesson. Sentinel picks a new primary fast, but it cannot bring back writes that no replica received.</p>`,
        code: `redis-cli -p 26379 SENTINEL get-master-addr-by-name mymaster
# 1) "10.0.0.2"
# 2) "6379"
# Sentinel log when redis-a returns: +convert-to-slave slave 10.0.0.1:6379 ...`,
        ask: {
          kind: 'choose',
          prompt:
            "redis-a's machine comes back, and redis-a still calls itself a primary. What do the Sentinels do with it?",
          options: ['Make it the primary again', 'Leave it as a second primary', 'Turn it into a replica of redis-b'],
          answer: 2,
          explain:
            'Sentinel now lists redis-a as a replica of redis-b, so when it reports the primary role it gets <code>REPLICAOF</code> and copies redis-b, dropping writes redis-b never got.',
        },
        blocks: [app(true), ...sentinels([1]), ...servers({ a: 'replica', b: 'primary', c: 'replica' }, ['a'])],
        rows: [
          who('app', 'client', 'S1 answers 10.0.0.2:6379', 'neutral', 'moved'),
          who('redis-b', 'primary', 'takes the writes', 'live', 'primary'),
          who('redis-a', 'replica', 'back, copies redis-b', 'frozen', 'replica'),
          who('redis-c', 'replica', 'copies redis-b', 'frozen', 'replica'),
        ],
      },
    ],
  },
  takeaways: [
    'Sentinel is a separate process that watches a primary and its replicas; run at least three, on machines that fail independently.',
    'One Sentinel without replies for down-after-milliseconds (30 s by default) marks the primary SDOWN; when the quorum of Sentinels agrees, it becomes ODOWN.',
    'The quorum only detects the failure. To act, one Sentinel must be elected leader by a majority of all Sentinels, so a minority side of a split never fails over.',
    'The leader promotes the replica with the lowest replica-priority, then the largest replication offset, then the smaller run ID, using REPLICAOF NO ONE, and points the other replicas at it.',
    'Clients ask a Sentinel for the current primary (SENTINEL get-master-addr-by-name); a returning old primary becomes a replica and loses writes no replica received.',
  ],
  further: [
    {
      label: 'High availability with Redis Sentinel',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/',
    },
    { label: 'sentinel.conf', href: 'https://github.com/redis/redis/blob/unstable/sentinel.conf' },
    { label: 'src/sentinel.c', href: 'https://github.com/redis/redis/blob/unstable/src/sentinel.c' },
  ],
};

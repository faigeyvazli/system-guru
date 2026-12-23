import type { Situation } from '../types';

export const staleRead: Situation = {
  slug: 'stale-read',
  title: 'A user saves, reloads and sees the old data',
  topic: 'Replication',
  level: 'Senior',
  minutes: 6,
  summary: 'After reads moved to a replica, users sometimes lose sight of their own changes.',
  prompt: `<p>Last month we sent all reads to a streaming replica to take load off the primary. Since then, users sometimes change their address, get "Saved", reload the page and see the old one. A few seconds later it is right.</p><p>What is happening, and what are your options?</p>`,
  evidence: [
    {
      label: 'pg_stat_replication on the primary, at a busy moment',
      text: ` application_name | state     | sync_state | write_lag    | flush_lag    | replay_lag
------------------+-----------+------------+--------------+--------------+-------------
 replica1         | streaming | async      | 00:00:00.002 | 00:00:00.004 | 00:00:02.310`,
    },
  ],
  hint: 'The WAL arrives within milliseconds. Which of the three lag columns decides what a query on the replica sees?',
  covers: [
    'Streaming replication is asynchronous by default: <code>COMMIT</code> does not wait for the replica',
    'The replica has received the change but not replayed it, so queries there do not see it yet',
    'This is a read-your-own-writes problem; most reads can be 2 seconds old without harm',
    'Practical fix: after a write, send that user to the primary for a while, or until the replica has caught up',
    '<code>synchronous_commit = remote_apply</code> also solves it, but every such commit waits for the replica',
  ],
  answer: `<p>Replication is <em>asynchronous</em> by default. The primary confirms the commit as soon as its own WAL is safe, and the replica applies the change later. Here the WAL arrives in 4 ms, but replay is 2.3 seconds behind, and a query on the replica sees only what has been replayed. The reload got there first.</p><p>Nothing is lost, so I would not move every read back. I would fix the reads where it matters: people looking at what they just changed. The simple version sends a user's reads to the primary for a few seconds after a write. The exact version stores the WAL position of the commit in the session, and uses the replica only once it has replayed past it.</p><p>The database can do it too. With a synchronous standby and <code>synchronous_commit = remote_apply</code>, a commit waits until the change is visible there. It can be set per transaction, but each of those commits now waits for replay, and if the only synchronous standby is down they wait until it returns.</p><p>I would also ask why replay takes 2 seconds: often a long query on the replica, or one large write.</p>`,
  proof: {
    intro: 'Compare WAL positions: take one after the write, and ask the replica whether it has passed it.',
    code: `-- on the primary, right after COMMIT; keep the result in the user's session
SELECT pg_current_wal_lsn();            -- 3A/7F20C1D8

-- on the replica, before reading for that user
SELECT pg_last_wal_replay_lsn() >= '3A/7F20C1D8'::pg_lsn AS caught_up;`,
  },
  weak: {
    says: '"I would wait a second before reloading," or "I would make replication synchronous."',
    why: 'A fixed delay fails whenever lag is longer than the delay. Synchronous replication by itself waits until the replica has stored the WAL, not until queries there can see it; that takes <code>remote_apply</code>.',
  },
  followUps: [
    {
      q: 'Lag jumps to 30 seconds at the same time every day. Where do you look?',
      a: 'A report on the replica. Replay that conflicts with a running query waits up to <code>max_standby_streaming_delay</code>, 30 seconds by default, before it cancels the query.',
    },
    {
      q: 'The primary dies while the replica is behind. What do you lose?',
      a: 'Commits whose WAL had not reached the replica. WAL that arrived but was not replayed is applied before promotion finishes, so flush lag matters here, not replay lag.',
    },
    {
      q: 'Does PostgreSQL offer a way to wait on the replica itself?',
      a: 'PostgreSQL 19 adds a <code>WAIT</code> command that waits on a standby for a WAL position. Before that, the application polls <code>pg_last_wal_replay_lsn()</code>.',
    },
  ],
  lessons: ['streaming-replication', 'wal'],
  sources: [
    { label: 'Streaming replication', href: 'https://www.postgresql.org/docs/current/warm-standby.html' },
    {
      label: 'synchronous_commit',
      href: 'https://www.postgresql.org/docs/current/runtime-config-wal.html#GUC-SYNCHRONOUS-COMMIT',
    },
    { label: 'WAIT', href: 'https://www.postgresql.org/docs/current/sql-wait.html' },
  ],
};

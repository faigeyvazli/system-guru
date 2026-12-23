import type { Situation } from '../types';

export const deleteWithoutWhere: Situation = {
  slug: 'delete-without-where',
  title: 'Someone ran DELETE without WHERE',
  topic: 'Recovery',
  level: 'Senior',
  minutes: 7,
  summary: 'A whole table is gone and committed, and the site is still taking orders.',
  prompt: `<p>At 14:32 someone ran <code>DELETE FROM customer_addresses</code> on production, without a <code>WHERE</code>. It is committed. It is now 14:40, and customers are still ordering.</p><p>We have the setup below. Walk me through the next hour.</p>`,
  evidence: [
    {
      label: 'What you have',
      text: `Base backup      every night at 02:00, on separate storage
WAL archiving    on, archive_timeout = 60s, no gaps
Replica          streaming, replay lag under 1 second
pg_dump          last Sunday`,
    },
  ],
  hint: 'You need the table as it was at 14:31, and the rest of the database as it is now.',
  covers: [
    'The replica does not help: it replayed the <code>DELETE</code> within a second',
    'Do not restore over production, which would lose every order since 14:32',
    'Restore the 02:00 base backup to a second server and replay WAL to just before the <code>DELETE</code>',
    'Copy the one table back, and keep addresses added after 14:32',
    'Afterwards: fewer people with write access, and restore drills on a schedule',
  ],
  answer: `<p>First I would stop the damage from spreading: tell the team, pause jobs that react to missing addresses, and write down the exact time from the logs. The replica is no use, because it repeated the <code>DELETE</code> within a second. Restoring production itself would throw away every order since 14:32.</p><p>So I would do a <em>point-in-time recovery</em> on a separate server. I restore last night's base backup, let it replay the archived WAL, and stop just before the <code>DELETE</code> committed. With WAL archived at least every 60 seconds, that point is in the archive. Replaying 12 hours of WAL takes most of the time, so I would start it at once and do the rest meanwhile.</p><p>When it pauses at the target, I check the row count there, dump only <code>customer_addresses</code>, and load it into a side table in production. Then I insert the rows that are missing, keeping any address customers have entered since.</p><p>Afterwards I would talk about access, not about the person: read-only by default, and a restore drill we run regularly, so we know how long it takes.</p>`,
  proof: {
    intro: 'Settings on the recovery server, then the merge on production.',
    code: `-- postgresql.conf on the recovery server, plus an empty recovery.signal file
-- restore_command = 'cp /archive/%f %p'
-- recovery_target_time = '2026-12-23 14:31:55+00'
-- recovery_target_action = 'pause'

-- on production, once the rows are loaded into restored_addresses
INSERT INTO customer_addresses
SELECT * FROM restored_addresses
ON CONFLICT (id) DO NOTHING;`,
  },
  weak: {
    says: '"We have a replica, so we switch to it," or "I would restore last night\'s backup."',
    why: "A replica protects against losing a server, not against a wrong statement, which it copies faithfully. Last night's backup alone loses every change since 02:00.",
  },
  followUps: [
    {
      q: 'What if the DELETE had not been committed yet?',
      a: '<code>ROLLBACK</code>, and nothing happened. That is why I open <code>BEGIN</code> before any manual change and check the row count before <code>COMMIT</code>.',
    },
    {
      q: 'You only know the time to the minute. How do you find the exact point?',
      a: 'Read the archived WAL with <code>pg_waldump</code>, find the transaction with the mass delete, and recover to its position with <code>recovery_target_lsn</code> or <code>recovery_target_xid</code>, with <code>recovery_target_inclusive = off</code>.',
    },
    {
      q: 'Which setup would have made this quicker?',
      a: 'A second replica that stays behind on purpose, with <code>recovery_min_apply_delay</code> set to an hour or so. You pause its replay before it reaches the <code>DELETE</code> and copy the table from there.',
    },
  ],
  lessons: ['backups-pitr', 'streaming-replication', 'roles-and-rls'],
  sources: [
    { label: 'Point-in-time recovery', href: 'https://www.postgresql.org/docs/current/continuous-archiving.html' },
    {
      label: 'Recovery target settings',
      href: 'https://www.postgresql.org/docs/current/runtime-config-wal.html#RUNTIME-CONFIG-WAL-RECOVERY-TARGET',
    },
    {
      label: 'recovery_min_apply_delay',
      href: 'https://www.postgresql.org/docs/current/runtime-config-replication.html#GUC-RECOVERY-MIN-APPLY-DELAY',
    },
  ],
};

import type { Situation } from '../types';

export const killedAtTwo: Situation = {
  slug: 'killed-at-two',
  title: 'Linux kills Redis at night, with 22 GB still free at midnight',
  topic: 'Persistence',
  level: 'Senior',
  minutes: 7,
  summary: 'The data fits in memory with plenty of room, and twice this week the process was killed.',
  prompt: `<p>Our Redis holds 40 GB on a machine with 64 GB. Other processes use 2 GB, so 22 GB are free. Twice this week the Linux kernel killed Redis shortly after two in the morning because the machine was out of memory.</p><p>The number of keys is the same as last month. This is what we collected. Where did 22 GB go within minutes?</p>`,
  evidence: [
    {
      label: 'crontab, Redis log and kernel log (shortened)',
      text: `0 2,14 * * *  redis-cli BGSAVE
0 2 * * *     price-import     # new: writes 30 of 34 million keys, 10 min

21 Dec 14:00:01.114 * Background saving started by pid 3988
21 Dec 14:08:12.870 * Fork CoW for RDB: current 1904 MB, peak 1904 MB, ...

22 Dec 02:00:01.120 * Background saving started by pid 4120
22 Dec 02:06:41  kernel: Out of memory: Killed process 2217 (redis-server)`,
    },
  ],
  hint: 'Both runs save the same data. What do clients do during the second one, and what does "CoW" stand for?',
  covers: [
    '<code>BGSAVE</code> forks a child that shares the memory pages of Redis at first',
    'Each page Redis changes during the save is copied: copy-on-write',
    'At 14:00 that cost 1.9 GB; at 02:00 the import rewrites most keys while the child is saving',
    'Now: do not run the import and a snapshot at the same time',
    'For good: write only changed prices, and leave memory for the copies or use smaller instances',
  ],
  answer: `<p><code>BGSAVE</code> calls <em>fork</em>, which starts a child process that writes the data to disk. The child does not get its own 40 GB. Both processes share the same memory pages, and the kernel copies a page only when Redis changes it. That is <em>copy-on-write</em>.</p><p>So the cost depends on what is written during the save. In the afternoon few keys change, and the log reports 1.9 GB of copies. At night the price import starts in the same minute and rewrites 30 of 34 million keys, so it touches most pages. In the worst case all 40 GB exist twice. Our 22 free GB were gone in under seven minutes.</p><p>Tonight I would move the snapshot to 04:00, when the import is done. But an append-only file rewrite, or a new replica that needs a full copy, also forks, so that alone is not safe.</p><p>For good, I would make the import write only prices that changed. Then I would size for the worst case: up to double the data on a write-heavy server. Or I would split it into four instances of 10 GB that save one after another, so only about 10 GB can be copied at a time. That needs less memory, but more work to operate.</p>`,
  proof: {
    intro: 'Read what the copies cost, and keep the two jobs apart.',
    code: `# copies during the last save, in bytes, and how long the save took
redis-cli INFO persistence | grep -E 'rdb_last_(cow_size|bgsave_time_sec)'

# while a save runs: the copies so far
redis-cli INFO persistence | grep -E 'rdb_bgsave_in_progress|current_cow_size'

# save points and AOF rewrites fork as well: are they on?
redis-cli CONFIG GET save
redis-cli CONFIG GET 'auto-aof-rewrite-*'

# crontab: the import first, the snapshot two hours later
# 0 2 * * *     price-import
# 0 4,14 * * *  redis-cli BGSAVE`,
  },
  weak: {
    says: '"I would set <code>vm.overcommit_memory = 1</code>," or "I would set <code>maxmemory</code> to 40 GB."',
    why: 'The first is recommended, but it only lets the fork start when memory is short; it adds none. <code>maxmemory</code> limits the data Redis allocates, and pages copied by the kernel are not counted there.',
  },
  followUps: [
    {
      q: 'Why not turn snapshots off?',
      a: 'It depends on what the data is worth. If all of it can be rebuilt, turn them off. If not, a replica can take the snapshots, but its first full copy still makes the primary fork, unless nothing is written at that time.',
    },
    {
      q: 'Would swap have saved us?',
      a: 'It would probably have kept the process alive, and the Redis docs recommend having it. But a Redis that reads its data from swap is very slow. I would treat swap as an alarm that leaves time to react, not as memory.',
    },
    {
      q: 'The fork itself: do clients notice it?',
      a: 'Yes, for a moment. The main thread copies the page table, and nobody is served meanwhile. For 40 GB that table is about 80 MB. <code>latest_fork_usec</code> in <code>INFO stats</code> shows how long it took.',
    },
  ],
  lessons: ['rdb-snapshots', 'aof-rewrite', 'replication'],
  sources: [
    {
      label: 'Redis persistence',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/',
    },
    {
      label: 'Redis administration: memory',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/admin/',
    },
    { label: 'INFO (persistence)', href: 'https://redis.io/docs/latest/commands/info/' },
  ],
};

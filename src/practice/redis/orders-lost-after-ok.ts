import type { Situation } from '../types';

export const ordersLostAfterOk: Situation = {
  slug: 'orders-lost-after-ok',
  title: 'Redis answered OK for 70 seconds, and those orders do not exist',
  topic: 'Failover',
  level: 'Senior',
  minutes: 7,
  summary: 'No server crashed, the failover worked as planned, and 840 confirmed writes are missing.',
  prompt: `<p>We run a Redis primary, two replicas and three Sentinels, spread over three racks. Yesterday the network of rack A was cut off for a minute. A new primary took over within seconds, as it should.</p><p>But an app server in rack A wrote about 12 orders a second the whole time, and Redis answered <code>OK</code> to each. Those 840 orders are nowhere now. How is that possible?</p>`,
  evidence: [
    {
      label: 'Sentinel log in rack B, with the network events (redis-a is 10.0.0.1)',
      text: `14:20:00  rack A loses its link to racks B and C
14:20:05  +sdown master mymaster 10.0.0.1 6379
14:20:05  +odown master mymaster 10.0.0.1 6379 #quorum 2/2
14:20:06  +switch-master mymaster 10.0.0.1 6379 10.0.0.2 6379
14:21:00  the link of rack A is back
14:21:10  +convert-to-slave slave 10.0.0.1:6379 10.0.0.1 6379
          @ mymaster 10.0.0.2 6379

app server in rack A:  14:20:00 to 14:21:10, 840 x SET, all "OK"`,
    },
  ],
  hint: 'Between 14:20:06 and 14:21:10, how many servers believed that they were the primary?',
  covers: [
    'redis-a never stopped, so for about a minute there were two primaries',
    'Replication is asynchronous: redis-a says <code>OK</code> without a copy on any replica',
    'When the link returned, redis-a became a replica, copied redis-b and dropped its own data',
    'Fix: <code>min-replicas-to-write 1</code>, so that an isolated primary soon refuses writes',
    'That bounds the loss to about 10 seconds; orders also need a home in a real database',
  ],
  answer: `<p>There were two primaries. When rack A was cut off, redis-a kept running, and the app server next to it could still reach it. The two Sentinels outside agreed that it was gone and promoted redis-b at 14:20:06. That is correct for everyone outside the rack.</p><p>Inside, redis-a did not know. Redis replicates <em>asynchronously</em>: the primary answers <code>OK</code> first and sends the write to its replicas afterwards. Here it could send nothing. When the link came back, Sentinel turned redis-a into a replica of redis-b. A replica takes over the data of its primary and drops its own, so 70 seconds of orders went with it.</p><p>I would set <code>min-replicas-to-write</code> to 1 and <code>min-replicas-max-lag</code> to 10. A primary that has heard from no replica for 10 seconds then refuses writes. At 12 orders a second we would lose about 120 instead of 840, and the app would see an error for the rest. The price: if both replicas are down, the healthy primary refuses writes too.</p><p>It limits the loss and does not remove it. An order should be committed to our database first, with Redis as a fast copy. The missing ones must come from the app log or the payment provider.</p>`,
  proof: {
    intro: 'Make an isolated primary refuse writes. Set it on all three servers, since any of them can be primary.',
    code: `for host in 10.0.0.1 10.0.0.2 10.0.0.3; do
  redis-cli -h $host CONFIG SET min-replicas-to-write 1
  redis-cli -h $host CONFIG SET min-replicas-max-lag 10
  redis-cli -h $host CONFIG REWRITE      # keep it after a restart
done

# what the app gets on an isolated primary after about 10 seconds:
# (error) NOREPLICAS Not enough good replicas to write.

# for a single important write: how many replicas have it?
printf 'SET order:90233 paid\\nWAIT 1 100\\n' | redis-cli -h 10.0.0.2`,
  },
  weak: {
    says: '"I would lower <code>down-after-milliseconds</code>, so the failover is faster."',
    why: 'The failover took six seconds and was not the problem. The orders were lost because the old primary went on accepting writes after it, and a faster failover makes that time longer.',
  },
  followUps: [
    {
      q: 'Would WAIT 1 100 after each order have prevented it?',
      a: 'It would have shown it. On the isolated primary <code>WAIT</code> returns 0, so the app knows the order has no copy. The write is not undone, though, and the app must decide what to tell the customer. Even a 1 is not a full guarantee.',
    },
    {
      q: 'The app asks Sentinel for the primary. Why did that not help?',
      a: 'It asks when it connects, and its connection to redis-a never broke. The Sentinel in rack A was cut off as well, so it would still have named redis-a.',
    },
    {
      q: 'Does Redis Cluster have the same problem?',
      a: 'Yes, but for a shorter time. A primary that cannot reach most of the other primaries stops accepting writes after <code>cluster-node-timeout</code>, 15 seconds by default. What it accepted before that can be lost.',
    },
  ],
  lessons: ['sentinel-failover', 'replica-lag', 'replication'],
  sources: [
    {
      label: 'Sentinel: basic setup with three boxes',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/#example-2-basic-setup-with-three-boxes',
    },
    {
      label: 'Redis replication',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/replication/',
    },
    { label: 'WAIT', href: 'https://redis.io/docs/latest/commands/wait/' },
  ],
};

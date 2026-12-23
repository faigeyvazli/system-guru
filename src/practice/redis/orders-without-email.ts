import type { Situation } from '../types';

export const ordersWithoutEmail: Situation = {
  slug: 'orders-without-email',
  title: 'Three customers never got their confirmation email',
  topic: 'Messaging',
  level: 'Mid',
  minutes: 5,
  summary: 'The shop announced every order, the mailer logged no error, and three emails were never sent.',
  prompt: `<p>When an order is placed, our shop runs <code>PUBLISH orders &lt;id&gt;</code>. A mailer service subscribes to that channel and sends the confirmation email. Yesterday three customers called because they got none.</p><p>The mailer has no errors, and it never saw those orders. The shop says it published all of them. Who is right?</p>`,
  evidence: [
    {
      label: 'Shop log (with the reply to PUBLISH) and mailer log',
      text: `14:00:03  shop    PUBLISH orders 90211   -> (integer) 1
14:00:05  mailer  stopping, new version
14:00:09  shop    PUBLISH orders 90212   -> (integer) 0
14:00:21  shop    PUBLISH orders 90213   -> (integer) 0
14:00:38  shop    PUBLISH orders 90214   -> (integer) 0
14:00:47  mailer  subscribed to orders
14:00:52  shop    PUBLISH orders 90215   -> (integer) 1`,
    },
  ],
  hint: 'Look up what the number that <code>PUBLISH</code> returns counts.',
  covers: [
    'Both are right: the shop published, and nobody was subscribed at that moment',
    '<code>PUBLISH</code> returns the number of clients that got the message, and it was 0 three times',
    'Pub/Sub stores nothing, so a subscriber that is away misses the message for good',
    'Fix: a stream with a consumer group, acknowledged after the email is sent',
    'Then a message can arrive twice, so sending must be safe to repeat',
  ],
  answer: `<p>Both are right. <em>Pub/Sub</em> hands a message to the clients that are subscribed at that moment, and then forgets it. <code>PUBLISH</code> returns how many clients got it. For orders 90212, 90213 and 90214 the answer was 0. The mailer was being replaced from 14:00:05 to 14:00:47, so for 42 seconds nobody listened.</p><p>First I would send the three emails, and compare orders with sent emails for earlier deploys, because this happens every time.</p><p>For good, I would use a <em>stream</em>: a key that keeps its entries until we trim them. The shop runs <code>XADD</code>. The mailer reads through a <em>consumer group</em>, which remembers what was delivered and what was confirmed. The mailer sends <code>XACK</code> only after the email is out. After a restart it goes on where the group stopped, and entries that a crashed mailer left open can be claimed with <code>XAUTOCLAIM</code>.</p><p>The price is that an email can be sent twice, if the mailer dies between sending and <code>XACK</code>. So I would record the order id once its email is sent, and skip it next time. The stream also needs a length limit and an alert when unread entries pile up.</p>`,
  proof: {
    intro: 'The same order through a stream: it waits until the mailer is back.',
    code: `# once: a group that starts at the beginning of the stream
redis-cli XGROUP CREATE orders:stream mailer 0 MKSTREAM

# the shop, instead of PUBLISH; keep about 100,000 entries
redis-cli XADD orders:stream MAXLEN '~' 100000 '*' order 90212

# the mailer, after its restart
redis-cli XREADGROUP GROUP mailer m1 COUNT 10 BLOCK 5000 \\
  STREAMS orders:stream '>'
# after the email is sent, with the ID from the reply:
# XACK orders:stream mailer <id>

# delivered and not acknowledged yet
redis-cli XPENDING orders:stream mailer`,
  },
  weak: {
    says: '"I would run two mailers, so one is always subscribed."',
    why: 'Every subscriber gets every message, so each customer would get two emails. A lost connection or a crash of both would still lose orders, and nothing would show it.',
  },
  followUps: [
    {
      q: 'When is Pub/Sub the right choice?',
      a: 'When a missed message does no harm because a newer one follows, as with live prices on a screen or a "typing" notice. It is simple, and it leaves nothing behind to clean up.',
    },
    {
      q: 'Can a stream lose orders too?',
      a: 'Yes. It is a key like any other. With the append-only file and <code>everysec</code>, a power cut can take about the last second, and a failover can lose writes that no replica had. Orders are in the database, so a job can compare the two and add what is missing.',
    },
    {
      q: 'Would one mailer that reconnects quickly be enough?',
      a: 'No. The window gets shorter, but it stays. A network fault or a full output buffer also ends the connection, and what is published until the next <code>SUBSCRIBE</code> is lost.',
    },
  ],
  lessons: ['pubsub-vs-streams', 'what-a-crash-costs'],
  sources: [
    { label: 'Redis Pub/Sub', href: 'https://redis.io/docs/latest/develop/pubsub/' },
    { label: 'Redis Streams', href: 'https://redis.io/docs/latest/develop/data-types/streams/' },
    { label: 'PUBLISH', href: 'https://redis.io/docs/latest/commands/publish/' },
  ],
};

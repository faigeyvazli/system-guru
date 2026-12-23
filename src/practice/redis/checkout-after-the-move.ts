import type { Situation } from '../types';

export const checkoutAfterTheMove: Situation = {
  slug: 'checkout-after-the-move',
  title: 'We moved to Redis Cluster, and only checkout is broken',
  topic: 'Cluster',
  level: 'Mid',
  minutes: 6,
  summary: 'Carts can be read and changed, all nodes are healthy, and no order goes through.',
  prompt: `<p>Last night we moved from one Redis server to a cluster with three primaries. Customers can open their cart and add items. When they press "Buy", it fails for almost everyone.</p><p>Checkout runs a script that reads the cart and creates the order in one step. It has worked for two years. What is wrong, and how do you fix it?</p>`,
  evidence: [
    {
      label: 'The failing call, and two questions to the cluster',
      text: `$ redis-cli -c -p 7000 EVAL "..." 2 cart:4411 order:90233
(error) CROSSSLOT Keys in request don't hash to the same slot

$ redis-cli -p 7000 CLUSTER KEYSLOT cart:4411
(integer) 7518
$ redis-cli -p 7000 CLUSTER KEYSLOT order:90233
(integer) 15647`,
    },
  ],
  hint: 'Opening a cart uses one key. How many does checkout use?',
  covers: [
    'A cluster splits the keys into 16,384 hash slots, by a hash of the key name',
    'One command, script or transaction may only use keys of one slot, even if one node holds both',
    'The cart is in slot 7518 and the order in 15647, so the script is refused before it runs',
    'Fix: a hash tag, such as <code>{user:4411}:cart</code>, so that only the braces are hashed',
    'New names mean moving the existing carts, and one tag for everything would undo the cluster',
  ],
  answer: `<p>A cluster divides all keys into 16,384 <em>hash slots</em>. The slot comes from a hash of the key name, and each node owns some slots. A command, a script or a transaction may only touch keys of one slot. The cart is in slot 7518 and the order in slot 15647, so the node refuses the script. Opening a cart uses one key, so it works.</p><p>The cure is a <em>hash tag</em>. If a key name has a part in braces, only that part is hashed. I would call the keys <code>{user:4411}:cart</code> and <code>{user:4411}:order:90233</code>. Both land in slot 1508, and the script works again.</p><p>These are new names, so the carts must move. I would let the app read the new name first, fall back to the old one, and write only the new one. If checkout must work tonight, going back to the single server is the quickest way, as long as we copy the changes made since.</p><p>The trade-off is load. One tag per user spreads well. One tag for the whole shop would put every key on one node. And what users share, like the stock of an item, cannot be in every user's slot. That step needs its own command, and a way to undo it.</p>`,
  proof: {
    intro: 'Ask for the slot of the new names before you change any code.',
    code: `redis-cli -p 7000 CLUSTER KEYSLOT '{user:4411}:cart'          # 1508
redis-cli -p 7000 CLUSTER KEYSLOT '{user:4411}:order:90233'   # 1508

# both keys in one slot: the script may use them together
redis-cli -c -p 7000 EVAL "
  local cart = redis.call('GET', KEYS[1])
  if not cart then return 0 end
  redis.call('SET', KEYS[2], cart)
  redis.call('DEL', KEYS[1])
  return 1
" 2 '{user:4411}:cart' '{user:4411}:order:90233'`,
  },
  weak: {
    says: '"The client is not following redirects. I would use a cluster-aware client."',
    why: 'A redirect sends a command to the one node that owns its slot. This command needs two slots, so no node is the right one. The <code>-c</code> in the example already follows redirects.',
  },
  followUps: [
    {
      q: 'Why did no test catch this?',
      a: 'The tests ran against a plain server, which has no such rule. One node started with <code>cluster-enabled yes</code> that owns all the slots gives the same error, so I would run the tests against that.',
    },
    {
      q: 'Would it work if both slots were on the same node?',
      a: 'No. The rule is about the slot, because slots can move between nodes at any time. A script that worked today would fail after the next move.',
    },
    {
      q: 'Can you move the old carts with RENAME?',
      a: 'No. <code>RENAME</code> names two keys, so it fails with the same error when their slots differ. The app has to read the old key, write the new one with its TTL, and then delete the old one.',
    },
  ],
  lessons: ['hash-tags', 'hash-slots', 'moved-ask'],
  sources: [
    {
      label: 'Cluster specification: hash tags',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/#hash-tags',
    },
    {
      label: 'Scale with Redis Cluster',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/',
    },
    { label: 'CLUSTER KEYSLOT', href: 'https://redis.io/docs/latest/commands/cluster-keyslot/' },
  ],
};

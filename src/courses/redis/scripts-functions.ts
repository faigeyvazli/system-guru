import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: on the left, the main thread's commands in the order they run (tile 1 runs now); on the right, the data:
 * stock:42, sold:42, then server-side code: a cached script (grey, lost on restart) and a function library (saved
 * with the data). Client A stands left, client B right. Values are examples.
 */

const DATA_X = 4;

const clientA = (focus = false): Block => pillar('cA', 0.4, -1.9, 'client A', { kind: R.client, h: 1.3, focus });
const clientB = (focus = false): Block => pillar('cB', 6.8, -1.9, 'client B', { kind: R.client, h: 1.3, focus });
const clients = (focus: ('A' | 'B')[] = []) => [clientA(focus.includes('A')), clientB(focus.includes('B'))];

/** stock:42 and sold:42; `focus` names the ones that just changed. */
const data = (stock: string, sold: string, focus: ('stock' | 'sold')[] = []): Block[] => [
  tup('stock', 1, R.value, stock, { x0: DATA_X, focus: focus.includes('stock') }),
  tup('sold', 2, R.value, sold, { x0: DATA_X, focus: focus.includes('sold') }),
];
/** Server-side code: a cached script (volatile) and a function library (saved with the data). */
const cached = (focus = false): Block => tup('code', 3, R.other, 'SHA1', { x0: DATA_X, focus });
const library = (focus = false): Block => tup('lib', 4, R.file, 'shop', { x0: DATA_X, focus });

/** A command on the main thread. */
const run = (id: string, tile: number, label: string, kind: Block['kind'], focus = false): Block =>
  tup(id, tile, kind, label, { focus });
const byA = (id: string): Link => ({ id: `a-${id}`, from: id, to: 'cA', kind: 'points' });

const cmd = (who: string, text: string, reply: string, state: InspectorRow['state'], pill: string) =>
  row([who, text, reply], state, pill);

export const lesson: Lesson = {
  slug: 'scripts-functions',
  module: 'atomic',
  title: 'Running logic next to the data',
  summary:
    'Watch two clients try to buy the last item with a script that checks and writes inside Redis, then see what a slow script does to everyone else, and how functions keep the code in the database. These are Lua scripts and Redis Functions.',
  minutes: 11,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Many commands, no one in between', 'Change it only if nobody else did'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 3, rows: 1, label: 'main thread' },
      { x: DATA_X, y: 0, cols: 4, rows: 1, label: 'data and code', colLabels: ['stock', 'sold', 'script', 'func'] },
    ],
    legend: legend(
      ['client', 'client'],
      ['pending', 'waiting'],
      ['value', 'value, running'],
      ['gone', 'stopped'],
      ['other', 'cached'],
      ['file', 'saved'],
    ),
    inspector: {
      title: 'Commands and replies',
      hint: 'in the order Redis ran them; replies as <code>redis-cli</code> prints them',
      columns: ['client', 'command', 'reply'],
    },
    steps: [
      {
        title: 'A script in one file',
        body: `<p>One item 42 is left, and two clients want it. With <code>WATCH</code>, the loser has to retry. A script avoids the retry. A <em>Lua script</em> is a short program that Redis runs inside the server, next to the data; <code>redis.call()</code> runs a Redis command from it.</p>
<p>This script reads the stock and, only if it is above 0, takes one item and counts the sale. It returns 1 for a sale and 0 for none.</p>`,
        code: `redis-cli MSET stock:42 1 sold:42 0
cat > buy.lua <<'EOF'
local n = tonumber(redis.call('GET', KEYS[1]))
if n and n > 0 then
  redis.call('DECR', KEYS[1])
  redis.call('INCR', KEYS[2])
  return 1
end
return 0
EOF`,
        blocks: [...clients(), ...data('1', '0', ['stock', 'sold'])],
        rows: [],
      },
      {
        title: 'KEYS and ARGV',
        body: `<p>A script gets two lists. <code>KEYS</code> holds the key names it may touch, and <code>ARGV</code> holds every other argument. <code>EVAL</code> takes the script, then how many of the following arguments are keys. With <code>redis-cli --eval</code>, keys go before a comma and arguments after it.</p>
<p>The docs ask for every key a script touches to arrive in <code>KEYS</code>, never built from strings inside it. Redis Cluster reads them to find the node that holds the keys.</p>`,
        code: `redis-cli EVAL "return {KEYS[1], ARGV[1]}" 1 stock:42 hello
# 1) "stock:42"
# 2) "hello"
# with a file: redis-cli --eval file.lua key1 key2 , arg1 arg2`,
        blocks: [...clients(['A']), ...data('1', '0', ['stock', 'sold'])],
        rows: [cmd('A', 'EVAL "return {KEYS[1], ARGV[1]}" 1 stock:42 hello', '"stock:42", "hello"', 'live', 'ran')],
      },
      {
        title: 'The script runs to the end',
        body: `<p>A and B run <code>buy.lua</code> at almost the same moment. A's arrives first. Redis runs the whole script as one command: the <code>GET</code>, the check, the <code>DECR</code> and the <code>INCR</code>. B's script waits, as any command waits on the main thread.</p>
<p>No other command can start between A's read and A's write, just as with <code>EXEC</code>. Stock drops to 0, sold rises to 1, and A gets <code>1</code>. One round trip did the read, the check and both writes.</p>`,
        code: `# client A and client B, at the same moment
redis-cli --eval buy.lua stock:42 sold:42
# A: (integer) 1`,
        blocks: [
          ...clients(['A']),
          run('eA', 1, 'EVAL', R.value, true),
          run('eB', 2, 'EVAL', R.pending),
          ...data('0', '1', ['stock', 'sold']),
        ],
        links: [byA('eA')],
        rows: [
          cmd('A', 'buy.lua stock:42 sold:42', '(integer) 1', 'live', 'running'),
          cmd('B', 'buy.lua stock:42 sold:42', '—', 'new', 'waiting'),
        ],
      },
      {
        title: 'The second buyer gets 0',
        body: `<p>Now B's script runs. Its <code>GET</code> reads <code>"0"</code>, the check fails, and the script returns 0 without writing anything. B learns that the item is sold out.</p>
<p>Compare this with <code>WATCH</code>: there, B would have read 1, queued its writes, had <code>EXEC</code> fail, and tried again. Here the check happens inside Redis, at the moment of the write, so there is nothing to retry. Two buyers, one sale, stock 0.</p>`,
        code: `# client B
redis-cli --eval buy.lua stock:42 sold:42
# (integer) 0
redis-cli MGET stock:42 sold:42
# 1) "0"
# 2) "1"`,
        blocks: [...clients(['B']), run('eB', 1, 'EVAL', R.value, true), ...data('0', '1')],
        rows: [
          cmd('A', 'buy.lua stock:42 sold:42', '(integer) 1', 'live', 'ran'),
          cmd('B', 'buy.lua stock:42 sold:42', '(integer) 0', 'live', 'ran'),
        ],
      },
      {
        title: 'Send the hash, not the code',
        body: `<p>Sending the whole script on every call costs bandwidth. <code>SCRIPT LOAD</code> stores it and returns its SHA1 digest, 40 hex characters; <code>EVALSHA</code> then runs it by that digest.</p>
<p>The stored scripts form the <em>script cache</em>, kept in memory only. A restart, a failover to a replica or <code>SCRIPT FLUSH</code> empties it, and <code>EVALSHA</code> then answers <code>NOSCRIPT</code>. The app must load the script again; most client libraries do that for you.</p>`,
        code: `redis-cli SET stock:42 3
sha=$(redis-cli -x SCRIPT LOAD < buy.lua)
echo "$sha"   # 40 hex characters
redis-cli EVALSHA "$sha" 2 stock:42 sold:42
# (integer) 1
# after a restart, a failover or SCRIPT FLUSH, the same call answers
# (error) NOSCRIPT No matching script. Please use EVAL.`,
        blocks: [...clients(['A']), ...data('2', '2', ['stock', 'sold']), cached(true)],
        rows: [
          cmd('A', 'SCRIPT LOAD', 'the SHA1 digest', 'neutral', 'cached'),
          cmd('A', 'EVALSHA <sha1> 2 stock:42 sold:42', '(integer) 1', 'live', 'ran'),
          cmd('A', 'EVALSHA after SCRIPT FLUSH', 'NOSCRIPT', 'warning', 'if flushed'),
        ],
      },
      {
        title: 'A slow script blocks everyone',
        body: `<p>A script holds the main thread until it ends, so a slow one stops every client. Here A runs a loop that never ends, and B's <code>GET</code> waits.</p>
<p>After <em>busy-reply-threshold</em>, 5000 ms by default (named <code>lua-time-limit</code> before Redis 7.0), Redis logs a warning and starts answering other clients with a <code>BUSY</code> error. It does not stop the script, because stopping it halfway could leave half its writes behind.</p>`,
        code: `redis-cli CONFIG GET busy-reply-threshold
# 2) "5000"
redis-cli EVAL "while true do end" 0 &
sleep 6; redis-cli GET stock:42
# (error) BUSY Redis is busy running a script. You can only call SCRIPT KILL or SHUTDOWN NOSAVE.`,
        ask: {
          kind: 'choose',
          prompt:
            'A runs <code>EVAL "while true do end" 0</code>, a loop that never ends. Past <code>busy-reply-threshold</code>, 5000 ms by default, Redis reads other clients\' commands again. Six seconds in, B sends <code>GET stock:42</code>. What happens?',
          options: [
            'The loop runs on, and B gets a <code>BUSY</code> error',
            'Redis stops the loop, and B gets <code>"2"</code>',
            'B gets <code>"2"</code> between two turns of the loop',
          ],
          answer: 0,
          explain:
            'Stopping the script could leave half its writes behind, and running <code>GET</code> inside it would break its all-at-once promise, so Redis keeps the loop running and answers <code>BUSY</code>.',
        },
        blocks: [
          ...clients(['A', 'B']),
          run('loop', 1, 'EVAL', R.value, true),
          run('get', 2, 'GET', R.gone, true),
          ...data('2', '2'),
          cached(),
        ],
        links: [byA('loop')],
        rows: [
          cmd('A', 'EVAL "while true do end" 0', '—', 'live', 'running'),
          cmd('B', 'GET stock:42', 'BUSY …', 'warning', 'refused'),
        ],
      },
      {
        title: 'Kill it, or stop the server',
        body: `<p><code>SCRIPT KILL</code> stops the loop, because it has not written anything yet. A's <code>EVAL</code> ends with an error, and B's <code>GET</code> runs again.</p>
<p>A script that has already written cannot be killed: Redis answers <code>UNKILLABLE</code>, since stopping it would break the all-or-nothing promise. The only way out is then <code>SHUTDOWN NOSAVE</code>, which stops the server without saving. Every write since the last save is lost, so keep scripts short.</p>`,
        code: `redis-cli SCRIPT KILL
# OK
redis-cli GET stock:42
# "2"`,
        ask: {
          kind: 'choose',
          prompt:
            "Suppose A's endless script had run <code>SET stock:42 0</code> before its loop. What would <code>SCRIPT KILL</code> answer?",
          options: [
            '<code>OK</code>, and Redis undoes the <code>SET</code>',
            '<code>OK</code>, and the <code>SET</code> stays',
            'An <code>UNKILLABLE</code> error',
          ],
          answer: 2,
          explain:
            'Once a script has written, stopping it would break its all-or-nothing promise, so Redis refuses; only <code>SHUTDOWN NOSAVE</code> ends it then.',
        },
        blocks: [
          ...clients(['B']),
          run('loop', 1, 'EVAL', R.gone, true),
          run('get2', 2, 'GET', R.value, true),
          ...data('2', '2'),
          cached(),
        ],
        rows: [
          cmd('A', 'EVAL "while true do end" 0', 'error: script killed', 'dead', 'stopped'),
          cmd('—', 'SCRIPT KILL', 'OK', 'neutral', 'admin'),
          cmd('B', 'GET stock:42', '"2"', 'live', 'ran'),
        ],
      },
      {
        title: 'Functions live in the database',
        body: `<p>Redis 7.0 added <em>functions</em>: named code that the server keeps with the data. <code>FUNCTION LOAD</code> takes a library whose first line names its engine and itself, <code>#!lua name=shop</code>. The library registers <code>buy</code>, and any client calls it with <code>FCALL</code>.</p>
<p>Unlike cached scripts, functions are saved in RDB and AOF files and copied to replicas, so a restart keeps them. They run the same way: atomically, blocking the main thread.</p>`,
        code: `cat > shop.lua <<'EOF'
#!lua name=shop
redis.register_function('buy', function(keys, args)
  local n = tonumber(redis.call('GET', keys[1]))
  if n and n > 0 then
    redis.call('DECR', keys[1])
    redis.call('INCR', keys[2])
    return 1
  end
  return 0
end)
EOF
redis-cli -x FUNCTION LOAD REPLACE < shop.lua
# "shop"
redis-cli FCALL buy 2 stock:42 sold:42
# (integer) 1`,
        blocks: [
          ...clients(['A']),
          run('fc', 1, 'buy', R.value, true),
          ...data('1', '3', ['stock', 'sold']),
          cached(),
          library(true),
        ],
        links: [byA('fc')],
        rows: [
          cmd('A', 'FUNCTION LOAD REPLACE', '"shop"', 'chunk', 'saved'),
          cmd('A', 'FCALL buy 2 stock:42 sold:42', '(integer) 1', 'live', 'ran'),
        ],
      },
      {
        title: 'Script, function or MULTI',
        body: `<p>All three run several commands with no other command in between. <code>MULTI</code> fits when the writes do not depend on a read, or, with <code>WATCH</code>, when a retry is cheap. A script fits when they do and the app owns the code. A function fits when several apps share the logic, or it must survive a restart.</p>
<p><code>INFO memory</code> counts both kinds. Whichever you pick, the main thread is busy for as long as the code runs.</p>`,
        code: `redis-cli FUNCTION LIST
# 1) 1) "library_name"
#    2) "shop" …
redis-cli INFO memory | grep -E 'number_of_(cached_scripts|functions)'
# for example:
# number_of_cached_scripts:3
# number_of_functions:1`,
        blocks: [...clients(), ...data('1', '3'), cached(true), library(true)],
        rows: [
          cmd('—', 'MULTI / EXEC', 'writes that need no read', 'neutral', 'queue'),
          cmd('—', 'EVAL, EVALSHA', 'logic owned by the app', 'neutral', 'cached'),
          cmd('—', 'FCALL', 'logic kept in the database', 'chunk', 'saved'),
        ],
      },
    ],
  },
  takeaways: [
    'A Lua script runs inside Redis as one command: no other command starts until it ends, so a check and the writes that depend on it need no retry.',
    'Pass every key a script touches in KEYS and every other value in ARGV; EVAL takes the number of keys first.',
    'The script cache (SCRIPT LOAD, EVALSHA) lives in memory only; after a restart, a failover or SCRIPT FLUSH, EVALSHA answers NOSCRIPT and the app loads the script again.',
    'A script that runs past busy-reply-threshold (5000 ms by default) makes Redis answer BUSY; SCRIPT KILL works only if the script has not written, otherwise only SHUTDOWN NOSAVE.',
    'Functions (Redis 7.0 and later) are named, saved in RDB and AOF, and copied to replicas; call them with FCALL.',
  ],
  further: [
    { label: 'Scripting with Lua', href: 'https://redis.io/docs/latest/develop/programmability/eval-intro/' },
    { label: 'Redis functions', href: 'https://redis.io/docs/latest/develop/programmability/functions-intro/' },
    {
      label: 'Programmability: maximum execution time',
      href: 'https://redis.io/docs/latest/develop/programmability/',
    },
    {
      label: 'Transactions: scripting and transactions',
      href: 'https://redis.io/docs/latest/develop/using-commands/transactions/',
    },
  ],
};

import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: 8 of the 16,384 registers of the HyperLogLog visits:mon, labelled with their real index. The visitors
 * in this lesson were chosen so each lands in one of these 8 registers: Redis hashes a visitor with
 * MurmurHash64A (seed 0xadc83b19); the low 14 bits give the register, and the run length is the number of zero
 * bits that follow, plus one. The register numbers and runs below were computed with Redis's own code, so
 * PFADD on a real server sets the same registers. A register at 0 is drawn flat. The visitor just added stands
 * behind the floor with an arrow to its register.
 */

const REGS = [1341, 2407, 3156, 6496, 6832, 7126, 7503, 9905] as const;
type Reg = (typeof REGS)[number];
const tileOf = (r: Reg) => REGS.indexOf(r) + 1;

/** Register values after the 9 named visitors (alice, u26371, heidi, erin, judy, dave, grace, carol, ivan). */
const NAMED: Record<Reg, number> = { 1341: 6, 2407: 3, 3156: 3, 6496: 2, 6832: 2, 7126: 6, 7503: 2, 9905: 1 };
const BY: Record<Reg, string> = {
  1341: 'alice',
  2407: 'heidi',
  3156: 'erin',
  6496: 'judy',
  6832: 'dave',
  7126: 'grace',
  7503: 'carol',
  9905: 'ivan',
};
/** Register values after also adding u1 … u100000. */
const LOADED: Record<Reg, number> = { 1341: 6, 2407: 3, 3156: 3, 6496: 4, 6832: 5, 7126: 6, 7503: 3, 9905: 9 };

const registers = (values: Partial<Record<Reg, number>>, focus: Reg[] = []): Block[] =>
  REGS.map((r) => {
    const v = values[r] ?? 0;
    const b = tup(`r${r}`, tileOf(r), v ? R.value : R.marker, String(v), { focus: focus.includes(r) });
    return v ? b : { ...b, h: 0.12 };
  });

/** A visitor standing behind the floor, above its register, with an arrow to it. */
const visitor = (name: string, reg: Reg): { block: Block; link: Link } => {
  const w = Math.max(0.92, name.length / 5.9);
  return {
    block: {
      id: `v-${name}`,
      x: tileOf(reg) - 1 + (1 - w) / 2,
      y: -2,
      w,
      d: 0.72,
      h: 0.3,
      kind: R.pending,
      label: name,
      focus: true,
    },
    link: { id: `l-${name}`, from: `v-${name}`, to: `r${reg}`, kind: 'points' },
  };
};

const regRows = (values: Partial<Record<Reg, number>>, by: Partial<Record<Reg, string>> = {}, focus: Reg[] = []) =>
  REGS.map((r): InspectorRow => {
    const v = values[r] ?? 0;
    if (focus.includes(r)) return row([String(r), String(v), by[r] ?? '—'], 'new', 'changed');
    return v
      ? row([String(r), String(v), by[r] ?? '—'], 'live', 'set')
      : row([String(r), '0', '—'], 'neutral', 'empty');
  });

const alice = visitor('alice', 1341);
const other = visitor('u26371', 1341);

export const lesson: Lesson = {
  slug: 'hyperloglog',
  module: 'types',
  title: 'Counting a billion visitors in 12 KB',
  summary:
    'Watch Redis count distinct visitors without remembering them: each visitor sets one small counter out of 16,384, and the counters together give an estimate within about 1%. This is the HyperLogLog.',
  minutes: 10,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['A string is not always a string'],
  scene: {
    floors: [
      {
        x: 0,
        y: 0,
        cols: 8,
        rows: 1,
        label: '8 of 16,384 registers',
        colLabels: REGS.map(String),
      },
    ],
    legend: legend(['pending', 'visitor added'], ['value', 'register'], ['marker', 'register at 0']),
    inspector: {
      title: 'Registers of visits:mon',
      hint: '8 of 16,384, numbered as Redis numbers them; values follow <code>src/hyperloglog.c</code>',
      columns: ['register', 'value', 'set by'],
    },
    steps: [
      {
        title: 'An empty HyperLogLog',
        body: `<p>Counting distinct visitors exactly means remembering each one: a set of a billion 8-byte IDs needs at least 8 GB. A <em>HyperLogLog</em> gives up exactness to keep memory fixed. It remembers no visitor; it keeps 16,384 small counters and estimates the count from them.</p>
<p><code>PFADD</code> with no visitors creates an empty one. It is an ordinary string: 18 bytes, a 16-byte header plus two bytes that say every counter is 0.</p>`,
        code: `redis-cli PFADD visits:mon
# (integer) 1
redis-cli TYPE visits:mon
# string
redis-cli STRLEN visits:mon
# (integer) 18`,
        blocks: registers({}),
        rows: regRows({}),
      },
      {
        title: 'A hash picks a register',
        body: `<p><code>PFADD visits:mon alice</code> first turns <code>alice</code> into a 64-bit hash, a number that looks random but is always the same for the same text. Its lowest 14 bits form a number from 0 to 16,383, which picks one <em>register</em>, one of the 16,384 counters.</p>
<p>For <code>alice</code> that is register 1341. Every PFADD of <code>alice</code>, on any Redis server, lands there. PFADD answers 1 because a register changed.</p>`,
        code: `redis-cli PFADD visits:mon alice
# (integer) 1`,
        blocks: [...registers({ 1341: 6 }, [1341]), alice.block],
        links: [alice.link],
        rows: regRows({ 1341: 6 }, { 1341: 'alice' }, [1341]),
      },
      {
        title: 'The register keeps a run',
        body: `<p>The other 50 bits decide what the register stores. Redis counts the zero bits at the low end before the first 1, and adds one: the <em>run length</em>. For <code>alice</code> it is 6. A register keeps the largest run it has seen.</p>
<p>A run of 6 turns up about once in 64 random hashes, so long runs hint at many visitors. Each register is 6 bits wide, enough for any run.</p>`,
        code: `redis-cli PFCOUNT visits:mon
# (integer) 1`,
        blocks: registers({ 1341: 6 }, [1341]),
        rows: regRows({ 1341: 6 }, { 1341: 'alice' }),
      },
      {
        title: 'A smaller run changes nothing',
        body: `<p>Visitor <code>u26371</code> also hashes to register 1341, with a run of 3. The register keeps 6, so nothing changes and PFADD answers 0. Adding <code>alice</code> again answers 0 too: the same text gives the same hash.</p>
<p>So <code>PFCOUNT</code> still says 1 for two visitors. The registers record runs, not visitors, and visitors that share a register blur together: that is why the answer is an estimate, not a count.</p>`,
        code: `redis-cli PFADD visits:mon u26371
# (integer) 0
redis-cli PFADD visits:mon alice
# (integer) 0
redis-cli PFCOUNT visits:mon
# (integer) 1`,
        ask: {
          kind: 'choose',
          prompt:
            '<code>alice</code> is already counted. What does <code>PFADD visits:mon alice</code> answer the second time?',
          options: ['0, no register changes', '1, one more visit counted', '2, alice was added twice'],
          answer: 0,
          explain:
            'The same text always gives the same hash, so <code>alice</code> brings register 1341 the same run of 6 and changes nothing; PFADD answers 1 only when it creates the key or changes a register.',
        },
        blocks: [...registers({ 1341: 6 }, [1341]), other.block],
        links: [other.link],
        rows: [
          row(['1341', '6', 'alice'], 'live', 'kept'),
          row(['1341', 'run 3', 'u26371'], 'neutral', 'smaller, ignored'),
        ],
      },
      {
        title: 'Seven more visitors',
        body: `<p>Add seven more names. Each lands in its own register here, with runs from 1 to 6. <code>PFCOUNT</code> reads all 16,384 registers and combines them into one estimate: it answers 8 for the 9 visitors so far.</p>
<p>Redis caches the estimate in the header and computes it again only after a PFADD changed a register, so repeated counts are cheap.</p>`,
        code: `redis-cli PFADD visits:mon heidi erin judy dave grace carol ivan
# (integer) 1
redis-cli PFCOUNT visits:mon
# (integer) 8`,
        ask: {
          kind: 'choose',
          prompt:
            'Seven more names each land in a register of their own: 9 visitors so far. What does <code>PFCOUNT visits:mon</code> answer?',
          options: ['9, one per visitor', '7, one per new name', '8, two visitors share a register'],
          answer: 2,
          explain:
            'PFCOUNT sees only the registers, and <code>alice</code> and <code>u26371</code> landed in the same one, so only 8 registers are set and the 9 visitors look like 8.',
        },
        blocks: registers(NAMED, [2407, 3156, 6496, 6832, 7126, 7503, 9905]),
        rows: regRows(NAMED, BY, [2407, 3156, 6496, 6832, 7126, 7503, 9905]),
      },
      {
        title: 'Sparse while it is small',
        body: `<p>The string is still tiny: 42 bytes. With so few registers set, Redis uses the <em>sparse</em> encoding: it writes a run of zero registers as one short code of 1 or 2 bytes, and a set register as 1 byte. Here that is 9 runs of zeros and 8 values, 26 bytes after the 16-byte header.</p>
<p>When the string would pass <code>hll-sparse-max-bytes</code>, default 3000 bytes, Redis switches to the dense encoding.</p>`,
        code: `redis-cli STRLEN visits:mon
# (integer) 42
redis-cli CONFIG GET hll-sparse-max-bytes
# 1) "hll-sparse-max-bytes"
# 2) "3000"`,
        blocks: registers(NAMED),
        rows: regRows(NAMED, BY),
      },
      {
        title: 'Dense is always 12 KB',
        body: `<p>Add 100,000 more visitors, <code>u1</code> to <code>u100000</code>. Far more registers are set, so the HyperLogLog is now <em>dense</em>: every register is written out as 6 bits, 16,384 × 6 bits = 12,288 bytes, plus the header, 12,304 bytes.</p>
<p>That size never grows. A million or a billion more visitors only raise register values, and no register can overflow: with 50 bits left after the index, the longest possible run is 51.</p>`,
        code: `seq -f 'PFADD visits:mon u%g' 1 100000 | redis-cli > /dev/null
redis-cli STRLEN visits:mon
# (integer) 12304`,
        blocks: registers(LOADED, [6496, 6832, 7503, 9905]),
        rows: regRows(LOADED, {}, [6496, 6832, 7503, 9905]),
      },
      {
        title: 'An estimate within about 1%',
        body: `<p>There are now 100,008 distinct visitors: the 9 names and 100,000 numbered ones, one of which, <code>u26371</code>, was already counted. <code>PFCOUNT</code> answers 100,453, 0.44% too high.</p>
<p>Redis documents a <em>standard error</em> of 0.81%: most estimates land within about 1% of the truth, a few further out. In exchange the key stays at 12 KB, and <code>PFMERGE</code> can combine days by keeping the larger value of each register.</p>`,
        code: `redis-cli PFCOUNT visits:mon
# (integer) 100453`,
        blocks: registers(LOADED),
        rows: [
          row(['distinct visitors', '100008', 'exact'], 'neutral', 'truth'),
          row(['PFCOUNT', '100453', '+0.44%'], 'live', 'estimate'),
          row(['memory', '12304 bytes', 'fixed'], 'live', 'dense'),
        ],
      },
    ],
  },
  takeaways: [
    'A HyperLogLog estimates how many distinct items it has seen without storing them; Redis keeps it as a string.',
    'Each item’s 64-bit hash picks one of 16,384 registers (14 bits) and offers a run length (the rest); a register keeps its largest run.',
    'Small HyperLogLogs use the sparse encoding; past hll-sparse-max-bytes (3000) they become dense, 12,304 bytes at any count.',
    'The standard error is 0.81%; PFADD of an item already seen changes nothing, and PFMERGE keeps the larger value of each register.',
  ],
  further: [
    { label: 'HyperLogLog', href: 'https://redis.io/docs/latest/develop/data-types/probabilistic/hyperloglogs/' },
    { label: 'PFCOUNT', href: 'https://redis.io/docs/latest/commands/pfcount/' },
    {
      label: 'Sparse and dense representations (src/hyperloglog.c)',
      href: 'https://github.com/redis/redis/blob/unstable/src/hyperloglog.c',
    },
  ],
};

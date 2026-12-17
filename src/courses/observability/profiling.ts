import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: a CPU profile of a Go service drawn as a flame graph lying on the floor. The floor's columns are the
 * samples (10 tiles = 100 samples, 1 tile = 10) and its rows are stack depth: the root frames on the front row,
 * the frames they call on the rows behind, so on screen the graph grows upward like Brendan Gregg's. Before the
 * graph, single samples stand as thin columns of frames (s1-*, s2-*, s3-*). A second floor in front holds the
 * profiles a continuous profiler saves, one a minute. The service and the profiler stand behind as pillars.
 */

const FLAME_Y = 0;
const SAVED_Y = 5.5;
/** Floor row of a stack depth: depth 1 (the root) is the front row. */
const depthY = (depth: number) => FLAME_Y + 4 - depth;

const svc = (focus = false) => pillar('svc', 1, -1.9, 'checkout', { kind: O.app, h: 1.3, focus });
const prof = (focus = false) => pillar('prof', 6, -1.9, 'profiler', { kind: O.component, h: 1.3, focus });
const asks: Link = { id: 'asks', from: 'prof', to: 'svc', kind: 'points' };

type FrameId = 'http' | 'chk' | 'gzip' | 'json' | 'regexp' | 'malloc' | 'gc';
interface Frame {
  id: FrameId;
  depth: number;
  /** First tile (0-based) and width in tiles; one tile is 10 samples. */
  at: number;
  width: number;
  label: string;
  fn: string;
  flat: number;
  cum: number;
}
/** Children of a frame sit left to right in name order, as in Gregg's flame graphs; the order is not time. */
const FRAMES: Frame[] = [
  { id: 'http', depth: 1, at: 0, width: 9, label: 'http serve', fn: 'http.(*conn).serve', flat: 0, cum: 90 },
  { id: 'gc', depth: 1, at: 9, width: 1, label: 'gc', fn: 'runtime.gcBgMarkWorker', flat: 10, cum: 10 },
  { id: 'chk', depth: 2, at: 0, width: 9, label: 'checkout', fn: 'main.checkout', flat: 0, cum: 90 },
  { id: 'gzip', depth: 3, at: 0, width: 1.5, label: 'gzip', fn: 'gzip.(*Writer).Write', flat: 15, cum: 15 },
  { id: 'json', depth: 3, at: 1.5, width: 4.5, label: 'json', fn: 'json.Marshal', flat: 25, cum: 45 },
  { id: 'regexp', depth: 3, at: 6, width: 3, label: 'regexp', fn: 'regexp.MatchString', flat: 30, cum: 30 },
  { id: 'malloc', depth: 4, at: 1.5, width: 2, label: 'malloc', fn: 'runtime.mallocgc', flat: 20, cum: 20 },
];
const frame = (id: FrameId) => FRAMES.find((f) => f.id === id)!;

const flame = (focus: FrameId[] = [], hot: FrameId[] = []): Block[] =>
  FRAMES.map((f) => ({
    id: `f-${f.id}`,
    x: f.at + 0.14,
    y: depthY(f.depth) + 0.14,
    w: f.width - 0.28,
    d: 0.72,
    h: 0.4,
    kind: hot.includes(f.id) ? O.pending : O.value,
    label: f.label,
    focus: focus.includes(f.id),
  }));

/** One sample: the stack the profiler found, as a thin column of frames on tile `col` (1-based). */
const SHORT: Record<FrameId, string> = {
  http: 'http',
  chk: 'chk',
  gzip: 'gzip',
  json: 'json',
  regexp: 're',
  malloc: 'mal',
  gc: 'gc',
};
const sample = (n: number, col: number, stack: FrameId[], fresh = false): Block[] =>
  stack.map((id, i) =>
    tup(`s${n}-${id}`, col, fresh ? O.pending : O.value, SHORT[id], { y0: depthY(i + 1), focus: fresh }),
  );
const S1: FrameId[] = ['http', 'chk', 'json', 'malloc'];
const S2: FrameId[] = ['http', 'chk', 'regexp'];
const S3: FrameId[] = ['gc'];

/** Profiles saved by a continuous profiler, one a minute, on the front floor. */
const SAVED = [':00', ':01', ':02', ':03'];
const saved = (count: number, focus: number[] = []): Block[] =>
  SAVED.slice(0, count).map((label, i) =>
    tup(`p${i + 1}`, i + 1, O.stored, label, { y0: SAVED_Y, focus: focus.includes(i + 1) }),
  );

/** Inspector rows: flat and cum sample counts per function. */
const fnRow = (id: FrameId, flat: number, cum: number, state: InspectorRow['state'] = 'neutral', pill?: string) =>
  row([frame(id).label, frame(id).fn, String(flat), String(cum)], state, pill);
const fullRows = (focus: FrameId[] = [], pill = 'this step'): InspectorRow[] =>
  [...FRAMES]
    .sort((a, b) => b.flat - a.flat || b.cum - a.cum)
    .map((f) =>
      fnRow(f.id, f.flat, f.cum, focus.includes(f.id) ? 'new' : 'neutral', focus.includes(f.id) ? pill : 'frame'),
    );

export const lesson: Lesson = {
  slug: 'profiling',
  module: 'together',
  title: 'Where the CPU time went',
  summary:
    'Metrics say a service is busy; a profile says which function keeps it busy. Watch a profiler record call stacks 100 times a second, merge them into a flame graph, and keep doing it all day. This is continuous profiling.',
  minutes: 10,
  versions: 'Prometheus 3.5 to 3.16, Go 1.26 and 1.27',
  prerequisites: ['Logs, metrics and traces answer different questions', 'Four numbers for every service'],
  scene: {
    floors: [
      { x: 0, y: FLAME_Y, cols: 10, rows: 4, numbers: false, label: '100 samples · 1 tile = 10' },
      { x: 0, y: SAVED_Y, cols: 6, rows: 1, numbers: false, label: 'saved · one a minute' },
    ],
    legend: legend(
      ['app', 'service'],
      ['component', 'profiler'],
      ['value', 'stack frame'],
      ['pending', 'just sampled'],
      ['stored', 'saved profile'],
    ),
    inspector: {
      title: 'CPU profile',
      hint: 'as <code>go tool pprof -top</code> counts them; flat and cum are samples, all values are examples',
      columns: ['frame', 'function', 'flat', 'cum'],
    },
    steps: [
      {
        title: 'Busy, but busy doing what?',
        body: `<p>The <code>checkout</code> service uses 90% of a CPU, and its latency has doubled. Metrics show that it is busy, and a trace shows which request was slow. Neither says which function in the code spends the CPU time.</p>
<p>A <em>profile</em> answers that: a record of where a program spent a resource, here CPU time, broken down by function. A Go service can serve profiles over HTTP at <code>/debug/pprof/</code>, through the standard <code>net/http/pprof</code> package. Prometheus is written in Go and serves them too.</p>`,
        code: `docker run -d --name prom -p 9090:9090 prom/prometheus
curl -s 'localhost:9090/debug/pprof/goroutine?debug=1' | head -1
# goroutine profile: total 85   (for example)`,
        blocks: [svc(true), prof()],
        rows: [],
      },
      {
        title: 'A sample is one call stack',
        ask: {
          kind: 'choose',
          prompt:
            "Go's profiler writes down the call stack 100 times for each second of CPU time. How much CPU time does one sample stand for?",
          options: ['1 ms', '10 ms', '100 ms'],
          answer: 1,
          explain:
            'One second of CPU time split into 100 samples gives 10 ms each, so a function seen in 30 samples used about 300 ms.',
        },
        body: `<p>The CPU profiler does not time every function. It interrupts the program at a fixed rate and writes down the <em>call stack</em>: the function running now, the function that called it, and so on down to the first. Go's profiler does this 100 times for each second of CPU time, so one sample stands for 10 ms.</p>
<p>This sample caught <code>runtime.mallocgc</code>, allocating memory, called from <code>json.Marshal</code>, called from the checkout handler.</p>`,
        code: `curl -s -o cpu.pprof 'localhost:9090/debug/pprof/profile?seconds=30'
# waits 30 s while the profiler samples, then saves the profile`,
        blocks: [svc(), prof(true), ...sample(1, 3, S1, true)],
        links: [asks],
        rows: [
          fnRow('malloc', 1, 1, 'new', 'running'),
          fnRow('json', 0, 1, 'neutral', 'caller'),
          fnRow('chk', 0, 1, 'neutral', 'caller'),
          fnRow('http', 0, 1, 'neutral', 'caller'),
        ],
      },
      {
        title: 'Same stacks are counted together',
        body: `<p>Samples with the same stack are added up. Each function then gets two numbers. <code>flat</code> counts the samples where it was running itself, at the top of the stack. <code>cum</code>, cumulative, counts the samples where it was anywhere on the stack: itself plus everything it called.</p>
<p>With three samples, <code>http</code> has a cum of 2 and a flat of 0: it was on two stacks but never running. The CPU time sits in the functions at the top.</p>`,
        code: `go tool pprof -traces cpu.pprof | head -20
# each sample stack, one function per line, with its CPU time (needs Go installed)`,
        blocks: [svc(), prof(), ...sample(1, 3, S1), ...sample(2, 8, S2, true), ...sample(3, 10, S3, true)],
        rows: [
          fnRow('http', 0, 2, 'new', 'on 2 stacks'),
          fnRow('chk', 0, 2),
          fnRow('malloc', 1, 1),
          fnRow('regexp', 1, 1, 'new', 'running'),
          fnRow('gc', 1, 1, 'new', 'running'),
        ],
      },
      {
        title: 'A flame graph merges the stacks',
        body: `<p>A <em>flame graph</em>, Brendan Gregg's drawing, shows all the stacks at once. Each box is a function. Its callers sit below it and the functions it called sit on top. Stacks that share a start share boxes, so <code>http serve</code> becomes one box under 90 samples.</p>
<p>On the stage the graph lies on the floor: the root on the front row, deeper calls behind. A box's width is its share of all samples, its cum. This profile holds 100 samples, 1 second of CPU time.</p>`,
        code: `go tool pprof -http=localhost:8081 cpu.pprof
# opens a browser; choose View → Flame graph`,
        blocks: [svc(), prof(), ...flame()],
        rows: fullRows(),
      },
      {
        title: 'Width is samples, not time',
        ask: {
          kind: 'pick',
          prompt:
            '<code>checkout</code> calls three functions. Which one cost the most CPU time, counting the functions it called?',
          answer: 'f-json',
          explain:
            '<code>json</code> is the widest of the three boxes on top of <code>checkout</code>: it was on 45 of 100 stacks, against 30 for <code>regexp</code> and 15 for <code>gzip</code>.',
        },
        body: `<p>The widest box is the one to look at: <code>json</code> was on 45 of 100 stacks, so encoding JSON cost 45% of the CPU, with what it called. The left-to-right axis is not a timeline. Gregg's flame graphs sort boxes by name; pprof's view sorts them by size and draws the root at the top.</p>
<p>A CPU profile counts time on the CPU only. Time spent waiting for a database or a lock does not appear in it.</p>`,
        code: `go tool pprof -top -cum cpu.pprof | head -12
# the same table sorted by cum: callers first, then json.Marshal`,
        blocks: [svc(), prof(), ...flame(['json'])],
        rows: fullRows(['json'], 'widest'),
      },
      {
        title: 'The top edge is the CPU',
        body: `<p>A box's flat time is the part of its top edge with nothing on it. That is where the CPU was running that function's own code. <code>json</code> is 45 wide, but 20 of those sit under <code>runtime.mallocgc</code>, so 20% of the CPU goes to allocating memory for JSON.</p>
<p>That points at the fix: reuse buffers instead of allocating new ones. pprof's <code>-top</code> table, sorted by flat, lists functions by their own CPU time.</p>`,
        code: `go tool pprof -top cpu.pprof | head -12
# columns: flat  flat%  sum%  cum  cum%  function, sorted by flat`,
        blocks: [svc(), prof(), ...flame(['malloc', 'json'])],
        rows: fullRows(['malloc', 'json'], 'own time'),
      },
      {
        title: 'Profiling all the time',
        body: `<p>A profile taken after the trouble shows the wrong minute. <em>Continuous profiling</em> runs a profiler all the time on every instance: for example 10 seconds of samples every minute, saved with labels such as service and host, like samples of a metric.</p>
<p>The low sampling rate keeps the cost small enough to leave on. When the CPU jumps at 14:03, the profile from 14:03 is already saved, next to the ones from the quiet minutes before it.</p>`,
        code: `while true; do
  curl -s -o "cpu-$(date +%H%M).pprof" 'localhost:9090/debug/pprof/profile?seconds=10'
  sleep 50
done   # a toy continuous profiler: one profile a minute`,
        blocks: [svc(), prof(true), ...flame(), ...saved(4, [4])],
        links: [asks],
        rows: fullRows(),
      },
      {
        title: 'Compare the minute it broke',
        body: `<p>With profiles saved every minute, a CPU spike at 14:03 has a profile from 14:03 and one from 14:00 to compare. pprof subtracts one from the other, and the functions that grew stand out.</p>
<p>OpenTelemetry added profiles as a fourth signal in March 2026, in public alpha: a format that converts to and from pprof, and a Collector that carries it. Its samples can carry a trace ID and span ID, which links a slow span to the code that ran.</p>`,
        code: `go tool pprof -top -diff_base=cpu-1400.pprof cpu-1403.pprof | head -12
# positive flat: more CPU at 14:03 than at 14:00`,
        blocks: [svc(), prof(), ...flame(['regexp']), ...saved(4, [1, 4])],
        rows: [
          row(['regexp', frame('regexp').fn, '+30', '+30'], 'warning', 'grew'),
          row(['json', frame('json').fn, '+2', '+3'], 'neutral', 'about the same'),
        ],
      },
    ],
  },
  takeaways: [
    'A CPU profiler samples call stacks at a fixed rate; Go takes 100 samples per second of CPU time, 10 ms each.',
    'flat counts samples where a function was running itself; cum counts samples where it was anywhere on the stack.',
    "In a flame graph a box's width is its share of samples, not a stretch of time; the bare top edges are where the CPU was.",
    'A CPU profile shows time on the CPU only, not time spent waiting.',
    'Continuous profiling saves a profile every minute or so, so the minute of a spike has its own profile to compare.',
  ],
  further: [
    { label: 'Brendan Gregg: flame graphs', href: 'https://www.brendangregg.com/flamegraphs.html' },
    { label: 'pprof: reading profiles', href: 'https://github.com/google/pprof/blob/main/doc/README.md' },
    { label: 'Go: net/http/pprof', href: 'https://pkg.go.dev/net/http/pprof' },
    { label: 'OpenTelemetry: profiles enter public alpha', href: 'https://opentelemetry.io/blog/2026/profiles-alpha/' },
  ],
};

import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: one series on its way through Prometheus's local storage. Three floors, back to front: the head (in memory,
 * one tile per chunk of about 120 samples, 30 minutes at a 15 s scrape, oldest on the left), the WAL directory (one
 * tile per 128 MB segment file) and the persistent blocks on disk (one tile per hour). Prometheus stands at the left.
 * Block ids: c1..c6 head chunks, w0..w3 WAL segments, chk the checkpoint, b1..b3 two-hour blocks, m1 the merged
 * six-hour block, b4 a newer block.
 */

const HEAD_Y = 0;
const WAL_Y = 3;
const BLK_Y = 6;

const prom = (focus = false) => pillar('prom', -1.7, 1.6, 'Prometheus', { kind: O.component, h: 1.3, focus });

/** A head chunk on tile n: open (still filling, in memory) or full (written to chunks_head and memory-mapped). */
const open = (id: string, n: number, label: string, focus = false) =>
  tup(id, n, O.pending, label, { y0: HEAD_Y, focus });
const full = (id: string, n: number, focus = false, leaving = false) =>
  tup(id, n, leaving ? O.ending : O.stored, '120', { y0: HEAD_Y, focus });

/** A WAL segment file on tile n. */
const seg = (id: string, n: number, label: string, focus = false) => tup(id, n, O.stored, label, { y0: WAL_Y, focus });

/** A persistent block from hour `from` (0-based tile) spanning `hours` tiles. */
const block = (id: string, from: number, hours: number, focus = false, kind: Block['kind'] = O.stored): Block => ({
  id,
  x: from + 0.14,
  y: BLK_Y + 0.14,
  w: hours - 0.28,
  d: 0.72,
  h: 0.6,
  kind,
  label: `${hours}h`,
  focus,
});

const log = (to: string): Link => ({ id: `log-${to}`, from: 'prom', to, kind: 'points' });

const part = (cells: string[], state: InspectorRow['state'], label: string) => row(cells, state, label);
const headRow = (covers: string) => part(['head', 'memory', covers], 'new', 'in memory');
const mmapRow = (covers: string) => part(['head chunks', 'chunks_head/', covers], 'chunk', 'mapped');
const walRow = (covers: string) => part(['WAL', 'wal/', covers], 'chunk', 'on disk');

export const lesson: Lesson = {
  slug: 'prometheus-tsdb',
  module: 'prometheus',
  title: 'Where the samples are stored',
  summary:
    'Follow one series from memory to disk: new samples fill an in-memory head and a write-ahead log, full chunks move to disk, every two hours the oldest data becomes a block, and small blocks merge into larger ones until retention deletes them.',
  minutes: 11,
  versions: 'Prometheus 3.5 to 3.16',
  prerequisites: ['What a metric really is', 'Prometheus asks, the app answers'],
  scene: {
    floors: [
      { x: 0, y: HEAD_Y, cols: 6, rows: 1, numbers: false, label: 'head · 1 tile = 1 chunk' },
      { x: 0, y: WAL_Y, cols: 6, rows: 1, numbers: false, label: 'wal/ · 128 MB files' },
      {
        x: 0,
        y: BLK_Y,
        cols: 8,
        rows: 1,
        label: 'blocks on disk',
        colLabels: ['0h', '1h', '2h', '3h', '4h', '5h', '6h', '7h'],
      },
    ],
    legend: legend(
      ['component', 'Prometheus'],
      ['pending', 'in memory'],
      ['stored', 'on disk'],
      ['ending', 'to be removed'],
    ),
    inspector: {
      title: 'Storage parts',
      hint: 'one series on a server scraping every 15 s; times are examples',
      columns: ['part', 'where', 'covers'],
    },
    steps: [
      {
        title: 'New samples land in the head',
        body: `<p>Prometheus keeps the newest data in memory, in a part of its database called the <em>head</em>. Each series there has an open chunk, a compressed run of samples that grows by one sample per scrape. Queries for recent data read the head first.</p>
<p>A chunk holds about 120 samples, which is 30 minutes at a 15-second scrape interval. This series has collected 37 so far. The TSDB status page counts the series and chunks the head holds.</p>`,
        code: `curl -s localhost:9090/api/v1/status/tsdb | grep -o '"headStats":{[^}]*}'
# "headStats":{"numSeries":…,"chunkCount":…,"minTime":…,"maxTime":…}`,
        blocks: [prom(true), open('c1', 1, '37', true)],
        rows: [headRow('0:00 to 0:09')],
      },
      {
        title: 'The WAL is written first',
        body: `<p>Memory is lost in a crash, so before Prometheus adds a scrape's samples to the head, it appends them to the <em>write-ahead log</em> (WAL), a file kept only for recovery. It is the same idea as a database's WAL: write down the change first, then make it.</p>
<p>The WAL lives in <code>wal/</code> as numbered segment files of up to 128 MB each. Prometheus never reads it during normal work, only after a restart.</p>`,
        code: `docker exec prom ls /prometheus/wal
# 00000000   (for example: one segment, growing toward 128 MB)`,
        blocks: [prom(true), open('c1', 1, '37'), seg('w0', 1, '0', true)],
        links: [log('w0')],
        rows: [headRow('0:00 to 0:09'), walRow('every new sample')],
      },
      {
        title: 'Full chunks are mapped from disk',
        body: `<p>When a chunk reaches its 120 samples, Prometheus closes it and starts a new one. The full chunk is written to <code>chunks_head/</code> and <em>memory-mapped</em>: the file stands in for memory, and the operating system loads the pages only when a query reads them.</p>
<p>So the head stays small in memory. Only the open chunk of each series, plus the index of series and labels, must live there all the time.</p>`,
        code: `docker exec prom ls /prometheus/chunks_head
# 000001   (for example)`,
        blocks: [prom(), full('c1', 1, true), open('c2', 2, '15', true), seg('w0', 1, '0')],
        rows: [headRow('0:30 to 0:34'), mmapRow('0:00 to 0:30'), walRow('every new sample')],
      },
      {
        title: 'A restart replays the WAL',
        ask: {
          kind: 'choose',
          prompt:
            'Prometheus stops while a chunk is still open in memory. On the next start, where do its samples come from?',
          options: [
            'Nowhere: they are lost',
            'The WAL, replayed on start',
            '<code>chunks_head/</code>, mapped back in',
          ],
          answer: 1,
          explain:
            'Every sample reaches the WAL before the head, so on start Prometheus replays the WAL and rebuilds the open chunk; <code>chunks_head/</code> holds only closed chunks.',
        },
        body: `<p>Prometheus stops after two hours, with three full chunks on disk and a fourth one open in memory. The open chunk is gone. On start, Prometheus first reads the memory-mapped chunks back, then replays the WAL: it reads every record again and rebuilds the open chunks.</p>
<p>No sample that was written to the WAL is lost. A large WAL makes the start slow, and the log says how long each part took.</p>`,
        code: `docker restart prom && docker logs prom 2>&1 | grep -E 'Replaying|replay completed'
# … msg="Replaying on-disk memory mappable chunks if any"
# … msg="Replaying WAL, this may take a while"
# … msg="WAL replay completed" …`,
        blocks: [
          prom(true),
          full('c1', 1),
          full('c2', 2),
          full('c3', 3),
          open('c4', 4, '80', true),
          seg('w0', 1, '0', true),
          seg('w1', 2, '1', true),
        ],
        links: [{ id: 'replay', from: 'w1', to: 'c4', kind: 'points' }],
        rows: [headRow('1:30 to 1:50'), mmapRow('0:00 to 1:30'), walRow('0:00 to 1:50')],
      },
      {
        title: 'The head reaches three hours',
        body: `<p>Blocks cover two hours each, cut on two-hour boundaries. Prometheus does not cut one as soon as two hours are full: it waits until the head spans more than three hours, one and a half times the block length.</p>
<p>Now the head holds six chunks, 0:00 to 3:00. The four oldest, 0:00 to 2:00, are ready to leave. A busy server has filled four WAL segments by now; this lesson follows just one of its many series.</p>`,
        code: `curl -s localhost:9090/api/v1/status/tsdb | grep -o '"minTime":[0-9]*,"maxTime":[0-9]*'
# the head's oldest and newest timestamps, in milliseconds`,
        blocks: [
          prom(),
          full('c1', 1, true, true),
          full('c2', 2, true, true),
          full('c3', 3, true, true),
          full('c4', 4, true, true),
          full('c5', 5),
          open('c6', 6, '80'),
          seg('w0', 1, '0'),
          seg('w1', 2, '1'),
          seg('w2', 3, '2'),
          seg('w3', 4, '3'),
        ],
        rows: [headRow('2:30 to 2:50'), mmapRow('0:00 to 2:30'), walRow('0:00 to 2:50')],
      },
      {
        title: 'Two hours become a block',
        body: `<p>Prometheus writes the oldest two hours of every series into a <em>block</em>: a directory named by a unique ID that holds the compressed chunks, an index from labels to series, <code>meta.json</code> with the time range, and a <code>tombstones</code> file for deletions. Its chunks and index never change; a deletion only adds tombstones.</p>
<p>Those two hours then leave the head, and its remaining chunks are the newest data. After about three hours of running, the lab lists its first block.</p>`,
        code: `docker exec prom promtool tsdb list /prometheus
# BLOCK ULID  MIN TIME  MAX TIME  DURATION  NUM SAMPLES  NUM CHUNKS  NUM SERIES  SIZE
# one line per block`,
        blocks: [
          prom(),
          full('c5', 1),
          open('c6', 2, '80'),
          seg('w0', 1, '0'),
          seg('w1', 2, '1'),
          seg('w2', 3, '2'),
          seg('w3', 4, '3'),
          block('b1', 0, 2, true),
        ],
        rows: [
          headRow('2:30 to 2:50'),
          mmapRow('2:00 to 2:30'),
          walRow('0:00 to 2:50'),
          part(['block', '01J…/', '0:00 to 2:00'], 'chunk', 'on disk'),
        ],
      },
      {
        title: 'The WAL is cut back',
        body: `<p>The oldest WAL segments now hold only data that is safe in a block. Prometheus deletes them, but first writes a <em>checkpoint</em>: a smaller file with the records from those segments that are still needed, such as the series that are still in the head.</p>
<p>A replay after this starts from the checkpoint and the remaining segments. The storage docs say Prometheus keeps at least three WAL files, and more on busy servers to cover two hours.</p>`,
        code: `docker exec prom ls /prometheus/wal
# checkpoint.00000001  00000002  00000003   (for example)`,
        blocks: [
          prom(),
          full('c5', 1),
          open('c6', 2, '80'),
          seg('chk', 1, 'chk', true),
          seg('w2', 2, '2'),
          seg('w3', 3, '3'),
          block('b1', 0, 2),
        ],
        rows: [
          headRow('2:30 to 2:50'),
          mmapRow('2:00 to 2:30'),
          part(['WAL', 'wal/', 'checkpoint + 2 files'], 'chunk', 'on disk'),
          part(['block', '01J…/', '0:00 to 2:00'], 'chunk', 'on disk'),
        ],
      },
      {
        title: 'Small blocks pile up',
        body: `<p>Every two hours another block appears. After six hours there are three, each with its own index. Left like this, a query over a day would open twelve blocks and look up the same series in twelve indexes.</p>
<p>Each block is a directory under the data path, <code>/prometheus</code> in the Docker image. Beside the blocks sit <code>wal/</code>, <code>chunks_head/</code> and a few small files Prometheus uses while it runs.</p>`,
        code: `docker exec prom ls /prometheus
# 01J…  01J…  01J…  chunks_head  lock  queries.active  wal   (for example)`,
        blocks: [
          prom(),
          full('c5', 1),
          open('c6', 2, '80'),
          seg('chk', 1, 'chk'),
          seg('w2', 2, '2'),
          seg('w3', 3, '3'),
          block('b1', 0, 2, true),
          block('b2', 2, 2, true),
          block('b3', 4, 2, true),
        ],
        rows: [headRow('6:30 to 6:50'), part(['blocks', '3 directories', '0:00 to 6:00'], 'chunk', '3 blocks')],
      },
      {
        title: 'Compaction merges them',
        body: `<p>In the background, <em>compaction</em> merges neighbouring blocks into one larger block: three of 2 hours make one of 6 hours, three of those make one of 18 hours, and so on. One index then covers the whole range, and data deleted through the API is finally dropped.</p>
<p>A block may span at most 10% of the retention time or 31 days, whichever is smaller. With the default 15 days the limit is 36 hours, so blocks stop growing at 18 hours.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=prometheus_tsdb_compactions_total'
# how many compactions have run since start`,
        blocks: [
          prom(),
          full('c5', 1),
          open('c6', 2, '80'),
          seg('chk', 1, 'chk'),
          seg('w2', 2, '2'),
          seg('w3', 3, '3'),
          block('m1', 0, 6, true),
        ],
        rows: [headRow('6:30 to 6:50'), part(['block', '01J…/', '0:00 to 6:00'], 'chunk', 'merged')],
      },
      {
        title: 'Retention deletes whole blocks',
        ask: {
          kind: 'choose',
          prompt: 'Retention is 15 days. When does Prometheus delete the 6-hour block that covers 0:00 to 6:00?',
          options: [
            'Once all 6 hours are older than 15 days',
            'Once its first hour is older than 15 days',
            'Hour by hour, as each passes 15 days',
          ],
          answer: 0,
          explain:
            'Prometheus deletes whole blocks, and only once every sample in the block is past retention, so the newest hour decides.',
        },
        body: `<p>Data is kept for the <em>retention</em> time, 15 days by default, set with <code>--storage.tsdb.retention.time</code>. A size limit, <code>--storage.tsdb.retention.size</code>, can be set as well; whichever is reached first wins.</p>
<p>Prometheus deletes whole blocks, and only once all of a block's data is past the limit, so old data can linger up to one block's length. The cleanup runs in the background and may take up to two hours.</p>`,
        code: `curl -s localhost:9090/api/v1/status/runtimeinfo | grep -o '"storageRetention":"[^"]*"'
# "storageRetention":"15d"`,
        blocks: [
          prom(),
          full('c5', 1),
          open('c6', 2, '80'),
          seg('chk', 1, 'chk'),
          seg('w2', 2, '2'),
          seg('w3', 3, '3'),
          block('m1', 0, 6, true, O.ending),
          block('b4', 6, 2),
        ],
        rows: [
          headRow('newest hour'),
          part(['block', '01J…/', 'oldest 6 hours'], 'expiring', 'past retention'),
          part(['block', '01J…/', 'next 2 hours'], 'chunk', 'kept'),
        ],
      },
    ],
  },
  takeaways: [
    'New samples go to the WAL first, then to the head in memory; a restart replays the WAL, so nothing written there is lost.',
    'A head chunk holds about 120 samples; full chunks are written to chunks_head/ and memory-mapped, so only open chunks stay in memory.',
    'When the head spans more than 3 hours, its oldest 2 hours become an immutable block: chunks, an index, meta.json and tombstones.',
    'Compaction merges blocks into larger ones, up to 10% of retention or 31 days; retention (15 days by default) deletes whole blocks.',
  ],
  further: [
    { label: 'Prometheus: storage', href: 'https://prometheus.io/docs/prometheus/latest/storage/' },
    {
      label: 'TSDB on-disk format (source repository)',
      href: 'https://github.com/prometheus/prometheus/tree/main/tsdb/docs/format',
    },
    {
      label: 'Prometheus: TSDB stats API',
      href: 'https://prometheus.io/docs/prometheus/latest/querying/api/#tsdb-stats',
    },
  ],
};

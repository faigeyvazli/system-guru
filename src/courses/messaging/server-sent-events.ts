import type { Block, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: the body of one HTTP response, one tile per item in the order the server wrote it. hdr is the
 * response head (status and headers), e41…e46 are events (the label is the event id), c1 is a comment line.
 * The server and the browser stand behind as pillars. After the reconnect a new response starts (hdr2) and
 * e44 and e45 move into it.
 */

const server = (focus = false) => pillar('server', 1.4, -1.7, 'server', { kind: M.producer, focus });
const browser = (focus = false) => pillar('browser', 5.6, -1.7, 'browser', { kind: M.consumer, focus });

const item = (id: string, n: number, kind: Block['kind'], label: string, focus = false) =>
  tup(id, n, kind, label, { focus });

const hdr = (kind: Block['kind'] = M.record, focus = false) => item('hdr', 1, kind, '200', focus);
const e41 = item('e41', 2, M.message, '41');
const e42 = item('e42', 3, M.message, '42');
const c1 = item('c1', 4, M.other, ':');
const e43 = item('e43', 5, M.message, '43');

const sees = (to: string): Link => ({ id: `last-${to}`, from: 'browser', to, kind: 'sees' });

const head = row(['—', 'head', '200, Content-Type: text/event-stream'], 'neutral', 'open');
const ev = (id: string, data: string, state: 'live' | 'warning' = 'live', label = 'received') =>
  row([id, 'price', data], state, label);
const r41 = ev('41', '{"sku":"A1","price":41}');
const r42 = ev('42', '{"sku":"A1","price":42}');
const rc = row(['—', 'comment', ': keep-alive'], 'neutral', 'ignored');
const r43 = ev('43', '{"sku":"A1","price":43}');

export const lesson: Lesson = {
  slug: 'server-sent-events',
  module: 'realtime',
  title: 'A response that never ends',
  summary:
    'The server answers one request and never finishes the response: it keeps writing small events into it as they happen. Watch the browser read them, lose the connection and pick up where it stopped. This is server-sent events.',
  minutes: 10,
  versions: 'WHATWG HTML Living Standard (checked 2026-12)',
  prerequisites: ['Asking again and again'],
  scene: {
    cols: 8,
    rows: 1,
    floorLabel: 'GET /events · response body',
    legend: legend(
      ['producer', 'server'],
      ['consumer', 'browser'],
      ['record', 'response head'],
      ['message', 'event received'],
      ['other', 'comment'],
      ['parked', 'written while offline'],
      ['gone', 'connection lost'],
    ),
    inspector: {
      title: 'Event stream',
      hint: 'what <code>curl -N</code> prints, one row per item',
      columns: ['id', 'type', 'data'],
    },
    steps: [
      {
        title: 'One request that stays open',
        body: `<p>The browser sends one ordinary GET. The server answers <code>200</code> with <code>Content-Type: text/event-stream</code>, and then never finishes the response. It keeps the connection open and writes more text into the same body whenever it has news.</p>
<p>That is <em>server-sent events</em>: one long HTTP response that carries many small messages from the server to the browser. Nothing is polled; the next message just appears in the body.</p>`,
        code: `# -N: print the body as it arrives, unbuffered
curl -N -i http://localhost:8080/events
# HTTP/1.1 200 OK
# Content-Type: text/event-stream
# (the response stays open)`,
        blocks: [hdr(M.record, true), server(), browser()],
        links: [{ id: 'open', from: 'server', to: 'hdr', kind: 'points' }],
        rows: [head],
      },
      {
        title: 'Lines, then a blank line',
        body: `<p>The body is UTF-8 text in a fixed format. An <em>event</em> is a few <code>field: value</code> lines followed by one blank line, and the blank line is what tells the browser the event is complete.</p>
<p><code>data:</code> carries the payload; several <code>data:</code> lines are joined with newlines. <code>event:</code> names the type, which is <code>message</code> when left out. Here the server writes price changes, one event each, as they happen.</p>`,
        code: `curl -N http://localhost:8080/events
# id: 41
# event: price
# data: {"sku":"A1","price":41}
#
# id: 42
# event: price
# data: {"sku":"A1","price":42}
#`,
        blocks: [
          hdr(),
          item('e41', 2, M.message, '41', true),
          item('e42', 3, M.message, '42', true),
          server(),
          browser(),
        ],
        links: [{ id: 'w42', from: 'server', to: 'e42', kind: 'points' }],
        rows: [head, r41, r42],
      },
      {
        title: 'EventSource reads the stream',
        body: `<p>In the page, <code>new EventSource('/events')</code> opens the request with <code>Accept: text/event-stream</code>. The browser's <em>EventSource</em> object parses the body and fires one event per block: listeners added with <code>addEventListener('price', …)</code> get the typed ones, <code>onmessage</code> gets those without a type.</p>
<p>The page writes no parsing code and no polling timer. It only says which URL to open and what to do with each event.</p>`,
        code: `# what EventSource asks for, by hand
curl -N -H 'Accept: text/event-stream' \\
  http://localhost:8080/events`,
        blocks: [hdr(), e41, e42, server(), browser(true)],
        links: [{ id: 'read42', from: 'browser', to: 'e42', kind: 'sees' }],
        rows: [head, r41, r42],
      },
      {
        title: 'Comments keep the line awake',
        body: `<p>A line that starts with a colon is a <em>comment</em>, and the browser ignores it. Servers use it as a keep-alive.</p>
<p>A quiet stream sends no bytes for minutes, and some proxies close connections that look idle. The standard suggests a comment line about every 15 seconds so that the connection never looks idle. Then the next price change, event 43, arrives on the same response as the first two.</p>`,
        code: `curl -N http://localhost:8080/events
# ...
# : keep-alive
#
# id: 43
# event: price
# data: {"sku":"A1","price":43}`,
        blocks: [
          hdr(),
          e41,
          e42,
          item('c1', 4, M.other, ':', true),
          item('e43', 5, M.message, '43', true),
          server(),
          browser(),
        ],
        links: [{ id: 'w43', from: 'server', to: 'e43', kind: 'points' }],
        rows: [head, r41, r42, rc, r43],
      },
      {
        title: 'Every event can carry an id',
        body: `<p>The <code>id:</code> line has a job. Each time an event with an id arrives, the browser stores it as the <em>last event ID</em>: a bookmark that says how far this page has read. After event 43 the bookmark is <code>43</code>.</p>
<p>The browser keeps the bookmark itself; the page does not have to. An <code>id:</code> line with no value clears it. The server chooses the ids, so it should choose ones it can find again later.</p>`,
        code: `curl -N http://localhost:8080/events | grep '^id:'
# id: 41
# id: 42
# id: 43`,
        blocks: [hdr(), e41, e42, c1, e43, server(), browser(true)],
        links: [sees('e43')],
        rows: [head, r41, r42, rc, ev('43', '{"sku":"A1","price":43}', 'live', 'last id')],
      },
      {
        ask: {
          kind: 'choose',
          prompt: 'The phone switches networks and the response breaks. What does <code>EventSource</code> do?',
          options: [
            'It waits a few seconds, then reconnects by itself',
            'It closes for good until the page reopens it',
            'It switches to polling the URL every second',
          ],
          answer: 0,
          explain:
            'After a network error the browser fires <code>error</code>, waits the reconnection time, a few seconds unless a <code>retry:</code> line set it, and sends a new GET by itself.',
        },
        title: 'The connection drops',
        body: `<p>The phone switches networks and the response breaks. The server writes events 44 and 45, but they have nowhere to go. The browser notices the network error and waits before trying again; the <em>reconnection time</em> is a few seconds by default, and a <code>retry:</code> line from the server sets it in milliseconds.</p>
<p>A broken connection, or a response that simply ends, brings a retry. A status other than 200, or a wrong <code>Content-Type</code>, makes the browser give up for good.</p>`,
        code: `# the server sent this near the start of the stream:
curl -N http://localhost:8080/events | grep '^retry:'
# retry: 5000      reconnect after 5 seconds`,
        blocks: [
          hdr(M.gone, true),
          e41,
          e42,
          c1,
          e43,
          item('e44', 6, M.parked, '44', true),
          item('e45', 7, M.parked, '45', true),
          server(),
          browser(),
        ],
        links: [sees('e43')],
        rows: [
          row(['—', 'head', 'connection lost'], 'dead', 'closed'),
          r43,
          ev('44', '{"sku":"A1","price":44}', 'warning', 'missed'),
          ev('45', '{"sku":"A1","price":45}', 'warning', 'missed'),
        ],
      },
      {
        ask: {
          kind: 'pick',
          prompt: 'The browser reconnects and sends its bookmark, 43. Which event should the new response start with?',
          answer: 'e44',
          explain:
            'The browser sends <code>Last-Event-ID: 43</code>, so a server that kept its recent events replays from the one after it, 44.',
        },
        title: 'Picking up where it stopped',
        body: `<p>Five seconds later the browser sends a new GET to the same URL and adds a <em>Last-Event-ID</em> header with its bookmark, <code>43</code>. The server reads it and starts the new response with event 44.</p>
<p>The standard only carries the bookmark. Finding event 44 is the server's work: it must keep recent events somewhere, such as a log or a buffer, long enough to replay them. A server that ignores the header silently loses 44 and 45.</p>`,
        code: `curl -N -H 'Last-Event-ID: 43' http://localhost:8080/events
# id: 44
# event: price
# data: {"sku":"A1","price":44}
#
# id: 45
# ...`,
        blocks: [
          item('hdr2', 1, M.record, '200'),
          item('e44', 2, M.message, '44', true),
          item('e45', 3, M.message, '45', true),
          server(true),
          browser(),
        ],
        links: [sees('e45'), { id: 'replay', from: 'server', to: 'e44', kind: 'points' }],
        rows: [
          row(['—', 'head', 'new response, Last-Event-ID: 43'], 'neutral', 'open'),
          ev('44', '{"sku":"A1","price":44}', 'live', 'replayed'),
          ev('45', '{"sku":"A1","price":45}', 'live', 'last id'),
        ],
      },
      {
        title: 'One direction, one connection',
        body: `<p>Events flow only from server to browser. To send something back, the page makes ordinary requests, such as a POST, on other connections.</p>
<p>Over HTTP/1.1 each stream also occupies a whole connection, and MDN notes that browsers allow 6 per domain, shared by every tab. Six tabs with a stream each leave no connection for anything else. Over HTTP/2 the streams share one connection, and the limit is negotiated; MDN gives 100 as the default.</p>`,
        code: `# the browser's way back is a separate request
curl -X POST -H 'Content-Type: application/json' \\
  -d '{"sku":"A1","watch":true}' http://localhost:8080/watch`,
        blocks: [
          item('hdr2', 1, M.record, '200'),
          item('e44', 2, M.message, '44'),
          item('e45', 3, M.message, '45'),
          item('e46', 4, M.message, '46', true),
          server(),
          browser(true),
        ],
        links: [sees('e46')],
        rows: [
          row(['—', 'head', 'new response, Last-Event-ID: 43'], 'neutral', 'open'),
          ev('44', '{"sku":"A1","price":44}'),
          ev('45', '{"sku":"A1","price":45}'),
          ev('46', '{"sku":"A1","price":46}', 'live', 'last id'),
        ],
      },
    ],
  },
  takeaways: [
    'Server-sent events are one HTTP response with Content-Type text/event-stream that the server never finishes.',
    'An event is field lines (data, event, id, retry) ended by a blank line; lines starting with a colon are comments, useful as keep-alives.',
    "After a network error the browser reconnects on its own and sends Last-Event-ID; replaying from that id is the server's job.",
    'Events go one way, server to browser. Over HTTP/1.1 each stream holds one of the 6 connections a browser allows per domain.',
  ],
  further: [
    {
      label: 'WHATWG HTML: server-sent events',
      href: 'https://html.spec.whatwg.org/multipage/server-sent-events.html',
    },
    { label: 'MDN: EventSource', href: 'https://developer.mozilla.org/en-US/docs/Web/API/EventSource' },
  ],
};

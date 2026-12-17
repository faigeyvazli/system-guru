import type { Block } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: two timelines, one tile per 5 seconds. Back row: when a new message reaches the server (m41…m44).
 * Front row: the browser's requests (r1…r5 short polls, l1 and l2 long polls); a long poll is one wide block
 * that covers the time it is held open. The browser and the server stand behind as pillars.
 */

const REQ_Y = 3;
const TIMES = ['0s', '5s', '10s', '15s', '20s', '25s', '30s', '35s'];

const browser = (focus = false) => pillar('browser', 1.4, -1.7, 'browser', { kind: M.consumer, focus });
const server = (focus = false) => pillar('server', 5.4, -1.7, 'server', { kind: M.producer, focus });

/** A request on the front row, at tile n. */
const req = (id: string, n: number, kind: Block['kind'], label: string, focus = false) =>
  tup(id, n, kind, label, { y0: REQ_Y, focus });

/** A request held open from tile `from` to tile `to`, drawn as one wide block. */
const held = (id: string, from: number, to: number, kind: Block['kind'], label: string, focus = false): Block => ({
  id,
  x: from - 1 + 0.14,
  y: REQ_Y + 0.14,
  w: to - from + 0.72,
  kind,
  label,
  focus,
});

/** A message reaching the server, on the back row at tile n. */
const msg = (id: string, n: number, kind: Block['kind'], label: string, focus = false) =>
  tup(id, n, kind, label, { focus });

const r1 = req('r1', 1, M.message, '200');
const r2 = req('r2', 2, M.gone, 'none');
const r3 = req('r3', 3, M.gone, 'none');
const m41 = msg('m41', 1, M.message, 'm41');

const q1 = row(['#1', '0 s', '200 OK', 'm41'], 'live', 'data');
const q2 = row(['#2', '5 s', '200 OK', '[] nothing new'], 'neutral', 'empty');
const q3 = row(['#3', '10 s', '200 OK', '[] nothing new'], 'neutral', 'empty');

export const lesson: Lesson = {
  slug: 'polling',
  module: 'realtime',
  title: 'Asking again and again',
  summary:
    'A page wants new chat messages the moment they exist, but only the browser can start an HTTP request. Watch it ask on a timer, then ask once and wait. This is polling and long polling.',
  minutes: 9,
  versions: 'RFC 9110 and RFC 6202 (checked 2026-12)',
  prerequisites: ['Calling a service vs leaving it a message', 'Running a curl command'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 8, rows: 1, label: 'server · new messages', colLabels: TIMES },
      { x: 0, y: REQ_Y, cols: 8, rows: 1, label: 'browser · requests', colLabels: TIMES },
    ],
    legend: legend(
      ['consumer', 'browser'],
      ['producer', 'server'],
      ['message', 'answer with data'],
      ['gone', 'empty answer'],
      ['parked', 'waiting on the server'],
      ['inflight', 'request held open'],
    ),
    inspector: {
      title: 'Requests',
      hint: 'what <code>curl -i</code> shows for each request; times are examples',
      columns: ['request', 'sent', 'answer', 'note'],
    },
    steps: [
      {
        title: 'Only the browser can ask',
        body: `<p>HTTP works one way round: the client sends a request, the server sends back one response, and that exchange is over. A server cannot open a connection to a browser that sits behind a home router or a phone network.</p>
<p>So a chat page that wants new messages has to ask for them. At 0 s it asks for everything after message 40 and gets <code>m41</code> back. Until it asks again, it learns nothing.</p>`,
        code: `curl -i 'http://localhost:8080/messages?after=40'
# HTTP/1.1 200 OK
# ETag: "v41"
# [{"id":41,"text":"hi"}]`,
        blocks: [m41, r1, browser(true), server()],
        links: [
          { id: 'ask1', from: 'browser', to: 'r1', kind: 'points' },
          { id: 'got41', from: 'm41', to: 'r1', kind: 'points' },
        ],
        rows: [q1],
      },
      {
        title: 'Ask every five seconds',
        body: `<p>The simplest fix is <em>polling</em>: the page repeats the same request on a timer, here every 5 seconds, and shows whatever comes back.</p>
<p>Each request is a complete HTTP exchange: a request line, headers, a response with its own headers. At 5 s and at 10 s nobody has written anything, so the server answers with an empty list. The browser cannot tell in advance which answers will be empty, so it has to ask every time.</p>`,
        code: `# every 5 seconds
curl -s 'http://localhost:8080/messages?after=41'
# []`,
        blocks: [m41, r1, r2, r3, browser(), server()],
        links: [{ id: 'ask3', from: 'browser', to: 'r3', kind: 'points' }],
        rows: [q1, q2, q3],
      },
      {
        title: 'Most answers are empty',
        body: `<p>One poll every 5 seconds is 720 requests an hour per open tab. If the room gets 10 messages in that hour, 710 answers say nothing new. With 10,000 tabs open, the server answers 2,000 requests a second to say "nothing".</p>
<p>A <em>conditional request</em> makes the empty answers smaller: the page sends back the <code>ETag</code> it last saw, and the server replies <code>304 Not Modified</code> with no body. It is cheaper, but it is still a full round trip.</p>`,
        code: `curl -i -H 'If-None-Match: "v41"' \\
  'http://localhost:8080/messages?after=41'
# HTTP/1.1 304 Not Modified
# ETag: "v41"`,
        blocks: [m41, r1, r2, r3, req('r4', 4, M.gone, '304', true), browser(), server()],
        links: [{ id: 'ask4', from: 'browser', to: 'r4', kind: 'points' }],
        rows: [q1, q2, q3, row(['#4', '15 s', '304 Not Modified', 'no body'], 'neutral', 'empty')],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'The browser polls every 5 seconds. What is the longest a new message can wait on the server before the page gets it?',
          options: [
            'Almost 5 seconds, one interval',
            'About 2.5 seconds, half an interval',
            'Almost 10 seconds, two intervals',
          ],
          answer: 0,
          explain:
            'A message written just after a poll is answered waits for the next poll, so the delay can be anything up to the interval, here 5 seconds.',
        },
        title: 'The message waits its turn',
        body: `<p>At 16 s someone writes <code>m42</code>. The server has it, but it cannot hand it over: the last request was answered at 15 s. The message sits on the server until the browser asks again at 20 s, 4 seconds late.</p>
<p>That is the cost of polling: the <em>latency</em>, the delay between a message existing and the reader seeing it, can be anything up to the polling interval. A shorter interval means less delay and more empty requests.</p>`,
        code: `curl -s 'http://localhost:8080/messages?after=41'
# [{"id":42,"text":"lunch?"}]
# written at 16 s, read at 20 s`,
        blocks: [
          m41,
          msg('m42', 4, M.message, 'm42', true),
          r1,
          r2,
          r3,
          req('r4', 4, M.gone, '304'),
          req('r5', 5, M.message, '200', true),
          browser(),
          server(),
        ],
        links: [{ id: 'got42', from: 'm42', to: 'r5', kind: 'points' }],
        rows: [
          q1,
          q2,
          q3,
          row(['#4', '15 s', '304 Not Modified', 'm42 not written yet'], 'neutral', 'empty'),
          row(['#5', '20 s', '200 OK', 'm42, 4 s after it was written'], 'warning', 'late'),
        ],
      },
      {
        title: 'Ask once and wait',
        body: `<p>Turn it around. In <em>long polling</em> the browser sends a request and the server does not answer at once. It holds the request open until a message arrives or a timeout passes, and only then responds.</p>
<p>A new clock starts here. At 0 s the browser asks for messages after <code>m42</code>. Nothing exists yet, so the request stays open: no empty answers, no traffic, only a connection that waits.</p>`,
        code: `# this example API holds the request for up to 30 s
curl -s --max-time 40 \\
  'http://localhost:8080/messages?after=42&wait=30'
# (no output yet: the server is holding the request)`,
        blocks: [held('l1', 1, 2, M.inflight, 'held', true), browser(), server()],
        links: [{ id: 'askL1', from: 'browser', to: 'l1', kind: 'points' }],
        rows: [row(['long #1', '0 s', '—', 'waiting for a message'], 'new', 'held')],
      },
      {
        title: 'The answer leaves at once',
        body: `<p>At 8 s <code>m43</code> is written. The server has a request waiting, so it answers immediately with the message. The delay is now the network time, not a polling interval.</p>
<p>The response is complete, so that request is finished. The browser sends the next long poll straight away, asking for messages after <code>m43</code>, and the server holds that one too. There is almost always one request waiting.</p>`,
        code: `curl -s --max-time 40 \\
  'http://localhost:8080/messages?after=42&wait=30'
# [{"id":43,"text":"yes"}]     returned at 8 s

# the next one, sent at once:
curl -s --max-time 40 \\
  'http://localhost:8080/messages?after=43&wait=30'`,
        blocks: [
          msg('m43', 2, M.message, 'm43', true),
          held('l1', 1, 2, M.message, '200'),
          held('l2', 3, 8, M.inflight, 'held', true),
          browser(),
          server(),
        ],
        links: [
          { id: 'got43', from: 'm43', to: 'l1', kind: 'points' },
          { id: 'askL2', from: 'browser', to: 'l2', kind: 'points' },
        ],
        rows: [
          row(['long #1', '0 s', '200 OK at 8 s', 'm43, no delay'], 'live', 'data'),
          row(['long #2', '8 s', '—', 'waiting for a message'], 'new', 'held'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt: 'Nobody writes anything for the next 30 seconds while the second long poll is held. What happens?',
          options: [
            'The server keeps holding it until a message arrives',
            'The browser cancels it and polls every 5 seconds',
            'The server answers empty and the browser asks again',
          ],
          answer: 2,
          explain:
            'Proxies and servers on the way time out long requests, so the server ends a held request after its own timeout, here 30 seconds, and the browser sends a new long poll at once.',
        },
        title: 'A quiet room: the timeout',
        body: `<p>Nothing happens for 30 seconds. The server gives up waiting and answers the second request with no data, here <code>204 No Content</code>, and the browser asks again.</p>
<p>Why not wait forever? Proxies and load balancers between the two close connections that stay idle too long. RFC 6202 (2011) gives 300 seconds as a browser's default timeout, reports tests that worked with up to 120, and calls 30 seconds a safer value.</p>`,
        code: `curl -s -o /dev/null -w '%{http_code} after %{time_total}s\\n' \\
  --max-time 40 'http://localhost:8080/messages?after=43&wait=30'
# 204 after 30.004512s`,
        blocks: [
          msg('m43', 2, M.message, 'm43'),
          held('l1', 1, 2, M.message, '200'),
          held('l2', 3, 8, M.gone, '204', true),
          browser(),
          server(),
        ],
        rows: [
          row(['long #1', '0 s', '200 OK at 8 s', 'm43, no delay'], 'live', 'data'),
          row(['long #2', '8 s', '204 at 38 s', 'timeout, ask again'], 'neutral', 'timeout'),
        ],
      },
      {
        title: 'Every waiting tab holds a connection',
        body: `<p>Long polling trades empty answers for open connections. RFC 6202 points out that for each client the server holds both a TCP connection and an HTTP request open. With 10,000 tabs, that is 10,000 requests waiting, even when the room is silent.</p>
<p>Each message still travels as a full HTTP response with headers, followed by a fresh request. The next lesson keeps one response open and streams many messages through it.</p>`,
        code: `# on the server (Linux): connections open on port 8080
ss -Htn state established '( sport = :8080 )' | wc -l
# 10000`,
        blocks: [
          msg('m43', 2, M.message, 'm43'),
          held('l1', 1, 2, M.message, '200'),
          held('l2', 3, 8, M.gone, '204'),
          browser(),
          server(true),
        ],
        rows: [
          row(['short, every 5 s', '2,000 per s', 'mostly empty', 'up to 5 s late'], 'warning', 'polling'),
          row(['long, 30 s timeout', 'about 333 per s', 'held open', '10,000 waiting'], 'new', 'long poll'),
        ],
      },
    ],
  },
  takeaways: [
    'HTTP only lets the browser ask, so a page that wants new data either asks on a timer or asks and waits.',
    'Short polling sends most requests for nothing and delivers each message up to one interval late.',
    'Long polling holds each request until there is data or a timeout, about 30 seconds, and the browser asks again at once.',
    'Long polling costs a held connection and request per waiting client, and a full HTTP exchange per message.',
  ],
  further: [
    {
      label: 'RFC 6202: long polling and streaming in HTTP',
      href: 'https://www.rfc-editor.org/rfc/rfc6202.html',
    },
    {
      label: 'RFC 9110: conditional requests and 304',
      href: 'https://www.rfc-editor.org/rfc/rfc9110.html#name-304-not-modified',
    },
    { label: 'curl manual', href: 'https://curl.se/docs/manpage.html' },
  ],
};

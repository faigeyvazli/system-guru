import type { Block } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: one connection drawn as two lanes, one tile per frame in the order sent. Back lane: what the browser
 * sends to the server (q1, b1…b5). Front lane: what the server sends to the browser (a1, s1…s6). Server text
 * frames are labelled with the chat message id they carry. After the drop a new connection starts (q2, a2) and
 * s4, s5 move into it.
 */

const UP_Y = 0;
const DOWN_Y = 3;

const browser = (focus = false) => pillar('browser', 1.4, -1.7, 'browser', { kind: M.consumer, focus });
const server = (focus = false) => pillar('server', 5.6, -1.7, 'server', { kind: M.producer, focus });

/** A frame the browser sends (back lane), at tile n. */
const up = (id: string, n: number, kind: Block['kind'], label: string, focus = false) =>
  tup(id, n, kind, label, { y0: UP_Y, focus });
/** A frame the server sends (front lane), at tile n. */
const down = (id: string, n: number, kind: Block['kind'], label: string, focus = false) =>
  tup(id, n, kind, label, { y0: DOWN_Y, focus });

const q1 = up('q1', 1, M.record, 'GET');
const a1 = down('a1', 1, M.record, '101');
const b1 = up('b1', 2, M.message, 'join');
const s1 = down('s1', 2, M.message, '41');
const s2 = down('s2', 3, M.message, '42');
const b2 = up('b2', 3, M.message, 'hi');
const s3 = down('s3', 4, M.key, 'ping');
const b3 = up('b3', 4, M.key, 'pong');

const UP = 'to server';
const DOWN = 'to browser';
const fq1 = row([UP, 'GET /chat, Upgrade: websocket', 'HTTP text'], 'neutral', 'HTTP');
const fa1 = row([DOWN, '101 Switching Protocols', 'HTTP text'], 'neutral', 'HTTP');
const fb1 = row([UP, 'text {"join":"room-42"}', '81 92 + 4-byte mask …'], 'live', 'masked');
const fs1 = row([DOWN, 'text message 41', '81 …'], 'live', 'text');
const fs2 = row([DOWN, 'text message 42', '81 …'], 'live', 'text');

export const lesson: Lesson = {
  slug: 'websockets',
  module: 'realtime',
  title: 'Both directions on one connection',
  summary:
    'One HTTP request asks to change protocol; after the answer, both sides send small frames whenever they like, over the same connection, until one says goodbye. Watch the handshake, the frames, a heartbeat, a dropped line and a clean close. This is WebSockets.',
  minutes: 11,
  versions: 'RFC 6455 (checked 2026-12)',
  prerequisites: ['Asking again and again', 'A response that never ends'],
  scene: {
    floors: [
      { x: 0, y: UP_Y, cols: 8, rows: 1, label: 'browser → server' },
      { x: 0, y: DOWN_Y, cols: 8, rows: 1, label: 'server → browser' },
    ],
    legend: legend(
      ['consumer', 'browser'],
      ['producer', 'server'],
      ['record', 'HTTP handshake'],
      ['message', 'data frame'],
      ['key', 'ping or pong'],
      ['gone', 'lost or closing'],
    ),
    inspector: {
      title: 'Frames on the connection',
      hint: 'byte values follow the examples in RFC 6455, section 5.7',
      columns: ['direction', 'frame', 'first bytes'],
    },
    steps: [
      {
        title: 'It starts as an HTTP request',
        body: `<p>A <em>WebSocket</em> is a connection on which browser and server can both send messages at any time. It begins as a normal HTTP/1.1 GET with two extra headers that ask to switch protocols: <code>Upgrade: websocket</code> and <code>Connection: Upgrade</code>.</p>
<p>The browser also sends <code>Sec-WebSocket-Version: 13</code>, its <code>Origin</code>, and <code>Sec-WebSocket-Key</code>: 16 random bytes in base64, fresh for each connection. In JavaScript all of this is one line, <code>new WebSocket('wss://…/chat')</code>.</p>`,
        code: `curl -i -N --http1.1 \\
  -H 'Connection: Upgrade' -H 'Upgrade: websocket' \\
  -H 'Sec-WebSocket-Version: 13' \\
  -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' \\
  http://localhost:8080/chat`,
        blocks: [up('q1', 1, M.record, 'GET', true), browser(true), server()],
        links: [{ id: 'ask', from: 'browser', to: 'q1', kind: 'points' }],
        rows: [fq1],
      },
      {
        title: '101 Switching Protocols',
        body: `<p>A server that agrees answers <code>101 Switching Protocols</code>. To prove it really read a WebSocket request, it appends a fixed string from the RFC to the key, hashes the result with SHA-1 and sends the base64 back as <code>Sec-WebSocket-Accept</code>. The browser checks it.</p>
<p>This exchange is the <em>opening handshake</em>. From here on the TCP connection no longer carries HTTP; it carries WebSocket frames, in both directions, until it closes.</p>`,
        code: `printf '%s' 'dGhlIHNhbXBsZSBub25jZQ==258EAFA5-E914-47DA-95CA-C5AB0DC85B11' \\
  | openssl dgst -sha1 -binary | openssl base64
# s3pPLMBiTxaQ9kYGzzhZRbK+xOo=
# HTTP/1.1 101 Switching Protocols
# Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=`,
        blocks: [q1, down('a1', 1, M.record, '101', true), browser(), server(true)],
        links: [{ id: 'accept', from: 'server', to: 'a1', kind: 'points' }],
        rows: [fq1, fa1],
      },
      {
        title: 'Frames in both directions',
        body: `<p>Data now travels in <em>frames</em>: a header of 2 to 14 bytes, then the payload. The first byte holds an opcode, <code>1</code> for text and <code>2</code> for binary; the next byte or bytes hold the length.</p>
<p>Neither side waits for the other. The browser sends <code>{"join":"room-42"}</code>; the server sends chat messages 41 and 42 the moment they exist, with no request in between. One open connection replaces all the polling.</p>`,
        code: `# a server text frame with the payload "Hello"
printf '\\x81\\x05Hello' | xxd
# 00000000: 8105 4865 6c6c 6f   ..Hello
# 81 = final frame, opcode 1 (text); 05 = 5 bytes`,
        blocks: [
          q1,
          a1,
          up('b1', 2, M.message, 'join', true),
          down('s1', 2, M.message, '41', true),
          down('s2', 3, M.message, '42', true),
          browser(),
          server(),
        ],
        links: [{ id: 'send42', from: 'server', to: 's2', kind: 'points' }],
        rows: [fq1, fa1, fb1, fs1, fs2],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'Every frame the browser sends is XORed with 4 random bytes that travel in its header. What is that for?',
          options: [
            'So page scripts cannot pick the bytes a proxy sees',
            'To hide the message from anyone on the network',
            'To let the server check the frame was not damaged',
          ],
          answer: 0,
          explain:
            'The key travels with the frame, so it hides nothing; it stops a script from writing bytes that a proxy could mistake for an HTTP request.',
        },
        title: 'Browser frames are masked',
        body: `<p>Every frame from the browser to the server must be <em>masked</em>: its payload is XORed with 4 random bytes that travel in the header. Frames from the server are not masked.</p>
<p>The reason is the proxies on the way. A script in the page cannot choose the exact bytes on the wire, so it cannot make its messages look like an HTTP request that tricks a cache. A server that receives an unmasked frame from a client must close the connection.</p>`,
        code: `# the same "Hello", sent by a browser with mask 37 fa 21 3d
printf '\\x81\\x85\\x37\\xfa\\x21\\x3d\\x7f\\x9f\\x4d\\x51\\x58' | xxd
# 00000000: 8185 37fa 213d 7f9f 4d51 58
# 85 = mask bit set + length 5`,
        blocks: [
          q1,
          a1,
          up('b1', 2, M.message, 'join', true),
          s1,
          s2,
          up('b2', 3, M.message, 'hi', true),
          browser(),
          server(),
        ],
        links: [{ id: 'sendhi', from: 'browser', to: 'b2', kind: 'points' }],
        rows: [fq1, fa1, fb1, fs1, fs2, row([UP, 'text {"text":"hi"}', '81 8d + 4-byte mask …'], 'live', 'masked')],
      },
      {
        title: 'Ping and pong',
        body: `<p>A quiet connection sends nothing, so neither side can tell a silent peer from a dead one. A <em>ping</em> is a control frame, opcode <code>9</code>; whoever receives it must answer with a pong, opcode <code>A</code>, carrying the same payload.</p>
<p>Many servers ping on a timer and close connections that stop answering. The browser answers pings by itself; page JavaScript has no way to send one, so apps that want a heartbeat from the page send ordinary messages.</p>`,
        code: `printf '\\x89\\x05Hello' | xxd   # ping from the server
# 00000000: 8905 4865 6c6c 6f   ..Hello
# the browser answers 8a 85 + mask + "Hello" (pong)`,
        blocks: [
          q1,
          a1,
          b1,
          s1,
          s2,
          b2,
          down('s3', 4, M.key, 'ping', true),
          up('b3', 4, M.key, 'pong', true),
          browser(),
          server(),
        ],
        links: [{ id: 'pong', from: 's3', to: 'b3', kind: 'points' }],
        rows: [
          fs2,
          row([DOWN, 'ping "Hello"', '89 05 48 65 6c 6c 6f'], 'key', 'ping'),
          row([UP, 'pong "Hello"', '8a 85 37 fa 21 3d …'], 'key', 'pong'),
        ],
      },
      {
        title: 'When the line just dies',
        body: `<p>The laptop closes. No goodbye is sent; the TCP connection is gone. The server writes messages 43 and 44 into a socket that leads nowhere, and they are lost.</p>
<p>When the browser notices, it reports close code <em>1006</em>, which means "closed abnormally": no close frame was received. The RFC reserves 1006 for that report; no endpoint may send it. The server may not notice for a while, until a ping goes unanswered.</p>`,
        code: `# on the server (Linux): is the TCP connection still listed?
ss -tn state established '( sport = :8080 )'
# it can be, until a ping times out or TCP gives up`,
        blocks: [
          q1,
          a1,
          b1,
          s1,
          s2,
          b2,
          s3,
          b3,
          down('s4', 5, M.gone, '43', true),
          down('s5', 6, M.gone, '44', true),
          browser(true),
          server(),
        ],
        rows: [
          fs2,
          row([DOWN, 'text message 43', 'written, never arrived'], 'dead', 'lost'),
          row([DOWN, 'text message 44', 'written, never arrived'], 'dead', 'lost'),
        ],
      },
      {
        ask: {
          kind: 'pick',
          prompt:
            'The page reconnects, and its first frame names the last message it received. Which frame on this stage carried that message?',
          answer: 's2',
          explain:
            'Messages 43 and 44 never arrived, so the page asks for everything after 42, and the server replays 43 and 44 from its own store.',
        },
        title: 'Reconnecting is your job',
        body: `<p>The protocol has no resume, and a closed <code>WebSocket</code> object stays closed. The page must create a new one, which means a fresh key and a new handshake, usually after a short, growing delay.</p>
<p>The page also has to say what it already has. Here its first frame is a sync request, <code>{"after":42}</code>, and the server replays 43 and 44 from its own store. Without message ids and that store, both messages are gone for good.</p>`,
        code: `openssl rand -base64 16   # a fresh Sec-WebSocket-Key
# 9kQ1Xb4bF3pDqGkY0rVYwA==   (random each time)`,
        blocks: [
          up('q2', 1, M.record, 'GET'),
          down('a2', 1, M.record, '101'),
          up('b4', 2, M.message, 'sync', true),
          down('s4', 2, M.message, '43', true),
          down('s5', 3, M.message, '44', true),
          browser(),
          server(),
        ],
        links: [{ id: 'replay', from: 'b4', to: 's4', kind: 'points' }],
        rows: [
          row([UP, 'new handshake, new key', 'HTTP text'], 'neutral', 'HTTP'),
          row([UP, 'text {"after":42}', '81 8c + mask …'], 'live', 'sync'),
          row([DOWN, 'text message 43', '81 …'], 'live', 'replayed'),
          row([DOWN, 'text message 44', '81 …'], 'live', 'replayed'),
        ],
      },
      {
        title: 'Closing politely',
        body: `<p>When the user leaves the room, the page calls <code>ws.close(1000)</code>. The browser sends a close frame, opcode <code>8</code>, whose first two payload bytes are a status code: <code>1000</code> means a normal closure.</p>
<p>The server answers with its own close frame, and after this <em>closing handshake</em> the server closes the TCP connection first. Both sides know the other has stopped sending, and nothing is cut off mid-message.</p>`,
        code: `printf '\\x88\\x02\\x03\\xe8' | xxd
# 00000000: 8802 03e8
# 88 = close; 03e8 = 1000, normal closure
# (from a browser the frame is also masked)`,
        blocks: [
          up('q2', 1, M.record, 'GET'),
          down('a2', 1, M.record, '101'),
          up('b4', 2, M.message, 'sync'),
          down('s4', 2, M.message, '43'),
          down('s5', 3, M.message, '44'),
          up('b5', 3, M.gone, '1000', true),
          down('s6', 4, M.gone, '1000', true),
          browser(),
          server(),
        ],
        links: [{ id: 'closeReply', from: 'b5', to: 's6', kind: 'points' }],
        rows: [
          row([UP, 'close 1000', '88 82 + mask …'], 'dead', 'close'),
          row([DOWN, 'close 1000', '88 02 03 e8'], 'dead', 'close'),
        ],
      },
    ],
  },
  takeaways: [
    'A WebSocket starts as an HTTP/1.1 GET with Upgrade: websocket; the server answers 101 and a Sec-WebSocket-Accept derived from the key.',
    'After the handshake both sides send frames at any time; frames from the browser are masked, frames from the server are not.',
    'Ping and pong frames tell a quiet connection from a dead one; the browser answers pings itself.',
    'There is no built-in resume: the page reconnects with a new handshake and tells the server which message it saw last.',
  ],
  further: [
    { label: 'RFC 6455: The WebSocket Protocol', href: 'https://www.rfc-editor.org/rfc/rfc6455.html' },
    { label: 'MDN: WebSocket', href: 'https://developer.mozilla.org/en-US/docs/Web/API/WebSocket' },
  ],
};

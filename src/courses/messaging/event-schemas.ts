import type { Block, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: the back floor is one subject in a schema registry, orders-value, one tile per version (sch1…sch3,
 * labelled with the schema id the registry gave it). The front floor is the Kafka topic orders, one tile per
 * offset (m0…m3, labelled with the schema id written into the message). Pillars: checkout (producer), billing
 * (a consumer still on version 1) and email (a consumer on version 2).
 */

const REG_X = 0;
const TOPIC_Y = 3;

const checkout = (focus = false) => pillar('checkout', -1.4, TOPIC_Y + 0.1, 'checkout', { kind: M.producer, focus });
const billing = (focus = false) => pillar('billing', 6.6, TOPIC_Y + 0.1, 'billing', { kind: M.consumer, focus });
const email = (focus = false) => pillar('email', 4.9, 0.1, 'email', { kind: M.consumer, focus });

const schema = (v: number, label: string, kind: Block['kind'] = M.record, focus = false) =>
  tup(`sch${v}`, v, kind, label, { x0: REG_X, focus });
const msg = (o: number, id: number, focus = false) => tup(`m${o}`, o + 1, M.message, `id${id}`, { y0: TOPIC_Y, focus });

const pts = (from: string, to: string): Link => ({ id: `${from}-${to}`, from, to, kind: 'points' });
const sees = (from: string, to: string): Link => ({ id: `${from}-${to}`, from, to, kind: 'sees' });

const reg = (url: string) => `http://localhost:8081/${url}`;
const CT = '-H "Content-Type: application/vnd.schemaregistry.v1+json"';

export const lesson: Lesson = {
  slug: 'event-schemas',
  module: 'events',
  title: 'Changing an event without breaking readers',
  summary:
    'Producers and consumers of an event deploy on different days, and old messages stay in the topic. Watch a schema registry number each version of an event, a field with a default go through, and a removed field get refused once the subject demands full compatibility. These are schemas, compatibility modes and a schema registry.',
  minutes: 11,
  versions: 'Confluent Schema Registry (Confluent Platform 8.4), Avro 1.12, Kafka 4.2 to 4.4',
  prerequisites: ['One event, many listeners', 'A topic is a set of append-only files'],
  scene: {
    floors: [
      { x: REG_X, y: 0, cols: 4, rows: 1, label: 'registry · orders-value', colLabels: ['v1', 'v2', 'v3', 'v4'] },
      {
        x: 0,
        y: TOPIC_Y,
        cols: 6,
        rows: 1,
        label: 'kafka · orders · p0',
        colLabels: ['0', '1', '2', '3', '4', '5'],
      },
    ],
    legend: legend(
      ['record', 'schema version'],
      ['message', 'message'],
      ['inflight', 'tested only'],
      ['gone', 'rejected'],
      ['producer', 'producer'],
      ['consumer', 'consumer'],
    ),
    inspector: {
      title: 'Schemas and readers',
      hint: 'from the Schema Registry REST API; fields as in each Avro schema',
      columns: ['item', 'schema', 'detail'],
    },
    steps: [
      {
        title: 'Writers and readers ship apart',
        body: `<p>Checkout publishes <code>OrderPlaced</code>; billing and email read it. The three teams deploy on different days, and Kafka keeps old messages for days, so a topic holds messages written by several versions of checkout and read by several versions of each consumer.</p>
<p>They can only agree through a <em>schema</em>: a written description of the event's fields and their types. Here it is an Avro schema with two fields, both required.</p>`,
        code: `cat order-placed.avsc
# {"type": "record", "name": "OrderPlaced",
#  "fields": [{"name": "orderId", "type": "long"},
#             {"name": "totalCents", "type": "long"}]}`,
        blocks: [checkout(true), billing(true), email(true)],
        rows: [
          row(['OrderPlaced v1', 'Avro record', 'orderId, totalCents'], 'neutral', 'draft'),
          row(['billing, email', 'v1', 'read orderId and totalCents'], 'neutral', 'readers'),
        ],
      },
      {
        title: 'Kafka never looks inside',
        body: `<p>A Kafka broker stores each message value as bytes and never parses it. Nothing in Apache Kafka stops checkout from writing bytes that billing cannot read; Kafka has no schema registry of its own.</p>
<p>A <em>schema registry</em> is a separate service that stores every version of a schema and gives each a number. This lesson uses Confluent Schema Registry, which supports Avro, Protobuf and JSON Schema. Versions of one topic's value schema live under the subject <code>orders-value</code>.</p>`,
        code: `curl -X POST ${CT} \\
  --data "{\\"schema\\": $(jq -Rs . < order-placed.avsc)}" \\
  ${reg('subjects/orders-value/versions')}
# {"id":1,"version":1,…}`,
        blocks: [checkout(true), schema(1, 'id 1', M.record, true), billing(), email()],
        rows: [row(['orders-value v1', 'id 1', 'orderId, totalCents'], 'chunk', 'registered')],
      },
      {
        title: 'Each message names its schema',
        body: `<p>Checkout's serializer looks up the schema's id and writes it in front of every message: by default a zero byte, then the 4-byte schema id, then the Avro data. The fields' names are not in the message at all.</p>
<p>Billing's deserializer reads the id, fetches that schema from the registry and decodes the data with it. The schema a message was <em>written with</em> always travels with it, as a number.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --from-beginning --max-messages 1 | xxd | head -1
# 00000000: 0000 0000 01…   byte 0 is 0, bytes 1-4 are schema id 1`,
        blocks: [checkout(), schema(1, 'id 1'), msg(0, 1, true), msg(1, 1, true), billing(true), email()],
        links: [pts('m1', 'sch1'), sees('billing', 'm0')],
        rows: [
          row(['offset 0, 1', 'id 1', 'byte 0, then 00 00 00 01, then data'], 'live', 'written'),
          row(['billing', 'v1', 'looks up id 1 in the registry'], 'live', 'reads'),
        ],
      },
      {
        title: 'A new field with a default',
        body: `<p>Checkout adds <code>currency</code> with the default <code>"EUR"</code>. Email upgrades first and reads offsets 0 and 1, written with version 1: Avro fills in the default for the missing field. That is <em>backward compatibility</em>: a consumer using the new schema can read data written with the previous one.</p>
<p>Before registering, the team asks the registry to test version 2 against the latest version. It passes, and is registered as id 2.</p>`,
        code: `# order-placed-v2.avsc adds {"name": "currency", "type": "string", "default": "EUR"}
curl -X POST ${CT} \\
  --data "{\\"schema\\": $(jq -Rs . < order-placed-v2.avsc)}" \\
  ${reg('compatibility/subjects/orders-value/versions/latest')}
# {"is_compatible":true}`,
        blocks: [
          checkout(),
          schema(1, 'id 1'),
          schema(2, 'id 2', M.record, true),
          msg(0, 1),
          msg(1, 1),
          msg(2, 2, true),
          billing(),
          email(true),
        ],
        links: [pts('m2', 'sch2'), sees('email', 'm0')],
        rows: [
          row(['orders-value v2', 'id 2', 'orderId, totalCents, currency'], 'chunk', 'registered'),
          row(['email', 'v2', 'reads id 1 data, currency = "EUR"'], 'live', 'backward'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'Billing still reads with version 1. It meets offset 2, written with id 2, which has a <code>currency</code> field. What happens?',
          options: [
            'Billing fails on the unknown field',
            'The registry rewrites it to version 1',
            'Avro skips <code>currency</code>, billing carries on',
          ],
          answer: 2,
          explain:
            "Avro resolves the writer's schema against the reader's and ignores a field the reader does not have, so billing reads <code>orderId</code> and <code>totalCents</code> as before.",
        },
        title: 'Old readers keep working',
        body: `<p>Billing has not upgraded and still reads with version 1. It now meets offsets 2 and 3, written with id 2. Avro ignores a field the reader's schema does not have, so billing skips <code>currency</code> and carries on.</p>
<p>That is <em>forward compatibility</em>: data written with the new schema can be read by consumers using the previous one. Adding or removing a field that has a default is both, which the registry calls fully compatible.</p>`,
        code: `curl -s ${reg('subjects/orders-value/versions')}
# [1,2]`,
        blocks: [
          checkout(),
          schema(1, 'id 1'),
          schema(2, 'id 2'),
          msg(0, 1),
          msg(1, 1),
          msg(2, 2),
          msg(3, 2, true),
          billing(true),
          email(),
        ],
        links: [pts('m3', 'sch2'), sees('billing', 'm2')],
        rows: [
          row(['billing', 'v1', 'reads id 2 data, ignores currency'], 'live', 'forward'),
          row(['email', 'v2', 'reads id 1 and id 2 data'], 'live', 'backward'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'Version 3 drops <code>totalCents</code>, which has no default. The subject is still in the default mode, <code>BACKWARD</code>. Does the compatibility test pass?',
          options: [
            'No: billing would lose a required field',
            'Yes: new readers just ignore it in old data',
            'No: removing any field is refused',
          ],
          answer: 1,
          explain:
            '<code>BACKWARD</code> only checks that a reader on version 3 can read data from version 2, and a reader ignores fields it lacks, so the test passes even though billing would break.',
        },
        title: 'Removing a field breaks old readers',
        body: `<p>Version 3 drops <code>totalCents</code>, which has no default. New readers are fine: they ignore it in old data. But billing, still on version 1, would get messages without a field it requires and no default to fill in, and fail.</p>
<p>The registry's default mode only checks the first direction, so this test passes. A rename is the same trap: Avro matches fields by name, so renaming is removing one field and adding another.</p>`,
        code: `# order-placed-v3.avsc: orderId, currency (no totalCents)
curl -X POST ${CT} \\
  --data "{\\"schema\\": $(jq -Rs . < order-placed-v3.avsc)}" \\
  ${reg('compatibility/subjects/orders-value/versions/latest')}
# {"is_compatible":true}   under the default, BACKWARD`,
        blocks: [
          checkout(),
          schema(1, 'id 1'),
          schema(2, 'id 2'),
          schema(3, 'test', M.inflight, true),
          msg(0, 1),
          msg(1, 1),
          msg(2, 2),
          msg(3, 2),
          billing(true),
          email(),
        ],
        rows: [
          row(['orders-value v3?', '—', 'orderId, currency'], 'new', 'tested'),
          row(['billing on v1', 'v1', 'would fail: totalCents missing'], 'dead', 'breaks'),
        ],
      },
      {
        title: 'Pick a mode by upgrade order',
        body: `<p>A subject's <em>compatibility mode</em> says which check the registry runs. <code>BACKWARD</code>, the default, means upgrade consumers before producers. <code>FORWARD</code> means producers first. <code>FULL</code> requires both, so either side can deploy first. <code>NONE</code> turns checks off.</p>
<p>Each mode checks only against the latest version; the <code>_TRANSITIVE</code> variants check against every version. Billing cannot promise to upgrade first, so the team sets <code>FULL</code> on <code>orders-value</code>.</p>`,
        code: `curl -X PUT ${CT} \\
  --data '{"compatibility": "FULL"}' \\
  ${reg('config/orders-value')}
# {"compatibility":"FULL"}`,
        blocks: [
          checkout(),
          schema(1, 'id 1', M.record, true),
          schema(2, 'id 2', M.record, true),
          msg(0, 1),
          msg(1, 1),
          msg(2, 2),
          msg(3, 2),
          billing(),
          email(),
        ],
        rows: [
          row(['BACKWARD', 'default', 'new readers read old data'], 'neutral', 'mode'),
          row(['FORWARD', '—', 'old readers read new data'], 'neutral', 'mode'),
          row(['FULL', 'orders-value', 'both: deploy in any order'], 'live', 'set'),
        ],
      },
      {
        title: 'The registry refuses version 3',
        body: `<p>Checkout tries to register version 3 again. Under <code>FULL</code> the registry rejects it with HTTP 409 Conflict, so version 3 never gets an id and checkout's serializer has no id to write. No message billing cannot read reaches the topic.</p>
<p>To retire <code>totalCents</code>, first ship schemas in which it has a default, to every reader. Once each reader can fill it in, removing it is a fully compatible change.</p>`,
        code: `curl -s -o /dev/null -w "%{http_code}\\n" -X POST ${CT} \\
  --data "{\\"schema\\": $(jq -Rs . < order-placed-v3.avsc)}" \\
  ${reg('subjects/orders-value/versions')}
# 409`,
        blocks: [
          checkout(true),
          schema(1, 'id 1'),
          schema(2, 'id 2'),
          schema(3, '409', M.gone, true),
          msg(0, 1),
          msg(1, 1),
          msg(2, 2),
          msg(3, 2),
          billing(),
          email(),
        ],
        links: [sees('billing', 'm3'), sees('email', 'm3')],
        rows: [
          row(['orders-value v3', '—', 'removes totalCents'], 'dead', '409'),
          row(['latest version', 'id 2', 'what checkout keeps writing'], 'chunk', 'latest'),
          row(['billing, email', 'v1, v2', 'both still read every message'], 'live', 'safe'),
        ],
      },
    ],
  },
  takeaways: [
    'Producers and consumers deploy at different times and old messages stay in the topic, so every change to an event must be readable by both old and new code.',
    'Kafka stores bytes and checks nothing. A schema registry, a separate service, stores numbered schema versions; each message carries its schema id.',
    'Adding or removing a field that has a default is fully compatible. Removing a required field or renaming one breaks consumers still on the old schema.',
    'BACKWARD (the Confluent default) means upgrade consumers first, FORWARD producers first, FULL either order; the registry refuses a version that breaks the subject’s mode.',
  ],
  further: [
    {
      label: 'Confluent: schema evolution and compatibility',
      href: 'https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html',
    },
    {
      label: 'Confluent: wire format and serializers',
      href: 'https://docs.confluent.io/platform/current/schema-registry/fundamentals/serdes-develop/index.html',
    },
    {
      label: 'Confluent: Schema Registry REST API',
      href: 'https://docs.confluent.io/platform/current/schema-registry/develop/api.html',
    },
    { label: 'Apache Avro: schema resolution', href: 'https://avro.apache.org/docs/++version++/specification/' },
  ],
};

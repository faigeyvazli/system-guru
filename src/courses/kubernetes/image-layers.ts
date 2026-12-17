import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: two floors. The back floor holds the layers of the image `demo`, bottom to top from left to right: L1
 * (busybox's files), L2 (RUN echo hello > /hi.txt), L3 (RUN rm /bin/vi), then the container's writable upper layer
 * `rw`. The front floor is the container's merged view of `/`, one tile per file, each under the layer it comes
 * from: /bin/sh (L1), /hi.txt (L2), /bin/vi (deleted by L3) and /etc/passwd (L1, copied up later). Images stand as
 * pillars behind the layers. The layer floor has no label or numbers, because arrows from files to layers cross
 * its front strip. Digests and paths are examples.
 */

const VIEW_Y = 3;

type Layer = 'L1' | 'L2' | 'L3';
const layer = (n: 1 | 2 | 3, focus = false) => tup(`L${n}`, n, K.layer, `L${n}`, { focus });
const layers = (count: 1 | 3, focus: Layer[] = []): Block[] =>
  ([1, 2, 3] as const).slice(0, count).map((n) => layer(n, focus.includes(`L${n}`)));
const upper = (focus = false) => tup('rw', 4, K.pod, 'rw', { focus });

const image = (id: 'busybox' | 'demo', focus = false) =>
  id === 'busybox'
    ? pillar(id, 0, -2.8, id, { kind: K.object, h: 1.2, focus })
    : pillar(id, 2.8, -1.4, id, { kind: K.object, h: 1.2, focus });

type FileState = 'read' | 'copied' | 'deleted';
const FILE_TILE = { sh: 1, hi: 2, vi: 3, pswd: 4 } as const;
type FileId = keyof typeof FILE_TILE;
const FILE_KIND = { read: K.layer, copied: K.pod, deleted: K.gone } as const;
const fileBlock = (id: FileId, state: FileState = 'read', focus = false): Block =>
  tup(`f-${id}`, FILE_TILE[id], FILE_KIND[state], id, { y0: VIEW_Y, focus });

const to = (from: string, target: string): Link => ({ id: `${from}-${target}`, from, to: target, kind: 'points' });

const r = (cells: [string, string, string], state: InspectorRow['state'], pill: string) => row(cells, state, pill);
const layerRows: InspectorRow[] = [
  r(['L1', 'busybox:1.36 files', 'sha256:3d24…'], 'frozen', 'read-only'),
  r(['L2', 'RUN echo hello > /hi.txt', 'sha256:8a1e…'], 'frozen', 'read-only'),
  r(['L3', 'RUN rm /bin/vi', 'sha256:c09b…'], 'frozen', 'read-only'),
];

export const lesson: Lesson = {
  slug: 'image-layers',
  module: 'containers',
  title: 'An image is a stack of layers',
  summary:
    'Build a two-line image, list its layers by digest, see two images share one, then start a container and watch writes and deletes land in a thin layer of its own. These are image layers and the overlay filesystem.',
  minutes: 10,
  versions: 'Docker 25 and later, OCI image spec 1.1',
  prerequisites: ['A container is a process with walls'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 4, rows: 1, numbers: false },
      { x: 0, y: VIEW_Y, cols: 4, rows: 1, label: 'merged view of /', colLabels: ['sh', 'hi.txt', 'vi', 'passwd'] },
    ],
    legend: legend(['object', 'image'], ['layer', 'read-only'], ['pod', 'writable'], ['gone', 'deleted']),
    inspector: {
      title: 'Layers and files',
      hint: 'from <code>docker image inspect</code> and <code>docker diff</code>; digests are examples',
      columns: ['name', 'what it holds', 'detail'],
    },
    steps: [
      {
        title: 'An image is a list',
        body: `<p>Lesson 1 showed busybox's files as the container's <code>/</code>. Those files come from an image, and an image is not one disk file. It is an ordered list of <em>layers</em>, each a tar archive of files, plus a small JSON config with settings such as the command to run.</p>
<p>The busybox image has one layer. <code>docker image inspect</code> names it by its SHA-256 digest: a 64-character hash of the layer's contents. Change one byte of the layer and the digest changes.</p>`,
        code: `docker pull busybox:1.36
docker image inspect -f '{{json .RootFS.Layers}}' busybox:1.36
# ["sha256:3d24ee258efc…"]   one layer (digest is an example)`,
        blocks: [image('busybox', true), ...layers(1, ['L1'])],
        links: [to('busybox', 'L1')],
        rows: [layerRows[0]],
      },
      {
        title: 'Each build step adds one',
        body: `<p>Build an image <code>FROM busybox</code> with two <code>RUN</code> lines. Each <code>RUN</code>, <code>COPY</code> or <code>ADD</code> instruction runs, and the files it changed become one new layer on top. Here L2 holds the new <code>/hi.txt</code>, and L3 records that <code>/bin/vi</code> was removed.</p>
<p>Instructions such as <code>CMD</code> or <code>ENV</code> change only the config and add no layer. <code>docker history</code> lists every instruction, newest first, with the size of the layer it made.</p>`,
        code: `docker build -t demo - <<'EOF'
FROM busybox:1.36
RUN echo hello > /hi.txt
RUN rm /bin/vi
CMD ["sleep", "3600"]
EOF
docker history demo
# one row per instruction, newest first: CMD (0B), the two RUN layers, then busybox's own rows`,
        blocks: [image('busybox'), image('demo', true), ...layers(3, ['L2', 'L3'])],
        links: [to('demo', 'L3')],
        rows: layerRows,
      },
      {
        title: 'A manifest lists the layers',
        body: `<p>How does a registry or a node know which layers make up <code>demo</code>? Through its <em>manifest</em>: a JSON document that lists the config and every layer, bottom first, each by media type, size and digest. The OCI image spec defines this format, and Docker, containerd and every registry use it.</p>
<p><code>docker save</code> writes an image in that layout: the config, the manifest and every layer sit under <code>blobs/sha256/</code>, each named by its own digest. A compressed layer has a different digest from its unpacked tar, the one <code>docker image inspect</code> shows.</p>`,
        code: `docker save demo | tar -t
# blobs/sha256/1c3f…   (config, manifest and layers; names are examples)
# blobs/sha256/…
# index.json
# manifest.json
# oci-layout`,
        blocks: [image('busybox'), image('demo', true), ...layers(3)],
        links: [to('demo', 'L3')],
        rows: [r(['manifest', 'config + L1, L2, L3', 'by digest'], 'key', 'object'), ...layerRows],
      },
      {
        title: 'Same digest, stored once',
        body: `<p>Because a layer's name is the hash of its contents, storage is <em>content-addressed</em>: two images that use the same layer name the same digest, and the node keeps one copy. <code>demo</code> and <code>busybox</code> both start with L1, so it is on disk once.</p>
<p>A pull checks each digest first and downloads only the layers it lacks; the others show <code>Already exists</code>. This is why images built from a common base share most of their bytes on a node.</p>`,
        code: `docker image inspect -f '{{index .RootFS.Layers 0}}' busybox:1.36 demo
# sha256:3d24ee258efc…
# sha256:3d24ee258efc…   the same layer`,
        blocks: [image('busybox', true), image('demo', true), ...layers(3, ['L1'])],
        links: [to('busybox', 'L1'), to('demo', 'L1')],
        rows: [
          r(['busybox:1.36', 'L1', 'sha256:3d24…'], 'frozen', 'shared'),
          r(['demo', 'L1, L2, L3', 'sha256:3d24… first'], 'frozen', 'shared'),
        ],
      },
      {
        title: 'Overlay stacks them into one',
        body: `<p>Start a container from <code>demo</code>. The runtime mounts an <em>overlay filesystem</em> (overlayfs) as its <code>/</code>: the image layers become read-only lower directories, and one new, empty directory becomes the writable upper layer, <code>rw</code>. The container sees one merged tree.</p>
<p>Every container gets its own upper layer, while all containers of an image read the same lower ones. Starting a container copies no image files: the runtime only makes an empty directory and mounts the stack.</p>`,
        code: `docker run -d --name box demo
docker exec box head -1 /proc/mounts
# overlay / overlay rw,relatime,lowerdir=…:…:…,upperdir=…/diff,workdir=…/work 0 0
#   (the paths depend on the setup)`,
        blocks: [image('demo'), ...layers(3), upper(true), fileBlock('sh'), fileBlock('hi'), fileBlock('pswd')],
        rows: [...layerRows, r(['rw', 'upper layer of box', 'empty'], 'live', 'writable')],
      },
      {
        title: 'A read finds the top copy',
        ask: {
          kind: 'pick',
          prompt: 'The container runs <code>cat /hi.txt</code>. Which layer does overlayfs read the file from?',
          answer: 'L2',
          explain:
            'Overlayfs looks from the top down, and the first layer that has the path wins: <code>rw</code> and L3 have no <code>/hi.txt</code>, L2 does.',
        },
        body: `<p>To open a file, overlayfs looks from the top down: the upper layer first, then L3, L2 and L1. The first layer that has the path wins, and the file is read straight from that layer's directory.</p>
<p><code>/hi.txt</code> comes from L2. <code>/bin/sh</code> and <code>/etc/passwd</code> come from busybox's L1. Nothing is copied for a read, so a hundred containers of one image read the same bytes on disk and share them in the page cache.</p>`,
        code: `docker exec box cat /hi.txt
# hello      (from L2)
docker exec box ls /bin/sh
# /bin/sh    (from L1)`,
        blocks: [
          image('demo'),
          ...layers(3, ['L1', 'L2']),
          upper(),
          fileBlock('sh', 'read', true),
          fileBlock('hi', 'read', true),
          fileBlock('pswd'),
        ],
        links: [to('f-sh', 'L1'), to('f-hi', 'L2')],
        rows: [
          r(['/hi.txt', 'hello', 'found in L2'], 'frozen', 'read'),
          r(['/bin/sh', 'busybox binary', 'found in L1'], 'frozen', 'read'),
          r(['/etc/passwd', 'user list', 'found in L1'], 'frozen', 'read'),
        ],
      },
      {
        title: 'A write copies the file up',
        ask: {
          kind: 'choose',
          prompt:
            'A process appends one line to <code>/etc/passwd</code>, which comes from L1. What does overlayfs do?',
          options: [
            'Changes the file in L1 in place',
            'Copies the whole file to <code>rw</code>',
            'Puts only the new line in <code>rw</code>',
          ],
          answer: 1,
          explain:
            'Lower layers are read-only, so opening a lower file for writing first copies the whole file into the upper layer, and the write changes that copy.',
        },
        body: `<p>Lower layers are never changed. When a process opens <code>/etc/passwd</code> for writing, overlayfs first does a <em>copy-up</em>: it copies the whole file from L1 into the upper layer, and the write goes to that copy. From then on, the copy in <code>rw</code> hides the one in L1.</p>
<p>The cost grows with the file: one appended line to a 1 GB file copies 1 GB. Databases keep their data in volumes for this reason. <code>docker diff</code> lists what the upper layer holds: <code>C</code> for changed.</p>`,
        code: `docker exec box sh -c 'echo app:x:1000:1000::/tmp:/bin/sh >> /etc/passwd'
docker diff box
# C /etc
# C /etc/passwd`,
        blocks: [
          image('demo'),
          ...layers(3),
          upper(true),
          fileBlock('sh'),
          fileBlock('hi'),
          fileBlock('pswd', 'copied', true),
        ],
        links: [to('f-pswd', 'rw')],
        rows: [
          r(['/etc/passwd', 'user list + app', 'copied up to rw'], 'live', 'changed'),
          r(['/etc/passwd in L1', 'the original', 'hidden, unchanged'], 'frozen', 'read-only'),
        ],
      },
      {
        title: 'A delete leaves a whiteout',
        body: `<p>A file in L2 cannot be removed from L2. So <code>rm /hi.txt</code> puts a <em>whiteout</em> in the upper layer: a marker that says this path is gone. Overlayfs stops its lookup there, and the file disappears from the merged view while L2 still holds it.</p>
<p>On disk, overlayfs usually writes the whiteout as a special device file. Inside an image's tar layer, the same marker is an empty file named <code>.wh.</code> plus the name, so L3 hides <code>/bin/vi</code> with <code>/bin/.wh.vi</code>. Deleting never makes an image smaller.</p>`,
        code: `docker exec box rm /hi.txt
docker diff box
# C /etc
# C /etc/passwd
# D /hi.txt`,
        blocks: [
          image('demo'),
          ...layers(3),
          upper(),
          fileBlock('sh'),
          fileBlock('hi', 'deleted', true),
          fileBlock('vi', 'deleted', true),
          fileBlock('pswd', 'copied'),
        ],
        rows: [
          r(['/hi.txt', 'whiteout in rw', 'still in L2'], 'dead', 'deleted'),
          r(['/bin/vi', '.wh.vi in L3', 'still in L1'], 'dead', 'deleted'),
          r(['/etc/passwd', 'copy in rw', 'changed'], 'live', 'changed'),
        ],
      },
      {
        title: 'The upper layer dies too',
        body: `<p>Remove the container and its upper layer is deleted with it: the edited <code>/etc/passwd</code> and the whiteout for <code>/hi.txt</code> are gone. The image layers never changed, so a new container from <code>demo</code> starts from the same files again.</p>
<p>Kubernetes nodes that run containerd do the same with its overlayfs snapshotter, the default. When a pod's container restarts, it gets a fresh upper layer, and anything it wrote outside a volume is lost. Data that must last belongs in a volume.</p>`,
        code: `docker rm -f box
docker run --rm demo cat /hi.txt
# hello   (L2 still has it)`,
        blocks: [image('demo', true), ...layers(3), fileBlock('sh'), fileBlock('hi', 'read', true), fileBlock('pswd')],
        links: [to('f-hi', 'L2')],
        rows: [...layerRows, r(['rw', 'upper layer of box', 'removed'], 'dead', 'gone')],
      },
    ],
  },
  takeaways: [
    'An image is an ordered list of layers, each a tar archive of changed files, plus a JSON config; a manifest lists them by digest.',
    'Each RUN, COPY or ADD instruction adds a layer; CMD and ENV only change the config.',
    'Layers are named by the SHA-256 of their contents, so images that share a base keep it on disk once and pull it once.',
    'A container’s / is an overlay: read-only image layers below, one writable upper layer per container on top.',
    'Writing copies the whole file up; deleting writes a whiteout; both vanish with the container unless the data is in a volume.',
  ],
  further: [
    {
      label: 'OCI image spec: image layer filesystem changeset',
      href: 'https://github.com/opencontainers/image-spec/blob/main/layer.md',
    },
    {
      label: 'OCI image spec: image manifest',
      href: 'https://github.com/opencontainers/image-spec/blob/main/manifest.md',
    },
    {
      label: 'Overlay filesystem — Linux kernel documentation',
      href: 'https://docs.kernel.org/filesystems/overlayfs.html',
    },
    {
      label: 'Docker: OverlayFS storage driver',
      href: 'https://docs.docker.com/engine/storage/drivers/overlayfs-driver/',
    },
  ],
};

import type { Block, Floor, Link, Scene } from './types';

/**
 * IsoStage renders a Scene into an <svg> and animates between steps.
 *
 * Projection: a 2:1 dimetric ("pixel isometric") grid.
 *   screenX = (x - y) * TW/2
 *   screenY = (x + y) * TH/2 - z * ZH
 * Every block is a <g> translated to its origin, holding three faces
 * (top, left = +y side, right = +x side) and an optional upright label.
 * Movement is a CSS transform on that <g>, tweened with the Web Animations API,
 * so a reduced-motion user gets the same end state with zero duration.
 */

const TW = 64;
const TH = 32;
const ZH = 30;
const SVGNS = 'http://www.w3.org/2000/svg';
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const DURATION = 720;
/** Floor slab depth in grid units: deep enough to print a tile number on its front face. */
export const SLAB_H = 0.42;

export function project(x: number, y: number, z = 0) {
  return { x: (x - y) * (TW / 2), y: (x + y) * (TH / 2) - z * ZH };
}

export interface Solid {
  id: string;
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  h: number;
  kind: Block['kind'];
  label?: string;
  focus: boolean;
}

/** A block with every size filled in (defaults 0.72 × 0.72 × 0.6, flat kinds 0.08 tall). */
export function solid(b: Block): Solid {
  const flat = b.kind === 'redirect' || b.kind === 'pointer' || b.kind === 'future';
  return {
    id: b.id,
    x: b.x,
    y: b.y,
    z: b.z ?? 0,
    w: b.w ?? 0.72,
    d: b.d ?? 0.72,
    h: b.h ?? (flat ? 0.08 : 0.6),
    kind: b.kind,
    label: b.label,
    focus: b.focus ?? false,
  };
}

const depth = (s: Solid) => s.x + s.w / 2 + (s.y + s.d / 2) + s.z * 0.6;

/** Local SVG units per grid unit along a flat label's baseline (the x axis under the label's matrix). */
const FLAT_UNIT = 40;
/** Largest flat-label size (px). Keep in step with `font: 700 14px` on `.iso-label--flat` in src/styles/iso.css. */
export const FLAT_LABEL_MAX = 14;
/** Smallest size a lesson may rely on; tests/unit/lessons.test.ts enforces it for every flat label. */
export const FLAT_LABEL_MIN = 10;

/** Font size (px) that fits `chars` mono characters (0.6 em each) on a top face `w` units wide, with 8% margin. */
export function flatLabelSize(w: number, chars: number) {
  if (chars === 0) return FLAT_LABEL_MAX;
  const fit = (w * FLAT_UNIT * 0.92) / (chars * 0.6);
  return Math.min(FLAT_LABEL_MAX, Math.round(fit * 10) / 10);
}

function pts(list: [number, number, number][]) {
  return list
    .map(([x, y, z]) => {
      const p = project(x, y, z);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(' ');
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) {
  const node = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

const translate = (s: Solid, dy = 0) => {
  const p = project(s.x, s.y, s.z);
  return `translate(${p.x.toFixed(1)}px, ${(p.y + dy).toFixed(1)}px)`;
};

/** The scene's floors: explicit `floors`, or one floor from the `cols` / `rows` shorthand. */
export function floorsOf(scene: Scene): Floor[] {
  if (scene.floors?.length) return scene.floors;
  return [{ x: 0, y: 0, cols: scene.cols ?? 1, rows: scene.rows ?? 1, label: scene.floorLabel }];
}

export interface ScreenPoint {
  x: number;
  y: number;
}

/** One tile number printed on a slab face; `box` is its screen area for the coverage test. */
export interface FaceMark {
  side: 'front' | 'right';
  label: string;
  /** Text anchor: the middle of the label's baseline. */
  at: ScreenPoint;
  box: ScreenPoint[];
}

/**
 * Where a floor prints its tile numbers. Columns go on the slab's front face, centred under each column; on
 * multi-row floors, rows go on the slab's right face, centred beside each row. Both faces are in front of every
 * block on the floor, so no block standing on it can cover them. Baselines sit 0.08 above the slab's bottom edge.
 * The box is the label's screen area (about 7.5 px tall, 6.8 px per character, 10 px JetBrains Mono).
 */
export function faceNumberMarks(f: Floor): FaceMark[] {
  if (f.numbers === false) return [];
  const z = -SLAB_H + 0.08;
  const mark = (side: FaceMark['side'], label: string, at: ScreenPoint): FaceMark => {
    const half = (label.length * 6.8) / 2;
    return {
      side,
      label,
      at,
      box: [
        { x: at.x - half, y: at.y - 7.5 },
        { x: at.x + half, y: at.y - 7.5 },
        { x: at.x + half, y: at.y },
        { x: at.x - half, y: at.y },
      ],
    };
  };
  const front = Array.from({ length: f.cols }, (_, i) =>
    mark('front', f.colLabels?.[i] ?? String(i + 1), project(f.x + i + 0.5, f.y + f.rows + 0.3, z)),
  );
  if (f.rows === 1) return front;
  const right = Array.from({ length: f.rows }, (_, j) =>
    mark('right', f.rowLabels?.[j] ?? String(j + 1), project(f.x + f.cols + 0.3, f.y + j + 0.5, z)),
  );
  return [...front, ...right];
}

/** Fixed viewBox covering the floors and every block of every step, so nothing reframes. Pure: safe at build time. */
export function sceneViewBox(scene: Scene) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  const take = (x: number, y: number, z: number) => {
    const p = project(x, y, z);
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  };
  const box = (x: number, y: number, z: number, w: number, d: number, h: number) => {
    for (const dx of [0, w]) for (const dy of [0, d]) for (const dz of [0, h]) take(x + dx, y + dy, z + dz);
  };
  for (const f of floorsOf(scene)) box(f.x - 0.3, f.y - 0.3, -SLAB_H, f.cols + 0.6, f.rows + 0.6, SLAB_H);
  for (const step of scene.steps)
    for (const b of step.blocks) {
      const s = solid(b);
      box(s.x, s.y, s.z, s.w, s.d, s.h);
      // Upright labels sit to the right of a tall block's top corner (≈ 7.5px per mono character).
      if (s.h >= 1 && s.label) {
        const corner = project(s.x + s.w, s.y, s.z + s.h);
        maxX = Math.max(maxX, corner.x + 6 + s.label.length * 7.5);
      }
    }
  const pad = 20;
  const labelRoom = 34;
  return `${(minX - pad).toFixed(0)} ${(minY - pad - labelRoom).toFixed(0)} ${(maxX - minX + pad * 2).toFixed(0)} ${(maxY - minY + pad * 2 + labelRoom).toFixed(0)}`;
}

/** Scene JSON safe to inline in a <script type="application/json">. */
export const sceneJson = (scene: Scene) => JSON.stringify(scene).replace(/</g, '\\u003c');

interface Node {
  g: SVGGElement;
  body: SVGGElement;
  top: SVGPolygonElement;
  left: SVGPolygonElement;
  right: SVGPolygonElement;
  ring: SVGPolygonElement;
  label: SVGTextElement;
  s: Solid;
}

export class IsoStage {
  readonly svg: SVGSVGElement;
  private scene: Scene;
  private blocksLayer: SVGGElement;
  private linksLayer: SVGGElement;
  private nodes = new Map<string, Node>();
  private links = new Map<string, SVGPathElement>();
  private leaving = new Set<Element>();
  private reduced: boolean;
  private mq: MediaQueryList;
  current = -1;

  constructor(svg: SVGSVGElement, scene: Scene) {
    this.svg = svg;
    this.scene = scene;
    this.mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reduced = this.mq.matches;
    this.mq.addEventListener('change', (e) => (this.reduced = e.matches));

    svg.replaceChildren();
    svg.setAttribute('viewBox', sceneViewBox(scene));
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.classList.add('iso');

    svg.append(this.defs(), this.floor());
    this.blocksLayer = el('g', { class: 'iso-blocks' });
    this.linksLayer = el('g', { class: 'iso-links' });
    svg.append(this.blocksLayer, this.linksLayer);
  }

  private defs() {
    const defs = el('defs');
    for (const kind of ['ctid', 'sees', 'points'] as const) {
      const m = el('marker', {
        id: `iso-arrow-${kind}-${this.uid}`,
        viewBox: '0 0 10 10',
        refX: 8,
        refY: 5,
        markerWidth: 7,
        markerHeight: 7,
        orient: 'auto-start-reverse',
      });
      m.append(el('path', { d: 'M0,1 L9,5 L0,9 Z', class: `iso-arrowhead iso-arrowhead--${kind}` }));
      defs.append(m);
    }
    return defs;
  }

  private uid = Math.random().toString(36).slice(2, 8);

  /** Every floor: a slab, its tile grid, tile numbers and a label written on the floor plane. */
  private floor() {
    const g = el('g', { class: 'iso-floor', 'aria-hidden': 'true' });
    const plane = (x: number, y: number) => {
      const p = project(x, y, 0);
      return `matrix(0.8 0.4 -0.8 0.4 ${p.x.toFixed(1)} ${p.y.toFixed(1)})`;
    };
    for (const f of floorsOf(this.scene)) {
      const w = f.cols + 0.6,
        d = f.rows + 0.6,
        h = SLAB_H;
      const origin = project(f.x - 0.3, f.y - 0.3, -h);
      const slab = el('g', { transform: `translate(${origin.x} ${origin.y})` });
      slab.append(
        el('polygon', {
          class: 'iso-slab-right',
          points: pts([
            [w, 0, 0],
            [w, d, 0],
            [w, d, h],
            [w, 0, h],
          ]),
        }),
        el('polygon', {
          class: 'iso-slab-left',
          points: pts([
            [0, d, 0],
            [w, d, 0],
            [w, d, h],
            [0, d, h],
          ]),
        }),
        el('polygon', {
          class: 'iso-slab-top',
          points: pts([
            [0, 0, h],
            [w, 0, h],
            [w, d, h],
            [0, d, h],
          ]),
        }),
      );
      g.append(slab);

      for (let j = 0; j < f.rows; j++) {
        for (let i = 0; i < f.cols; i++) {
          const x = f.x + i,
            y = f.y + j;
          g.append(
            el('polygon', {
              class: 'iso-tile',
              points: pts([
                [x + 0.06, y + 0.06, 0],
                [x + 0.94, y + 0.06, 0],
                [x + 0.94, y + 0.94, 0],
                [x + 0.06, y + 0.94, 0],
              ]),
            }),
          );
        }
      }
      // Tile numbers on the slab's faces, where no block on the floor can cover them. Text runs along the face:
      // on the front face along the grid's +x axis, on the right face along its −y axis (so it is not mirrored);
      // the text's y always runs straight down the screen.
      for (const m of faceNumberMarks(f)) {
        const along = m.side === 'front' ? '0.8 0.4' : '0.8 -0.4';
        const t = el('text', {
          class: 'iso-slot',
          'text-anchor': 'middle',
          transform: `matrix(${along} 0 1 ${m.at.x.toFixed(1)} ${m.at.y.toFixed(1)})`,
        });
        t.textContent = m.label;
        g.append(t);
      }
      if (f.label) {
        const t = el('text', { class: 'iso-floor-label', transform: plane(f.x, f.y + f.rows + 0.22) });
        t.textContent = f.label;
        g.append(t);
      }
    }
    return g;
  }

  private build(s: Solid): Node {
    const g = el('g', { class: 'iso-block', 'data-id': s.id });
    const body = el('g', { class: 'iso-body' });
    const right = el('polygon', { class: 'iso-face iso-face--right' });
    const left = el('polygon', { class: 'iso-face iso-face--left' });
    const top = el('polygon', { class: 'iso-face iso-face--top' });
    const ring = el('polygon', { class: 'iso-ring' });
    const label = el('text', { class: 'iso-label', 'text-anchor': 'middle', 'dominant-baseline': 'central' });
    body.append(right, left, top, ring);
    g.append(body, label);
    const node: Node = { g, body, top, left, right, ring, label, s };
    this.shape(node, s);
    return node;
  }

  private shape(node: Node, s: Solid) {
    const { w, d, h } = s;
    node.top.setAttribute(
      'points',
      pts([
        [0, 0, h],
        [w, 0, h],
        [w, d, h],
        [0, d, h],
      ]),
    );
    node.left.setAttribute(
      'points',
      pts([
        [0, d, 0],
        [w, d, 0],
        [w, d, h],
        [0, d, h],
      ]),
    );
    node.right.setAttribute(
      'points',
      pts([
        [w, 0, 0],
        [w, d, 0],
        [w, d, h],
        [w, 0, h],
      ]),
    );
    node.ring.setAttribute(
      'points',
      pts([
        [-0.08, -0.08, h],
        [w + 0.08, -0.08, h],
        [w + 0.08, d + 0.08, h],
        [-0.08, d + 0.08, h],
      ]),
    );
    // Short blocks carry their label flat on the top face, so neighbours in a row never collide.
    // Tall blocks (pillars) get an upright label floating above them.
    const c = project(w / 2, d / 2, h);
    const flat = h < 1;
    node.label.classList.toggle('iso-label--flat', flat);
    // Inline size beats the 14px in iso.css; cleared for upright labels.
    node.label.style.fontSize = flat ? `${flatLabelSize(w, (s.label ?? '').length)}px` : '';
    if (flat) {
      node.label.setAttribute('text-anchor', 'middle');
      node.label.setAttribute('x', '0');
      node.label.setAttribute('y', '0');
      node.label.setAttribute('transform', `matrix(0.8 0.4 -0.8 0.4 ${c.x.toFixed(1)} ${c.y.toFixed(1)})`);
    } else {
      // Beside the top-right corner, so arrows leaving the pillar's top never run through the text.
      const corner = project(w, 0, h);
      node.label.removeAttribute('transform');
      node.label.setAttribute('text-anchor', 'start');
      node.label.setAttribute('x', (corner.x + 6).toFixed(1));
      node.label.setAttribute('y', (corner.y - 4).toFixed(1));
    }
    node.label.textContent = s.label ?? '';
    node.g.dataset.kind = s.kind;
    node.g.classList.toggle('is-focus', s.focus);
  }

  /** Finish anything still moving so a fast click never leaves a block mid-air. */
  private settle() {
    for (const a of this.svg.getAnimations({ subtree: true })) {
      if (a instanceof CSSAnimation) continue; // ambient loops (pulses) keep running
      a.finish();
    }
    for (const g of this.leaving) g.remove();
    this.leaving.clear();
  }

  go(index: number, opts: { instant?: boolean } = {}) {
    const step = this.scene.steps[index];
    if (!step) return;
    this.settle();
    const dur = opts.instant || this.reduced || this.current === -1 ? 0 : DURATION;
    const backwards = index < this.current;
    this.current = index;

    const next = new Map(step.blocks.map((b) => [b.id, solid(b)]));
    const animations: (() => void)[] = [];

    // Leaving blocks sink and fade.
    for (const [id, node] of this.nodes) {
      if (next.has(id)) continue;
      this.nodes.delete(id);
      this.leaving.add(node.g);
      if (dur === 0) {
        node.g.remove();
        continue;
      }
      animations.push(() => {
        const a = node.g.animate(
          [
            { transform: translate(node.s), opacity: 1 },
            { transform: translate(node.s, backwards ? -36 : 14), opacity: 0 },
          ],
          { duration: dur * 0.7, easing: EASE, fill: 'forwards' },
        );
        a.onfinish = () => {
          node.g.remove();
          this.leaving.delete(node.g);
        };
      });
    }

    // Entering and changing blocks.
    let entering = 0;
    for (const s of next.values()) {
      const node = this.nodes.get(s.id);
      if (!node) {
        const fresh = this.build(s);
        fresh.g.style.transform = translate(s);
        this.nodes.set(s.id, fresh);
        if (dur > 0) {
          const delay = dur * 0.25 + entering++ * 70;
          animations.push(() =>
            fresh.g.animate(
              [
                { transform: translate(s, backwards ? 14 : -44), opacity: 0 },
                { transform: translate(s), opacity: 1 },
              ],
              { duration: dur, delay, easing: EASE, fill: 'backwards' },
            ),
          );
        }
        continue;
      }
      const prev = node.s;
      const moved = prev.x !== s.x || prev.y !== s.y || prev.z !== s.z;
      const recoloured = prev.kind !== s.kind;
      node.s = s;
      this.shape(node, s);
      node.g.style.transform = translate(s);
      if (dur === 0) continue;
      if (moved) {
        animations.push(() =>
          node.g.animate([{ transform: translate(prev) }, { transform: translate(s) }], {
            duration: dur,
            easing: EASE,
          }),
        );
      }
      if (recoloured) {
        animations.push(() =>
          node.body.animate(
            [{ transform: 'translateY(0)' }, { transform: 'translateY(-7px)' }, { transform: 'translateY(0)' }],
            { duration: dur * 0.8, easing: EASE },
          ),
        );
      }
    }

    // Painter's order: back to front. Re-append before animating.
    [...this.nodes.values()].sort((a, b) => depth(a.s) - depth(b.s)).forEach((n) => this.blocksLayer.append(n.g));

    this.drawLinks(step.links ?? [], next, dur);
    animations.forEach((run) => run());
  }

  private drawLinks(list: Link[], solids: Map<string, Solid>, dur: number) {
    const keep = new Set<string>();
    for (const link of list) {
      const a = solids.get(link.from);
      const b = solids.get(link.to);
      if (!a || !b) continue;
      keep.add(link.id);
      const d = this.curve(a, b);
      let path = this.links.get(link.id);
      const isNew = !path;
      if (!path) {
        path = el('path', { class: `iso-link iso-link--${link.kind}` });
        path.setAttribute('marker-end', `url(#iso-arrow-${link.kind}-${this.uid})`);
        this.linksLayer.append(path);
        this.links.set(link.id, path);
      }
      path.setAttribute('d', d);
      if (isNew && dur > 0) {
        if (link.kind === 'sees') {
          path.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: dur,
            delay: dur * 0.6,
            easing: EASE,
            fill: 'backwards',
          });
        } else {
          const len = path.getTotalLength();
          path.animate(
            [
              { strokeDasharray: `${len}`, strokeDashoffset: `${len}` },
              { strokeDasharray: `${len}`, strokeDashoffset: '0' },
            ],
            { duration: dur, delay: dur * 0.6, easing: EASE, fill: 'backwards' },
          );
        }
      }
    }
    for (const [id, path] of this.links) {
      if (keep.has(id)) continue;
      this.links.delete(id);
      if (dur === 0) {
        path.remove();
        continue;
      }
      this.leaving.add(path);
      path.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur * 0.4, fill: 'forwards' }).onfinish = () => {
        path.remove();
        this.leaving.delete(path);
      };
    }
  }

  /** A quadratic arc from the top face of `a` to the top face of `b`, lifted so it clears the blocks. */
  private curve(a: Solid, b: Solid) {
    const p = project(a.x + a.w / 2, a.y + a.d / 2, a.z + a.h);
    const q = project(b.x + b.w / 2, b.y + b.d / 2, b.z + b.h);
    const lift = 30 + Math.hypot(q.x - p.x, q.y - p.y) * 0.22;
    const mx = (p.x + q.x) / 2;
    const my = Math.min(p.y, q.y) - lift;
    // Pull the end in a little so the arrowhead lands on the face, not past it.
    const t = 0.92;
    const ex = (1 - t) * (1 - t) * p.x + 2 * (1 - t) * t * mx + t * t * q.x;
    const ey = (1 - t) * (1 - t) * p.y + 2 * (1 - t) * t * my + t * t * q.y;
    return `M${p.x.toFixed(1)},${(p.y - 2).toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`;
  }
}

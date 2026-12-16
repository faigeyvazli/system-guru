import { lessonProgress, saveStep } from '../progress';
import { CODE_LABEL, CODE_NOUN, highlightCode } from '../code';
import { STATE_LABEL } from './labels';
import { IsoStage } from './stage';
import type { InspectorRow, Scene } from './types';

/**
 * Wires a [data-player] element to an IsoStage.
 *
 * Optional hooks inside the root (all found by data attribute):
 *   data-stage            <svg> the stage draws into (required)
 *   data-scene            <script type="application/json"> with the Scene (required)
 *   data-step-index       "Step 3 of 8"
 *   data-step-title       step heading
 *   data-step-body        step HTML
 *   data-step-sql         <code> for the step's statement or command
 *   data-step-sql-label   the code panel's language word ("psql", "shell")
 *   data-step-sql-wrap    hidden when a step has no code
 *   data-sql-copy         the copy button: its name says what it copies
 *   data-prev / data-next buttons
 *   data-play             play/pause toggle (aria-pressed)
 *   data-progress         element whose scaleX shows autoplay progress
 *   data-goto="n"         links (href="#step-n+1") that jump to step n (0-based); without JS they reach the static steps
 *   data-rows             <tbody> for the inspector table
 *   data-steps-fold       <details> around the step list: open at 1024px and up, folded below
 *
 * Root options: data-autoplay, data-loop, data-interval (ms), data-hash (sync #step-n),
 * data-lesson="<course>/<slug>" (save the step in localStorage and resume there; see ../progress),
 * data-code-lang (the course's code language, for steps without their own `lang`; default sql).
 */

export function mountPlayer(root: HTMLElement) {
  if (root.dataset.mounted) return;
  root.dataset.mounted = 'true';
  const $ = <T extends Element>(sel: string) => root.querySelector<T>(sel);
  const svg = $<SVGSVGElement>('[data-stage]');
  const data = $<HTMLScriptElement>('[data-scene]');
  if (!svg || !data) return;

  const scene: Scene = JSON.parse(data.textContent ?? '{}');
  const stage = new IsoStage(svg, scene);
  const total = scene.steps.length;
  const loop = root.hasAttribute('data-loop');
  const useHash = root.hasAttribute('data-hash');
  const interval = Number(root.dataset.interval ?? 7000);
  const slug = root.dataset.lesson;

  const ui = {
    index: $<HTMLElement>('[data-step-index]'),
    title: $<HTMLElement>('[data-step-title]'),
    body: $<HTMLElement>('[data-step-body]'),
    sql: $<HTMLElement>('[data-step-sql]'),
    sqlWrap: $<HTMLElement>('[data-step-sql-wrap]'),
    sqlLabel: $<HTMLElement>('[data-step-sql-label]'),
    sqlCopy: $<HTMLElement>('[data-sql-copy]'),
    prev: $<HTMLButtonElement>('[data-prev]'),
    next: $<HTMLButtonElement>('[data-next]'),
    play: $<HTMLButtonElement>('[data-play]'),
    progress: $<HTMLElement>('[data-progress]'),
    rows: $<HTMLTableSectionElement>('[data-rows]'),
    gotos: [...root.querySelectorAll<HTMLElement>('[data-goto]')],
    narrative: $<HTMLElement>('[data-narrative]'),
  };

  let current = -1;
  let timer: Animation | null = null;
  let playing = false;

  const rowKey = (r: InspectorRow) => r.cells[0] ?? '';

  function renderRows(i: number) {
    if (!ui.rows) return;
    const rows = scene.steps[i].rows ?? [];
    const before = new Map((scene.steps[current]?.rows ?? []).map((r) => [rowKey(r), JSON.stringify(r)]));
    ui.rows.replaceChildren(
      ...rows.map((r) => {
        const tr = document.createElement('tr');
        tr.dataset.state = r.state;
        if (current !== -1 && before.get(rowKey(r)) !== JSON.stringify(r)) tr.classList.add('is-changed');
        for (const v of r.cells) {
          const td = document.createElement('td');
          td.textContent = v;
          tr.append(td);
        }
        const td = document.createElement('td');
        const pill = document.createElement('span');
        pill.className = 'state-pill';
        pill.textContent = r.label ?? STATE_LABEL[r.state];
        td.append(pill);
        tr.append(td);
        return tr;
      }),
    );
  }

  function show(i: number, opts: { instant?: boolean; fromHash?: boolean } = {}) {
    i = Math.max(0, Math.min(total - 1, i));
    if (i === current) return;
    const step = scene.steps[i];
    stage.go(i, { instant: opts.instant });
    renderRows(i);
    current = i;
    if (slug) saveStep(slug, i, total);

    if (ui.index) ui.index.textContent = `Step ${i + 1} of ${total}`;
    if (ui.title) ui.title.textContent = step.title;
    if (ui.body) ui.body.innerHTML = step.body;
    const lang = step.lang ?? (root.dataset.codeLang === 'shell' ? 'shell' : 'sql');
    if (ui.sql) ui.sql.innerHTML = step.code ? highlightCode(step.code, lang) : '';
    if (ui.sqlWrap) ui.sqlWrap.hidden = !step.code;
    if (ui.sqlLabel) ui.sqlLabel.textContent = CODE_LABEL[lang];
    ui.sqlCopy?.setAttribute('aria-label', `Copy ${CODE_NOUN[lang]}`);
    if (ui.prev) ui.prev.disabled = i === 0 && !loop;
    if (ui.next) ui.next.disabled = i === total - 1 && !loop;
    ui.gotos.forEach((b) => {
      const on = Number(b.dataset.goto) === i;
      b.classList.toggle('is-current', on);
      if (on) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
      b.classList.toggle('is-done', Number(b.dataset.goto) < i);
    });
    if (ui.narrative && !opts.instant) {
      ui.narrative.animate(
        [
          { opacity: 0, transform: 'translateY(6px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 320, easing: 'ease-out' },
      );
    }
    if (useHash && !opts.fromHash) history.replaceState(null, '', `#step-${i + 1}`);
    if (playing) restartTimer();
  }

  const step = (delta: number) => {
    const n = current + delta;
    if (loop) show((n + total) % total);
    else show(n);
  };

  function restartTimer() {
    timer?.cancel();
    // Without a visible progress bar, animate a detached element: same timing, no DOM cost.
    const bar = ui.progress ?? document.createElement('div');
    timer = bar.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
      duration: interval,
      easing: 'linear',
    });
    timer.onfinish = () => {
      if (!playing) return;
      if (!loop && current === total - 1) return setPlaying(false);
      step(1);
    };
  }

  function setPlaying(on: boolean) {
    playing = on;
    ui.play?.setAttribute('aria-pressed', String(on));
    ui.play?.setAttribute('aria-label', on ? 'Pause walkthrough' : 'Play walkthrough');
    root.classList.toggle('is-playing', on);
    if (on) restartTimer();
    else {
      timer?.cancel();
      timer = null;
    }
  }

  ui.prev?.addEventListener('click', () => {
    setPlaying(false);
    step(-1);
  });
  ui.next?.addEventListener('click', () => {
    setPlaying(false);
    step(1);
  });
  ui.play?.addEventListener('click', () => {
    if (!playing && !loop && current === total - 1) show(0);
    setPlaying(!playing);
  });
  ui.gotos.forEach((b) =>
    b.addEventListener('click', (e) => {
      // Step in place; show() updates the hash with replaceState, so the link's own navigation is not needed.
      e.preventDefault();
      setPlaying(false);
      show(Number(b.dataset.goto));
    }),
  );

  if (useHash) {
    document.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('dialog[open]')) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowRight') {
        setPlaying(false);
        step(1);
      } else if (e.key === 'ArrowLeft') {
        setPlaying(false);
        step(-1);
      }
    });
    window.addEventListener('hashchange', () => {
      const m = location.hash.match(/^#step-(\d+)$/);
      if (m) show(Number(m[1]) - 1, { fromHash: true });
    });
  }

  // Start at #step-n if the URL has one, else where the reader left an unfinished lesson, else at step 1.
  const fromHash = useHash ? location.hash.match(/^#step-(\d+)$/) : null;
  const saved = slug ? lessonProgress(slug) : undefined;
  const start = fromHash ? Number(fromHash[1]) - 1 : saved && !saved.done ? saved.step : 0;
  show(start, { instant: true, fromHash: true });
  root.classList.add('is-ready');

  // The step list is folded on narrow screens and always open on wide ones.
  const fold = root.querySelector<HTMLDetailsElement>('[data-steps-fold]');
  if (fold) {
    const wide = matchMedia('(min-width: 1024px)');
    const sync = () => (fold.open = wide.matches);
    sync();
    wide.addEventListener('change', sync);
  }

  // Autoplay only while the player is on screen, and never under reduced motion.
  if (root.hasAttribute('data-autoplay') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !root.hasAttribute('data-user-paused')) setPlaying(true);
      else if (!entry.isIntersecting) setPlaying(false);
    });
    io.observe(root);
    ui.play?.addEventListener('click', () => {
      if (playing) root.removeAttribute('data-user-paused');
      else root.setAttribute('data-user-paused', '');
    });
  }
}

export function mountAllPlayers() {
  document.querySelectorAll<HTMLElement>('[data-player]').forEach(mountPlayer);
}

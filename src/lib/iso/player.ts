import { lessonProgress, saveStep } from '../progress';
import { saveAnswer } from '../quiz';
import { CODE_LABEL, CODE_NOUN, highlightCode } from '../code';
import { STATE_LABEL } from './labels';
import { LETTERS, blockName, feedbackHtml, isRight } from './question';
import { IsoStage } from './stage';
import { stepsFor } from './whatif';
import type { InspectorRow, Question, Scene } from './types';

/**
 * Wires a [data-player] element to an IsoStage.
 *
 * Optional hooks inside the root (all found by data attribute):
 *   data-stage            <svg> the stage draws into (required)
 *   data-scene            <script type="application/json"> with the Scene (required)
 *   data-step-index       "Step 3 of 8"
 *   data-step-title       step heading
 *   data-step-body        step HTML
 *   data-step-sql         <code> for the step's statement or command; its <pre> parent gets the aria-label "psql code"
 *   data-step-sql-label   the code panel's language word ("psql", "shell")
 *   data-step-sql-wrap    hidden when a step has no code
 *   data-sql-copy         the copy button: its name says what it copies
 *   data-prev / data-next buttons
 *   data-play             play/pause toggle (aria-pressed)
 *   data-progress         element whose scaleX shows autoplay progress
 *   data-goto="n"         links (href="#step-n+1") that jump to step n (0-based); without JS they reach the static steps
 *   data-rows             <tbody> for the inspector table
 *   data-steps-fold       <details> around the step list: folded by its own inline script, opened by the reader
 *   data-question-tpl     <template> with the question panel and the feedback line (lessons only)
 *   data-whatif-option="0|1"  what-if switch buttons (aria-pressed); data-whatif-kicker  shown on value 1
 *
 * Root options: data-autoplay, data-loop, data-interval (ms), data-hash (sync #step-n),
 * data-lesson="<course>/<slug>" (save the step in localStorage and resume there; see ../progress),
 * data-code-lang (the course's code language, for steps without their own `lang`; default sql).
 */

/** Numbers question prompts, so each has a unique id for the stage's aria-labelledby. */
let promptIds = 0;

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
  /** The lesson's own steps. scene.steps holds the version on stage: the what-if switch swaps it (IsoStage reads the same object). */
  const own = scene.steps;
  let which: 0 | 1 = 0;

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
    questionTpl: $<HTMLTemplateElement>('[data-question-tpl]'),
    whatif: [...root.querySelectorAll<HTMLButtonElement>('[data-whatif-option]')],
    whatifKicker: $<HTMLElement>('[data-whatif-kicker]'),
  };

  let current = -1;
  let timer: Animation | null = null;
  let playing = false;
  /** The open question: the step it leads into, and its panel. Only lessons (data-lesson) ask. */
  let asking: { n: number; q: Question; panel: HTMLElement } | null = null;

  const rowKey = (r: InspectorRow) => r.cells[0] ?? '';

  /** The rows on screen, to mark what changed. Null before the first render. */
  let shownRows: InspectorRow[] | null = null;

  function renderRows(i: number) {
    if (!ui.rows) return;
    const rows = scene.steps[i].rows ?? [];
    const before = new Map((shownRows ?? []).map((r) => [rowKey(r), JSON.stringify(r)]));
    ui.rows.replaceChildren(
      ...rows.map((r) => {
        const tr = document.createElement('tr');
        tr.dataset.state = r.state;
        if (shownRows && before.get(rowKey(r)) !== JSON.stringify(r)) tr.classList.add('is-changed');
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
    shownRows = rows;
  }

  function show(i: number, opts: { instant?: boolean; fromHash?: boolean; redraw?: boolean } = {}) {
    const refocus = closeQuestion();
    i = Math.max(0, Math.min(total - 1, i));
    if (i === current && !opts.redraw) return;
    root.querySelector('.feedback')?.remove();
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
    // The scrolling <pre> around the code is named for its language too ("psql code"); see CodeBlock.astro.
    ui.sql?.parentElement?.setAttribute('aria-label', `${CODE_LABEL[lang]} code`);
    ui.sqlCopy?.setAttribute('aria-label', `Copy ${CODE_NOUN[lang]}`);
    if (ui.prev) ui.prev.disabled = i === 0 && !loop;
    if (ui.next) ui.next.disabled = i === total - 1 && !loop;
    // A question that closed with focus left it on Next; at the last step Next is disabled, so Prev takes it.
    if (refocus && ui.next?.disabled) ui.prev?.focus();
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

  /** One step on (Next, →, the play timer): ask first when that step has a question. Again while asking skips it. */
  function forward() {
    if (asking) return skip();
    const n = current + 1;
    const q = slug && which === 0 && n < total ? scene.steps[n].ask : undefined;
    if (q) ask(n, q);
    else step(1);
  }

  /**
   * Take the question down. When focus was in its panel or on a pickable block, both about to lose it, move focus
   * to Next so the reader keeps their place. Returns whether it did.
   */
  function closeQuestion(): boolean {
    if (!asking) return false;
    const active = document.activeElement;
    const hadFocus = !!active && (asking.panel.contains(active) || svg!.contains(active));
    asking.panel.remove();
    if (ui.narrative) ui.narrative.hidden = false;
    stage.setPickable(false);
    asking = null;
    if (hadFocus) ui.next?.focus();
    return hadFocus;
  }

  function skip() {
    if (!asking) return;
    const { n } = asking;
    show(n);
  }

  /** Step names in the step bar and the step list follow the version on stage. */
  function nameSteps() {
    ui.gotos.forEach((b) => {
      const n = Number(b.dataset.goto);
      const title = scene.steps[n]?.title;
      if (!title) return;
      const tip = b.querySelector('.stepbar__tip');
      if (tip) {
        b.setAttribute('aria-label', `Step ${n + 1}: ${title}`);
        const num = tip.querySelector('.stepbar__n');
        tip.replaceChildren(...(num ? [num] : []), ` ${title}`);
      } else if (b.lastElementChild) b.lastElementChild.textContent = title;
    });
  }

  /**
   * Flip the what-if switch: swap the step list and redraw the current step in place, so the stage morphs. A step
   * both values share is left alone. An open question closes unanswered. A flip from the switch keeps focus on the
   * pressed button; `redraw: false` leaves the redraw to the caller. Returns whether it flipped.
   */
  function flip(to: 0 | 1, opts: { redraw?: boolean; fromSwitch?: boolean } = {}): boolean {
    if (to === which || !scene.whatIf) return false;
    const moved = closeQuestion();
    which = to;
    const was = scene.steps[current];
    scene.steps = stepsFor({ ...scene, steps: own }, to);
    ui.whatif.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.whatifOption) === to)));
    if (ui.whatifKicker) ui.whatifKicker.hidden = to === 0;
    nameSteps();
    if (opts.redraw !== false && scene.steps[current] !== was) show(current, { redraw: true });
    // Browsers differ on whether a click focuses a button (Safari does not), and closing a question moves focus to Next.
    if (opts.fromSwitch && (moved || !ui.whatif.includes(document.activeElement as HTMLButtonElement))) {
      ui.whatif.find((b) => Number(b.dataset.whatifOption) === to)?.focus();
    }
    return true;
  }

  function answer(value: number | string) {
    if (!asking) return;
    const { n, q } = asking;
    const right = isRight(q, value);
    if (slug) saveAnswer(slug, n, right);
    show(n);
    const fb = ui.questionTpl?.content.querySelector('[data-q-feedback]')?.cloneNode(true) as HTMLElement | undefined;
    const text = fb?.querySelector('[data-q-feedback-text]');
    if (!fb || !text || !ui.narrative) return;
    fb.dataset.feedback = right ? 'right' : 'wrong';
    text.innerHTML = feedbackHtml(q, right, scene, n);
    ui.narrative.prepend(fb);
    // The answer button is gone with its panel: put focus where the reader reads on.
    fb.focus();
  }

  function ask(n: number, q: Question) {
    setPlaying(false);
    const panel = ui.questionTpl?.content.querySelector('[data-q-panel]')?.cloneNode(true) as HTMLElement | undefined;
    if (!panel || !ui.narrative) return step(1);
    const $q = <T extends Element>(sel: string) => panel.querySelector<T>(sel)!;
    $q('[data-q-kicker]').textContent = `Question · before step ${n + 1}`;
    const prompt = $q<HTMLElement>('[data-q-prompt]');
    prompt.innerHTML = q.prompt;
    prompt.id = `question-prompt-${++promptIds}`;
    const options = $q<HTMLOListElement>('[data-q-options]');
    const hint = $q<HTMLElement>('[data-q-hint]');
    const touch = matchMedia('(pointer: coarse)').matches;
    if (q.kind === 'choose') {
      hint.remove();
      (q.options ?? []).forEach((html, i) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'question__option';
        const letter = document.createElement('span');
        letter.className = 'question__letter';
        letter.textContent = LETTERS[i];
        const words = document.createElement('span');
        words.innerHTML = html;
        button.append(letter, words);
        button.addEventListener('click', () => answer(i));
        const li = document.createElement('li');
        li.append(button);
        options.append(li);
      });
    } else {
      options.remove();
      hint.textContent = touch ? 'Tap a block on the stage.' : 'Click a block on the stage, or use Tab and Enter.';
      const before = new Map(scene.steps[n - 1].blocks.map((b) => [b.id, b]));
      // The prompt names the stage while the reader picks.
      stage.setPickable(true, {
        onPick: answer,
        name: (id) => {
          const b = before.get(id);
          return b ? blockName(scene, b) : id;
        },
        labelledBy: prompt.id,
      });
    }
    $q('[data-q-skip]').addEventListener('click', skip);
    ui.narrative.hidden = true;
    ui.narrative.before(panel);
    asking = { n, q, panel };
    // The stage comes before the panel in the document, so Tab from the prompt would never reach the blocks:
    // with a mouse or keyboard start on the stage group (no block chosen for the reader). On touch screens start on the prompt.
    if (q.kind === 'pick' && !touch && stage.focusStage()) return;
    prompt.focus();
  }

  // Esc closes an open question and leaves the step where it was (in the panel or on a pickable block).
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !asking) return;
    e.stopPropagation();
    closeQuestion();
    ui.next?.focus();
  });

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
      forward();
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
    forward();
  });
  ui.play?.addEventListener('click', () => {
    // Play while a question is open: show its step without an answer, then play on from there.
    if (asking) {
      skip();
      return setPlaying(true);
    }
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
  ui.whatif.forEach((b) =>
    b.addEventListener('click', () => flip(Number(b.dataset.whatifOption) === 1 ? 1 : 0, { fromSwitch: true })),
  );

  if (useHash) {
    document.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('dialog[open]')) return;
      // In the focused code panel the arrow keys scroll a long line, as they would in any scrolling box.
      if (t?.closest('[data-step-sql-pre]')) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowRight') {
        setPlaying(false);
        forward();
      } else if (e.key === 'ArrowLeft') {
        setPlaying(false);
        step(-1);
      }
    });
    window.addEventListener('hashchange', () => {
      const m = location.hash.match(/^#step-(\d+)$/);
      if (!m) return;
      // #step-N opens step N on the lesson's own value ("Try again" relies on it to ask again).
      const flipped = which === 1 && flip(0, { redraw: false });
      show(Number(m[1]) - 1, { fromHash: true, redraw: flipped });
    });
  }

  // Start at #step-n if the URL has one, else where the reader left an unfinished lesson, else at step 1.
  const fromHash = useHash ? location.hash.match(/^#step-(\d+)$/) : null;
  const saved = slug ? lessonProgress(slug) : undefined;
  const start = fromHash ? Number(fromHash[1]) - 1 : saved && !saved.done ? saved.step : 0;
  show(start, { instant: true, fromHash: true });
  root.classList.add('is-ready');

  // Autoplay only while the player is on screen, and never under reduced motion.
  if (root.hasAttribute('data-autoplay') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !root.hasAttribute('data-user-paused') && !asking) setPlaying(true);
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

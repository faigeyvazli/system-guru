/**
 * Mounts the progress map ([data-map], see CourseMap.astro): draws it with IsoStage, keeps the viewBox at the
 * "everything finished" frame so growing blocks never move the page, makes blocks links from 640px, and on every
 * progress change replaces its single step and redraws: heights change at once, a module that becomes started
 * recolours with the stage's hop, and updates that change nothing are skipped.
 */
import { IsoStage, sceneViewBox } from './iso/stage';
import type { Scene } from './iso/types';
import {
  blockId,
  fullStore,
  mapBlockName,
  mapScene,
  mapSummary,
  moduleHref,
  type MapCourse,
  type MapModule,
} from './map';
import { watchProgress, type ProgressStore } from './progress';

export function mountCourseMap() {
  const root = document.querySelector<HTMLElement>('[data-map]');
  const svg = root?.querySelector<SVGSVGElement>('[data-map-stage]');
  if (!root || !svg) return;
  const data: MapCourse[] = JSON.parse(root.querySelector('[data-map-data]')?.textContent ?? '[]');
  const byId = new Map<string, { c: MapCourse; m: MapModule }>(
    data.flatMap((c) => c.modules.map((m) => [blockId(c, m), { c, m }] as const)),
  );

  let store: ProgressStore = {};
  let scene: Scene | undefined;
  let stage: IsoStage | undefined;

  const wide = matchMedia('(min-width: 640px)');
  const links = () => {
    if (!stage) return;
    if (wide.matches) {
      stage.setPickable(true, {
        role: 'link',
        label: 'Progress map',
        name: (id) => {
          const e = byId.get(id);
          return e ? mapBlockName(e.c, e.m, store) : id;
        },
        onPick: (id, event) => {
          const e = byId.get(id);
          if (!e) return;
          const href = moduleHref(e.c, e.m);
          const aside =
            event.metaKey || event.ctrlKey || event.shiftKey || (event instanceof MouseEvent && event.button === 1);
          if (aside) window.open(href, '_blank', 'noopener');
          else location.assign(href);
        },
      });
    } else {
      stage.setPickable(false);
      svg.setAttribute('aria-label', mapSummary(data, store));
    }
  };
  wide.addEventListener('change', links);

  // watchProgress calls back at once with the saved store, then on every change (this tab or another).
  watchProgress((next) => {
    store = next;
    const built = mapScene(data, store);
    const step = built.steps[0];
    if (!scene || !stage) {
      scene = built;
      stage = new IsoStage(svg, scene);
      svg.setAttribute('viewBox', sceneViewBox(mapScene(data, fullStore(data))));
      stage.go(0, { instant: true });
      links();
      root.classList.add('is-ready');
      return;
    }
    const current = scene.steps[0].blocks;
    const same = step.blocks.every((b, i) => b.h === current[i]?.h && b.kind === current[i]?.kind);
    if (!wide.matches) svg.setAttribute('aria-label', mapSummary(data, store));
    if (same) return;
    // IsoStage.go diffs against the blocks it draws, not the previous step, so one step is enough.
    scene.steps[0] = step;
    stage.go(0);
  });
}

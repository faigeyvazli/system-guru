/**
 * Mounts the progress map ([data-map], see CourseMap.astro): draws it with IsoStage, keeps the viewBox at the
 * "everything finished" frame so growing blocks never move the page, makes blocks links from 640px, and on every
 * progress change appends a step so blocks grow with the stage's own tween.
 */
import { IsoStage, sceneViewBox } from './iso/stage';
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
import { readProgress, watchProgress } from './progress';

export function mountCourseMap() {
  const root = document.querySelector<HTMLElement>('[data-map]');
  const svg = root?.querySelector<SVGSVGElement>('[data-map-stage]');
  if (!root || !svg) return;
  const data: MapCourse[] = JSON.parse(root.querySelector('[data-map-data]')?.textContent ?? '[]');
  const byId = new Map<string, { c: MapCourse; m: MapModule }>(
    data.flatMap((c) => c.modules.map((m) => [blockId(c, m), { c, m }] as const)),
  );

  let store = readProgress();
  const scene = mapScene(data, store);
  const stage = new IsoStage(svg, scene);
  svg.setAttribute('viewBox', sceneViewBox(mapScene(data, fullStore(data))));
  stage.go(0, { instant: true });

  const wide = matchMedia('(min-width: 640px)');
  const links = () => {
    if (wide.matches) {
      stage.setPickable(true, {
        role: 'link',
        label: 'Progress map',
        name: (id) => {
          const e = byId.get(id);
          return e ? mapBlockName(e.c, e.m, store) : id;
        },
        onPick: (id) => {
          const e = byId.get(id);
          if (e) location.assign(moduleHref(e.c, e.m));
        },
      });
    } else {
      stage.setPickable(false);
      svg.setAttribute('aria-label', mapSummary(data, store));
    }
  };
  links();
  wide.addEventListener('change', links);

  // watchProgress calls back at once with the store we already drew; only later changes add a step.
  let first = true;
  watchProgress((next) => {
    if (first) {
      first = false;
      return;
    }
    store = next;
    scene.steps.push(mapScene(data, store).steps[0]);
    stage.go(scene.steps.length - 1);
    if (!wide.matches) svg.setAttribute('aria-label', mapSummary(data, store));
  });
  root.classList.add('is-ready');
}

import type { CodeLang, Scene } from '@/lib/iso/types';

export type { CodeLang };

export interface Lesson {
  slug: string;
  /** Module id from the course's modules.ts. */
  module: string;
  title: string;
  /** One sentence under the title. */
  summary: string;
  minutes: number;
  /** What the lesson was checked against, with the product name: "PostgreSQL 14 to 19", "Kafka 3.9, RabbitMQ 4.1". */
  versions: string;
  /** What the reader should already know. */
  prerequisites: string[];
  scene: Scene;
  takeaways: string[];
  /** Links to the official docs or source. */
  further: { label: string; href: string }[];
}

export interface Module {
  id: string;
  number: string;
  title: string;
  blurb: string;
  /** Titles of lessons planned for this module and not written yet (shown on a planned course's page). */
  planned?: string[];
}

export type CourseId = 'postgres' | 'messaging' | 'redis' | 'kubernetes' | 'observability';

export interface Course {
  /** Also the URL segment: /postgres/, /postgres/<slug>/. */
  id: CourseId;
  /** Two digits, the course's place on the home page. */
  number: string;
  /** Full name: "PostgreSQL internals". */
  title: string;
  /** Short name for crumbs, search results and the continue card: "PostgreSQL". */
  short: string;
  /**
   * The header wordmark's first word on this course's pages ("postgres" makes "postgresguru"). The cube beside it
   * takes the course's colours, `--brand-<id>-top|left|right` in tokens.css.
   */
  brand: string;
  /** One or two sentences for the home card and the course page. */
  summary: string;
  /** live: lessons are published. planned: the course page shows the module plan only. */
  status: 'live' | 'planned';
  /** Default language of step code; a step can override it with `lang`. */
  codeLang: CodeLang;
  /** The official documentation the lessons are checked against. */
  docs: { label: string; href: string }[];
  /** In reading order. The course page shows a module once it has a published lesson (live courses). */
  modules: Module[];
  /** Published lessons, in reading order. */
  lessons: Lesson[];
}

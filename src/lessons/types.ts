import type { Scene } from '@/lib/iso/types';

export interface Lesson {
  slug: string;
  /** Module id from src/lessons/modules.ts */
  module: string;
  title: string;
  /** One sentence under the title. */
  summary: string;
  minutes: number;
  /** PostgreSQL versions the lesson was checked against. */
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
}

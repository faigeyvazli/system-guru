import type { CourseId, CodeLang } from '@/courses/types';

/** Text fields marked HTML may use <p>, <code> and <em> only; the others may use <code> only. */
export interface Situation {
  /** Unique within its course: /practice/<course>/<slug>/. */
  slug: string;
  /** What the interviewer would say happened. */
  title: string;
  /** One or two words for the list: "Locks", "Planner". */
  topic: string;
  level: 'Mid' | 'Senior';
  /** Time to answer aloud and read the answer. */
  minutes: number;
  /** One sentence for the list. */
  summary: string;
  /** The interviewer's words (HTML). */
  prompt: string;
  /** What the interviewer puts on the table: a plan, a view's output, a table definition. */
  evidence: { label: string; text: string }[];
  /** A nudge that does not give the answer away. */
  hint: string;
  /** Points a strong answer makes, for the reader to tick. */
  covers: string[];
  /** The model answer (HTML). */
  answer: string;
  /** Statements that prove or fix it. */
  proof: { intro: string; code: string; lang?: CodeLang };
  /** A common answer that falls short, and why. */
  weak: { says: string; why: string };
  followUps: { q: string; a: string }[];
  /** Slugs of this course's lessons that explain it. */
  lessons: string[];
  /** Official docs the answer was checked against. */
  sources: { label: string; href: string }[];
}

export interface PracticeSet {
  course: CourseId;
  /** What the answers were checked against: "PostgreSQL 14 to 19". */
  versions: string;
  /** In list order. */
  situations: Situation[];
}

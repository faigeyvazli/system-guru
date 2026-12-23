import { HYPE, withoutCode, wordCount } from '@/lib/iso/question';
import type { Situation } from './types';

const tags = (html: string) => [...html.matchAll(/<\/?([a-z0-9]+)[^>]*>/gi)].map((m) => m[1].toLowerCase());

/** Everything wrong with a situation, as sentences. `lessons` holds the slugs its course has published. */
export function situationProblems(s: Situation, lessons: Set<string>): string[] {
  const out: string[] = [];
  const blocks = { prompt: s.prompt, answer: s.answer };
  const inline = [
    s.title,
    s.summary,
    s.hint,
    ...s.covers,
    s.proof.intro,
    s.weak.says,
    s.weak.why,
    ...s.followUps.flatMap((f) => [f.q, f.a]),
  ];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s.slug)) out.push(`bad slug: ${s.slug}`);
  for (const [name, html] of Object.entries(blocks)) {
    if (!html.startsWith('<p>') || !html.endsWith('</p>')) out.push(`${name} must be paragraphs`);
    if (tags(html).some((t) => !['p', 'code', 'em'].includes(t)))
      out.push(`${name} uses markup other than p, code, em`);
  }
  for (const t of inline) if (tags(t).some((x) => x !== 'code')) out.push(`only <code> markup is allowed: ${t}`);
  for (const t of [...inline, s.prompt, s.answer]) {
    if (!t.trim()) out.push('a text is empty');
    if (withoutCode(t).includes('!')) out.push(`no exclamation marks: ${t}`);
    if (HYPE.test(withoutCode(t))) out.push(`hype word: ${t}`);
  }
  if (/<code>/.test(s.title + s.summary)) out.push('title and summary are plain text');
  if (!s.evidence.length || s.evidence.some((e) => !e.label.trim() || !e.text.trim())) out.push('evidence is missing');
  if (!s.proof.code.trim()) out.push('proof code is missing');
  if (s.covers.length < 3 || s.covers.length > 6) out.push('a strong answer covers 3 to 6 points');
  if (new Set(s.covers).size !== s.covers.length) out.push('points repeat');
  const words = wordCount(s.answer);
  if (words < 80 || words > 220) out.push(`the answer is ${words} words, not 80 to 220`);
  if (s.followUps.length < 2 || s.followUps.length > 3) out.push('2 or 3 follow-ups');
  if (!s.lessons.length) out.push('no lesson explains it');
  for (const l of s.lessons) if (!lessons.has(l)) out.push(`no such lesson: ${l}`);
  if (!s.sources.length || s.sources.some((x) => !x.href.startsWith('https://'))) out.push('sources need https links');
  return out;
}

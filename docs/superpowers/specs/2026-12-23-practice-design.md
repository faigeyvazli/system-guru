# Practice: interview situations — design

Agreed 2026-12-23. A section where the reader answers an interview situation aloud, then compares with a strong answer
and grades themself. PostgreSQL first, 12 situations; the other courses follow as content only.

## Decisions

- Reveal and self-grade, not multiple choice: an interview gives no options.
- URLs: `/practice/`, `/practice/<course>/`, `/practice/<course>/<slug>/`. A course gets pages once it has situations.
- A situation is data (`src/practice/types.ts`): prompt, evidence, hint, what a strong answer covers, the model answer,
  the statement that proves it, a common weak answer and why it falls short, follow-ups, lessons, sources.
- Marks (`got` or `again`) live in localStorage under their own key. Resetting a course's reading progress leaves them.
  Checklist ticks are not saved.
- Practice takes the place of "How it works" in the header; that link stays in the footer.
- Without JavaScript the answer is printed and the controls are hidden.

## Out of scope

Search over situations, timers, typed answers, automatic grading, situations on the stage.

## Checks

`situationProblems` (`src/practice/check.ts`) holds the content rules, run by `tests/unit/practice.test.ts`; lesson links
must name live lessons. `tests/e2e/practice.spec.ts` covers reveal, marks, filter, no JavaScript and accessibility.

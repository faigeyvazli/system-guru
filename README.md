# Postgres Guru

Advanced PostgreSQL, taught with animated isometric diagrams. Each lesson steps through what the server
actually writes — heap pages, tuple versions, index pages, WAL — with the SQL for every step.

```bash
npm install
npx playwright install chromium   # once, for the end-to-end tests
npm run dev       # http://localhost:4321
npm run build     # static site in dist/
npm test          # unit tests (Vitest)
npm run verify    # types, Prettier, unit and end-to-end tests (Playwright)
```

- Lessons: every module and lesson, in reading order, is on the lessons page (`/lessons/`); the plan is in
  `docs/curriculum.md`. Each lesson is one file in `src/lessons/`, served at `/lessons/<slug>/`
- Navigation: search (⌘K or Ctrl K) opens from every page, and the Course drawer on a lesson page lists every module and lesson with your progress
- Add a lesson: see `.claude/skills/new-lesson/SKILL.md` (or run `/new-lesson` in Claude Code)
- Themes: follows the OS (light or dark); the header toggle saves a choice. Dark is the default design reference
- Project conventions for Claude Code: `CLAUDE.md`

## Third-party skills

Vendored into `.claude/skills/`, each with its own MIT licence:

| Skill                           | Source                                                  | Commit    |
| ------------------------------- | ------------------------------------------------------- | --------- |
| `ui-ux-pro-max`                 | https://github.com/nextlevelbuilder/ui-ux-pro-max-skill | `95b29e8` |
| `design-taste-frontend` (taste) | https://github.com/Leonxlnx/taste-skill                 | `952435f` |

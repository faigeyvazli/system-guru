# System Guru

How the systems behind an app work inside, taught with animated isometric diagrams. Each lesson steps through
what the system actually does, with the SQL or command for every step. Courses:

- **01 PostgreSQL internals** (live): heap pages, tuple versions, index pages, the planner, WAL, locks, replicas.
- **02 Messages and events** (live): brokers, queues and logs, pub-sub, delivery guarantees,
  orchestration and real-time updates, checked against Kafka and RabbitMQ.

```bash
npm install
npx playwright install chromium   # once, for the end-to-end tests
npm run dev       # http://localhost:4321
npm run build     # static site in dist/
npm test          # unit tests (Vitest)
npm run verify    # types, Prettier, unit and end-to-end tests (Playwright)
```

- Courses: the home page lists them; each has a course page (`/<course>/`, e.g. `/postgres/`) with every module and
  lesson in reading order, and its plan in `docs/curricula/<course>.md`. Each lesson is one file in
  `src/courses/<course>/`, served at `/<course>/<slug>/`. The site's name lives in `src/site.ts`
- Navigation: search (⌘K or Ctrl K) opens from every page and covers every course, and the Course drawer on a
  lesson page lists every module and lesson of that course with your progress
- Interview practice: `/practice/` holds interview situations to answer aloud and then compare with a strong answer.
  PostgreSQL and messaging so far; one data file each in `src/practice/<course>/`
- Add a lesson: see `.claude/skills/new-lesson/SKILL.md` (or run `/new-lesson` in Claude Code)
- Themes: follows the OS (light or dark); the header toggle saves a choice. Dark is the default design reference
- Project conventions for Claude Code: `CLAUDE.md`

## Third-party skills

Vendored into `.claude/skills/`, each with its own MIT licence:

| Skill                           | Source                                                  | Commit    |
| ------------------------------- | ------------------------------------------------------- | --------- |
| `ui-ux-pro-max`                 | https://github.com/nextlevelbuilder/ui-ux-pro-max-skill | `95b29e8` |
| `design-taste-frontend` (taste) | https://github.com/Leonxlnx/taste-skill                 | `952435f` |

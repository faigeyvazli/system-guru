# Postgres Guru

Advanced PostgreSQL, taught with animated isometric diagrams. Each lesson steps through what the server
actually writes — heap pages, tuple versions, index pages, WAL — with the SQL for every step.

```bash
npm install
npm run dev     # http://localhost:4321
npm run build   # static site in dist/
```

- Lessons: none yet; the curriculum is still to be planned. Each lesson is one file in `src/lessons/`, served at `/lessons/<slug>/`
- Add a lesson: see `.claude/skills/new-lesson/SKILL.md` (or run `/new-lesson` in Claude Code)
- Project conventions for Claude Code: `CLAUDE.md`

## Third-party skills

Vendored into `.claude/skills/`, each with its own MIT licence:

| Skill                           | Source                                                  | Commit    |
| ------------------------------- | ------------------------------------------------------- | --------- |
| `ui-ux-pro-max`                 | https://github.com/nextlevelbuilder/ui-ux-pro-max-skill | `95b29e8` |
| `design-taste-frontend` (taste) | https://github.com/Leonxlnx/taste-skill                 | `952435f` |

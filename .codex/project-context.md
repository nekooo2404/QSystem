# QSystem — Codex Project Context Pointer

> Updated: 2026-11-29. Global rules and architecture boundaries live in root `AGENTS.md` (Single Source of Truth).

1. **Workspace root**: `qsystem-packages/` (run all `corepack pnpm` commands inside `qsystem-packages/`).
2. **Level 0 Context**: Read `AGENTS.md` at repository root.
3. **Level 1 Module Discovery**: Use `docs/architecture/MODULE_MAP.md` to jump directly to the owning backend module or frontend feature.
4. **Level 2 Module Context**: Read `<module>/README.md` before opening source files.
5. **UI Guidance**: Read `qsystem-packages/apps/web/AGENTS.md` (Astryx + StyleX), `DESIGN.md`, and `.agents/skills/modern-web-guidance/SKILL.md` for UI/a11y/security work.
6. **Architecture Gate**: Run `corepack pnpm check:arch` inside `qsystem-packages/` after any structural or import change.

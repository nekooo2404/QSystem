# ADR-0003: Progressive Disclosure Context for AI-Assisted Engineering

- **Status**: Accepted
- **Date**: 2026-11-29

## Context
Reading large historical specs (`docs/superpowers/`, >270 KB), full Prisma schemas (1,753 lines), and God files (>1,500 lines) wastes AI context tokens and causes drift when multiple agent instruction files duplicate rules.

## Decision
Adopt a 4-level Progressive Disclosure hierarchy:
- **Level 0 (`AGENTS.md`, <150 lines)**: Global rules, tech stack, commands, security invariants. `CLAUDE.md`, `GEMINI.md`, `.codex/project-context.md`, and `.github/copilot-instructions.md` act as lightweight pointers to `AGENTS.md`.
- **Level 1 (`docs/architecture/MODULE_MAP.md`)**: Direct lookup table from business domain to source path, public entry point, owned tables, and test path.
- **Level 2 (`<module>/README.md`)**: 50–80 line per-module summary (responsibilities, public API, business rules, security constraints, tests).
- **Level 3**: Actual source files, tests, and ADRs loaded only for the target module.

## Consequences
- AI agents and new developers locate exact implementation and test files in 2–3 small reads instead of scanning dozens of files.
- Single source of truth eliminates stale duplicated instructions.

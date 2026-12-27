# AGENTS.md

Guidance for AI agents working in this repo. Keep this file lean — detailed rules live in
the project skills (see the table below); the README covers user-facing usage.

## What phax is

A deterministic local CLI that drives an AI coding agent (Claude Code, Mistral Vibe, or
OpenAI Codex) through isolated, **gated phases**. Each phase runs in its own Git worktree
with a same-session fix loop and a kept-open final phase for human review. Provider
selection is handled by the model-routing layer; Claude Code is the default and fallback.

## Commands

This repo uses **pnpm** (see the `packageManager` field in `package.json`); CI and the
phax gate profiles both invoke `pnpm`. Don't use `npm`/`yarn` or commit a
`package-lock.json`. Use the package scripts — don't reach for raw tool invocations.

- `pnpm check:full` — the real pre-merge gate (typecheck + unit + integration + type
  tests + lint + format check + architecture audit + knip). Run this before considering
  work done.
- `pnpm dev` — run the CLI from source (`tsx src/cli/main.ts`).
- `pnpm build` — compile to `dist/`.
- `pnpm test:unit` / `test:integration` / `test:e2e:real` — test tiers (e2e hits real
  provider CLIs; run deliberately).
- `pnpm test:type` — typechecks the whole test suite (`tests/**`, including the type-level
  tests in `tests/type/`) against `src/` (`tsconfig.test.json`). The main `tsconfig.json`
  excludes `tests/`, so this is the only thing that keeps fixtures in step with the types.
- `pnpm audit:architecture` — enforces the layer boundaries below as a test. The guards
  (`tests/unit/architecturalGuards*.test.ts`) are the operator's (protected): a boundary that
  fails is fixed in the code, and a new or changed guard is the operator's to write.
- `pnpm lint` / `lint:fix` — **oxlint** (not eslint); `pnpm lint` runs it type-aware and pipes its
  report into `holdline oxlint check`, against `oxlint-baseline.json`. A lint error is fixed in the
  code; a new disable directive needs the operator's entry in `oxlint-baseline.json` (protected);
  `pnpm lint:prune` (lowers the baseline to what the code has) is the operator's, and the gate's
  `prune-lint` step.
- `pnpm format` / `format:check` — **oxfmt** (not prettier).
- `pnpm knip` — dead-code / unused-dependency check: knip in default and `--production --strict`
  mode, its reports piped into `holdline knip check`, against `knip-baseline.json`. A finding is
  fixed in the code; the baseline is the operator's (protected), and so is `pnpm knip:prune`
  (drops the entries the code no longer has), which the gate's `prune-knip` step also runs.

## Architecture

Four layers, dependencies point inward; side effects only at the edge:

```
cli → app → domain ← ports ← infra
```

- `src/domain/` — pure logic (state machines, routing, reconciliation, security). No I/O.
- `src/ports/` — interfaces for all side effects (fs, git, shell, github, editor, lock,
  output, telemetry).
- `src/infra/` — the only place side effects live; adapters implementing the ports.
- `src/app/` — use cases orchestrating domain + ports via Effect dependency injection.
- `src/cli/` — thin command layer: one definition per command family under
  `src/cli/definitions/`, run by the command library's runner; each calls one use case and
  renders its answer.
- `src/schemas/` — Effect Schemas decoding every external input at the boundary.

Non-negotiables (enforced by `audit:architecture`):

- All I/O goes through a port; never call fs/shell/git directly in `app/`, `domain/`, or `cli/`.
- Decode external input (files, env, CLI args, API responses) through a schema before it
  enters the domain.
- Transition `RunState`/`PhaseState` only through the functions in `src/domain/state.ts`.
- CLI command files contain no business logic.

## Project skills

These load on demand. Reach for the matching one before editing that area:

| Skill                                     | When                                                                               |
| ----------------------------------------- | ---------------------------------------------------------------------------------- |
| `boundaries`                              | adding/moving code across the four layers                                          |
| `cli-view-layer`                          | touching `src/cli/definitions/`                                                    |
| `effect-services`                         | adding a side-effecting operation (route it through a port)                        |
| `infrastructure-adapters`                 | implementing an adapter in `src/infra/`                                            |
| `validation-boundaries`                   | decoding any external input                                                        |
| `state-machines`                          | changing `RunState`/`PhaseState` transitions                                       |
| `model-routing`                           | provider adapters, model families/tiers, resolution algorithm                      |
| `observability`                           | OpenTelemetry / `SystemTelemetry` port wiring                                      |
| `phax-planning`, `phax-planning-doctrine` | authoring/reviewing `plan.md` → `phax-plan.json` (contract, then default doctrine) |
| `phax-spec`, `phax-spec-doctrine`         | authoring/reviewing a spec under `docs/specs/` (contract, then default doctrine)   |
| `guard-lifts`                             | before a run: lift the protected guards the plan trips; restore after merge        |
| `write-docs`                              | writing or rewriting a docs page, the README, a command's help or an error message |

- Any edit to a docs page, the README, a help string or a refusal follows `write-docs`. When a change touches a paragraph, rewrite the whole paragraph instead of inserting the new detail into a sentence.

## Conventions

- TypeScript 7 (native compiler) + Effect 4 throughout; Effect handles dependency injection and effects.
- Schemas pin to specific library versions — when checking an Effect
  API, cross-check against `package.json`; installed versions may differ from training data.
- No back-compat shims in persisted schemas: new fields are required, not optional.
- Prefer explicit per-variant enums over a permissive superset.

## Git

- When the user asks to commit doc-only changes (files under `docs/`) or pure text
  files (e.g. `AGENTS.md`, `README.md`) while on `main`, commit directly on `main` —
  do not create a branch first. The branch-first rule still applies to code changes.

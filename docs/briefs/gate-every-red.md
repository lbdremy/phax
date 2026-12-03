Write the phax spec `gate-every-red`: a gate attempt runs every step, and the fix turn is given every step that
failed, not only the first. The aim is fewer fix rounds; the cost is the time of steps that run after the cause is
already known, and the noise of failures that follow from one another. The spec decides where that trade lands.

## Why

Raised by the operator on 2026-12-03, while answering `gate-tolerances` q-writer-exit. Today a gate stops at its
first failing step: `src/app/gates.ts` records "the steps that ran, up to and including the first failure or
refusal", and the fix prompt (`src/domain/gate/fixPrompt.ts`, built in `src/app/fixLoop.ts`) carries that one step
and its log. A phase whose change breaks format, lint and a test spends three fix rounds finding out what one attempt
could have shown. The `beforeGate` steps that `gate-tolerances` adds follow the gate's rule, so they change with it.

## The tensions

- **Fewer rounds against doomed steps.** Some steps are cheap (format check, typecheck, lint: seconds) and some are
  expensive (`pnpm test` runs minutes; a terminal `pnpm build` or an e2e more). Running `pnpm test` after a typecheck
  already failed costs its full time for failures the type error probably explains.
- **Every red against cascading reds.** One type error can fail typecheck, the type tests and the unit tests. The fix
  turn then reads one cause three times, in three formats, and may treat them as three problems.
- **The prompt's size.** Every failing log at once can be long; today's prompt carries one. The spec says what the
  turn is given per failing step (a tail, the report, the path to the full log).
- **Refusals stay a stop.** A step that refuses (a gate report with `outcome: "refused"`) and a protected-path
  violation stop the gate for the operator today, with no fix attempt. That stays: running more steps after a
  refusal changes nothing the operator must decide.

## Shapes to weigh

- **All or first, per profile.** A profile declares whether it stops at the first red or runs everything.
- **Per step.** A step declares that a failure stops the gate (`stopsGate`), so a cheap typecheck can stop before
  an expensive test while the cheap checks still all run together.
- **Ordered tiers.** Every step of a tier runs; the next tier runs only when the tier is green (cheap checks, then
  tests, then the terminal product steps).

## What the spec must cover

- What an attempt records (`GateAttribution`: today the steps up to the first failure; then every step with its
  result) and what `phax records explain --gates` shows.
- The fix prompt's shape with several failing steps.
- The `beforeGate` steps (`gate-tolerances`): whether a failing one still lets the later before-gate steps and the
  gate run, given that a writer step may depend on a formatter step before it.
- Gate step times (`gate-step-times`) and the partial forms (`<files>`, `--changed`): a step that runs after a
  failure still runs in its partial form when it has one.
- Its interplay with `machine-slots` (`docs/briefs/machine-slots.md`), if steps of a tier could run in parallel.

## Out of scope

- Running gate steps in parallel, unless a tier shape makes it free: that is `machine-slots`' matter.
- Changing what a refusal does.

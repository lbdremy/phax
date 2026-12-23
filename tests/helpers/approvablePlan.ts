/**
 * The sections of a made-up plan.md that `phax plans lint` finds no plan-intrinsic error in: a
 * gate profile, no Required command, and one phase with every field the extraction requires.
 * `phax artifact approve` refuses a plan with a structure, tests, interactive or acceptance error,
 * so a test that approves a placeholder plan appends these sections after its own body text.
 */
export const APPROVABLE_PLAN_SECTIONS = `## Gate profile

\`standard\`

## Required commands

- (none)

## phase-01 — Do the thing {#phase-01-thing}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** medium

### Planned files to create

- src/thing.ts

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Commit subject

feat: do the thing

### Commit body

Does the thing.
`;

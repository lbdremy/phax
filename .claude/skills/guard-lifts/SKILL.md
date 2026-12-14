---
name: guard-lifts
description: Before approving or starting a phax run on this repository, lift the operator's protected guards that the plan's changes will trip (the schemas closure, every map keyed by format id), and restore them after the merge. Use when reviewing a plan that adds or freezes a persisted format, before `phax run`, when a phase's gate fails inside tests/unit/architecturalGuards*.test.ts, and after a run's PR merges.
---

# Guard lifts

`tests/unit/architecturalGuards*.test.ts` is protected (`phax.json` `protectedPaths`): no phase may change it.
Several of its checks are **exact**: they list what is allowed, and they fail on anything new. A plan that adds
what such a check lists will stop at its gate unless the operator lifted the check **before the run started**.

## Why before, never during

phax judges a phase's protected files against the **phase's base**, not against `main`. A lift merged to `main` once
the run has started never reaches it, and the phase cannot make the change itself. A guard that stops a phase mid-run
therefore costs a restart: merge the lift, `phax archive <run> --force`, `phax prune <run> --force --yes`, then
`phax run --plan <plan>` again from `main`. The phases already run are lost. On 2026-12-09
`phase-handoff-answered` stopped at phase-02 on `pnpm test:type` this way (#310 lifted only the closure; #311 lifted
`BRIDGE_ONLY_DECODERS`; the run restarted).

## What to lift, by what the plan does

Read the plan's preamble, its Technical arbitrations and each phase's planned files. Then, in
`tests/unit/architecturalGuards.test.ts`:

| The plan… | Check that trips | Lift |
| --- | --- | --- |
| adds a `src/schemas/` module the schemas package exports, or freezes a shape under `src/schemas/history/` | `CLOSURE_SRC_ALLOWLIST` ("reaches exactly the allowlisted src/ modules") | `CLOSURE_SRC_PENDING`: every module that enters the closure, including what the new modules import that is not yet allowlisted |
| registers a new format id in `src/schemas/schemaUrl.ts` (`FORMAT_IDS`) | `BRIDGE_ONLY_DECODERS`, typed `{ [F in FormatId]: … }` (fails `pnpm test:type`) and "names at least one file decoder for every format" | the ids as pending: excluded from the map's type and skipped by the per-format loop (see below) |
| adds a status writer, a cli/ module doing direct I/O, an app/ module writing to process streams, a module resolving config paths or reaching the home directory | `SINGLE_WRITER_ALLOWLIST`, `CLI_DIRECT_IO_ALLOWLIST`, `APP_PROCESS_WRITE_ALLOWLIST`, `IDENTITY_FS_LAYER_ALLOWLIST`, `USER_HOME_ALLOWLIST` | usually a design problem to fix in the plan, not a lift; lift only on the operator's decision, naming the module and the reason |

Before writing the lift, search the file for **every** structure keyed by `FormatId` or iterated over `FORMAT_IDS`
(`grep -n "FormatId\|FORMAT_IDS" tests/unit/architecturalGuards*.test.ts`): each one a new format meets needs its own
lift. The closure list alone is not enough.

Other protected files a plan can need: `oxlint-baseline.json` (a new disable directive), `knip-baseline.json` (pruned
by the before-gate step, so rarely), `phax.json` (a required command missing from `security.agentCommands`, which
`phax plans lint` reports), `tsconfig*.json`, the vitest configs, `.github/**`. Settle each before approval.

## How to write a lift

One commit on a branch, one PR, merged by the operator before `phax run`. The comment names the run and says the
restore removes it.

Closure:

```ts
// Lifted for the <run> run: <what it adds or freezes>, which brings these modules into the closure.
// The restore after the run moves them into CLOSURE_SRC_ALLOWLIST and removes this list.
const CLOSURE_SRC_PENDING = ["src/schemas/<module>.ts", "src/schemas/history/<format>/<release>.ts"];
// …
expect(
  files.filter((rel) => rel.startsWith("src/") && !CLOSURE_SRC_PENDING.includes(rel)),
).toEqual(CLOSURE_SRC_ALLOWLIST);
```

A map keyed by format id (no `as` and no type predicate: test files are linted against the baseline, and
`type-escapes/no-type-predicate` refuses a new `id is …`):

```ts
type BridgePendingFormat = "<new-format-a>" | "<new-format-b>";
const BRIDGE_ONLY_PENDING: ReadonlyArray<string> = ["<new-format-a>", "<new-format-b>"];
const BRIDGE_ONLY_DECODERS: {
  readonly [F in Exclude<FormatId, BridgePendingFormat>]: ReadonlyArray<string>;
} = { /* unchanged */ };
const BRIDGE_ONLY_DECODER_LISTS: ReadonlyMap<string, ReadonlyArray<string>> = new Map(
  Object.entries(BRIDGE_ONLY_DECODERS),
);
// in the per-format loop:
if (BRIDGE_ONLY_PENDING.includes(formatId)) continue;
expect(BRIDGE_ONLY_DECODER_LISTS.get(formatId)?.length ?? 0, formatId).toBeGreaterThan(0);
```

On `main` the exclusions are no-ops (the ids do not exist yet), so the lift passes there. Check it: `pnpm vitest run
tests/unit/architecturalGuards.test.ts`, `pnpm test:type`, `pnpm lint`, and `pnpm oxfmt` on the file.

## Restore after the merge

In the post-merge routine, one PR:

- move each pending module into `CLOSURE_SRC_ALLOWLIST`, sorted, and remove `CLOSURE_SRC_PENDING` and its filter;
- add each new format's file decoder to `BRIDGE_ONLY_DECODERS` (the `decode<Format>File` names the run created), and
  remove the pending type, list, predicate and the loop's `continue`;
- run the guard file, `pnpm test:type` and `pnpm lint`. The check is exact again.

A lift hides more than the registration it was made for: while a format is pending, nothing checks
who names its decoder. If the restored guard fails, the run broke the rule under the lift; fix the
code in the same PR (for a decoder named outside the bridge, add a `decodeCurrent<Format>` to
`src/schemas/persisted.ts` and call that), never the guard. The `phase-handoff-answered` restore
found the handoff judge calling `decodePhaseHandoffFile` directly.

## Checklist before `phax run`

1. `phax plans lint <plan>`: no findings.
2. The table above walked against the plan; every lift merged on `main`.
3. `phax plans status`: the plan is fresh after the lift commits, or re-approved.
4. Start the run only from a `main` that contains the lifts.

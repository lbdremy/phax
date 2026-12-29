# Reading a plan's overview

Use `phax plans overview` before you approve or run a plan, when you want to see the plan's shape in one view. The overview shows what each phase builds and where it builds it. It also shows which phases form an acceptance pair and which tests each phase writes. Finally, it shows whether each acceptance criterion of the source spec has a test. No model reads the plan.

```bash
phax plans overview docs/plans/2610240900-invoice-export-plan.md
phax plans overview docs/plans/2610240900-invoice-export-plan.md --json | jq .coverage.kind
```

Here is the overview of a three-phase plan, with an architecture provider configured. Every name in it is made up:

```
invoice-export — Export invoices as CSV  (Approved · source spec invoice-export)
architecture: parts from the configured provider

phase-01 — Acceptance tests for the export  claude-opus-5-5 · high · headless
  acceptance role  acceptance phase, passed by phase-02
  (no part)        tests/integration/invoiceExport.test.ts
  - the export totals every invoice as the spec's table says — small · table · the spec's totals table · acceptance · ac-1
  - an export of an empty ledger is a header-only file — small · example · the file's content · acceptance · ac-2

phase-02 — Invoice export  claude-sonnet-5-5 · medium · headless
  acceptance role  passes phase-01
  core-billing     src/core/billing/export.ts
  cli              src/cli/commands/exportInvoices.ts
  - a ledger decodes or is refused with a typed error, never a crash — small · fuzz · the decoder's refusal · in-phase · ac-1

phase-03 — Document the export  claude-sonnet-5-5 · low · headless
  acceptance role  none
  (no part)        docs/invoice-export.md
  (no test lines)

acceptance criteria of invoice-export
  ac-1       phase-01 acceptance, phase-02 in-phase
  ac-2       phase-01 acceptance
  ac-3       (no test line)
  uncovered  ac-3

  • Run the approved plan.
    phax run --plan docs/plans/2610240900-invoice-export-plan.md
  • Or see first what the run would cost.
    phax plans estimate docs/plans/2610240900-invoice-export-plan.md
```

## Reading it

- **The header** names the plan by its artifact slug, or by the run's short name for a loose plan.md. It then gives the plan's title, its frontmatter status and its source spec, or `no source spec` when there is none. A loose plan.md with no frontmatter block says `no frontmatter`. When the block does not decode, for example because a `source-spec` has no `status`, the header says `frontmatter does not decode: status: is missing · source spec not read`. phax takes nothing from a block that does not decode, its `source-spec` included. A plan under `docs/plans/` never gets that far, because it fails artifact validation first.
- **Each phase block** starts with the phase's model, effort and mode. The `acceptance role` row says whether the phase writes acceptance tests (`acceptance phase, passed by phase-02`) or passes an earlier acceptance phase (`passes phase-01`). When it does neither, the row says `none`. See [Acceptance phases](acceptance-phases.md).
- **The parts.** Each row names a part of the repository's architecture, followed by the planned files that the part holds, whether to create or to edit. The rows come in the order in which the provider reports its parts. A file is shown under every part whose globs match it, and the files that no part holds sit under `(no part)`. Phase-02 touches two parts, so it is the phase to read for boundary crossings. A phase that plans no file to create or edit has no such row, and it shows `(no planned files)` in its place.
- **The test lines** are the phase's `### Test strategy` lines, in the line format of the phax-planning skill: `<guarantee> — <size> · <technique> · <oracle> · <loop>[ · <criterion>]`. A phase without them shows `(no test lines)`, and the overview does not flag a phase that tests nothing.
- **The coverage block** follows the phases. It lists each acceptance criterion of the source spec, with the phases and loops whose lines name it, and then the criteria that no line names. When several lines of one phase and loop name the same criterion, the overview shows the pair once with its count, as in `phase-02 in-phase ×2`. A criterion that no line names shows `(no test line)`. The `uncovered` row reads `(none)` when every criterion is named. Here `ac-3` has no test, and `phax plans lint` reports it as a warning:

```
docs/plans/2610240900-invoice-export-plan.md: 0 errors, 1 warning
warning  tests      -         criterion "ac-3" of invoice-export is named by no test line

  • Run the approved plan.
    phax run --plan docs/plans/2610240900-invoice-export-plan.md
```

- **The next steps** end the overview, and they depend on the plan's status. An Approved plan can be run, or priced first. A Draft can be approved, now that you have read it. A Stale plan can be reopened, or checked and approved again when it still holds. A Completed or Abandoned plan has no next step. A loose plan.md has one only when its frontmatter says `Approved`, because phax approves and reopens only the plans under `docs/plans/`.

The overview shows what lint judges, but it does not judge anything itself. So use the overview to see the plan, and lint to gate it. The cost is not in the overview either, because `phax plans estimate` gives it (see [Estimating a plan](plan-estimate.md)).

## Without a provider

When no `architecture` key is set in `phax.json`, `phax.local.json` or `~/.phax/config.json`, the overview has no parts. The header line then reads `architecture: no provider configured — planned files shown`, and each phase shows its planned files in a single `files` row. See [Architecture provider](architecture-provider.md) to declare a provider.

## A failing provider

The provider runs once, on the plan's planned files to create and to edit. When the plan lists none, it runs on the whole repository. If the provider fails or is refused, the overview is not an error. It falls back to the planned files as above, with the header `architecture: provider failed — planned files shown`. It also prints one line on stderr, `Warning: architecture provider failed: <message>`, and exits 0.

## Coverage without criteria

A plan with no source spec prints `no source spec: no criterion coverage`. Sometimes the source spec has no JSON sidecar, cannot be found here or under `docs/specs/archive/`, or has a sidecar that cannot be read. In each of those cases, the overview prints the one line that `phax plans lint` reports for it, in place of the coverage. An example is `source spec docs/specs/2610231100-invoice-export.md has no JSON sidecar: no criterion id is checked`.

phax never reads a `source-spec` that is not a spec path inside the repository, such as `../other-repo/docs/specs/x.md` or an absolute path. The line is then `source spec <path> is not a spec path under docs/specs/: no criterion id is checked`. When the frontmatter of a loose plan.md does not decode, the overview prints `the plan's frontmatter does not decode (<problem>): no source spec is read, no criterion id is checked`. Lint reports the same two lines as warnings.

## `--json`

`--json` prints one `plan-overview` document on stdout and nothing else, while warnings stay on stderr. The document carries the same content as the text, and every variant has a `kind`. Its first key is `$schema`, which names the format and the release that shapes it. The other top-level keys follow in this order: `plan`, `name`, `title`, `frontmatter`, `sourceSpec`, `architecture`, `phases`, `coverage` and `next`. `plan` is the path as you typed it.

- `frontmatter.kind` is `decoded` (with `status`), `none`, or `undecodable` (with `problem`).
- `sourceSpec` is `{ path, slug }` as the frontmatter declares it. It is `null` when there is none, and also when the frontmatter does not decode.
- `architecture.kind` is `parts`, `none` or `failed` (with `message`).
- `phases[]` holds `id`, `title`, `model`, `effort`, `mode`, `acceptanceRole`, `placement` and `testLines`.
- `phases[].acceptanceRole.kind` is `acceptance` (with `passedBy`), `passing` (with `acceptancePhase`) or `none`.
- `phases[].placement` is a list of `{ part, files }`. It ends with the `{ part: null }` entry, which holds the files that no part holds.
- `phases[].testLines` holds the phase's lines, each as `{ guarantee, size, technique, oracle, loop, criterion }`.
- `coverage.kind` is one of four values:
  - `criteria`, with `spec`, `slug`, `criteria` and `uncovered`. `criteria` is a list of `{ id, lines }`, and `lines` holds one `{ phase, loop }` for each line that names the criterion, without a count.
  - `no-source-spec`.
  - `frontmatter-undecodable`, with `message`.
  - `no-criterion-ids`, with `spec`, `message` and a `reason`. The `reason` is `not-a-spec-path`, `no-sidecar`, `not-found` or `unreadable`.
- `next` lists the steps that the text ends with, and it is empty when none follows. See [Next steps](json-output.md#next-steps).

The document is versioned, like the one of `plans lint`. A script can therefore check its shape against the JSON Schema that `$schema` names.

## Exit codes

- **0**: an overview was printed, including one whose architecture fell back to the planned files.
- **1**: the plan cannot be read, does not parse, or fails artifact validation. When the plan has a structure error, or a test line that is off the format, the overview prints one line on stderr that names `phax plans lint <plan>`. Lint says what is wrong, so fix it there first. When the plan cannot be read or fails validation, the overview prints the plan's path and the error on one line.
- **2**: `phax.json` is invalid.

## What it never does

- It starts no model session. The plan is read by the same deterministic parser that lint uses. The only process it spawns is the architecture provider, once, when one is configured.
- It writes nothing, whether a file, a commit or a cache.
- It runs in any plan status, `Draft` included. Like `plans lint`, it also runs inside a phase worktree.

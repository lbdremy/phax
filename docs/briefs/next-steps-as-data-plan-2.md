Write the phax plan "Next steps in every answer" for the approved spec `docs/specs/2612221348-next-steps-as-data.md`.
It is the second and last plan of that spec, so it carries `completes-spec: true`. The first one merged in #370 and is
archived at `docs/plans/archive/2612281101-next-steps-as-data-plan.md`.

Read the whole spec, then the first plan's preamble and its Technical arbitrations,
`docs/briefs/next-steps-coverage.md`, `tests/fixtures/nextSteps/coverage.json` and
`tests/fixtures/nextSteps/refusals.json`. Then read the code that the first plan left on main:
`src/domain/nextSteps/`, `src/domain/whatsNext.ts`, `src/cli/definitions/runOutcome.ts`,
`src/app/reviewWaits.ts` and `tests/unit/nextSteps/`. These points are settled, so do not reopen them:

- **The operator's verdicts in §9 of the spec** and **everything §10 lists as settled**.
- **The first plan's arbitrations**: the step's shape, where steps are built and rendered, the `next` map of the errors
  and the `noSteps` marker, the directory of a step, and the approval mark that each builder sets itself.
- **The non-goals of §7.** No phase edits `NEXT_STEPS.md`.
- **The coverage file is the oracle.** No phase edits it, except for the three corrections below. A phase that disagrees
  with it stops and says so in its handoff.

## What this plan covers

- `next` in every answer of the coverage file that does not have it yet, in every command family;
- the four published documents that gain `next`, `artifact-status`, `finding-list`, `plan-lint` and `plan-overview`,
  each at a new release of its format (§5.36);
- the list of commands that suggest nothing, each with its reason, that `phax --json-schema` publishes (§5.30);
- the acceptance test that compares the whole coverage file with the code (§5.29, §5.31 to §5.34).

The first plan's preamble names the criteria of §8 that it left for this one. The revision of 2026-12-29 also added "A
step about a linked run's plan says where to run it", whose behaviour is already on main (`stepRunFrom`), so check
whether its tests there are enough. Say in the preamble that every criterion of §8 now belongs to one of the two plans.

## Three corrections of the coverage file

§5.31 wants a `neverSuggested` reason exactly when no answer and no refusal suggests the command. Checked against main on
2026-12-29, the file breaks that rule for three commands. The operator wants these corrections, and one phase makes them
before the test that would refuse them:

1. **`artifact new spec`** has a `neverSuggested` reason, but its own refusals suggest the same call again. Set
   `neverSuggested` to null.
2. **`cost backfill`** has no reason and nothing suggests it, because the entry that named it left with
   `suggestedByRefusals`. The text of `phax plans estimate` does name it, when some kept runs have no cost ledger
   (`src/domain/cost/estimateRender.ts`) and when its own backfill failed (`src/app/estimatePlan.ts`). Give
   `plans estimate` a state for each case that needs one, whose step comes after the steps of the plan's state, as the
   `review_open/process-plan` state does for a run.
3. **`artifact complete`** has no reason and nothing seems to suggest it, because the one step that names it now has a
   null `argv` and its command is only in the `why` (`run#review_open/process-plan`). The test must not read a command
   out of a sentence. Say how the file gives the command of a step that runs from another directory, for example with
   its `argv` as a template and a key that says where it runs, and correct that state.

## What to settle

Read the code first, then settle these points, and record each in `## Technical arbitrations`:

1. **How the test finds the steps of a state.** It has to build the steps of every state of the file, for all commands,
   and to fail for a state that no code builds. Say where the states of a command are declared, how the test reaches
   their builders without running each command, and what ties a builder to what the command really answers. A table that
   only the test uses proves nothing about the command.
2. **One owner per state.** `session-info`, `artifact status`, `plans status`, `plans lint`, `plans overview` and the
   artifact transitions report states that other commands report too. Name the module that owns each group of shared
   states. The inbox spec (`docs/specs/2612221352-inbox.md`) reuses them later.
3. **The commands that suggest nothing.** Say where the list lives, how `phax --json-schema` publishes it, and how the
   compiler or a test keeps it and the answers with `next` disjoint and complete.
4. **The published documents.** For each of the four formats, say what freezes the current shape, what the reader does
   with an older document, and what changes in `@lbdremy/phax-schemas`, its corpus and its docs. Search for every
   reader of these documents in the repository, `src/`, `tests/`, `examples/` and `scripts/` included.
5. **The text of each answer.** Many answers already name a command in a sentence. Say how a phase finds them all in its
   family, so that the text gives the same steps as `next` and names no other command as a next step (§5.11).

Between two phases, an answer that has no `next` yet simply has no such key. It must not answer `[]`, which would claim
that nothing follows.

## Order and phases

Take the three corrections and the shared builders first, then one command family at a time, then the published
documents, then the list and the exhaustive test, then the docs. The repository must work between two phases. A phase
that gives steps to a family also removes the strings that they replace. If this is too long for one run, say so as an
open question with the cut that you recommend, rather than writing very large phases.

Do not declare an interactive phase: the pattern was reviewed in the first run.

Each acceptance phase must apply what the runs taught:

- Before its commit, the phase removes its markers locally, confirms that each test fails for the reason that its
  criterion names, and restores the markers. The handoff records each observed failure.
- **Every frozen test must be able to pass.** In the first run, a frozen test compared an output from one temporary
  repository with an output from another, whose paths differ, so no code could pass it. A test that compares two
  repositories replaces the paths, the ids and the dates that differ. The phase says for each test what makes it pass.
- A stub gives today's behaviour and is reachable from production code.
- A frozen test of a run builds the run's state the way `phax run` writes it.
- Tests start child processes only through `tests/helpers/boundedSpawn.ts`. Under `noUncheckedIndexedAccess`, use an
  explicit `if (x === undefined) throw`, not `!`.
- A phase that changes a message searches the whole test tree, the docs included, for its old text and updates it in the
  same phase.

## What the review of the first run found

Seven findings, and each one can come back in this plan. Hold each phase to these rules:

- A step about a run of another project names it by its qualified name.
- A step whose command runs only from another directory has a null `argv` and says which directory.
- A command that reports a state reads everything that the state's steps depend on, such as the open findings and the
  plan link. Two commands on the same run must not differ because one of them read less.
- A step is never one that the next command refuses in that state, such as `publish-pr` on an archived run.
- A warning or a step is not lost when a later part of the command fails.
- A docs page that shows a command's output changes with it, whether or not the phase planned it.

## Constraints

- **Phase models.** Follow the model policy of the planning doctrine: `claude-sonnet-5-6` by default, and
  `claude-opus-5-6` where the phase designs something new. The installed phax is 0.52.0.
- **Unused exports.** An agent cannot run `pnpm knip` in this repository, and a phase of the first run paused on two
  exports that nothing used any more. Before it finishes, each phase searches for the users of every export that it
  adds, moves or stops using.
- **Guard lifts.** Follow the `guard-lifts` skill, and list in a `## Guard lifts` section the exact entries that the
  operator merges on main before `phax run`. Each frozen shape under `src/schemas/history/` enters the schemas closure.
  No phase edits a protected path.
- **Schema policy.** `next` is a required key in every document and answer that carries it, with no optional field and
  no shim.
- **Release.** Main is open on 0.53.0, which the first plan shares. `docs/upgrading.md` already has its section: extend
  it with the four formats and the answers that gain `next`. `docs/json-output.md` is the page of §11.
- **Security.** A step never puts a value from a provider's answer or from a repository file into an `argv` unless phax
  has already checked it. The rendered text shell-quotes every argument that needs it.
- **Tests.** No test reads a real `~/.phax`, `~/.claude`, `~/.codex` or `~/.vibe`, or the global git config, and no
  phase runs a real provider.
- **Commands.** Every command a phase names is allowed by the Required commands, `security.agentCommands` or the
  `standard` gate profile, which verifies every phase. Run `pnpm gen:usage-spec` and `pnpm docs:cli` in each phase that
  changes a help string. Help strings, refusals and docs follow the write-docs skill.
- **Skills.** Claude Code protects `.claude/`. If a phase writes a `.claude/skills/…` file, list it in that phase's
  planned files and say in the preamble that the run needs `--allow-skill-edits`.

Write the phax spec `phase-commit-body`: a phase's commit says what the phase did, not what its plan expected it to
do. The plan's body becomes the draft the phase starts from; the phase completes it from what it met, before the gate,
and phax commits that text.

## Why

The operator, 2026-12-17. A phase's commit body today is the plan's, word for word: `buildCommitBody`
(`src/app/commit.ts`) writes `phase.commit.body`, and the phase prompt (`src/app/promptGeneration.ts`) says "Do not
change the planned commit message" and "Do not run `git commit` yourself". That text was written before the phase ran,
from what the planner expected. What the phase actually met (a guess proven wrong, a gap left open, an engine defect,
a condition that did not move) goes to `summary.md` and to the handoff, which phax asks for after it has committed. The
commit, the one record of a phase that a project's history keeps once the run's folder is pruned, says the plan.

It happened twice in a row on one project, and the second time with a plan that asked for the opposite:

- **First run** (nine phases): several commit bodies described what the plan expected; each was rewritten by hand with
  `git commit-tree`, same trees, before the merge.
- **Second run** (nine phases, 2026-12-16): the plan's preamble said "The commit body says what happened, not what was
  planned. Each phase completes the body given here." The phase agents read it, and could not act on it: the same
  prompt forbade changing the message, and phax used the plan's text anyway. The compliance review flagged six phases
  of nine with "the body is the planned text". Two bodies stated what the phase's own handoff said was false: one
  said a condition waited at each of fifteen sites that the code's seat did not in fact find, one named three
  conditions whose results moved when none had. Each was rewritten by hand again.

A rule written in a plan cannot change what phax does with the plan. The fix belongs to phax.

## The direction (the operator's, 2026-12-17)

1. **The plan's body is a draft.** The planner still writes a subject and a body per phase; they say what the phase is
   for and what it is expected to change. The subject stays the plan's.
2. **The phase writes the final body.** Before the gate, the phase leaves the body it means in the phase's context
   folder (a file beside `summary.md`, its name for the spec), starting from the draft and completing it: what was
   done, what was left as it was, what failed or was found, each named. phax commits that file's text with its own
   trailers after it. Without the file, phax commits the plan's body, as today.
3. **Checked, not trusted.** The body is held to the same rules as the plan's: no trailer of phax's own written by the
   agent, a length bound, and the project's own commit-message rules where the gate already runs them (a commit-msg
   hook). A body that breaks them is refused like any gate failure, and the phase is asked again.
4. **The reviews compare it with the handoff.** The compliance review's `commit` dimension
   (`src/domain/review/compliancePrompt.ts`: "Does the actual commit subject/body match the planned commit?") becomes:
   does the body agree with the handoff and the diff? A body that states what the handoff says did not happen is a
   finding of its own severity.

## What phax has today, to read first

- `src/app/commit.ts`: `buildCommitBody`, `buildInteractiveCommitBody`, the trailers, and where each is called (the
  phase commit, the closing of an interactive stop in `src/app/closeStop.ts`).
- `src/app/promptGeneration.ts`: the phase prompt's rules about the commit and `summary.md`.
- The phase handoff (`src/app/handoffCommands.ts`, `docs/phase-handoff.md`): written after the commit, in a separate
  turn; what it records that a body would need.
- The plan's `commit` fields (`src/schemas/planDocument.ts`, `src/domain/plan/parsePlanMarkdown.ts`) and the
  phax-planning skill's guidance on writing them.
- `phax finding fix` (`src/app/findingFix.ts`): a fix commit already takes a body from the operator (`--body`).

## What the spec must cover

- **The file**: its name and place, its format (plain text, or the subject too), when phax reads it (after the gate
  passes, on the tree it commits), and what happens on a resume or a reset of the phase.
- **The draft**: how the phase is given the plan's body (in the prompt, or written into the file before the phase
  starts so that "completing" is an edit).
- **The refusals**: what makes a body unacceptable, the gate step that says so, and its message.
- **The interactive stop**: a person's corrections today get the plan's body or a fixed line; whether the operator's
  correction handoff gives the body instead.
- **The order with the handoff**: whether the handoff turn moves before the commit, so that one text feeds both, or
  the body stays a separate, shorter text the phase writes before the gate.
- **The reviews**: the compliance prompt's `commit` dimension, and what the review handoff shows of a body that differs
  from the plan's draft.
- **The documentation to touch when it ships**: the phase prompt's reference, `docs/phase-handoff.md`, the planning
  skill, the upgrade notes.

## Open questions

- **Drop the plan's body?** A plan could carry only the subject, the phase writing the whole body. It saves the
  planner a text that will be rewritten, at the cost of a plan that no longer says what each commit should cover.
- **The subject too?** A phase that did less than its title (a phase that found its premise false) may need another
  subject; or the subject stays the plan's, so that the history keeps the plan's shape.
- **A diff against the draft at review?** Showing the operator what the phase changed from the planned body points
  straight at the surprises.
- **A case first.** Take the second run's six phases and write what each body would have been under the rule; check
  that the handoff alone held enough to write them.

## Out of scope

- Rewording a published run's commits after the fact (a `phax` command for it, or the hand method used twice).
- The format of the handoff itself.
- Squash merges, where a project replaces every phase commit with one.

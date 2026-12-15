# Review a phase during a run

A plan can ask for a person to review the work after a phase, before the phases that repeat its pattern begin. Say so on the phase, after its model, effort and assignment-reason lines:

```markdown
## phase-02 — Invoice export, the first exporter {#phase-02-invoice-export}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Mode:** interactive
```

Declare one directly after the first phase that sets a pattern, never by default. It plans no file to create or edit: its optional files name what the person may touch, and its instructions name what to review. It is never the first or the last phase, and never directly follows another interactive phase. One may sit between the two phases of an [acceptance pair](acceptance-phases.md), and takes no acceptance role.

When `phax run` reaches the phase, it sets up the worktree as for any phase, writes a seed into `.phax-context/` (the phase's instructions, the handoffs so far and the plan's later phases) and runs one read-only first turn: the agent reads the work and reports the pattern it found. Then the run stops with the state `awaiting_review`, writes `review-stop.json` in the run folder and exits 13. It does not wait for input, so the person can leave and come back. The output names the worktree, the first reading and a command that continues the agent session phax started (or starts a fresh one when there is none to continue):

```bash
cd ~/.phax/worktrees/phax.invoice-export/phase-02 && claude --resume 6f1c… --permission-mode acceptEdits …
```

The command carries the phase's filesystem, network and MCP posture, but a step outside it asks you first. The first time codex opens the worktree, it asks you to trust the directory, then to review its hooks. You can also work by hand, in any editor, or with any other agent.

```bash
phax ls --awaiting-review                # the runs waiting for a person, with the stopped phase
phax session-info invoice-export         # the stop's worktree, seed and current session
phax enter-phase invoice-export phase-02 # continue the session, or start a fresh one
phax enter-phase --new-session invoice-export phase-02   # a new read-only first turn; its session becomes current
phax path invoice-export                 # phax shell and phax open take the same worktree
```

`phax path`, `phax shell` and `phax open` target the stopped phase's worktree. While the stop's close is running, `enter-phase` refuses the phase until the close ends.

To close the stop, run `phax resume invoice-export --yes` from the main checkout. phax:

1. runs the phase's gate first. A red gate returns the phase to you (exit 4): fix the worktree, resume again;
2. takes the handoff: your `.phax-context/correction-handoff.md` when it exists, with the sections `## What was corrected`, `## The pattern to follow from now on`, `## Guards` and `## What the next phases need to know` (one guard per correction); otherwise a read-only closing turn writes it from the diff of your corrections. A closing turn that edits the worktree is refused (exit 5): its edits are set aside in the phase's `refused-turn-NN/` folder and the worktree put back to the tree the gate passed. An answer still invalid after one corrective resume is refused too (exit 5);
3. commits exactly the gated tree, with an `Interactive-Phase: <phase-id>` trailer and no model or session trailers, because no agent session wrote it. A review that changed nothing commits an empty commit;
4. continues with the next phase, whose prompt carries your correction under `## Review corrections`, after the previous phase's handoff.

Leave your corrections uncommitted: phax commits the gated tree itself. A commit you make in the stopped worktree is refused (exit 1) with the `git -C <worktree> reset --soft <base>` that keeps its changes uncommitted; phax never rewrites the history itself.

A refused close puts the run back to `awaiting_review`; so does an interrupt during the close. `phax reset-phase` at a stop discards the phase's worktree so that `phax resume` runs it again, first turn included. `phax archive --force` archives the run. `phax adjust-plan --landed` is refused until the run lands.

A user interface reads `review-stop.json` for the stopped phase, its worktree, the current session, the last refused close and the commands above, each as `{ cwd, argv, env }`; its format is under [Persisted formats](../README.md#persisted-formats).

## Holding a run

A plan declares a stop for a review it always wants. When you want one only on this run, hold it:

```bash
phax run --plan plan.md --hold                       # every headless phase but the final one
phax run --plan plan.md --hold phase-02,phase-04     # the phases listed
phax run --plan plan.md --hold acceptance            # the acceptance phases
```

Prefer a declaration for the review the plan is built around, directly after the phase that sets a pattern. Prefer `--hold` for a look you decide on at run time: a risky phase, a first run of a new plan, or the acceptance tests of a pair. The selection is fixed for the run and recorded with it: `phax resume` takes no `--hold`, and no configuration key sets one. A bare `--hold` takes the next word as its value, so put the run's name before it or write `--hold=<selection>`. A malformed value exits 1; a selection the plan cannot honour (an unknown, interactive or final phase) exits 11 with `Hold preflight failed`. The final phase never holds, because it is already kept open for review. `phax run --dry-run` prints the resolved hold as `Hold: none` or `Hold: listed — phase-02, phase-04`.

For example, `phax run --plan plan.md --hold phase-02` on the invoice-export plan runs phase-02 like any phase: its agent works, its gate passes, it commits and its handoff is validated. Then, before its record and its cleanup, and with no agent turn, the run stops in `awaiting_review (held)`, writes `review-stop.json` and exits 13. It does not wait for input.

You review the phase by hand, with any agent, or by continuing the builder's own session, which is the default of `phax enter-phase invoice-export phase-02`. `phax enter-phase --new-session` starts a fresh read-only look instead and makes its session current. `phax ls`, `phax session-info`, `phax path`, `phax shell` and `phax open` work as at a declared stop; `session-info` names the phase `headless, committed <short sha>`.

`phax resume invoice-export --yes` closes a held stop. phax:

1. runs the phase's gate first; a red gate returns the phase to you (exit 4);
2. takes the correction handoff: your `.phax-context/correction-handoff.md`, or a closing turn that resumes the builder session and writes it from the diff of your corrections. The handoff lands beside the phase's own `phase-handoff.md`, which stays as the builder wrote it;
3. leaves one review commit on top of the unchanged phase commit, with a `Held-Phase: <phase-id>` trailer and you as author, or no commit when nothing changed;
4. writes the phase's record once, runs its cleanup and starts the next phase from the branch tip in the same invocation. The next prompts carry your corrections under `## Review corrections`, after the held phase's own handoff.

Leave your corrections uncommitted. A commit of your own in the stopped worktree is refused (exit 1) with `git -C <worktree> reset --soft <phase commit>`, which keeps its changes uncommitted. `phax reset-phase` at a held stop discards the phase commit and the phase's worktree; the phase runs again and is held again when it commits.

The closing turn resumes the builder read-only, on every provider: Claude Code with its reading tools and no shell, Mistral Vibe with only `read_file` and `grep` in the worktree alone (phax refuses the turn's result if the resumed session ran under another agent than `accept-edits`, which Vibe can restore on a resume), codex with `exec resume` under `sandbox_mode=read-only` and `approval_policy=never`. On codex, the read-only override is the provider's to honour: codex merges a rollout's persisted permissions on resume, so a builder that ran with `workspace-write` may keep it. phax compares the worktree after every turn, but cannot see a write outside it.

The phase's record is written at closing, once. It names the builder's provider, model, effort and session, the phase commit as its source, and the review commit as part of the stop. Its usage is the builder's, read when the run stopped, so it leaves out the closing turn on every provider. See [The record of a stop](../README.md#the-record-of-a-stop). A resume finishes a hold or a close that was interrupted: a held phase that committed but did not stop stops then, and a close that landed but did not clean up runs its cleanup, writing the record only if the phase has none.

## Reviews inside an acceptance pair

A stop, held or declared, may sit between the two phases of an [acceptance pair](acceptance-phases.md#reviewing-acceptance-tests-before-they-are-passed), and `--hold acceptance` is how you review the acceptance tests before they are passed. When your corrections change an acceptance test file, the close runs the acceptance provider's `authored` verdict again as the last step of its gate. The passing phase then judges the latest commit of the pair that passed `authored`. A held passing phase closes on its configured steps only, with a warning for each acceptance test file your corrections changed, because the acceptance provider does not see the change. `phax resume --skip-acceptance` is refused at a stop.

## Who closed the stop

A close reads your identity first, from the main checkout's git configuration (`user.name` and `user.email`, or `author.name` and `author.email` when set). An unset identity refuses the close with exit 1 and the run stays in `awaiting_review`: run `git config user.name` and `git config user.email`, then resume. The identity is written in the stop, with the cause and outcome.

The cost ledger covers Claude Code invocations, for every phase, and also counts the compliance and code review sessions; a stop's first and closing turns on Claude Code are in it like any other turn, and [`phax plans estimate`](plan-estimate.md#interactive-phases) sizes an interactive phase from those turns.

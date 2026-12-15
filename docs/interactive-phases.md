# Review a phase during a run

A plan can ask a person to review the work after a phase, before the phases that repeat its pattern begin. To ask for it, declare the phase interactive with a `**Mode:**` line, after its model, effort and assignment-reason lines:

```markdown
## phase-02 — Invoice export, the first exporter {#phase-02-invoice-export}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Mode:** interactive
```

Declare an interactive phase directly after the first phase that sets a pattern, and never by default. An interactive phase plans no file to create or edit. Its optional files name what the person may touch, and its instructions name what to review. It is never the first or the last phase, and it never directly follows another interactive phase. One may sit between the two phases of an [acceptance pair](acceptance-phases.md), where it takes no acceptance role.

When `phax run` reaches the phase, it sets up the worktree as it does for any phase. It writes a seed into `.phax-context/`, which holds the phase's instructions, the handoffs so far and the plan's later phases. Then it runs one read-only first turn, in which the agent reads the work and reports the pattern it found. After that turn, the run stops with the state `awaiting_review`, writes `review-stop.json` in the run folder and exits 13. It does not wait for input, so the person can leave and come back. The output names the worktree, the first reading and a command that continues the agent session that phax started. When there is no session to continue, the command starts a fresh one instead:

```bash
cd ~/.phax/worktrees/phax.invoice-export/phase-02 && claude --resume 6f1c… --permission-mode acceptEdits …
```

The command carries the phase's filesystem, network and MCP posture, but a step outside that posture asks you first. The first time codex opens the worktree, it asks you to trust the directory and then to review its hooks. You can also work by hand, in any editor, or with any other agent.

```bash
phax ls --awaiting-review                # the runs waiting for a person, with the stopped phase
phax session-info invoice-export         # the stop's worktree, seed and current session
phax enter-phase invoice-export phase-02 # continue the session, or start a fresh one
phax enter-phase --new-session invoice-export phase-02   # a new read-only first turn; its session becomes current
phax path invoice-export                 # phax shell and phax open take the same worktree
```

`phax path`, `phax shell` and `phax open` target the stopped phase's worktree. While the stop's close is running, `enter-phase` refuses the phase until the close ends.

To close the stop, run `phax resume invoice-export --yes` from the main checkout. phax then does four things in order:

1. It runs the phase's gate first. When the gate is red, the phase comes back to you with exit 4, so fix the worktree and resume again.
2. It takes the handoff. When your `.phax-context/correction-handoff.md` exists, phax takes that file, which has the sections `## What was corrected`, `## The pattern to follow from now on`, `## Guards` and `## What the next phases need to know`, with one guard per correction. Otherwise a read-only closing turn writes the handoff from the diff of your corrections. When the closing turn edits the worktree, phax refuses it with exit 5. It sets the turn's edits aside in the phase's `refused-turn-NN/` folder and puts the worktree back to the tree that the gate passed. When the answer is still invalid after one corrective resume, phax refuses it too, with exit 5.
3. It commits exactly the gated tree, with an `Interactive-Phase: <phase-id>` trailer. The commit has no model or session trailers, because no agent session wrote it. When the review changed nothing, the commit is empty.
4. It continues with the next phase. That phase's prompt carries your correction under `## Review corrections`, after the previous phase's handoff.

Leave your corrections uncommitted, because phax commits the gated tree itself. When you make a commit in the stopped worktree, phax refuses it with exit 1. The refusal gives you the `git -C <worktree> reset --soft <base>` that keeps the commit's changes uncommitted. phax never rewrites the history itself.

A refused close puts the run back to `awaiting_review`, and so does an interrupt during the close. At a stop, `phax reset-phase` discards the phase's worktree, so that `phax resume` runs the phase again, first turn included. `phax archive --force` archives the run. `phax adjust-plan --landed` is refused until the run lands.

A user interface reads `review-stop.json` to learn the stopped phase, its worktree, the current session, the last refused close and the commands above. Each command is written as `{ cwd, argv, env }`. The file's format is under [Persisted formats](../README.md#persisted-formats).

## Holding a run

A plan declares a stop for a review that it always wants. When you want a stop on this run only, hold the run:

```bash
phax run --plan plan.md --hold                       # every headless phase but the final one
phax run --plan plan.md --hold phase-02,phase-04     # the phases listed
phax run --plan plan.md --hold acceptance            # the acceptance phases
```

Prefer a declaration for the review that the plan is built around, directly after the phase that sets a pattern. Prefer `--hold` for a look that you decide on at run time, such as a risky phase, a first run of a new plan, or the acceptance tests of a pair.

The selection is fixed for the run and recorded with it, so `phax resume` takes no `--hold`, and no configuration key sets one. A bare `--hold` takes the next word as its value, so put the run's name before it or write `--hold=<selection>`. A malformed value exits 1. A selection that the plan cannot honour, such as an unknown, interactive or final phase, exits 11 with `Hold preflight failed`. The final phase never holds, because it is already kept open for review. `phax run --dry-run` prints the resolved hold as `Hold: none` or `Hold: listed — phase-02, phase-04`.

For example, `phax run --plan plan.md --hold phase-02` on the invoice-export plan runs phase-02 like any other phase. Its agent works, its gate passes, it commits, and its handoff is validated. Then the run stops in `awaiting_review (held)`, before the phase's record and its cleanup and with no agent turn. It writes `review-stop.json` and exits 13, and it does not wait for input.

You can review the phase by hand or with any agent. You can also continue the builder's own session, which is what `phax enter-phase invoice-export phase-02` does by default. `phax enter-phase --new-session` starts a fresh read-only look instead and makes its session current. `phax ls`, `phax session-info`, `phax path`, `phax shell` and `phax open` work as they do at a declared stop, and `session-info` names the phase `headless, committed <short sha>`.

`phax resume invoice-export --yes` closes a held stop. phax then does four things in order:

1. It runs the phase's gate first. When the gate is red, the phase comes back to you with exit 4.
2. It takes the correction handoff. That is your `.phax-context/correction-handoff.md`, or else a closing turn that resumes the builder session and writes the handoff from the diff of your corrections. The handoff lands beside the phase's own `phase-handoff.md`, which stays as the builder wrote it.
3. It leaves one review commit on top of the unchanged phase commit, with a `Held-Phase: <phase-id>` trailer and you as the author. When nothing changed, it leaves no commit.
4. It writes the phase's record once, runs the phase's cleanup and starts the next phase from the branch tip, all in the same invocation. The next prompts carry your corrections under `## Review corrections`, after the held phase's own handoff.

Leave your corrections uncommitted. When you make a commit of your own in the stopped worktree, phax refuses it with exit 1 and gives you `git -C <worktree> reset --soft <phase commit>`, which keeps the commit's changes uncommitted. At a held stop, `phax reset-phase` discards the phase commit and the phase's worktree. The phase then runs again, and it is held again when it commits.

The closing turn resumes the builder read-only, on every provider:

- Claude Code runs with its reading tools and no shell.
- Mistral Vibe runs with only `read_file` and `grep`, in the worktree alone. Vibe can restore the agent of a session when it resumes it, so phax refuses the turn's result if the resumed session ran under another agent than `accept-edits`.
- codex runs `exec resume` under `sandbox_mode=read-only` and `approval_policy=never`.

On codex, it is up to the provider to honour the read-only override. codex merges a rollout's persisted permissions when it resumes, so a builder that ran with `workspace-write` may keep it. phax compares the worktree after every turn, but it cannot see a write outside the worktree.

The phase's record is written once, at closing. It names the builder's provider, model, effort and session, it names the phase commit as its source, and it names the review commit as part of the stop. Its usage is the builder's, read when the run stopped, so on every provider it leaves out the closing turn. See [The record of a stop](../README.md#the-record-of-a-stop).

A resume also finishes a hold or a close that was interrupted. A held phase that committed but did not stop stops then. A close that landed but did not clean up runs its cleanup, and it writes the record only if the phase has none.

## Reviews inside an acceptance pair

A stop, held or declared, may sit between the two phases of an [acceptance pair](acceptance-phases.md#reviewing-acceptance-tests-before-they-are-passed). `--hold acceptance` is how you review the acceptance tests before they are passed.

When your corrections change an acceptance test file, the close runs the acceptance provider's `authored` verdict again, as the last step of its gate. The passing phase then judges the latest commit of the pair that passed `authored`. A held passing phase closes on its configured steps only, because the acceptance provider does not see the change, and phax warns for each acceptance test file that your corrections changed. `phax resume --skip-acceptance` is refused at a stop.

## Who closed the stop

A close first reads your identity from the main checkout's git configuration. It reads `user.name` and `user.email`, or `author.name` and `author.email` when they are set. When the identity is unset, the close is refused with exit 1 and the run stays in `awaiting_review`. Run `git config user.name` and `git config user.email`, then resume. The identity is written in the stop, with the cause and the outcome.

The cost ledger covers the Claude Code invocations of every phase, and it also counts the compliance and code review sessions. A stop's first and closing turns on Claude Code are in the ledger like any other turn. [`phax plans estimate`](plan-estimate.md#interactive-phases) sizes an interactive phase from those turns.

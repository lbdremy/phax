# Protected paths

Some files of a project record a human decision, and a gate reads them. A linter's configuration is one: `oxlint` fails on a rule set to `error` unless `.oxlintrc.json` lowers it or turns it off, for the whole project or for some files. An agent that cannot fix a lint error can lower the rule in that file, and the gate then passes. A type checker's `tsconfig.json`, a test runner's configuration and a baseline of accepted violations are others. A plan's prose is not a boundary, and the write sandbox lets the agent, or any command it runs, write anywhere in the worktree. `protectedPaths` lists the files whose change is the operator's decision, and no phase of a run may land a change to them.

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "protectedPaths": [".oxlintrc.json", ".oxfmtrc.json", "tsconfig.json"]
}
```

**The effective protected list.** What a run actually protects is the union of: the global `protectedPaths`; the run's gate profile's own `protectedPaths`; every `runsFrom` and `protectedWrites` glob of the global `beforeGate` steps and of the profile's own (see [Gate profiles](gate-profiles.md#before-gate-steps-and-protected-writers) for `beforeGate` and protected writers); and the loaded phax.json's own path. A project that declares none of these — no global or profile `protectedPaths`, and no writer — protects nothing, as today. Once any glob is declared, phax.json's own path joins the list too, so a phase cannot widen its own boundary.

**phax.json alone declares protection.** `protectedPaths`, a top-level `beforeGate`, a profile's own `protectedPaths`, and a step's `protectedWrites`/`runsFrom` are accepted only in `phax.json`. `phax.local.json` and `~/.phax/config.json` may not carry any of them (exit 2, naming the overlay and the key), whichever profile an overlay puts in place for a workspace. The key itself is a non-empty list of globs in the dialect `assignments` globs use; a malformed entry exits 2, naming `protectedPaths[N]`. A glob inside a submodule declared in `.gitmodules` is refused, since the submodule's files are not the project's tree. An entry with no `*` or `?` that names a directory, in HEAD or on disk, is refused too (exit 2): a glob covers files, so `vendor/rules` would protect nothing; write `vendor/rules/**`. A `protectedWrites` entry must be a literal file path, named by one step only, and not matched by any `runsFrom` glob or by phax.json's own path; a `runsFrom` glob that matches no tracked file at the run's base stops `phax run` or `phax resume` with exit 2, before any agent turn. `phax validate` lists the protected paths, each with its origin.

**Each entry keeps its origin.** In `security.json`, `protectedPaths.globs` is a list of `{ glob, origin }`, origin one of `global`, `profile`, `beforeGate:<id>` or `config` (the loaded phax.json's own path). A version-3 file from an older record recorded no origin, and the package's upgrade gives `Unknown` for each.

```json
"protectedPaths": {
  "globs": [
    { "glob": ".ruleset.json", "origin": "global" },
    { "glob": "tools/prune-debt.mjs", "origin": "beforeGate:prune-debt" },
    { "glob": "debt-baseline.json", "origin": "beforeGate:prune-debt" },
    { "glob": "phax.json", "origin": "config" }
  ],
  "enforcement": "partial"
}
```

**Native rules.** Where the provider can refuse the write before it happens, phax asks it to, in secure mode only. The rule is passed for every glob that is a literal path or `**/` followed by one; any other glob gets no native rule. This covers a protected writer's `protectedWrites` and `runsFrom` paths exactly as it covers every other protected path — the agent's own session is denied them whether or not a writer also protects them — but phax lifts no native rule for the writer itself: the writer's command never runs inside an agent session, so there is nothing there to loosen.

| Provider       | Native rule                                               | Enforcement                 |
| -------------- | --------------------------------------------------------- | --------------------------- |
| `claude-code`  | `Edit(//…)` deny rules in the inline settings              | `enforced` or `partial`     |
| `mistral-vibe` | `write_file` and `edit` denylist entries                   | `enforced` or `partial`     |
| `codex-cli`    | none                                                      | `commit-check-only`         |
| unsafe mode    | none, on any provider                                     | `commit-check-only`         |

`enforced` means every glob of the list has a native rule, `partial` that some do not. The enforcement is recorded in `security.json` with the protected globs (`protectedPaths`).

**The check is the guarantee.** A native rule only covers a provider's own file tools. The check compares the phase's files with the phase base and runs after every gate attempt in the fix loop, whatever the steps' exit codes. It catches what a native rule misses: a shell command the agent runs, a gate step that writes the file, Codex and unsafe mode, a wildcard glob. It sees a created, edited (a type change included), deleted or renamed path, and the files git does not show: untracked and ignored files, an ignored file forced into the index (`git add -f`) and not committed, a tracked file dropped from the index (`git rm --cached`, read as deleted), and tracked files whose index bits hide an edit. A failed attempt goes through the usual fix loop with a prompt naming each path and the phase base commit, and asking that each be put back to its content there; the result is recorded in `gate-attribution.json`. The cost is that every check in a declaring project walks the base tree, lists every untracked file, and lists and `lstat`s every ignored one, `node_modules` included; the protected files are hashed by a single git process.

**The agent's commands and a protected writer's.** A before-gate step without `protectedWrites` is allowed to the agent exactly as a gate step is (it joins the per-command allowlist on Claude Code and Vibe, the `source` recorded as `before-gate`; see [Shell command execution](security.md#shell-command-execution)). phax never adds a protected writer's own command to the agent's allowed set itself: that command runs only as a before-gate step, outside any agent session. phax also does not refuse, narrow or deny a configured allowance (`security.agentCommands`, a project script, an interpreter) that happens to cover a writer's command by an exact match or a token prefix. Nothing needs it to: if the agent runs the writer's command anyway, or reaches a protected file any other way, that is a change the agent made to a protected path, and the agent check below catches it before any before-gate or gate step runs, visible in the reconciliation diff — the attempt fails as a protected-paths failure, exactly as an edit made by any other means would.

**The agent's changes are checked first, before any step.** The protected-paths check above runs on the agent's changes against the phase base right after its turn, before the first before-gate step: a protected change there fails the attempt with no before-gate or gate step run, as it does today. Each before-gate step then gets its own, narrower check once it ends: a plain step (no `protectedWrites`) that changed any protected path fails the attempt, naming the step and the path; a protected writer that changed a protected path outside its own `protectedWrites` is refused outright — the worktree goes back to what it held just before that step, and the phase pauses for the operator with no fix attempt counted. A writer may freely change any path that is not protected, alongside its own `protectedWrites`.

**A commit-only resume admits only the recorded write.** When a phase paused as a failed commit after its gate passed, resuming it does not re-run the before-gate steps: it admits a change attributed to a protected writer only where the path's current content matches what the passing attempt recorded for that writer (by blob id), and otherwise pauses again as a failed commit, naming the path. A hand edit of a writer's output between the gate passing and the commit is caught the same way a hand edit of any other protected path is.

**A stated limit.** `runsFrom` protects the writer's own script and its configuration — the files its command is written to run from. It does not reach what that command's interpreter or package manager may also touch: `node_modules`, the lockfile, `package.json`, or the interpreter itself. A phase can still change these; declaring a protected writer does not close that door, and `phax` does not pretend otherwise.

**Links fail closed.** The check cannot see through a symbolic link or into a nested repository, so it counts one as a protected change wherever a protected glob could match a path below it: any `**/` glob, or a glob whose leading segments match the link's path or a path above it, letter case ignored. It names a new, retargeted or type-changed symbolic link, and an ignored one, as `symlink`, and a gitlink or an untracked directory that is a repository as `nested-repository`. An ignored symbolic link whose target is inside the worktree, such as a package manager's links under `node_modules`, is let through for a `**/` glob that cannot match across the link's own name (`**/.oxlintrc.json`, but not `**/pkg/.oxlintrc.json` for a link named `pkg`): every file below it is checked at its real path. One that leads outside the worktree, to its root or into `.phax-context/` is named; a package manager that links into a store outside the project (pnpm's global virtual store, for one) fails every phase under a `**/` glob.

**Prefer literal paths or narrow globs.** A `**/` glob matches at any depth, ignored folders included, and the check counts an ignored file as created. A file a setup or gate command writes there, such as a dependency's own `allow.json` under `node_modules` or a copied `.env`, then fails every phase from its first attempt, with nothing the agent can put back. Write `packages/*/.oxlintrc.json` rather than `**/.oxlintrc.json` when the files sit at known places.

**Letter case is ignored** on every host: `**/.OxlintRC.json` protects `.oxlintrc.json`, and a path that differs only by case matches the same entry.

**After the commit.** The check also runs where the fix loop does not:

- at a commit-only resume (a phase paused as a failed commit), against the phase base, before anything is committed: a protected change pauses the phase as a failed commit again, naming each path;
- after the handoff turn, at every resume out of a failed handoff, and when a held phase is re-entered at its hold point, against the phase's commit: a protected change pauses the phase as a failed handoff, before the handoff is validated and copied and without a phase record. The run's `lastError` names the paths.

**A stop's close is not checked.** A person who edits a protected file at a declared or held stop changes it on purpose. The change is committed with the stop and listed under `reviewCorrections`, as any other correction: in `file-reconciliation.json` at a declared stop, in `correction-reconciliation.json` at a held one.

**What the check does not resist.** A process that runs outside the sandbox (a gate step, an allowed command, any command in unsafe mode) and tampers on purpose can defeat the check in two ways it does not close:

- a clean filter added to the repository's git config: the check hashes files as `git add` does, filters included, so a protected file can hold content on disk that the gate reads while it hashes, and is committed, as its base content;
- an edit of the phase base recorded in `status.json` under phax's state root: phax reads the base once per phase entry, before the agent's turn, so an edit during the turn is not used, but a resume reads it again, and a commit-only resume or a resume out of a failed handoff has no other source.

A replace ref (`git replace`) standing a forged commit in for the base does not work: every git call the check makes reads objects as stored.

**Residual: config planted by gate code.** Gate steps and allowed commands run agent-written code unconfined on Claude Code and Vibe. That code can plant a clean filter, `diff.external` or `core.sshCommand` in the repository's common `.git/config` or a worktree's `config.worktree`, and phax's own git calls would then read it. The worktree git hardening (see "What phax does not take from the worktree") does not close this. A later change that runs gate steps and allowed commands under an OS sandbox keeping `.git` read-only will.

**Two ways on after a pause.** `resume-instructions.md` names each path still changed, the commit to put it back from by its hash (the phase base after a gate pause, the phase commit after a handoff pause) with the command that does it for each path (`git --literal-pathspecs checkout <commit> -- '<path>'`, which reads the path as a file name even when it looks like a pathspec such as `:(exclude)…`, or removing a created one), and both ways: put each file back in the phase worktree and run `phax resume <run> --yes`, or make the change on the base branch yourself and start a new run. `phax reset-phase` is not a way on: it throws the phase's work away.

**Refusals.** A skill edit grant (`--allow-skill-edits`) on a file a protected glob matches is refused at preflight with exit 11, naming the file and the entry, before any phase runs. A protected list in an overlay or over a submodule, and an entry naming a directory, are refused as the key above says.


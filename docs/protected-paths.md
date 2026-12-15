# Protected paths

Some files of a project record a human decision, and a gate reads them. A linter's configuration is one of them. `oxlint` fails on a rule set to `error` unless `.oxlintrc.json` lowers that rule or turns it off, for the whole project or for some files. So an agent that cannot fix a lint error can lower the rule in that file, and the gate then passes. A type checker's `tsconfig.json`, a test runner's configuration and a baseline of accepted violations are other such files. A plan's prose is not a boundary that holds the agent back from them, and the write sandbox lets the agent, or any command it runs, write anywhere in the worktree. `protectedPaths` lists the files whose change is the operator's decision, and no phase of a run may land a change to them.

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "protectedPaths": [".oxlintrc.json", ".oxfmtrc.json", "tsconfig.json"]
}
```

**The effective protected list.** What a run actually protects is the union of these globs:

- the global `protectedPaths`
- the run's gate profile's own `protectedPaths`
- every `runsFrom` and `protectedWrites` glob of the global `beforeGate` steps, and of the profile's own
- the path of the loaded phax.json

[Gate profiles](gate-profiles.md#before-gate-steps-and-protected-writers) describes `beforeGate` and protected writers. A project that declares none of these protects nothing, as today. Such a project has no global or profile `protectedPaths` and no writer. Once any glob is declared, phax.json's own path joins the list too, so that a phase cannot widen its own boundary.

**phax.json alone declares protection.** Only `phax.json` may carry the keys that declare protection. They are `protectedPaths`, a top-level `beforeGate`, a profile's own `protectedPaths`, and a step's `protectedWrites` and `runsFrom`. `phax.local.json` and `~/.phax/config.json` may not carry any of them, whichever profile an overlay puts in place for a workspace. When an overlay carries one, phax exits 2 and names the overlay and the key.

The key itself is a non-empty list of globs, in the same dialect as the `assignments` globs. phax refuses these entries:

- A malformed entry exits 2, and the refusal names `protectedPaths[N]`.
- A glob inside a submodule declared in `.gitmodules` is refused, because the submodule's files are not the project's tree.
- An entry with no `*` or `?` that names a directory, in HEAD or on disk, is refused too, with exit 2. A glob covers files, so `vendor/rules` would protect nothing. Write `vendor/rules/**` instead.

A `protectedWrites` entry must be a literal file path, and only one step may name it. No `runsFrom` glob may match it, and neither may phax.json's own path. When a `runsFrom` glob matches no tracked file at the run's base, `phax run` or `phax resume` stops with exit 2, before any agent turn. `phax validate` lists the protected paths, each with its origin.

**Each entry keeps its origin.** In `security.json`, `protectedPaths.globs` is a list of `{ glob, origin }`. The origin is one of `global`, `profile`, `beforeGate:<id>` or `config`, and `config` stands for the loaded phax.json's own path. A version-3 file from an older record recorded no origin, and the package's upgrade gives `Unknown` for each entry.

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

**Native rules.** Where the provider can refuse a write before it happens, phax asks it to, in secure mode only. phax passes the rule for every glob that is a literal path, or `**/` followed by a literal path, and any other glob gets no native rule. The rules cover a protected writer's `protectedWrites` and `runsFrom` paths exactly as they cover every other protected path. So the agent's own session is denied those paths whether or not a writer also protects them. However, phax lifts no native rule for the writer itself. The writer's command never runs inside an agent session, so there is nothing there to loosen.

| Provider       | Native rule                                               | Enforcement                 |
| -------------- | --------------------------------------------------------- | --------------------------- |
| `claude-code`  | `Edit(//…)` deny rules in the inline settings              | `enforced` or `partial`     |
| `mistral-vibe` | `write_file` and `edit` denylist entries                   | `enforced` or `partial`     |
| `codex-cli`    | none                                                      | `commit-check-only`         |
| unsafe mode    | none, on any provider                                     | `commit-check-only`         |

`enforced` means that every glob of the list has a native rule, and `partial` means that some do not. The enforcement is recorded in `security.json`, with the protected globs (`protectedPaths`).

**The check is the guarantee.** A native rule only covers a provider's own file tools. The check compares the phase's files with the phase base, and it runs after every gate attempt in the fix loop, whatever the steps' exit codes. It catches what a native rule misses:

- a shell command that the agent runs
- a gate step that writes the file
- Codex and unsafe mode
- a wildcard glob

The check sees a path that is created, edited, deleted or renamed, and a change of type counts as an edit. It also sees the files that git does not show:

- untracked and ignored files
- an ignored file that was forced into the index (`git add -f`) and not committed
- a tracked file that was dropped from the index (`git rm --cached`), which the check reads as deleted
- tracked files whose index bits hide an edit

A failed attempt goes through the usual fix loop. Its prompt names each path and the phase base commit, and asks that each path be put back to its content there. The result is recorded in `gate-attribution.json`.

The check has a cost. In a project that declares protected paths, every check walks the base tree and lists every untracked file. It also lists and `lstat`s every ignored file, `node_modules` included. The protected files are hashed by a single git process.

**The agent's commands and a protected writer's.** A before-gate step without `protectedWrites` is allowed to the agent exactly as a gate step is. It joins the per-command allowlist on Claude Code and Vibe, with the `source` recorded as `before-gate`. See [Shell command execution](security.md#shell-command-execution). phax never adds a protected writer's own command to the agent's allowed set itself, because that command runs only as a before-gate step, outside any agent session.

phax also does not refuse, narrow or deny a configured allowance that happens to cover a writer's command by an exact match or a token prefix. Such an allowance can be `security.agentCommands`, a project script or an interpreter. Nothing needs phax to refuse it. If the agent runs the writer's command anyway, or reaches a protected file any other way, the agent has changed a protected path. The agent check below catches that change before any before-gate or gate step runs, and the change is visible in the reconciliation diff. The attempt then fails as a protected-paths failure, exactly as an edit made by any other means would.

**The agent's changes are checked first, before any step.** The protected-paths check above runs on the agent's changes against the phase base, right after the agent's turn and before the first before-gate step. A protected change there fails the attempt, and no before-gate or gate step runs, as today. Each before-gate step then gets its own, narrower check once it ends:

- When a plain step, which has no `protectedWrites`, changed any protected path, it fails the attempt, and the failure names the step and the path.
- When a protected writer changed a protected path outside its own `protectedWrites`, the writer is refused outright. The worktree goes back to what it held just before that step, and the phase pauses for the operator with no fix attempt counted.

A writer may freely change any path that is not protected, alongside its own `protectedWrites`.

**A commit-only resume admits only the recorded write.** A phase can pause as a failed commit after its gate passed. Resuming that phase does not re-run the before-gate steps. Instead, the resume admits a change attributed to a protected writer only where the path's current content matches, by blob id, what the passing attempt recorded for that writer. Otherwise the phase pauses again as a failed commit, and the pause names the path. So a hand edit of a writer's output between the gate passing and the commit is caught, the same way as a hand edit of any other protected path.

**A stated limit.** `runsFrom` protects the writer's own script and its configuration, which are the files that its command is written to run from. It does not reach what that command's interpreter or package manager may also touch: `node_modules`, the lockfile, `package.json`, or the interpreter itself. A phase can still change these. Declaring a protected writer does not stop it, and `phax` does not pretend otherwise.

**Links fail closed.** The check cannot see through a symbolic link or into a nested repository. So it counts one as a protected change wherever a protected glob could match a path below it. That is the case for any `**/` glob, and for a glob whose leading segments match the link's path or a path above it, with letter case ignored. The check names a new, retargeted or type-changed symbolic link as `symlink`, and it names an ignored one the same way. It names a gitlink, or an untracked directory that is a repository, as `nested-repository`.

An ignored symbolic link whose target is inside the worktree, such as a package manager's links under `node_modules`, is let through for a `**/` glob that cannot match across the link's own name. For a link named `pkg`, `**/.oxlintrc.json` lets it through, but `**/pkg/.oxlintrc.json` does not. Every file below such a link is checked at its real path. A link that leads outside the worktree, to its root or into `.phax-context/` is named. So a package manager that links into a store outside the project, such as pnpm's global virtual store, fails every phase under a `**/` glob.

**Prefer literal paths or narrow globs.** A `**/` glob matches at any depth, ignored folders included, and the check counts an ignored file as created. A setup or gate command may write a file there, such as a dependency's own `allow.json` under `node_modules` or a copied `.env`. That file then fails every phase from its first attempt, and the agent has nothing it can put back. When the files sit at known places, write `packages/*/.oxlintrc.json` rather than `**/.oxlintrc.json`.

**Letter case is ignored** on every host. `**/.OxlintRC.json` protects `.oxlintrc.json`, and a path that differs only by case matches the same entry.

**After the commit.** The check also runs at points where the fix loop does not:

- At a commit-only resume, which follows a phase paused as a failed commit, the check runs against the phase base before anything is committed. A protected change pauses the phase as a failed commit again, and the pause names each path.
- After the handoff turn, at every resume out of a failed handoff, and when a held phase is re-entered at its hold point, the check runs against the phase's commit. A protected change pauses the phase as a failed handoff, before the handoff is validated and copied and without a phase record. The run's `lastError` names the paths.

**A stop's close is not checked.** A person who edits a protected file at a declared or held stop changes it on purpose. The change is committed with the stop and listed under `reviewCorrections`, as any other correction is. At a declared stop it is listed in `file-reconciliation.json`, and at a held one in `correction-reconciliation.json`.

**What the check does not resist.** A process that runs outside the sandbox can tamper on purpose. Such a process is a gate step, an allowed command, or any command in unsafe mode. It can defeat the check in two ways that the check does not close:

- A clean filter added to the repository's git config. The check hashes files as `git add` does, filters included. So a protected file can hold content on disk that the gate reads, while the file hashes, and is committed, as its base content.
- An edit of the phase base recorded in `status.json` under phax's state root. phax reads the base once per phase entry, before the agent's turn, so an edit made during the turn is not used. But a resume reads the base again, and a commit-only resume or a resume out of a failed handoff has no other source for it.

A replace ref (`git replace`) that stands a forged commit in for the base does not work, because every git call that the check makes reads objects as stored.

**Residual: config planted by gate code.** On Claude Code and Vibe, gate steps and allowed commands run agent-written code unconfined. That code can plant a clean filter, `diff.external` or `core.sshCommand` in the repository's common `.git/config` or in a worktree's `config.worktree`. phax's own git calls would then read it. The worktree git hardening does not close this, as "What phax does not take from the worktree" explains. A later change that runs gate steps and allowed commands under an OS sandbox, keeping `.git` read-only, will close it.

**Two ways on after a pause.** `resume-instructions.md` names each path that is still changed, and the commit to put it back from, by its hash. That commit is the phase base after a gate pause, and the phase commit after a handoff pause. For each path, the file also gives the command that puts it back, which is `git --literal-pathspecs checkout <commit> -- '<path>'`, or removing the path when it was created. That command reads the path as a file name even when it looks like a pathspec such as `:(exclude)…`. The file then gives both ways on:

- Put each file back in the phase worktree, and run `phax resume <run> --yes`.
- Make the change on the base branch yourself, and start a new run.

`phax reset-phase` is not a way on, because it throws the phase's work away.

**Refusals.** A skill edit grant (`--allow-skill-edits`) on a file that a protected glob matches is refused at preflight with exit 11, before any phase runs. The refusal names the file and the entry. A protected list in an overlay or over a submodule, and an entry that names a directory, are refused as the rules of the key above say.

---
status: Completed
date: 2026-12-17
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-17
  baseline: 6fa8739
---
# Fewer git processes for the same work

## 1. Context

Every git process phax starts goes through the Git port, and src/infra/git.ts implements the port. Today one port operation is usually one git process, and a step of phax is a sequence of port calls.

Writing a record runs one `git hash-object -w --stdin` for each record file, then `read-tree --empty`, `update-index --index-info`, `write-tree` and `commit-tree` against a scratch index, then `update-ref --stdin` as a compare-and-swap on the records branch. That is N + 5 processes for N files.

Starting a phase checks whether the phase branch exists (`rev-parse --verify`), creates it (`branch`), resolves it again to get its base commit (`rev-parse --verify`) and opens the worktree (`worktree add`). `worktree add` runs its own nested `symbolic-ref` and `reset --hard`, which phax does not choose.

Committing a phase runs `status --porcelain`, `add -A`, `commit` and `rev-parse HEAD`. Saving the phase's patch and reconciling its files then run `diff HEAD^ HEAD` and `diff --name-status HEAD^ HEAD` over the same pair of commits.

The test suite isolates git from the operator's configuration (tests/helpers/isolateGit.ts). Each test repository is still made with `git init` followed by one `git config --local` per key (`user.email`, `user.name` and others), and 126 test files repeat that pattern.

On 2026-11-22 the integration suite was traced file by file (spikes/tests-that-drive-a-run). The traced files started 34,354 git processes:
- `config --local`, the tests' setup: 4,082 (11.9%)
- `rev-parse` in all its forms: 5,985 (17.4%)
- `hash-object -w --stdin`, one per record file: 1,945 (5.7%)
- `read-tree`, `update-index`, `write-tree` and `commit-tree`: 3,416 (10.0%)

Under the suite's load a git process costs about 20 ms; alone it costs about 4 ms. One held run with records on and two phases is 60 git processes.

Ground read:

- `src/infra/git.ts` — The records writer (writeTreeCommitEffect, about line 390) runs one `hash-object -w --stdin` per file, then `read-tree --empty`, `update-index --index-info`, `write-tree`, `commit-tree` and `update-ref --stdin` against a scratch index. Protected-paths hashing already uses one `hash-object --stdin-paths` for every file (about line 945), and `diff-tree --stdin` compares many commits in one process (about line 239). These are the precedents. `branchExists`, `headCommit`, `diffNameStatus` and `commitPatch` are one process each.
- `src/ports/git.ts` — The Git port. Today each operation is usually one git process; the port is the only route to git.
- `src/app/worktree.ts` — Phase branch preparation: `branchExists`, then `createBranch`, then `resolveRef` of the new branch, which checks that the branch resolves to a full commit name. The run branch takes another `branchExists`.
- `src/app/commit.ts` — commitPhase: `worktreeIsClean`, `commit` (`add -A` + `commit`), then `headCommit`. saveDiffPatch reads `commitPatch` (`diff HEAD^ HEAD`), and reconcilePhaseFiles separately reads `diffNameStatus` of the same pair.
- `tests/helpers/isolateGit.ts` — Points GIT_CONFIG_GLOBAL at an empty file, sets GIT_CONFIG_NOSYSTEM and its own XDG_CONFIG_HOME, and clears the identity variables. The repository-local keys are still set by each test file, with one `git config --local` per key.
- `spikes/tests-that-drive-a-run/measures.md` — Per-file trace of the integration suite. A held run with records on (two phases) is 60 git processes, nested ones included: 7 for the test's repository, then about 15 per phase to branch, open the worktree, commit and diff, and about 23 per phase to write the record.
- `spikes/tests-that-drive-a-run/measure.mjs` — Counts git processes per test through GIT_TRACE2_EVENT. The same tool can measure the result.

## 2. Problem

About half of the slow integration files' time is spent in git processes. `heldStopRun` spends 40.7 s of 81.0 s in 2,025 of them, `stopRecords` 44.5 s of 76.1 s in 2,492, and `recordsBranchSync.acceptance` 46.0 s of 47.4 s in 1,326. Sharing setup between tests was measured in the same spike and dropped, because the repeated prefixes are small. What remains is the number of processes each step of phax takes.

That number is higher than the work needs. A record commit pays one process per file where one process can hash every blob. A phase start and a phase commit read the same ref, HEAD or diff twice inside one command. Every test repository pays one process per config key. Nothing stops the count from growing again: a new port call adds a process that no test notices.

Interactive commands that walk records (`phax records explain`, `phax prune`, `phax finding`) pay the same costs. A real run gains little, about 1 s a phase against minutes of agent and gate time. The suite pays each extra process thousands of times.

## 3. Product goal

phax does the same work with fewer git processes. The record write, the phase start and the phase commit produce the same refs, trees, commits and record files as today. A record write's process count stops growing with the number of files. A test repository is set up in a constant number of processes. A test counts the git processes of one phase with its record, so the count cannot creep back up unnoticed.

> Same objects, same refs, same files: only the number of git processes changes, and a test holds that number.

## 4. Terminology

- **git process** — One execution of the `git` binary that phax itself starts through the Git port. Git processes that git starts on its own (for example the `symbolic-ref` and `reset --hard` inside `worktree add`, or a hook) are nested processes and are not phax's git processes.
- **record write** — Writing one record commit to the records branch: storing the record files' blobs, building their tree, creating the commit on the branch tip and moving the branch ref by compare-and-swap.
- **phase start** — Preparing a phase's branch and opening its worktree, up to the point where the agent is launched.
- **phase commit** — Committing the phase's worktree, reading the new commit, and reading its diff against its parent for the phase's diff.patch and its changed-paths reconciliation.
- **guarding read** — A second read of the same ref or commit inside one command that exists to detect a change made between the two reads, or to check the result of a write phax just made. A guarding read is kept. Any other repeated read is redundant.
- **process budget** — The stated number of git processes that one phase start, phase commit and record write may take together, held by a test.
- **test repository setup** — The steps a test takes to create a git repository for itself: `git init` and its repository-local configuration keys.

## 5. Functional requirements

### 5.1 Record blobs in a constant number of processes

WHEN phax writes a record commit THE system SHALL store all of the record's file blobs using a number of git processes that does not depend on the number of record files.

### 5.2 Record write process count is bounded

WHEN phax writes a record commit of any number of files THE system SHALL start no more git processes than the stated record-write count for a single file.

### 5.3 Record objects are unchanged

The system shall produce, for the same record files, message, parent and commit identity and time, the same blob, tree and commit object ids as it does today, and move the same records ref.

### 5.4 Record ref still moves by compare-and-swap

IF the records branch tip differs from the tip the record write expected THEN the system SHALL fail the record write without moving the ref, as it does today.

### 5.5 Phase start checks a branch once

WHEN phax starts a phase THE system SHALL make no redundant read of the phase branch, keeping only guarding reads.

### 5.6 Phase commit reads the new commit once

WHEN phax commits a phase THE system SHALL make no redundant read of the worktree's HEAD, keeping only guarding reads.

### 5.7 Phase commit reads its diff once

WHEN phax commits a phase THE system SHALL obtain the phase commit's patch and its changed paths against its parent from one git process.

### 5.8 Phase outputs are unchanged

The system shall write the same phase branch, phase commit, diff.patch and reconciled changed paths as it does today for the same phase.

### 5.9 No cache outlives a command

IF a ref or commit changes between two phax commands THEN the system SHALL read the new value in the second command, keeping no git read result from one command to the next.

### 5.10 A test holds the process budget

The test suite shall contain a test that runs one phase start, phase commit and record write through the real git adapter, counts phax's git processes, and fails when the count differs from the stated process budget.

### 5.11 The budget counts phax's own processes

The process budget shall count only the git processes phax starts, not the nested processes that git or a hook starts.

### 5.12 Test repository setup in constant processes

WHEN a test that drives phax creates a git repository THE test setup SHALL initialise it and set all of its repository-local configuration keys in at most two git processes, whatever the number of keys.

### 5.13 Test setup reads no personal configuration

The test repository setup shall read neither the operator's global or system git configuration nor a real `~/.phax`.

## 6. Surface

### internal: records branch commits — normative

Summary: A record written after the change has the same tree and commit ids as the same record written before it, so `phax records explain` reads old and new records alike.

before:

    $ git -C repo cat-file -p phax/records
    tree 4b825dc6...
    parent 9f1c2e0a...
    phax: record run 2026-12-17-invoice-export phase-01

after:

    $ git -C repo cat-file -p phax/records
    tree 4b825dc6...
    parent 9f1c2e0a...
    phax: record run 2026-12-17-invoice-export phase-01
    (same tree, same commit id for the same input)

### internal: Git port record write — indicative

Summary: Writing a record with any number of files starts the same small number of git processes.

before:

    git hash-object -w --stdin      (once per record file, N times)
    git read-tree --empty
    git update-index --index-info
    git write-tree
    git commit-tree <tree> -p <parent> -m <message>
    git update-ref --stdin          (compare-and-swap)
    = N + 5 processes

after:

    git hash-object -w --stdin-paths   (every record file, once)
    git update-index --index-info
    git write-tree
    git commit-tree <tree> -p <parent> -m <message>
    git update-ref --stdin             (compare-and-swap)
    = 5 processes, whatever N

### internal: phase start and phase commit reads — indicative

Summary: A phase start and a phase commit read each branch, HEAD and diff once, except reads that check for a change in between.

before:

    phase start:  rev-parse --verify <branch>; branch <branch> <from>; rev-parse --verify <branch>; worktree add
    phase commit: status --porcelain; add -A; commit; rev-parse HEAD; diff HEAD^ HEAD; diff --name-status HEAD^ HEAD

after:

    phase start:  rev-parse --verify <branch>; branch <branch> <from>; rev-parse --verify <branch> (guard: the created branch resolves to a full commit); worktree add
    phase commit: status --porcelain; add -A; commit; rev-parse HEAD; one diff of HEAD^..HEAD giving both the patch and the changed paths

### internal: process budget test — indicative

Summary: A change that adds a git process to a phase fails a named test that shows the old and new counts.

    ✓ one phase with records on starts 22 git processes (budget 22)

    ✗ one phase with records on starts 24 git processes (budget 22)
      phax's own git processes only; nested ones are not counted
      new: rev-parse --verify phax/records, diff --name-status HEAD^ HEAD

### internal: test repository helper — indicative

Summary: A test makes an isolated git repository with its identity and settings in one call, at a constant process cost.

before:

    git init <dir>
    git -C <dir> config --local user.email test@example.com
    git -C <dir> config --local user.name Test
    git -C <dir> config --local commit.gpgsign false
    ... one process per key

after:

    initTestRepo(dir)
      = git init <dir>, then the keys written in one process (or carried by init itself)
      global and system config never read

## 7. Non-goals

- No change to any persisted format: record files, the records branch layout, run state, diff.patch and commit messages stay byte for byte as they are.
- No change to the git processes that git itself nests, such as the checkout inside `worktree add` or hooks.
- No cache of git results that outlives one phax command.
- No reduction of the git reads inside `phax records explain`, `phax prune` or `phax finding` beyond what the shared record and commit paths give them. Their counts are measured and named, and any further reduction that needs a new port operation is left for a later spec.
- No sharing of setup between tests: it was measured and dropped in the tests-that-drive-a-run spike.
- No dependency on a git version newer than the one CI and the documented floor run.
- No speed target in seconds: the contract is the process count, which the suite's timing follows.

## 8. Acceptance criteria

### Record blobs are stored in one go

Given a repository with a records branch and a record of 1 file, and the same repository with a record of 20 files, when each record is written through the real Git adapter with git processes counted, then both writes start the same number of git processes, and that number is no greater than the record-write count for 1 file. (refs §5.1, §5.2)

### Record ids match today's

Given a fixed set of record files, message, parent commit, and commit identity and time pinned through the environment, with the tree and commit ids today's writer produces for them recorded as fixtures, when the new writer writes the same record, then the blob, tree and commit object ids equal the fixture ids, and `phax/records` points at that commit. (refs §5.3)

### A moved records tip refuses the write

Given a record write that expects the records branch at commit A, while the branch has moved to commit B, when the record write runs, then it fails with a GitError, and the records branch still points at B. (refs §5.4)

### Phase start makes no redundant branch read

Given a repository with a run branch and no phase branch, when phax starts phase-01 through the real Git adapter with its git processes traced, then the phase branch is resolved at most once before it is created and once after (the guarding read that yields its base), and the worktree is opened on that branch. (refs §5.5)

### Phase commit reads HEAD and the diff once

Given a phase worktree with changes, when phax commits the phase through the real Git adapter with its git processes traced, then `rev-parse HEAD` of the worktree runs once and exactly one diff process runs against the new commit's parent. (refs §5.6, §5.7)

### Phase outputs are unchanged

Given the same plan, fake agent output and pinned commit identity and time run before and after the change, when one phase is started and committed, then the phase commit id, the diff.patch bytes and the reconciled changed paths are identical. (refs §5.8)

### A second command sees a moved ref

Given a run whose records branch is moved by plain git between two phax commands, when the second phax command reads the records branch, then it sees the moved tip, not the value the first command read. (refs §5.9)

### The budget test holds the count

Given the process budget test, which runs one phase with records on through the real Git adapter, when the suite runs, then the test passes while phax's git process count equals the stated budget, and fails with the counted and budgeted numbers when one process is added or removed. (refs §5.10)

### Nested processes are not counted

Given a phase whose `worktree add` runs nested `symbolic-ref` and `reset --hard`, when the process budget test counts the phase, then the count includes `worktree add` once and excludes its nested processes. (refs §5.11)

### Test repository setup is constant

Given a test repository made through the shared setup with 3 repository-local keys, and another made with 8, when git processes are counted during setup, then each setup starts at most two git processes, and `git config --local --list` in each repository shows every requested key. (refs §5.12)

### Setup ignores personal configuration

Given a global git config with `user.name = Someone Else` and a `~/.phax` directory outside the test, when a test repository is made through the shared setup and a commit is made in it, then the commit's author is the test identity, and no file under the real `~/.phax` or the global config is read or written. (refs §5.13)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-record-write — How does the record write store its blobs and build its tree?

- stdin-paths — Write the files into the scratch directory, then use one `hash-object -w --stdin-paths`; keep the scratch index (`update-index`, `write-tree`), and drop `read-tree --empty`, since a fresh index file is already empty — abandons: the last few processes: the write stays at about 5 processes instead of 2, and the record content is written to disk once more
- mktree — Write the blobs in one process, then build the tree with `mktree`, one call per directory or `--batch`, with no index — abandons: a constant count: the number of trees grows with the record's directory depth, and phax rebuilds the tree ordering that `write-tree` guarantees today
- fast-import — Write the blobs, the tree and the commit through one `git fast-import` stream — abandons: today's compare-and-swap and error surface: fast-import moves the ref itself with its own rules, so the CAS refusal and the GitError messages would have to be rebuilt on top of it

Recommendation: stdin-paths — It follows the precedent already in git.ts (protected-paths hashing), keeps `write-tree` building the tree, so ids match by construction, and keeps `update-ref --stdin` as the CAS. Paying 3 more processes than fast-import is an acceptable loss next to N + 5 today.

Decision: stdin-paths — by operator (Rémy Loubradou), 2026-12-17
Why: Decided by the operator on 2026-12-17. Advocate: The strongest case for fast-import: one stream writes blobs, tree and commit in a single process, the lowest possible count, and the count stays flat however many files a record holds. Principles: S1. Reversibility: cheap. Revised: none.

### q-budget-form — What form does the process budget take?

- exact-test — A test that fails when the count differs from the stated number in either direction — abandons: low friction: every legitimate change to a phase's git calls, including one that removes a process, must also edit the stated number
- ceiling-test — A test that fails only when the count goes above the stated number — abandons: the ratchet: a saving is never recorded, so later growth can spend it unnoticed
- spike-report — A count printed by the spike tooling and read by hand — abandons: enforcement: nothing in `pnpm check:full` stops the count from creeping back up, which is the brief's point

Recommendation: exact-test — An edit to one number in the change that moves it is cheap. It also documents each added process in review, which is the point of the budget.

Decision: exact-test — by operator (Rémy Loubradou), 2026-12-17
Why: Decided by the operator on 2026-12-17. Advocate: The strongest case for ceiling-test: a change that legitimately removes a process needs no edit to the test, so the budget never gets in the way of an improvement. Principles: S1. Reversibility: cheap. Revised: none.

### q-setup-adoption — Which test files adopt the shared repository setup?

- all-files — Every test file that sets repository-local keys (about 126 today) — abandons: a small diff: the change touches every such file, at a review cost for test files whose gain is a few processes each
- run-drivers — Only the files that drive a run or write records, the ones the trace measured — abandons: one way of doing it: two setup patterns live side by side, and new tests may copy the old one

Recommendation: all-files — The edit is mechanical, and having one setup pattern means no new test copies the per-key pattern back in. That is worth a large but uniform diff.

Decision: all-files — by operator (Rémy Loubradou), 2026-12-17
Why: Decided by the operator on 2026-12-17. Advocate: The strongest case for run-drivers: the diff stays small and reviewable, and it touches only the files where the trace measured a real gain. Principles: S1, S4. Reversibility: cheap. Revised: none.

### q-port-granularity — May one Git port operation do several things that used to be separate operations (for example, the patch and changed paths of a commit in one call)?

- merged-ops — Yes: add port operations that return everything one git process gives, each with its adapter test — abandons: one operation per process as an invariant: the port gains operations that overlap with existing ones, and callers choose between them
- keep-ops — No: keep the current operations and only remove redundant calls in the app layer — abandons: the diff merge: the patch and the changed paths stay two processes, since no existing operation returns both

Recommendation: merged-ops — The diff and record-write savings need it. A new operation with its own adapter test is the route the constraints already allow, and the overlapping operations can be retired when no caller uses them.

Decision: merged-ops — by operator (Rémy Loubradou), 2026-12-17
Why: Decided by the operator on 2026-12-17. Advocate: The strongest case for keep-ops: the port stays one operation per process, with no overlapping operations for callers to choose between. Principles: S1. Reversibility: cheap. Revised: none.

## 10. Implementation-planning note

Settled:

- The contract is the process count with outputs unchanged. Every object id, ref and record file stays what it is today for the same input.
- Guarding reads stay: the `rev-parse --verify` after `branch` that checks the created branch resolves to a full commit, and the records ref compare-and-swap.
- The budget counts phax's own git processes, not nested ones. The spike's GIT_TRACE2_EVENT tooling can tell them apart (parent session) and can measure the result before and after.
- The NEXT_STEPS follow-up "A record commit hashes its files one git process each" is folded into this spec and closes with it.

Left open:

- The exact budget number. It is measured once the change lands and written into the test. Today one phase with records on is about 38 processes (15 for start, commit and diff, about 23 for the record). This spec does not fix the target.
- Which of today's repeated reads in the phase start (the run branch's `branchExists`, the phase branch's) are redundant or guarding. The plan names each one and keeps the guards.
- No git version floor is documented in the README or docs. The code already relies on git 2.31 (`--diff-merges=first-parent`) and 2.37. The plan checks CI's git version and uses no flag newer than those. `hash-object --stdin-paths` and `update-index --index-info` are far older.
- Measured process counts of `phax records explain` and `phax prune` on a fixture with several records, recorded in the plan as the baseline for a later spec.

Constraints:

- All git goes through the Git port and src/infra/git.ts. A new operation is a port operation with its adapter test, and the fake Git layer follows it.
- No persisted format moves: no new fields and no change to record files or commit messages.
- No cache that outlives one command.
- Tests never read the operator's global git config or a real `~/.phax`. The shared setup builds on tests/helpers/isolateGit.ts.
- The architecture guards and lint/knip baselines are the operator's. A change that trips them is fixed in the code.

## 11. Docs page

None — Operators see no change in behavior, commands, config or output. Only the number of git processes changes, and that is internal and held by a test.

## 12. Decision log

- 2026-12-17 q-record-write decided stdin-paths — operator (Rémy Loubradou)
- 2026-12-17 q-budget-form decided exact-test — operator (Rémy Loubradou)
- 2026-12-17 q-setup-adoption decided all-files — operator (Rémy Loubradou)
- 2026-12-17 q-port-granularity decided merged-ops — operator (Rémy Loubradou)

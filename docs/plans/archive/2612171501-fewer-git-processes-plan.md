---
status: Completed
source-spec: docs/specs/2612171239-fewer-git-processes.md
completes-spec: true
approved:
  date: 2026-12-17
  baseline: e97da05
---
# Fewer git processes

Implements spec `fewer-git-processes`. phax does the same git work with fewer git processes, and the outputs stay the same: the same object ids, refs, diff.patch bytes and reconciled paths. The work goes core to surface. First, phase-01 pins today's outputs as characterization tests and adds a trace helper that counts phax's own git processes. Next, the record write stores every blob in one `hash-object -w --no-filters --stdin-paths` (phase-02). Then a merged `commitDiff` port operation returns a commit's patch and its changed paths from one process (phase-03). Phase-04 adds the exact process-budget test and the read-count tests for phase start and phase commit. Phase-05 adds a shared test repository helper that runs at most two git processes (in practice, one). Phases 06, 08 and 09 move every test file that sets repository-local keys onto that helper, and the interactive phase-07 between them reviews the first batch before the rest repeat it.

Ground facts the phases rely on:
- Record write: `writeTreeCommitEffect` in `src/infra/git.ts` (about line 390). Today it runs one `hash-object -w --stdin` per file, then `read-tree --empty`, `update-index --index-info`, `write-tree`, `commit-tree` and `update-ref --stdin` (the CAS). `commitRecordTree` in `src/app/recordPlumbing.ts` reads the branch first (`readRecordsBranch`: a local and a remote `rev-parse --verify`).
- Phase start: `preparePhaseBranch` in `src/app/worktree.ts` runs `branchExists`, then `createBranch`, then `resolveRef` (the guard), and `createPhaseWorktree` runs `addWorktree` plus `ensureInfoExclude` (`rev-parse --git-common-dir`). A rooted layer's worktree guard resolves the common dir once per layer.
- Phase commit: `commitPhase` in `src/app/commit.ts` runs `worktreeIsClean`, `commit` (`add -A` + `commit`) and `headCommit`. Then `saveDiffPatch` calls `commitPatch` (`diff --no-ext-diff --no-textconv c^ c`). Later, `executePlan.ts` calls `reconcilePhaseFiles`, which calls `diffNameStatus` (`diff --name-status c^ c`) on the same commit.
- `tests/helpers/isolateGit.ts` isolates git from the operator's configuration. About 121 test files still run `git init`, then one `git config --local` per key, usually through `disableGitAutoMaintenance` in `tests/helpers/tempGit.ts`, which runs two more.
- The architecture guard in `tests/unit/architecturalGuards.test.ts` lets a test start a child process only through `tests/helpers/boundedSpawn.ts` (`boundedSpawn` / `boundedOutput`).
- CI runs on ubuntu-latest with its system git. Every flag this plan uses (`hash-object --stdin-paths`, `--no-filters`, `update-index --index-info`, `diff --patch-with-raw`) is far older than git 2.31, which the code already relies on.

## Gate profile

`standard`

## Required commands

- (none)

The plan introduces no new command: every phase runs only the existing pnpm scripts and git, which the standard gate profile already covers.

## Technical arbitrations

- No acceptance pair. The identity tests (§5.3, §5.8) must be green before and after the change, so they cannot carry an expected-failure marker, and the budget number is measured only once the change lands (§10). Every test line is therefore in-phase. Loss accepted: no test is frozen before the code it judges. The characterization tests written first in phase-01 and left unchanged afterwards play that role for the outputs.
- Record write: `hash-object -w --no-filters --stdin-paths` over scratch files, as the operator decided (q-record-write). `--no-filters` is required because today's `--stdin` implies no filters, while `--stdin-paths` would apply attribute and EOL filters and change blob ids. `read-tree --empty` is dropped, since a fresh scratch index file is empty. Loss accepted: each record file is written to disk once more, in the scratch directory.
- Merged diff (q-port-granularity, merged-ops): a new port operation `commitDiff(repo, commit)` returns `{ patch, changes }` from one `git diff --no-ext-diff --no-textconv --patch-with-raw <c>^ <c> --`. The adapter parses the raw lines with the existing `parseNameStatus` and returns the patch section exactly as `commitPatch` printed it. `commitPatch` is retired in the same phase (its last caller leaves). `diffNameStatus` stays, because the review reconciliation in `src/app/closeStop.ts` and the commit-less resume paths still call it. Loss accepted: two overlapping diff operations live on the port.
- Phase start reads, named: the run branch's `branchExists` in `prepareRunBranch` (one per run, first read, kept); the phase branch's `branchExists` before `createBranch` (first read, which decides created or existing, kept); `resolveRef` of the new phase branch (the guarding read §10 names, kept); `ensureInfoExclude`'s `rev-parse --git-common-dir` (not a ref read, kept); the worktree guard's one `--git-common-dir` per layer (kept). None of them is redundant under the spec's definition, so §5.5 is held by a test (phase-04), not by a code change. Phase commit: `headCommit` already runs once, and the second diff is removed by `commitDiff`.
- Budget test: it drives the app functions of one phase (`preparePhaseBranch`, `createPhaseWorktree`, `commitPhase`, `reconcilePhaseFiles`, `commitRecordTree`) through the real rooted Git layer, not a full `phax run`. Preflight, handoff and gate processes would otherwise blur the count. It counts top-level trace2 `start` events (a `sid` with no `/`), so processes git nests are left out. It is an exact count over a named list of expected process signatures (q-budget-form, exact-test).
- Test repository helper: `initTestRepo` runs one `git init` and then writes every repository-local key into the new repository's config file in one Node write, so setup is one git process whatever the number of keys. `--template` was not chosen, because it would drop the default template's `info/` and hooks. Loss accepted: the keys bypass git's own config writer. The helper quotes values itself, refuses a key or value it cannot write safely, and its test checks the result with `git config --local --list`.
- Architecture guards: the new port operation follows the existing ports → infra → fake layering. The new test helpers start git only through `boundedOutput`, and writing a config file with Node fs starts no child. Reading `tests/unit/architecturalGuards*.test.ts`, no guard is expected to trip. A phase that trips one stops and reports it instead of working around it. No persisted format changes, so no guard lift.
- Interactive review after the first adoption batch (phase-07): phase-06 sets the pattern that phase-08 and phase-09 repeat on about 80 more files, so a person reviews it once before it spreads.

---

## phase-01 — Identity baseline and git process trace helper {#phase-01-identity-baseline}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

Pin today's git outputs as characterization tests before any code changes: a record write's blob, tree and commit ids, and a phase commit's id, diff.patch bytes and reconciled changed paths. Also add a test helper that counts the git processes phax itself starts. Every later phase keeps these tests green unchanged and counts with this helper.

### Detailed instructions

- Create `tests/helpers/gitProcessTrace.ts`. Export `traceGitProcesses<A>(run: () => Promise<A>): Promise<{ result: A; processes: readonly TracedGitProcess[]; nested: readonly TracedGitProcess[] }>`. It points `process.env.GIT_TRACE2_EVENT` at an absolute file in a fresh temp directory, runs `run`, restores the previous value (or deletes it), reads the file line by line as JSON, and keeps the `event: "start"` lines. A start whose `sid` contains no `/` is phax's own process. A `sid` with `/` (child of a git process) goes in `nested`. Order the processes by their event time. Each `TracedGitProcess` carries its `argv` (without the leading `git`) and a `signature`: the subcommand plus its leading flags, with the values of `-c`/`-C` skipped (the worktree hardening args `-c core.hooksPath=… -c core.fsmonitor=false` are not part of the signature), e.g. `rev-parse --verify`, `worktree add`, `hash-object -w --stdin`, `diff --name-status`. Model the subcommand extraction on `subcommandOf` in `spikes/tests-that-drive-a-run/measure.mjs`, but do not import from spikes/. Also export a pure `signatureOf(argv)` so it can be unit-tested. Remove the temp directory afterwards with `removeTempDir`.
- Create `tests/unit/gitProcessTrace.test.ts`: `signatureOf` on a table of argv (hardening `-c` pairs skipped, `-C <dir>` skipped, the `rev-parse` and `diff` variants) and the sid split on a hand-written trace2 event file (top-level vs `abc/def`). Export a parser for the event text from the helper so the test needs no git.
- Create `tests/integration/gitRecordWriteIdentity.test.ts`. In a fresh isolated repository (`isolateGit`; set `user.name`/`user.email` and `disableGitAutoMaintenance` one key at a time as today, since phase-05 converts the file to the shared helper), write a base commit for the records parent. Then call `writeTreeCommit` through `NodeGitLayer` with a fixed record: at least 6 files, including nested directories (`k1/record.json`, `k1/prompts/deep/turn-1.md`), a non-ASCII path (`k1/clé.md`), an empty file, CRLF content and bytes that are not valid UTF-8. Use a fixed message, the base commit as parent and expectedTip null. Pin the identity and time with `GIT_AUTHOR_NAME/EMAIL/DATE` and `GIT_COMMITTER_NAME/EMAIL/DATE` through `vi.stubEnv` after `isolateGit`. Give the repository a `.gitattributes` (`* text=auto eol=crlf`) and `core.autocrlf=true`, so a later writer that applies filters changes the ids and fails this test.
- In that test, assert the returned commit id, its tree id (`git rev-parse <c>^{tree}`) and every blob id (`git ls-tree -r <c>`) equal literal fixture ids. Compute those literals once by running today's code (this phase changes no src) and paste them into the test. Also assert `refs/heads/phax/records/v1` points at the commit. Add a second case with a parent of null on an absent branch (orphan) with its own literal ids.
- Create `tests/integration/phaseOutputsIdentity.test.ts`. Run today's code path for one phase: `preparePhaseBranch`, then `createPhaseWorktree`, write fixed files into the worktree (an added file, a modified one, a deleted one, a rename, a binary file, a non-ASCII path and an executable-bit change), then `commitPhase`, then `reconcilePhaseFiles`. Use the real `NodeGitLayer` / `makeNodeGitLayer({ repoRoot })` and `NodeFileSystemLayer`, a fake telemetry, and a run folder made the way `tests/helpers/heldRunFixture.ts` makes one (`createRunFolder`). Pick the smallest setup that lets `commitPhase`'s dispatch run. Pin identity and time as above, with a fixed commit subject and body inputs. Assert the phase commit id, the bytes of `<phaseFolder>/diff.patch` and the reconciled entries in `file-reconciliation.json` equal literal fixtures captured from today's code. If the commit body holds a value that varies between runs (a run id, a path under tmp), make it fixed through the inputs. If it cannot be fixed, assert the tree id and the commit's parent and author/committer lines instead of the commit id, and say so in the handoff.
- Change no file under `src/`.

### Planned files to create

- `tests/helpers/gitProcessTrace.ts`
- `tests/unit/gitProcessTrace.test.ts`
- `tests/integration/gitRecordWriteIdentity.test.ts`
- `tests/integration/phaseOutputsIdentity.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Test helper → later tests: `traceGitProcesses(run)` returns phax's own git processes (top-level trace2 sids), each with `argv` and `signature`, plus the nested ones apart. Phases 02–05 count with it and never re-implement the trace parsing.

### Test strategy

- a record of nested, non-ASCII, empty, CRLF and binary files written through the real adapter has today's blob, tree and commit ids, and the records ref points at it — medium · example · literal ids captured from today's writer · in-phase · record-ids-unchanged
- one phase started and committed through today's code path gives the same commit id, diff.patch bytes and reconciled paths — medium · example · literal commit id, patch bytes and reconciliation entries captured from today's code · in-phase · phase-outputs-same
- the trace helper's signature drops -c and -C values and keeps the subcommand with its leading flags — small · table · expected signature per argv · in-phase
- a start event whose sid holds a slash is nested and never counted as phax's own — small · example · hand-written trace2 event lines · in-phase

### Implementation order

1. tests/helpers/gitProcessTrace.ts and its unit test
2. tests/integration/gitRecordWriteIdentity.test.ts, capturing the literal ids from today's writer
3. tests/integration/phaseOutputsIdentity.test.ts, capturing the literal outputs from today's code

### Excluded scope

- Any change under src/ (the record writer changes in phase-02, the diff in phase-03).
- The process budget test (phase-04).
- The shared test repository helper (phase-05).

### Verification

Both identity tests pass on today's code with literal fixture ids, and changing one byte of a fixture file in either test makes it fail, which shows the fixtures are really compared (try it locally, do not commit it).

### Expected handoff content

- The exported API of `tests/helpers/gitProcessTrace.ts` (`traceGitProcesses`, `signatureOf`, the event parser) with an example signature list.
- The literal ids captured and the exact inputs that pin them (env variables, message, parent).
- How `phaseOutputsIdentity.test.ts` builds its run folder, and whether it asserts the commit id or the tree, parent and identity lines (and why).
- Any deviation from the planned file lists, with the reason.

### Commit subject

`test(git): pin record and phase-commit outputs and trace git processes`

### Commit body

Characterization tests pin today's record write ids (blobs, tree, commit, records ref) and a phase commit's id, diff.patch bytes and reconciled paths, so the process reductions that follow must leave outputs identical. A trace2-based helper counts the git processes phax itself starts, leaving nested ones out.

---

## phase-02 — Record write blobs in one process {#phase-02-record-write}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns the port and adapter phases claude-opus-5-5 at medium: the change must keep object ids byte-identical across a subtle filter difference.

A record write stores all its blobs with one `git hash-object -w --no-filters --stdin-paths`, whatever the number of files, and drops `read-tree --empty`. It keeps `update-index --index-info`, `write-tree`, `commit-tree` and the `update-ref --stdin` compare-and-swap, and it produces the same ids.

### Detailed instructions

- In `src/infra/git.ts`, `writeTreeCommitEffect`: inside the scratch directory it already creates, write each file's bytes to its own scratch file (e.g. `<scratchDir>/blobs/<index>`, numbered so no record path reaches the filesystem; the index file stays at `<scratchDir>/index`). Then run one `gitRun(["hash-object", "-w", "--no-filters", "--stdin-paths"], repo, { input })` with one absolute path per line, written through the existing `stdinPathLine`. Split the output into ids, fail with a GitError when the count differs from the number of files (as `compareTrackedFiles` does), and build the `100644 <id>\t<path>` lines in input order.
- `--no-filters` is required: today's `hash-object --stdin` implies no filters, and `--stdin-paths` would otherwise apply `.gitattributes`/`core.autocrlf` conversion and change blob ids. phase-01's identity test has a `.gitattributes` and `core.autocrlf=true` to catch exactly this.
- Drop `read-tree --empty`: the scratch index file does not exist yet, and `update-index --index-info` creates it. Keep `update-index --index-info`, `write-tree`, `commit-tree` (same args) and `updateRefEffect`. With an empty `files` list, run no `hash-object` and no `update-index`. `write-tree` on the absent index gives the empty tree, as before. Check that behaviour in the new test.
- Update the comment above the function to describe the new sequence and its process count (5 processes whatever N).
- Do not change the port signature (`WriteTreeCommitInput`), the fake in `src/infra/fakes/git.ts`, `src/app/recordPlumbing.ts` or any message: the stale-tip detection (`isStaleTipError` checks the command starts with `git update-ref`) must keep working.
- Create `tests/integration/gitRecordWriteProcesses.test.ts` with the real `NodeGitLayer` and `traceGitProcesses` from `tests/helpers/gitProcessTrace.ts`. Case 1: write a record of 1 file and a record of 20 files (nested directories included) and assert both writes start the same number of processes, that number is no greater than the 1-file count, and the signatures are exactly `hash-object -w --no-filters --stdin-paths`, `update-index --index-info`, `write-tree`, `commit-tree`, `update-ref --stdin`. Case 2: an expected tip at commit A while the branch was moved to B with plain git: the write fails with a GitError whose command starts with `git update-ref`, and `refs/heads/phax/records/v1` still points at B. Case 3 (no cache across commands): run `commitRecordTree` once through its own `Effect.runPromise` with the real layers, move the records branch with plain `git update-ref` to a new commit, then run a second `commitRecordTree` in a new `Effect.runPromise`. The second record's parent is the moved tip. Case 4: an empty files list gives a commit whose tree is the empty tree. Set repository keys one at a time as today (phase-05 converts the file).
- Keep `tests/integration/gitRecordWriteIdentity.test.ts` (phase-01) unchanged and green. It is the proof that the ids are unchanged.

### Planned files to create

- `tests/integration/gitRecordWriteProcesses.test.ts`

### Planned files to edit

- `src/infra/git.ts`

### Optional files that may be edited

- `tests/integration/gitRecordsBranchContract.test.ts`

### Boundary contracts

Git port `writeTreeCommit` (producer: src/infra/git.ts; consumer: src/app/recordPlumbing.ts `commitRecordTree`): same input, same output commit id, same ref move by compare-and-swap, and a stale-tip failure still raised as a GitError whose command starts with `git update-ref`. Only the number of processes changes.

### Test strategy

- a record of 1 file and a record of 20 files start the same number of git processes, no more than the 1-file count, with the five expected signatures — medium · example · trace2 top-level process count and signature list · in-phase · record-blobs-one-process
- a record write expecting tip A while the branch is at B fails with a GitError and leaves the branch at B — medium · example · GitError command prefix and git rev-parse of the records ref · in-phase · record-cas-refused
- a second command after the records branch was moved by plain git parents its record on the moved tip — medium · example · the second commit's parent equals the moved tip · in-phase · no-stale-read
- the phase-01 record ids stay identical under the new writer, filters and CRLF included — medium · example · phase-01 literal fixture ids · in-phase · record-ids-unchanged
- an empty record gives the empty tree — medium · boundary · the well-known empty tree id · in-phase

### Implementation order

1. Write gitRecordWriteProcesses.test.ts against today's writer and see the count case fail
2. Change writeTreeCommitEffect
3. Run the identity, contract and new tests

### Excluded scope

- The commit diff merge (phase-03).
- Any change to recordPlumbing.ts, the port interface or the fake.
- Reducing the reads in readRecordsBranch, records explain or prune.

### Verification

`gitRecordWriteIdentity.test.ts` passes unchanged. The new process test shows the same count for 1 and 20 files, with no `read-tree` and a single `hash-object`. The existing `gitRecordsBranchContract.test.ts` writeTreeCommit cases still pass for both the real adapter and the fake.

### Expected handoff content

- The new process sequence of `writeTreeCommitEffect` and its count (5 whatever N), plus the 2 reads of `readRecordsBranch` that `commitRecordTree` adds.
- Confirmation that `--no-filters` is used and why.
- The measured counts for 1 and 20 files.
- Any deviation from the planned file lists, with the reason.

### Commit subject

`perf(git): hash a record's blobs in one process`

### Commit body

writeTreeCommit now writes the record files to its scratch directory and hashes them all with one `git hash-object -w --no-filters --stdin-paths`, and drops `read-tree --empty`, since a fresh scratch index is already empty. A record write is 5 git processes whatever its number of files, instead of N + 5. --no-filters keeps the blob ids identical to the old --stdin path, and the identity test pins them.

---

## phase-03 — Merged commit diff operation {#phase-03-commit-diff}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns the port and app phases claude-opus-5-5 at medium: a new port operation crossing infra, fake and three app modules, with byte-identical output.

A phase commit reads its patch and its changed paths from one git process. A new Git port operation `commitDiff` returns both. `commitPhase` and `commitPhaseSequence` pass the changes on to the reconciliation, and `commitPatch`, whose last caller leaves, is retired.

### Detailed instructions

- In `src/ports/git.ts`, add `commitDiff(repo: string, commit: string): Effect.Effect<CommitDiff, GitError>`, where `CommitDiff = { readonly patch: string; readonly changes: readonly NameStatusEntry[] }`. Doc: the patch is what `git diff <commit>^ <commit>` prints with no external diff and no textconv (byte for byte what `commitPatch` returned), and `changes` is the name-status with renames that `diffNameStatus(path, commit)` returns, both from one git process. Remove `commitPatch` from the port.
- In `src/infra/git.ts`, implement it with one `gitRun(["diff", "--no-ext-diff", "--no-textconv", "--patch-with-raw", `${commit}^`, commit, "--"], repo)`. Split stdout: the leading raw lines (each starting with `:`) up to the first empty line, then the patch, which is everything after that separator. When the output holds no raw line, the patch is the whole output. Turn each raw line `:<m1> <m2> <o1> <o2> <STATUS>\t<path>[\t<path2>]` into the `<STATUS>\t<path>[\t<path2>]` form and feed those lines to the existing `parseNameStatus`, so the parsing and quoting rules stay one implementation. Remove the `commitPatch` implementation.
- In `src/infra/fakes/git.ts`, add `commitDiff`: log `{ method: "commitDiff", repo, commit }` and answer `{ patch: this.commitPatches.get(commit) ?? "", changes: this.diffNameStatusQueue.get(repo) ?? [] }`, so the tests that seed `commitPatches` and `diffNameStatusQueue` (e.g. `tests/integration/executePlan.test.ts`, which drives deviations through the queue) keep working. Remove the fake's `commitPatch` method and its call variant, and keep the `commitPatches` map.
- In `src/app/commit.ts`, add `changes: readonly NameStatusEntry[]` to `CommitResult`. `saveDiffPatch` becomes a read of `commitDiff` that writes `patch` to `diff.patch` and returns `changes`. `notePhaseCommit` returns them, and `commitPhase` and `commitPhaseSequence` put them in their result. The diffed commit is the phase commit in both (HEAD for `commitPhase`, the phase commit for the sequence), which is the commit `executePlan` reconciles.
- In `src/app/reconcilePhaseFiles.ts`, add an optional `changes?: readonly NameStatusEntry[] | undefined` to `ReconcilePhaseFilesOptions`. When given, reconcile those and make no git call. Otherwise read `diffNameStatus` as today (the review reconciliation in `closeStop.ts` and any path that did not commit in this command).
- In `src/app/executePlan.ts`, keep the commit result's `changes` next to `reconciledCommit` and pass them to `reconcilePhaseFiles` when the commit ran in this command. Leave the commit-less resume paths on `diffNameStatus`.
- Update `tests/integration/gitWorktreeHardening.test.ts` (around line 239), which calls `git.commitPatch`, to call `commitDiff(...).patch`, keeping its assertion that no diff.external, textconv or fsmonitor runs.
- Create `tests/integration/gitCommitDiffContract.test.ts` in the style of `tests/integration/gitCommitChangedPathsContract.test.ts`. With the real adapter, on a commit with an add, a modify, a delete, a rename, a binary file, a non-ASCII path (quoted under `core.quotePath=true`) and a mode change, `commitDiff`'s `patch` equals the stdout of a separate `git diff --no-ext-diff --no-textconv c^ c --`, and its `changes` equal `diffNameStatus(path, c)`. Also check a root-less case your phase needs (a commit whose diff is empty gives an empty patch and no changes). With the fake, the seeded patch and entries come back. Use `traceGitProcesses` to assert the real `commitDiff` is one process. Set repository keys one at a time as today (phase-05 converts the file).
- Keep `tests/integration/phaseOutputsIdentity.test.ts` (phase-01) unchanged and green: it proves diff.patch and the reconciled paths are unchanged.
- Run knip: `commitPatch` must have no export or member left.

### Planned files to create

- `tests/integration/gitCommitDiffContract.test.ts`

### Planned files to edit

- `src/ports/git.ts`
- `src/infra/git.ts`
- `src/infra/fakes/git.ts`
- `src/app/commit.ts`
- `src/app/reconcilePhaseFiles.ts`
- `src/app/executePlan.ts`
- `tests/integration/gitWorktreeHardening.test.ts`

### Optional files that may be edited

- `src/app/eventAdapter.ts`
- `tests/integration/executePlan.test.ts`
- `src/domain/reconciliation/parseNameStatus.ts`

### Boundary contracts

Git port `commitDiff` (producer: src/infra/git.ts and the fake; consumers: src/app/commit.ts saveDiffPatch, and through CommitResult.changes, src/app/executePlan.ts → src/app/reconcilePhaseFiles.ts). The patch must be byte-identical to the retired `commitPatch`, and `changes` identical to `diffNameStatus` of the same commit. `reconcilePhaseFiles` accepts pre-read changes and otherwise reads them itself.

### Test strategy

- commitDiff's patch equals a separate git diff of the same commit and its changes equal diffNameStatus, across add, modify, delete, rename, binary, non-ASCII and mode changes — medium · example · two separate git processes on the same commit · in-phase
- the fake and the real adapter agree on commitDiff's shape for seeded and real commits — medium · contract · shared suite run on both · in-phase
- commitDiff is one git process — medium · example · trace2 top-level process count · in-phase · phase-commit-reads
- the phase commit id, diff.patch bytes and reconciled paths stay identical — medium · example · phase-01 literal fixtures · in-phase · phase-outputs-same
- the phase commit's patch still runs no external diff, textconv or fsmonitor from the common config — medium · example · no marker file written by the planted scripts · in-phase

### Implementation order

1. Port type and adapter commitDiff with its contract test
2. Fake commitDiff
3. commit.ts and reconcilePhaseFiles.ts wiring
4. executePlan.ts passing the changes
5. Retire commitPatch from port, adapter, fake and gitWorktreeHardening.test.ts

### Excluded scope

- Removing diffNameStatus (closeStop and commit-less resumes still read it).
- The budget test (phase-04).
- Any change to persisted files: diff.patch and file-reconciliation.json stay byte for byte.

### Verification

The identity test from phase-01 passes unchanged. The contract test shows the merged output matches two separate diffs. `commitPatch` appears nowhere in src/ or tests/. executePlan's deviation tests still pass on the fake's seeded name-status queue.

### Expected handoff content

- The exact signature of `commitDiff`, `CommitDiff` and where `CommitResult.changes` flows.
- Which call sites still use `diffNameStatus`, and why.
- The git command line used and how the raw section is split from the patch.
- Any deviation from the planned file lists, with the reason.

### Commit subject

`perf(git): read a phase commit's patch and paths in one diff`

### Commit body

A new Git port operation, commitDiff, returns a commit's patch and its name-status changes from one `git diff --patch-with-raw`. The phase commit writes diff.patch from it and hands the changes to the file reconciliation, which no longer diffs the same commit again. commitPatch, whose last caller left, is retired. Outputs are unchanged, and the identity test holds them.

---

## phase-04 — Process budget and read-count tests {#phase-04-process-budget}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns this judgement phase claude-opus-5-5 at medium: the exact budget, its failure message and the nested-process filtering are new designs with no precedent in the repository.

A named test holds the exact number of git processes phax starts for one phase start, phase commit and record write, and fails with the counted and budgeted numbers and the processes added or removed. Read-count tests show that the phase start resolves the phase branch once before and once after creating it, and that the phase commit reads HEAD once and diffs once.

### Detailed instructions

- Create `tests/integration/gitProcessBudget.test.ts`. Set up an isolated repository with a run branch and a records-capable state (set repository keys one at a time as today, since phase-05 converts the file). Outside the trace, build what the steps need: the run folder as `tests/helpers/heldRunFixture.ts` makes it, the rooted layer `makeNodeGitLayer({ repoRoot })`, `NodeFileSystemLayer` and a fake telemetry. Inside one `traceGitProcesses` call, run: `preparePhaseBranch`, `createPhaseWorktree`, write fixed files, `commitPhase`, `reconcilePhaseFiles` with the commit result's `changes`, then `commitRecordTree` for one record of a few files.
- State the budget as an ordered `EXPECTED` array of signatures (for example `rev-parse --verify`, `branch`, `rev-parse --verify`, `worktree add`, `rev-parse --path-format=absolute`, `status --porcelain`, `add -A`, `commit -m`, `rev-parse HEAD`, `diff --no-ext-diff`, the two records-branch reads, `hash-object -w`, `update-index --index-info`, `write-tree`, `commit-tree`, `update-ref --stdin`), and `BUDGET = EXPECTED.length`. Write the list you measure once the earlier phases have landed; the list above is indicative. Name the test `one phase with records on starts <BUDGET> git processes (budget <BUDGET>)`. On a mismatch, fail with a message `one phase with records on starts <counted> git processes (budget <BUDGET>)`, the line `phax's own git processes only; nested ones are not counted`, then `new: …` and `gone: …` listing the multiset difference of signatures. Put the message builder in a small pure function in the test file and unit-test it there: one added process, one removed, and equal counts.
- In the same file, add the nested-process case: assert that the trace holds `worktree add` exactly once among phax's processes, and that the `nested` list holds the `symbolic-ref`/`reset` git ran inside it (or whatever nested starts the CI git version emits; assert that at least one nested start is present and none of them is counted).
- Create `tests/integration/phaseGitReads.test.ts`. Phase start: with a run branch and no phase branch, trace `preparePhaseBranch` + `createPhaseWorktree`. Assert that exactly two `rev-parse --verify` name the phase branch, one before `branch` and one after it (the guard that yields the base), that `worktree add` names that branch, and that `kind` is `created` with a full sha base. Phase commit: in a worktree with changes, trace `commitPhase` + `reconcilePhaseFiles` with its changes. Assert one `rev-parse HEAD` in the worktree and exactly one `diff` process against `<commit>^`.
- If a read turns out redundant under the spec's definition (a second read of the same ref or commit in one command that neither guards a change nor checks phax's own write), remove it in `src/app/worktree.ts` or `src/app/commit.ts` and say so in the handoff. The preamble's analysis expects none.
- Measure, without committing the measuring code, the git process counts of `phax records explain` and `phax prune` on a fixture with several records (reuse `tests/integration/helpers/pruneRepo.ts` and the records explain fixtures with `traceGitProcesses` in a scratch test you delete before committing). Record the numbers and the fixture used in the handoff as the baseline for a later spec.

### Planned files to create

- `tests/integration/gitProcessBudget.test.ts`
- `tests/integration/phaseGitReads.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- `src/app/worktree.ts`
- `src/app/commit.ts`
- `tests/helpers/gitProcessTrace.ts`

### Test strategy

- one phase start, phase commit and record write through the real adapter start exactly the budgeted git processes — medium · example · the stated EXPECTED signature list and its length · in-phase · budget-holds
- a count one above or one below the budget fails with the counted and budgeted numbers and names the added or removed processes — small · example · expected failure message text · in-phase · budget-holds
- worktree add is counted once and the processes git nests inside it are not counted — medium · example · trace2 sids with and without a parent · in-phase · budget-ignores-nested
- phase start resolves the phase branch once before creating it and once after, and opens the worktree on it — medium · example · traced signatures and their order · in-phase · phase-start-reads
- phase commit runs rev-parse HEAD once and exactly one diff against the new commit's parent — medium · example · traced signatures · in-phase · phase-commit-reads

### Implementation order

1. phaseGitReads.test.ts
2. The budget test's message builder and its small cases
3. The budget test, measuring the list once and writing it in
4. The records explain and prune measurement for the handoff

### Excluded scope

- Reducing git reads in records explain, prune or finding (§7).
- The shared test repository helper (phase-05).
- Any new port operation.

### Verification

The budget test passes with the measured list. Adding a throwaway `git.headCommit` call in `commitPhase` locally (not committed) makes it fail with `new: rev-parse HEAD` and the two numbers. phaseGitReads shows the guarded reads only.

### Expected handoff content

- The measured budget number and the full EXPECTED signature list.
- The trace2 nested starts seen under `worktree add` on this git version.
- Each phase-start and phase-commit read named, with redundant or guarding, and any code removed.
- The measured counts of `phax records explain` and `phax prune` on a fixture with several records, the fixture and how they were measured (baseline for a later spec).
- Any deviation from the planned file lists, with the reason.

### Commit subject

`test(git): hold one phase's git process budget`

### Commit body

A budget test drives one phase start, phase commit and record write through the real Git adapter, counts the git processes phax itself starts (trace2 top-level sessions, nested ones left out) and fails when the count moves either way, naming the processes added or removed. Read-count tests show the phase start resolves the phase branch once before and once after creating it, and the phase commit reads HEAD and its diff once.

---

## phase-05 — Shared test repository helper {#phase-05-test-repo-helper}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

Tests create an isolated git repository with all of its repository-local keys in at most two git processes, whatever the number of keys, through one shared helper that never reads the operator's global or system git config or a real `~/.phax`. The new test files of phases 01–04 use it.

### Detailed instructions

- Create `tests/helpers/testRepo.ts` exporting `initTestRepo(dir: string, options?: { initialBranch?: string; bare?: boolean; identity?: { name: string; email: string } | null; keys?: Readonly<Record<string, string>> }): void` and `setLocalConfig(repoDir: string, keys: Readonly<Record<string, string>>): void`.
- `initTestRepo` runs one `git init` through `boundedOutput` from `tests/helpers/boundedSpawn.ts` (the architecture guard allows no other spawn), with `--initial-branch`/`--bare` when asked. That process's env forces isolation whatever the caller did: `GIT_CONFIG_NOSYSTEM=1` and `GIT_CONFIG_GLOBAL` pointing at an empty file the helper owns. It then calls `setLocalConfig` with the default keys (`maintenance.auto=false`, `gc.auto=0`, `commit.gpgsign=false`), the identity as `user.name`/`user.email` when given, and `keys`.
- `setLocalConfig` writes the keys into the repository's own config file in one Node write, with no git process. It finds the file as `<dir>/.git/config` when `<dir>/.git` is a directory, and `<dir>/config` for a bare repository (holding `HEAD` and `objects/`). It falls back to one `git config --local --add`-free path only when neither layout matches, by throwing a clear error that names the directory. Group the keys by section and subsection (`a.b.c` → `[a "b"] c = …`), append them as valid git config text, and quote values with `"` and backslash escapes. Throw on a key that is not `section.name` or `section.sub.name` with safe characters, or a value holding a newline.
- Reimplement `disableGitAutoMaintenance` in `tests/helpers/tempGit.ts` on `setLocalConfig` (`maintenance.auto=false`, `gc.auto=0`), so its existing callers (clones, bare remotes) pay no git process. Keep its name and signature.
- The helper never reads `HOME`, `~/.phax` or `~/.gitconfig`, and never sets `PHAX_HOME`.
- Create `tests/integration/testRepoSetup.test.ts`. (a) With `traceGitProcesses`, a repository made with 3 local keys and one made with 8 each start at most two git processes (expect one), and `git config --local --list` in each shows every requested key with its value, a quoted value with spaces and a backslash included. (b) Set a global config file (via `GIT_CONFIG_GLOBAL`) with `user.name = Someone Else` and a HOME with a `.phax` directory. Make a repository through the helper with the test identity and make a commit: the author is the test identity. The `.phax` directory and the global config file are unchanged (content and mtime). (c) With HOME pointing at a directory whose `.gitconfig` and `.phax` are unreadable (`chmod 000`, restored in teardown), `initTestRepo` still succeeds, which shows its own git process reads neither. Skip (c) only when the process runs as root, and say why in the test name. (d) Bare repository and `setLocalConfig` on a fresh clone.
- Move the new test files of phases 01–04 onto the helper: replace each `git init` + per-key `git config --local` (and `disableGitAutoMaintenance` right after init) with `initTestRepo`, keeping the same identity and keys so their pinned ids do not move.

### Planned files to create

- `tests/helpers/testRepo.ts`
- `tests/integration/testRepoSetup.test.ts`

### Planned files to edit

- `tests/helpers/tempGit.ts`
- `tests/integration/gitRecordWriteIdentity.test.ts`
- `tests/integration/phaseOutputsIdentity.test.ts`
- `tests/integration/gitRecordWriteProcesses.test.ts`
- `tests/integration/gitCommitDiffContract.test.ts`
- `tests/integration/gitProcessBudget.test.ts`
- `tests/integration/phaseGitReads.test.ts`

### Optional files that may be edited

- `tests/helpers/isolateGit.ts`

### Boundary contracts

Test helper → every test that makes a repository: `initTestRepo(dir, { initialBranch?, bare?, identity?, keys? })` makes an isolated repository with the maintenance keys off and the given keys, in one git process. `setLocalConfig(dir, keys)` adds keys to an existing repository with no git process. `disableGitAutoMaintenance` keeps its signature.

### Test strategy

- a repository made with 3 keys and one made with 8 each start at most two git processes and list every requested key — medium · example · trace2 top-level count and git config --local --list · in-phase · setup-constant
- a commit in a helper-made repository is authored by the test identity despite a global user.name, and neither the global config nor a ~/.phax is written — medium · example · commit author line, file contents and mtimes before and after · in-phase · setup-isolated
- the helper's own git process succeeds with an unreadable ~/.gitconfig and ~/.phax, so it reads neither — medium · example · git init exit status under chmod 000 · in-phase · setup-isolated
- a key or value the helper cannot write safely is refused before any write — small · boundary · thrown error naming the key · in-phase
- the phase-01 identity tests keep their pinned ids after moving to the helper — medium · example · phase-01 literal fixtures · in-phase · phase-outputs-same

### Implementation order

1. setLocalConfig and its refusal cases
2. initTestRepo
3. testRepoSetup.test.ts
4. disableGitAutoMaintenance on setLocalConfig
5. Move phases 01–04's new test files onto the helper

### Excluded scope

- Adopting the helper in the other test files (phases 06, 08, 09).
- Any change under src/.

### Verification

testRepoSetup shows one git process for 3 and for 8 keys, and every key listed. The identity and budget tests still pass after moving to the helper. The budget number does not move, because the trace wraps only phax's steps.

### Expected handoff content

- The exact exported API of `tests/helpers/testRepo.ts` and its default keys.
- How a bare repository and a clone are handled, and what setLocalConfig refuses.
- The adoption recipe the next phases apply: what a typical `git init` + per-key block becomes, how identities and `--initial-branch` map, and what stays (clones, worktrees, keys set mid-test).
- Any deviation from the planned file lists, with the reason.

### Commit subject

`test(git): add a shared one-process test repository setup`

### Commit body

initTestRepo makes an isolated repository with one git init and writes every repository-local key in one file write, so setup costs one git process whatever the number of keys. Its own git process never reads the global or system config. disableGitAutoMaintenance now writes its two keys the same way. The new identity, process and budget tests use it.

---

## phase-06 — Adopt the test repository helper: shared fixtures and early files {#phase-06-adopt-first-batch}

**Recommended model:** claude-sonnet-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns the mechanical adoption batches claude-sonnet-5 at medium.

The shared test helpers and fixtures, the e2e helpers, two unit-tier files and the first integration files (approval through cliErrors) set up their repositories through `initTestRepo` instead of one `git config --local` per key.

### Detailed instructions

- For each planned file, replace every `git init` followed by per-key `git config --local …` (and the `disableGitAutoMaintenance` call right after it) with one `initTestRepo(dir, { initialBranch, bare, identity, keys })` from `tests/helpers/testRepo.ts`. Keep the file's own identity, initial branch and every key it set, so pinned ids, authors and assertions stay the same.
- A per-key `git config --local` that a test runs later on purpose (for example to plant a hostile config it then checks phax ignores) is behaviour under test. Use `setLocalConfig` for it when that is equivalent, or leave it and say why in the handoff.
- A clone or bare remote made mid-test keeps its `git clone`/`git init --bare`, then uses `setLocalConfig` (or `initTestRepo` with `bare: true` for an init) for its keys.
- A file whose setup does something the helper cannot express keeps it. List each such file and the reason in the handoff.
- Remove imports that become unused (`disableGitAutoMaintenance`, local `git` wrappers) so lint and knip stay clean. Change no assertion.
- Files in `tests/e2e/` are not run by the gate. Keep them type-correct (`pnpm test:type`) and make the same mechanical change.

### Planned files to create

- (none)

### Planned files to edit

- `tests/helpers/beforeGateRun.ts`
- `tests/helpers/decideVerdictsHarness.ts`
- `tests/helpers/heldRunFixture.ts`
- `tests/helpers/projectOnlyHarness.ts`
- `tests/helpers/reviseHarness.ts`
- `tests/helpers/stoppedRunFixture.ts`
- `tests/fixtures/artifact/stdinDocumentsRepo.ts`
- `tests/fixtures/codeLink/linkedProject.ts`
- `tests/fixtures/codeLink/linkedRun.ts`
- `tests/fixtures/findings/findingRunRepo.ts`
- `tests/fixtures/handoff/phaseWorktree.ts`
- `tests/fixtures/records/branchTipRepos.ts`
- `tests/fixtures/records/jsonContractsRepo.ts`
- `tests/fixtures/run/runCommandsRepo.ts`
- `tests/integration/helpers/confirmRunFixture.ts`
- `tests/integration/helpers/lsScopeFixture.ts`
- `tests/integration/helpers/preflightRepo.ts`
- `tests/integration/helpers/pruneRepo.ts`
- `tests/e2e/helpers/tempEnv.ts`
- `tests/e2e/claudePartialCommands.test.ts`
- `tests/e2e/projectOnlySession.test.ts`
- `tests/e2e/semanticTrace.declaredStop.test.ts`
- `tests/e2e/semanticTrace.heldStop.test.ts`
- `tests/e2e/vibeSecure.test.ts`
- `tests/unit/lsScope.test.ts`
- `tests/unit/releaseNotes/repo.ts`
- `tests/integration/approvalAttribution.test.ts`
- `tests/integration/approvalLedgerRefusal.test.ts`
- `tests/integration/approvalLock.test.ts`
- `tests/integration/approvalRecordCode.test.ts`
- `tests/integration/approvalRecordGround.test.ts`
- `tests/integration/approvalRecordMerge.test.ts`
- `tests/integration/artifactNewHeadlessCommand.test.ts`
- `tests/integration/artifactQuestionsStatus.test.ts`
- `tests/integration/artifactReopen.test.ts`
- `tests/integration/artifactTransitionsJson.test.ts`
- `tests/integration/beforeGatePipe.test.ts`
- `tests/integration/beforeGateProtectionSurfaces.test.ts`
- `tests/integration/bulkRecords.test.ts`
- `tests/integration/cliErrors.test.ts`

### Optional files that may be edited

- `tests/helpers/testRepo.ts`

### Test strategy

- every adopted file's tests pass unchanged with the shared setup — medium · example · each file's existing assertions · in-phase · setup-constant

### Implementation order

1. Shared helpers and fixtures first (many integration files depend on them)
2. Then the integration, unit and e2e files in the list

### Excluded scope

- Files outside this phase's list (phases 08 and 09).
- Changing any assertion or test behaviour.
- Any change under src/.

### Verification

No file in the list still runs `git config --local` for a key at repository setup (grep the list), except the ones the handoff names with a reason. The whole suite passes.

### Expected handoff content

- The files converted, and each file left with per-key config or a setup the helper cannot express, with the reason.
- Any change made to `tests/helpers/testRepo.ts` and why.
- Any deviation from the planned file lists, with the reason.

### Commit subject

`test: set up shared fixtures' repositories in one git process`

### Commit body

The shared test helpers and fixtures, the e2e helpers and the first integration files make their repositories with initTestRepo instead of one git config process per key. Identities, branches and keys are unchanged, and so are the assertions.

---

## phase-07 — Review the adoption pattern {#phase-07-review-adoption}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Mode:** interactive

A person reviews the first adoption batch before phase-08 and phase-09 repeat the same edit on about 80 more files, and corrects the pattern once if needed.

### Detailed instructions

- Review what phase-06 did with `initTestRepo` and `setLocalConfig` in the shared helpers and fixtures (`tests/helpers/*.ts`, `tests/fixtures/**`) and in a few integration files (for example `tests/integration/approvalAttribution.test.ts`, `tests/integration/bulkRecords.test.ts`).
- The pattern at stake: what a `git init` + per-key block becomes, how identities and `--initial-branch` carry over, when a mid-test `git config --local` is behaviour under test and stays, how clones and bare remotes are handled, and which files were left alone and why.
- Phase-08 and phase-09 repeat this pattern on the remaining integration files. A correction made here (to `tests/helpers/testRepo.ts` or to a converted file) is the version they copy.
- Check that the helper's API still covers every case phase-06 met, so later phases do not invent local variants.

### Planned files to create

- (none)

### Planned files to edit

- (none)

### Optional files that may be edited

- `tests/helpers/testRepo.ts`
- `tests/helpers/tempGit.ts`
- `tests/helpers/heldRunFixture.ts`
- `tests/helpers/stoppedRunFixture.ts`
- `tests/fixtures/records/branchTipRepos.ts`
- `tests/integration/approvalAttribution.test.ts`
- `tests/integration/bulkRecords.test.ts`

### Test strategy

- (none)

### Implementation order

1. Read phase-06's handoff and diff
2. Correct the helper or a converted file if the pattern needs it

### Excluded scope

- Converting further files (phases 08 and 09).

### Verification

The gate passes on the reviewed state, and any correction is committed as the review commit.

### Expected handoff content

- The pattern as reviewed, and any correction made, so phase-08 and phase-09 apply it as is.
- Any deviation from the optional files, with the reason.

### Commit subject

`test: review the test repository setup pattern`

### Commit body

A person reviewed the first batch of the initTestRepo adoption before the remaining files repeat it.

---

## phase-08 — Adopt the test repository helper: integration files codeLink to olderConfig {#phase-08-adopt-second-batch}

**Recommended model:** claude-sonnet-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns the mechanical adoption batches claude-sonnet-5 at medium.

The integration test files from `codeLinkApproval` to `olderConfigRefused` set up their repositories through `initTestRepo` instead of one `git config --local` per key.

### Detailed instructions

- Apply the recipe phase-06 used and phase-07 reviewed (read their handoffs): replace each `git init` + per-key `git config --local` (+ `disableGitAutoMaintenance`) with one `initTestRepo(dir, { initialBranch, bare, identity, keys })` from `tests/helpers/testRepo.ts`, keeping the file's identity, initial branch and every key.
- A `git config --local` that a test runs on purpose later (for example `tests/integration/gitWorktreeHardening.test.ts` plants `core.hooksPath`, `core.fsmonitor`, `diff.external` and a textconv driver to check phax ignores them) is behaviour under test. Use `setLocalConfig` when equivalent, or leave it and say why in the handoff.
- The git adapter tests here (`git*.test.ts`) compare the real adapter's output. Keep their repositories identical, and their `realWorld`/`fakeWorld` structure as it is.
- A clone or bare remote made mid-test keeps its `git clone`/`git init --bare` and uses `setLocalConfig` for its keys. A file whose setup the helper cannot express keeps it, and the handoff says why.
- Remove imports that become unused. Change no assertion.

### Planned files to create

- (none)

### Planned files to edit

- `tests/integration/codeLinkApproval.test.ts`
- `tests/integration/codeReviewRecord.test.ts`
- `tests/integration/completeRunArtifacts.test.ts`
- `tests/integration/complianceReviewRecord.test.ts`
- `tests/integration/configSnapshotRun.test.ts`
- `tests/integration/decideArtifact.test.ts`
- `tests/integration/decideHandAuthored.test.ts`
- `tests/integration/decideLifecycle.test.ts`
- `tests/integration/declaredStop.test.ts`
- `tests/integration/declaredStopClose.test.ts`
- `tests/integration/declaredStopProviderArgv.test.ts`
- `tests/integration/declaredStopRun.test.ts`
- `tests/integration/documentMigrationRefusal.test.ts`
- `tests/integration/effectiveProtectedList.test.ts`
- `tests/integration/findingFateRecords.test.ts`
- `tests/integration/gitBaseline.test.ts`
- `tests/integration/gitBlobSizes.test.ts`
- `tests/integration/gitCommitChangedPathsContract.test.ts`
- `tests/integration/gitCommitPaths.test.ts`
- `tests/integration/gitCommitTree.test.ts`
- `tests/integration/gitDiffNameStatus.test.ts`
- `tests/integration/gitFixSearchContract.test.ts`
- `tests/integration/gitInfoExcludeContract.test.ts`
- `tests/integration/gitObjectPlumbing.test.ts`
- `tests/integration/gitPruneQueries.test.ts`
- `tests/integration/gitRecordsBranchContract.test.ts`
- `tests/integration/gitWorktreeHardening.test.ts`
- `tests/integration/gitWorktreeSnapshot.test.ts`
- `tests/integration/gitWorktreeTreeContract.test.ts`
- `tests/integration/groupCommandsJson.test.ts`
- `tests/integration/handoffReaders.test.ts`
- `tests/integration/handoffTurn.test.ts`
- `tests/integration/handoffTurnProviders.test.ts`
- `tests/integration/inspectionCommandsJson.test.ts`
- `tests/integration/migrateApprovals.test.ts`
- `tests/integration/migrateDocuments.test.ts`
- `tests/integration/migrateDocumentsGateProfile.test.ts`
- `tests/integration/networkPause.test.ts`
- `tests/integration/olderConfigRefused.test.ts`

### Optional files that may be edited

- `tests/helpers/testRepo.ts`

### Test strategy

- every adopted file's tests pass unchanged with the shared setup — medium · example · each file's existing assertions · in-phase · setup-constant

### Implementation order

1. The git adapter test files
2. The remaining files in list order

### Excluded scope

- Files outside this phase's list.
- Changing any assertion or test behaviour.
- Any change under src/.

### Verification

No file in the list still runs `git config --local` for a key at repository setup, except the ones the handoff names with a reason. The whole suite passes.

### Expected handoff content

- The files converted, and each file left with per-key config (a planted hostile key included) or a setup the helper cannot express, with the reason.
- Any deviation from the planned file lists, with the reason.

### Commit subject

`test: set up integration repositories in one git process (2/3)`

### Commit body

The integration files from codeLinkApproval to olderConfigRefused make their repositories with initTestRepo instead of one git config process per key. Keys a test plants on purpose stay as behaviour under test. Assertions are unchanged.

---

## phase-09 — Adopt the test repository helper: integration files perPhaseBranch to writeRevisionRecord {#phase-09-adopt-last-batch}

**Recommended model:** claude-sonnet-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns the mechanical adoption batches claude-sonnet-5 at medium.

The remaining integration test files, from `perPhaseBranch` to `writeRevisionRecord`, set up their repositories through `initTestRepo`. After this phase no test file sets repository-local keys one git process at a time.

### Detailed instructions

- Apply the recipe phase-06 used and phase-07 reviewed (read their handoffs): replace each `git init` + per-key `git config --local` (+ `disableGitAutoMaintenance`) with one `initTestRepo(dir, { initialBranch, bare, identity, keys })` from `tests/helpers/testRepo.ts`, keeping the file's identity, initial branch and every key.
- A `git config --local` that a test runs on purpose later is behaviour under test. Use `setLocalConfig` when equivalent, or leave it and say why in the handoff. A clone or bare remote (for example in `recordsPush`, `recordsSync`, `worldCache`) keeps its `git clone`/`git init --bare` and uses `setLocalConfig` for its keys.
- A file whose setup the helper cannot express keeps it, and the handoff says why.
- Remove imports that become unused. Change no assertion.
- Finally, grep `tests/` for `"config", "--local"` and `config --local`. List in the handoff every remaining hit with its reason, so the operator can see that no repository setup still uses the per-key pattern.

### Planned files to create

- (none)

### Planned files to edit

- `tests/integration/perPhaseBranch.test.ts`
- `tests/integration/phaseRecordAllowlist.test.ts`
- `tests/integration/phaxContextIgnore.test.ts`
- `tests/integration/phaxContextSymlink.test.ts`
- `tests/integration/plansInspectionJson.test.ts`
- `tests/integration/projectOnlyLaunch.test.ts`
- `tests/integration/protectedPathsAdditive.test.ts`
- `tests/integration/protectedPathsCheck.test.ts`
- `tests/integration/protectedPathsGate.test.ts`
- `tests/integration/protectedPathsHandoff.test.ts`
- `tests/integration/protectedPathsNativeRules.test.ts`
- `tests/integration/readFirstWriters.test.ts`
- `tests/integration/recordsExplain.test.ts`
- `tests/integration/recordsExplainStop.test.ts`
- `tests/integration/recordsPush.test.ts`
- `tests/integration/recordsStatusBranch.test.ts`
- `tests/integration/recordsSync.test.ts`
- `tests/integration/recordsWriteParent.test.ts`
- `tests/integration/restoreCommandLiteralPathspec.test.ts`
- `tests/integration/reviewCommandsJson.test.ts`
- `tests/integration/reviewSkillBase.test.ts`
- `tests/integration/reviseArtifact.test.ts`
- `tests/integration/runReviews.test.ts`
- `tests/integration/schemaUpgradeLayers.test.ts`
- `tests/integration/sessionHandoversJson.test.ts`
- `tests/integration/specSurfaceSummary.test.ts`
- `tests/integration/stampedConfigLayers.test.ts`
- `tests/integration/stampedRunFiles.test.ts`
- `tests/integration/stepCommits.test.ts`
- `tests/integration/structuredAnswerFlags.test.ts`
- `tests/integration/structuredOutputRead.test.ts`
- `tests/integration/summaryPlaceholderRefusal.test.ts`
- `tests/integration/vibeFreshStartNote.test.ts`
- `tests/integration/vibeHomeUntouched.test.ts`
- `tests/integration/vibeModelRecords.test.ts`
- `tests/integration/worktreePointerRun.test.ts`
- `tests/integration/worldCache.test.ts`
- `tests/integration/writeAuthoringRecord.test.ts`
- `tests/integration/writeDecisionRecord.test.ts`
- `tests/integration/writeRecord.test.ts`
- `tests/integration/writeReviewRecord.test.ts`
- `tests/integration/writeRevisionRecord.test.ts`

### Optional files that may be edited

- `tests/helpers/testRepo.ts`

### Test strategy

- every adopted file's tests pass unchanged with the shared setup — medium · example · each file's existing assertions · in-phase · setup-constant
- the budget and identity tests still hold after the whole adoption — medium · example · phase-01 fixtures and the phase-04 budget · in-phase · budget-holds

### Implementation order

1. The records files (records*, write*Record)
2. The remaining files in list order
3. The final grep and its report in the handoff

### Excluded scope

- Files outside this phase's list.
- Changing any assertion or test behaviour.
- Any change under src/, and NEXT_STEPS (the run does not edit it).

### Verification

The grep for per-key `git config --local` in tests/ returns only the hits the handoff names with a reason. The whole suite passes, the budget test included.

### Expected handoff content

- The files converted, and each file left with per-key config or a setup the helper cannot express, with the reason.
- The final grep's remaining hits across tests/, each with its reason.
- Any deviation from the planned file lists, with the reason.

### Commit subject

`test: set up integration repositories in one git process (3/3)`

### Commit body

The remaining integration files make their repositories with initTestRepo, so no test sets repository-local keys one git process at a time. Keys a test plants on purpose stay as behaviour under test. Assertions are unchanged.

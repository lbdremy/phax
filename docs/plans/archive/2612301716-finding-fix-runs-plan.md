---
status: Completed
source-spec: docs/specs/2612301632-finding-fix-runs.md
completes-spec: false
approved:
  date: 2026-12-31
  baseline: 6f0bc97
---
# Fix runs that land

`phax do --fixes <run> <id>…` runs a one-phase fix run for code-review findings of a run in `review_open`. The fix run starts from that run's final branch, and its prompt carries the findings as the review recorded them. It is gated with the reviewed run's profile. Once its gate is green and its own reviews have run, it lands on that branch by fast-forward, unless its own code review reports a `bug`. It then records each finding `fixed`, and pushes and comments as the applied publication level allows. A held or stopped landing is retried with `phax resume`, a landed fix run completes, and its runs leave with the reviewed run. This is the first of the spec's two plans: `--test-first` and its proof belong to the second.

The run goes inside-out. phase-01 records the fix in do-request.json (a new 0.54.0 shape, with 0.51.0 frozen) and in run-status.json (in place). phase-02 gives the Git port a rebase and a fast-forward. phase-03 starts a fix run below the command, phase-04 lands it, and phase-05 resumes a held or stopped landing and serializes landings. phase-06 writes the acceptance tests through the real `phax do --fixes`, and phase-07 adds the option and passes them. phase-08 changes the surfaces that come after a landing: finding list, archive, prune and release notes. phase-09 writes the docs. Until phase-07, no production caller can name a fix run, so the repository never exposes a `--fixes` that ends without landing.

Criteria left for the second plan, each covered there and nowhere here: `ac-test-first-never-alone`, `ac-test-first-pair`, `ac-test-first-any-do`, `ac-test-first-no-provider`, `ac-failure-in-handoff`, `ac-comment-proof` and `ac-not-reproduced`. Every other criterion of §8 belongs to this plan.

Cross-phase contract, by exact module path:

- knip runs at every phase in its default and `--production --strict` modes against a protected baseline. It refuses a `src/` file, export or exported type that no production module uses at the end of the phase, even when a test uses it. A phase exports only what another `src/` module imports by its end. Before it finishes, it searches for the users of every export it adds, moves or stops using. The fakes under `src/infra/fakes/` are outside the production run.
- `src/schemas/doRequest.ts` (phase-01): `input` adds `fixes`, and the document gains two required keys after `effortSource`. `fixes` is null or a closed `{ run: <qualified name of the reviewed run>, runId, findings: non-empty F-ids in the order named, startTip: full sha }`. `testFirst` is null or a non-empty list of repo-relative paths, and this plan always writes null.
- `src/schemas/status.ts` (phase-01): run-status gains the required key `fix`, null for every run that is not a fix run. For a fix run it is a closed `{ reviewed: { qualifiedName, shortName, runId }, root: { qualifiedName, shortName, runId }, findings, startTip, onto, gates, landing }`. `reviewed` is the run whose findings are named (a completed fix run when chained). `root` is the run in `review_open` whose final branch and pull request receive the commits, the same as `reviewed` without a chain. `onto` is the root tip that the fix branch currently sits on, `startTip` at first. `gates` lists `{ tree, outcome: green|red, log: <path relative to the run folder> | null }`. `landing` is one closed struct per status: `{ status: waiting }`; `{ status: held, cause: bug, findings }` or `{ status: held, cause: review-failed }`; `{ status: stopped, reason: conflict, tip, paths }`, `{ reason: red-gate, tip, log }`, `{ reason: dirty, paths }` or `{ reason: pull-request, url, state: merged|closed }`; `{ status: landing, from, to }`; `{ status: recorded, from, to, commit }`; `{ status: publishing, from, to, commit, pushed, posted, current }`; `{ status: landed, from, to, commit, posted, unposted }`. Here `from` is the root tip before the move, `to` the fix branch tip landed, and `commit` the landed commit carrying the fate key. The types `FixRecord` and `Landing` are exported only from the phase in which another `src/` module imports them.
- `GitOps` in `src/ports/git.ts` (phase-02) gains `rebaseOnto(worktree, upstream, onto)` → `{ kind: rebased, tip } | { kind: conflict, paths }` and `fastForward(worktree, from, to)` → `{ kind: moved } | { kind: blocked, paths } | { kind: not-at, head }`.
- `src/domain/fixRun/fixTask.ts` and `src/app/fixTarget.ts` (phase-03): the pure projection of a fix into a do-task document, a short name, a subject and a start line, and the resolution of the reviewed and root runs with every refusal of §5.6–§5.9. `prepareDoTask` in `src/app/prepareDoTask.ts` takes a required `fixes: { ref, ids } | null`, which the do command passes as null until phase-07. `PreparedTask` carries `fixes: FixTarget | null`.
- `src/domain/fixRun/landing.ts` and `src/app/landFixRun.ts` (phase-04): the pure hold and step decisions, and the use case `landFixRun`. It is called by `doRun` once the run reaches review and by `phax resume` (phase-05). Two reducer events in `src/domain/events.ts` and `src/domain/reducer.ts`: `FixLandingRecorded` (review_open stays review_open, with a PersistState patch of `run.fix`) and `FixRunLanded` (review_open → completed).
- `src/app/fixRunProof.ts` (phase-04) answers the comment's proof lines for a fixed finding from its fix commit's `Run-Id`, so `phax finding post` renders the same comment again.

## Gate profile

`standard`

## Required commands

- `pnpm exec tsx`
- `pnpm gen:usage-spec`
- `pnpm docs:cli`

Every command is already in `security.agentCommands` of phax.json, so no phax.json change is needed before the run. `pnpm exec tsx` regenerates the schemas package (`pnpm exec tsx scripts/schemas-check.ts --write`), `pnpm gen:usage-spec` regenerates phax.usage.kdl, and `pnpm docs:cli` regenerates docs/cli/reference.md.

## Technical arbitrations

- Where a landing is recorded: in the fix run's run-status.json, under the required key `fix` of the contract. run-status has an unshipped 0.54.0 shape on main (the latest tag is v0.53.0), so the key goes into that shape in place, and older shapes lift it to `fix: null`. This holds only while no release has shipped that shape: the operator cuts no 0.54.0 release between the start of this run and its merge, or run-status would need a frozen 0.54.0 shape and a new stamp. `phax resume`, `phax finding list`, `phax archive` and `phax prune` read this one fact, and do-request.json keeps the request as it was made. Loss accepted: the reviewed run, the findings and the start tip are stored in both files. A run-status.json written by an unreleased main build from before this change no longer decodes, so finish such a run first. `phax ls` keeps the shipped run-list 0.34.0 shape: it shows a fix run's state (`review_open` or `completed`) but not why a landing waits.
- What survives a crash: a landing writes each step to `fix.landing` before going on, in this order. (1) `landing { from, to }` before the fast-forward. (2) The fast-forward of the root's final branch and worktree. (3) One `fixed` fate per finding, then `recorded { commit }`. (4) The push, then `publishing { pushed: true }`. (5) For each finding, `publishing { current: id }` before its comment, then the id added to `posted`. (6) `landed` with `FixRunLanded`. Resume reads the status. Before (1), it lands from the start. At `landing`, the step depends on where the root branch stands: at `to` it goes on at (3), at `from` it starts at (2), and elsewhere it treats the tip as moved. At `recorded`, it goes on at (4). At `publishing`, it never posts `current` again, posts the ids neither posted nor current, and ends `landed` with `current` among the unposted ids. Those ids are named in the `phax finding post` retry. Fates are written only when the root's fate list does not already show the finding fixed by `commit`, so a fate is never written twice. Loss accepted: a crash between a comment reaching GitHub and its record leaves that comment to a person's `phax finding post`, because phax posts a comment at most once rather than at least once.
- How landings are serialized: the landing takes the root run's own run lock (`withRunLock(runKey(namespace, root.shortName))`) from the pull request check to the end of the publication, and it holds that lock through a second gate. A landing that finds the lock active waits, polling every 5 seconds, and prints once `[phax] waiting for the landing on <root qualified name>: its lock is held by pid <pid>`. A stale lock is handled as `Lock.acquire` handles one today. The root run's lock already makes `phax archive` of the root refuse. `phax finding fix` and `phax publish-pr` take no lock and stay unchanged (spec §7). A commit they add meanwhile is a moved tip: the fast-forward answers `not-at`, so the landing rebases and gates again, inside the same lock, until the tip holds still. Loss accepted: a second landing on the same run waits as long as the first one's gate, which can be half an hour.
- How the final worktree moves: `GitOps.fastForward(worktree, from, to)` checks that HEAD is `from`. The blocking paths are the tracked paths with uncommitted changes (staged or not) and the untracked files that are not ignored, where they meet the paths that differ between `from` and `to`. When any path blocks, it answers `blocked` with those paths and moves nothing. Otherwise it runs `git merge --ff-only` there, which moves the branch and the worktree together and keeps every other uncommitted change and untracked file. The rebase is `GitOps.rebaseOnto` in the fix run's own worktree, aborted on a conflict. Loss accepted: an ignored file at a path the fix adds is overwritten, as git overwrites ignored files.
- The trailers: every commit of a fix run carries `Short-Name: <root short name>`, the phase commit and its before-gate step commits alike, beside `Run-Id: <fix run id>` and `Run-Kind: do`. The phase commit adds `Finding-Run: <reviewed run id>` and one `Finding: <id>` per finding, last. Readers: `writeRecord`, `recordsList` and `recordsExplain` key on `Run-Id` and `Phase-Id` and find the fix run's own record. resume's search for a phase's commit also keys on `Run-Id`. `phax finding list` follows a fix by its fate key, so it is unaffected. The reconciliation diffs `HEAD^ HEAD` and reads no trailer. The release-notes script groups by `Short-Name`: it now folds a commit carrying both `Finding-Run` and `Run-Kind: do` under its `Short-Name`'s run, and never lists it under Tasks (phase-08). Loss accepted: a fix run's commits do not carry its own short name, so a reader of the history alone finds the fix run through `Run-Id`.
- The rebase changes the sha: the fate names the landed commit, the one in `from..to` of the root branch that carries the fate key. The landing finds it by that key, so a rebased fix is named by its new sha. `fix.landing.commit` keeps that sha. The phase status's `commitHash`, the phase record and the fix run's reviews keep naming the commit before the rebase, and `phax records explain <landed sha>` still finds the record through `Run-Id`/`Phase-Id`. A second gate run on a rebased tree is recorded in `fix.gates`, with its log under `<run folder>/landing/`. Loss accepted: the phase record names a sha that the root branch does not hold.
- What a completed fix run is: only `FixRunLanded` reaches it, from `review_open`, once the landing ends. `phax ls` shows it `completed`, and its next steps are those of the `finished` answer, none. `phax finding list <fix run>` lists its own reviews' findings under its own name. Each open code-review finding offers `phax do --fixes <fix run> <id> --by <who>`, which lands on the root, and no `phax finding fix`, which only takes a run in review. `phax review-code` answers it as it answers any completed run. Its worktree and branches stay until the root run is archived and pruned, which takes them with it. Loss accepted: a stale worktree of a completed run lingers until then.
- The reviews' base: today the compliance and code reviews take `baseRef` from phase-01's recorded `base`, the commit its branch was created from (`src/app/reviewCode.ts` and `src/app/reviewCompliance.ts`). The fix run's run branch is created at the start tip before `executePlan`, so phase-01 branches from the start tip and both reviews compare from it with no change to the review code. Their diff then holds only the fix run's own commits. Loss accepted: after a rebase, a review would still compare from the start tip, but resume never runs a review again.
- An abandoned or failed fix run and the archive: `phax archive <root>` refuses while any fix run targeting it is neither `completed` nor `archived`, and `--force` does not lift this refusal. `--force` keeps its meaning for the run's own state and dirty worktree. The refusal names each such fix run and `phax archive <fix run>`, with `--force` added for a fix run that is not finished. Loss accepted: giving up a failed fix and its root takes two commands.
- `testFirst` goes into do-request.json now, always null in this plan. do-request takes one new shape in 0.54.0, and adding the key in the second plan would freeze a second shape if a release came in between. Loss accepted: a key that this plan never fills.
- A code review that applies but fails, is refused or answers nothing holds the landing as `held { cause: review-failed }`, as a `bug` does. A `concern` or an `info` never holds it, and without an applying code review the fix lands right after the gate. Loss accepted: an unavailable reviewer costs one `phax resume`.
- The fate comment of a fix-run fix adds two lines to the existing two. The first is `No test failed first: fixed in one phase by <fix run>`. The second is `Its own review left no finding open`, `Its own review left <n> finding(s) open: see \`phax finding list <fix run>\`` or `No code review ran on the fix`. `src/app/fixRunProof.ts` reads them from the fix commit's `Run-Id` and `Run-Kind: do` through the registry and the fix run's reviews, when `pushAndComment` renders the comment. A hand fix's commit has no `Run-Id` and keeps the two-line comment. Loss accepted: a comment posted later counts the findings open at posting time.
- The call's shape: `--fixes <run>` names the reviewed run and the positional operands name the ids, for example `phax do --fixes gate-retry F2 F5`. With `--fixes`, no intent operand is accepted: `--task` adds intent, files and commit text, and `--files`, `--gate`, `--model`, `--effort`, `--name` and `--finish` keep their meaning. Refusals: a call phax cannot read exits 64 (`--fixes` without an id, with an intent, or an id that is not `F<n>` or `C<n>`). A run or finding that cannot be fixed exits 11: a run that is not `review_open` and not a completed fix run, an unknown id, a `C<n>`, a finding at an acceptance test file of the root's plan, and a merged or closed pull request. Each refusal comes before any run folder, registry entry, branch or worktree exists. Loss accepted: the shorthand's intent and `--fixes` cannot be combined.
- Landing gates only a green tree. The tree of the fix branch's tip when the run reached review is recorded green in `fix.gates`. A tree without a green entry is gated again in the fix run's worktree with the run's gate profile, every-phase and terminal steps, before it lands: this covers a rebased tree and a tree a person changed. A red tree stops with `red-gate`. Loss accepted: a person who resolves a conflict pays another gate.
- Acceptance pair: phase-06 writes, and phase-07 passes, the criteria that the command shows: start, prompt, defaults, refusals, landing, hold, publication, stops, resume, dry run and first lines. They run through the real `phax do --fixes` and `phax resume` in a frozen world, `tests/fixtures/fixRun/fixRunWorld.ts`. They fail before phase-07 because `--fixes` is refused as an unknown option, an assertion on the exit code, never a missing module. Pure tables, the Git adapter, the record shapes, concurrent landings, finding list, archive, prune and release notes get in-phase tests in the phase that writes them.
- No security loss: the agent's session, write scope, sandbox and commands do not change. phax itself, not the agent, moves the root's branch, writes the fates, pushes and comments, as `phax finding fix` does. The second gate runs the gate profile's commands in the fix run's worktree, as every gate does.
- Publication: `executePlan` never opens a pull request for a run whose `fix` is not null (from phase-03). After a landing, the fix run's applied finish level governs: `none` pushes and posts nothing, while `push` and `pull-request` push the root's final branch plainly and comment on the root's pull request when it has one. The pull request's state is read again at the landing. Loss accepted: `pull-request` means `push` for a fix run, and the dry run says so.
- Guard lifts the operator merges on main before `phax run` (`tests/unit/architecturalGuards.test.ts`): `CLOSURE_SRC_PENDING = ["src/schemas/history/do-request/0.51.0.ts"]`, with its filter on the closure check, as the guard-lifts skill writes it. No format id is added, so `BRIDGE_ONLY_DECODERS` needs no lift. No phase edits a protected path or `.claude/`, and the run needs no `--allow-skill-edits`. Besides the lift, the operator cuts no 0.54.0 release from the start of the run until its merge, because run-status's 0.54.0 shape changes in place; a release in between would need a frozen 0.54.0 run-status shape and a new stamp. Loss accepted: the closure guard is inexact until the restore after the merge.

## Arbitrated questions

### q-phase-count — The brief prefers about eight phases. This plan has nine: the two Git operations get a phase of their own (phase-02) instead of being written inside the landing phase. Keep nine?

- nine-phases — Nine phases, the Git operations and their contract suite in phase-02 — abandons: One more phase to run, review and gate, which can take half an hour of gate time.
- eight-phases — Eight phases, phase-02 folded into the landing phase — abandons: A landing phase of reviewable size: that phase would design the landing, write a new Git adapter and its contract suite, and change the reducer, the do command and the fate comment in one diff.

Recommendation: nine-phases — The landing is the hardest phase of the run. Its Git operations are adapter work with their own contract suite and no design choice left, so splitting them out keeps the landing phase reviewable. knip does not flag a port method that is not used yet.

Decision: nine-phases — by operator (Rémy Loubradou), 2026-12-31
Why: The landing is the hardest phase of the run. Its Git operations are adapter work with their own contract suite and no design choice left, so splitting them out keeps the landing phase reviewable. knip does not flag a port method that is not used yet. Advocate: The strongest case for eight phases: the two Git operations have one consumer, the landing, so writing them together lets that consumer shape their answers directly, keeps the run near the brief's preferred size and saves a whole phase of review and gate time. Principles: P8, C5. Reversibility: cheap. Revised: none. Phase: phase-02.

## Decision log

- 2026-12-31 q-phase-count decided nine-phases — operator (Rémy Loubradou)

---

## phase-01 — do-request and run-status record a fix {#phase-01-fix-records}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at medium to this run's format, domain, use case, CLI and docs phases.

do-request.json takes a new 0.54.0 shape with the required keys `fixes` and `testFirst`, null for an ordinary task, and its shipped 0.51.0 shape is frozen and lifted to it. run-status.json gains the required key `fix`, null for every run that is not a fix run. Every writer writes null, so `phax do` and `phax run` behave exactly as before.

### Detailed instructions

- Read the preamble's cross-phase contract, the knip rule in particular, and its arbitrations on where a landing is recorded and on `testFirst`. Then read `src/schemas/doRequest.ts`, the run-status part of `src/schemas/status.ts` (`AppliedFinishSchema` and the `closed` helper), `readDoRequestFile` and `readCurrentStampOnly` in `src/schemas/persisted.ts`, `packages/schemas/src/formats/doTask.ts`, and phase-01 of `docs/plans/archive/2612292011-run-profiles-plan.md`, which froze a shipped shape (phax-config 0.51.0) exactly as this phase freezes do-request 0.51.0. Read `.claude/skills/validation-boundaries/SKILL.md` too.
- Freeze before changing. Create `src/schemas/history/do-request/0.51.0.ts` as a byte-faithful copy of today's `DoRequestFileSchema`, in the style and header of `src/schemas/history/phax-config/0.51.0.ts`. Inline every sub-schema (the requester union, the grant pattern and the effort literals) so that it imports only `effect`. Its `$schema` field accepts the 0.51.0 URL exactly as the other frozen modules pin theirs. The header says that phax 0.51.0 up to 0.53.0 wrote the shape, and that in phax only `src/schemas/persisted.ts` and the schemas package import it. It exports `DoRequestV0_51_0Schema`, the type `DoRequestV0_51_0` and `decodeDoRequestV0_51_0` (`errors: "all"`, `onExcessProperty: "error"`, `reportInput: true`).
- Grow the current shape in `src/schemas/doRequest.ts`. `input` adds the literal `fixes`, described as the findings named by `--fixes` with no task document. After `effortSource`, add two required keys. `fixes` is `Schema.NullOr` of a closed struct `{ run: NonEmptyString (the qualified name of the reviewed run), runId: NonEmptyString, findings: NonEmptyArray of strings matching ^F[1-9][0-9]*$ (in the order named), startTip: a full commit sha }`. `testFirst` is `Schema.NullOr(Schema.NonEmptyArray(NonEmptyString))`, described as the regression test files asked for first, null when the call asked for none. For the sha, import `FullCommitShaSchema` from `./status.js` (already in the schemas closure). The struct is closed by the decoder's `onExcessProperty: "error"`, as the rest of the document is. Update the header comment's key count and its import list.
- Lift in the reader. `readDoRequestFile` in `src/schemas/persisted.ts` stops being current-stamp-only. A document stamped 0.51.0 decodes with `decodeDoRequestV0_51_0` and lifts to the current value with `fixes: null` and `testFirst: null`. A newer stamp is refused as today, and so is a document without `fixes` at the current stamp. Rewrite the reader's doc comment as a whole paragraph. `readDoTaskFile` is unchanged.
- Schemas package: in `packages/schemas/src/formats/doTask.ts`, register the 0.51.0 shape of do-request with its decoder and a lift to the latest shape that adds `fixes: null` and `testFirst: null`. Export what the other frozen formats export from `packages/schemas/src/index.ts`, and add its `packages/schemas/history.lock.json` line. Update `tests/type/schemasPackage.ts` and `tests/unit/schemasPackage/exports.test.ts` for the new exports. Run `pnpm exec tsx scripts/schemas-check.ts --write`, then run it without `--write` and make it pass. Never hand-edit a generated file.
- run-status `fix`: in `src/schemas/status.ts`, add `fix: Schema.NullOr(FixRecordSchema)` to `runStatusFields` after `finish`, required, with a comment like `finish`'s. Write `FixRecordSchema` exactly as the preamble's contract gives it, each struct `closed(...)` like `AppliedFinishSchema`, the landing as a `Schema.Union` of one closed struct per status (and per cause or reason). Paths are repo-relative strings, shas full commit shas, ids F-ids, `posted` and `unposted` arrays of F-ids, and `current` an F-id or null. Annotate each struct with a one-sentence description. Export no new type in this phase: no `src/` module reads `fix` yet.
- run-status is unshipped at 0.54.0, so change its next shape in place: no new frozen shape. Where the run-status reader lifts an older shape (0.47.0 and before) to the current one, it lifts to `fix: null`. Where it refuses an older shape as legacy, leave it. Regenerate the schemas package as above.
- Writers: `createRunFolder` in `src/app/runFolder.ts` writes `fix: null` in the run-status it creates. `doRun` in `src/app/doRun.ts` writes `fixes: null` and `testFirst: null` in do-request.json. Search `src/` for every other builder of a `RunStatus` or a `DoRequestFile` (grep `providerPriority:` and `effortSource:`) and give each the new key. Search the tests the same way: `tests/helpers/runStatusFixture.ts` and every fixture that writes a run-status or do-request document. Use `currentSchemaUrl` and `CURRENT_STAMPS`, never a written version.
- Behaviour corpus: in `tests/behaviourCorpus/cases/formats/do-request.json`, add an accepted current case with `fixes` set, an accepted 0.51.0 case, and refused cases for a missing `fixes`, an `F0` finding, a short sha and an unknown key under `fixes`. Add an accepted case with a held landing and a refused case with an unknown landing status to `tests/behaviourCorpus/cases/formats/run-status.json`. Update the encode cases, `tests/behaviourCorpus/subjects.ts` and the frozen entry in `tests/helpers/property/formatRegistry.ts`.
- Tests: create `tests/unit/schemas/doRequestRead.test.ts`. A 0.51.0 do-request reads as the current value with `fixes: null` and `testFirst: null`. A current one without `fixes` is refused at decode, naming `fixes`. A current one with `fixes` round-trips through `encodeDoRequestFile`. In `tests/integration/doRun.acceptance.test.ts`, the do-request it expects gains `fixes: null` and `testFirst: null`; that file's run is over, so it is not frozen.

### Planned files to create

- `src/schemas/history/do-request/0.51.0.ts`
- `packages/schemas/snapshots/do-request/next.schema.json`
- `tests/unit/schemas/doRequestRead.test.ts`

### Planned files to edit

- `src/schemas/doRequest.ts`
- `src/schemas/status.ts`
- `src/schemas/persisted.ts`
- `src/schemas/release.ts`
- `src/app/doRun.ts`
- `src/app/runFolder.ts`
- `packages/schemas/src/formats/doTask.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `packages/schemas/history.lock.json`
- `packages/schemas/snapshots/run-status/next.schema.json`
- `tests/behaviourCorpus/cases/formats/do-request.json`
- `tests/behaviourCorpus/cases/encode/do-request.json`
- `tests/behaviourCorpus/cases/formats/run-status.json`
- `tests/behaviourCorpus/subjects.ts`
- `tests/helpers/property/formatRegistry.ts`
- `tests/helpers/runStatusFixture.ts`
- `tests/type/schemasPackage.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/integration/doRun.acceptance.test.ts`

### Optional files that may be edited

- `packages/schemas/json/do-request.schema.json`
- `packages/schemas/json/run-status.schema.json`
- `tests/behaviourCorpus/cases/encode/run-status.json`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/behaviourCorpus/baseline/package-exports.json`
- `tests/unit/schemasPackage/documents.ts`
- `tests/unit/schemasPackage/frozenHistory.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/behaviourCorpus/coverage.test.ts`
- `tests/integration/doRun.test.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/unit/records/phaseRecordFiles.test.ts`
- `tests/fixtures/findings/findingRunRepo.ts`
- `tests/fixtures/do/doRunWorld.ts`

### Boundary contracts

Producer: `DoRequestFileSchema` and `readDoRequestFile` (`src/schemas/doRequest.ts`, `src/schemas/persisted.ts`), and run-status's `fix` in `src/schemas/status.ts`. Consumers: `doRun` writes do-request.json and `createRunFolder` writes run-status.json, both null for now. phase-03 writes a fix run's values, and phase-04, phase-05 and phase-08 read `fix`. A do-request at 0.51.0 or at the current stamp reaches every reader as the current value, and a newer one is refused.

### Test strategy

- an ordinary do run writes do-request.json with fixes null and testFirst null, and a do-request without fixes is refused at decode — medium · example · the decoded do-request of a real phax do run and the decoder's refusal naming fixes · in-phase · ac-request-null
- a 0.51.0 do-request lifts to the current value with fixes and testFirst null — small · example · the lifted value · in-phase
- the current do-request and run-status shapes accept a fix and refuse a bad finding id, a short sha, an unknown key and an unknown landing status — small · table · behaviour corpus accepted and refused cases against the next snapshots · in-phase
- generated do-request and run-status documents read at their current shape, and 0.51.0 do-requests lift — small · property · the format registry's parse and lift, on a fixed seed · in-phase

### Implementation order

1. Freeze `src/schemas/history/do-request/0.51.0.ts` and register it in the schemas package with its lock line
2. Add `fixes`, `testFirst` and the `fixes` input to `DoRequestFileSchema`
3. Lift 0.51.0 in `readDoRequestFile`
4. Add `fix` and `FixRecordSchema` to run-status, in place
5. Write null from `doRun`, `createRunFolder` and every other builder, tests included
6. `pnpm exec tsx scripts/schemas-check.ts --write`, then the check without `--write`
7. Behaviour corpus, format registry and tests

### Excluded scope

- Writing a non-null `fixes` or `fix`: phase-03
- Any reader of `fix`: phase-04 onward
- The phase record manifest: do-request.json already travels in the phase record
- `testFirst` values: the second plan
- tests/unit/architecturalGuards.test.ts: the operator lifts the closure before the run

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes without `--write`. A `phax do` run in the do world writes do-request.json with `fixes: null` and `testFirst: null`, and run-status.json with `fix: null`. The schemas closure guard passes with the operator's lift of `src/schemas/history/do-request/0.51.0.ts`.

### Expected handoff content

Name the exact shape of `fix` and of each landing status as written in `src/schemas/status.ts`, with field names, and the exports added to `src/schemas/doRequest.ts`, `src/schemas/status.ts` and the schemas package. Say how `readDoRequestFile` lifts 0.51.0 and what the run-status reader does with older shapes. List every builder of RunStatus or DoRequestFile changed, in `src/` and `tests/`, and every generated file regenerated. Explain any deviation from the planned files.

### Commit subject

`feat(schemas): record a fix in do-request 0.54.0 and run-status`

### Commit body

do-request.json takes a new 0.54.0 shape with the required keys fixes (the reviewed run, its run id, the named findings and the start tip) and testFirst, both null for an ordinary task; its shipped 0.51.0 shape is frozen at src/schemas/history/do-request/0.51.0.ts and read by lifting it. run-status.json gains the required key fix, in its unshipped 0.54.0 shape, which holds a fix run's reviewed and root runs, its findings, its start tip, its landing gates and the status of its landing; every run that is not a fix run writes null.

---

## phase-02 — The Git port rebases a branch and fast-forwards a worktree {#phase-02-git-landing-operations}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at medium to this run's format, domain, use case, CLI and docs phases.

The Git port can rebase a worktree's branch onto a new commit, answering the conflicted paths and leaving everything as it was on a conflict. It can also fast-forward a worktree's branch and files together while keeping every unrelated uncommitted change, answering the paths that would be overwritten instead of moving. A contract suite proves both against the real adapter.

### Detailed instructions

- Read the preamble's arbitration on how the final worktree moves. Then read `src/ports/git.ts`, the Node adapter in `src/infra/git.ts` (how it runs git through the Shell, with bounded processes and the hardening of `src/infra/gitWorktreeGuard.ts`), the fake in `src/infra/fakes/git.ts`, and the contract test `tests/integration/gitWorktreeTreeContract.test.ts` for the style of a suite run on real repositories. Read `.claude/skills/infrastructure-adapters/SKILL.md`.
- Add to `GitOps` in `src/ports/git.ts`, each with a doc comment saying exactly what git does: `rebaseOnto(worktree: string, upstream: string, onto: string): Effect.Effect<RebaseOutcome, GitError>` with `RebaseOutcome = { readonly kind: "rebased"; readonly tip: string } | { readonly kind: "conflict"; readonly paths: readonly string[] }`, and `fastForward(worktree: string, from: string, to: string): Effect.Effect<FastForwardOutcome, GitError>` with `FastForwardOutcome = { readonly kind: "moved" } | { readonly kind: "blocked"; readonly paths: readonly string[] } | { readonly kind: "not-at"; readonly head: string }`. Export the two outcome types only if another `src/` module imports them by the end of this phase. Otherwise keep them unexported and let callers use the method's return type.
- Node adapter, `rebaseOnto`: in the worktree (its HEAD on a branch), run `git -c rebase.autoStash=false -c rebase.updateRefs=false rebase --no-autosquash --empty=keep --onto <onto> <upstream>` with `GIT_EDITOR=true` and `GIT_SEQUENCE_EDITOR=true`, so no editor ever opens. Messages, and so trailers, are kept byte for byte. On success, answer the new HEAD. On a stop for conflicts, read the unmerged paths (`git diff --name-only --diff-filter=U -z`), run `git rebase --abort`, and answer `conflict` with the paths sorted. After the abort, branch, HEAD, index and worktree are as before the call. Any other failure, a dirty worktree refused by git included, is a GitError carrying git's stderr.
- Node adapter, `fastForward`: when HEAD of the worktree is not `from`, answer `not-at` with HEAD's full sha. Compute the paths that differ between `from` and `to` (no rename detection) and the worktree's changes (`workingTreeStatus`: tracked changes staged or not, and untracked files that are not ignored). When both sets share a path, answer `blocked` with the shared paths sorted, and change nothing. Otherwise run `git -c merge.autoStash=false merge --ff-only --no-edit --no-stat <to>` in the worktree. If `to` does not descend from `from`, the merge's refusal is a GitError. Every other uncommitted change and untracked file is kept, as `--ff-only` keeps them. Answer `moved`.
- Fake: in `src/infra/fakes/git.ts`, record each call in `calls` with its arguments, as the other methods do, and answer from queues the tests can fill: `rebaseOntoAnswers` and `fastForwardAnswers`. When a queue is empty, the default answers are `{ kind: "rebased", tip: onto }` and `{ kind: "moved" }`.
- Contract suite: create `tests/integration/gitLandingContract.test.ts`. Each case builds its own temporary repository through `tests/helpers/tempGit.ts` with an isolated identity and no global config, adds a second worktree as the final worktree does, and calls the real adapter. Cover a rebase that succeeds (messages and trailers kept, branch moved, worktree clean). Cover a rebase that conflicts (paths answered, branch, HEAD and files unchanged). Cover a fast-forward that keeps an unrelated tracked change and an untracked file byte for byte. Cover a fast-forward blocked by a tracked change, by a staged change and by an untracked file at a path `to` adds, each answering the path with nothing moved. Cover HEAD not at `from` answering `not-at`, and a `to` that does not descend from `from` failing with nothing moved. Add one case per method that checks the fake records the call and answers its queue, then its default.

### Planned files to create

- `tests/integration/gitLandingContract.test.ts`

### Planned files to edit

- `src/ports/git.ts`
- `src/infra/git.ts`
- `src/infra/fakes/git.ts`

### Optional files that may be edited

- `tests/helpers/tempGit.ts`
- `src/infra/gitWorktreeGuard.ts`
- `tests/integration/gitProcessBudget.test.ts`

### Boundary contracts

Producer: `GitOps.rebaseOnto` and `GitOps.fastForward` (`src/ports/git.ts`), implemented by `src/infra/git.ts` and the fake. Consumer: `landFixRun` (phase-04). It rebases the fix run's worktree onto the root's new tip and fast-forwards the root's final worktree to the fix branch's tip. It needs a conflict answered with paths and a block answered with paths, each leaving everything as it was. It never needs a forced move.

### Test strategy

- a rebase moves the branch onto the new commit and keeps every message and trailer byte for byte — medium · contract · git log of the rebased branch against the original messages · in-phase
- a conflicting rebase answers the conflicted paths and leaves branch, HEAD, index and files as before — medium · contract · refs, status and file bytes before and after · in-phase
- a fast-forward moves branch and worktree and keeps unrelated uncommitted changes and untracked files — medium · contract · branch tip and byte comparison of the kept files · in-phase
- a fast-forward over a tracked, staged or untracked change at a changed path answers blocked with that path and moves nothing — medium · table · answered paths, refs and file bytes before and after · in-phase
- a HEAD not at from answers not-at, and a to that does not descend from from fails, with nothing moved — medium · boundary · the answer or the GitError, and refs unchanged · in-phase

### Implementation order

1. The two methods and their outcome types on `GitOps`
2. The Node adapter's `rebaseOnto`, then `fastForward`
3. The fake's recording and queues
4. The contract suite

### Excluded scope

- Any caller of the two methods: phase-04
- Pushing or fetching: the existing `pushBranch` and `fetchBranch` serve the landing
- A forced move of any branch

### Verification

`tests/integration/gitLandingContract.test.ts` passes on real repositories in temporary directories, reading no global git configuration. `src/app/` is not changed.

### Expected handoff content

Give the exact signatures added to `GitOps` and whether the outcome types are exported. Give the git command lines each adapter method runs, and what each answers on a conflict, a block, a wrong HEAD and a non-descendant. Name the fake's queue fields and defaults. Explain any deviation from the planned files.

### Commit subject

`feat(git): rebase a branch and fast-forward a worktree through the port`

### Commit body

The Git port gains rebaseOnto, which rebases a worktree's branch onto a new commit and, on a conflict, aborts and answers the conflicted paths, and fastForward, which moves a worktree's branch and files to a descendant commit while keeping every unrelated uncommitted change, and answers instead the paths a move would overwrite. A contract suite runs both against the real adapter on temporary repositories.

---

## phase-03 — A fix run starts on the reviewed branch, below the command {#phase-03-fix-run-start}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at medium to this run's format, domain, use case, CLI and docs phases.

Below the `phax do` command, a task can name a run in review and its code-review findings. phax refuses what cannot be fixed before anything exists. Otherwise it runs a one-phase fix run on a branch created at the root's final tip, with a prompt that carries each finding as the review recorded it. The defaults come from the reviewed run, the commits carry the fate key, and no pull request is opened. The run stops in review: the landing comes in phase-04, and the do command still passes no fix.

### Detailed instructions

- Read the preamble's contract and its arbitrations on the call's shape, the trailers, the reviews' base and publication. Then read `src/app/prepareDoTask.ts` (`DoCall`, `PreparedTask`, `readShorthand`, `availableShortName`, the bound and protected-file checks), `src/domain/doTask/project.ts`, `src/domain/doTask/shorthand.ts`, `src/app/doRun.ts`, `src/app/runFolder.ts`, `src/app/commit.ts` (`buildCommitBody`), `src/domain/gate/stepCommit.ts`, and in `src/app/executePlan.ts` the run start (`prepareRunBranch`, `readRunStatusForWrite`) and the auto-publish. Read `src/app/findingList.ts` (`resolveFindingRun`, `listRunFindings`, `ResolvedFindingRun`), `src/app/findingPullRequest.ts` (`readRunPullRequest`), the `pullRequestState` method of `src/ports/github.ts`, `src/domain/findings/fixCall.ts` and `src/schemas/codeReview.ts`. Read `.claude/skills/boundaries/SKILL.md` and `.claude/skills/effect-services/SKILL.md`.
- Pure projection, new `src/domain/fixRun/fixTask.ts`. `fixSubject(ids, rootShortName)` gives `fix(review): F2, F5 of gate-retry` (ids in the order named, the root's short name). `fixShortName(rootShortName, ids)` gives `fix-<root short name>-<ids lowercased joined by ->`, for example `fix-gate-retry-f2-f5`, decoded through `decodeShortName`, falling back to `fix-<root short name>` and then `fix`. `fixIntent(target)` writes a short paragraph saying the task fixes these code-review findings of `<reviewed qualified name>`, followed by one block per finding. Each block holds the id, `file:line` (or `file` without a line), severity, message, escape, criterion and suggestion verbatim, each value on its own labeled line. `fixTaskDocument(target, call)` builds the do-task document: title `Fix <ids> of <root short name>`, intent `fixIntent` followed by the `--task` document's intent when one is given, gate profile `--gate` or the document's, else the root's recorded profile. Planned files to edit are each finding's file in order, deduplicated, joined by the paths of `--files` or of the document's create/edit/optional lists. `--files` paths are classified create or edit by whether the start tip's tree holds them. Model and effort come from the flags or the document, else null. The commit is the document's, else `fixSubject` with a body saying which findings of which run it fixes. `fixStartLine(target)` gives `fixes F2, F5 of <reviewed qualified name> · lands on <final branch> · updates <url> · opens no pull request`, with `updates no pull request` when there is none. All pure, with no I/O.
- Target resolution, new `src/app/fixTarget.ts`, exporting `resolveFixTarget(input)` and the `FixTarget` type. Through `resolveFindingRun` and `listRunFindings`, read the named run. If it is `review_open`, it is both reviewed and root. If it is a `completed` fix run (its run-status `fix` not null), it is reviewed and its `fix.root` is the root, which must be `review_open`. Anything else is refused. Refuse before anything is written, each with a `DoTaskRefusedError`. Exit 11 for a run that is neither: name the run and its state. Exit 11 for an unknown id: name it and the run, as `unknownFindings` does. Exit 11 for a `C<n>` id: say compliance findings are fixed with `phax finding fix`. Exit 11 for a finding whose file is an acceptance test file of the root's plan (`acceptance.files` of the root's phax-plan.json): say the finding goes back to the spec, as §5.9 does. Exit 11 when the root's pull request (`readRunPullRequest` of the root folder) is merged or closed, as `pullRequestState` answers it: name the URL and the state. When the state cannot be read, add the warning `could not read the state of pull request <url> of <root>: <reason>; going on` to the target. Answer the reviewed and root runs (qualified name, short name, run id), the named findings as `listRunFindings` reads them, the root's final branch and worktree, `startTip` (the final branch's full sha now), the pull request URL or null, the root's gate profile id (refuse with exit 11, asking for `--gate`, when it is not recorded and none is given), and the warnings. Every read goes through a port.
- `prepareDoTask`: `DoCall` gains a required `fixes: { readonly ref: string; readonly ids: readonly string[] } | null`. When it is set, resolve the target first, then build the document with `fixTaskDocument` and the input `fixes` (or `task-file`/`task-stdin` when `--task` is given). The short name is `--name` or `fixShortName`, and the rest of the preparation runs unchanged: `do.maxFiles` bound, protected files, preflight and finish. `PreparedTask` gains `fixes: FixTarget | null`. `src/cli/definitions/do.ts` passes `fixes: null` and nothing else changes in it. The dry run is not changed in this phase.
- `doRun`: when `prepared.fixes` is set, print the target's warnings with `output.warn` and `fixStartLine` with `output.log` right after `Run: <qualified name>`, before anything runs. Write do-request.json with `fixes: { run, runId, findings, startTip }` (the reviewed run's qualified name and run id) and `testFirst: null`. Pass the fix to `createRunFolder` (through the `task` object it already takes), which writes run-status `fix` with `reviewed`, `root`, `findings`, `startTip`, `onto: startTip`, `gates: []` and `landing: { status: "waiting" }`. After the folder exists and before `executePlan`, create the run branch `phax/<short name>` at `startTip` with `git.updateRef(repoRoot, "refs/heads/phax/<short name>", startTip, null)`. `prepareRunBranch` then finds it, so phase-01 branches from the start tip and both reviews compare from it with no other change.
- Trailers: `executePlan` reads run-status `fix` once at its start, through the status it already reads. When it is set, `buildCommitBody` in `src/app/commit.ts` writes `Short-Name: <root short name>`, and after `Run-Kind: do` it writes `Finding-Run: <reviewed run id>` followed by one `Finding: <id>` per finding, in order. The before-gate step commits (`src/domain/gate/stepCommit.ts`, through executePlan's call) write the root's short name too. Carry the value in the options these functions already take, never as a new required option of `executePlan`.
- Publication: in `executePlan`'s auto-publish, a run whose `fix` is set opens no pull request and pushes nothing, whatever the finish says. The landing (phase-04) publishes on the root instead. Leave a one-line comment there saying so.
- Test fixture: create `tests/fixtures/fixRun/reviewedRun.ts`. In temporary directories only, it builds a project and a run in `review_open` that phax reads as real. That means a repository with an isolated identity, a phax.json, a state root, a run folder with run-status (`fix: null`, a recorded `gateProfileId`) and a phase status, a phax-plan.json whose phase lists an acceptance file, a final worktree on its final branch, code-review.json written with `codeReviewFileText` holding F2, F3 (at the acceptance file) and F5, a compliance review holding C1, and optionally a publication.json naming a pull request. Its exports take parameters for what tests vary (findings, pull request, gate profile). Use `currentSchemaUrl`, and never a home directory or global git config.
- Tests: `tests/unit/fixRun/fixTask.test.ts` tables `fixSubject`, `fixShortName`, `fixStartLine` and the file defaults, and checks that `fixIntent` holds every recorded field verbatim. Create `tests/integration/fixRunStart.test.ts`, which calls `prepareDoTask` and then `doRun` in-process over the reviewed run, under the fake backend, fake GitHub and fake shell over real git, provided as the do command provides its layers. It checks that each refusal exits 11 with its message and leaves no run folder, registry entry, branch or worktree. It checks that a readable merged or closed pull request is refused, and that an unreadable one warns and starts. A fix run's branch has the start tip as first parent, and its do-request and run-status hold the fix. The phase prompt carries the finding's fields verbatim. The defaults are the root's profile, the finding files and the subject. The phase commit's trailers are as written. The code-review prompt's base ref is the start tip. publish-pr is never called on the fake GitHub, and the run ends in `review_open` with landing `waiting`.

### Planned files to create

- `src/domain/fixRun/fixTask.ts`
- `src/app/fixTarget.ts`
- `tests/fixtures/fixRun/reviewedRun.ts`
- `tests/unit/fixRun/fixTask.test.ts`
- `tests/integration/fixRunStart.test.ts`

### Planned files to edit

- `src/app/prepareDoTask.ts`
- `src/app/doRun.ts`
- `src/app/runFolder.ts`
- `src/app/commit.ts`
- `src/app/executePlan.ts`
- `src/domain/gate/stepCommit.ts`
- `src/cli/definitions/do.ts`
- `src/schemas/status.ts`

### Optional files that may be edited

- `src/domain/doTask/project.ts`
- `src/domain/doTask/shorthand.ts`
- `src/domain/doTask/footprint.ts`
- `src/app/findingList.ts`
- `src/app/findingRefusals.ts`
- `src/app/worktree.ts`
- `tests/unit/commit.test.ts`
- `tests/integration/stepCommits.test.ts`
- `tests/helpers/clearPlan.ts`

### Boundary contracts

Consumer: `prepareDoTask` and `doRun`, which need to know whether a call names a fix, and then the reviewed run, the root run, the findings, the start tip, the root's pull request and gate profile, or the refusal. Producer: `resolveFixTarget` (`src/app/fixTarget.ts`) over the findings and git ports, and the pure `src/domain/fixRun/fixTask.ts`. A second boundary is crossed: `executePlan` reads run-status `fix` and passes the root's short name and the fate key to the commit body. The shape between them is `FixTarget` and run-status `fix`. Be strict on the refusal before anything exists and on the start tip as the branch's base. The field names may change.

### Test strategy

- a fix run's branch starts at the root's final tip whatever is checked out, and do-request.json records that tip — medium · example · git merge-base and first-parent chain of the run branch, and do-request fixes.startTip · in-phase · ac-start-from-tip
- the phase prompt holds each finding's id, location, severity, message, escape, criterion and suggestion verbatim — medium · example · the fake backend's recorded phase prompt against code-review.json · in-phase · ac-intent-from-finding
- each refusal of a run not in review, an unknown id, a compliance id, an acceptance-test finding and a merged or closed pull request leaves nothing behind — medium · table · exit code 11, the message, and no run folder, registry entry, branch or worktree · in-phase · ac-refusals
- an unreadable pull request state warns naming the pull request and the run starts — medium · example · the warning text and the run folder created · in-phase · ac-pr-unknown-start
- the fix run's code review compares from the start tip — medium · example · the base ref of the code-review prompt and git diff --name-only from it · in-phase · ac-review-own-change
- subject, short name, start line and default files follow from the ids and the root — small · table · expected strings per case · in-phase · ac-defaults
- the phase commit carries the root's Short-Name, the fix run's Run-Id, Run-Kind do, Finding-Run and one Finding per id, in order — medium · example · git interpret-trailers --parse of the phase commit · in-phase

### Implementation order

1. `src/domain/fixRun/fixTask.ts` and its table tests, test-first
2. `resolveFixTarget` and its refusals
3. `prepareDoTask`'s `fixes` input, and the do command's null
4. `doRun`: start line, do-request, run-status `fix`, branch at the start tip
5. Trailers through `executePlan`, `commit.ts` and `stepCommit.ts`, and no publication for a fix run
6. `tests/fixtures/fixRun/reviewedRun.ts` and `tests/integration/fixRunStart.test.ts`

### Excluded scope

- The `--fixes` option, its help and the dry-run lines: phase-07
- Landing, fates, push and comments: phase-04
- Resume of a fix run: phase-05
- `--test-first`: the second plan

### Verification

In `tests/integration/fixRunStart.test.ts`, a fix run created in-process ends in `review_open` on a branch rooted at the start tip, with the trailers, do-request and run-status of the contract. Every refusal leaves the state root and the branches exactly as before. `phax do --help` is unchanged.

### Expected handoff content

Give the exact exports of `src/domain/fixRun/fixTask.ts` and `src/app/fixTarget.ts` with their signatures, the `FixTarget` fields, and the new `DoCall.fixes` and `PreparedTask.fixes`. Say how `executePlan` reads `fix` and passes it to the commit bodies, where auto-publish is skipped, and the refusal messages verbatim. Say what `tests/fixtures/fixRun/reviewedRun.ts` exports and its parameters. Explain any deviation from the planned files.

### Commit subject

`feat(do): start a fix run on the reviewed run's final tip`

### Commit body

Below the phax do command, a task can name a run in review and its code-review findings. phax refuses, before anything exists, a run that is not in review, an unknown or compliance finding, a finding at an acceptance test, and a merged or closed pull request, and warns when the pull request's state cannot be read. A fix run branches from the reviewed run's final tip, its prompt carries each finding as the review recorded it, it defaults to the reviewed run's gate profile, the findings' files and a fix(review) subject, its commits carry the reviewed run's Short-Name and the fate key, and it opens no pull request. Its reviews compare from the start tip. The do command passes no fix yet.

---

## phase-04 — A green fix run lands, records its fates and comments {#phase-04-fix-run-landing}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at high to the phases that design the landing, and this phase designs its order, its records, its hold and its stops.

Once a fix run's gate is green and its reviews have run, phax takes the root run's lock and re-reads its pull request. It rebases onto a moved tip and gates again, then fast-forwards the root's final branch and worktree and records each finding fixed by the landed commit. It pushes and comments as the applied publication level allows, and completes the fix run. A bug in the fix's own code review holds the landing. A conflict, a red gate, an uncommitted change or a merged pull request stops it, landing nothing and recording no fate.

### Detailed instructions

- Read the whole preamble: the contract and the arbitrations on where a landing is recorded, what survives a crash, serialization, the final worktree, the trailers, the rebased sha, the completed state, the hold on a failed review, the comment lines, the green-tree rule and publication. Then read `src/app/findingFix.ts` (fates and their pull request), `src/app/findingFateRecords.ts`, `src/app/findingPullRequest.ts` (`pushAndComment`, `readRunPullRequest`, `FindingPullRequestNotUpdatedError`), `src/app/findingPost.ts`, `src/domain/findings/fateComment.ts`, `src/domain/findings/landed.ts`, `src/app/gates.ts` (`runGates`, and how `executePlan` calls it for the final phase), `src/app/lock.ts` and `src/ports/lock.ts`, `src/domain/reducer.ts` and `src/domain/events.ts` (`ProviderPriorityRecorded` is the model for a patch-only event), the dispatcher, `src/app/doRun.ts`, `src/cli/definitions/do.ts` and `src/cli/definitions/runOutcome.ts`. Read `.claude/skills/state-machines/SKILL.md`.
- State: in `src/domain/events.ts`, add `FixLandingRecorded { landing, gates?, onto? }`. In `src/domain/reducer.ts`, it is handled only in `review_open`, the state unchanged, with a `PersistState` patch of `run.fix`, and rejected everywhere else. Add `FixRunLanded`: `review_open` → `completed`, ignored in `completed`, rejected elsewhere. Make the dispatcher persist a `run.fix` patch if it does not already persist any run key. Extend `tests/unit/reducer.test.ts` with every (state, event) pair of the two events. Every write of the fix run's status goes through `dispatch` under the fix run's lock, which `doRun` and `phax resume` hold.
- Pure decisions, new `src/domain/fixRun/landing.ts`. `landingHold(review)` takes `{ kind: "none" }` (no code review applied), `{ kind: "failed" }` (applied and failed, was refused or wrote no answer) or `{ kind: "answered", findings: { id, severity }[] }`. It answers null when the landing may proceed, `{ cause: "bug", findings }` with the bug ids in order, or `{ cause: "review-failed" }`. `landingStart(landing, rootTip)` answers where a landing resumes from its recorded status and the root's current tip, as the crash arbitration orders it: `from-start`, `fast-forward`, `record`, `push`, `publish` with the ids to post and the ids not to post again, or `moved`. `needsGate(gates, tree)` is true unless `gates` holds a green entry for `tree`. Write `tests/unit/fixRun/landing.test.ts` test-first: a table over every landing status × root tip position, and a table of hold cases (none, failed, a concern, an info, one bug, two bugs among concerns).
- Use case, new `src/app/landFixRun.ts`, exporting `landFixRun(input)` with `hold: "on-bug" | "never"`. Under `withRunLock` of the root's run key, waiting as the serialization arbitration says (an `Effect.sleep` loop on `LockConflictError`, printing the wait line once), it does, in order: (1) With `hold: on-bug`, read the fix run's code-review outcome and apply `landingHold`; a hold records `held` and answers. (2) Re-read the root's pull request (`readRunPullRequest`, then `pullRequestState`). Merged or closed records `stopped { reason: pull-request }` and answers, and an unreadable state warns and goes on. (3) When the root branch tip is not `fix.onto`, `rebaseOnto(fix worktree, onto, rootTip)`. A conflict records `stopped { conflict, tip, paths }`, and a rebase records the new `onto`. (4) When `needsGate` holds for the fix branch tip's tree, run the run's gate profile (every-phase and terminal steps) once in the fix worktree with `runGates`, logging under `<run folder>/landing/gate-attempt-NN.log`. Append the result to `gates`, and a red result records `stopped { red-gate, tip, log }`. (5) Record `landing { from, to }`, then `fastForward(root worktree, from, to)`. A `blocked` result records `stopped { dirty, paths }` and moves nothing, and `not-at` loops back to (3). (6) Find the landed commit in `from..to` carrying the fate key (`Finding-Run: <reviewed run id>` and every `Finding`). Write one `fixed` fate per finding with `writeFateRecord` (the requester from do-request as `by`, the path classes of that commit), skipping a finding whose latest fate already names it, then record `recorded`. (7) Publication by the fix run's applied finish level: `none` skips to (8). Otherwise, when the root has a pull request, push the root's final branch plainly with the first `pushAndComment` call, record `publishing { pushed: true }`, then comment each finding as the crash arbitration orders it. (8) Record `landed` and dispatch `FixRunLanded`. The answer says `landed` (commit, posted, unposted, pull request, publication), `held` or `stopped`. A push or comment failure answers `landed` with the `FindingPullRequestNotUpdatedError` to raise after completion.
- Proof lines: create `src/app/fixRunProof.ts` exporting `fixRunProof(repo, commit)`. It reads the commit's message, and when it carries `Run-Kind: do` and a `Run-Id` it finds that run in the registry (live or archived folder). When the run's run-status `fix` is not null, it answers `{ fixRun: <short name>, openFindings: number | null }`: the count of the fix run's code-review findings whose fate is open, or null when no code review ran. Otherwise it answers null. `renderFateComment` in `src/domain/findings/fateComment.ts` takes this as a third parameter and appends the two lines of the comment arbitration. `pushAndComment` computes it per fixed finding, so `phax finding fix` and `phax finding post` render the same comment for the same fate.
- Wire `doRun`: after `executePlan` answers review and the handoff answer reads, when `prepared.fixes` is set, call `landFixRun` with `hold: "on-bug"` inside the same run lock. `DoRunDone` gains `landing: LandingAnswer | null`. In `src/cli/definitions/do.ts`, map a landing to new `RunAnswer` outcomes in `src/cli/definitions/runOutcome.ts`. `fix-landed` prints `✓ landed <n> commit(s) on <branch> (fast-forward)`, `✓ recorded <ids> fixed by <short sha> on phax/records/v1`, then `✓ pushed …` and `✓ commented … on <url>` when they happened. `fix-held` prints `✗ landing held: the fix's code review reports <id> bug — \`<file:line>\` — <message>`, or a review-failed line. `fix-stopped` prints the stop lines of the spec's §6. A push or comment failure exits 1 with the `phax finding post` retry, as `phax finding fix` does.
- Next steps, in `tests/fixtures/nextSteps/coverage.json` and the do answers. Add `do#fix-landed` (no step, because the fix landed) and `do#fix-landed/not-posted`, which offers `phax finding post <root> <ids>`. `do#fix-held`, for a hold on a `bug` or a `review-failed`, offers `phax resume <fix run> --yes` with the approval `operator`, because it lands a fix that its review did not clear, and `phax archive <fix run>` with the approval `operator`. `do#fix-stopped/conflict` offers a step with no argv (rebase onto `<tip>` in the fix run's worktree), then `phax resume <fix run> --yes` with no approval, as every ordinary resume in the coverage file, and `phax archive <fix run>` (approval `operator`). `do#fix-stopped/dirty` and `do#fix-stopped/red-gate` each offer `phax resume <fix run> --yes` with no approval, so the caller that started the fix may go on alone, and `phax archive <fix run>` (approval `operator`). `do#fix-stopped/pull-request` offers only `phax archive <fix run>` (approval `operator`), because a merged or closed pull request would stop a resume again. No step is one the next command refuses in that state. phase-05 makes `phax resume` accept a held or stopped fix run, so until then `resume` is described but proved only in phase-05. Say so in the handoff.
- Tests: create `tests/integration/fixRunLanding.test.ts` over `tests/fixtures/fixRun/reviewedRun.ts` (extend it with parameters if needed), calling `prepareDoTask` and `doRun` in-process as phase-03's test does, under fake GitHub and fake shell over real git with a bare origin. It covers: a clean landing that fast-forwards the root's branch and worktree, records F2 fixed by the fix commit, pushes once and comments once, and completes the fix run. A concern in the fix's review lands, and its comment says one finding left open with the fix run's name. A finish with `codeReview: false` lands with no review session. A bug holds the landing with nothing landed and F2 open. Under `publish: none`, nothing is pushed or commented. A root with no pull request lands and comments nothing. A refused push keeps the landing and the fate and fails with the finding post retry. A dirty root worktree stops, naming the path, with the change byte-identical. A pull request merged since the start stops with nothing landed. A moved tip is rebased, gated again (a second gate entry and log), and lands after the other commit. A conflicting rebase stops naming the tip, with the fix branch unchanged.

### Planned files to create

- `src/domain/fixRun/landing.ts`
- `src/app/landFixRun.ts`
- `src/app/fixRunProof.ts`
- `tests/unit/fixRun/landing.test.ts`
- `tests/integration/fixRunLanding.test.ts`

### Planned files to edit

- `src/domain/events.ts`
- `src/domain/reducer.ts`
- `src/app/doRun.ts`
- `src/app/findingPullRequest.ts`
- `src/domain/findings/fateComment.ts`
- `src/cli/definitions/do.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/schemas/status.ts`
- `tests/fixtures/nextSteps/coverage.json`
- `tests/unit/reducer.test.ts`
- `tests/fixtures/fixRun/reviewedRun.ts`

### Optional files that may be edited

- `src/app/dispatcher.ts`
- `src/app/eventAdapter.ts`
- `src/domain/state.ts`
- `src/app/findingPost.ts`
- `src/app/findingFix.ts`
- `src/app/gates.ts`
- `src/domain/nextSteps/findingSteps.ts`
- `src/domain/nextSteps/lifecycleSteps.ts`
- `tests/unit/fateComment.test.ts`
- `tests/unit/nextSteps/coverageFile.test.ts`
- `tests/unit/nextSteps/coverageStates.test.ts`
- `tests/integration/findingPost.test.ts`
- `tests/integration/findingFix.test.ts`

### Boundary contracts

Consumers: `doRun`, here, and `phax resume` (phase-05) need to land a fix run in review and learn whether it landed, was held or stopped, with what it recorded and posted. Producer: `landFixRun` in `src/app/landFixRun.ts`, over the git, GitHub, lock, fs and shell ports, with the pure `src/domain/fixRun/landing.ts`. Between them: the landing answer and run-status `fix.landing`, written only through the `FixLandingRecorded` and `FixRunLanded` events. Be strict on the order of the steps, the at-most-once comment, the green-tree rule and nothing landed on a hold or a stop. Second boundary: `pushAndComment` → `renderFateComment` gains the proof from `fixRunProof`.

### Test strategy

- every hold case and every landing status against every root tip position answers the step the arbitrations order — small · table · the hold and resume-step tables · in-phase
- every (run state, FixLandingRecorded or FixRunLanded) pair is handled, ignored or rejected as the state machine says — small · table · reducer transition table · in-phase
- a green fix with no bug lands by fast-forward, records F2 fixed by the fix commit, pushes once, comments once and completes — medium · example · the root branch and worktree tip, the fate list, the fake GitHub calls and the run state · in-phase · ac-land-and-record
- a concern lands and its comment says one finding left open naming the fix run — medium · example · the comment text posted on the fake GitHub · in-phase · ac-concern-lands
- a bug in the fix's own review lands nothing and leaves F2 open with the run in review naming the bug — medium · example · root branch unchanged, fate list and run-status landing held · in-phase · ac-hold-on-bug
- a refused push keeps the landing and the fate and names the finding post retry — medium · example · the root branch, the fate list and the error's retry line · in-phase · ac-push-fails
- an uncommitted change at a path the fix changes stops the landing and stays byte-identical — medium · example · file bytes and the stop's paths · in-phase · ac-dirty-worktree
- a moved tip is rebased and gated again and lands after the other commit, and a conflicting one stops naming the tip — medium · example · first-parent log of the root branch, the gates entries and the stop record · in-phase · ac-moved-tip

### Implementation order

1. The two events in the reducer, with their transition table
2. `src/domain/fixRun/landing.ts`, test-first
3. `src/app/landFixRun.ts`, step by step in the arbitrated order
4. `src/app/fixRunProof.ts` and the comment lines
5. `doRun`'s call, and the do command's outcomes and next steps with their approvals
6. `tests/integration/fixRunLanding.test.ts`

### Excluded scope

- `phax resume` of a held or stopped landing, crash recovery through resume, and two concurrent landings: phase-05
- The `--fixes` option: phase-07
- The finding list step, archive, prune and release notes: phase-08
- The Test first line of the comment: the second plan

### Verification

In `tests/integration/fixRunLanding.test.ts`, every landing outcome is observed on the root's real branch and worktree, the records branch and the fake GitHub's calls, not only in run-status. No fix run ever calls `createPullRequest` on the fake GitHub. The reducer table covers both new events. The coverage entries give the resume after a stop no approval, the resume after a hold the approval `operator`, and the pull-request stop only `phax archive`.

### Expected handoff content

Give the exact exports and signatures of `src/domain/fixRun/landing.ts`, `src/app/landFixRun.ts` and `src/app/fixRunProof.ts`, the landing answer type, the two events and their reducer cases, and the new `RunAnswer` outcomes and their lines verbatim. Give the order of the steps as implemented, where each status is recorded, how the lock wait is written, and the coverage entries added with each step's approval, with the note that resume is wired in phase-05. Explain any deviation from the planned files.

### Commit subject

`feat(do): land a green fix run on its reviewed run and record its fates`

### Commit body

Once a fix run's gate is green and its reviews have run, phax takes the reviewed run's lock, re-reads its pull request, rebases onto a moved tip and gates the rebased tree again, fast-forwards the reviewed run's final branch and worktree, records each finding fixed by the landed commit, pushes and comments as the applied publication level allows, and completes the fix run. A bug or a failed review in the fix's own code review holds the landing; a conflict, a red gate, an uncommitted change in the way or a merged or closed pull request stops it, landing nothing and recording no fate. Each step is recorded in run-status.json before the next, so a crash never records a fate or posts a comment twice. A fixed finding's comment says that no test failed first and what the fix's own review left open.

---

## phase-05 — phax resume lands a held or stopped fix run {#phase-05-resume-a-landing}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at high to the phases that design the landing, and this phase designs its resume, its crash recovery and its serialization.

`phax resume <fix run>` on a fix run in review whose landing was held, stopped or cut short retries only the landing. It checks the tip, rebases, gates when the tree changed, lands, records, pushes and comments. No agent phase or review runs, and it never holds again on the fix's review. Two landings on one reviewed run wait for each other, and each finding is recorded and commented once.

### Detailed instructions

- Read the preamble's arbitrations on what survives a crash and on serialization, then `src/app/landFixRun.ts` and `src/domain/fixRun/landing.ts` as phase-04 left them (their handoff names the exports). Read `src/cli/definitions/resume.ts`, `src/app/resume.ts` (`refusalMessageForRunState` and the review_open refusal) and `src/app/resumePreflight.ts`.
- Resume routing: add to `src/app/landFixRun.ts` an exported use case `resumeLanding(input)`. It reads the run's run-status. When `fix` is not null and the run is `review_open`, it calls `landFixRun` with `hold: "never"`, starting where `landingStart` says, and answers the landing. Otherwise it answers `not-a-landing`. In `src/cli/definitions/resume.ts`, call it first, inside the run lock the command already takes. A landing answer maps to the same outcomes and next steps as `phax do`'s (phase-04). `not-a-landing` falls through to today's resume unchanged, so a fix run that is paused, interrupted or rate-limited resumes its phase as any do run does and lands when it reaches review. `phax resume` of a `completed` fix run keeps today's refusal.
- Next steps: add `resume#fix-landed`, `resume#fix-landed/not-posted`, `resume#fix-held` and every `resume#fix-stopped/*`, each `sameAs` the `do#` entry, to `tests/fixtures/nextSteps/coverage.json`, with the same steps and approvals. The resume after a `conflict`, `dirty` or `red-gate` stop needs no approval. The resume after a hold (`bug` or `review-failed`) has the approval `operator`, because it lands a fix that its review did not clear. After a `pull-request` stop, only `phax archive <fix run>` is offered, because a merged or closed pull request would stop the resume again. `phax archive <fix run>` keeps the approval `operator` everywhere. Check that the `phax resume <fix run> --yes` that `do#fix-held` and `do#fix-stopped/conflict`, `dirty` and `red-gate` offer is now accepted in those states.
- Crash recovery: make sure each recorded status resumes as the crash arbitration says. A resume at `publishing` with a `current` id never posts that id again and ends `landed` with it unposted, naming `phax finding post <root> <id>`. A resume at `recorded` writes no fate twice.
- Concurrency: when the root's run lock is held, a landing waits as phase-04 wrote it. Create `tests/integration/fixRunConcurrentLanding.test.ts`. Two fix runs from one root tip, on different lines of a file, reach landing at the same moment as two concurrent fibers over the real Node lock adapter on a temporary state root. The root's first-parent log ends with one fix after the other, each finding has exactly one fate record, the fake GitHub received exactly one comment per finding, and one of them printed the wait line once.
- Tests: create `tests/integration/fixRunResume.test.ts` over `tests/fixtures/fixRun/reviewedRun.ts`. After a hold on a bug, a resume lands as it is, with no backend call (no phase, no handoff, no review session) and no hold. After a stop on a dirty worktree, once the change is moved away, a resume lands without a second gate when the tip did not move. After a conflict that a person resolves by rebasing in the fix worktree, a resume gates the new tree and lands. Status by status, a resume starting at `landing` (root at `to` and at `from`), at `recorded` and at `publishing` gives the fates and comments of one landing, never two. A `completed` fix run is still refused.

### Planned files to create

- `tests/integration/fixRunResume.test.ts`
- `tests/integration/fixRunConcurrentLanding.test.ts`

### Planned files to edit

- `src/app/landFixRun.ts`
- `src/cli/definitions/resume.ts`
- `tests/fixtures/nextSteps/coverage.json`

### Optional files that may be edited

- `src/domain/fixRun/landing.ts`
- `src/app/resume.ts`
- `src/app/resumePreflight.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/cli/definitions/do.ts`
- `tests/fixtures/fixRun/reviewedRun.ts`
- `tests/unit/fixRun/landing.test.ts`
- `tests/unit/nextSteps/coverageFile.test.ts`
- `tests/unit/nextSteps/coverageStates.test.ts`

### Boundary contracts

Consumer: the `phax resume` command, which needs to tell a landing to retry from a phase to resume. Producer: `resumeLanding` in `src/app/landFixRun.ts`, which answers a landing or `not-a-landing` from run-status `fix`. Be strict on running no agent phase and no review, and on never holding again.

### Test strategy

- resume of a held fix run lands it as it is with no agent phase, no review and no hold — medium · example · root branch tip, fate list, and zero fake backend calls during the resume · in-phase · ac-hold-on-bug
- resume after the uncommitted change is moved away lands with a gate only when the tip moved — medium · example · root branch tip, F2 fixed, and the gates entries · in-phase · ac-resume-after-dirty
- resume after a conflict resolved in the fix worktree gates the new tree and lands — medium · example · the gates entry for the new tree and the root's first-parent log · in-phase · ac-rebase-conflict
- a resume from each recorded landing status records each fate once and posts each comment at most once — medium · stateful · the crash arbitration's order as a model of fates and comments · in-phase
- two landings at the same moment do not interleave and record and comment each finding exactly once — medium · example · root first-parent log, fate record count and fake GitHub comment count · in-phase · ac-concurrent-landing

### Implementation order

1. `resumeLanding` in `src/app/landFixRun.ts`
2. The resume command's routing and outcomes
3. The `resume#` coverage entries, with the approvals of the `do#` entries
4. `tests/integration/fixRunResume.test.ts`
5. `tests/integration/fixRunConcurrentLanding.test.ts`

### Excluded scope

- The `--fixes` option: phase-07
- Any change to how a paused fix run resumes its phase: it resumes as any do run does
- A bound on how many times the tip may move during one landing

### Verification

`phax resume` of a held or stopped fix run in the tests runs no backend call and lands, and the concurrent test shows one landing waiting for the other on the real lock adapter. The next-steps coverage tests pass with the new `resume#` entries and their approvals.

### Expected handoff content

Give the signature of `resumeLanding` and how the resume command calls it, the `resume#` entries added with each step's approval, and how each recorded status resumes, with the line printed while waiting for the lock. Explain any deviation from the planned files.

### Commit subject

`feat(resume): retry a held or stopped fix run's landing`

### Commit body

phax resume on a fix run in review whose landing was held, stopped or cut short retries only the landing: the tip check, the rebase, a gate when the tree changed, the landing, the fates, the push and the comments, with no agent phase, no review and no hold on the fix's review. A crash between two steps resumes at the next without recording a fate or posting a comment twice, and two landings on one reviewed run wait for each other on its lock.

---

## phase-06 — Acceptance tests of phax do --fixes through the command {#phase-06-acceptance-fixes}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at medium to this run's format, domain, use case, CLI and docs phases.
**Acceptance phase:** passed by phase-07
**Acceptance test files:** `tests/fixtures/fixRun/fixRunWorld.ts`, `tests/integration/fixRun.acceptance.test.ts`

Acceptance tests run `phax do --fixes`, `phax resume` and `phax finding list` through the real command, in a frozen world that holds a reviewed run with a pull request. They cover the start, the prompt, the defaults, the refusals, the landing and its hold, the publication levels, the stops and the resume, the dry run and the first lines. Each test is marked as an expected failure, because `phax do` does not accept `--fixes` yet. Before its commit, the phase proves under a temporary option that each test can pass.

### Detailed instructions

- Read the spec's §5, §6 and §8, the preamble's arbitrations on the call's shape and on the acceptance pair, and the doctrine's rules for a good acceptance test. Then read `tests/fixtures/do/doRunWorld.ts`, `tests/fixtures/do/doRepo.ts`, `tests/integration/doRun.acceptance.test.ts` for the style, `tests/fixtures/fixRun/reviewedRun.ts` as phase-03 to phase-05 left it (for what a reviewed run on disk needs), and `examples/vitest-acceptance/README.md` for the marker.
- Create the frozen world `tests/fixtures/fixRun/fixRunWorld.ts`. It is self-contained: it imports from `src/` and `tests/helpers/` only, never from `tests/fixtures/fixRun/reviewedRun.ts`, so nothing a later phase can change judges these tests. In temporary directories only, under the `node:os` mock of `tests/helpers/isolatePhaxHome.ts`, it builds a repository with a bare `origin` and a reviewed run `gate-retry` in `review_open`. That run has a final branch `phax/gate-retry--phase-NN` and its worktree, a recorded gate profile `standard`, a phax-plan.json whose acceptance phase lists `tests/e2e/gate.test.ts`, and a code-review.json with F2 (`src/app/retry.ts`, line 77, severity bug, escape omission) and F5 (`src/app/retry.ts`, another line). F3 sits at `tests/e2e/gate.test.ts`, and a compliance review holds C1. A publication.json names `https://github.com/acme/shop/pull/42`. It also builds an archived run `archived-run`. The program it runs holds `do`, `resume`, `finding`, `archive` and `ls`, each from its `make…Command` with the same fake backend, fake GitHub and fake shell, over real git.
- The world takes parameters for everything a test varies, so that no test edits it. Each sets something before a call: the project's `review.code.enabled`, `publish` and `finishes` (`light` with `publish: "none"`, `no-review` with `codeReview: false`); the pull request's state answers in order (`open`, `merged`, `closed`, or a failure); the fix run's code review answer (no finding, one concern, one bug); what the fake agent writes per turn; a rate limit on the next phase turn; a gate that always fails; a remote that refuses the next push (a commit pushed to origin's copy of the final branch); an uncommitted change in the final worktree; and a commit added to the final branch. It exposes readers for the final branch's tip and log, a run's do-request and run-status, the fate list as `phax finding list --json` answers it, the fake GitHub's comments and created pull requests, the fake backend's prompts and call count, and the run folders. Tests that compare two outputs replace the sha, the paths, the run ids and the dates that differ.
- Create `tests/integration/fixRun.acceptance.test.ts`, one `it.fails` per criterion, each named after its criterion id in a comment. Assert the exit code first, then the effect, never only a record. For `ac-start-from-tip`, the fix run's branch has the final tip as base while `main` is checked out, and do-request `startTip` is that tip. For `ac-intent-from-finding`, the phase prompt holds F2's id, `src/app/retry.ts:77`, severity, message, escape, criterion and suggestion. For `ac-defaults`, the `--dry-run` of `--fixes gate-retry F2 F5` names gate `standard` as the reviewed run's profile, plans the findings' file for edit within `do.maxFiles`, and gives the subject `fix(review): F2, F5 of gate-retry`. For `ac-refusals`, `archived-run F1`, `gate-retry F9` and `gate-retry C1` each exit non-zero naming the run or the id, and nothing appears. For `ac-pr-merged-start`, a merged #42 exits non-zero naming #42 and `merged`, and nothing appears. For `ac-pr-unknown-start`, the warning names #42 and the run starts. For `ac-acceptance-test-finding`, F3 is refused and the refusal says the finding goes back to the spec. For `ac-land-and-record`, the final branch and worktree fast-forward to the fix commit with the three trailers, `phax finding list gate-retry` shows F2 fixed by it, origin's branch holds it, there is exactly one F2 comment on #42 and no pull request was created. For `ac-concern-lands`, the comment says its own review left 1 finding open and names the fix run. For `ac-no-code-review`, with `--finish no-review` it lands and no code-review session ran. For `ac-hold-on-bug`, nothing lands, F2 is open, the run is `review_open`, the next steps offer `phax resume <fix> --yes` with the approval `operator` and `phax archive <fix>`, and then `phax resume <fix> --yes` lands with no backend call. For `ac-no-new-pr`, with no publication.json it lands, records F2, comments nothing and creates no pull request. For `ac-publish-none`, with `--finish light` it lands and records, and origin and #42 are unchanged. For `ac-push-fails`, the exit is 1, the branch holds the fix, F2 is fixed and the message names `phax finding post gate-retry F2`.
- More tests in the same file. For `ac-failure-leaves-pr`, a gate that always fails pauses the run, and a rate-limited fix run is archived with `phax archive <fix> --force`; afterwards the final branch, origin and #42 are unchanged and F2 is open. For `ac-moved-tip`, an F5 run is paused by a rate limit, an F2 run lands, and the resumed F5 run is rebased, gated twice (two gate entries) and lands after F2. For `ac-rebase-conflict`, two runs edit the same line; the second stops naming the new tip, keeps its commits on its own branch, leaves F5 open, and offers the rebase step, `phax resume` with no approval and `phax archive`. For `ac-dirty-worktree`, nothing lands, the change is byte-identical, and the message names `src/app/retry.ts`. For `ac-resume-after-dirty`, after the change is removed, `phax resume <fix> --yes` lands with no backend call. For `ac-pr-merged-landing`, #42 answers open and then merged; nothing lands, F2 is open, the stop names #42 and `merged`, and the next steps offer only `phax archive <fix>`, with no `phax resume`. For `ac-review-own-change`, the code-review prompt's base ref is the start tip, and the diff from it names exactly the fix's two files. For `ac-dry-run-outside`, the dry run prints the start tip, `lands on: phax/gate-retry--phase-NN`, the #42 URL, `opens no pull request`, the publication level with its source, the phase count and `F2 fixed`, exits 0 and creates nothing. For `ac-first-lines`, before phase-01's first output the run prints the landing branch, #42, that it opens none, and F2.
- Prove that the frozen tests can pass, before the commit. When this phase starts, everything below the command already works and only the option is missing, and a test that fails on its exit code says nothing about the assertions after it. A frozen test that can never pass would be seen only in phase-07, which may not change it. So, in this worktree only, write a minimal `--fixes` in `src/cli/definitions/do.ts`: the flag, the positional operands read as finding ids, passed as `fixes: { ref, ids }` to `prepareDoTask`. Remove the markers and run `tests/integration/fixRun.acceptance.test.ts`. Every test except those about the dry run's lines (`ac-defaults`, `ac-dry-run-outside`) and the call's own refusals must pass, or fail for a defect of `src/` that you name. Correct each test that is wrong. Then restore `src/cli/definitions/do.ts` exactly, so that `git diff` on it is empty, put every marker back, and check that each test then fails on its exit code against today's `phax do`.
- Every committed test carries the `it.fails` marker and fails on its first assertion, the exit code, because `phax do` refuses `--fixes` as an unknown option. Fixed seeds only, and no real provider or GitHub. Child processes only through `tests/helpers/boundedSpawn.ts`. The commit holds no `src/` change.

### Planned files to create

- `tests/fixtures/fixRun/fixRunWorld.ts`
- `tests/integration/fixRun.acceptance.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: the operator or an orchestrating agent calling `phax do --fixes <run> <id>… [--files] [--gate] [--task] [--finish] [--dry-run] --by <who>`, then `phax resume <fix run> --yes`. Producer: the do and resume commands, through the runner. The stable shape is the exit code, the printed lines the spec names, the final branch, the fate list and the pull request's comments.

### Test strategy

- a fix run starts from the reviewed tip, not the checkout — medium · smoke · merge-base of the fix branch and do-request startTip · acceptance · ac-start-from-tip
- the prompt carries the finding verbatim — medium · smoke · the recorded phase prompt against code-review.json · acceptance · ac-intent-from-finding
- the dry run's defaults follow from the reviewed run — medium · smoke · the dry-run lines for gate, files and subject · acceptance · ac-defaults
- an archived run, an unknown id and a compliance id are refused before anything exists — medium · table · exit code, message, and the state root and branches unchanged · acceptance · ac-refusals
- a merged pull request is refused at the start — medium · smoke · exit code, #42 and merged in the message, nothing created · acceptance · ac-pr-merged-start
- an unreadable pull request state warns and the run starts — medium · smoke · the warning naming #42 and the run folder · acceptance · ac-pr-unknown-start
- a finding at an acceptance test is sent back to the spec — medium · smoke · the refusal text and nothing created · acceptance · ac-acceptance-test-finding
- a green fix lands, is recorded, pushed and commented once, and opens no pull request — medium · smoke · final branch tip and trailers, finding list, origin, fake GitHub comments and created pull requests · acceptance · ac-land-and-record
- a concern lands and the comment counts it — medium · smoke · the posted comment text · acceptance · ac-concern-lands
- without a code review the fix lands after the gate — medium · smoke · final branch tip and no code-review session · acceptance · ac-no-code-review
- a bug holds the landing until a resume, approved by the operator, lands it with no agent and no review — medium · smoke · final branch, F2's fate, next steps with their approvals and fake backend call count · acceptance · ac-hold-on-bug
- a run without a pull request lands, records and comments nothing — medium · smoke · finding list, fake GitHub comments and created pull requests · acceptance · ac-no-new-pr
- under publish none nothing leaves the machine — medium · smoke · final branch, origin's branch and #42's comments · acceptance · ac-publish-none
- a refused push keeps the landing and names the retry — medium · smoke · exit 1, final branch, F2 fixed and the retry line · acceptance · ac-push-fails
- a paused or archived fix changes nothing — medium · smoke · final branch, origin, #42 and F2 open · acceptance · ac-failure-leaves-pr
- a moved tip is rebased, gated again and lands after the other fix — medium · smoke · first-parent log and two gate entries · acceptance · ac-moved-tip
- a conflicting rebase lands nothing and says how to go on — medium · smoke · final branch, the fix branch, F5 open and the next steps · acceptance · ac-rebase-conflict
- uncommitted work in the final worktree is never overwritten — medium · smoke · file bytes and the path in the message · acceptance · ac-dirty-worktree
- resume lands once the change is out of the way — medium · smoke · final branch, F2 fixed and fake backend call count · acceptance · ac-resume-after-dirty
- a pull request merged meanwhile stops the landing and offers only the archive — medium · smoke · final branch, F2 open, the stop naming #42 merged and next steps without resume · acceptance · ac-pr-merged-landing
- the fix's code review sees only the fix — medium · smoke · the review prompt's base ref and the diff's file list · acceptance · ac-review-own-change
- the dry run names everything that leaves the machine and creates nothing — medium · smoke · the dry-run lines, exit 0 and the state root unchanged · acceptance · ac-dry-run-outside
- the run says where it lands before it works — medium · smoke · output order before the first phase line · acceptance · ac-first-lines

### Implementation order

1. `tests/fixtures/fixRun/fixRunWorld.ts` with its parameters and readers
2. One `it.fails` test per criterion in `tests/integration/fixRun.acceptance.test.ts`
3. Under a temporary minimal `--fixes` in `src/cli/definitions/do.ts`, with the markers removed, run the file: each test passes, or fails for a named defect of `src/`, except those about the dry run's lines and the call's own refusals. Correct each test that is wrong
4. Restore `src/cli/definitions/do.ts` exactly, put the markers back, and check that each test fails on its exit code

### Excluded scope

- Any `src/` change in the commit: the temporary `--fixes` is restored before it
- The criteria of finding list, archive, prune, release notes, after-land and concurrency: in-phase in phase-05 and phase-08
- The test-first criteria: the second plan

### Verification

With the markers, the test command is green. Without them, each test fails on its exit-code assertion against today's `phax do`. Under the temporary option with the markers removed, every test except those about the dry run's lines and the call's own refusals passed, or failed for a named defect of `src/`. The commit holds no `src/` change. The acceptance provider judges the tests as marked.

### Expected handoff content

List each test with its criterion id, the world's exports and parameters, and how each test triggers its case. List each test with its result under the temporary option (passed, or failed with the defect of `src/` named), and each defect of `src/` found, so that phase-07 fixes it there. Say which tests were corrected after that run and why. Say which assertions compare normalized text and what is normalized. Explain any deviation from the planned files.

### Commit subject

`test(do): acceptance tests of phax do --fixes through the command`

### Commit body

Acceptance tests run phax do --fixes, phax resume and phax finding list through the real command, in a frozen world that holds a reviewed run in review with a pull request, an acceptance test file and code-review findings. They cover the start from the reviewed tip, the finding in the prompt, the defaults, the refusals, the landing and its hold, the publication levels, the stops and the resume, the dry run and the first lines. Each is marked as an expected failure until phax do accepts --fixes; under a temporary option, each was run unmarked and passed or named the defect it found.

---

## phase-07 — phax do accepts --fixes {#phase-07-do-fixes-option}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at medium to this run's format, domain, use case, CLI and docs phases.

`phax do --fixes <run> <id>…` names a run in review and its code-review findings, and runs the fix run that phase-03 to phase-05 built. Its dry run says which branch and pull request receive the commits, that no pull request opens, the publication level, and the findings it would record. The help tells how. The acceptance tests of phase-06 pass.

### Detailed instructions

- Read the preamble's arbitration on the call's shape, then `src/cli/definitions/do.ts` (`DoFlags`, the args schema, `doOptions`, `dryRunAnswer`, `DO_TOPICS`), `src/cli/definitions/runOutcome.ts` (the `do-dry-run` report rendering), `src/app/prepareDoTask.ts` (`DoDryRun`), and `tests/integration/fixRun.acceptance.test.ts` and `tests/fixtures/fixRun/fixRunWorld.ts`, which are frozen. Read `.claude/skills/cli-view-layer/SKILL.md` and `.claude/skills/write-docs/SKILL.md`.
- The call: add the flag `--fixes <run>` to `DoFlags`. With it, the positional operands are the finding ids (one at least) and no intent is accepted, so the args schema accepts a list. Without it, an operand is the intent as today, and more than one is refused. Refuse with exit 64, before anything else, `--fixes` with no id, with an intent, or with an operand that is not `F<n>` or `C<n>`. Pass `fixes: { ref, ids }` to `prepareDoTask`. `doOptions` writes `--fixes <run>` and the ids into the dry run's repeated call.
- Dry run: `DoDryRun` gains `fixes: null` for an ordinary task or `{ reviewed, root, startTip, landsOn, pullRequest, findings: { id, severity, location }[], publication }`. The publication field holds the applied level and its source, and what it does here (`pushes <branch> and comments`, or `pushes and comments nothing`). Fill it in `prepareDoTask` and add it to the report's schema in `src/cli/definitions/runOutcome.ts`. The rendering adds these lines after `Would run`: `starts from: <branch> at <short sha>`, `lands on: <branch> · pull request <url> · opens no pull request` (`· no pull request` when none), `lands when: the gate is green and the fix's code review reports no bug` (`the gate is green` without a code review), `records when landed: F2 fixed (<severity>, <file:line>)`, and the gate line suffixed `(the reviewed run's profile)` when it came from the root. Its `Would run` line names `fixes <ids> of <reviewed>`. Nothing else in an ordinary dry run changes.
- Help: `DO_HELP` and the `refusals` topic say in a sentence each what `--fixes` does and what it refuses, within the help's word budget. Add an example: `phax do --fixes gate-retry F2 F5 --by machine:orchestrator`. The `--fixes` flag's description says it names a run in review and the operands name its code-review findings. Follow write-docs, rewriting each touched paragraph as a whole. Then run `pnpm gen:usage-spec` and `pnpm docs:cli`.
- Next steps: the dry run's `do#dry-run` steps repeat the call with `--fixes`. Add a `do#dry-run/fixes` entry to `tests/fixtures/nextSteps/coverage.json` if the steps differ from the ordinary dry run's.
- Pass the acceptance tests: start with the defects of `src/` that phase-06's handoff names. Remove every `it.fails` marker from `tests/integration/fixRun.acceptance.test.ts`, and change nothing else in it or in `tests/fixtures/fixRun/fixRunWorld.ts`. Where a test fails, fix `src/`. If a frozen test cannot pass as written, stop and say why in the handoff instead of changing it.
- Tests: create `tests/integration/fixRunCall.test.ts` for the call's own refusals (exit 64 with each message) and for an ordinary dry run's unchanged lines. Update `tests/integration/doCommandSurface.test.ts` for the help.

### Planned files to create

- `tests/integration/fixRunCall.test.ts`

### Planned files to edit

- `src/cli/definitions/do.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/app/prepareDoTask.ts`
- `tests/integration/fixRun.acceptance.test.ts`
- `tests/integration/doCommandSurface.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Optional files that may be edited

- `src/app/fixTarget.ts`
- `src/domain/fixRun/fixTask.ts`
- `src/app/landFixRun.ts`
- `src/app/doRun.ts`
- `tests/fixtures/nextSteps/coverage.json`
- `tests/unit/nextSteps/coverageFile.test.ts`
- `tests/fixtures/helpTopics/do-refusals.json`
- `tests/fixtures/helpTopics/do-task.json`

### Boundary contracts

Consumer: the operator or orchestrating agent typing `phax do --fixes <run> <id>…`. Producer: the do command definition, which parses the call and calls `prepareDoTask` with `fixes`, then `doRun`, and renders the answer. The command holds no business logic: refusals beyond parsing come from `resolveFixTarget`. The dry-run report's `fixes` field is the stable shape; its lines may be worded otherwise.

### Test strategy

- --fixes without an id, with an intent, or with a malformed id is refused with exit 64 before anything exists — medium · table · exit code, message and the state root unchanged · in-phase
- an ordinary do dry run prints the same lines as before — medium · example · the dry-run text before this phase · in-phase

### Implementation order

1. The flag and the operands, with their exit-64 refusals
2. `DoDryRun.fixes` and its rendering
3. Help, example, `pnpm gen:usage-spec`, `pnpm docs:cli`
4. Fix the defects phase-06's handoff names, remove the acceptance markers and fix `src/` until they pass
5. `tests/integration/fixRunCall.test.ts` and the help test

### Excluded scope

- Changing the frozen acceptance tests or their world beyond removing the markers
- The finding list step, archive, prune and release notes: phase-08
- `--test-first`: the second plan

### Verification

`tests/integration/fixRun.acceptance.test.ts` passes without markers, and the acceptance provider judges the change to it as only removing markers. `phax do --help` shows `--fixes`, and phax.usage.kdl and docs/cli/reference.md are regenerated.

### Expected handoff content

Give the flag and operand parsing, the refusals verbatim, the `DoDryRun.fixes` fields and the dry-run lines. List every `src/` fix made to pass an acceptance test and the test it served, the defects named by phase-06 included. Name any coverage entry added. Explain any deviation from the planned files.

### Commit subject

`feat(do): accept --fixes to fix findings of a run in review`

### Commit body

phax do --fixes <run> <id>... names a run in review and its code-review findings, and runs a fix run that starts on that run's final branch and lands on it. Its dry run says which branch and pull request receive the commits, that it opens no pull request, the publication level and what it does here, and the findings it would record. The help says what --fixes does and refuses, and the acceptance tests of the fix runs pass.

---

## phase-08 — Finding list, archive, prune and release notes know fix runs {#phase-08-surfaces-after-landing}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at medium to this run's format, domain, use case, CLI and docs phases.

`phax finding list` offers `phax do --fixes` for each open code-review finding, beside `phax finding fix`, and offers it on a completed fix run too. `phax archive` refuses a run that a live fix run targets, and archiving or pruning a run takes its completed fix runs with it. The release notes fold a fix run's commits under the run it fixed and never under Tasks.

### Detailed instructions

- Read the preamble's arbitrations on the completed fix run, the archive and `--force`, and the trailers. Then read `src/domain/nextSteps/findingSteps.ts`, `src/cli/definitions/finding.ts` (the answers `open/code-review` and `open/code-review-no-longer-in-review`), `src/app/archive.ts`, `src/cli/definitions/archive.ts`, `src/app/prune.ts` and `src/domain/prune.ts` (`selectPruneRuns`), `scripts/release-notes.ts` and `scripts/releaseNotes.ts`, and `tests/fixtures/nextSteps/coverage.json`.
- Finding list: in `src/domain/nextSteps/findingSteps.ts`, `openCodeReviewSteps` offers two steps per open finding. First comes `phax do --fixes <run> <id> --by <who>` (why: `Fix <id> under a gate`, the who missing as today). Then comes the existing step, whose why becomes `Or fix it by hand, then commit and record it`. For a completed fix run (state `completed`, run-status `fix` not null), the finding list answers a new state `open/code-review-fix-run`. It offers only `phax do --fixes <fix run> <id> --by <who>`, because `phax finding fix` takes only a run in review. The app reads `fix` from the run-status through `resolveFindingRun`'s state and folder, and the CLI picks the answer.
- Archive guard: in `src/app/archive.ts`, before anything is moved and after the lock check, list the runs of the namespace from the registry whose run-status `fix.root` names this run and whose state is neither `completed` nor `archived`. When any exist, refuse with a new `ArchiveBlockedByFixRunError` (exit as `ArchiveRefusedError`), whatever `--force` says. The message is `fix run <qualified> targets <run> and has not landed`, with `help: wait for it, or archive it first with \`phax archive <fix run>\`` (adding `--force` when the fix run is not finished). Add the `archive#refused/live-fix-run` coverage entry with that step (approval operator).
- Archive together: when the archive of a run succeeds, archive each of its `completed` fix runs the same way: their folders and worktrees move under the archive and their registry entries become `archived`. The answer names them: `✓ archived <run> with its fix runs <a>, <b>`. A fix run whose archive fails warns, naming it, and does not undo the root's archive. Prune together: `phax prune <run>` also selects the archived runs whose archived run-status `fix.root` names the run, in the same preview and confirmation.
- Release notes: in `scripts/release-notes.ts`, read the `Finding-Run` trailer too in the `git log` format. A commit carrying both `Run-Kind: do` and `Finding-Run` is a fix commit. It never makes its `Short-Name` a task and is folded under the run its `Short-Name` names, whether a plan's run or a task. A fix run's step commits carry the root's `Short-Name` without `Run-Kind` and are folded the same way. In `scripts/releaseNotes.ts`, `ReleasePlan` and `ReleaseTask` gain `fixes: string[]`, the subjects of the fix commits in order, rendered as an indented list under the item.
- Help: if the archive or finding help names what changed, update it within its word budget, then run `pnpm gen:usage-spec` and `pnpm docs:cli`.
- Tests: create `tests/integration/fixRunFindingList.test.ts`. Through `phax finding list` on a run in review with F2 open, the next steps hold the `phax do --fixes` step and still the `phax finding fix` step. On a completed fix run, its own F1 is listed under its name with only the `phax do --fixes` step. Through `phax do --fixes <fix run> F1`, the new fix run starts from and lands on the root's final branch. Create `tests/integration/fixRunArchive.test.ts`. Archive of a root with a running fix run (its lock held) is refused naming it, the root stays `review_open`, and `--force` is refused the same way. Archive of a root with two completed fix runs archives all three, and prune of the root prunes all three. Extend `tests/unit/releaseNotesCollect.test.ts` and `tests/unit/releaseNotes.test.ts`: a fix commit appears under its reviewed run, and Tasks does not list the fix run.

### Planned files to create

- `tests/integration/fixRunFindingList.test.ts`
- `tests/integration/fixRunArchive.test.ts`

### Planned files to edit

- `src/domain/nextSteps/findingSteps.ts`
- `src/cli/definitions/finding.ts`
- `src/app/archive.ts`
- `src/cli/definitions/archive.ts`
- `src/app/prune.ts`
- `src/domain/errors.ts`
- `scripts/release-notes.ts`
- `scripts/releaseNotes.ts`
- `tests/fixtures/nextSteps/coverage.json`
- `tests/unit/releaseNotesCollect.test.ts`
- `tests/unit/releaseNotes.test.ts`

### Optional files that may be edited

- `src/app/findingList.ts`
- `src/domain/prune.ts`
- `src/cli/definitions/prune.ts`
- `src/app/registry.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `tests/unit/releaseNotesBlocks.test.ts`
- `tests/unit/nextSteps/coverageFile.test.ts`
- `tests/fixtures/fixRun/reviewedRun.ts`
- `tests/integration/findingList.test.ts`

### Boundary contracts

Consumers: `phax finding list`, `phax archive`, `phax prune` and the release-notes script. Producers: run-status `fix` (read through the fs port in `src/app/`) and the `Finding-Run` and `Run-Kind` trailers (read by the script through git). The fact is whether a run is a fix run, which root it names and whether it completed.

### Test strategy

- the finding list of a run in review offers phax do --fixes beside phax finding fix — medium · example · the next steps of phax finding list · in-phase · ac-next-step
- a landed fix run is completed, lists its own findings and chains a new fix onto the root — medium · example · run state, finding list and the new fix run's landing branch · in-phase · ac-after-land
- archive of a root under a live fix run is refused naming it, with or without --force — medium · example · exit code, message and the root's state · in-phase · ac-archive-guard
- archive and prune of a root take its completed fix runs — medium · example · registry states and the archive and run folders · in-phase · ac-archive-with
- release notes list a fix commit under its reviewed run and not under Tasks — small · example · the rendered notes · in-phase · ac-release-notes

### Implementation order

1. The finding list steps and the completed-fix-run answer
2. The archive guard and its coverage entry
3. Archive together, then prune together
4. Release notes
5. Help if changed, then the tests

### Excluded scope

- `phax ls` and run-list: unchanged, by the arbitration
- `phax finding fix` and `phax publish-pr`: unchanged (spec §7)
- Docs pages: phase-09

### Verification

The finding list, archive and prune tests run through the real commands in temporary repositories, and the release-notes tests run on synthetic logs. The next-steps coverage tests pass with the new entries.

### Expected handoff content

Give the new steps' argv and why text, the new finding-list answer id and coverage entries, the archive error's name and message, how archive and prune find a root's fix runs, and the release-notes input fields. Explain any deviation from the planned files.

### Commit subject

`feat(findings): offer fix runs, and archive and announce them with their run`

### Commit body

phax finding list offers phax do --fixes for each open code-review finding of a run in review, beside phax finding fix, and on a completed fix run for its own findings, which land on the run it fixed. phax archive refuses a run that a fix run still targets, even with --force, and archiving or pruning a run takes its completed fix runs with it. The release notes fold a fix run's commits under the run it fixed and never list it as a task.

---

## phase-09 — Docs: fixing findings with a fix run {#phase-09-docs-fixing-findings}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at medium to this run's format, domain, use case, CLI and docs phases.

An operator or orchestrating agent finds in `docs/fixing-findings.md` how to fix a run's code-review findings with `phax do --fixes`. The page covers the dry run, the landing on the run's branch and pull request, the fates and comments, and what a moved tip, a conflict, a held landing, a merged pull request and `--finish light` each do. `docs/phax-do.md` and `docs/findings.md` link to it, and `docs/upgrading.md` says what 0.54.0 changes in do-request.json.

### Detailed instructions

- Read `.claude/skills/write-docs/SKILL.md` first and follow it, rewriting each touched paragraph as a whole. Read the spec's §6 and §11, `docs/phax-do.md`, `docs/findings.md`, `docs/finishes.md`, `docs/upgrading.md`, `site/pages.ts`, and the code as phase-07 and phase-08 left it: the dry-run lines, the landing lines, the stop and hold messages, the comment and the next steps. Copy outputs from the code and the acceptance tests, not from the spec's indicative ones.
- Create `docs/fixing-findings.md` for the spec's reader. It opens with the example `phax do --fixes gate-retry F2 --by machine:orchestrator --dry-run` and its output, then the same call without `--dry-run`. It shows the landing on the final branch, `recorded F2 fixed`, the push and the comment with its two new lines. Then come short sections, each with the lines phax prints: a moved tip (rebase, second gate), a conflicting rebase resolved in the fix run's worktree then `phax resume <fix run> --yes`, a landing held by a `bug` in the fix's own review, a merged pull request, an uncommitted change in the final worktree, and `--finish light` (nothing leaves the machine). Then the completed fix run, how a fix of its own findings lands on the reviewed run, and archiving together. It says once that `--test-first` is not available yet. Every `phax resume` it prints carries `--yes`, and every `phax prune` carries `--yes` or `--dry-run` (`tests/unit/docsConfirmingCommands.test.ts`).
- Register the page in `site/pages.ts` next to `/guide/finishes`, with a route, a title and a one-sentence description. Link it from `docs/phax-do.md` (a paragraph on fixing findings) and from the Fixing a finding section of `docs/findings.md`. That section also says that `phax finding list` now offers `phax do --fixes` first, and `phax finding fix` for a fix made by hand.
- `docs/upgrading.md`, section 0.54.0: do-request.json takes a new stamp with the required `fixes` and `testFirst` (null for an ordinary task), and a 0.51.0 document is read by lifting it. run-status.json gains `fix`, null for any run that is not a fix run. A run started by an unreleased main build before this change must be finished first. Add to the section; do not open a new one.
- If README.md lists the docs pages or the `phax do` options, add the page or the option there in the same style.

### Planned files to create

- `docs/fixing-findings.md`

### Planned files to edit

- `docs/phax-do.md`
- `docs/findings.md`
- `docs/upgrading.md`
- `site/pages.ts`

### Optional files that may be edited

- `README.md`
- `docs/finishes.md`
- `docs/cli/reference.md`
- `phax.usage.kdl`

### Test strategy

- every phax resume and prune command the new page prints is confirmed with --yes or --dry-run — small · example · tests/unit/docsConfirmingCommands.test.ts · in-phase

### Implementation order

1. Read write-docs and the outputs in the code
2. `docs/fixing-findings.md`
3. Links from `docs/phax-do.md` and `docs/findings.md`, and the route in `site/pages.ts`
4. `docs/upgrading.md`, then README.md if it lists pages

### Excluded scope

- Any `src/` change
- Documenting `--test-first` beyond saying it is not available yet

### Verification

The terminal `pnpm site:build` builds the new route. Every command and output on the page matches what phase-07 and phase-08 print, and `tests/unit/docsConfirmingCommands.test.ts` passes.

### Expected handoff content

List the page's sections and the example outputs taken from which code or test, the links added, the site route, and the upgrading text. Explain any deviation from the planned files.

### Commit subject

`docs(findings): fix a run's findings with phax do --fixes`

### Commit body

docs/fixing-findings.md shows an operator or orchestrating agent how to fix a run's code-review findings with phax do --fixes: the dry run, the landing on the run's branch and pull request, the fates and comments, and what a moved tip, a conflict, a held landing, a merged pull request and a finish that publishes nothing each do. phax do's and the findings' pages link to it, and the upgrading notes say what 0.54.0 changes in do-request.json and run-status.json.

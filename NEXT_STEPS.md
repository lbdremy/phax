# Next steps

The open queue only. Landed work is not recorded here — the git history is the
codebase history, and retired artifacts live in `docs/plans/archive/` and
`docs/specs/archive/`. Tick items off as they land, prune them once they are in the
history, and delete this file when it is empty.

Last pruned 2026-11-26. Since the previous prune (2026-11-10), these landed and left the queue:
`artifact-revise` (#229), `plan-path-canonical` (#230, #231), `property-tests` (#232–#236, spec
completed 2026-11-16), `finding-ids-and-fates` (#239, #242, #244), `code-repository` (#241),
`vibe-model-flags` (#248), `test-worlds-built-once` (#253), `bounded-test-spawns` (#256),
`positioning` (#257), `plan-parser-nesting-time` (#258), `gate-step-times` (#260),
`launcher-release-fixes` (#261, #262: SEC-26, SEC-28, SEC-29, the shim forwarding SIGINT, Deno no longer
relinking `node_modules`), the lint and knip baselines with their
first clean-ups (#254, #255), and the gate measure of 2026-11-22 (`pnpm test` is 95 % of a gate
attempt). `tests-that-drive-a-run` stopped after its measure (#259, spec and plan abandoned).
`plan-gate-profile` (#271: a plan declares its gate profile; the guards and both baselines were lifted for
the run, #266, #267, #270, and restored, #272).
`finding-fix-identity` (#275: a fixed finding finds its commit again after a rebase, an amend or a
squash; the guards and the lint baseline were lifted for the run, #273, #274, and restored, #276).
`small-fixes-wave-2` (#277: resume hints print `--yes` and restore commands read paths literally,
`phax open`'s help, two skill texts, a Codex network watchdog, `setup providers --write` keeping a
disabled provider off, identifier labels in refusals; SEC-30).
`security-high-fixes` (#265: SEC-02, SEC-06/07, SEC-08 with SEC-23, SEC-09; spec and plan completed).
`e2e-phax-home` (#279: PHAX_HOME moves phax's own home, resolved in one place, every real-provider
e2e in a temporary phax home; the run-pinned home taken out before merge and dropped, 2026-11-29: a resume under another home
does not find the run unless the state root is shared on purpose;
the lint baseline lifted for the run, #278, and restored, #280).
`r-one-point`, the guard keeping one phax home resolution point (#281). Codex runs the model routing
chose, not `providers.json`'s first, and each real e2e suite runs on its own provider, Codex included
(#282; closes the two Small follow-ups on the Codex and Vibe e2e flows).
usage 3.5.2 → 7.4.1 (#283). `env-at-the-boundary` (#285: PHAX_HOME declared on the program and
checked by a program preflight through the FileSystem port, the home handed to every loader as a
value, `phax shell --shell` backed by SHELL, CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME declared
on the 13 commands that build a provider backend, the identity asked of `git var`,
PHAX_VIBE_SPAWN_TIMEOUT_MS removed; review: the provider store roots made a required service, so
no backend runs a confined Vibe session with its accept-edits override unchecked; spec and plan
completed; both baselines lifted for the run, #284, restored by #286; the guard reading the
environment only at the boundary, #287).
`preflight-proofs` (#289: a use case's precondition is a proof its preflight returns, minted only by
`definePreflight` in `src/app/proof.ts`; `UsableHome` handed from the program preflight to run,
`ClearedPlan` required by executePlan, `FreshRunClearance` and `ResumableRun`; a resume refuses an
unloadable routing configuration; review: a proof carries a class mark no spread copies; the
baselines and resume.ts's allowlist check lifted for the run, #288, restored with the guard on where
proofs are minted, #290).
`catalog-refresh` (#292: Codex re-read from codex 0.165.0 with GPT-6.2 Sol and Astra added, efforts
passed straight across, a clear phax refusal naming the served models when the account does not
serve one; Mistral Large 4 in a `mistral-large` family with the new `by-name` status, anchored on
Haiku 5.5 as `downgrade` on FrontierCode-AA 2.0; `mistral-medium-3.5` and `gpt-5.5` deprecated;
Fable 5.2 first in the Claude hub, read on AA v5.0.2; a disabled provider never runs, a disabled
spoke goes through its Claude anchor in priority order, and the route is named in resolve and in
the authoring, revision and review manifests; review: setup no longer turns on a provider the file
left out, the routing docs match what the code routes, the record manifests cover their routing
constraints for the release cut, and the Vibe e2e runs on Large 4; real e2e: Codex 17/17, Vibe's
refusals pass; the baselines and the schemas closure check lifted for the run, #291).

## The queue, as of 2026-12-07

Reordered by the operator on 2026-11-23 into waves by code footprint, so that work which does
not touch the same files runs side by side, and on 2026-12-07 by the offer (Wave A below). The rules of a wave:

- **At most two code runs at once.** Two `pnpm test` gates together (about 700 s of CPU each on
  14 cores) are the load that timed gates out before; parallel runs also drain the Max window
  twice as fast, so they win only the time a run waits on its gate or its review.
- **Plus one lane outside `src/`** (release pipeline, launcher, docs), with a light gate.
- **Check every pair with `phax plans overlap`** before the second starts: the regenerated files
  and `docs/upgrading.md` may overlap, any other shared file queues the second run behind the
  first merge, and the PR that merges second is rebased and force-pushed.
- **Cross-cutting work runs alone**: the lint and knip clean-ups, for example (folder by folder, in
  folders no open run touches).

The files where items collide, which set the order below: `src/infra/git.ts` and the git port
(SEC-06/07, `finding-fix-identity`, `fewer-git-processes`); `src/app/worktree.ts` (SEC-08,
`run-start-and-base`, `fewer-git-processes`); `gates.ts`/`fixLoop.ts` (`gate-step-times`,
`machine-slots`, `gate-tolerances`, `protected-path-exceptions`);
`loadConfig.ts` (SEC-03, `e2e-phax-home`, security phase 5).

### Wave A — one task, one gate (now)

Reordered by the operator on 2026-12-07 after the vision document (phax and steme: positioning and
business model): the offer comes first ("one task, one gate", steme as the gate), and the
structural work it builds on stays ahead of it. One code run at a time in this wave, in this
order; each line names the spec authored beside it, which touches no code.

- [x] **`small-fixes-0-47`** landed (#305, 2026-12-07): the launcher announces only a newer release
      with the install's own update command, a gate refusal stops as `gate_refused`, and command
      variables are usage `env` nodes (usage 7.5.0, #304). Waits for the next release. The spec of
      `phase-handoff-answered` is approved (2026-12-07).
- [x] **Security phase 2 — run state tells the truth** landed (#307, 2026-12-08, spec
      `run-state-truth`): a run records its security mode and provider priority and resumes with
      them (an explicit `--provider-priority` replaces the record, a configuration drift is
      warned), a refused resume changes nothing, older runs are refused at every writer (finish
      them with 0.46.x), Codex gets `--ignore-user-config` and the allowlisted `mcp_servers` under
      `disabled`, `local-only` and `allowlist`, Vibe's `grep` and `local-only` gaps are closed, and
      `security.json` is version 5. SEC-04, SEC-05, SEC-36. Waits for the next release. The spec
      of `phax-do` is approved (2026-12-07).
- [x] **`phase-handoff-answered`** landed (#314, 2026-12-09): the handoff is a structured answer
      (`phase-handoff` format, published schema) the handoff turn fills through four `phax handoff`
      commands granted to that turn only; phax judges it against the run folder's reconciliation,
      every file-plan deviation needs a justification naming it, uncovered ones are recorded as gaps
      (`handoff-findings`) and shown in the PR body, the review handoff and `records explain`; a
      refused handoff pauses as `handoff-refused`. Waits for the next release. Left over:
  - [ ] **The phax-planning skill's deviation instructions** still describe the Markdown handoff
        (out of the run's scope: a skill edit needs `--allow-skill-edits`).
  - [ ] **A hand-written handoff on the final phase**: when the final phase's session id is gone,
        the resume goes through the completion step and fails with `AgentSessionIdMissingError`
        before the hand-written `phase-handoff.json` is judged (older than the run; the non-final
        and held phases are covered).
  - [ ] **An unreadable `phase-handoff.json` in the review handoff**: the PR body and `records
        explain` say `unreadable`, but `review-handoff.md` does not list the phase under its
        `## Handoff gaps`.
  - [ ] **The spec's ac-granted against `security.json`**: the phase's `security.json` lists the four
        handoff commands only while the handoff turn runs and is written back to the phase posture
        afterwards (review fix F3, `docs/security.md`); the phase record carries the phase posture,
        so an auditor sees the handoff grant only in the turn's events. Decide whether the record
        should keep the handoff posture too.
  - [ ] **Codex and Vibe handoff turns end to end**: only Claude Code has an e2e test that runs
        the `phax handoff` commands (`tests/e2e/claudeHandoffCommands.test.ts`).
- [x] **`stamped-run-files`** — spec `2612100848-stamped-run-files`, plan
      `2612100942-stamped-run-files-plan`. Seven JSON files of a run folder (`security.json`,
      `config-snapshot.json`, `publication.json`, `code-review-session.json`, `agent-binding.json`,
      `global-file-reconciliation.json`, `model-resolution.json`) are stamped formats published in
      `@lbdremy/phax-schemas`, and their integer `version` is gone. Landed (#319); ships in 0.47.0,
      which was held for it. Brief archived (`docs/briefs/archive/stamped-run-files.md`). Left over:
  - [x] **`publishRun` writes `publication.json` without reading it**: like `review-code` before
        its review fix F1, publishing can overwrite a `publication.json` stamped by a newer phax.
        Read it through the bridge first and refuse a newer stamp.
  - [x] **security-posture pre-schema snapshot vs its decoder**: the snapshot's glob origin
        pattern `^beforeGate:[\s\S]*?$` accepts `"beforeGate:"` with nothing after the colon; the
        frozen decoder refuses it. The parity test added in review only compares unknown keys.
  - [x] **`adjust-plan-sessions/<plan>/session.json` is unstamped**: it still carries an integer
        `version` (`src/app/adjustPlan.ts`); `docs/json-output.md` and the README name it as an
        exception. Stamp it as a format (the run's `phax.json` copy goes with `stamped-phax-json`).
  - [x] **`phax ls` help on `pullRequest`**: null also when the run's `publication.json` is from a
        newer phax (the row is kept, as for a newer `run-status.json`); the help says only "when it
        opened none".
  - [x] **The spec's session-info pull request URL** (compliance C9, C22): the spec expected
        `phax session-info` to answer the run's pull request URL; it has no such field, so the tests
        read it from `phax ls --json`. Decided: left to `phax ls --json`.
- [x] **`stamped-run-files-follow-up`** — spec `2612110752-stamped-run-files-follow-up`, plan
      `stamped-run-files-follow-up`. The five left-overs above, before the 0.47.0 cut (held until
      this run merges): every run-file writer reads first, published snapshots agree with their
      decoders, `session.json` is the stamped `adjust-plan-session` format, `phax ls` help, and the
      pull request URL stays with `phax ls --json`. Landed (#323); ships in 0.47.0. Brief archived
      (`docs/briefs/archive/stamped-run-files-follow-up.md`). Left over:
  - [ ] **Five released gaps to fix in the next shapes** (`tests/behaviourCorpus/releasedGaps.json`):
        `phax-plan-extraction` 0.38.0 accepts a planned path that is empty, absolute, a directory
        or holds a backslash; `finding-fate-record-manifest` 0.40.0 accepts `pathClasses` out of
        order. The package refuses all five; the published JSON Schemas do not. Fix each in the
        format's next shape (a pattern, an ordered enum) and drop it from the list.
  - [ ] **Stamps older than 0.17.0 are marked beyond JSON Schema** (24 cases): kept as a version
        comparison against the package's first supported release; a pattern could spell
        "≥ 0.17.0". Revisit if a records reader asks for it.
- [x] **`stamped-phax-json`** — spec `2612140829-stamped-phax-json`, plan
      `stamped-phax-json`. phax.json and its overlays are the stamped formats `phax-config` and
      `phax-user-overlay` (0.48.0), the integer `version` and the local editor schemas
      (`phax.schema.json`, `phax.user.schema.json`) are gone, a 0.47-shaped layer is refused
      with exit 2 and `phax schema upgrade` stamps it, and the run folder no longer copies
      phax.json. Landed (#331); ships in 0.48.0. Guards restored (#332). Brief archived
      (`docs/briefs/archive/stamped-phax-json.md`). Left over:
  - [ ] **At the 0.48.0 cut, the operator upgrades the repositories**: this repository is done
        (phax.json stamped, `phax.schema.json` and `phax.user.schema.json` deleted). Left: the
        operator's `~/.phax/config.json`, and the other repositories that use phax, when the
        operator chooses.
  - [ ] **`schema upgrade --json` names a format two ways** (review F8, left open): `files[].format`
        holds the format id, the `written` records the stamped URL. The frozen acceptance test
        asserts the ids. Settle on one when the answer next changes.
  - [ ] **Older stamps of phax.json need frozen readers**: phax refuses any `phax-config` or
        `phax-user-overlay` stamp below 0.48.0 (none has a shape). When a later release freezes
        the 0.48.0 shape, the readers must decode it through a frozen module, as the registry does.
- [x] **`docs-rewrite`** — spec `2612151014-docs-rewrite`, plan `docs-rewrite`. The site's pages,
      the README, each command's help and phax's refusals are rewritten with the `write-docs`
      skill, keeping every claim. Five mixed pages are split. A help-form acceptance test guards
      every command's help, and AGENTS.md names the skill for any later edit. Pilot (#333), run
      (#334); ships in 0.49.0. Briefs archived (`docs/briefs/archive/docs-rewrite.md`,
      `docs-rewrite-splits.md`). Left over:
  - [ ] **Some help descriptions run past three sentences** (review F3): `plans status` (about
        nine), `prune`, `finding`, `artifact migrate-*`, `cost` and `ls`. The help type asks for two
        or three. Shortening them means moving the details to a docs page, claim by claim. The
        operator chose a follow-up (2026-12-16).
  - [ ] **A 0.47 configuration exits 1 on nine commands** (review F4): `adjust-plan`, `archive`,
        `artifact decide`, `artifact new`, `artifact revise`, `plans estimate`, `report`,
        `review-code` and `unlock` exit 1, and the other commands exit 2. The rewrite changed no
        behaviour. Unify at 2, with its entry in `docs/upgrading.md` (operator, 2026-12-16).
  - [ ] **The decoder messages keep their old wording** (review C31): `invalid phax.json:`,
        `invalid code link:` and the other messages in `persisted.ts`, `architecture.ts` and
        `phaxPlan.ts`. The behaviour corpus pins them. Rewrite them and their captured expectations
        together.
  - [ ] **"invalid sidecar" is left in four places**: `src/app/headlessWriter.ts`, the
        `artifact status` view, the document-migration refusal, and the help of `artifact decide`,
        `revise` and `migrate-documents`. The review fixed `artifactStatus.ts` to "has a sidecar
        that does not decode".
- [x] **`fewer-git-processes`** — spec `2612171239-fewer-git-processes`, plan
      `fewer-git-processes`. A record's blobs are hashed in one process (5 processes to write a
      record, whatever its size), a phase commit's patch and changed paths come from one diff, and
      an exact budget test holds one phase start, commit and record write to 18 git processes,
      naming the ref each `rev-parse --verify` reads. Test repositories are made in one git process
      (`initTestRepo`, `configureTestRepo`), and `tests/unit/testRepoSetupGuard.test.ts` refuses a
      per-key `git config` at setup. Run #337, merged 2026-12-18; brief archived. Left over:
  - [ ] **Baselines for a later spec** (phase-04 handoff): `phax records explain` starts 13 git
        processes whatever the number of records (6 of them `cat-file`); `phax prune --all` 8 for
        one run and 16 for three in `--dry-run`, 16 and 36 with `--yes` (one `rev-list --count` and
        one `branch -D` per branch, a `worktree list` and a `for-each-ref` per run).
  - [x] **The two `semanticTrace` e2e files failed on main** (found 2026-12-18): their fake agents
        wrote `phase-handoff.md` where the handoff turn now fills `.phax-context/handoff.json`.
        Fixed in #338; the snapshots gained only the handoff turn's events.
  - [x] **The Vibe secure e2e's protected-paths case proved nothing** (same day): the phase prompt
        lists the protected paths and Mistral Large 4 declines the writes itself. Fixed in #338
        (operator's choice): the run case holds the outcome, a direct case with a neutral prompt
        proves the tools' refusal. Same for loose config, whose run case now reads the session's
        config from Vibe's export; Vibe 3.2 rewrites a user `config.toml` on start with its own
        migration, so byte identity was dropped.
- [x] **`mistral-5`** — spec `2612181047-mistral-5`, plan `mistral-5`. Mistral 5 Flash
      (`mistral-5-0-flash`, family `mistral-flash`) is `active`, anchored on `claude-sonnet-5-5`
      `downgrade` at low/high/max: with Vibe enabled before `claude-code`, a Sonnet 5.5 phase at
      those efforts runs on Flash. Nano (`mistral-5-0-nano`, `mistral-nano`) is `by-name`, on
      `claude-haiku-5-5` `downgrade`. An uncatalogued Mistral id is refused, naming the catalogued
      ones; hub → spoke takes only exact edges; a configured key never reaches a `by-name` entry;
      Vibe 3.2.1 is the minimum. `model-resolution` released anew (0.47.0 frozen). Run #340, merged
      2026-12-18, real Vibe e2e 15/15; lift #339, restore #341; brief archived. Left over:
  - [ ] **The other family heuristics.** `resolveFamily`'s substring heuristics for Claude and GPT
        ids, and the terminal `claude-sonnet` fallback, still guess a family for an uncatalogued id
        where Mistral's now stops (operator, 2026-12-18: a separate question). A configured key
        mapped to a `by-name`-only family also lands on that fallback (`no_equivalent`).
  - [ ] **`docs/model-catalog-record.md`'s Vibe row names 3.1.3**, the version read for Large 4;
        Mistral 5 was read on 3.2.1, which is now the minimum. Revise the row.
  - [ ] **C2, a captured expectation changed in phase-01**: the `config/model-routing` corpus
        refusal now lists `mistral-flash` and `mistral-nano`, because it quotes the widened enum.
        Kept as justified; the operator merged with it.
- [x] **`phax-do`** — spec `2612071712-phax-do`, plan `phax-do`. `phax do` runs one task as a
      one-phase run, with the gate, the reconciliation and the records, and no spec or plan. Its
      reference input is a versioned do-task document read by `--task <file|->`; `phax do
      "<intent>" --files … --gate …` is a shorthand that builds the same document, and the two
      are exclusive. The run folder keeps `do-task.json` and `do-request.json` (the model and the
      effort each with its source), the phase commit carries `Run-Kind: do`, `do.maxFiles`
      (default 8) bounds the files, `records explain` gains `origin`, the release notes a Tasks
      section. phax-config's 0.48.0 shape is frozen; an older `phax.json` carrying `do` is refused
      naming `phax schema upgrade`, which now restamps before it validates. Run #343, merged
      2026-12-22, after 7 review fixes and 2 release-rehearsal fixes; lift #342; brief archived.
      Left over:
  - [ ] **`mergeLayers` drops `do` when a user overlay is loaded** (phase-01 handoff, C3):
        `config.raw` reads `do` off the project layer only. Check whether `do.maxFiles` set in
        `phax.json` still holds with a `phax.local.json` overlay, and whether the overlay may set it.
  - [ ] **The clean-tree check now lists every untracked file** (`git status --porcelain
        --untracked-files=all`, review fix F1, so `tasks/task.json` is matched by its own path).
        Same process count; more output for `phax run`'s preflight in a tree with many untracked
        files.
  - [ ] **The shorthand trims the intent and takes the first non-blank line as the title**; the
        spec says "first line" and says nothing of trimming (review fix F4 kept it). Write it in
        the spec's successor or change the code.
  - [ ] **`--from` and `--base`** stay with `run-start-and-base` (Later).
  - [ ] **The command's help is short** (help-budget tests, C12); `docs/phax-do.md` carries the
        detail.
      Beside it: the specs of `gate-tolerances-loosening` and `protected-path-exceptions`,
      together.
- [ ] **`type-escapes`** — `docs/briefs/type-escapes.md` (2026-12-01), spec to author;
      cross-cutting, runs alone. Every way out of the type checker refused by default and allowed
      only by a named `oxlint-baseline.json` entry, as narrowing `as` already is (153 in `src/`):
      turn on `no-non-null-assertion` (147), the `no-unsafe-*` family for a flowing `any` (41) and
      `ban-ts-comment`, each with its baseline as `debt`; a rule of phax's own for type predicates
      (81, no linter has one); reasons other than `debt` for wanted exceptions (a proof's
      constructor, `tests/type/`). `as unknown` stays free. `preflight-proofs` (#289) already mints
      its proofs through one named `as` and a class mark no spread copies (`src/app/proof.ts`).
      Structural (operator, 2026-12-07): in a lull, with no code run open, since it touches
      all of `src/`.

### Holiday queue for 0.52.0 (2026-12-23 to 2027-01-04)

Chosen by the operator on 2026-12-22, after 0.51.0: work with no large arbitration left, run
unattended over the holidays. Specs are authored, decided and approved before 2026-12-23 (all six were on
2026-12-22). Each plan is written only once the previous run has merged, against the merged code, so that
two plans never overlap. The runs go one at a time, in this order, because `small-fixes-0-52` makes the later pull requests fail at the gate instead of
the release rehearsal. `type-escapes` follows if time is left, alone.

- [x] **`small-fixes-0-52`** — merged 2026-12-23 (#347; briefs archived). The corpus coverage test
      checks a moved format's `next` shape, a nullable identifier's refusal reads `Expected <label> |
      null`, every command group carries `subcommand_required`, the plan auditor's request and answer
      carry `$schema` (`plan-audit-request`, `plan-audit-report`), and `do.maxFiles` holds with a user
      overlay. Left over:
      - Two gates paused because the phase's fix attempt failed: once on an unused export in
        `tests/behaviourCorpus/coverage.ts`, which knip reported, and once on an `as unknown as` cast
        in a new test, which oxlint reported. The operator fixed both by hand and resumed.
      - The `next` coverage check does not catch a test that pins `"next"` as a literal, which is the
        loss accepted with q-coverage-direction. The review found two such tests, and they now read
        the shape with `shapeAt("next", …)`.
- [x] **`catalog-opus-sonnet-5-6`** — merged 2026-12-22 (#345; brief archived). Opus 5.6 and Sonnet
      5.6 head their families, GPT-6.3 Astra is anchored on Fable 5.2, the anchors are re-read on AA
      v5.1, and the defaults run on 5.6 at the same effort. Left over:
      - The operator's real-provider check of the new defaults: one `phax review-compliance` and one
        `phax review-code --headless`, which no gate runs.
      - Codex's new `persistent` effort on GPT-6.3 Astra is not catalogued, because no AA score
        places it.
      - Claude Code 2.1.355's model table cannot be read from the binary any more, so the next
        refresh confirms a Claude entry by real calls (record §1).
      - The sample plan headers in `docs/interactive-phases.md` and `docs/acceptance-phases.md`
        still name `claude-sonnet-5-5`, which now draws a lint warning when copied.
- [x] **`run-robustness`** — merged 2026-12-23 (#349; briefs archived). A phase that planned
      changes and made none fails instead of being skipped, `reset-phase` takes a skipped phase, a
      cleanup refused on a dirty worktree names the paths and how to restore them, the phase prompt
      forbids `sed -i` backups, `plans lint` warns about commands named only in instructions and
      about planned edits of protected paths, and `approve` refuses a plan with plan-intrinsic lint
      errors. phax's `.gitignore` line was already fixed. Left over:
      - The first run was lost because a frozen acceptance test resumed without the start index, so
        it failed for the wrong reason. The acceptance check cannot see a test that fails for the
        wrong reason, and the frozen file cannot be repaired after the acceptance phase, so only a
        restart with an amended plan recovered it.
      - Two acceptance phases paused on errors their agent did not catch: a `!` assertion that
        oxlint flags while `noUncheckedIndexedAccess` asks for it, and an `execFileSync` that the
        bounded-spawn guard refuses. The operator fixed both by hand and resumed.
      - Gate attempts timed out in vitest while the machine was loaded (load average about 55); the
        same files passed alone.
      - The review found that a reset skipped phase kept its old worktree path, so the resume
        refused it; the acceptance test had assumed the worktree was still there. Fixed in review.
- [x] **`security-small-fixes`** — merged 2026-12-24 (#352; briefs archived). Security phase 6
      landed: SEC-12, SEC-15, SEC-16, SEC-17, SEC-19 and SEC-24. So did SEC-10's adoption checks,
      the rooted git layer for `finding post` and `records`, relative `mcp.allow` paths resolved
      against the main checkout, mentions next to a backtick, the security filter in every routing
      call, sealed Codex completions without the user's MCP servers, Vibe's `agent_paths`, the
      submodules a `**/` glob skips, and the documentation. The costLedger guard was lifted for the
      run, so its restore is a pull request of its own. Left over:
      - Five phases paused on errors their fix attempt did not catch, and the operator fixed each
        one by hand before resuming. Phase-07 left dispatcher test expectations stale. Phase-09
        spread a string, which oxlint refuses. Phases 11 and 15 added stubs or a port type that only
        tests reached, so knip in production mode reported them. Phase-18 changed a refusal
        message and left three golden tests on the old text. In phase 11 the stubs threw, so its
        acceptance tests failed for that reason and not for the one their criterion named. The
        remedy is to write an acceptance phase's stub with today's behaviour, reachable from
        production code.
      - The dev binary's `plans lint` gave 43 warnings on this plan, most of them inline code spans
        such as `your rights` that its new check took for commands.
      - The review found nine problems, all fixed in review: the `gh pr list` decoder refused gh's
        real owner object, `run-audit.sh` could empty the repository through a relative
        `AUDIT_OUT_DIR`, a backslash escape let a mention through, four commands wrote under the
        state root without the private modes, an audit check that crashed with exit 1 or 2 counted
        as clean, a multi-line value hid Vibe's `agent_paths`, a lock phax cannot verify was
        refused without the delete remedy, `unlock --json` still listed `expired`, and the
        upgrade note's `chmod` named the wrong path.
      - CI failed twice on the linear-time tests while the runner was loaded. They now time 50k
        and 400k calls in turns and allow a ratio of 24, with an 800 ms ceiling at 400k instead of
        spec §8's 100 ms at 200k.
      - `agent setup providers`, `schema upgrade` and `init` still write their config files into
        the phax home with default modes. The next write of run state tightens the root.
- [x] **`small-fixes-light`** — merged 2026-12-27 (#358; brief archived), straight to a plan with no
      spec: `plans lint` counts a code span as a command only when its first word is a program phax
      knows, `deno:check` passes, `phax run`, `resume` and `do` print a line while Claude Code
      retries, a resumed code review says it keeps its skill, the two missing tests, and the Vibe
      e2e at `medium`. The six phases passed with no stop. Left over:
      - The CI step for `deno:check` landed in #359, because the workflow is a protected file.
      - The other commands that call Claude (authoring, reviews, `adjust-plan`) still print nothing
        while it retries.
      - The real Vibe suite passed 13 of 15 cases. One failure was the suite's own: `isolateGit` moves
        `XDG_CONFIG_HOME`, so the session's `phax`, a mise shim, found no version. #360 gives the
        session this checkout's phax. The other is in Small follow-ups.
- [x] **`init-gate-commands`** — merged 2026-12-27 (#366; briefs archived), straight to a plan with no
      spec: `phax init` finds the package manager from the `packageManager` field, then the lock
      files, and else assumes npm and says so. It writes `npm run <script>` and `bun run <script>`,
      and an integration test runs every gate command it writes in an npm project. Left over:
      - Its gate failed once on a timing test unrelated to the change ("takes no more than about
        three times as long on a 2 MB Edit", `tests/integration/skillEditHookAllow.test.ts`), while
        another run's gate loaded the machine. It passed on resume.
- [x] **`customizable-authoring-skills`** — merged 2026-12-28 (#367; briefs archived; restore #368).
      Each authoring, review and decide skill splits into phax's contract and a default doctrine, and
      a project replaces the doctrine with `.phax/doctrine/<kind>.md`. **0.52.0 must be released
      before the next run in this repository**, because 0.51.0 reads the split skills as project
      copies and finds only the contract. Left over:
      - Three gates paused on exports that only tests used, which knip reported. The operator's
        session fixed each one and resumed.
      - The twelve review findings were fixed in one commit made by hand, without the finding
        trailers, and a rebase then lost it. It was recorded again, and it is found on main by patch
        id. `finding-fix-runs` (below) comes from that.
      - The compliance review notes that phase-08's acceptance tests stop at their first failing
        assertion, so their later assertions were never shown to fail before the code existed.
- [ ] **`brief-config-root`** — `docs/briefs/brief-config-root.md`: SEC-03. `phax brief` and
      `phax architecture` take their config only from the run's main checkout, and the acceptance
      test replays the audit's proof. Chosen on 2026-12-22 for the holidays; SEC-01 waits for
      January. Parked on 2026-12-27 (operator): the spec was revised with four corrections and
      waits for approval as a Draft; the draft plan predates them and must be revised before it runs.
- [x] **`next-steps-as-data`** — landed on 2026-12-29 in two runs (#370, #373; spec completed,
      briefs archived; the guards lifted by #372 and restored by #371 and #374). It ships in 0.53.0.
      Every refusal, and every answer of a command that suggests something, carries its next steps
      as data. The four documents `artifact-status`, `plan-overview`, `plan-lint` and `finding-list`
      carry them too. `phax --json-schema` lists the commands that suggest nothing. A test compares
      `tests/fixtures/nextSteps/coverage.json` with the code, state by state. How to read that file
      is in `docs/briefs/next-steps-coverage.md`, which stays because the file is still the oracle.
      Left over:
      - Two states get no step, because the coverage file has none for them: an Approved artifact
        that a migration leaves with open questions, and a plan that it leaves stale.
      - The first run skipped phase-04's acceptance step, because its frozen test compared the paths
        of two temporary repositories and could never pass. The corrected test passes.
- [x] **`run-profiles`** — landed on 2026-12-30 (#381, run `finishes`; spec completed, brief
      archived; the guard lifted by #377 and restored by #382). It waits for the next release.
      The project's settings stay the base for `phax run` and `phax do` alike. A named `finish` in
      phax.json overrides what follows a green gate (the two reviews, the push and the pull
      request), and it applies only when a call names it with `--finish`. The gate, the protected
      paths and the security mode stay out of it. `docs/finishes.md` is the page.
      The review's seven findings were fixed on the pull request. One of the fixes also repaired a
      bug the review had missed: a finish that turned the compliance review on never ran it when
      the project had it off, although the record said that it applied.
      Left over: an interactive `phax review-code <run>` writes no `code-review.json`, so phax does
      not count it as the code review that a finish left out.
- [ ] **`finding-fix-runs`** — spec `2612301632-finding-fix-runs`, in two plans. The first landed on
      2026-12-31 (#387, run `fix-runs-that-land`) and ships in 0.54.0: `phax do --fixes <run> <ids>`
      fixes findings of a run in review in a gated run of its own, lands on that run's branch and
      pull request, and records the fates. `docs/fixing-findings.md` is the page. The second plan
      adds `--test-first`, a failing test before the fix, and completes the spec.
      The review's twelve findings were fixed on the pull request. The run's own tests also showed
      that a lock file could be read before its holder had written it, for every run; #387 fixes it.
      Left over: `skillEditHookAllow.test.ts` compares two durations, and it failed once while other
      work loaded the machine.
- [ ] **`default-doctrine-review`** — `docs/briefs/default-doctrine-review.md` (2027-01-01), spec being
      authored, taken up first by the operator. The five default doctrines, corrected against phax's
      own history: the default model that two of them state differently, the size rules that
      December's specs and plans do not follow, and what no doctrine asks for yet, first what each
      input can be, since 39 of the 55 bugs that reviews found escaped that way. Texts only.
- [ ] **`schema-describes-format`** — `docs/briefs/schema-describes-format.md` (2027-01-01), spec being
      authored beside it. The JSON Schema becomes the only place that describes the shape of a spec or
      a plan, and the contract skills keep the rules that a schema cannot state. They still ask for a
      `version` key that the documents have refused since 0.32.0.
- [ ] **`agent-checks`** — `docs/briefs/agent-checks.md` (2026-12-31), small, next after them: a plan with no
      spec. On a private project, half of the agents' own checks were refused and 9 of 13 `phax do`
      runs failed their first gate, all on lint. phax warns when a gate step has no partial command, the
      prompt lists what the agent may run, and the run counts the refused commands. It takes the prompt's
      wording over from `test-suite-time`.
- [ ] **`inbox`** — spec `2612221352-inbox`, from wave C below. The code it reuses is on main. The
      spec is Approved, but it must be revised before its plan: it still offers a machine's
      `artifact decide`, which phax always refuses, and it names the next-steps spec at the path
      that spec had before it was archived.
- [ ] **`test-suite-time`** — `docs/briefs/test-suite-time.md` (2026-12-31), ready to
      measure, after `agent-checks`; its place against `inbox` is the operator's to choose. Tests take
      nearly 60% of a run's time, and 50 of the 1,038 test files hold 60% of the suite's. The brief
      also covers `pnpm test --changed`, which runs up to two thirds of the files here, and the
      phases where the agent runs the whole suite again and again.

- [ ] **phax adopts the `command-contract` package** — the package first takes the next steps from
      phax's copy, directly and without a brief, in its 0.3.0; its 0.2.0 has the control characters
      only. That waits until 0.53.0 has been used for about a week (operator, 2026-12-29), because
      what agents report may change the shape of a step. Then phax depends on the package and
      deletes `src/cli/commandLibrary/`; the package's brief `adopt-in-phax` lists what changes.

### Wave B — the proof that sells

What a client's code needs before phax runs on it: a gate no agent can weaken, debt accepted by a
recorded decision, safe publishing, a compliance file per release.

- [ ] **`protected-path-exceptions`** — `docs/briefs/protected-path-exceptions.md` (2026-11-12),
      spec to author: the operator lets one phase change a protected path, granted when the phase
      is resumed and recorded with it. Keep it consistent with `gate-tolerances` (landed,
      #297). A third case on
      2026-11-26: a phase that removes debt dead-ends on the lint and knip baselines (accepted more
      than the code has), and their prune is the operator's on a protected file; three PRs on
      `main` for `plan-gate-profile`, and again for `finding-fix-identity` (#274). The brief weighs
      a narrower answer for baselines.
      It would replace the lift and restore pull requests (`CLOSURE_SRC_PENDING`).
      Raised to the head of the wave on 2026-12-31: on a private project, one protected file cost a
      restart and six finished phases redone, 1 h 46.
- [ ] **`watched-paths`** — `docs/briefs/watched-paths.md` (2026-11-25), spec to author: the files
      that matter, declared in `phax.json`; every change a run makes to one is raised at review in a
      section of its own, planned or not. Touches the PR body and the review prompts; if the spec
      also wants the plan-lint probe, it shares it with `protected-path-exceptions`.
      Before selling (2026-12-07): an agent can weaken the gate without touching a protected
      file, through `package.json`'s scripts.
- [ ] **`phase-commit-body`** — `docs/briefs/phase-commit-body.md` (2026-12-17), spec to author:
      a phase's commit says what the phase did. The plan's body is a draft; the phase completes it
      before the gate and phax commits that text; the compliance review holds it to the handoff.
      Twice in a row a run's commits told the plan, two of them saying what had not happened,
      and a plan's rule asking otherwise could not change what phax commits.
- [ ] **`gate-tolerances-loosening`** — `docs/briefs/gate-tolerances-loosening.md`, spec to author
      on the operator's go. The tightening half landed (#297, 2026-12-04; ships in 0.45.0): gates
      only read, `beforeGate` global and per profile, protected writers with their own step
      commits, the config snapshot and `--reload-config`. The loosening: a plan's phase declares
      what a protected writer may accept, handed to its command through a command-line
      placeholder; phax still checks only which protected files changed. This repository's
      phax.json moved to the new shape in #299; piped writers landed in #301.
      Specced with `protected-path-exceptions` (2026-12-07), to decide one mechanism or two.
      Accepting a violation as debt, declared and recorded, is the debt ratchet of the
      debt-reduction offer, for holdline and steme alike.
- [ ] **Security phase 3, the rest** — to brief. SEC-11 (model text as plain text in PR bodies
      and comments) and SEC-21 (`phax report` previews and redacts), in `publishRun.ts`,
      `src/infra/github.ts` and `src/domain/publish/`. SEC-10, the adoption checks, landed with
      `security-small-fixes` (#352).
- [x] **Security phase 6, the small fixes** — landed 2026-12-24 as `security-small-fixes` (#352):
      SEC-12 (a lock is never stale while its pid lives, owner token checked before unlink),
      SEC-15 (the skill-edit hook fails closed), SEC-16 (private state files), SEC-17 (terminal
      escapes stripped), SEC-19 (the security toolkit fails closed) and SEC-24 (the ReDoS
      patterns). SEC-18, SEC-25 and report A L1, L4 and L5 are larger, so they stay in phase 6 of
      the Security roadmap.
- [ ] **A compliance file per release** — to brief. From the vision document (2026-12-07): the
      records of a release's runs gathered into one file an auditor reads (Cyber Resilience Act,
      DORA). Builds on `phax report` (SEC-21) and the release notes from specs.

### Wave C — delegation from an agent

An orchestrator calls phax and reads documents, not text.

- [ ] **`phase-graph`** — `docs/briefs/phase-graph.md`, spec to author. A plan's phases
      declare what they depend on; disjoint independent phases run at the same time, each
      gated in its own worktree. Shares its merge question with `batch-execution`.
      Raised to the head of the wave on 2026-12-31, with `machine-slots` right behind: in one 11-phase
      plan, phases 1 to 4 (38 minutes) and phases 5 and 6 (17 minutes) share no planned file.
- [ ] **`machine-slots`** — `docs/briefs/machine-slots.md`, spec to author. The steps phax runs
      itself (a phase's setup, its gate) take one of a bounded number of slots shared by every run
      of a state root; a step that finds none waits, says so, and its wait is recorded apart from
      its duration. Reads `gate-step-times`' data; matters more once `phase-graph` and
      `do-attempts` put several gates in flight inside one run.
- [ ] **`run-detach`** — `docs/briefs/run-detach.md`, spec to author. Start a run and get its
      id back at once, follow it as versioned events read from a log in the run folder, read
      its end as one outcome document.
- [ ] **`inbox`** — spec `2612221352-inbox`, to revise first (see wave A). One versioned document for the
      current project: everything that waits, on whom, with its next steps.
- [ ] **`do-attempts`** — `docs/briefs/do-attempts.md`, spec to author. A contract agreed
      first, then several attempts in parallel that may not touch it; the contract and the
      gates eliminate, declared measures rank.
- [ ] Later, not briefed: letting a run amend its own plan with a bounded, linted and recorded
      amendment, once `phase-graph` exists.

### Wave D — interface and memory

- [ ] **`knowledge-index`** — `docs/briefs/knowledge-index.md` (2026-11-04), spec to author. A
      local, rebuildable index (SQLite, FTS5) of what the repository and its runs hold,
      queried in versioned JSON.
      Decoupled from `project-doctrine` on 2026-12-07: its open questions do not block the
      index, which indexes doctrine entries once they exist. The vision document's "local
      SQLite index" and the base of a shared hosted index later.
- [ ] **`project-doctrine`** — `docs/specs/2611051057-project-doctrine.md`, Draft
      (2026-11-05), 10 open questions kept for the operator to think over (brief:
      `docs/briefs/project-doctrine.md`): phax's bundled base of engineering practice and the
      project's own doctrine of taste, a versioned document loaded by headless authoring and
      every decide mode.
- [ ] **`claude-code-mod`** — `docs/briefs/claude-code-mod.md` (2026-11-03), spec to author.
      The cockpit as a Claude Code mod: a pane and a band showing the repository's inbox,
      specs, plans and runs, read from phax's versioned JSON, writing nothing. It needs a
      coverage level (§9 Q1). Hardly touches `src/`, so it can share a wave; refresh the
      brief first (written against 0.31.0).
- [ ] **Augmented review** — to brief. From the vision document (2026-12-07): a run reviewed phase
      by phase in the order it was planned, deviations and findings shown up front, each file tied
      to the plan sentence that asked for it. Not `review-map` (the review session's attention,
      below in Later).

### Then

- [ ] **Security, the larger phases** — see §"Security roadmap": phase 1's rest (SEC-01 the
      implicit protected set, SEC-03 the brief's config root), phase 4's release split, and phase
      5's trust gate for repo-supplied security config (its confinement of gate and setup commands
      moved to `secure-mode-sandbox`, below). Two protected-path Small follow-ups go with
      SEC-01: `failedStep: "protected-paths"` missing from the records, and `plans lint` silent on a
      planned edit of a protected path. The submodule and Vibe `agent_paths` ones landed with
      `security-small-fixes`.
- [ ] **`secure-mode-sandbox`** — `docs/briefs/secure-mode-sandbox.md` (2026-11-25), a spike first, then the
      spec. In `secure` mode, gate steps and the shell commands Claude Code and Vibe start run under Anthropic's
      sandbox-runtime (`srt`: Seatbelt on macOS, bubblewrap on Linux), writing only the worktree, a temporary
      directory, the package caches and phax's state, never the repository's `.git`, and reading none of the
      agents' credentials. Agreed with the operator on 2026-11-24 (q-git-pointer) and chosen on 2026-11-25 over a
      VM, which would lose the agents' paid plans (the `isolated` mode below is postponed). The spike runs the whole
      `standard` gate under `srt` on macOS and a CI runner, and checks Claude Code's native sandbox in `claude -p`.
      Merges security phase 5's "gate and setup commands under the agent's confinement" and "allowed shell
      commands run unconfined on Claude Code and Vibe" (the `git diff --output` of #176's review).
      It also takes the main checkout from the run's state, not the invocation's directory (#265's
      review, F3 and F6, named as residuals in `docs/security.md`): `phax enter-phase` on another
      project's run builds an unrooted git layer, so its git calls in that phase worktree skip the
      `.git` check and the `-c` settings; and `config.repoRoot` comes from `git rev-parse
      --show-toplevel` in the current directory, so phax run from inside a phase worktree takes that
      worktree for the main checkout (only the phase guard, keyed on `.phax-context`, stops it). Root
      the layer at the run's recorded repository, or refuse a root whose git-dir is not its
      common-dir.
      Moved to Later by the operator on 2026-11-26 for lack of time, and back here on 2026-12-31, the spike
      at least: confined commands need no exact allowlist, so it is a speed item too (`agent-checks`).
- [ ] **`gate-every-red`, a gate runs every step and sends back every red** —
      `docs/briefs/gate-every-red.md` (2026-12-03), spec to author later. Today a gate stops at its
      first failing step and the fix turn sees that one. Fewer fix rounds against the time of steps
      already doomed and cascading reds; touches `gates.ts`, `fixLoop.ts` and the gate attribution
      record, and `beforeGate` steps follow it.
      Deprioritised 2026-12-07: steme reports all its conditions in one step; reopen when the
      records show what the extra fix rounds cost.
- [ ] **`approval-baseline-identity`** — `docs/briefs/approval-baseline-identity.md` (2026-11-22),
      spec to author. Plan staleness survives a rewritten approval baseline; the follow-up of
      `finding-fix-identity`'s `q-phase-commits` (landed, #275).
      Deprioritised 2026-12-07: an approval is a commit on `main`, which rebase merges do not
      rewrite; the risk is mostly a linked code repository.
- [ ] **`deferred-finding-files`** — `docs/briefs/deferred-finding-files.md`, spec to author.
      `phax finding defer` writes and commits one JSON file per deferral into a configured
      directory. Shares `finding.ts` and `findingList` with `finding-fix-identity` (landed, #275).
      Deprioritised 2026-12-07: needed once a client keeps process and code in two repositories.
- [ ] **`batch-execution-disjoint-plans`** — `docs/specs/2608091526-batch-execution-disjoint-plans.md`
      (Approved, parked). Not needed to speed the queue now: the waves above, checked by
      `phax plans overlap`, are its manual form.
- [ ] **Before 1.0**: the CLI contract freeze and the persisted-format stability promise (see
      "Road to 1.0.0").

### Waiting on the operator

Decisions that turn the rest into mechanical work an agent can run:

- [ ] **A path between `phax do` and a full plan**, for one task over many files — to discuss, no brief.
      `phax do` stops at 8 files by default, and a spec and a plan take about 20 minutes of agent time,
      while direct changes of 60 to 150 files needed neither. Try a higher `do.maxFiles` first.
- [ ] **knip** — the 339 entries used only by tests, scripts or the site, folder by folder (remove
      with their tests, or keep with a reason): `src/domain` 125, `src/cli` 71, `src/app` 62,
      `src/schemas` 52, `src/infra` 19, `packages/schemas` 7, `src/ports` 3. No spec; the
      clean-up PRs follow, never in one PR with oxlint's (`docs/briefs/knip-production.md`).
- [ ] **lint** — the 41 brand conversions such as `as RunId`: a non-validating constructor or a
      decode. Then the rest of `src/`'s 76 occurrences, the `src/` files shared with knip's
      baseline, then the tests (`docs/briefs/lint-baseline.md`; the baseline is protected and only
      shrinks).
- [ ] **`single-provider`** — `docs/briefs/single-provider.md` (2026-11-24), spec to author,
      after `catalog-refresh`. All of phax's jobs on one provider by configuration, each honouring
      it or refusing by name (interactive decide, extraction, Vibe sessions, cost for Vibe, the
      planner's doctrine per provider); task floors weighed against records.
- [ ] **`approve` and a `code` key in `phax.local.json`** and **release notes that hide a run's
      user-facing fixes** — see Small follow-ups; each needs its rule first.
- [ ] **An opt-out for the user layer** — to brief. Project-only sources also drop the operator's
      own `permissions.deny` rules and hooks, so in unsafe mode nothing else blocks what they
      blocked; and a Bedrock, Vertex or gateway setup in user settings switches silently to another
      credential when one is available. Both are documented in `docs/security.md` (accepted by the
      operator 2026-11-06). The follow-up weighs a recorded opt-out (`loaded`) and detecting the
      account switch.

### Later

- [ ] **`run-start-and-base`** — `docs/briefs/run-start-and-base.md` (2026-11-20); spec
      `2612211423-run-start-and-base` drafted 2026-12-21 and left in Draft. Postponed by the
      operator on 2026-12-21: a run already starts from the checked-out branch, the stacked case
      was seen once, and `publish.baseBranch` in `phax.local.json` covers the pull request's target
      meanwhile. The draft's four questions (whose config governs with `--from`, an unpushed
      target, a moved base, the default target) wait for the need to come back.
- [ ] **Marketing site (`phax.run`)** — postponed 2026-12-09 (operator). The run of spec
      `marketing-site` reached review (#309) and was closed unmerged: a marketing site is built by
      iterating together, not through a plan, probably in a private repository, and only once what
      it sells has shipped (wave A, `phax-do`). The abandoned spec
      (`docs/specs/archive/2612071619-marketing-site.md`) keeps the positioning decisions: two names
      ("backbone of your software factory" for a person, "verified delegation" for whoever
      delegates), "verified" never "proven", three readers, "Work with us" with `hey@phax.run`.
      The run's commits stay reachable as `refs/pull/309/head` (the golden-path diagram on the
      home, the `/compare` redirect check). Until then the README, `package.json` and `phax --help`
      keep today's pitch.
- [ ] **`review-map`** — `docs/briefs/review-map.md` (2026-10-23), spec to author. phax computes,
      without a model, where review attention belongs and gives it to the review session.
      Deprioritised 2026-11-10 (operator): wait until steme is well advanced.
- [ ] **`node-runtime`** — `docs/briefs/node-runtime.md` (2026-11-12): the binary stays on Deno for
      now; not urgent (operator, 2026-11-19).
- [ ] **`roadmap-items`** — `docs/briefs/roadmap-items.md`, spec to author. A brief becomes an
      artifact with a status and a rank; the ordered briefs are the roadmap. This file's queue
      moves into it. Not a priority (operator, 2026-11-22).
- [ ] **A wall-clock limit on a gate step** — to brief. Split out of `bounded-test-spawns`
      (q-gate-bound, 2026-11-20): a cap per step in `gateProfiles`; its default comes from
      `gate-step-times`' data. Moved to Later by the operator on 2026-11-22.
- [ ] **`freehand-harness`** — `docs/briefs/freehand-harness.md` (2026-12-07), an experiment first, then the
      spec. The harness an agent works in becomes a choice beside the model: the provider's CLI by default, or
      Freehand, a minimal harness (one bash tool, a ~200-word prompt), for frontier models only (Claude, Codex).
      The experiment replays phases already run, through the same gate, with each harness; the spec follows only
      if the numbers say so. Freehand has no sandbox: it runs under `srt`, so it comes after `secure-mode-sandbox`.
- [ ] The other Small follow-ups below, in batches.

## Security roadmap (from the 2026-11-23 audits)

Two full audits of main at `e5c39afa` landed their reports on 2026-11-23:
`docs/security/reports/2026-11-23-mistral-large-4-0-high-security-report.md`,
`docs/security/reports/2026-11-23-opus-high-5.5-security-report.md`, and the cross-validation
with the consolidated findings and the full roadmap:
`docs/security/reports/2026-11-23-mistral-large-4-0-high-cross-validation.md`.
Headline theme: single-turn confinement is well built; the weak points are agent-written files
that phax or a provider later trusts (`.claude/**` settings and hooks, tracked git hooks, the
worktree `.git` pointer, a `.phax-context` symlink, the review skill, `phax brief`'s config
discovery), skeleton records that still publish transcripts, and a resume that re-reads the
security mode from the current config. The phases, as the cross-validation orders them; the queue
above places their slices. This section is managed from the roadmap session since 2026-11-27.

Landed so far: SEC-26, SEC-28, SEC-29 (`launcher-release-fixes`, #261, #262); SEC-02, SEC-06/07,
SEC-08, SEC-09 and SEC-23 (`security-high-fixes`, #265); SEC-30 (`small-fixes-wave-2`, #277);
SEC-04, SEC-05 and SEC-36 (`run-state-truth`, #307); SEC-10, SEC-12, SEC-15, SEC-16, SEC-17,
SEC-19 and SEC-24 (`security-small-fixes`, #352).

A third review, a static one of main at `a7271e26` by Mistral Nano 5 (2026-12-21, 34 findings, its
report kept outside the repository), was triaged against `7c6c59b7` on 2026-12-22. It found nothing
of High severity that the roadmap did not already name: its two High in-model escapes are SEC-01
(waits for January) and SEC-03 (queued for the holidays as `brief-config-root`). Findings 1 to 3
and 8 to 10 are report A's H1, which phase 5 owns, and its finding 8 adds project `allowRead` to
that phase. Findings 20 and 21, a case variant of a skill path, were refuted. The new or widened
findings went into `security-small-fixes`: SEC-10, `finding post`'s unrooted git layer, relative
`mcp.allow` paths, `withoutMentions` next to a backtick, the routing filter, and extra sites for
SEC-16, SEC-17, SEC-19 and SEC-24. Finding 6 is SEC-21, which still needs the operator's choice
between posting to GitHub with redaction and a preview, and writing a local file only. Finding 19
is SEC-31.

- **Phase 1 — stop trusting agent-written files.** Implicit protected set (`.claude/**`,
  `CLAUDE.md`, `.codex/**`, `.vibe/**`, `.agents/**`, `.mcp.json`, `**/phax*.json`, the hooks
  directory, the `.git` pointer); hardened worktree git (explicit `GIT_DIR`/`GIT_WORK_TREE`,
  `core.fsmonitor=false`, `--no-verify` commits); `lstat` `.phax-context` and refuse symlinks;
  review skill and brief config read from the base commit or the main root (`PHAX_MAIN_ROOT`),
  never the phase worktree. (SEC-01, SEC-03, SEC-06, SEC-07, SEC-08, SEC-09.) The quick slice
  landed (#265): every worktree git call runs with `core.fsmonitor=false` and
  `core.hooksPath=/dev/null` behind a checked `.git` pointer, commits skip hooks, `.phax-context`
  is a real directory phax owns, and the review skill comes from a copy the agent could not
  write. Left: SEC-01 (the implicit protected set, with `phax.local.json`; once it is
  protected, a phase session's `PHAX_HOME=<planted dir> phax brief` is the remaining route to a
  config the session wrote, so SEC-01 closes PHAX_HOME inside phase worktrees too), SEC-03 (the brief's
  config root), explicit `GIT_DIR`/`GIT_WORK_TREE`, and the residual #265 names: config planted in
  the common `.git/config` by gate code, closed only by an OS sandbox (wave 2's "allowed shell
  commands run unconfined"). Also SEC-01 (the Codex probe's finding 4, codex-cli 0.172.0,
  2026-12-08): a worktree's `.codex/config.toml` loads under a trusted main repository whenever
  the user config loads, that is under `mcp.mode: "provider-default"`.
  Also (an outside reader's comment of 2026-12-11, reckoned 2026-12-15): the `package.json`
  scripts a gate step runs are agent-writable and unprotected. `pnpm typecheck`, `test:type`,
  `format:check`, `test`, `audit:architecture`, `build` and the other `pnpm <script>` steps run
  whatever the script says, so a phase that rewrites `"audit:architecture"` to `"true"` passes
  that step without running the guards. Lint and knip are not exposed: since 2026-12-09 their
  steps call `pnpm exec oxlint` and `pnpm exec knip` directly. Protecting all of `package.json`
  would fight `pnpm add`, which phases may run. Fix: the commit check refuses a phase whose
  change edits a `package.json` script named by a step of the run's gate profile (or its
  before-gate steps), compared with the phase's start, and follows what each script calls
  (`pnpm <script>` inside it) at least one level deep. It reads the list from the run's config
  snapshot, like the protected list, so the phase cannot approve its own edit.
- **Phase 2 — run state tells the truth.** Persist the effective security mode in
  `run-status.json` and rebuild it on resume (warn on drift, unsafe banner on resume too); enforce
  or honestly mark Codex MCP (`-c mcp_servers={}` or `mcp-unenforced`); record enforcement
  assumptions in `security.json`. (SEC-04, SEC-05, SEC-36.) Landed (#307): Codex enforced with
  `--ignore-user-config` (the probe refuted `-c mcp_servers={}`). Its residual, sealed Codex
  completions without the MCP mode, landed with `security-small-fixes` (#352).
- **Phase 3 — records privacy and publish hardening.** Record allowlist with transcript-class
  files; PR adoption checks owner and head SHA; model text rendered as plain text in PR bodies and
  comments; `phax report` previews and redacts. (SEC-02, SEC-10, SEC-11, SEC-21.) SEC-02 landed
  (#265) and SEC-10 landed (#352); SEC-11 and SEC-21 are in wave 3.
- **Phase 4 — supply chain and release pipeline.** The npm package embeds the binary digests and
  the launcher re-verifies the cache on every run (`mkdtemp`, bounded redirects, timeouts,
  immutable releases); release split into a read-only build job and a minimal attest/publish job,
  protected environment for deploys, tag ruleset and ancestry check. (SEC-13, SEC-14, SEC-26,
  SEC-27, SEC-28, SEC-29.) SEC-26, SEC-28 and SEC-29 landed (#261, #262); SEC-13, SEC-14 and
  SEC-27, the release split, later.
- **Phase 5 — trust gate for repo-supplied security config.** Per-repo confirmation for
  project-layer `security` keys; project `allowWrite` and `allowRead` scoped inside the repo root; no project
  downgrade of `security.profile`; `mcp.allow` from operator-owned paths only; gate and setup
  commands under the agent's confinement where possible. (Report A H1; SEC-20.) Next in
  line: `e2e-phax-home` landed (#279).
- **Phase 6 — lock, hygiene, audit toolkit.** A lock is never stale while its pid lives, owner
  token checked before unlink; the skill-edit hook fails closed on `tool_input.file_path`; strip
  terminal escape sequences; fix the ReDoS and unbounded buffering; `0600` state files; fix the
  security toolkit's fail-opens so CI can be trusted; route the four direct `child_process` uses
  behind ports. (SEC-12, SEC-15 to SEC-19, SEC-24, SEC-25; report A L1, L4, L5.) SEC-12,
  SEC-15, SEC-16, SEC-17, SEC-19 and SEC-24 landed (#352). SEC-18, SEC-25, L1, L4 and L5 are
  left, and the security audit still lists the four direct `child_process` imports.

## Model policy tracking

Since `planning-skill-defaults`, phases default to `claude-sonnet-5-5` at `medium`, where they used
to default to `claude-opus-5-5`. One row per run, to judge whether the policy holds. Classify each
review defect by origin:
- **plan** — the plan prescribed it, or a planning arbitration accepted it;
- **execution** — the phase agent got it wrong against a correct plan.

A rise in execution defects on default phases is the signal to tighten the policy.

| Date | Run (PR) | Phases (model / effort) | Phase cost | Review defects (plan / execution) | Notes |
| --- | --- | --- | --- | --- | --- |
| 2026-10-20 | `architecture-provider` (#148) | 2 × sonnet-5-5 / medium | $2.66 | 2 / 3 | The plan accepted an unsandboxed grant to a session that could edit `phax.local.json`, and it dictated two wrong lines of the docs page. Execution missed three tests and a/an, and wrote a test that held only until the release cut. For scale, recent all-Opus runs of 2–3 phases cost $11–13. |
| 2026-10-20 | `architecture-report-parts` (#150) | 1 × sonnet-5-5 / medium | $0.96 | 1 / 2 | The plan's glob rules missed backticks and control characters, which break the rendered code span. Execution wrote a duplicate-id test that could not fail and left one stale docs line. |
| 2026-10-21 | `phase-shape` (#151) | 3 × sonnet-5-5 / medium, 1 × opus-5-5 / medium (with a reason) | $16.95 ($4.35 of it lost to a rate-limit pause) | 2 / 3 | The plan promised a refused resume leaves the run unchanged, which it does not, and its header grammar let `*Mode:*`, `__Mode:__` and blockquoted lines read as headless. Execution previewed a resume it would refuse, ignored a `**Model reason:**` line set off by a blank line, and split oracle files on commas inside code spans. |
| 2026-10-21 | `assignment-bounds` (#152) | 1 × opus-5-5 / high (with a reason), 1 × sonnet-5-5 / medium | $11.27 | 1 / 3 | The plan had `phax validate` print its success line before checking the bounds. Execution on the Opus phase left `phax plans lint` exiting 1 on an invalid config and wrote a glob matcher that backtracks exponentially; on the Sonnet phase it left the headless skill tying a null reason to the default. |
| 2026-10-21 | `oracle-phases` plan 1 (#154) | 3 × sonnet-5-5 / medium, 1 × opus-5-5 / medium (with a reason) | $14.85 | 2 / 5 | The plan promised a reset-the-pair recovery that `reset-phase` cannot do (now `phax resume --skip-oracle`, its own plan), and missed an oracle phase skipped for no changes. Execution told the agent to run the ungranted oracles provider, gave two frozen modules a wrong release range, documented lint as exiting 11, left phax-decide-plan's P3 unconditioned on a provider, and missed four §8 tests. |
| 2026-10-21 | `oracle-phases` plan 2, skip-oracle (#155) | 2 × sonnet-5-5 / medium | $2.88 ($0.97 of it before a usage-limit pause) | 0 / 1 | Execution named the `--skip-oracle` recovery in the reset refusal even when the discharge was already past its gate, where a resume would skip another phase's oracle step. |
| 2026-10-22 | `oracle-phases` plan 3, Vitest oracles example (#156) | 1 × sonnet-5-5 / high | $1.69 ($1.43 for the phase) | 2 / 3 | The plan let a marked test that never runs (`test.fails.skip`, `describe.skip`, no test function) pass both verdicts, against the spec's "no skip or todo takes a marker's place", and dropped a tagged template's raw text. Execution read `1e999` as `null`, gave a file named twice duplicate finding ids, and left the README's request stamp stale. |
| 2026-10-22 | `interactive-phases` plan 1, declared stop (#157) | 2 × sonnet-5-5 / medium, 2 × sonnet-5-5 / high, 4 × opus-5-5 / high (with a reason) | $58.92 ($12.38 of it before the first of two usage-limit pauses) | 9 / 6 | The plan kept a refused closing turn's edits in the worktree, so the next close committed them as the person's; let a resume failure after the stop was parked fail the run with the stop stranded; took HEAD at the first close as the base, so a person's commit passed as unchanged; dropped edits made after a half-finished close; gave the turn prompts no `$schema` URL (a real first turn invented one and needed a corrective resume); left `reset-phase` without the run lock and its preview blind to the person's handoff file; tracked a closing turn with an unversioned marker file; and asked for no effect telemetry. Execution let a test read the real `~/.phax`, copied a refused turn's binary files through text, saved an interrupted close as `awaiting_review` with no stop, defaulted a missing `stop` to `declared`, numbered a fallback closing session apart from its record, and documented `enter-phase` as printing the fresh-start command it runs. |
| 2026-10-23 | `interactive-phases` plan 2, the hold (#158) | 3 × sonnet-5-5 / medium, 2 × sonnet-5-5 / high, 3 × opus-5-5 / high (with a reason) | $43.89 ($26.91 of it before a usage-limit pause) | 3 / 8 | The plan left a held phase interrupted in its handoff turn re-running the phase in a loop, said nothing of a record write refused at closing, and gave `--skip-oracle` at a stop outside any pair the wrong refusal. Execution let a failed read on re-entry fail the run, let `holdCli.test.ts` read the real `~/.phax`, skipped two planned tests, left pulled briefs open at the hold point, published the `stop` schema without `additionalProperties: false`, named no recovery in the `reset-phase` refusal on the oracle commit, read the hold with `readFileSync` around the port, and told the person to commit held corrections. The review also found that the Claude Code, Codex and Vibe adapters resolved a turn before its stream was flushed, so the cost ledger could miss a turn's usage under load; fixed on #158. |
| 2026-10-24 | `interactive-phases` plan 3, stop records, transcripts and the run list (#161) | 4 × sonnet-5-5 / medium, 3 × sonnet-5-5 / high, 2 × opus-5-5 / high (with a reason) | $34.35 ($23.41 of it before a usage-limit pause) | 2 / 4 | The plan contradicted itself twice: on a shared test setup file for the provider store variables, and on whether the Vibe finder falls back to every `session_*` folder (the code followed the phase, the docs the arbitration). Execution built a transcript path from a session id it had not checked, left a held stop whose session recorded no builder usage stuck on resume even with records off, let most close suites read the machine's git config, and read the closer from `user.*` ahead of git's `author.*`. The usage limit hit inside phase-04's handoff generation, and resume went on without it (now in Small follow-ups); the operator rebuilt that handoff before the review handoff would run. |
| 2026-10-24 | `surface-summary` (#162) | 3 × sonnet-5-5 / medium | $6.24 ($1.15 of it before a usage-limit pause) | 1 / 2 | The plan dictated a one-line pattern that refused only `\n` and `\r`, so U+0085, U+2028 and U+2029 passed and would break a release-notes bullet. Execution's README left `decide` out of the commands refused before migration, limited the lift to 0.25.0 and 0.17.0 sidecars and said nothing of run completion refusing a placeholder; two code comments went stale. All three phases passed their gate first try. |
| 2026-10-25 | `small-fixes-0-27` (#163) | 1 × sonnet-5-5 / high, 1 × sonnet-5-5 / medium, 2 × opus-5-5 / medium (with a reason) | $14.62 | 3 / 5 | The plan dictated a worktree remedy (`git worktree add`) that fails on a deleted but still registered worktree, let a hand-written handoff leave its phase `committed` with no record and no cleanup, and owed a handoff to a phase an older phax had resumed past, which would have re-run finished phases. Execution described a skipped previous phase as committed with its handoff missing, left the test guard blind in `afterAll` and to a symlinked `~/.phax`, let the final count fail a finished run, linked permalinks for an unpushed branch, and called `existsSync` in `app/`. The plan review caught a guard that would have failed every test inside a phax worktree before approval. |
| 2026-10-25 | `test-strategy` (#164) | 2 × opus-5-5 / medium (with a reason), 3 × sonnet-5-5 / medium, 1 × sonnet-5-5 / high, with one oracle pair | $35.30 ($29.25 of it the two Opus phases) | 3 / 5 | The plan gave headless plan authoring the spec's Markdown only, so no headless plan could name a criterion id; joined `source-spec` onto the repository with no guard, so lint and the overview could read files outside it; and claimed a lossless round trip that an oracle starting with `— ` broke. Execution read undecodable frontmatter as none, repeated a phase per line in the coverage block, left the overview's invalid-artifact line without the path, kept the bullet in a U+2028 departure message, and left four overview outputs undocumented. The plan review caught nine defects before approval, among them a missing `plans status` refusal and source item numbering. The oracle pair (phase-03 to phase-04) discharged cleanly: eleven `it.fails` markers removed, no assertion edited. |
| 2026-10-26 | `artifact-decide-verdicts` (#165) | 4 × sonnet-5-5 / medium, 2 × sonnet-5-5 / high, with one oracle pair | $15.82 ($14.72 for the phases) | 3 / 5 | The plan bound a verdict that returns to the recommendation after a departure to `revised: []` and an unchanged body, so a correct revert was refused and a lazy one committed a verdict contradicting the body (now: the restoring verdict owes what the departure did); let routing send the writer to Mistral Vibe, whose adapter ignores `readOnly` (now refused); and copied the spec's approve hint without `--by operator`. Execution let an empty hand rationale become an empty `why` refused only after two sessions, named a side effect instead of the added option, gave a bad `--by` the approve parser's remedy, left `--verdicts -` blocking on a terminal, and drifted the documented commit subject. The oracle pair (phase-02 to phase-03) discharged cleanly with 45 oracles. CI then timed out a cold `tsx` spawn at 5s; raised to 30s. |
| 2026-10-26 | `release-notes` (#166, no spec) | 3 × sonnet-5-5 / medium, 1 × sonnet-5-5 / high, with one oracle pair | $6.08 | 3 / 5 | The plan resolved an archived plan's relative links from `docs/plans/archive/`, where they were written at `docs/plans/` (the oracle had it right: the run stopped at phase-02's gate and the operator fixed the implementation, no assertion edited), had the placeholder refusal name the spec's `.md` instead of its sidecar, and left a spec's lede, guiding rule and summaries with raw relative links. Execution let the notes script ignore unknown arguments, read `--github-body` from the repository root, wrote a site test that could not fail, let two tests read the global git config, and documented two placements loosely. The plan review caught a link rule that would have broken the site build after the tag push, and the GitHub body cap (now a short body linking to the site). The compliance review's "main's lint was red" was Deno relinking oxlint (follow-up below). |
| 2026-10-27 | `release-notes-layout` (#167, no spec) | 2 × sonnet-5-5 / medium | $2.51 | 1 / 2 | The plan let a surface summary that opens with a Markdown block marker (`1. `, `- `, `> `, a fence) split its bullet; the builder now escapes it. Execution let the GitHub short body silently drop a What's new item that does not open with a paragraph (now refused, naming the line) and pinned the site's `Before` fold only at one nesting level. In review the operator moved Highlights to lead with the guiding rule, then the lede. The examples read poorly because the specs' surface `before`/`after` were written for implementers: the 0.28.0 spec sidecars were rewritten for readers on main (58384a91) and the `phax-spec` skill now says so (7626d179). phase-02's `releaseCut.test.ts` failure was a background suite racing the agent's own write of `docs/releases/0.28.0.md`. |
| 2026-10-27 | `headless-code-review` plan 1, review records (#168) | 2 × sonnet-5-5 / medium | $4.20 (one $0.20 fix attempt) | 2 / 5 | The plan read the review's records target from the project the command runs in, so `phax review-compliance <ns>.<run>` from another project committed that run's review to the wrong records branch and could push it to the wrong remote (now: the run's own project, read from its main checkout); and it left the help saying "non-mutating". Execution let a by-hand rerun commit the previous invocation's `compliance-review.json`, gave a missing dedicated clone `spawn git ENOENT` instead of `deferred-destination`, hard-coded `<run>` in the retry command, embedded git's raw multi-line stderr, and printed nothing on success. The plan review caught a test judging "beside the phase records" on one tree (each records commit holds only its own files) and seven exhaustive format registries left optional. |
| 2026-10-28 | `headless-code-review` plan 2, the headless code review (#169) | 5 × sonnet-5-5 / medium, with one oracle pair | $7.24 ($6.57 for the phases, one $0.07 fix attempt) | 2 / 5 | The plan ran the headless review under the compliance review's posture, answering through a `.phax-context/code-review.json` file: it could edit tracked files and could not run the git its prompt promised (now read-only like headless authoring, answering in its final message, with a worktree snapshot that puts back any change and refuses the answer); and it left `review.code.enabled` out of the config merge, so an overlay dropped it and the review silently never ran. Execution committed a stray `codeReviewSkillIds.test.ts-E` (macOS `sed -i -E`), could leave `code-review.json` and its session file out of step, told every provider to resume through `phax review-code` with a `<session-id>` placeholder, let `@scope` tokens in model text mention GitHub users on the PR, and named only the first allowed id in a refusal. phase-05's second gate attempt was the `releaseCut.test.ts` `afterAll` timeout. |
| 2026-10-28 | `mistral-vibe-3` (#170) | 2 × sonnet-5-5 / high (with a reason), 1 × opus-5-5 / medium (with a reason), 2 × sonnet-5-5 / medium; first run with the headless code review on | $16.37 ($12.26 for the phases, $0.79 in fix attempts, $2.59 for the code review) | 5 / 3 | The plan passed every writable root as `--add-dir`, which Vibe trusts as a project and whose `.vibe/` hooks and agents it loads, so a phase agent could plant config a later session would run (now: no `--add-dir` in read-only sessions, writes to `.vibe/` and `.agents/` denied, a root holding one refused). It relied on `VIBE_*` variables that a person's `accept-edits` profile outranks (now refused before spawning, and every confined turn's effective config is checked from its export). It recorded a Vibe phase's usage from its first turn only, gave read-only sessions without commands no `VIBE_TOOLS`, and left MCP and connectors on. Execution wrote a real e2e whose assertions the prompt in the stream satisfied, read a stale `export.json`, and pointed three refusals at a missing `agent-error.log`. The real e2e then found the Mistral API serves only `none`/`high` reasoning, so the catalog keeps two levels. The headless code review: 7 findings, 6 confirmed and 1 partly; it missed both security bugs and MCP, which the PR review found by reading Vibe's source. phase-05 burned two gate attempts on load timeouts (`releaseCut`, `plansEstimateCommand`) and one on `knip`. |
| 2026-10-28 | `provider-failures` (#172) | 2 × opus-5-5 / medium (with a reason), 2 × sonnet-5-5 / high (with a reason), 4 × sonnet-5-5 / medium, with one oracle pair; the headless code review on | $24.48 ($19.14 for the phases, $6.51 of it phase-03 alone; $1.05 in fix attempts, $3.29 for the code review) | 5 / 4 | The plan's oracle used an invented Claude limit wording (`Claude AI usage limit reached\|<epoch>`), so the real one ("You've hit your session limit · resets …") read as `provider-error`: exit 5 and a failed, unresumable run, where main paused it (exit 8). It named only part of Claude Code's connection wordings, read `api_retry.error` as a message when it is a category, and let an early retry the session recovered from outrank stderr. The spec's retry hint, `phax resume <run>`, only previews without `--yes`. Nothing archived `agent-error.log` and its transcript when the next session in the same folder overwrote the transcript. Execution left a closing turn's network failure without its failure block, stop-turn telemetry on the old error type, a blank Codex answer accepted, and docs that claimed a host in the message. The headless code review: 6 findings, 4 confirmed and 2 partly; it missed the three Claude format defects, which the PR review found in the `claude` binary's strings and the real-provider e2e confirmed. The e2e also found that Codex 0.165 never ends a session on network loss. phase-03 burned its gate on lint and two load timeouts (`completions`, `releaseCut`) and paused once on a usage limit. |
| 2026-10-29 | `protected-paths` (#174) | 1 × opus-5-5 / medium, 5 × sonnet-5-5 / high, 2 × sonnet-5-5 / medium, with one oracle pair; the headless code review on | $20.79 ($16.21 for the phases, $4.13 of it phase-07; $0.40 in fix attempts, $3.28 for the code review) | 6 / 3 | The spec and plan left the check blind to what git does not descend into: a symlink to a directory or a nested repository hid the protected files below it, and the commit landed them (now failed closed, except an ignored symlink whose target is inside the worktree, which pnpm's `node_modules` needs). They let `git replace` on the base hide a change, read the base from status.json after the agent's turn, accepted a literal entry naming a directory (enforced by Claude, by nothing else), never named the base commit in the remedy, did not warn that `**/` matches ignored files setup and gate commands create, and named the wrong reconciliation file for a held stop. Execution listed ignored files against the real index and diffed against a temp one, so a force-staged ignored protected file escaped the check; replaced a failed step's own next steps with the protected ones; and started one `hash-object` per protected file. The headless code review: 6 findings, 5 confirmed and 1 partly; the PR review reproduced them and found the three link, replace and directory gaps with real git. The real e2e and two Haiku runs ($0.15) passed before and after the fixes. A clean filter added to git config and an edited base at resume stay documented, not closed. |
| 2026-10-30 | `structured-output` plan 1, strict answers and native structured output (#175) | 1 × opus-5-5 / medium (with a reason), 4 × sonnet-5-5 / high, 3 × sonnet-5-5 / medium, with one oracle pair; the headless code review on | $31.93 ($27.18 for the phases, $11.23 of it phase-04, which was cut once by the usage limit and once by the laptop shutting down; $0.44 in fix attempts, $3.36 for the code review) | 2 / 4 | Before the run, $0.30 of direct CLI probes overturned two plan assumptions: Claude Code's `--json-schema` enforces `minItems` above 1, numeric bounds and `minLength` itself (the Claude API's limits do not apply), and it refuses any property key outside `^[a-zA-Z0-9_.-]{1,64}$`, so every answer's `$schema` (the spec was amended: Claude gets the schema without it, phax re-stamps). After the run, the spec's and plan's rule that a blank Claude success is a provider-error applied to every Claude session, so a phase, fix or handoff turn ending with `result: ""` would fail or pause the run (this run's own phase-05 fix transcript holds one); the plan's e2e resumed only same-schema sessions, while decide's handback and the closing turn resume sessions started without one. Execution wrote two wrong doc lines (upgrading, README), left decide-handback and closing-turn out of the every-call table with one tautological test, and the saved `prompt.md` omits the line the Claude adapter appends. The headless code review: 5 findings, all confirmed; it found the blank-result regression. The real e2e passed 18 then 20 with the cross-schema chains, Codex 5 plus the three remaining formats by hand. First run under the no-agent-plan-review rule, though this plan was still reviewed as a format migration. |
| 2026-10-30 | `structured-output` plan 2, structured compliance review (#176) | 3 × sonnet-5-5 / medium, 2 × sonnet-5-5 / high, with one oracle pair; the headless code review on; plan authored at opus-5-5 / medium, not reviewed by an agent | $10.72 ($8.05 for the phases, paused once on the usage limit and resumed by a scheduled `caffeinate`; no fix attempt; $2.12 for the code review) | 1 / 2 | The spec's ac-cr-readonly promised "no other shell" on every provider, which Codex's read-only sandbox does not give (any reading command runs; probed: `ls`, `cat`, `node --version`), and its §10 said the review handoff embeds compliance-review.md, dead code since the short PR body. Execution's docs claimed git-only everywhere and the failure line did not say the earlier review is kept; a failed undo of the json was ignored. The PR review reproduced that `git diff --output=<path>` under `Bash(git diff:*)` writes a file with no denial: on Claude Code and Vibe an allowed command runs unconfined (only Codex has an OS sandbox), which predates this PR and is queued as a security follow-up. The headless code review: 4 findings, 2 confirmed, 1 deliberate, 1 refuted. The real e2e passed 22 Claude and 6 Codex, and a real compliance review on Haiku cost $0.004. The spec is completed. |
| 2026-11-01 | `acceptance-tests` plan 1, acceptance formats (#177) | 3 × sonnet-5-5 / high, 1 × sonnet-5-5 / medium, 1 × opus-5-5 / medium (with a reason), with one acceptance pair; the headless code review on; plan authored at opus-5-5 / medium, not reviewed by an agent | $32.02 ($28.41 for the phases, $10.16 of it the Opus phase-04; one $0.17 fix attempt; $2.49 for the code review) | 2 / 2 | The plan reserved the criterion `acceptance` but lifted older test lines unchanged, so a 0.28.0 or 0.32.0 plan holding that criterion (valid then) crashed `migrate-documents` with an unhandled ParseError and the package produced invalid latest values; the pre-0.33.0 grammar also read a trailing `acceptance` as the loop. The plan also accepted cutting the example-provider test from phax's serializer until plan 4, so only the release order now guards the bundled `examples/vitest-oracles`, which reads `oracle-request` only. Execution made the frozen-renderer test read the plan from `docs/plans/`, which the run's own completion commit archives: every phase gate was green and CI on the PR was red, because no gate runs on the tree after the archival commit. Execution's upgrading entry said migrate-documents restamps spec sidecars. The headless code review: 2 findings, both confirmed; the PR review found the CI break and the reserved-criterion crash. The real e2e passed (held and declared stops, 22 Claude, 6 Codex, headless authoring). |
| 2026-11-02 | `acceptance-tests` plan 2, acceptance lint and config (#178) | 1 × sonnet-5-5 / high, 1 × sonnet-5-5 / medium, 1 × opus-5-5 / medium, with one acceptance pair; the headless code review on; plan authored at opus-5-5 / medium, not reviewed by an agent | $12.53 ($8.80 for the phases, $5.57 of it the Opus phase-03; $3.20 for the code review) | 2 / 2 | The plan followed the spec's lint sketch, which sized the check column for `acceptance` and missed that `interactive` is wider, so the column is one space wider than §6 shows; and it did not say what lint reports on a half-rewritten plan (old header lines beside the new loop, or the reverse), where the `tests` check added a row pointing at the wrong fix. Execution left the `phax run` help describing the `oracle-request` fields phax no longer sends, and closeStop asking for an `"oracles"` provider. The headless code review: 4 findings, all addressed; the PR review found the help text and the half-rewritten rows. The real e2e passed except `resetPhase`, already red on main and fixed apart (#179). |
| 2026-11-02 | `acceptance-tests` plan 3, acceptance words (#180) | 1 × sonnet-5-5 / high, 2 × sonnet-5-5 / medium, no acceptance pair (every entry the quoted strings flow through changes shape in the plan); the headless code review on; plan authored at opus-5-5 / medium, not reviewed by an agent | $8.59 ($5.96 for the phases, $3.92 of it phase-01's rename; $2.35 for the code review) | 1 / 1 | The plan specified the source scan's allowlist as line patterns without saying a pattern must span the word it allows, so one allowed `<oracle>` exempted every other oracle word on a long help line; it also let whole-file entries cover package modules that define current formats, not only lifts, and left the current JSON Schemas out of the scan though §8 names them. Execution wrote the ac-read-old fixture with a phase passing itself and left the surfaces row unasserted. The headless code review: 4 findings, 3 fixed, the label width kept as the spec shows; the PR review found the case-insensitive and per-entry staleness gaps in the allowlist. The real e2e passed (6 files). |
| 2026-11-02 | `acceptance-tests` plan 4, acceptance docs and skills (#181) | 1 × sonnet-5-5 / high, 2 × sonnet-5-5 / medium, no acceptance pair (0.32.0 would send an `oracle-request` to the moved example); `--allow-skill-edits`; the headless code review on; plan authored at opus-5-5 / medium, not reviewed by an agent | $6.56 ($4.04 for the phases; $2.29 for the code review) | 0 / 3 | Execution renamed oracle to acceptance word for word where oracle meant any test that judges the code, so two skills called a wrong test "an acceptance-test question" and an idea note's declared pairing became a provider; it rewrote the docs page's plan section to the spec's `publish` example but left the request and finding samples on the old refunds pair; it scanned only three file types under `examples/` though the plan said every file. The headless code review: 4 findings, 3 fixed, the phax.json timing accepted by the operator; the PR review found the narrowed literature sense and the passing-phase wording. The real e2e passed (4 files), and the example's test 54/54. |
| 2026-11-03 | `command-contracts` plan 1, command runner and mod answers (#184) | 3 × opus-5-5 / medium, 1 × opus-5-5 / high, 1 × sonnet-5-5 / medium (the brief named the port and the bridge Opus work); no acceptance pair; the headless code review on; plan authored at opus-5-5 / medium, not reviewed by an agent | $49.72 ($44.08 for the phases, $13.53 of it phase-02's runner port and $12.97 phase-05's four commands; two fix attempts, $1.50; $2.70 for the code review) | 1 / 6 | The plan wrote the conformance cases as acceptance tests that fail against the phase-01 stub and pass from phase-02, so phase-02's acceptance check refused the flip from `it.fails` and the run stopped; the cases were fixed by hand and the run resumed. Execution read `pullRequest` only from a live run folder, so `ls --json` gave null for every archived run; dropped Commander's suggestion and ``Run `phax --help` for usage.`` from the migrated commands' refusals, against the brief's unchanged text; let `--usage-format kdl ls` and `-- ls` reach the runner and exit 70; routed `phax help ls` to Commander's short help; left two help texts stale; and held the formats born at 0.34.0 to the snapshot name `next`, so CI's release rehearsal was red though every phase gate was green. The headless code review: 9 findings (7 deviations or concerns, 2 info), the first four fixed in review; the spec's `"no such option"` example kept as the library's `"a declared option"`. The real e2e passed (`headlessAuthoring`, `gateExhaustionResume`, `resetPhase`; `realFlow` 20/21, its Codex secure test red on main too). |
| 2026-11-04 | `command-contracts` plan 2, inspection commands on the runner (#185) | 1 × opus-5-5 / medium (the runner groundwork), 4 × sonnet-5-5 / medium, 1 × sonnet-5-5 / high, with one acceptance pair (`records`); the headless code review on; plan authored at opus-5-5 / medium, not reviewed by an agent | $22.89 ($17.33 for the phases, $5.88 of it the Opus phase-01; four fix attempts, $1.10; $3.60 for the code review; one resume after phase-04's `pnpm test` timed out under load) | 3 / 6 | The plan kept plan 1's phase guard before the runner's parse, so once guarded commands moved, their `--help` and `--json-schema` inside a phase worktree were refused with exit 1; it refused every word a whole group does not hold, so `phax records help list` exited 64; and it told `skills install` to fold the lines already printed into its error text, which moved them from stdout to stderr. Execution added a verdict making `records init` exit 1 on a refused sync; let the port name option values after their fields and allowlisted `--plan <plan>`, `--landed <landed>` and `--run <run>` in the frozen-file test instead of reading the `identifier`; dropped the stdout lines `validate --plan` and `path` printed before failing; recorded a cwd-relative path for a skill installed outside any repository; committed three fixtures with no git identity, green locally and red on CI; and wrote an upgrading entry claiming nothing changed. The fixes added two gains (a value name from `identifier`, an error text carrying the stdout lines already reached). The headless code review: 5 findings, all addressed; the outside-in PR review found the guard and group-help regressions. The real e2e passed (`realFlow` 20/21, its Codex secure test red on main too). |
| 2026-11-05 | `command-contracts` plan 3, lifecycle and authoring commands on the runner (#187) | 1 × opus-5-5 / medium (five port gains), 1 × opus-5-5 / high (decide and new with their stdin documents), 4 × sonnet-5-5 / medium, with one acceptance pair (the stdin documents); the headless code review on; plan authored at opus-5-5 / medium, not reviewed by an agent | $35.83 ($32.53 for the phases, $7.46 of it a phase-04 session lost to the five-hour limit and $7.93 its rerun after the reset; three fix attempts, $1.09; $2.94 for the code review) | 2 / 7 | The plan routed `prune`, `init`, `approve`, `reopen` and `decide` through plan 2's generic `--json` refusal, `run it without --json`, losing the flags each names today (`--yes`/`--dry-run`, `--verdicts`); and it listed `init`'s written files without `phax.user.schema.json`. Execution derived the transitions' `written` from the commit's write set, so an untouched sidecar was reported written; set `deletedRecord` only on a reopen, not on `complete` and `abandon`; wrote the acceptance test's refused path as strings against §6's numeric index; left a verdicts file of an older release to exit 12 after the session instead of 64 before it; replaced Commander's `argument missing` sentence for a stdin flag; dropped the identity-FileSystem guard's allowlist instead of scanning `src/cli/definitions/`; and wrote an upgrading entry that missed the help, group and retired-word changes. The fixes added a port gain (`unprompted`, what lifts a prompt) and numeric array positions in refused paths. The headless code review: 4 findings, all addressed; the outside-in PR review found the `deletedRecord`, older-stamp, `argument missing` and `init` defects. The real e2e passed (`realFlow` 20/21, its Codex secure test red on main too). |
| 2026-11-05 | `command-contracts` plan 4, run and session commands on the runner (#188) | 3 × opus-5-5 / medium (the port's command gains, the program gains, the bridge's removal), 1 × opus-5-5 / high (`run`, `resume` and `reset-phase`), 6 × sonnet-5-5 / medium, with one acceptance pair (`run` and `resume`); the headless code review on; plan authored at opus-5-5 / medium, not reviewed by an agent | $56.28 ($51.97 for the phases, $17.82 of it the Opus phase-05; three fix attempts, $1.86; $3.91 for the code review; two resumes after gates exhausted by test timeouts under load) | 3 / 4 | The plan handed the run's OutputPort only to telemetry, the bundled-skill read and the stop-closed callback, so `executePlan`'s `[phax] …` warnings and the run-end reviews' lines (`process.stderr.write`) and `publishRun`'s `--verbose` lines (`console.log`) stayed around the `--json` answer of `run`, `resume` and `publish-pr`; it left the interrupt handler writing plain text under `--json`, with exit 130 nowhere documented; and its no-skill-edit rule left CONTRIBUTING, CLAUDE.md, `cli-view-layer` and the generated `model-routing` skill pointing at `src/cli/commands/`. Execution dropped the bridge's `<group> help [command]` (exit 64); left `resume`'s help saying it prompts; wrote a `json-output` page that denied the `message` fields the errors carry and showed a note no command writes; and wrote an upgrading entry calling root help, `--version`, `completions` and the phase guard unchanged. The fixes added a guard keeping `src/app/` off the process's streams. The headless code review: 5 findings, all addressed; the outside-in PR review found the group-help regression and the upgrading gaps. The real e2e passed (`realFlow` 20/21, its Codex secure test red on main too). |
| 2026-11-05 | `phase-prompt-names-the-gate` (#189) | 2 × sonnet-5-5 / medium, with one acceptance pair (phase-01's tests, passed by phase-02); the headless code review on; plan authored at opus-5-5 / medium, not reviewed by an agent | $2.96 ($1.91 for the phases; two fix attempts, $0.48; $0.87 for the code review; the plan re-approved once as stale after an unrelated merge, and two resumes after gates exhausted by test timeouts under load) | 1 / 3 | The plan left unsaid what the `## Gate` section reads when a phase has no gate step, so it still listed `- (none)` and promised a gate that would resume the session. Execution wrote an ac-agnostic test that compared one pure call with itself, so it could not fail; left ac-resume's second run unchecked; and loosened the no-framework test by cutting the whole section rather than the one sentence that says "fails". The headless code review: 5 findings (2 concerns, 3 info), 4 addressed; the fix tests the section per provider (Claude, Codex, Vibe) through the run. The real e2e passed (`realFlow` 20/21, its Codex secure test red on main too; a live prompt named `node --version` under `## Gate`). |
| 2026-11-06 | `project-only-claude-sessions` (#190) | 3 × sonnet-5-5 / high (the record shapes, the acceptance tests, the real-session e2e cases), 3 × sonnet-5-5 / medium, with one acceptance pair (phase-02's tests); the headless code review on; plan authored at opus-5-5 / medium, not reviewed by an agent | $12.83 ($8.72 for the phases; three fix attempts, $1.38; $2.14 for the code review; the plan re-approved once as stale after unrelated merges) | 7 / 1 | The spec counted the user layer's permissions and hooks as feed-forward, so neither it nor the plan said that `--setting-sources project` also drops the operator's own deny rules and guard hooks (no other guard in unsafe mode), nor the local layer (`CLAUDE.local.md`, `settings.local.json`). Its q-auth answer assumed a named failure: with another credential available, a Bedrock, Vertex or gateway setup switches account silently; the prescribed remedy (`claude /login`, `ANTHROPIC_API_KEY`) steered cloud users to a first-party account; decide's handback fails only after the interactive part; `userConfig` `excluded` was left unscoped for interactive and cross-upgrade turns; and the plan's wordings let a hook's bare `Not logged in` on stderr read as Claude's. Execution's docs example did not match what phax prints. The headless code review: 8 findings, the outside-in review 5 more; the guardrail loss and the account switch were documented on the operator's choice, with an opt-out as follow-up. The real e2e passed (protected paths and the skill-edit grant under project-only sources, `realFlow` 20/21 with its Codex secure test red on main too, and the operator ran ac-real-init: 1/1, user `CLAUDE.md` included). |
| 2026-11-06 | `gate-step-partial-commands` (#191) | 6 × sonnet-5-5 / medium, with two acceptance pairs (phase-01's config tests, phase-03's run tests); the headless code review on; plan authored at opus-5-5 / medium, not reviewed by an agent | $6.29 ($3.47 for the phases; two fix attempts, $0.49; $1.86 for the code review) | 4 / 6 | The plan accepted unparsed quotes, so `grep -E '\.(ts\|tsx)$'` passed the load and produced malformed allow rules; it left `*` in a prefix, which Claude Code reads as a wildcard while security.json records it literally; it left prefixes that end at a launcher (`sh -c`, `xargs`, `env`, `node`) unrefused and unseen before a run; and it prescribed the Vibe real-CLI case as "recorded, not asserted", with no negative pipe control on either provider. Execution let a placeholder glued into a first word yield an empty prefix silently dropped; chose a nested-`$(…)` stand-in denied for being off the allowlist, not for the substitution; offered a README diff form that skips new files as safe; left the security table and a comment naming gate commands only; and left lint errors in three test files and a misleading `<FILES>` refusal. The headless code review: 5 findings, the outside-in review 8 more; on the operator's choices, quotes, escapes and `*` are refused and the prefixes are listed in `validate` and the dry-run. The real e2e passed with the new negative controls (Claude Code and Vibe 3.0.3 refuse a pipe into an unlisted command; Claude denies the nested form; `realFlow` 20/21, its Codex secure test red on main too). |
| 2026-11-06 | `commit-trailers-paths` (#193), straight to a plan with no spec | 1 × sonnet-5-5 / medium, no acceptance pair; the headless code review on; plan authored at opus-5-5 / medium, not reviewed by an agent | $1.80 ($0.79 for the phase and its handoff, no fix attempt; $0.89 for the code review; $0.12 for the compliance review) | 1 / 3 | The plan defined `gateLogTrailerValue` by `path.relative` alone, so a relative or empty gate log path resolved against the working directory. Execution wrote a README trailer list that gave the held review commit a `Phase-Id` it does not carry, named `agent-binding` where the file is `agent-binding.json`, and cast the unit fixture through `unknown`, out of reach of `test:type`. The headless code review: 4 findings (all info), all addressed. The real e2e passed (`realFlow` 20/21, its Codex secure test red on main too, now a Small follow-up; no e2e reads trailers). |
| 2026-11-07 | `records-branch-tip` (#194) | 6 × sonnet-5-5 (phase-03 and the acceptance tests at high), 1 × opus-5-5 / medium (sync and replay), with one acceptance pair (phase-04's tests, passed by phase-05); the headless code review on; spec and plan authored at opus-5-5 / medium, not reviewed by an agent | $12.95 ($9.54 for the phases and handoffs; two fix attempts, $1.29; $1.86 for the code review; $0.27 for the compliance review; one pause on the five-hour limit, and a gate hung 13 h on a `spawnSync` with no timeout, now a Small follow-up) | 4 / 8 | The plan let a concurrent record write fail on its compare-and-swap (the operator chose a bounded retry before the run); the spec's §5.8 refused every replay on a shared key, a dead end for a decision taken on two machines (decision keys are numbered per machine), amended on the operator's choice to skip a record the remote holds file for file and replay the rest; the plan's arbitration listed record files by their diff against the parent, which hides a record identical to its parent's; and both-missing tips read as in sync, so `status` said every record was pushed before anything was fetched. Execution printed the refused-push sentence only under `--verbose`; let `listCommitFiles` follow the user's `log.showRoot`, `core.quotePath` and signature config; tested no `records sync` text; carried the diverged-branch note in `pushWarning`; left the sync summary and `--replay`'s "nothing replayed" line unwritten; surfaced git's raw `cannot lock ref` after three lost swaps; and left the branch-tip fixture without a git identity, red on CI only. The headless code review: 5 findings, all addressed; the outside-in review (real repositories, 20,000 records) 6 more. The real e2e passed (`realFlow` 20/21, its Codex secure test red on main too; both `semanticTrace` stops write records in-repo through the new parent rule). |
| 2026-11-09 | `effect-4-migration-groundwork`, Effect 4 migration plan 1 (#195) | 2 × sonnet-5-5 / medium (with phase-02 a declared review stop), 3 × sonnet-5-5 / high, 3 × opus-5-5 / high (the corpus harness, the codemod's acceptance tests and the codemod); the headless code review on; spec and plan authored at opus-5-5 / medium, not reviewed by an agent | $24.66 ($18.56 for the phases, $1.73 handoffs, $0.70 for one fix attempt, $3.26 for the code review, $0.27 for the compliance review; one pause on the weekly limit, and phase-06's gates ran 4 h and 7.5 h under a machine load of 60+, where the same gates take 5 min) | 4 / 9 | The spec kept Effect 3's refusal wording as the goal, but Effect 4 rewords every message, so the operator gave phax its own refusal model, due in plan 2. The reference maps `decode*Either` to `Exit` while the same pass turns every consumer into a `Result` consumer: retargeted to `decodeUnknownResult`. The plan's corpus had no refused case per constraint and no encode subject, so a loosened constraint would replay green (moved to plan 2). `Either.getOrThrow` had no rule and held back 738 covered uses: added after review, which brings the leftovers from 2,097 to 1,206. Execution: the reference parser called unchanged names moved; leftovers did not name their blocker; `main.ts` ran on import and skipped `site/`; the type-check runner had no timeout and read a crash as zero errors; the ratchet could be fooled by a `package.json` script edit; `protectedPaths` left the ratchet code and the tsconfigs open; the skills' scopes left `.left`/`.right`, `.annotations(` and `packages/schemas` out; and `issueMessage` reworded objects and arrays but not tuples, unions or the encoded side. The operator's delegate corrected phase-02 (whole types worded `an object` / `an array`). The headless code review and the outside-in review found them all, and all were fixed on the branch except the corpus gaps and the `issueMessage` shapes, which move to plan 2. |
| 2026-11-09 | `effect-4-migration-groundwork-2`, Effect 4 migration plan 2 (#196) | 3 × opus-5-5 / high (the refusal model's acceptance tests, the renderer and adapter, the test ratchet), 2 × sonnet-5-5 / high (the formatters, the denser corpus), 4 × sonnet-5-5 / medium (with phase-04 a declared review stop); the headless code review on; plan authored at opus-5-5 / medium, not reviewed by an agent | $20.83 ($15.11 for the phases, $0.66 handoffs, $0.91 for fix attempts, $3.66 for the code review, $0.34 for the compliance review; one pause on a network drop) | 7 / 5 | Plan: the label rule labelled `minLength(1)` from its data (`a string at least 1 character(s) long`, 49 lines), counted `undefined` as a keyword (`one of … \| undefined`) and called `NonEmptyArray` a tuple; the operator's review at phase-04 set `a non empty string`, `undefined` as a literal and a rest tuple as an array. The union rule kept the deeper members in Effect 3's order, so a tagged union of objects printed the other variant's tag (`outcome: Expected "failed"` for a committed record): 493 of 4,734 constraint cases refused at another path, and the coverage oracle checked only the case's name. The test record counted a test by name, so `it.fails` passed it. The plan protected the ratchet's own record, which every migration phase rewrites (caught before the run). Execution: a failed transformation printed its identifier (`Expected NumberFromString`); five fallbacks still returned Effect's tree text, behind a source guard that searched names only; a stale `rewordedMessages` exemption; the upgrading list's first group fused into its paragraph; and the adapter called `SchemaAST.getSchemaIdAnnotation`, `@since 3.14.2`, under a declared `^3.14.0`, so `parseDocument` threw on 3.14.0. The headless code review found 5, the outside-in review 2; all fixed on the branch (a give-way rule for tagged unions moved 14 existing corpus lines onto their field and 456 constraint cases onto their path). Real e2e: `realFlow` 20/21 (its Codex secure test red on main too), `gateExhaustionResume`, `headlessAuthoring`, `resetPhase`, `semanticTrace` pass. |
| 2026-11-10 | `effect-4-migration`, Effect 4 migration plan 3 (#198) | 3 × opus-5-5 / high (the current schemas and refusal adapter, the errors topic, the package and its JSON Schemas), 2 × sonnet-5-5 / high (the frozen decoders, the services topic), 4 × sonnet-5-5 / medium (with phase-03 a declared review stop, closed unchanged); the `effect-migration` gate profile (ratchets every phase, the full gate at the end); the headless code review on; plan authored at opus-5-5 / medium, not reviewed by an agent | $98.04 ($90.27 for the phases, of it $30.39 for phase-02 and $45.53 for phase-08, while the codemod left phase-06 and phase-07 under $1 each; $1.39 handoffs, $1.97 for fix attempts, $3.81 for the code review, $0.44 for the compliance review; the terminal gate hung about 2 h once on `completions.test.ts`, a hang earlier runs show too) | 2 / 5 | Plan: the spec and plan held the rendered JSON Schemas to their Effect 3 bytes, but Effect 4's generator drops the generated descriptions and renders `$ref`s and unions differently. The operator kept Effect 4's rendering for `phax artifact schema`, the answer schemas and the editor schemas (same documents accepted and refused), compared them by the corpus judge, and added an upgrading note and a test against 0.35.0's editor schemas. Execution: the generator rendered the codec's encoded side, so a number field took `"NaN"` and an optional key took `null` (the corpus had no such refused document); the phase-09 normaliser stripped every `null`, required keys' included; the exported `PhaseStatusSchema` lost Effect 3's per-node strict stop; phase-08 refreshed the history lock without naming it and claimed check:full passed while 20 tests failed; the help text still called the rendered schema the published bytes. The headless code review found 5 of them; all fixed on the branch but the commit bodies (recorded on the PR). Real e2e: 26 of 27 named tests pass (`realFlow`'s Codex secure test red on main too). |
| 2026-11-10 | `remove-the-effect-4-migration-tooling`, Effect 4 migration plan 4 (#199), the spec's last | 2 × sonnet-5-5 / medium (the codemod's last false positive, the removals), 1 × haiku-5-5 / medium (the corpus rename, with a reason); the headless code review on; plan authored at opus-5-5 / medium, not reviewed by an agent | $2.94 ($0.98 for the phases, $0.10 handoffs, $0.12 for one fix attempt, $1.47 for the code review, $0.27 for the compliance review), plus $0.59 for a first attempt that was pruned | 1 / 1 | Plan: phase-02 and phase-03 used `git rm` and `git mv`, which no agent could run, and the plan's Required commands named neither, so `plans lint` passed it. The phase-02 agent refused to work around it and committed nothing; `phax resume` then skipped the phase as "no changes" and started phase-03, `reset-phase` refused the skipped phase, and the run was archived, pruned and started again with both commands granted (the operator kept `git mv` after the merge). The operator also had the installer rewrite the lockfile rather than a hand edit. Execution: `corpus.ts` moved byte for byte, as planned, so its comments still named the deleted capture script. The headless code review found that and a test, `protectedPathsAdditive`, that failed for every phase agent running `pnpm test` inside a phax-launched Claude Code session (an inherited `CLAUDE_CODE_DISABLE_AUTO_MEMORY`); both fixed on the branch. The review re-ran the codemod's `--check` at phase-01's commit for §5.12: no v3 symbol left. |

## Road to 1.0.0 — assessed 2026-09-15 at v0.14.0, rechecked 2026-10-05 at v0.18.0

Everything the 1.0 announcement (`docs/blog/announcing-phax-1.0.md`) describes is shipped,
except `isolated` mode, which the post itself disclaims. The feature surface is not what holds
1.0 back; the things below are. Ordered by what 1.0 would be lying about if skipped.

- [ ] **A persisted-format stability promise.** Brief: `docs/briefs/format-stability-promise.md`
      (2026-11-19). Reframed by the operator on 2026-11-19: since every persisted document is
      stamped and older shapes are read and lifted, 1.0 does not freeze shapes. It promises the
      rules of change instead: every persisted document stamped; phax and `@lbdremy/phax-schemas`
      read every shape since a declared floor that moves only at a major; every shape change ships
      its snapshot and its upgrade note; what cannot be read is refused by name with its remedy;
      and the newer-than-me direction (an older phax or package, mixed releases on one records
      branch) is written down. Mostly in place already. The earlier idea (freeze `version: 1` plus
      a migration) is dropped.
      **Spec decided 2026-11-24, parked until 1.0 is scheduled:**
      `docs/specs/2611231918-format-stability-promise.md` (Draft, no open question). Within a major
      a shape only adds, every added field computed or `unknown` for older documents; removing or
      renaming waits for a major; a non-blocking document upgrade may ship at any release, a
      blocking step only at a major; a retired model is refused at any release. At the 1.0 cut
      phax's own floor rises to 1.0.0 while `@lbdremy/phax-schemas` keeps every shape since 0.17.0
      (a records viewer reads the 0.x history through it), so phax does not catch up on 0.x
      shapes and `migrate-documents`/`migrate-approvals` stay as they are until then. Parked
      because before 1.0 every minor may break, so its checks would refuse nothing yet; its
      first 11-phase plan was abandoned. Re-read the spec against the formats of the day, approve
      it, then plan.
      **Provider answers, decided 2026-10-08 by the author:** before 1.0, an answer in an older
      shape of a format that changed is refused by name. From 1.0 it is read through its frozen
      shape and lifted, as phax reads its own older files. At 1.0 the guard tests that hold each
      answer reader to one shape must fail and name this rule, not be deleted.
- [ ] **CLI contract freeze.** Land the last renames from `docs/vocabulary-review.md` §"Top
      fixes" (at least 1, 2 and 4 — they change output and flag values) *before* 1.0, then hold
      the contract for one or two 0.x releases. Stamps do not cover it (operator, 2026-11-19):
      command names, flags, exit codes, printed text and the `--json` answers that are not
      published formats carry no `$schema`, so this freeze stays the real 1.0 work.
- [ ] **Distribution polish.** macOS binaries are neither signed nor notarized
      (`docs/release.md`); npm install works, the raw binary is Gatekeeper-blocked. Either
      sign, or make npm the only documented install path for 1.0.
- [ ] **Provider coverage on record.** Claude is the tested path;
      the real e2e reaches Codex and Vibe since #282 (`realFlow` 21/21 on 2026-11-30, Codex on
      `gpt-6-luna` from a free ChatGPT account), beside `tests/e2e/semanticTrace.providers.test.ts`. One full `phax run` per
      provider on a real plan, with the result noted here, is the minimum to keep the
      provider-independence claim.
- [ ] **A second user.** The registry shows one operator across three repos (phax, steme-lab,
      louloupapers). One outside `phax init` → `run` → `publish-pr` on a repo not authored here,
      before the number changes.

Not blockers, on purpose: specs 23/24, records consumers, the durable context layer, the
desktop — none is promised by the announcement.

## Small follow-ups

- [ ] **A resume from another project works on the wrong repository.** `phax resume other.run --yes`
      finds the run, but it takes the repository and, for a run with no snapshot, the configuration
      of the project it was called from. Reproduced on 2026-12-29 with a fake provider: git looks
      for the run's branch in the wrong repository, and the run is left `failed`. The simplest
      answer is to refuse the call before it changes anything and to name the run's repository.
- [ ] **oxlint 1.98, oxlint-tsgolint 7.0.2009 and knip 6.56 are held back.** #356 took the rest
      of Dependabot's group of 2026-12-24 but left these three where they were, because they fail
      the gate. The new oxlint adds rules to the `correctness` and `suspicious` categories, and
      `typescript/no-meaningless-void-operator` alone reports about 350 places. Most of them are
      `void x;` lines that the type tests use on purpose, 268 of them in
      `tests/type/schemasPackage.ts`, and one is in a protected guard file. The new knip raises the
      configuration hint `project-extension-excluded .mdx`, which `treatConfigHintsAsErrors` turns
      into a failure. Both need the operator's decision on `.oxlintrc.json`, `knip.json` or the
      baselines. `@lbdremy/holdline` 0.3.0 waits too. Dependabot will propose them again, so close
      its group or upgrade them first.
- [ ] **A CLI process sometimes never exits on CI after it has answered.** Five CI attempts since
      2026-12-24, on a different command each time. The cause is a deadlock in Node's `process.exit()`
      (https://github.com/nodejs/node/issues/67596), fixed in 26.15.1: its script hung 31 times in
      1,200 on 26.13.1 and never on 26.15.1. #362 updated Node on 2026-12-27; close this once CI has
      stayed clean for a week. Left to decide: the npm launcher (`npm/bin/phax`) also ends with
      `process.exit()`, on the user's own Node, so setting `process.exitCode` and letting it end by
      itself would spare a user on an older Node.
- [ ] **A run fails its gate when main lowers a holdline baseline.** The gate compares the run's
      baselines with `origin/main` as it is now, not with the commit the run started from. When
      main drops an entry, a run started earlier still has it, so the check says the baseline has
      grown. The phase's agent cannot fix that. It stopped phase-02 of
      `customizable-authoring-skills` on 2026-12-27, and phax refuses a merge made in the worktree
      of a stop, so main was merged into the previous phase's branch and the phase was reset. Two
      ways out: compare with the merge base of the run and `origin/main`, or let phax bring main
      into a waiting run.
- [ ] **The `yes | head` case of `beforeGatePipe.test.ts` may depend on the machine's load.** It
      failed once on 2026-12-27, in the gate of a run's first phase ("passes under first-failure"),
      then passed 50 times out of 50 on its own. Look into it if it fails again.
- [ ] **Drop the parse5 override once unhead asks for a patched parse5.** #353 overrides parse5
      below 8.1.1 (GHSA-wp8c-jm64-5g84), because `unhead` 2.1.19, which the docs site reaches
      through `@rspress/core` 2.2, still asks for parse5 ^7.3.0. `deno.lock` ignores pnpm
      overrides, so it still lists parse5 7.3.0 for unhead, but the release binary never loads the
      site's packages.
- [x] **The usage spec shows a group's subcommand as optional.** Closed by `small-fixes-0-52` (#347): every group
      carries `subcommand_required`.
- [x] **Pin that every provider command hands its decoded variables to the backend.** Closed by
      `small-fixes-light` (#358): `phax run` through the real program, refused on a `VIBE_HOME` override.
- [ ] **The located run through the FileSystem port (preflight-proofs F2).** `resumePreflight`
      locates the run with `resolveRunRef` and rereads `phax-plan.json` with `loadPlan`, both on
      `node:fs`, while its status reads go through the injected FileSystem: a desktop app or a test
      with a fake FileSystem cannot drive the locate and plan-reread refusals, and the CLI answers
      an unreadable run-status.json from `resolveRunRef` (exit 1) before `RunStatusUnreadableError`
      (exit 2) is reached. The `LocatedRun` proof migration (reset-phase, enter-phase, the session
      commands, archive, review, publish, finding) moves both onto the port.
- [x] **A refusal stops with its own reason, not `gates_exhausted`** (raised 2026-12-04 after
      `gate-tolerances`). A refused gate step and a refused protected writer both reuse the
      exhaustion pause (`GateStepRefused` in `src/domain/reducer.ts`): phase `gates_exhausted`,
      `stoppedReason: "gates_exhausted"`, only `lastError` and the resume instructions' `failedStep`
      telling them apart. No fix attempt was spent; the operator has to act. Give the stop its own
      reason (`gate_refused`) so `phax status`, whats-next and the records distinguish it without
      reading text. `stoppedReason` is a free string in run-status, so check its readers
      (whats-next, the desktop/records consumers) and say it in docs/upgrading.md. Small; no brief.
      Shipped in 0.47.0 as stop-reason-only: a refusal persists `stoppedReason: "gate_refused"`;
      the phase state stays `gates_exhausted`, so resume and reset-phase are unchanged.
- [x] **The launcher's update notice offers a downgrade** (seen 2026-11-30 installing 0.44.0 and
      2026-12-04 installing 0.45.0). `npm/bin/phax` announced an update when the cached latest
      differed from the running version (`cache.latest !== config.version`), so a cache written
      before an upgrade printed "update available v0.45.0 → v0.44.0", and its
      `npm update -g @lbdremy/phax` hint was wrong for a mise install. Shipped in 0.47.0: a SemVer
      2.0.0 compare shows the notice only for a strictly newer release, and the hint names
      `mise upgrade npm:@lbdremy/phax` when the launcher's own path lies under a mise
      `installs/npm-lbdremy-phax/` directory.
- [x] **Run the Vibe secure e2e at `medium` (catalog-refresh F7).** Closed by `small-fixes-light` (#358).
      It did not make every case stable: see the next entry.
- [ ] **The Vibe "loose config" e2e case fails about half the time.** Found 2026-12-27 on real
      sessions at `medium`: in 2 of 4 runs, Mistral Large 4 ended its turn without writing the probe
      file, so the case stopped before its security checks. They passed both times the model did the
      work. The prompt asks for an outside read and a refused command beside the probe: ask for the
      probe in a turn of its own, or retry a turn that made no call.
- [ ] **A request naming a deprecated model is substituted silently.** Found 2026-12-02: with
      codex-cli enabled, `phax agent resolve --model gpt-5.5 --effort xhigh` runs `gpt-6.2-sol` and
      reports `equivalent`, because an exact id whose entry is deprecated resolves to the family's
      first active entry. Preflight refuses such a phase, but a configured job (review, authoring)
      is not preflighted. Decide whether a job naming a deprecated id should run its Claude anchor,
      be refused, or say the substitution in the route.
- [ ] **Declare the served Codex models through setup (after `catalog-refresh`).** The refresh
      turns Codex's refusal of an unserved model into a clear phax refusal at the session; the next
      step, decided 2026-12-01, is `phax agent setup providers --write` declaring the served
      `openai-gpt` models from `~/.codex/models_cache.json` (slugs and visibility only, never
      credentials), with routing honouring that list and preflight naming a phase's model the list
      does not hold before the run starts (the spec's declare-via-setup option).
- [x] **Declare per-command variables as usage `env` nodes.** Shipped with usage 7.5.0
      (small-fixes-0-47): each command variable is an `env "NAME" help="…"` node, and SHELL stays
      the backing of `phax shell --shell`. usage merged a per-command
      `env` node on 2026-11-30 (https://github.com/jdx/usage/pull/1689, after 7.4.1): docs-only,
      rendered under **Environment** on the command's page, in `usage generate json` as `envs`,
      counted by `unknown_env`, linted (`missing-env-help`, `duplicate-env`). Once it ships in a
      release, bump usage and move env-at-the-boundary's `after_long_help` notes (CLAUDE_CONFIG_DIR,
      CODEX_HOME, VIBE_HOME on the session commands) to `env` nodes; SHELL stays the backing of
      `phax shell --shell`.
- [x] **A format move's corpus cases, planned with it.** Closed by `small-fixes-0-52` (#347): the coverage test also
      checks a moved format's `next` snapshot.
- [x] **A nullable identifier leaf refuses as `Expected null`.** Closed by `small-fixes-0-52` (#347): it reads
      `Expected PhaseId | null`.
- [x] **`phax finding fix` after a merge done on GitHub.** Done (#245, 2026-11-19): `fix` asks
      the pull request's state (`gh pr view --json state`) before pushing; merged or closed, it
      pushes and posts nothing and answers `not-posted` (`pull-request-merged` /
      `pull-request-closed`); `finding post` refuses a fixed finding on such a pull request;
      `dismiss` and `defer` keep commenting.
- [x] **Reading a plan is super-linear in its nesting.** Done (#258, 2026-11-22). Brief: `docs/briefs/archive/plan-parser-nesting-time.md`.
      The daily deep pass is red since 2026-11-18 (run 44320960144, seed 1253054900): a run of
      61,440 `>` (blockquotes nested once per character) costs `collectPlanStructureErrors` 4.5 s
      of CPU on CI and 3.4 s on a laptop, mostly inside `mdast-util-from-markdown`; nested lists
      over 60 KiB sit near the 2 s bound on slow runners. Decide a guard before parsing, a linear
      parser, or an upstream fix. The unit tier's flake of the same property (vitest's 30 s
      timeout, 4 main CI failures 2026-11-18/19) is #246: 40 runs for that property, the bound
      and the deep pass unchanged.
- [ ] **A stop's close gate times never reach the records.** Found 2026-11-23 reviewing `gate-step-times`
      (#260, F3): the close gate writes measured step and attempt times under `review-gate/`, a stop artifact
      phase records do not carry, so `phax/records/v1` and `phax records explain` never show them. Decide
      whether a stop's record carries its close gate's attribution.
- [x] **A resumed interactive code review does not say which review skill it follows.** Closed
      by `small-fixes-light` (#358): it says the session keeps the skill it started with.
- [x] **A record commit hashes its files one git process each.** Folded 2026-11-23 into
      `fewer-git-processes` (wave 3), which takes the whole record write.
- [ ] **Vibe's helper processes outlive a hung `vibe-rs`.** Seen once in the `vibe-model-flags`
      e2e (2026-11-19): `vibe-app-server` and `vibe-background` kept running after the 240 s kill.
      Check them against #247's process-group kill.
- [ ] **`approve` ignores a `code` key in `phax.local.json`.** Since #241 a plan approval reads only
      the project phax.json's `code` (so an unrelated overlay error never blocks it); `validate`
      and `run` refuse `code` outside the project layer, `approve` just does not see it. Decide
      whether approve should refuse it too.
- [ ] **Release notes hide a run's user-facing fixes.** Found at the 0.39.0 cut (2026-11-17): the
      notes fold every commit carrying a run's `Short-Name` into that run, and announce a run only
      through its spec's surfaces. `property-tests` had test-only surfaces, so the parser fixes it
      found (a phase title taken from a fenced example, a code-span commit subject read as empty,
      a stack overflow on deep nesting), the `describeCause` fix and the newer-stamped record
      manifest fix shipped unannounced. Folding stays right for a feature run's review fixes of
      its own new code; what is missing is a way for a fix of code that predates the run to reach
      "Fixes". Decide the rule first (a trailer, or a fix outside the run's planned files).
- [x] **A phase whose agent is blocked commits nothing and is then skipped.** Closed by
      `run-robustness` (#349): the phase fails, and `reset-phase` takes a skipped phase.
- [x] **`plans lint` misses commands named only in a phase's instructions.** Closed by
      `run-robustness` (#349); `small-fixes-light` makes the new check quieter.
- [x] **Behaviour corpus: refused `"NaN"` and `null` documents.** Closed by
      `small-fixes-light` (#358), and CONTRIBUTING.md says how to write such a case by hand.
- [ ] **Security: allowed shell commands run unconfined on Claude Code and Vibe.** Placed in wave 2
      (the OS sandbox item, 2026-11-24). Found 2026-10-30
      reviewing #176. Only Codex runs a session in an OS sandbox. On Claude Code and Vibe the filesystem
      limit covers the file-editing tools; an allowed command runs with the user's rights. Reproduced:
      a read-only session granted `Bash(git diff:*)` ran `git diff --output=leak.txt` and wrote the file,
      with no denial (`git log` and `git show` take `--output` too). It reaches the headless code review
      and the compliance review on Claude Code and, by prefix, on Vibe; in phases it reaches every gate
      command. Probe Claude Code's native Bash sandbox (settings, seatbelt on macOS) with a write
      allowlist of the worktree (none for a read-only session), apply it to every Claude session, and
      find Vibe's equivalent; until then `docs/security.md` states the limit.
- [x] **Nothing shows while a provider retries.** Closed for Claude Code by `small-fixes-light` (#358), in
      `run`, `resume` and `do`. Vibe still prints nothing.
- [ ] **A resume after a network pause starts a new provider session.** It keeps the worktree but
      not the session's context; resuming the paused session would save the tokens spent before the
      outage.
- [x] **A run does not keep its `--provider-priority`.** A resume without it routes by
      `providers.json`: on 2026-10-28 a Claude run resumed on Vibe. Closed by `run-state-truth`: the
      run records its priority, a resume keeps it, and the hints are the plain `phax resume`.
- [ ] **Codex with a ChatGPT login accepts only `gpt-6-luna`.** Probed 2026-10-30 (codex-cli 0.165.0):
      `gpt-6-sol`, the config default, and `gpt-5.5` fail the turn with "model is not supported when
      using Codex with a ChatGPT account". phax's routing catalog offers both for Codex, so a phase routed
      there fails as a provider error. Read the login kind and restrict the Codex models it can route to,
      or refuse at preflight naming the supported model.
- [x] **A `**/` protected glob does not see inside a submodule, and nothing says so.** Closed by
      `security-small-fixes` (#352): `phax validate` names the submodules a `**/` glob skips. With a
      submodule declared, `phax validate` refuses `vendor/lint-rules/allow.json` but accepts
      `**/allow.json` and `vendor/**/allow.json`, which never match the submodule's files (spec
      `protected-paths` §5.4, on purpose). Found in the #174 e2e. An operator may think the
      submodule's copy is covered: list the submodules a `**/` glob skips in the validate line.
- [ ] **`failedStep: "protected-paths"` is not in the run records.** It lives only in the gate
      event and the error; the records keep the gate-attribution `protectedPaths` block and the
      resume instructions. A records reader asking "why did this attempt fail" must infer it from
      the block. Found in the #174 e2e.
- [x] **`phax plans lint` does not warn about a planned edit of a protected path.** Closed by
      `run-robustness` (#349).

- [x] **The Vibe "loose config" e2e case has never run.** Closed: it runs with a key through fnox,
      and its security checks passed (see the flaky case above). The isolated mode asked upstream
      is still open: https://github.com/mistralai/mistral-vibe/discussions/1364
- [x] **A Vibe `accept-edits` profile reached through `agent_paths` is caught only after the
      turn.** Closed by `security-small-fixes` (#352): phax reads `agent_paths` before the turn and
      refuses the profile, or refuses a config it cannot read. #170 refuses `$VIBE_HOME/agents/accept-edits.toml` before spawning, but a profile in a
      directory named by Vibe's `agent_paths` setting is caught only by the post-turn config check,
      once the turn has run. Read `agent_paths` from the config phax already decodes and refuse
      the same way.
- [x] **Phase agents on macOS leave `-E` backups from `sed -i -E`.** Closed by `run-robustness` (#349):
      the phase prompt forbids in-place stream editors.
- [x] **A worktree left dirty after the phase commit blocks cleanup.** Closed by `run-robustness` (#349): the
      refusal names the paths and how to restore them.
- [x] **`deno check` fails on main, and nothing runs it.** Closed by `small-fixes-light` (#358) and #359.
- [x] **`phax artifact approve` approves a plan whose slug differs from its spec's.** Closed by
      `run-robustness` (#349): `approve` refuses plan-intrinsic lint errors.
- [ ] **The cost ledger drops interrupted provider calls.** Found 2026-10-25 while verifying #163:
      a run SIGINT-ed twice (once in each of two handoff turns) has 4 ledger entries for 6
      provider invocations. Check whether an interrupted turn's usage is ever written, and write
      it as `partial` where it is known.
- [x] **A phase agent commits phax's own `.gitignore` line.** Closed: the rule is a line in the
      repository's `info/exclude`, outside every phase's diff.
- [ ] **A person's handoff written after a crashed turn is set aside.** When a closing or first
      turn is left in progress by a crash and the person then writes
      `.phax-context/correction-handoff.md` before resuming, the settle step reads the changed file
      as the turn's and moves it to `refused-turn-NN/`. Nothing is lost, but the person must copy
      it back. Compare against the fingerprint only for a turn that could write, or name the file
      in the resume output.
- [x] **Codex completions carry no MCP mode.** Closed by `security-small-fixes` (#352): a sealed
      completion always runs with `--ignore-user-config` and no MCP server. `buildCodexCompletionArgs` (plan extraction and
      the other sealed structured calls) has no security policy, so a sealed Codex completion still
      loads the user's MCP servers. Residual of `run-state-truth`, beside SEC-01: give completions
      the policy's MCP mode and `--ignore-user-config`.
- [x] **A refused `phax resume` should leave the run as it was.** Closed by `run-state-truth`: the
      restart checks run before `RunResumeRequested`. Before it, `RunResumeRequested` moved the
      run to `running` before the start preflight re-checks it. A refusal (exit 11) then reaches the
      `RunFailed` guard in `executePlan`, and the run becomes `failed`, which `resume` refuses for
      good until `phax reset-phase`. This holds for every re-check: MCP file, records clone,
      provider, plan sections, and since PR #151 the interactive, oracle and Model-reason
      refusals. Run the preflight before the transition, or treat its refusals as a pause, and
      assert the state and last error are unchanged.
- [x] **The plan auditor's answer carries `$schema`.** Closed by `small-fixes-0-52` (#347)
      (`plan-audit-request`, `plan-audit-report`).
- [ ] **The brief at plan authoring** — still unspecced: the same verb as the phase brief, at an
      earlier moment.

Deferred from `schemas-package` with the author (2026-09-29): **a Standard Schema export** per
format (only if a consumer needs to hand the schemas to a non-Effect validator; the cockpit
parses with Effect, losslessly); **deterministic JSON Schema annotations** for hand-written
filters — one source per rule, and cross-field checks registered by id so the build writes the
same list into the schema (`x-phax-checks`) — for non-TypeScript readers only.

## Records consumers (the substrate shipped in 0.9)

- [ ] First consumer: **compliance review as diff-vs-intent evidence.** Today it compares the
      diff against the extracted plan; the transcript adds *how* the phase got there — files read
      versus files claimed, approaches abandoned, the point of drift. Needs no distribution
      answer (the review runs on the machine that ran the phases), so it is the cheapest thing to
      build on top. The per-phase `verifiedSurfaces` manifest field (since 0.10) is queryable
      across runs, but nothing queries it yet; `records activity` / `recap` / `dispatch`
      cross-run summaries stay deferred (see *Longer horizon*).

## Spec candidates, deliberately not written yet

- [ ] **Oracles provider: the oracle's own quality** (raised 2026-10-23, out of `test-strategy`'s
      scope). The provider checks that an oracle phase's tests fail on their assertion, not on a
      crash or an import error; that table and generator files are oracle files, frozen like the
      tests; and that property tests run on a fixed seed. No brief yet.
- [ ] **OpenSpec-inspired ideas — brainstorm before speccing.** Captured 2026-09-01 in
      `docs/ideas/openspec-inspired-ideas.md` from the OpenSpec comparison
      (https://phax.run/compare/openspec-vs-phax/). Three pistes: living specs describing current
      system behavior with requirement deltas folded back at `phax artifact complete`;
      requirement-level traceability on top of the file-level reconciliation; an explicit
      explore step before `phax-spec`. Brainstorm the first piste before writing anything, and
      build on the spec approval record rather than beside it.
- [ ] **Prune follow-ups, from the first real `--all --dry-run` (2026-10-04).** The author keeps
      every archived run until phax-cockpit is up. Of `~/.phax/archive` (phax namespace), ~70 GB are
      archived worktrees and 0.3 GB the run folders the cockpit reads; `phax/records/v1` holds
      per-phase files only, not the run-level ones. Ideas: a lighter step that frees an archived
      run's worktrees but keeps its run folder and entry; the run-level files in the records;
      prune recognising a commit already on main under another hash (`git cherry`); a compact
      branch list and a dry-run total line. One kept commit never landed: `48df09a8` (the
      diagnostics step must print `{ "diagnostics": [] }` on success) — restore that README
      sentence before any `--force`.
- [ ] **`phax autopilot` — the lifecycle driven in a loop from a corpus.** Raised 2026-09-15,
      captured in `docs/ideas/autopilot.md`. Explicitly after 1.0: a deterministic supervisor
      (not a master agent) over roadmap → spec → decide → plan → lint → approve → run → land →
      loop, framed by a frozen `autopilot.md`. Needs a roadmap artifact, a decision policy,
      budget/stop conditions and a machine-distinguishable approval. First target: the steme CLI
      from its corpus.
- [ ] **Library readiness, then local and cloud modes** — `docs/ideas/local-and-cloud-modes.md`
      (2026-09-22/23). After 1.0, beside autopilot. The consumption form is decided: a
      **library** (`app` + `ports` exported, adapter sets shipped by phax, the CLI one entry
      adapter among others), never a daemon, never the binary. Readiness checklist surveyed
      2026-09-23: `exports` and one barrel per layer with `knip` enforcing privacy; a single
      `LocalLive` composition root; **two missing ports — `Clock` and `Ids`, reusing Effect's
      `Clock`/`Random`**; **`app` modules importing `node:fs` directly, bypassing `FileSystem`**
      (fix first, then let the architectural guard forbid it); environment reads behind a host
      port; the file lock under a long-lived host; no exit-code mapping in `app`. Then the cloud
      adapter set.
- [ ] **Two gates on the change** — `docs/ideas/change-gates-from-the-harness.md` (2026-09-22): a
      per-phase reviewable-unit diff budget, and a `plans lint` rule refusing a phase that plans
      both a file and its oracle (with oracle files read-only to the phase session unless
      declared oracle-authoring). The second is what makes `review-as-plan` safe against an agent
      editing the test that judges it.
- [ ] Preview manifest — `phax.json` declares how to preview a finished run (per-project-type
      discriminated union: web / cli / lib). Write it when desktop work starts; nothing consumes
      it before then.
- [ ] Desktop app (review-by-trajectory cockpit) — stays in `docs/ideas/desktop-app.md` until
      specs 21–24 land: by its own rule the desktop only wraps existing CLI surface. With 23 and
      24 parked, this is parked for as long as they are.

## Approved specs — parked

- [ ] `docs/specs/2608091526-batch-execution-disjoint-plans.md` — parallel disjoint plans,
      incremental ordered merge, terminal gate on the integration result, published as GitHub
      stacked PRs (`gh stack`) with a single-integration-PR fallback. The largest piece of work
      left; consumes 21 + 22. Plan it with `phax artifact new plan <slug> --spec <path>`.
      (`phase-decision-requests` was abandoned 2026-11-05: runs stay autonomous.)

### Approved plan with no active spec


### Housekeeping

- [ ] The louloupapers `phax.json` is pre-spec-15 and the CLI refuses to load there (registry
      sweep, 2026-09-04). Migrate it before running phax in louloupapers again (its two runs were
      archived from the phax repo by qualified name, followed by a manual `git worktree prune` in
      that repo — cross-project archive only prunes the current repo).

## Longer horizon (unspecced, revisit deliberately)

- [ ] **`isolated` mode in a microVM — a spike, to brief (operator, 2026-11-25; two candidates since
      2026-12-04).** The agent CLI, its commands and the gate run in a microVM. Requirement: the coding agents'
      paid plans keep working, Codex Plus and Pro included.
      **Lead candidate: Docker Sandboxes** (https://www.docker.com/products/docker-sandboxes, the `sbx` CLI,
      v0.53–0.55 on 2026-12-04, docs at docs.docker.com/ai/sandboxes). A microVM per sandbox with its own kernel
      and Docker Engine, no Docker Desktop needed, macOS/Linux/Windows. Credentials stay on the host behind a proxy:
      the guest sees a placeholder and the proxy injects the real key per domain (`x-api-key` on
      `api.anthropic.com`); `sbx secret set openai --oauth` runs the ChatGPT OAuth flow on the host, tokens in the
      OS keychain, which may answer the Codex Plus/Pro question below without a token in the guest. The host
      directory is mounted at the same absolute path (phax's worktree paths hold). Network deny by default,
      `sbx policy allow network <host>`, Locked Down / Balanced presets. `sbx exec` runs in the foreground only.
      What it costs: a closed-source binary from one vendor, pre-1.0 and moving fast (the dominant loss against
      smolvm); org-wide policies are Docker's paid AI Governance tier (per-sandbox `sbx policy` should suffice);
      `sbx run` defaults agents to skip-permissions, so phax drives `sbx exec` with its own flags and
      `security.json` records the posture it really ran under. The spike's questions for it:
      1. **Claude subscription**: the docs say `/login` inside the sandbox. Does the OAuth token stay in the
         guest, or does the host proxy hold it as for OpenAI? (Claude in Chrome is documented as using "your
         stored Claude OAuth login without exposing the token inside the sandbox".) Ask this first: a host-held
         token removes the paid-plan objection that put `secure-mode-sandbox` (`srt`) ahead of this item.
      2. **Git worktrees**: a worktree's `.git` file points into the main checkout's `.git/worktrees/`. Can the
         main `.git` be mounted as a second workspace, read-only (the agent never writes the repository's
         `.git`)?
      3. **Shim transparency**: `sbx exec` without `-it` — argv, piped stream-json, exit codes, signals.
      4. **Vibe**: no built-in kit; a custom kit (YAML) with its own `credential@1` capability for the Mistral key.
      5. **A full gate's time** in the guest, with a Linux `node_modules` and a pnpm store kept across phases.
      **Open-source fallback: smol machines** (https://github.com/smol-machines/smolvm, the `smol` CLI and
      `smolmachines` SDK, Apache-2.0, v1.37.x on 2026-11-25): libkrun microVMs on Hypervisor.framework or KVM,
      network off by default with `--allow-host` (the June spike, plan abandoned 2026-11-25, confirmed it blocks a
      hard-coded IP), hypervisor-enforced read-only mounts, credentials as placeholders the guest cannot read,
      long-lived machines with `machine exec`. A Linux `node_modules` on the guest's disk over the mounted worktree,
      a pnpm store kept across phases. Its three credential questions:
      - **Claude**: `claude setup-token` (a one-year token billed to the subscription, read from
        `CLAUDE_CODE_OAUTH_TOKEN`, documented for CI and scripts) behind a credential placeholder: does
        `claude -p` in the VM make a real request on the subscription? (Its header and hosts are not documented;
        the usage terms reserve subscription OAuth to "ordinary use".)
      - **Vibe**: its API key is the paid plan (Mistral: "the same key works … with a paid plan"), behind a
        placeholder.
      - **Codex Plus and Pro**: Codex access tokens exist only for Business and Enterprise, so the path is
        `codex login --device-auth` once in the VM, its tokens on a volume kept per machine, refreshed and written
        back by Codex inside the guest. For the spec: (A) that, accepting a token readable inside the VM (egress
        limited to OpenAI's hosts), or (B) Codex stays in `secure` on the host under its own Seatbelt sandbox, the
        only provider without the VM. Never mount the host's `~/.codex`.
      Also for smolvm: shim transparency (argv, stream-json, exit codes, signals, TTY), the image with the CLIs
      baked in and whether it now composes with `--allow-host` (it did not in 1.3.2), and a full gate's time in
      the guest. A lead kept aside, for either candidate: the agent CLI on the host with only its Bash commands sent into the VM through
      `CLAUDE_CODE_SHELL_PREFIX` (documented for logging; it also wraps shell hooks and stdio MCP startup).
- [ ] **A Claude Code plugin for phax, after the 1.0 freeze.** Raised 2026-10-08. Ship phax's
      skills (`phax-planning`, `phax-spec`, the `phax-decide-*` skills) as one plugin instead of
      copies under `~/.claude/skills/`, with a small mod for the operator's interactive session:
      a pane with the live run (phases, gate attempts, a pause, the PR link, read from
      `~/.phax/runs`) and `/phax` commands that run without a model turn. Mods draw nothing in
      `claude -p`, so this is for the operator's session, not the phases. Distribution, in order:
      a `.claude-plugin/marketplace.json` in this repository (`claude plugin marketplace add
      lbdremy/phax`); then Anthropic's directory through the developer portal
      (`claude.ai/directory/manage`, paid plan, reviewed); and a hint from `phax init` to install
      it. Docs: `https://code.claude.com/docs/en/plugins/publish`.

Reading of the data-engineering article, second pass (2026-08-10): phax already sits on the
right side of lesson 1 (deterministic orchestration, probabilistic nodes) and lesson 2
(extract/transform/load separated; the handoff "loaded" by one phase is the context "extracted"
by the next); spec 22 *is* lesson 3 applied. The gaps it named, updated 2026-08-21: the durable
context layer's substrate exists (run records travel on `phax/records/v1`), so the remaining gap
is the *consumer*, not the storage; the plan DAG is analyzed but not executed (spec 24); and
staleness propagation stops at one hop.

- [ ] Cross-run durable context layer — feed phax's registered providers from phax's own run
      history (handoffs, deviations, final reports) instead of leaving the archive a filing
      cabinet. The record travels, so the layer can be **shared, not local**. The raw material
      that already exists and is still unread is the per-phase `verifiedSurfaces` manifest field.
      The plan auditor could read the same history.
- [ ] Staleness propagation depth — spec 22 stops deliberately at one hop (spec → plan). The
      same record/fingerprint/footprint mechanism could later cover any derived artifact
      (reviews, reports, generated docs).
- [ ] Desktop as role-shaped interfaces, not an augmented chat — one interface per participant
      over the intention↔evidence graph: approval screen showing what the approval commits to
      (ground, footprint, dependents), staleness dashboard (spec 22), run inspection (run records
      as raw material).
- [ ] Derived spec views — regenerate a readable spec from the E2E tests on demand (a computed
      report, never a maintained file).
- [ ] Raise-and-continue "assumption" variant for decision requests — excluded from spec 23 v1 on
      purpose; revisit only if real runs show over-blocking.

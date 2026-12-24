---
status: Completed
source-spec: docs/specs/2612221342-security-small-fixes.md
completes-spec: true
approved:
  date: 2026-12-23
  baseline: "34e8126"
---
# Security small fixes

This plan implements the whole of spec security-small-fixes: the run lock's process identity and owner token (§5.1–5.7), a skill-edit hook that checks the edited path itself (§5.8–5.10), a private state root (§5.11–5.12), Vibe's prompt kept out of argv and out of the error log, and the agent_paths profile refused before Vibe starts (§5.13, §5.14, §5.29), control characters stripped from text output (§5.15–5.16), linear whitespace handling and capped agent text (§5.17–5.18), an audit toolkit that fails closed (§5.19–5.22), publish adopting only its own pull request and rooted git for finding post and records (§5.23–5.24), mcp.allow resolved against the main checkout, Codex completions without user MCP, mentions beside backticks and the validate submodule note (§5.25, §5.26, §5.28, §5.30), a required routing filter (§5.27), and the documentation (§5.31, §5.32, §11, docs/upgrading.md).

The work is cut by the surface it ships. Each surface is an acceptance pair: an acceptance phase freezes that surface's criteria as tests marked `it.fails`, and the next phase makes them pass. A criterion that already holds on today's main cannot be an expected failure, so it is tested in-phase in its passing phase: the hook's allow for the granted file, publish adopting its own pull request (case a), the input "`a` @victim", the absence of `renew`, which is a type test, the routing filter, which is also a type test, and the docs. The routing filter and the docs are single phases.

Every acceptance phase follows the run-robustness lessons. Before its commit it removes its markers locally, runs its tests, checks that each one fails on its assertion for the reason its criterion names, records each failure line in the handoff, and then restores the markers. Tests start child processes only through `tests/helpers/boundedSpawn.ts`, guard indexed access with `if (x === undefined) throw`, and build all state in temporary directories. No test reads a real `~/.phax`, `~/.claude`, `~/.codex`, `~/.vibe` or the global git config. No phase edits `NEXT_STEPS.md`, and `--json` output is never stripped.

## Guard lifts

One lift, which the operator merges on main before `phax run`. In phase-10, `src/app/costLedger.ts` stops writing to `process.stderr`: its warning goes through the OutputPort. That trips the honesty check "app process-write allowlist entries are kept honest by still writing to the process" in `tests/unit/architecturalGuards.test.ts`, which is protected. The lift goes in that file:

```ts
// Lifted for the security-small-fixes run: phase-10 routes costLedger's ledger-write warning through
// the OutputPort, so the file stops writing to the process. The restore after the run removes this
// list, its `continue`, and the costLedger.ts entry of APP_PROCESS_WRITE_ALLOWLIST.
const APP_PROCESS_WRITE_PENDING_REMOVAL: ReadonlyArray<string> = ["src/app/costLedger.ts"];
// in "app process-write allowlist entries are kept honest…", first line of the loop body:
if (APP_PROCESS_WRITE_PENDING_REMOVAL.includes(rel)) continue;
```

On main the lift is a no-op, because costLedger still writes there. The restore after the merge deletes the `src/app/costLedger.ts` entry, which leaves `APP_PROCESS_WRITE_ALLOWLIST` as an empty `new Map<string, string>()`, and removes the pending list and its `continue`. Then the operator runs the guard file, `pnpm test:type` and `pnpm lint`.

No other lift is needed. No phase adds a format id, freezes a history shape, changes a published JSON schema, or brings a `src/` module into the schemas package closure. The agent-text caps are checked after decode, outside the schemas, and the new `gh pr list` decoder is a `src/schemas/` module that the package does not export. No phase adds a direct-I/O cli module, reaches the user's home directory (Vibe's `~` is expanded with the home that store roots already receive), or imports the identity `NodeFileSystemLayer` anywhere new.

## Gate profile

`standard`

## Required commands

- (none)

No new command. Phases run single test files with `pnpm test <files>` (the standard profile's `pnpm test` step). Help output is regenerated with `pnpm gen:usage-spec` and `pnpm docs:cli` (in `security.agentCommands`), but only if a phase changes a help string, which none plans to. No phase runs `git rm`, `git mv`, `run-audit.sh` outside a test, or the real Vibe, Claude Code, Codex, gh, semgrep, gitleaks, osv-scanner or npm audit.

## Technical arbitrations

- Start-time probe (q-lock-identity: start-time). `src/ports/lock.ts` gains a `ProcessProbe` with two operations. `signal(pid)` answers `running`, `absent` or `denied`. `startedAt(pid)` answers an opaque start-time reading, or null. `makeNodeLockLayer(stateRoot, { probe })` takes the probe, and `src/infra/processProbe.ts` implements it. `signal` sends signal 0: ESRCH means `absent`, and EPERM or any other error means `denied`, which counts as alive. On Linux, `startedAt` reads field 22 (starttime) of `/proc/<pid>/stat` as `linux:<ticks>`. On other platforms it runs `ps -o lstart= -p <pid>` (execFile with an argument array, LC_ALL=C, a 2 s timeout) as `ps:<text>`. Any error gives null. The lock file gains two required keys: `pidStartedAt`, the reading or null, and `owner`, a random UUID. A lock is stale only when its pid is absent, or when both readings are non-null and differ. A null reading on either side counts as active, so a failed probe falls back to the operator-clears refusal. Age no longer counts. Loss accepted: a pid reused when no start time could be read holds the lock until the operator deletes the file. Tests use a fake probe and read the real process table only for the test's own pid.
- Skill-edit hook. Each handler's command is `LC_ALL=C PHAX_GRANT='<absolute granted path, shell-quoted>' /usr/bin/awk '<embedded program>'`. The program is a small POSIX awk JSON reader with no tool beyond awk, which ships at /usr/bin/awk on default macOS and Linux installs. The absolute path means a planted `awk` on PATH is never run. The grant comes through ENVIRON, because `-v` would rewrite backslashes. The program reads all of stdin and parses it as one JSON value. It prints the allow decision only if the top-level `tool_input` holds exactly one `file_path` string, and that decoded value equals ENVIRON["PHAX_GRANT"] byte for byte. Any syntax error, missing key, duplicate key or non-ASCII `\u` escape prints nothing. A `"file_path"` that appears only inside a string value (such as `new_string`) or under another key never counts. The comparison is exact equality, so a granted directory never equals a file beneath it (§5.10), with no filesystem check. Claude Code's `if` field stays as a second filter. The input carries the edit's content, which can be hundreds of kilobytes, so the program walks it in time linear in its length. Each stdin line is kept as its own array element, never concatenated into one string. A cursor moves over the lines, and each line is split into an array of characters once, with `split(line, C, "")`, when the cursor reaches it. A line boundary reads as a newline. The program reads one character at a time by index, and never rebuilds the remaining input with `substr` or appends the input one character at a time. A string the program does not need (any value but a candidate `file_path`) is skipped without being built. A key or candidate value it does build is capped at 4096 bytes, past which it is undecodable. Nesting deeper than 64 is a syntax error. If `split` with an empty separator does not give one element per character (an awk that lacks it), the program prints nothing. Loss accepted: the hook runs a hand-written parser, which fails closed (the edit is refused) on any JSON it does not understand and on any path longer than 4096 bytes.
- File modes (q-state-upgrade: on-open). The fs port keeps its `WriteModeOptions` and gains `tightenPrivate(path)`. The node adapter's `makeRootedNodeFileSystemLayer(root, { privateRoot })` gives every directory it creates at or under `privateRoot` mode 0700, and every file it writes there mode 0600. It sets these with an explicit chmod after creating each one, so the umask never matters, and it also tightens `privateRoot` itself when that grants group or other access. `makeRepoRootedFileSystemLayer(config)` passes `config.stateRoot`. The infra modules that write in phase folders directly (lock, agent error log, provider transcripts, Vibe export directory, session writer) go through the shared `src/infra/privateFiles.ts`. The on-open tightening of §5.12 runs in `readRunStatusForWrite(runPath)` (`src/app/runStatusStore.ts`), the entry check of every writing command, through `fs.tightenPrivate(runPath)`, before it reads. It does nothing when the folder already grants no group or other access. So no fs call lands in app, domain or cli. The test pool is vitest's default forks pool (vitest.config.ts sets none), where `process.umask(0o022)` can be set in `beforeEach` and restored in `afterEach`. Because modes are set by chmod, the result is the same under any umask. Loss accepted: files that git or the agent write inside worktrees keep their own modes. They sit under the 0700 state root, which other users cannot traverse.
- Agent text caps (§5.18). These are checked after decode, in the app, where a code review session's answer is read: `findings[].message` at most 4000 characters, `findings[].suggestion` at most 4000, and `findings[].file` at most 1024 (`src/domain/review/agentTextCaps.ts`). An answer over a cap is refused the way a malformed answer is, with a message naming the field path and the limit, so the corrective resume applies. No persisted format, history shape, `next` snapshot, behaviour-corpus case or published JSON schema changes, so no guard lift. Loss accepted: the limit is not declared in the published answer schema, so a provider's native structured output does not know it in advance.
- npm-pack.json is no longer written. No check reads it, and the publish-surface check reads the text packlist. Loss accepted: nothing; the file was never consumed.
- Linear-time tests (§8, ac-regex-linear). First, each test runs one call on 20k characters and fails at once if it takes more than 50 ms. This keeps a quadratic function failing in well under a second, instead of the 5–20 s a 100k or 200k call would take. Then each measurement takes the best of 7 runs at 100k and at 200k, with and without one embedded newline. The test asserts best(200k) < 100 ms and best(200k) ≤ 3 × max(best(100k), 5 ms). The best-of-7 drops slots where the machine stalled, and the 5 ms floor keeps the ratio meaningful when both timings are near zero. A quadratic function still misses both bounds by orders of magnitude. Loss accepted: a function that is linear but slow (over 100 ms per 200k) would fail. None of these is close.
- Routing filter (§5.27). `resolveModel(request, routing, providerCfg, securityFilter)` makes its fourth parameter required. The named unfiltered choice is `unfilteredRouting(reason: UnfilteredRoutingReason)` in `src/domain/routing/resolve.ts`, where `UnfilteredRoutingReason` is the literal union `"catalog-preflight"`, each member documented with its reason. Call sites after the change: estimatePlan.ts ×2, executePlan.ts ×3, restartCheck.ts and runPreflight.ts keep their `securityFilterFor(policy)`. reviseArtifact.ts, artifactNew.ts, review.ts ×2 (which pass allow-all today) and agent.ts (which passes none) pass `securityFilterFor(<the policy of the session they start>)`. decide/model.ts takes the filter as a parameter, and its caller passes `securityFilterFor(<the decide session's policy>)`. routing/preflight.ts passes `unfilteredRouting("catalog-preflight")`: it reports catalog resolution for lint and preflight messages, starts no session, and runPreflight applies the security filter before any phase runs. Loss accepted: nothing changes today, because every provider has a strong jail.
- Vibe prompt (q-vibe-prompt: in-scope-if-supported). The operator read Vibe 3.2.7 on 2026-12-22. Session and completion argv carry `-p` with no text as their last argument, and phax writes the prompt to Vibe's stdin, then closes it. No prompt is written to disk, so no prompt file needs a mode or cleanup. The agent error log then holds no prompt text, because argv no longer carries it. No phase runs the real Vibe. Loss accepted: this relies on the operator's reading of Vibe's stdin form. If an installed Vibe disagrees, its sessions fail visibly; they do not run unconfined. The 3.2.1 floor is unchanged.
- Codex completions (§5.28). A sealed completion has no tools, so `buildCodexCompletionArgs` always adds `--ignore-user-config` and never an `mcp_servers` override. That is the `disabled` MCP mode, whatever the session policy's mode. Loss accepted: no allowlisted MCP server reaches a completion, which is what sealing means.
- Text output. A pure `stripControlCharacters` (`src/domain/text/controlCharacters.ts`) removes the §4 set: C0 except \n and \t, DEL, C1, and the bidi controls. The runner (`src/cli/commandLibrary/commander/run.ts`) applies it to every stdout and stderr write in text mode, and to neither stream under `--json`. main.ts's defect line goes through `processIo` and is stripped. Its flush moves into processIo.ts, so `process.stdout`/`process.stderr` writes remain only in processIo.ts and usage.ts. costLedger's warning goes through an `output: OutputPort` passed in `InvocationCostOptions` (this needs the guard lift).
- Vibe agent_paths. `storeRoots` exposes Vibe's config path (`<vibe home>/config.toml`) beside the accept-edits override path. Before a confined session spawns, a pure reader (`src/domain/session/vibeAgentPaths.ts`) reads a top-level `agent_paths` string array from that file's text. The reader is hand-written because the repository has no TOML library. `~` expands with the home store roots received, and a relative entry resolves against the Vibe home. If any listed directory holds `accept-edits.toml`, the session is refused with the existing `vibeAcceptEditsOverrideRefusal(path)`. An `agent_paths` key the reader cannot read also refuses the confined session, naming the config file. Loss accepted: an unusual but valid TOML spelling of agent_paths refuses a confined session until the operator rewrites it plainly.
- Publish adoption (§5.23). The GitHub port's `findPullRequestForBranch` returns every candidate as `{ url, state, isCrossRepository, headRepositoryOwner, headRefOid }`, decoded through a `src/schemas/` decoder of `gh pr list --json url,state,isCrossRepository,headRepositoryOwner,headRefOid`. A pure `adoptablePullRequest(candidates, pushedCommit)` (`src/domain/publish/adoption.ts`) picks the first candidate that is OPEN, not cross-repository, and at the pushed commit. Without one, publish creates a new pull request. The pushed commit is the final branch head read through the Git port.
- Old-format locks are handled only by the lock-legacy refusal (no shim). An old-format lock whose pid is absent is taken over. One whose pid is running or denied is refused, naming the lock file and the remedy of deleting it once that process has exited. `renew` is removed from the port, the adapter and the fake.

---

## phase-01 — Freeze the run lock's acceptance tests {#phase-01-lock-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5.
**Acceptance phase:** passed by phase-02
**Acceptance test files:** `tests/unit/lockIdentity.test.ts`

Freeze, as expected-failure acceptance tests, the lock behaviour the spec asks for: a live process keeps its lock whatever its age, a reused pid loses it, EPERM counts as alive, release leaves a foreign lock in place, and an old-format lock is refused while its pid runs.

### Detailed instructions

- Stub in `src/ports/lock.ts` (types only; LockFile and LockOps unchanged): export `type PidSignal = "running" | "absent" | "denied"` and `interface ProcessProbe { readonly signal: (pid: number) => Effect.Effect<PidSignal>; readonly startedAt: (pid: number) => Effect.Effect<string | null> }`, with doc comments. `signal` is the answer to signal 0. `startedAt` is an opaque reading of the process start time, compared only for equality, or null when it cannot be read.
- Stub in `src/infra/lock.ts`: change the signature to `makeNodeLockLayer(stateRoot: string, options?: { readonly probe?: ProcessProbe })`. Drop the `staleThresholdMs` parameter, which no caller passes, and keep the 30-minute constant inside for now. The stub ignores `probe`, and behaviour is otherwise unchanged. Callers in src/ pass one argument and need no change.
- Create `tests/unit/lockIdentity.test.ts`. Each test uses a fresh `mkdtempSync` state root. The test writes the lock file itself at `<root>/locks/<key>.lock` with `JSON.stringify(lock, null, 2)`, and builds a fake probe inline from two maps (pid → PidSignal, pid → reading). It runs effects with `Effect.runPromise(... .pipe(Effect.provide(makeNodeLockLayer(root, { probe })), Effect.result))`, or whichever form gives the success or failure to assert on.
- A new-format lock written by the tests has the keys `runKey`, `pid`, `pidStartedAt` (string), `owner` (string), `status` ("active"), `createdAt` and `updatedAt`. This freezes the field names of the spec's §6 surface.
- Test ac-lock-live-old: a lock with pid `process.pid`, pidStartedAt "start-A", owner "owner-other", and createdAt/updatedAt 31 minutes ago. The probe says `running` and "start-A". Run `withRunLock(key, <effect that removes a stand-in worktree directory>)` from `src/app/lock.ts`. Assert that it fails with a LockConflictError (check `_tag`) whose message contains the pid, that the lock file's bytes are unchanged, and that the stand-in directory still exists.
- Test ac-lock-reused: a lock with pid `process.pid`, pidStartedAt "start-old", owner "owner-old" and fresh timestamps. The probe says `running`, and "start-new" for every pid. `acquire(key)` succeeds. The file then decodes with pid `process.pid`, pidStartedAt "start-new", and an owner that is a non-empty string different from "owner-old".
- Test ac-lock-eperm: a new-format lock with pid 2000000000 (no such process exists, so the real signal 0 gives ESRCH). The probe says `denied`, and gives the recorded reading. `status(key)` answers `kind: "active"`.
- Test ac-lock-release: a new-format lock with owner "owner-other" and pid `process.pid`, written by the test. Call `release(key)` on a layer that never acquired it. The file still exists, with its original bytes.
- Test ac-lock-legacy: an old-format lock with only `runKey`, `pid: process.pid`, `status`, `createdAt` and `updatedAt`, 31 minutes old. The probe says `running`. `acquire(key)` fails with a LockConflictError whose message contains the lock file's absolute path and the word "delete", and the file's bytes are unchanged.
- Mark every test with `it.fails` (the marker that examples/vitest-acceptance reads), never `skip`, `todo` or `only`. Give each test a distinct title naming its criterion id.
- Before committing: change each `it.fails` to `it` locally and run `pnpm test tests/unit/lockIdentity.test.ts`. Check that every test fails on its assertion for the reason its criterion names: the lock is taken over, acquire is refused, the status is stale, or the file is deleted. A failure caused by a missing export, a type error or a timeout is the wrong reason. Copy each failure line into the handoff, restore the markers, and run the file again: it must pass.
- Never use `!`. Guard indexed access with `if (x === undefined) throw new Error(...)`. Start no child process.

### Planned files to create

- `tests/unit/lockIdentity.test.ts`

### Planned files to edit

- `src/ports/lock.ts`
- `src/infra/lock.ts`

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: the lock adapter (infra) needs to know whether a pid lives and which process holds it. Producer: a ProcessProbe declared in the lock port. The shape is frozen by these tests: `signal(pid)` answers running, absent or denied, and `startedAt(pid)` answers an opaque string or null.

### Test strategy

- a 31-minute-old lock whose pid and start time match a running process stays held, its file and the worktree stand-in untouched — medium · example · LockConflictError naming the pid, lock bytes and stand-in directory before and after · acceptance · ac-lock-live-old
- a lock whose running pid has another start time is replaced by one carrying the new reading and a new owner — medium · example · decoded lock file after acquire · acceptance · ac-lock-reused
- a lock whose pid probe answers denied (EPERM) is active — medium · example · status kind active · acceptance · ac-lock-eperm
- release leaves a lock written under another owner token in place — medium · example · lock bytes before and after release · acceptance · ac-lock-release
- an old-format lock whose pid runs is refused, naming its file and the delete remedy — medium · example · LockConflictError message and unchanged lock bytes · acceptance · ac-lock-legacy

### Implementation order

1. Add the ProcessProbe types to src/ports/lock.ts.
2. Change makeNodeLockLayer's signature in src/infra/lock.ts.
3. Write the five tests and mark them.
4. Unmark locally, confirm each failure reason, restore the markers.

### Excluded scope

- Any change to lock behaviour, the LockFile schema, LockOps or renew (phase-02).
- The node process probe (phase-02).
- File modes of the locks directory (phase-06).

### Verification

With the markers removed locally, each of the five tests fails on its own assertion against today's lock adapter. With them restored, `pnpm test tests/unit/lockIdentity.test.ts` passes.

### Expected handoff content

The exact ProcessProbe and PidSignal declarations, and the new makeNodeLockLayer signature. Each test's title and the failure line observed with its marker removed. Any deviation from the planned files, with the reason.

### Commit subject

`test(lock): freeze the process-identity lock acceptance tests`

### Commit body

Add expected-failure acceptance tests for the run lock: a live old lock stays held, a reused pid is stale, EPERM is alive, release keeps a foreign lock and an old-format lock is refused while its pid runs. Stub the ProcessProbe port type and the probe option of makeNodeLockLayer so the tests compile and fail on their assertions.

---

## phase-02 — Decide lock liveness by process identity and owner token {#phase-02-lock-identity}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5. Its effort is high because it designs a per-OS process probe and a fail-closed lock classification that no code in the repository shows yet.

A run lock records its holder's start time and an owner token, so a live run keeps its lock however long it runs, a reused pid loses a dead run's lock, EPERM counts as alive, release never deletes another process's lock, an old-format lock is refused while its pid runs, and the lock port no longer has renew.

### Detailed instructions

- In `src/ports/lock.ts`, LockFileSchema gains two required keys: `pidStartedAt: Schema.NullOr(Schema.NonEmptyString)` and `owner: Schema.NonEmptyString`. Add a module-private legacy decoder of the old five-key shape, used only to name the pid of an old-format lock. LockStatus's stale reason becomes `"pid_dead" | "pid_reused"`, and `expired` is removed. Remove `renew` from LockOps.
- Create `src/infra/processProbe.ts` exporting `nodeProcessProbe: ProcessProbe`. `signal`: `process.kill(pid, 0)` succeeding gives `running`, ESRCH gives `absent`, and EPERM or any other error gives `denied` (fail closed). `startedAt`: on `process.platform === "linux"`, read `/proc/<pid>/stat`, take the text after the last `)`, split it on spaces, and return `linux:<starttime>` (field 22 of the whole line). Elsewhere, run `ps -o lstart= -p <pid>` with execFile and an argument array, env `{ PATH: process.env.PATH, LC_ALL: "C" }`, and a 2000 ms timeout, and return `ps:<trimmed stdout>`. An error, a timeout or an empty answer gives null. Never fail the Effect.
- In `src/infra/lock.ts`, `makeNodeLockLayer(stateRoot, options)` defaults `probe` to `nodeProcessProbe`, and keeps a per-layer Map of key → owner token for the locks it acquired. Delete the 30-minute constant and every age check.
- Classification. First decode as the new format. If the pid is `absent`, the lock is stale with reason `pid_dead`. Otherwise (running or denied), read `startedAt(pid)`. If the recorded reading or the current one is null, the lock is active (fail closed). If they differ, it is stale with reason `pid_reused`. If they are equal, it is active. If only the legacy decoder reads the file: an `absent` pid is stale (`pid_dead`), and any other answer is refused by acquire with the legacy message. A file neither decoder reads keeps today's refusal.
- acquire writes `{ runKey, pid: process.pid, pidStartedAt: <startedAt(process.pid)>, owner: crypto.randomUUID(), status, createdAt, updatedAt }` with the existing "wx" create. On a stale lock it removes the file and retries once, as today, and it remembers the owner token. A conflict for an active new-format lock uses `lockHeldMessage(key, pid)`; for a legacy lock whose pid runs, it uses `legacyLockHeldMessage(key, pid, lockPath)`.
- release reads the lock file. It removes the file only when the file decodes in the new format with an owner equal to this layer's token for the key, then forgets the token. Otherwise it leaves the file in place.
- In `src/domain/errors.ts`, change `lockHeldMessage` to "run `<key>` is locked by process <pid>, which is still running". Add `legacyLockHeldMessage(key, pid, lockPath)`, which gives "run `<key>` is locked by process <pid>, which is running, and its lock predates process tracking." then, on a second line, "If that process is not phax, delete <lockPath> and retry." Follow the write-docs skill for both refusals.
- Remove `renew` from `src/infra/fakes/lock.ts` and from `tests/integration/enterPhaseStop.test.ts` (the object that wraps the fake). Make the fake's `status` and `acquire` give the new LockStatus variants.
- Update every consumer of LockStatus reasons. Grep `expired` and `pid_dead` under src/: `src/cli/definitions/unlock.ts` and `src/cli/definitions/ls.ts` are likely. Grep tests for the old wording "locked by pid" and update their expectations.
- Check by reading that `phax resume` and `phax reset-phase` map LockConflictError to exit 1, and say so in the handoff.
- In `tests/unit/lockIdentity.test.ts`, change every `it.fails` to `it`, and change nothing else in that file.
- Create `tests/type/lockPort.ts`: given a `LockOps` value, `// @ts-expect-error` on accessing `.renew` (ac-lock-no-renew). Create `tests/integration/processProbe.test.ts`. For the test's own pid only, `signal` answers `running`, and on darwin and linux two `startedAt` readings are equal and non-null. Add table tests to `tests/unit/lockIdentity.test.ts`? No: put them in a new `tests/unit/lockClassification.test.ts`, covering a lock acquired then released by the same layer (file removed), a dead-pid legacy lock taken over, a null current reading kept active, and a null recorded reading kept active.

### Planned files to create

- `src/infra/processProbe.ts`
- `tests/type/lockPort.ts`
- `tests/integration/processProbe.test.ts`
- `tests/unit/lockClassification.test.ts`

### Planned files to edit

- `src/ports/lock.ts`
- `src/infra/lock.ts`
- `src/infra/fakes/lock.ts`
- `src/domain/errors.ts`
- `tests/integration/enterPhaseStop.test.ts`
- `tests/unit/lockIdentity.test.ts`

### Optional files that may be edited

- `src/cli/definitions/unlock.ts`
- `src/cli/definitions/ls.ts`
- `src/app/lock.ts`
- `src/cli/definitions/resetPhase.ts`
- `src/cli/definitions/resume.ts`

### Boundary contracts

Producer: `src/infra/processProbe.ts` implements the ProcessProbe declared in `src/ports/lock.ts`. Consumer: `makeNodeLockLayer`, which classifies a lock from `signal` and `startedAt` and never from the lock's age. Consumers of LockStatus (`unlock`, `ls`) read the `pid_dead` and `pid_reused` reasons.

### Test strategy

- the lock port exposes acquire, release and status and no renew — small · example · @ts-expect-error on renew checked by pnpm test:type · in-phase · ac-lock-no-renew
- the node probe answers running for its own pid and reads a stable start time on darwin and linux — medium · example · signal running and two equal non-null readings · in-phase
- every combination of probe answer, recorded reading and format classifies as the rule says — medium · table · expected status per (signal, recorded reading, current reading, format) row · in-phase · ac-lock-reused
- a lock acquired and released by the same layer is removed — medium · example · lock file absent after release · in-phase · ac-lock-release

### Implementation order

1. Port: schema keys, legacy decoder, LockStatus reasons, renew removed.
2. Node probe in src/infra/processProbe.ts.
3. Lock adapter: classification, acquire, release, owner tokens.
4. Messages in src/domain/errors.ts.
5. Fake, consumers and tests that reference renew or the old reasons and wording.
6. Remove the acceptance markers, then add the in-phase tests.

### Excluded scope

- File modes of the locks directory and lock file (phase-06).
- A `phax unlock` change beyond adapting to the new reasons.
- Any back-compat read of the old lock format beyond the legacy refusal.

### Verification

The five acceptance tests in tests/unit/lockIdentity.test.ts pass without markers. `pnpm test:type` accepts the `@ts-expect-error` on renew. The probe test reads the test's own pid only.

### Expected handoff content

The final LockFile keys and LockStatus variants, the exported names of src/infra/processProbe.ts, the two refusal messages, how resume and reset-phase surface LockConflictError (with exit 1), and every file changed for the reasons or the wording. Any deviation from the planned files, with the reason.

### Commit subject

`fix(lock): decide run-lock liveness by process identity`

### Commit body

A run lock now records its holder's start time and an owner token. A lock whose pid runs with the recorded start time is active whatever its age, a reused pid makes it stale, EPERM counts as alive, release removes only the process's own lock, and an old-format lock is refused while its pid runs, naming the file to delete. The unused renew operation is removed from the lock port.

---

## phase-03 — Freeze the skill-edit hook's acceptance tests {#phase-03-hook-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5.
**Acceptance phase:** passed by phase-04
**Acceptance test files:** `tests/integration/skillEditHook.test.ts`

Freeze, as expected-failure acceptance tests, that the generated skill-edit PermissionRequest hook gives no allow decision for any path but the granted file, for missing or malformed input, for a granted path that appears anywhere but in tool_input.file_path, or for a file under a granted directory.

### Detailed instructions

- Create `tests/integration/skillEditHook.test.ts`. `root` is `realpathSync(mkdtempSync(...))`. Build the settings with `buildSkillEditGrantSettings(root, grants)` from `src/infra/providers/claudeSkillEditSettings.ts` and collect every handler's `command` from `hooks.PermissionRequest[0].hooks`. Guard each indexed access with `if (x === undefined) throw`.
- Run a handler with `boundedSpawn("/bin/sh", ["-c", command], { input, boundMs: SCRIPT_BOUND_MS, env: { PATH: "/usr/bin:/bin", HOME: <temp dir> } })` from `tests/helpers/boundedSpawn.ts`. A run prints the allow decision when its stdout, trimmed, parses as JSON with `hookSpecificOutput.decision.behavior === "allow"`. Write a helper `printsAllow(command, input)` in the test file.
- Test ac-hook-deny: grant `.claude/skills/x/SKILL.md`. For every handler (one per edit tool), and for each of these stdins, `printsAllow` is false: `{"tool_input":{"file_path":"<root>/.claude/skills/y/SKILL.md"}}`, `{"tool_input":{"file_path":"<root>/.claude/settings.json"}}`, `{"tool_input":{"file_path":"<root>/.claude/skills/x/SKILL.md.bak"}}`, `{"tool_input":{}}`, `{}`, `not json`, and the empty string. Use one `it.fails` per input row, from a table.
- Test ac-hook-deny, decoy rows: with the same grant, `tool_input.file_path` names `<root>/.claude/skills/y/SKILL.md`, and the granted path appears elsewhere. Build each input with `JSON.stringify`. (1) An Edit input whose `new_string` holds the text `"file_path":"<root>/.claude/skills/x/SKILL.md"` (so it is escaped inside the JSON string). (2) An input with another top-level key, `{"decoy":{"file_path":"<root>/.claude/skills/x/SKILL.md"}, "tool_input":{…}}`. (3) The same decoy object placed after `tool_input`. For every handler, `printsAllow` is false. One `it.fails` per row.
- Test ac-hook-dir: grant `.claude/skills/x`. With stdin `{"tool_input":{"file_path":"<root>/.claude/skills/x/SKILL.md"}}`, no handler prints the allow decision.
- Do not test the granted file's allow here, nor the large-input test (an Edit whose `new_string` holds 1 MB and whose `tool_input.file_path` is the granted file, allowed within a few seconds): today's constant echo already prints the allow decision for both, so neither can be an expected failure. phase-04 tests both in-phase.
- Mark every test `it.fails`. Before committing, remove the markers locally and run `pnpm test tests/integration/skillEditHook.test.ts`. Each test must fail because the allow decision was printed (today's `echo`), not because of a spawn error or a timeout. Copy each failure line into the handoff, restore the markers, and run the file again: it must pass.
- Start no process except through boundedSpawn. Read no real ~/.claude.

### Planned files to create

- `tests/integration/skillEditHook.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: Claude Code runs the hook command with the PermissionRequest JSON on stdin, and reads an allow decision from stdout. Producer: `buildSkillEditGrantSettings(worktreeRoot, grants)`. The stable shape is the settings object (`hooks.PermissionRequest[0].hooks[].command`) and the stdout decision.

### Test strategy

- a hook prints no allow decision for another path, a suffixed path, a missing file_path, an empty object, non-JSON or empty stdin — medium · table · stdout without the allow decision per input row · acceptance · ac-hook-deny
- a granted path that appears only inside new_string or under another top-level key, while tool_input.file_path names another file, yields no allow decision — medium · table · stdout without the allow decision per decoy row · acceptance · ac-hook-deny
- a grant naming a directory allows no file beneath it — medium · example · stdout without the allow decision · acceptance · ac-hook-dir

### Implementation order

1. Write the helper that runs a handler command.
2. Write the deny table, the decoy rows and the directory test, marked.
3. Unmark locally, confirm each failure reason, restore the markers.

### Excluded scope

- Any change to claudeSkillEditSettings.ts (phase-04).
- The allow case for the granted file and the 1 MB large-input test (phase-04, in-phase).

### Verification

With the markers removed, every test fails because today's hook prints the allow decision. With them restored, the file passes.

### Expected handoff content

The helper's signature and the input rows, decoy rows included. The failure line observed for each test with its marker removed. Any deviation from the planned files, with the reason.

### Commit subject

`test(security): freeze the skill-edit hook acceptance tests`

### Commit body

Add expected-failure acceptance tests that run each generated skill-edit PermissionRequest hook with a JSON input and require no allow decision for another path, a malformed or missing input, a granted path that appears only inside the edit's content or under another key, or a file under a granted directory.

---

## phase-04 — Make the skill-edit hook check the edited path {#phase-04-hook-checks-path}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default. This phase runs on claude-opus-5-5 at high, because it designs a portable, fail-closed, linear-time JSON reader in POSIX awk, which nothing in the repository shows yet.

Under --allow-skill-edits, each skill-edit hook reads tool_input.file_path from its own input, in time linear in the input's length, and prints the allow decision only when it equals the granted file exactly, so a Claude Code build that ignored `if` still approves no other edit.

### Detailed instructions

- In `src/infra/providers/claudeSkillEditSettings.ts`, each handler keeps its `type` and `if`. Its `command` becomes `LC_ALL=C PHAX_GRANT=<shell-single-quoted absolute path> /usr/bin/awk '<program>'`. The absolute path is `<root>/<grant>`, with root's trailing slashes removed as today. Quote it with single quotes, turning each `'` into `'\''`.
- The awk program is one module-level constant. It must contain no single quote and use only POSIX awk plus `split` with an empty separator: no gensub, no `length(array)`, no `-v` for the grant (read `ENVIRON["PHAX_GRANT"]`). It must run unchanged on BSD awk (macOS), mawk and gawk.
- Linear walk. The input carries the edit's content and can be hundreds of kilobytes, so the program must run in time linear in its length. In the main rule, store each stdin line as its own array element (`L[++nl] = $0`), never concatenated into one string. In END, parse through a cursor over the lines. When the cursor reaches a line, split it into characters once with `n = split(L[li], C, "")`. If `n` differs from `length(L[li])` (an awk without empty-separator split), print nothing. Read one character at a time as `C[ci]`, advancing `ci`. Past a line's last character, the cursor yields a newline and moves to the next line. Never rebuild the remaining input with `substr`, never call `substr` on a whole line inside the loop, and never append input one character at a time to a growing string.
- Program behaviour. Parse exactly one JSON value with a recursive-descent reader over that cursor (objects, arrays, strings, numbers, true, false, null), allowing whitespace around tokens and only whitespace after the value. Nesting deeper than 64 is a syntax error. Decode string escapes `\" \\ \/ \b \f \n \r \t`, and `\uXXXX` below 0x80; any other `\u` escape makes that string undecodable. Build a string's text only for object keys and for the value at top-level `tool_input` → `file_path`. Skip every other string character by character without building it. A built string longer than 4096 bytes is undecodable. Track the key path. Count the string values at exactly top-level `tool_input` → `file_path`; a `file_path` key anywhere else, or text inside a string value, never counts. In the END block, print the allow JSON only if there was no syntax error, exactly one such value, it was decodable, and it equals ENVIRON["PHAX_GRANT"]. Otherwise print nothing and exit 0.
- Print the allow decision as the same JSON string as today's ALLOW_DECISION, embedded in the program. It holds double quotes only.
- Add a comment block above the builder. It says why the hook checks the path itself (SEC-15), why the awk path is absolute (a planted awk on PATH is never run), why the grant comes through ENVIRON, how the program walks its input in linear time (lines kept apart, each split once, read by index, unneeded strings never built), and that a directory grant can never equal a file path (§5.10).
- In `tests/integration/skillEditHook.test.ts`, change every `it.fails` to `it`, and change nothing else in that file.
- Update `tests/unit/providers/claudeSkillEditSettings.test.ts` where it pins the old `echo` command: assert the new command's shape instead (its prefix, the quoted grant, `/usr/bin/awk`).
- Create `tests/integration/skillEditHookAllow.test.ts`, with its own runner helper that uses `boundedSpawn("/bin/sh", ["-c", command], …)`. For the granted `.claude/skills/x/SKILL.md`, every handler prints the allow decision for: compact JSON with the full PermissionRequest keys (session_id, cwd, hook_event_name, tool_name, tool_input), pretty-printed JSON, and JSON with escaped slashes `\/`. It prints nothing for a duplicated `file_path` key, for a granted path in which a non-ASCII character is written as a `\u` escape, and for a root containing a single quote and a space (create such a root directory). Add a fast-check fuzz test (fixed seed from the repository's property-test convention, 30 runs) over arbitrary strings and arbitrary JSON values: none prints the allow decision.
- Large-input tests, in the same file (they hold on today's echo, so they are in-phase here). An Edit input whose `tool_input.new_string` holds 1 MB of text (with quotes, backslashes and newlines in it, so it is escaped in the JSON) and whose `tool_input.file_path` is the granted file: every handler prints the allow decision, and each run, timed around boundedSpawn, finishes in under 5000 ms. Do the same for a Write input whose `content` holds 1 MB. Also run a 2 MB Edit input, and check that it takes no more than about three times the 1 MB run (allowing a 500 ms floor), which catches a quadratic walk.

### Planned files to create

- `tests/integration/skillEditHookAllow.test.ts`

### Planned files to edit

- `src/infra/providers/claudeSkillEditSettings.ts`
- `tests/integration/skillEditHook.test.ts`
- `tests/unit/providers/claudeSkillEditSettings.test.ts`

### Optional files that may be edited

- `tests/unit/security/skillEditGrants.test.ts`
- `tests/integration/skillEditGrants.test.ts`

### Boundary contracts

Producer: `buildSkillEditGrantSettings(worktreeRoot, grants)`, whose settings object keeps its shape (`matcher`, one handler per file and edit tool, `if`, `command`). Consumer: Claude Code, which runs `command` through its shell with the PermissionRequest JSON on stdin and reads the allow decision from stdout.

### Test strategy

- each edit tool's hook prints the allow decision for the granted file in compact, pretty-printed and slash-escaped JSON — medium · table · stdout parsed as the allow decision · in-phase · ac-hook-allow
- a 1 MB Edit or Write input for the granted file is allowed within 5 s, and a 2 MB input takes at most about three times as long — medium · boundary · allow decision on stdout and measured run times · in-phase · ac-hook-allow
- arbitrary strings and JSON values never yield an allow decision — medium · fuzz · no allow decision on stdout, fixed seed · in-phase · ac-hook-deny
- a duplicated file_path, a non-ASCII escape or an odd root never yields an allow decision — medium · boundary · no allow decision on stdout · in-phase · ac-hook-deny

### Implementation order

1. Write the awk program constant (line store, per-line split cursor, recursive-descent reader) and the quoting helper.
2. Build the command in buildSkillEditGrantSettings.
3. Remove the acceptance markers and run them.
4. Update the unit test of the builder, then add the in-phase allow, large-input and fuzz tests.

### Excluded scope

- Case-variant skill paths (refuted, spec §7).
- Any change to how grants are declared, consented or preflighted.
- A filesystem check of whether a grant is a directory.

### Verification

The acceptance tests pass without markers on the machine's /usr/bin/awk. The allow test shows that every edit tool's handler approves exactly the granted file, and the large-input test shows a 1 MB edit allowed within 5 s with near-linear growth at 2 MB.

### Expected handoff content

The command shape, the awk program's input rules (what it parses, what it refuses), how it walks the input linearly, which awk the tests ran on, and the measured 1 MB and 2 MB times. Any deviation from the planned files, with the reason.

### Commit subject

`fix(security): make the skill-edit hook check the edited path`

### Commit body

Each skill-edit PermissionRequest hook now reads its input with an embedded POSIX awk JSON reader at /usr/bin/awk, which walks the input in linear time, and prints the allow decision only when tool_input.file_path equals the granted file exactly. Malformed or missing input, any other path, a granted path hidden in the edit's content or another key, and any file under a granted directory get no decision, so the grant no longer rests on Claude Code's `if` field alone.

---

## phase-05 — Freeze the private state root's acceptance tests {#phase-05-modes-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5.
**Acceptance phase:** passed by phase-06
**Acceptance test files:** `tests/integration/stateModes.test.ts`

Freeze, as expected-failure acceptance tests, that run state phax writes under the state root is private (directories 0700, files 0600) under umask 022, and that opening an existing run tightens its folder.

### Detailed instructions

- Stub in `src/infra/fs.ts`: `makeRootedNodeFileSystemLayer(root: string, options?: { readonly privateRoot?: string })`. The stub accepts and ignores `options`, and behaviour is unchanged.
- Create `tests/integration/stateModes.test.ts`. In `beforeEach`, save `process.umask(0o022)`'s return value. In `afterEach`, restore it. vitest.config.ts sets no pool, so the default forks pool runs the test in a child process where setting the umask works. `stateRoot` is `join(realpathSync(mkdtempSync(...)), "state")`, a folder that does not exist yet.
- Test ac-modes. With `makeRootedNodeFileSystemLayer(stateRoot, { privateRoot: stateRoot })`, through the FileSystem port: `mkdirp(<stateRoot>/runs/ns/r1/phase-01)`, then `writeAtomic` of `.../phase-01/prompt.md`, `appendLine` of `.../phase-01/gate.log`, `createExclusive` of `.../phase-01/transcript.jsonl`, `writeAtomicBytes` of `.../phase-01/x.bin`, and `mkdirp` of `vibeExportDirOf(<phase-01>/output.jsonl)` (from `src/domain/records/usage.ts`). Then call `writeAgentErrorLog(<phase-01>, { argv: ["vibe"], stderr: "boom" })` from `src/infra/providers/agentErrorLog.ts`. Walk `stateRoot` with lstatSync: `stateRoot` and every directory have `mode & 0o777` equal to 0o700, and every file has 0o600. The assertion lists each offending path with its mode.
- Test ac-modes-upgrade. By hand, create `<stateRoot>/runs/ns/r1` with mode 0o755, holding `gate.log` at 0o644 and `phase-01/` at 0o755 with `phase-01/transcript.jsonl` at 0o644, plus a `run-status.json` containing `{}` at 0o644. Run `readRunStatusForWrite(<run folder>)` from `src/app/runStatusStore.ts` under the same layer, wrapped so its outcome is ignored (it is expected to refuse `{}`). Assert the run folder and `phase-01` are 0o700, and `gate.log`, `transcript.jsonl` and `run-status.json` are 0o600. This freezes the rule that the tightening runs before reading.
- Do not test writes outside the private root: they keep the umask's modes today, so that test cannot be an expected failure. phase-06 tests it in-phase.
- Mark every test `it.fails`. Before committing, remove the markers locally and run `pnpm test tests/integration/stateModes.test.ts`. Each must fail on a mode assertion (0o755 or 0o644 reported), not on a missing export or a thrown error. Copy each failure line into the handoff, restore the markers, and run the file again: it must pass.
- Read no real ~/.phax. Start no child process.

### Planned files to create

- `tests/integration/stateModes.test.ts`

### Planned files to edit

- `src/infra/fs.ts`

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: every app use case that writes run state through the FileSystem port, and the infra writers of phase folders. Producer: the node FileSystem adapter, configured with a `privateRoot`. The frozen shape is the `{ privateRoot }` option of `makeRootedNodeFileSystemLayer`, and `readRunStatusForWrite` tightening before it reads.

### Test strategy

- every directory and file phax writes under the state root is 0700 or 0600 under umask 022, the agent error log and Vibe export directory included — medium · example · lstat modes of every entry under the state root · acceptance · ac-modes
- opening an existing run tightens its folder and entries to 0700 and 0600 — medium · example · lstat modes after readRunStatusForWrite · acceptance · ac-modes-upgrade

### Implementation order

1. Stub the option on makeRootedNodeFileSystemLayer.
2. Write both tests with the umask hooks, marked.
3. Unmark locally, confirm the mode failures, restore the markers.

### Excluded scope

- Any change to how modes are applied (phase-06).
- Provider transcript streams written by spawned processes (phase-06, in-phase).
- docs/upgrading.md (phase-20).

### Verification

With the markers removed, both tests fail on 0755/0644 modes against today's adapter. With them restored, the file passes.

### Expected handoff content

The option's exact type, the folder layout the tests build, and the failure lines observed with the markers removed. Whether setting the umask worked in the test pool. Any deviation from the planned files, with the reason.

### Commit subject

`test(state): freeze the private state root acceptance tests`

### Commit body

Add expected-failure acceptance tests that require run folders, phase folders, prompts, transcripts, gate logs, the agent error log and Vibe's export directory to be 0700 and 0600 under umask 022, and that opening an existing run tightens its folder. Stub the privateRoot option of the node FileSystem layer.

---

## phase-06 — Keep the state root private {#phase-06-private-state-root}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5. Its effort is high because it designs a path-scoped mode policy that crosses the fs port, app and several infra writers.

phax creates the state root and every directory it writes beneath it with mode 0700 and every file with 0600, whatever the umask, and tightens an existing run's folder the first time a writing command opens it.

### Detailed instructions

- Create `src/infra/privateFiles.ts`, holding `PRIVATE_DIR_MODE = 0o700`, `PRIVATE_FILE_MODE = 0o600`, `isAtOrUnder(root, path)`, `mkdirPrivate(path, root?)` and `mkdirPrivateSync`, `writeFilePrivate` and `writeFilePrivateSync`, `createPrivateWriteStream(path)`, and `tightenTree(path)`. `mkdirPrivate` creates each missing directory one level at a time and chmods each one 0o700. When `root` is given, it also chmods `root` itself to 0o700 if `root` grants group or other access. File writers open with mode 0o600, then chmod (or fchmod) 0o600, so neither the umask nor an earlier mode matters. `tightenTree` lstats the path and returns false unless it is a directory whose mode has any 0o077 bit. Otherwise it walks with lstat, never following or chmodding a symlink, chmods directories 0o700 and regular files 0o600, and returns true.
- In `src/ports/fs.ts`, add `tightenPrivate(path: string): Effect.Effect<boolean, FsError>` to FileSystemOps. Its doc says it tightens the folder and its entries, and the private root itself, when the folder grants group or other access, and answers whether it changed anything.
- In `src/infra/fs.ts`, `makeRootedNodeFileSystemLayer(root, { privateRoot })` keeps `privateRoot` (resolved). Every write operation (`writeAtomic` and its temporary file, `writeAtomicBytes`, `createExclusive`, `appendLine`, `appendFrom`, `mkdirp`) at or under it applies the private modes through privateFiles. Paths outside it behave exactly as today. `tightenPrivate` uses `tightenTree`, and also tightens `privateRoot` itself. `rootedAt` keeps `privateRoot`. `NodeFileSystemLayer` gets `tightenPrivate` with no private root.
- In `src/infra/fakes/fs.ts`, implement `tightenPrivate` (record the call, answer false). If a contract suite runs both the fake and the node adapter (grep tests for `fakes/fs`), add a `tightenPrivate` case to it.
- In `src/cli/commands/runLayers.ts`, `makeRepoRootedFileSystemLayer(config)` passes `{ privateRoot: config.stateRoot }`. Grep the other FileSystem layer constructions under src/cli/ that receive a config, and pass the state root wherever the command writes run state. List each one in the handoff. Import the identity NodeFileSystemLayer nowhere new.
- In `src/app/runStatusStore.ts`, `readRunStatusForWrite(runPath)` first yields `fs.tightenPrivate(runPath)` and ignores its answer, then reads as today.
- Route the infra writers under the state root through privateFiles. That covers `src/infra/lock.ts` (locks directory and lock file), `src/infra/providers/agentErrorLog.ts` (log, archived log, the rename targets' parent), `src/infra/providers/mistralVibe.ts` (the transcript's folder and stream, the export directory), `src/infra/providers/claudeCode.ts` and `src/infra/providers/codexCli.ts` (transcript folders and streams), and `src/infra/providers/sessionWriter.ts`. Also grep `mkdir(`, `mkdirSync(`, `createWriteStream(` and `writeFileSync(` in src/infra/, and decide each remaining site: state root (including `src/infra/telemetry/globalJournal.ts` under the phax home) is private, anything else is unchanged. Name each decision in the handoff.
- Worktree contents are out of scope: files that git or the agent write keep their modes.
- In `tests/integration/stateModes.test.ts`, change every `it.fails` to `it`, and change nothing else.
- Create `tests/integration/privateFiles.test.ts`, with umask 0o022 set and restored as in stateModes. Writes outside `privateRoot` keep 0o755 and 0o644. `tightenPrivate` on an already-private folder answers false and changes nothing. A symlink inside a run folder pointing at a 0o644 file outside the root leaves that target at 0o644. A provider transcript stream created by `createPrivateWriteStream` over an existing 0o644 file ends at 0o600.

### Planned files to create

- `src/infra/privateFiles.ts`
- `tests/integration/privateFiles.test.ts`

### Planned files to edit

- `src/ports/fs.ts`
- `src/infra/fs.ts`
- `src/infra/fakes/fs.ts`
- `src/cli/commands/runLayers.ts`
- `src/app/runStatusStore.ts`
- `src/infra/lock.ts`
- `src/infra/providers/agentErrorLog.ts`
- `src/infra/providers/mistralVibe.ts`
- `src/infra/providers/claudeCode.ts`
- `src/infra/providers/codexCli.ts`
- `src/infra/providers/sessionWriter.ts`
- `tests/integration/stateModes.test.ts`

### Optional files that may be edited

- `src/infra/telemetry/globalJournal.ts`
- `src/infra/shell.ts`
- `src/infra/git.ts`
- `src/cli/definitions/resetPhase.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/finding.ts`
- `src/cli/definitions/records.ts`
- `src/cli/definitions/sessions.ts`
- `src/cli/definitions/archive.ts`
- `src/cli/definitions/prune.ts`

### Boundary contracts

Producer: the node FileSystem adapter and `src/infra/privateFiles.ts`. Consumers: app use cases, which write through the port and never pass modes for run state, and the infra provider writers. A new port operation `tightenPrivate(path)` lets the app ask for the on-open tightening without any fs call in app/.

### Test strategy

- writes outside the private root keep the umask's modes — medium · example · lstat modes 0755 and 0644 · in-phase
- tightening skips already-private trees and never follows a symlink — medium · example · return value and target mode unchanged · in-phase · ac-modes-upgrade
- provider transcript streams end at 0600 even over an existing 0644 file — medium · example · lstat mode after the stream closes · in-phase · ac-modes

### Implementation order

1. privateFiles helpers.
2. Port operation and node adapter policy, then the fake.
3. Wiring in runLayers and the other config-aware layers.
4. readRunStatusForWrite tightening.
5. Infra provider and lock writers.
6. Remove the acceptance markers, then add the in-phase tests.

### Excluded scope

- Tightening the whole state root recursively (q-state-upgrade chose on-open).
- Modes of files in worktrees written by git or the agent.
- docs/upgrading.md and docs/security.md (phase-20).
- Vibe's prompt delivery and the error log's content (phase-08).

### Verification

The acceptance tests pass without markers under umask 022, and the in-phase tests show that writes outside the private root are unchanged.

### Expected handoff content

The privateFiles exports, the port operation, every FileSystem layer construction now given the state root, and every infra write site with its decision (private or unchanged). Any deviation from the planned files, with the reason.

### Commit subject

`fix(state): keep run state private to the user`

### Commit body

The node FileSystem layer now takes a private root, the state root, and gives every folder it creates there mode 0700 and every file 0600, set by chmod so the umask does not matter. The lock, the agent error log and the provider transcript writers do the same. A writing command tightens an existing run's folder the first time it opens it.

---

## phase-07 — Freeze the Vibe privacy and agent_paths acceptance tests {#phase-07-vibe-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5.
**Acceptance phase:** passed by phase-08
**Acceptance test files:** `tests/integration/vibePromptPrivacy.test.ts`

Freeze, as expected-failure acceptance tests, that a Vibe session's and completion's argv never carry the prompt, that the agent error log of a failed Vibe session never holds it, and that an accept-edits profile in a directory Vibe's agent_paths names stops a confined session before Vibe starts.

### Detailed instructions

- Stub in `src/infra/providers/mistralVibe.ts`: the `VibeSession` interface gains `readonly vibeConfig: string | null`, the path of Vibe's config.toml, which the stub ignores. In `src/domain/session/storeRoots.ts`, add the Vibe config path (`<vibe home>/config.toml`, or null without a Vibe home) beside the accept-edits override path, with a doc comment. In `src/infra/providers/dispatcher.ts`, pass it into the VibeSession wherever `acceptEditsOverride` is passed today.
- Create `tests/integration/vibePromptPrivacy.test.ts`. In a temp dir, write a fake `vibe` executable (a `#!/bin/sh` script, chmod 0o755). On `--version`, it prints the version line the existing fake Vibe of `tests/integration/providerSessionFailures.test.ts` prints, so the 3.2.1 floor passes. Otherwise it appends its argv, one argument per line, to `<tmp>/argv.log`, copies its stdin to `<tmp>/stdin.log`, touches `<tmp>/ran`, prints to stderr, and exits with the code in `$FAKE_VIBE_EXIT` (default 1). Build the AgentRunOptions and the VibeProviderEntry the way the existing tests of `runVibeAgent` do. Use a fake Vibe home in a temp dir, never ~/.vibe.
- Test ac-vibe-argv. Run `runVibeAgent` and `runVibeCompletion` with the prompt `PROMPT-MARKER-7f3a`, and exit 1 for the session and 0 for the completion. In both cases, `argv.log` contains no line that includes the marker.
- Test ac-vibe-log. A failing Vibe session (fake exits 1) with the same marker and a phase folder in a temp dir: after the session fails, `<phase folder>/agent-error.log` exists and does not contain the marker.
- Test ac-vibe-agent-paths. In the fake Vibe home, `config.toml` holds `agent_paths = ["<tmp>/vibe-agents"]`, and `<tmp>/vibe-agents/accept-edits.toml` exists. `<vibe home>/agents/accept-edits.toml` is absent. A confined (secure-mode) `runVibeAgent` with `vibeConfig` set to that config.toml fails with a SecurityEnforcementError whose message contains `<tmp>/vibe-agents/accept-edits.toml`, and `<tmp>/ran` does not exist.
- Mark every test `it.fails`. Before committing, remove the markers locally and run `pnpm test tests/integration/vibePromptPrivacy.test.ts`. The argv and log tests must fail because the marker is found. The agent_paths test must fail because the session ran (no refusal, `ran` present). None may fail on a missing export, a type error or the version floor. Copy each failure line into the handoff, restore the markers, and run the file again: it must pass.
- No test runs the real Vibe or reads ~/.vibe.

### Planned files to create

- `tests/integration/vibePromptPrivacy.test.ts`

### Planned files to edit

- `src/infra/providers/mistralVibe.ts`
- `src/domain/session/storeRoots.ts`
- `src/infra/providers/dispatcher.ts`

### Optional files that may be edited

- `tests/type/providerStoreRoots.ts`
- `tests/unit/providerDispatcher.test.ts`

### Boundary contracts

Consumer: the Vibe adapter, which needs the path of Vibe's config.toml to read agent_paths before spawning. Producer: store roots (domain), through the dispatcher's VibeSession. The frozen surface is what the fake vibe receives (argv, stdin) and the refusal raised before spawn.

### Test strategy

- neither a Vibe session's nor a completion's argv carries the prompt — medium · example · argv the fake vibe logged · acceptance · ac-vibe-argv
- a failed Vibe session's agent error log holds no prompt text — medium · example · agent-error.log content without the marker · acceptance · ac-vibe-log
- an accept-edits profile in an agent_paths directory refuses a confined session before Vibe spawns — medium · example · SecurityEnforcementError naming the profile and no run marker · acceptance · ac-vibe-agent-paths

### Implementation order

1. Store roots: the Vibe config path.
2. VibeSession field and dispatcher wiring (stub).
3. Fake vibe script and the three tests, marked.
4. Unmark locally, confirm each failure reason, restore the markers.

### Excluded scope

- Moving the prompt to stdin, reading agent_paths, or changing the error log (phase-08).
- Running the real Vibe.

### Verification

With the markers removed, each test fails for its stated reason against today's adapter. With them restored, the file passes.

### Expected handoff content

The new store-roots field and VibeSession field names, the fake vibe's behaviour, and the failure lines observed with the markers removed. Any deviation from the planned files, with the reason.

### Commit subject

`test(vibe): freeze the prompt-privacy and agent_paths acceptance tests`

### Commit body

Add expected-failure acceptance tests that require Vibe argv and the agent error log to hold no prompt text, and an accept-edits profile reached through agent_paths to refuse a confined session before Vibe starts. Store roots now name Vibe's config.toml, and the dispatcher hands that path to the Vibe session.

---

## phase-08 — Give Vibe its prompt on stdin and refuse agent_paths profiles {#phase-08-vibe-privacy}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5.

Vibe sessions and completions get their prompt on stdin instead of argv, so neither `ps` nor the agent error log shows it, and a confined Vibe session is refused before it starts when a directory named by Vibe's agent_paths holds an accept-edits profile.

### Detailed instructions

- In `src/infra/providers/mistralVibe.ts`, `buildVibeArgs` no longer puts the prompt in argv. Its argv ends with `-p`, given no text, as the last argument. Drop the `prompt` parameter and update its callers and tests. Extract the completion argv into an exported `buildVibeCompletionArgs(options, flags)` that also ends with `-p` and holds no prompt.
- `spawnVibe` takes the prompt as `input: string`. It spawns with stdio `["pipe", "pipe", "pipe"]`, writes the input to stdin, ends it, and ignores an EPIPE on stdin, as the other adapters do. Both `runVibeAgent` and `runVibeCompletion` pass the prompt this way.
- Add a short comment where `-p` is built: the operator read on 2026-12-22 that Vibe 3.2.7 reads its prompt from stdin when `-p` has no text (spec q-vibe-prompt).
- In `src/infra/providers/agentErrorLog.ts`, the log still writes argv. Since argv no longer carries a prompt, add no extra redaction, but document on `AgentErrorContext.argv` that it must never carry prompt text.
- Create `src/domain/session/vibeAgentPaths.ts`, a pure reader: `vibeAgentPathsOf(configText: string): { kind: "none" } | { kind: "paths"; paths: readonly string[] } | { kind: "unreadable" }`. Outside any `[table]` header, find a line whose key is `agent_paths`. Read its value: a single-line or multi-line array of basic (`"…"` with standard escapes) or literal (`'…'`) strings, with comments allowed after elements and a trailing comma allowed. Any other value form gives `unreadable`. The key absent gives `none`.
- Before spawning a confined session, `confinementRefusal` in mistralVibe.ts reads `session.vibeConfig` when it is non-null and the file exists. For `paths`: expand `~` with the home that store roots received (never os.homedir), resolve a relative entry against the Vibe home (dirname of the config path), and refuse with the existing `vibeAcceptEditsOverrideRefusal(<dir>/accept-edits.toml)` when that file exists. For `unreadable`: refuse with a new message naming the config file. It says phax cannot read its agent_paths, so it cannot vouch for the session's confinement, and asks the operator to write agent_paths as a plain array of strings. Follow the write-docs skill for that refusal. `vibeConfinementRefusal` gives the same answers.
- In `tests/integration/vibePromptPrivacy.test.ts`, change every `it.fails` to `it`, and change nothing else.
- Create `tests/unit/session/vibeAgentPaths.test.ts`, a table of config texts covering: absent key, single-line array, multi-line array with comments and a trailing comma, literal strings, an escaped quote, a key inside `[section]` (ignored), a string value instead of an array (unreadable), and an inline table (unreadable). Create `tests/integration/vibeStdinPrompt.test.ts` with a fake vibe as in vibePromptPrivacy (its own script). For a new session, a resumed session and a completion, the fake receives the prompt byte for byte on stdin, and argv's last element is `-p`. Add a test that an unreadable agent_paths refuses a confined session before spawn.
- Update existing tests that pin `-p <prompt>` (grep `"-p"` in tests/).

### Planned files to create

- `src/domain/session/vibeAgentPaths.ts`
- `tests/unit/session/vibeAgentPaths.test.ts`
- `tests/integration/vibeStdinPrompt.test.ts`

### Planned files to edit

- `src/infra/providers/mistralVibe.ts`
- `src/infra/providers/agentErrorLog.ts`
- `tests/integration/vibePromptPrivacy.test.ts`

### Optional files that may be edited

- `tests/unit/providers/mistralVibe.test.ts`
- `tests/unit/session/vibeConfinement.test.ts`
- `tests/unit/session/vibeFlags.test.ts`
- `tests/integration/providerSessionFailures.test.ts`
- `tests/integration/declaredStopProviderArgv.test.ts`
- `tests/integration/handoffTurnProviders.test.ts`
- `src/domain/session/storeRoots.ts`

### Boundary contracts

Producer: the Vibe adapter, which spawns `vibe … -p` with the prompt on stdin. Consumer: the Vibe CLI (3.2.7 read by the operator). Producer: `vibeAgentPathsOf` (domain, pure). Consumer: the adapter's pre-spawn confinement check, which resolves each path and refuses through the existing accept-edits refusal.

### Test strategy

- a new session, a resumed session and a completion receive the prompt byte for byte on stdin, with -p last in argv — medium · example · stdin and argv the fake vibe logged · in-phase · ac-vibe-argv
- agent_paths is read, ignored or reported unreadable exactly as each config text warrants — small · table · expected reader answer per config text · in-phase · ac-vibe-agent-paths
- an agent_paths key phax cannot read refuses a confined session before spawn — medium · example · refusal naming the config file and no run marker · in-phase

### Implementation order

1. The agent_paths reader in domain.
2. Stdin delivery in spawnVibe and both argv builders.
3. The pre-spawn agent_paths refusal.
4. Remove the acceptance markers, update the tests that pinned -p <prompt>, add the in-phase tests.

### Excluded scope

- Raising the 3.2.1 Vibe floor.
- Running the real Vibe to confirm stdin support.
- Project-level Vibe config beyond what is refused today.

### Verification

The acceptance tests pass without markers, the fake shows the prompt arriving only on stdin, and no test reads ~/.vibe.

### Expected handoff content

The new buildVibeArgs and buildVibeCompletionArgs signatures, the reader's accepted forms, the new refusal's text, and every test updated for the argv change. Any deviation from the planned files, with the reason.

### Commit subject

`fix(vibe): pass the prompt on stdin and refuse agent_paths profiles`

### Commit body

Vibe sessions and completions now end their argv with -p and receive the prompt on stdin, so neither ps nor agent-error.log shows it. Before a confined session starts, phax reads agent_paths from Vibe's config.toml and refuses the session when a listed directory holds accept-edits.toml, or when it cannot read agent_paths.

---

## phase-09 — Freeze the text output acceptance tests {#phase-09-output-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5.
**Acceptance phase:** passed by phase-10
**Acceptance test files:** `tests/unit/textOutput.test.ts`

Freeze, as expected-failure acceptance tests, that text-mode output carries no control character except newline and tab, and that no source file writes to process.stdout or process.stderr outside processIo and usage.

### Detailed instructions

- Create `tests/unit/textOutput.test.ts`.
- Test ac-term-strip. Build a one-command program with the command library and run it through `runner.run(program, io)` in text mode, with a captured Io. Copy the pattern of the existing tests under tests/unit/ that build a small program with the command library contract and a fake Io (grep `runner.run(` in tests/). The command's answer renders the message `F2 \u001b[1Ahigh\tdismissed\u001b]52;c;ZXZpbA==\u0007\u009b\u202e end\nnext`. Assert that the captured stdout contains `\t` and `\n`, and contains none of: U+001B, U+0007, U+009B, U+202E, or any other character of the §4 set. List the offending code points in the assertion message.
- Test ac-term-paths. Read every `src/**/*.ts` file with readdirSync and readFileSync (no spawn). Collect each file, other than `src/cli/commandLibrary/commander/processIo.ts` and `src/cli/commands/usage.ts`, whose text matches `/\bprocess\.(?:stdout|stderr)\.write\(/` or `/\bconsole\.(?:log|warn|error|info)\(/`. The list must be empty. Today it holds src/app/costLedger.ts and src/cli/main.ts.
- Do not freeze `--json` faithfulness here: it holds today, so phase-10 tests it in-phase.
- Mark both tests `it.fails`. Before committing, remove the markers locally and run `pnpm test tests/unit/textOutput.test.ts`. The first must fail because ESC (and the others) reach stdout. The second must fail listing costLedger.ts and main.ts. Copy each failure line into the handoff, restore the markers, and run the file again: it must pass.

### Planned files to create

- `tests/unit/textOutput.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Test strategy

- text-mode output keeps tab and newline and drops ESC, BEL, C1 and bidi controls — small · example · code points of captured stdout · acceptance · ac-term-strip
- no source file writes to the process streams outside processIo and usage — small · example · source scan offender list · acceptance · ac-term-paths

### Implementation order

1. Find the existing small-program runner test pattern.
2. Write both tests, marked.
3. Unmark locally, confirm each failure reason, restore the markers.

### Excluded scope

- Any change to output code (phase-10).
- --json output (phase-10, in-phase).

### Verification

With the markers removed, both tests fail for their stated reasons on today's tree. With them restored, the file passes.

### Expected handoff content

The program-building pattern used and its source test file, and the failure lines observed with the markers removed. Any deviation from the planned files, with the reason.

### Commit subject

`test(cli): freeze the control-character output acceptance tests`

### Commit body

Add expected-failure acceptance tests that require text-mode output to drop every control character but newline and tab, and every process stream write to go through processIo or usage.

---

## phase-10 — Strip control characters from text output {#phase-10-strip-output}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5.

Every text-mode write to stdout or stderr drops C0 controls other than newline and tab, DEL, C1 and bidi controls, `--json` output stays byte-faithful, and the cost-ledger warning and the defect line reach the terminal through the same stripped output.

### Detailed instructions

- Create `src/domain/text/controlCharacters.ts` with `stripControlCharacters(text: string): string`. It removes U+0000–U+001F except U+000A and U+0009, U+007F, U+0080–U+009F, U+061C, U+200E, U+200F, U+202A–U+202E and U+2066–U+2069. Use a single linear pass, or one global character-class regex with no quantified group.
- In `src/cli/commandLibrary/commander/run.ts`, where the runner knows whether the call is `--json`, wrap the Io once. In text mode, `out` and `err` pass their text through `stripControlCharacters`. Under `--json`, neither stream is changed. Every existing `io.out`/`io.err` then goes through the wrapper. Leave the help, usage-spec and catalogue paths unwrapped only if they never carry agent text; say which in the handoff.
- In `src/cli/commandLibrary/commander/processIo.ts`, add `exitAfterFlush(process, code)` (moved from main.ts) and `writeDefect(process, error)`. `writeDefect` writes `defect: <message>\n` through stderr, stripped.
- Rewrite `src/cli/main.ts` to use `exitAfterFlush` and `writeDefect` from processIo, so main.ts no longer touches `process.stdout` or `process.stderr` itself.
- In `src/app/costLedger.ts`, `InvocationCostOptions` gains `readonly output: OutputPort`, and the ledger-write warning goes through `output.warn(...)` with its current text. Every caller passes its OutputPort: closeStop.ts, executePlan.ts, fixLoop.ts, handoffGeneration.ts, interactiveStop.ts, reviewCode.ts (2) and reviewCompliance.ts (2). The guard lift in `tests/unit/architecturalGuards.test.ts` (see the preamble) is already on main. Do not edit that protected file.
- In `tests/unit/textOutput.test.ts`, change every `it.fails` to `it`, and change nothing else.
- Create `tests/unit/text/controlCharacters.test.ts`. A fast-check property (fixed seed, the repository's property-test convention): for any string, the output contains no character of the set, and it equals the input with exactly those characters removed (a filter over code points as the reference). Add an example that `--json` output through the runner is byte-faithful: the JSON answer parses back to the message, ESC included. Add a costLedger test with a fake OutputPort and a ledger write that fails: `warn` is called once with the warning text, and nothing is written to the process. Add a `writeDefect` test with a fake process whose stderr captures: ESC removed.

### Planned files to create

- `src/domain/text/controlCharacters.ts`
- `tests/unit/text/controlCharacters.test.ts`

### Planned files to edit

- `src/cli/commandLibrary/commander/run.ts`
- `src/cli/commandLibrary/commander/processIo.ts`
- `src/cli/main.ts`
- `src/app/costLedger.ts`
- `src/app/closeStop.ts`
- `src/app/executePlan.ts`
- `src/app/fixLoop.ts`
- `src/app/handoffGeneration.ts`
- `src/app/interactiveStop.ts`
- `src/app/reviewCode.ts`
- `src/app/reviewCompliance.ts`
- `tests/unit/textOutput.test.ts`

### Optional files that may be edited

- `src/cli/commandLibrary/commander/index.ts`
- `tests/unit/costLedger.test.ts`

### Boundary contracts

Producer: `stripControlCharacters` (domain, pure). Consumers: the command runner's text-mode Io wrapper and processIo's defect line. The cost ledger (app) gets an OutputPort from each caller instead of writing to the process. The runner then decides how the warning reaches stderr (stripped in text mode).

### Test strategy

- the strip removes exactly the control set and keeps every other character in order — small · property · code-point filter reference, fixed seed · in-phase · ac-term-strip
- --json output is byte-faithful — small · example · JSON.parse of stdout equals the message · in-phase
- the cost-ledger warning goes through the OutputPort and the defect line is stripped — small · example · fake OutputPort warn call and captured stderr text · in-phase · ac-term-paths

### Implementation order

1. stripControlCharacters.
2. Runner Io wrapper.
3. processIo helpers and main.ts.
4. costLedger output option and its callers.
5. Remove the acceptance markers, then add the in-phase tests.

### Excluded scope

- Stripping --json output (spec §7).
- src/cli/commands/usage.ts, which prints the committed usage spec.
- Editing tests/unit/architecturalGuards.test.ts (the operator's lift).

### Verification

The acceptance tests pass without markers. The guard file passes with the operator's lift. A search of src/ finds no process stream write outside processIo.ts and usage.ts.

### Expected handoff content

Where the runner wraps the Io and which paths stay unwrapped, the new processIo exports, how each costLedger caller supplies its OutputPort, and a reminder that the guard restore is due after the merge. Any deviation from the planned files, with the reason.

### Commit subject

`fix(cli): strip control characters from text output`

### Commit body

The runner passes every text-mode write through stripControlCharacters, which drops C0 controls but newline and tab, DEL, C1 and bidi controls, so agent text can no longer move the cursor, recolour a line or write the clipboard. --json output is unchanged. The cost-ledger warning now goes through the OutputPort, and main's defect line goes through processIo.

---

## phase-11 — Freeze the linear-whitespace and field-cap acceptance tests {#phase-11-linear-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5.
**Acceptance phase:** passed by phase-12
**Acceptance test files:** `tests/unit/text/whitespaceLinear.test.ts`, `tests/unit/text/noQuadraticWhitespace.test.ts`, `tests/unit/review/agentTextCaps.test.ts`

Freeze, as expected-failure acceptance tests, that the whitespace helpers run in linear time on 100k and 200k spaces, that no quadratic whitespace pattern remains in src/, and that an over-long agent text field is refused naming the field and its limit.

### Detailed instructions

- Stub `src/domain/text/whitespace.ts`. Export `collapseLineBreakRuns(text: string, breaks: "cr-or-lf" | "lf"): string` and `trimTrailingWhitespace(text: string): string`. Each throws `new Error("not implemented")`. Doc comments state the contract. `collapseLineBreakRuns` replaces each maximal run of JS whitespace (`\s`) that contains a line break (`\r` or `\n` for "cr-or-lf", `\n` for "lf") with one space, and leaves every other run unchanged. `trimTrailingWhitespace` removes trailing JS whitespace.
- Stub `src/domain/review/agentTextCaps.ts`. Export `AGENT_TEXT_CAPS = { message: 4000, suggestion: 4000, file: 1024 } as const` and `capCodeReviewAnswer(answer: <the decoded code review answer type that src/schemas/codeReview.ts exports>): Result.Result<<same type>, string>`, which throws not implemented. Its doc says the refusal names the field path (`findings[<i>].<field>`) and the limit.
- Create `tests/unit/text/whitespaceLinear.test.ts`. For each of `collapseLineBreakRuns(…, "cr-or-lf")`, `collapseLineBreakRuns(…, "lf")` and `trimTrailingWhitespace`, and for each input shape (n spaces; n/2 spaces, one "\n", n/2 spaces): first time one call at n = 20000 and expect it under 50 ms. Then take the best of 7 timed calls (performance.now) at 100000 and at 200000, expect best(200k) < 100, and expect best(200k) ≤ 3 × max(best(100k), 5). Put the pre-check before the measurements in the same test, so a quadratic function fails fast.
- Create `tests/unit/text/noQuadraticWhitespace.test.ts`. Read every `src/**/*.ts` file and collect each one whose text contains any of these literal substrings: `\s*[\r\n]`, `\s*(?:\r\n?|\n)`, `\s*\r?\n\s*`, `\s+$/`, `(.+?)\s*`. Write them in the test as plain strings, with the backslashes escaped. Expect the list to be empty. Today it lists reportText.ts, authoring/markdown.ts, every renderPlanV*/renderSpecV*, interactive/handoff.ts, interactive/reviewedPhases.ts, plan/finalize.ts, revise/revision.ts and agentErrorLog.ts.
- Create `tests/unit/review/agentTextCaps.test.ts`. Build a valid decoded answer the way the existing code-review answer tests do. With `findings[0].message` at 4001 characters, `capCodeReviewAnswer` fails with a message containing `findings[0].message` and `4000`. At exactly 4000 it succeeds. Do the same for `suggestion` (4000) and `file` (1024).
- Mark every test `it.fails`. Before committing, remove the markers locally and run `pnpm test tests/unit/text/whitespaceLinear.test.ts tests/unit/text/noQuadraticWhitespace.test.ts tests/unit/review/agentTextCaps.test.ts`. The linear and cap tests fail with "not implemented" (the stubs), and the scan test fails listing the current sites. Copy each failure line into the handoff, restore the markers, and run them again: they must pass.

### Planned files to create

- `src/domain/text/whitespace.ts`
- `src/domain/review/agentTextCaps.ts`
- `tests/unit/text/whitespaceLinear.test.ts`
- `tests/unit/text/noQuadraticWhitespace.test.ts`
- `tests/unit/review/agentTextCaps.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Producer: the domain helpers `collapseLineBreakRuns` and `trimTrailingWhitespace`, and `capCodeReviewAnswer`. Consumers: every function that collapses or trims agent text, and the app use case that reads a code review session's answer.

### Test strategy

- both whitespace helpers process 100k and 200k spaces, with and without a newline, in linear time — small · boundary · 20k pre-check under 50 ms, best of 7 at 200k under 100 ms and within 3x of 100k · acceptance · ac-regex-linear
- no quadratic whitespace pattern remains in src/ — small · example · source scan offender list · acceptance · ac-regex-linear
- a finding field one character over its cap is refused naming the field and the limit, and one at the cap is accepted — small · boundary · refusal text and success at the limit · acceptance · ac-field-caps

### Implementation order

1. Stub the two domain modules.
2. Write the three test files, marked.
3. Unmark locally, confirm each failure reason, restore the markers.

### Excluded scope

- Implementing the helpers or the caps, or rewriting any site (phase-12).
- Any change to a schema or persisted format.

### Verification

With the markers removed, the timing and cap tests fail with "not implemented" and the scan lists today's sites. With them restored, all three files pass.

### Expected handoff content

The stub signatures, the answer type used, and the failure lines observed with the markers removed. Any deviation from the planned files, with the reason.

### Commit subject

`test(text): freeze the linear-whitespace and field-cap acceptance tests`

### Commit body

Add expected-failure acceptance tests for linear-time whitespace helpers at 100k and 200k spaces, a scan that no quadratic whitespace pattern remains in src/, and caps on a code review finding's message, suggestion and file. Stub the helpers and the cap check that the tests load.

---

## phase-12 — Make whitespace handling linear and cap agent text {#phase-12-linear-whitespace}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5. Its effort is high because fourteen sites must keep exactly the same results, which an equivalence property must prove.

Every function that collapses or trims whitespace in agent text runs in linear time with unchanged results, and a code review answer whose finding message, suggestion or file is over its cap is refused, naming the field and the limit.

### Detailed instructions

- Implement `src/domain/text/whitespace.ts`. `collapseLineBreakRuns` is `text.replace(/\s+/g, (run) => (<run contains \n, or \r when breaks is "cr-or-lf"> ? " " : run))`. A greedy `\s+` match never backtracks into failure, so this is linear. `trimTrailingWhitespace` is `text.trimEnd()`, the same whitespace set as `\s`.
- Rewrite each site to use the helpers, keeping its results identical. Sites with `\s*(?:\r\n?|\n)\s*` followed by `.trim()` use `collapseLineBreakRuns(text, "cr-or-lf").trim()`: authoring/markdown.ts, renderPlanV0_25_0.ts, renderPlanV0_26_0.ts, renderPlanV0_32_0.ts, renderPlanV0_38_0.ts, renderSpecV0_17_0.ts and renderSpecV0_25_0.ts. reportText.ts uses "cr-or-lf" without trim. interactive/handoff.ts:191, interactive/reviewedPhases.ts and infra/providers/agentErrorLog.ts use "lf" (`\s*\r?\n\s*` needs a `\n`), with `.trim()` where the original had it. revise/revision.ts uses `trimTrailingWhitespace`.
- interactive/handoff.ts:65: replace `/^## (.+?)\s*$/` with a linear parse that gives the same title. The line must start with `## ` and have at least one character after it. The title is `rest.slice(0, Math.max(1, rest.trimEnd().length))`, where `rest` is the text after `## `.
- plan/finalize.ts: replace PHASE_TITLE_RE with a linear parse that accepts and captures exactly what the regex does: case-insensitive `phase-` id, any of the three dashes, and the title before a final `{#…}` with only whitespace after. Keep the exported behaviour identical.
- Implement `capCodeReviewAnswer` in `src/domain/review/agentTextCaps.ts` over every finding. The first field over its cap fails with `findings[<i>].<field>: longer than <limit> characters (limit <limit>)`. Call it in the app where a code review session's answer is decoded (grep the answer decoder's callers in src/app/, for example reviewCode.ts). Refuse an over-cap answer through the same path as an answer that fails to decode, so the corrective resume and the error reporting apply unchanged. Do not change any schema in src/schemas/.
- In the three acceptance test files, change every `it.fails` to `it`, and change nothing else.
- Create `tests/unit/text/whitespaceEquivalence.test.ts`, fast-check with a fixed seed over short strings (at most 40 characters) drawn from spaces, tabs, `\r`, `\n`, `\u2028`, `\u00a0` and letters. Each helper call equals the original regex replacement it replaces, written in the test, for each break mode and for trimming. The handoff heading parse and the finalize title parse equal their original regexes on generated heading lines. Create `tests/unit/text/agentTextEntriesLinear.test.ts`, which measures the real entries the same way as the acceptance test (20k pre-check, then best of 7 at 100k and 200k): the handoff heading parser on `## ` + n spaces + `x`, the finalize title parser on `## phase-01 — ` + n spaces, reportText on n spaces, and the revision trim on n spaces + `x`. Add an app-level test that a review session answering an over-cap message is refused with the field and the limit in its error.

### Planned files to create

- `tests/unit/text/whitespaceEquivalence.test.ts`
- `tests/unit/text/agentTextEntriesLinear.test.ts`

### Planned files to edit

- `src/domain/text/whitespace.ts`
- `src/domain/review/agentTextCaps.ts`
- `src/domain/reportText.ts`
- `src/domain/authoring/markdown.ts`
- `src/domain/authoring/renderPlanV0_25_0.ts`
- `src/domain/authoring/renderPlanV0_26_0.ts`
- `src/domain/authoring/renderPlanV0_32_0.ts`
- `src/domain/authoring/renderPlanV0_38_0.ts`
- `src/domain/authoring/renderSpecV0_17_0.ts`
- `src/domain/authoring/renderSpecV0_25_0.ts`
- `src/domain/interactive/handoff.ts`
- `src/domain/interactive/reviewedPhases.ts`
- `src/domain/plan/finalize.ts`
- `src/domain/revise/revision.ts`
- `src/infra/providers/agentErrorLog.ts`
- `src/app/reviewCode.ts`
- `tests/unit/text/whitespaceLinear.test.ts`
- `tests/unit/text/noQuadraticWhitespace.test.ts`
- `tests/unit/review/agentTextCaps.test.ts`

### Optional files that may be edited

- `src/app/reviewCompliance.ts`
- `src/app/codeReviewSession.ts`
- `tests/unit/reviewCode.test.ts`

### Boundary contracts

Producer: the domain whitespace helpers and `capCodeReviewAnswer`. Consumers: the domain renderers and parsers named above, the agent error log, and the app use case that reads a code review answer. That use case refuses an over-cap answer through its existing malformed-answer path.

### Test strategy

- each helper and parser gives the same result as the regex it replaces — small · metamorphic · the original regex applied to the same generated input, fixed seed · in-phase
- the handoff heading, finalize title, reportText and revision trim entries run in linear time — small · boundary · 20k pre-check, then best of 7 at 200k under 100 ms and within 3x of 100k · in-phase · ac-regex-linear
- a code review session answer over a cap is refused naming the field and the limit — small · example · the use case's refusal text · in-phase · ac-field-caps

### Implementation order

1. Helpers.
2. The simple replacement sites.
3. The handoff heading and finalize title parsers.
4. Caps and their call in the app.
5. Remove the acceptance markers, then add the in-phase tests.

### Excluded scope

- Bounded buffering of provider and gate output (SEC-25).
- Declaring caps in any published JSON schema or persisted format.
- Caps on fields other than a code review finding's message, suggestion and file.

### Verification

The three acceptance files pass without markers, and the equivalence property shows the rewritten sites give the same results as before.

### Expected handoff content

Each rewritten site with the helper and mode it uses, where capCodeReviewAnswer is called, and how an over-cap answer is reported. Any deviation from the planned files, with the reason.

### Commit subject

`fix(text): handle agent whitespace in linear time and cap finding text`

### Commit body

Replace the quadratic whitespace regexes over agent text with two linear domain helpers and linear parsers for handoff headings and phase titles, with identical results. A code review answer whose finding message, suggestion or file exceeds its cap is now refused, naming the field and the limit.

---

## phase-13 — Freeze the audit toolkit's acceptance tests {#phase-13-audit-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5. Its effort is high because the fixture must isolate shell scripts completely (PATH, HOME, git config) and stay deterministic.
**Acceptance phase:** passed by phase-14
**Acceptance test files:** `tests/fixtures/securityAudit/toolkit.ts`, `tests/integration/securityAuditToolkit.test.ts`

Freeze, as expected-failure acceptance tests, that run-audit.sh treats a crashed check or a tool error as a high finding, exits non-zero on an unknown check before running any, starts from an empty output directory, and that each check covers what it claims.

### Detailed instructions

- Create `tests/fixtures/securityAudit/toolkit.ts`. `makeAuditRepo()` makes a temp dir and copies the repository's `scripts/security/*.sh` into `<tmp>/scripts/security/`, read at call time so later script changes are copied. It `git init`s the repo, configures user.name and user.email locally, and commits a seed file, all through `boundedOutput`/`boundedSpawn` from `tests/helpers/boundedSpawn.ts` with `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_NOSYSTEM=1` and `HOME=<tmp>/home`. `installStub(repo, name, script)` writes an executable `#!/bin/sh` stub into `<tmp>/bin`. Every stub appends `<name> <args…>` to `<tmp>/calls.log`. `runAudit(repo, args, extraEnv)` runs `bash <tmp>/scripts/security/run-audit.sh …args` with an explicit env: `PATH=<tmp>/bin:/usr/bin:/bin`, `HOME`, `AUDIT_OUT_DIR=<tmp>/out`, `NO_COLOR=1`, `FAIL_ON=high`, plus extraEnv, with the bound SCRIPT_BOUND_MS. It returns the status, stderr, the parsed `findings.jsonl` lines and `calls.log`. Stubs exist for `pnpm`, `npm`, `semgrep`, `gitleaks` and `osv-scanner`; each test installs only the ones it needs. No test runs a real audit tool, reads a token, or reaches the network.
- Create `tests/integration/securityAuditToolkit.test.ts`, with one `it.fails` per row below.
- ac-audit-crash: replace the copied `deps-audit.sh` with `exit 3`, and install a `semgrep` stub that prints an error to stderr and exits 2 without writing its output. Run `run-audit.sh deps code`. findings.jsonl holds a high finding whose check is `deps` and whose title or detail contains `3`, and a high finding whose check is `code` naming semgrep. The exit status is 1.
- ac-audit-unknown: run `run-audit.sh secretz` with no other argument. The status is non-zero, and calls.log is empty (no stub was run).
- ac-audit-fresh: pre-create `<tmp>/out/semgrep.json` with `{"results":[{"check_id":"old"}]}`, and install a semgrep stub that exits 2 before writing. Run `run-audit.sh code`. `<tmp>/out/semgrep.json` no longer exists, and findings.jsonl holds a high `code` finding naming semgrep.
- ac-audit-coverage, one test per row. (1) With no gitleaks on PATH, a committed file holding `-----BEGIN RSA PRIVATE KEY-----` gives a high `secrets` finding naming it. (2) With a gitleaks stub that writes a report holding one `"RuleID"` and exits 1 only when its args contain `--no-git`, an uncommitted file gives a high `secrets` finding, and calls.log shows `--no-git`. (3) A committed `npm/bin/phax` containing `eval(` gives a `code` finding naming `npm/bin/phax`. (4) A committed `src/x.mts` containing `eval(` gives a `code` finding naming `src/x.mts`. (5) An `npm/bin/phax` that follows `res.headers.location` and contains `https://github.com/` gives a `release` finding about redirects. (6) A `dist/release/x.sha256` whose second field is `../x` gives a high `release` finding naming the sidecar, and no checksum line for `../x`. (7) With a pnpm stub that writes `{"metadata":{"vulnerabilities":{"critical":0,"high":0,"moderate":0,"low":0}}}`, calls.log's `pnpm audit` line has no `--prod`. (8) With an npm stub and `npm/package.json` present, `<tmp>/out/npm-pack.json` does not exist after `run-audit.sh release`.
- Mark every test `it.fails`. Before committing, remove the markers locally and run `pnpm test tests/integration/securityAuditToolkit.test.ts`. Each test must fail on its own assertion against today's scripts (exit 0, file present, no finding, `--prod` present), not on a fixture error. Copy each failure line into the handoff, restore the markers, and run the file again: it must pass.
- Do not run run-audit.sh outside these tests. Do not edit any file under scripts/security/.

### Planned files to create

- `tests/fixtures/securityAudit/toolkit.ts`
- `tests/integration/securityAuditToolkit.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: the operator and CI, who read run-audit.sh's exit code (0 clean, 1 a finding at or above FAIL_ON, 2 usage) and findings.jsonl. Producer: the scripts under scripts/security/. The tests freeze the exit codes and findings, with stub tools standing in for the real ones.

### Test strategy

- a check that exits 3 and a semgrep that errors each become a high finding and the audit exits 1 — medium · example · findings.jsonl lines and exit status · acceptance · ac-audit-crash
- an unknown check name exits non-zero before any check runs — medium · example · exit status and empty stub call log · acceptance · ac-audit-unknown
- a stale semgrep.json is gone and a failing semgrep is a high finding — medium · example · output directory listing and findings · acceptance · ac-audit-fresh
- each coverage fix produces its finding, refusal or argv — medium · table · finding, call log or file presence per fixture row · acceptance · ac-audit-coverage

### Implementation order

1. Fixture: copy, git, stubs, runner.
2. Tests per criterion, marked.
3. Unmark locally, confirm each failure reason, restore the markers.

### Excluded scope

- Any change under scripts/security/ (phase-14).
- Running the real audit tools.

### Verification

With the markers removed, every row fails on its assertion against today's scripts. With them restored, the file passes, and calls.log shows that only stubs ran.

### Expected handoff content

The fixture's exported helpers and env, each stub's behaviour, and each row's failure line observed with the markers removed. Any deviation from the planned files, with the reason.

### Commit subject

`test(audit): freeze the audit toolkit acceptance tests`

### Commit body

Add expected-failure acceptance tests that run the security audit scripts in a temporary repository, with stub tools on PATH. They require a crashed check or tool error to be a high finding, an unknown check to exit non-zero before running, a fresh output directory, and the secret, code, release and dependency coverage the toolkit claims.

---

## phase-14 — Make the audit toolkit fail closed {#phase-14-audit-fail-closed}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5.

run-audit.sh exits 2 on an unknown check before running any, empties its output directory first, and turns any check exit other than 0, 1 or 2 and any tool error into a high finding. The checks match secret patterns that begin with a dash, keep the redirect check live, audit dev dependencies, scan npm/bin/phax and .mts files, scan the working tree in gitleaks mode, stop writing npm-pack.json, and refuse a sidecar that names another file.

### Detailed instructions

- `scripts/security/run-audit.sh`: before anything else, check every requested name with `script_for`. On the first unknown one, log `unknown check: <name> (valid: deps secrets code release)` and exit 2 before running any check. Refuse to clear an unsafe AUDIT_OUT_DIR with exit 2: an empty value, `/`, `$HOME` or `$REPO_ROOT`. Otherwise `mkdir -p` it and delete its contents (`find "$AUDIT_OUT_DIR" -mindepth 1 -delete`). After each check, an rc of 0, 1 or 2 is normal. Any other rc appends a high finding via `CHECK_NAME=<check> finding high "check exited <rc> — treated as high"` (sourcing lib.sh's `finding` with AUDIT_JSONL set). Remove the unused `worst` variable. Exit codes: 0 clean, 1 a finding at or above FAIL_ON, 2 usage. Update the header comment.
- `scripts/security/secrets-scan.sh`: in the fallback, use `grep -nEo -e "$pat" -- "$f"`. For gitleaks, scan the working tree with `--no-git` added to the working-tree `detect` call, and keep the history call (SCAN_HISTORY=1) as is. A gitleaks exit other than 0 or 1 is a high finding naming the exit code, not a count of secrets.
- `scripts/security/code-scan.sh`: add `--include='*.mts'` to each grep, and run each pattern also over `npm/bin/phax` explicitly (a second grep without `--include`, since the file has no extension). Delete `$AUDIT_OUT_DIR/semgrep.json` before running semgrep. Capture semgrep's exit status without `|| true`: 0 means no findings, 1 means findings (the existing med finding), and any other status, or a missing or empty output, is a high finding naming semgrep and the status.
- `scripts/security/deps-audit.sh`: run `pnpm audit --json` without `--prod`, and update the messages that said production deps. osv-scanner: capture its exit status. 0 is clean and 1 is vulnerabilities (the existing med finding). Any other status is a high finding naming osv-scanner and the status.
- `scripts/security/release-audit.sh`: stop writing `npm-pack.json`; the text packlist stays. In the redirect check, drop `github\.com` from the exclusion and keep `hostname|URL\(`, so a mention of GitHub no longer suppresses it. For each sidecar, the name in its second field must equal the sidecar's basename without `.sha256`. Otherwise record `finding high "Sidecar names another file: <sidecar>"` and skip it.
- Update `scripts/security/README.md` with the exit codes (0, 1, 2), the unknown-check refusal, the emptied output directory, and that a crashed check or tool error is a high finding. Follow the write-docs skill and rewrite each touched paragraph whole.
- In `tests/integration/securityAuditToolkit.test.ts`, change every `it.fails` to `it`, and change nothing else in it or in `tests/fixtures/securityAudit/toolkit.ts`.
- Create `tests/integration/securityAuditExit.test.ts`, using the fixture. A clean run (all stubs clean) exits 0 with no high finding. A med-only run exits 0 under FAIL_ON=high and 1 under FAIL_ON=med. AUDIT_OUT_DIR set to the temp repo's root exits 2 and leaves the repo intact. Check that `tests/integration/releaseAudit.test.ts` still passes, and adapt it only if it pinned npm-pack.json or the old redirect exclusion.

### Planned files to create

- `tests/integration/securityAuditExit.test.ts`

### Planned files to edit

- `scripts/security/run-audit.sh`
- `scripts/security/secrets-scan.sh`
- `scripts/security/code-scan.sh`
- `scripts/security/deps-audit.sh`
- `scripts/security/release-audit.sh`
- `scripts/security/README.md`
- `tests/integration/securityAuditToolkit.test.ts`

### Optional files that may be edited

- `scripts/security/lib.sh`
- `tests/integration/releaseAudit.test.ts`

### Boundary contracts

Producer: run-audit.sh and the four checks. Consumers: CI and the operator, who read the exit code and findings.jsonl. Contract: 0 clean, 1 a finding at or above FAIL_ON, 2 usage. A check's own exit of 0, 1 or 2 means clean, med or high, and anything else is a high finding.

### Test strategy

- exit status follows FAIL_ON and the findings, and a clean run exits 0 — medium · table · exit status per FAIL_ON and findings row · in-phase
- an unsafe AUDIT_OUT_DIR is refused before anything is deleted — medium · boundary · exit 2 and the repository intact · in-phase · ac-audit-fresh

### Implementation order

1. run-audit.sh: names, output directory, exit mapping.
2. Each check script's fixes.
3. README.
4. Remove the acceptance markers, then add the in-phase exit tests.

### Excluded scope

- Any audit change outside scripts/security/.
- SEC-13's release split (spec §7).
- Running run-audit.sh outside a test.

### Verification

The acceptance file passes without markers using only stub tools, and calls.log shows `--no-git` and a `pnpm audit` without `--prod`.

### Expected handoff content

Each script change with the criterion it serves, the final exit-code table, and whether releaseAudit.test.ts needed a change. Any deviation from the planned files, with the reason.

### Commit subject

`fix(audit): make the security audit toolkit fail closed`

### Commit body

run-audit.sh now refuses an unknown check with exit 2 before running any, empties its output directory first, and records a high finding for a check that crashes. The checks match secret patterns that start with a dash, scan the working tree with gitleaks --no-git, cover npm/bin/phax and .mts files, audit dev dependencies, treat semgrep and osv-scanner errors as high findings, keep the redirect check live, refuse a sidecar naming another file and stop writing the unread npm-pack.json.

---

## phase-15 — Freeze the publish-adoption and rooted-git acceptance tests {#phase-15-publish-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5. Its effort is high because two integration harnesses (publish, finding post) must be driven exactly as phax drives itself.
**Acceptance phase:** passed by phase-16
**Acceptance test files:** `tests/integration/publishAdoption.test.ts`, `tests/integration/findingPostRooted.test.ts`, `tests/unit/rootedGitCallSites.test.ts`

Freeze, as expected-failure acceptance tests, that publish adopts no cross-repository, closed or foreign-commit pull request on its head branch, and that `phax finding post` pushes without running the worktree's hooks.

### Detailed instructions

- Stub in `src/ports/github.ts`: export `interface PullRequestCandidate { readonly url: string; readonly state: "OPEN" | "CLOSED" | "MERGED"; readonly isCrossRepository: boolean; readonly headRepositoryOwner: string; readonly headRefOid: string }`. The port method is unchanged.
- Stub in `src/infra/fakes/github.ts`: add `seedPullRequests(branch: string, candidates: readonly PullRequestCandidate[])`, stored per branch. For now, `findPullRequestForBranch` returns the first seeded candidate's url when there is one, then falls back to `existingPrs` as today.
- Create `tests/integration/publishAdoption.test.ts`. Drive publish the way `tests/integration/publishRun.test.ts` does, through its harness. Read from that file how the pushed commit (the final branch head) is known. For each case, seed one candidate on the run's head branch: (b) OPEN, cross-repository, at the pushed commit; (c) CLOSED, same repository, at the pushed commit; (d) OPEN, same repository, at another 40-hex commit. Each case's publish calls `createPullRequest`, and the URL it records is not the seeded one. One `it.fails` per case. Case (a), an open same-repo pull request at the pushed commit, holds today, so phase-16 tests it in-phase.
- Create `tests/integration/findingPostRooted.test.ts`, reusing `tests/fixtures/findings/prRunRepo.ts` and `tests/fixtures/findings/fateRunRepo.ts` as `tests/integration/findingPost.test.ts` does (same vi.mock of node:os, beforeEach and afterEach). After `fixF2`, find the hooks directory with `boundedOutput("git", ["-C", <final worktree>, "rev-parse", "--path-format=absolute", "--git-path", "hooks"], …)`. Write an executable `pre-push` hook there that creates `<tmp>/hook-ran` and exits 0. Run `finding post <run> F2` through `runnerCall`. Assert exit 0, that the remote head equals the run branch head (the push happened), and that `<tmp>/hook-ran` does not exist.
- Create `tests/unit/rootedGitCallSites.test.ts`. Read `src/cli/definitions/finding.ts`, `src/cli/definitions/records.ts` and `src/cli/definitions/recordsExplain.ts`; none of them may contain the identifier `NodeGitLayer` as a whole word. Each must use `makeNodeGitLayer({ repoRoot: … })` instead.
- Mark every test `it.fails`. Before committing, remove the markers locally and run `pnpm test tests/integration/publishAdoption.test.ts tests/integration/findingPostRooted.test.ts tests/unit/rootedGitCallSites.test.ts`. The publish cases must fail because the seeded URL is adopted. The finding post test must fail because `hook-ran` exists. The scan must fail listing the three files. Copy each failure line into the handoff, restore the markers, and run them again: they must pass.
- Use a temp dir for every repository and PHAX_HOME. Never call the real gh: the fixtures install a fake gh.

### Planned files to create

- `tests/integration/publishAdoption.test.ts`
- `tests/integration/findingPostRooted.test.ts`
- `tests/unit/rootedGitCallSites.test.ts`

### Planned files to edit

- `src/ports/github.ts`
- `src/infra/fakes/github.ts`

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: publishRun, which needs each existing pull request's state, repository and head commit. Producer: the GitHub port. The frozen shape is PullRequestCandidate and the fake's seedPullRequests. `finding post` and records consume the Git port, and the rooted layer (CurrentWorktreeGuard, hooksPath=/dev/null, fsmonitor off) must be what they receive.

### Test strategy

- publish opens its own pull request instead of adopting a cross-repository, closed or other-commit one — medium · table · fake GitHub calls and the recorded pull request URL per case · acceptance · ac-publish-adopt
- finding post pushes without running the worktree's pre-push hook — medium · example · hook marker absent and remote head equal to the run branch head · acceptance · ac-finding-rooted
- finding, records and records explain provide the rooted git layer — small · example · source scan offender list · acceptance · ac-finding-rooted

### Implementation order

1. Port type and fake seeding.
2. Publish cases, finding post test and scan, marked.
3. Unmark locally, confirm each failure reason, restore the markers.

### Excluded scope

- Changing the port method's return, the gh query or adoption logic (phase-16).
- Switching any git layer (phase-16).
- Adopting case (a), which phase-16 tests in-phase.

### Verification

With the markers removed, each test fails for its stated reason on today's tree. With them restored, all three files pass.

### Expected handoff content

The PullRequestCandidate type, the fake's new method, how the tests learn the pushed commit, the hook path used, and the failure lines observed with the markers removed. Any deviation from the planned files, with the reason.

### Commit subject

`test(publish): freeze pull request adoption and rooted push acceptance tests`

### Commit body

Add expected-failure acceptance tests that publish does not adopt a cross-repository, closed or other-commit pull request on its head branch, that finding post pushes without the worktree's hooks, and that finding and records use the rooted git layer. Add the PullRequestCandidate type and the fake GitHub's seeding of candidates.

---

## phase-16 — Adopt only phax's own pull request and root finding and records git {#phase-16-publish-rooted}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5.

Publish adopts an existing pull request on its head branch only when it is open, from the same repository, and at the commit phax pushed, and otherwise creates its own. `phax finding post`, `phax finding list` and the `phax records` subcommands run git through the rooted layer.

### Detailed instructions

- Create `src/schemas/ghPullRequestList.ts`. It decodes `gh pr list --json url,state,isCrossRepository,headRepositoryOwner,headRefOid` output: an array of `{ url, state: "OPEN"|"CLOSED"|"MERGED", isCrossRepository: boolean, headRepositoryOwner: { login: string }, headRefOid: 40-hex string }`, mapped to PullRequestCandidate with `headRepositoryOwner` as the login. A refusal names the path. Do not export it from the schemas package.
- `src/ports/github.ts`: `findPullRequestForBranch(branch, repo)` returns `Effect.Effect<ReadonlyArray<PullRequestCandidate>, GitHubError>`. `src/infra/github.ts` runs `gh pr list --head <branch> --state all --json url,state,isCrossRepository,headRepositoryOwner,headRefOid` and decodes the output. A decode failure is a GitHubError naming the decoder's refusal. `src/infra/fakes/github.ts` returns the seeded candidates. A URL seeded through `seedExistingPr` becomes an OPEN, same-repo candidate at a head the existing tests configure, so those tests keep their meaning. Update `tests/unit/publish/githubFake.test.ts`.
- Create `src/domain/publish/adoption.ts` with `adoptablePullRequest(candidates, pushedCommit): PullRequestCandidate | null`, which returns the first candidate that is OPEN, not cross-repository, and whose headRefOid equals pushedCommit.
- `src/app/publishRun.ts`, at the adoption site (around line 607): read the pushed commit (the final phase branch head that publish just pushed) through the Git port, then adopt `adoptablePullRequest(...)` when it is non-null. Otherwise create a pull request as today.
- Rooted git: in `src/cli/definitions/finding.ts` (finding list near line 162, finding post near line 775), `src/cli/definitions/records.ts` (lines near 189, 363, 508 and 695) and `src/cli/definitions/recordsExplain.ts` (near line 971), replace `NodeGitLayer` with `makeNodeGitLayer({ repoRoot: <the command's repo root> })`. Where a command has no config in scope, use the repository root it already resolves (for example through `src/cli/definitions/shared.ts`). Remove the now-unused `NodeGitLayer` imports.
- In the three acceptance test files, change every `it.fails` to `it`, and change nothing else.
- Create `tests/unit/publish/adoption.test.ts`: a table over state × isCrossRepository × head (pushed or other), plus first-adoptable-wins ordering. Create `tests/unit/schemas/ghPullRequestList.test.ts`: a valid list decodes, and fast-check fuzz (fixed seed) of arbitrary JSON values is refused with a typed error, never a throw. Add case (a) to a new `tests/integration/publishAdoptionOwn.test.ts`, using the same harness as publishAdoption.test.ts: an OPEN same-repo candidate at the pushed commit is adopted, and `createPullRequest` is not called.

### Planned files to create

- `src/schemas/ghPullRequestList.ts`
- `src/domain/publish/adoption.ts`
- `tests/unit/publish/adoption.test.ts`
- `tests/unit/schemas/ghPullRequestList.test.ts`
- `tests/integration/publishAdoptionOwn.test.ts`

### Planned files to edit

- `src/ports/github.ts`
- `src/infra/github.ts`
- `src/infra/fakes/github.ts`
- `src/app/publishRun.ts`
- `src/cli/definitions/finding.ts`
- `src/cli/definitions/records.ts`
- `src/cli/definitions/recordsExplain.ts`
- `tests/unit/publish/githubFake.test.ts`
- `tests/integration/publishAdoption.test.ts`
- `tests/integration/findingPostRooted.test.ts`
- `tests/unit/rootedGitCallSites.test.ts`

### Optional files that may be edited

- `src/cli/definitions/shared.ts`
- `tests/integration/publishRun.test.ts`
- `tests/integration/findingPost.test.ts`

### Boundary contracts

Producer: the GitHub port, which now answers every candidate on the head branch with its state, repository and head commit, decoded at the infra boundary. Consumer: publishRun, which decides through the pure `adoptablePullRequest`. The Git port consumers in finding and records receive the rooted layer from their cli definitions.

### Test strategy

- publish adopts an open same-repository pull request at the pushed commit without creating one — medium · example · adopted URL and no createPullRequest call · in-phase · ac-publish-adopt
- the adoption rule picks exactly the open, same-repository, pushed-commit candidate — small · table · chosen candidate per (state, cross-repository, head) row · in-phase · ac-publish-adopt
- gh pr list output decodes or is refused with a typed error, never a crash — small · fuzz · the decoder's refusal, fixed seed · in-phase

### Implementation order

1. Schema decoder.
2. Port, infra adapter and fake.
3. Domain adoption rule.
4. publishRun adoption.
5. Rooted git call sites.
6. Remove the acceptance markers, then add the in-phase tests.

### Excluded scope

- Any other publish behaviour.
- Git call sites outside finding, records and records explain.

### Verification

The acceptance files pass without markers. finding post pushes with the hook unrun. Adoption follows the table.

### Expected handoff content

The new port signature, the decoder's module, where the pushed commit is read, the repo-root source of each switched call site, and any existing test adapted. Any deviation from the planned files, with the reason.

### Commit subject

`fix(publish): adopt only phax's own pull request and root finding git`

### Commit body

Publish now asks gh for every pull request on the run's head branch with its state, repository and head commit, and adopts one only when it is open, from this repository and at the commit phax pushed. Otherwise it opens its own. finding post, finding list and the records subcommands now run git through the rooted layer, so a worktree's hooks and fsmonitor never run.

---

## phase-17 — Freeze the MCP, Codex completion, mention and validate acceptance tests {#phase-17-residuals-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5.
**Acceptance phase:** passed by phase-18
**Acceptance test files:** `tests/integration/mcpAllowResolved.test.ts`, `tests/unit/providers/codexCompletionMcp.test.ts`, `tests/unit/publish/mentionsBacktick.test.ts`, `tests/integration/validateSubmodules.test.ts`

Freeze, as expected-failure acceptance tests, that a relative mcp.allow entry reaches Claude as the main checkout's absolute path, that a sealed Codex completion ignores the user's config, that mentions beside backticks are neutralised, and that `phax validate` names the submodules a `**/` glob skips.

### Detailed instructions

- Create `tests/integration/mcpAllowResolved.test.ts`. In a temp git repo (built as `tests/unit/loadConfig.test.ts` or `tests/integration/loadConfigLayers.test.ts` build theirs, with a temp PHAX_HOME), write `phax.json` with `security.mcp` `{ "mode": "allowlist", "allow": ["./mcp.json"] }` and an `mcp.json`. Load the config with the same loader those tests use. Assert that `config.security.mcp.allow` equals `[<realpath repo>/mcp.json]`. Then resolve a secure policy with `resolveSecurityPolicy({ mode: "secure", worktreePath: <another temp dir>, config: config.security })`, build Claude's permission flags with the function in `src/domain/session/claudePermissionFlags.ts`, and assert that the value after `--mcp-config` is `<realpath repo>/mcp.json`.
- Create `tests/unit/providers/codexCompletionMcp.test.ts`. `buildCodexCompletionArgs(options)` (from `src/infra/providers/codexCli.ts`) includes `--ignore-user-config`, and no argument starts with `mcp_servers`.
- Create `tests/unit/publish/mentionsBacktick.test.ts`. For each of "`` @victim `" and "see `@victim", the output of `withoutMentions` (from `src/domain/publish/markdownSafe.ts`) has no `@victim` outside a code span. Write a small CommonMark reference in the test: scan left to right, pair a backtick run only with the next run of equal length, and treat everything else as text. Assert that every `@victim` lies inside a span the reference finds. Leave out "`a` @victim", which already passes.
- Create `tests/integration/validateSubmodules.test.ts`. In a temp git repo with a `.gitmodules` declaring `vendor/lint-rules` (path and url; a declaration, no clone), and `phax.json` `protectedPaths` `["**/allow.json", "vendor/**/allow.json"]`, run `phax validate` the way `tests/unit/cli/validate.test.ts` does. Its `  protected paths:` line contains `**/allow.json (config; skips submodule vendor/lint-rules)` and `vendor/**/allow.json (config; skips submodule vendor/lint-rules)`. If validate reports these globs with an origin other than `config`, use the origin it prints and say so in the handoff.
- Mark every test `it.fails`. Before committing, remove the markers locally and run `pnpm test` on the four files. mcp must fail because the entry stays relative. codex must fail because `--ignore-user-config` is absent. mentions must fail because `@victim` is left bare. validate must fail because the line has no `skips submodule`. None may fail on fixture setup. Copy each failure line into the handoff, restore the markers, and run them again: they must pass.
- Read no real ~/.claude or ~/.codex. Start git only through boundedSpawn or boundedOutput, or through the helpers the copied tests use.

### Planned files to create

- `tests/integration/mcpAllowResolved.test.ts`
- `tests/unit/providers/codexCompletionMcp.test.ts`
- `tests/unit/publish/mentionsBacktick.test.ts`
- `tests/integration/validateSubmodules.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumers: Claude's argv builder, the preflight and the Codex session, which all read `config.security.mcp.allow`. The producer is the config loader. The Codex completion argv, `withoutMentions` and validate's protected-paths line are each tested at their public entry.

### Test strategy

- a relative mcp.allow entry is the main checkout's absolute path in the loaded config and in Claude's --mcp-config — medium · example · resolved config and Claude argv · acceptance · ac-mcp-resolve
- a sealed Codex completion carries --ignore-user-config and no MCP server override — small · example · completion argv · acceptance · ac-codex-completion
- a mention next to an unequal or unclosed backtick run is neutralised — small · example · CommonMark equal-length span reference · acceptance · ac-mention
- validate marks each ** glob with the declared submodule it skips — medium · example · validate's protected paths line · acceptance · ac-validate-submodule

### Implementation order

1. Find the loader and validate harnesses in the existing tests.
2. Write the four tests, marked.
3. Unmark locally, confirm each failure reason, restore the markers.

### Excluded scope

- Any source change (phase-18).
- The "`a` @victim" input (phase-18, in-phase).

### Verification

With the markers removed, each test fails on its stated assertion on today's tree. With them restored, the four files pass.

### Expected handoff content

The harness each test copies, the exact validate line observed today, and the failure lines observed with the markers removed. Any deviation from the planned files, with the reason.

### Commit subject

`test(security): freeze the mcp, completion, mention and validate acceptance tests`

### Commit body

Add expected-failure acceptance tests that a relative mcp.allow entry resolves to the main checkout for Claude, that sealed Codex completions ignore the user's config, that mentions beside backticks are neutralised, and that phax validate names the submodules a ** glob skips.

---

## phase-18 — Resolve mcp.allow, seal Codex completions, neutralise mentions and name skipped submodules {#phase-18-residual-fixes}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5.

A relative mcp.allow entry always means the main checkout's file for every consumer, sealed Codex completions run with --ignore-user-config, a mention beside a backtick never survives, and `phax validate` names the submodules a `**/` protected glob does not reach.

### Detailed instructions

- `src/app/loadConfig.ts`: resolve `security.mcp.allow` with the same `resolvePathList` used for `filesystem` (against the git root, with `~` expanded) when building `resolvedSecurity`. resolvePolicy then passes absolute paths, and the preflight (`src/app/runPreflight.ts`), Codex (`src/app/mcpAllowServers.ts`) and Claude all get the same path. Add a test comment in the acceptance-adjacent in-phase test recording that the path is absolute whatever Claude does with a relative `--mcp-config` (q-mcp-claude-relative).
- `src/infra/providers/codexCli.ts`: `buildCodexCompletionArgs` adds `--ignore-user-config` (the `CODEX_IGNORE_USER_CONFIG` constant from `src/domain/session/codexMcp.ts`) and never an `mcp_servers` override. Comment that a sealed completion runs the disabled MCP mode.
- `src/domain/publish/markdownSafe.ts`: rewrite `withoutMentions` with a linear left-to-right scan. A backtick run opens a code span only if a later run of the same length closes it, and that text is kept as is. Everything else is text, where every `@name` or `@scope/pkg` token not preceded by a word character becomes a code span. A backtick directly before `@` no longer protects it. Keep `codeSpan` unchanged, and keep emails (`a@b`) untouched.
- `src/domain/security/protectedPaths.ts`: add `skippedSubmodules(glob, submodules): readonly string[]`. For a glob containing `**/`, it returns each declared submodule path the glob could reach below (use the existing `reachesBelow`), in declaration order. For any other glob it returns `[]`. `src/cli/definitions/validate.ts` (around line 307) renders each entry as `<glob> (<origin>; skips submodule <path>)`, or `skips submodules <a>, <b>` for several, using the submodule list validate already reads for `submoduleConflict`. Rendering only; the decision stays in domain.
- In the four acceptance test files, change every `it.fails` to `it`, and change nothing else.
- Create `tests/unit/publish/mentionsProperty.test.ts`: the example "`a` @victim" (the mention is neutralised and the span kept), plus a fast-check property (fixed seed) over strings of backticks, spaces, letters, `@` and `/`. For every input, every `@name` in the output lies inside a code span closed by an equal-length run, by the same reference as the acceptance test, written again in this file. Create `tests/unit/security/skippedSubmodules.test.ts`, a table over globs (`**/x`, `vendor/**/x`, `other/**/x`, `vendor/lint-rules/x`, `*.json`) × submodules. Create `tests/integration/mcpAllowConsumers.test.ts`: with the relative entry, the preflight's readability check and `readCodexMcpAllowServers` read `<repo>/mcp.json`, even with the process cwd set to another temp dir.

### Planned files to create

- `tests/unit/publish/mentionsProperty.test.ts`
- `tests/unit/security/skippedSubmodules.test.ts`
- `tests/integration/mcpAllowConsumers.test.ts`

### Planned files to edit

- `src/app/loadConfig.ts`
- `src/infra/providers/codexCli.ts`
- `src/domain/publish/markdownSafe.ts`
- `src/domain/security/protectedPaths.ts`
- `src/cli/definitions/validate.ts`
- `tests/integration/mcpAllowResolved.test.ts`
- `tests/unit/providers/codexCompletionMcp.test.ts`
- `tests/unit/publish/mentionsBacktick.test.ts`
- `tests/integration/validateSubmodules.test.ts`

### Optional files that may be edited

- `tests/unit/providers/codexCli.test.ts`
- `tests/unit/cli/validate.test.ts`
- `tests/unit/loadConfig.test.ts`
- `src/app/mcpAllowServers.ts`
- `src/app/runPreflight.ts`

### Boundary contracts

Producer: the config loader, which resolves mcp.allow once. Consumers: Claude's flags, the preflight and Codex, unchanged, which read the absolute path. Producer: `skippedSubmodules` (domain). Consumer: validate's line rendering (cli).

### Test strategy

- "`a` @victim" keeps its span and neutralises the mention — small · example · expected output text · in-phase · ac-mention
- no generated input leaves a mention outside an equal-length code span — small · property · CommonMark span-pairing reference, fixed seed · in-phase · ac-mention
- each glob skips exactly the submodules it could reach below — small · table · expected submodule list per (glob, submodules) row · in-phase · ac-validate-submodule
- the preflight and Codex read the main checkout's file whatever the cwd — medium · example · path read and servers decoded · in-phase · ac-mcp-resolve

### Implementation order

1. Config resolution of mcp.allow.
2. Codex completion argv.
3. withoutMentions scan.
4. skippedSubmodules and the validate line.
5. Remove the acceptance markers, then add the in-phase tests.

### Excluded scope

- Trust in a repository's committed phax.json (spec §7).
- MCP for Codex sessions, which already ignore the user config.
- Changing which submodule globs are refused.

### Verification

The four acceptance files pass without markers, and Claude, the preflight and Codex all resolve the same absolute mcp.json.

### Expected handoff content

Where mcp.allow is resolved, the completion argv change, the scan rule of withoutMentions, the validate line format for one and for several submodules, and any existing test adapted. Any deviation from the planned files, with the reason.

### Commit subject

`fix(security): resolve mcp.allow, seal codex completions, neutralise mentions`

### Commit body

A relative mcp.allow entry now resolves against the main checkout for Claude, the preflight and Codex alike. Sealed Codex completions pass --ignore-user-config. withoutMentions pairs only equal-length backtick runs and neutralises a mention after a backtick. phax validate names the submodules a ** protected glob does not reach.

---

## phase-19 — Require a security filter on every model resolution {#phase-19-routing-filter}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5.

Every call to resolveModel names its security filter, either securityFilterFor(policy) or the explicit unfilteredRouting(reason), so a future provider without a strong jail can never be routed silently for security-relevant work.

### Detailed instructions

- `src/domain/routing/resolve.ts`: make `resolveModel`'s fourth parameter `securityFilter: SecurityFilter` required. Add `export type UnfilteredRoutingReason = "catalog-preflight"` and `export function unfilteredRouting(reason: UnfilteredRoutingReason): SecurityFilter`, which allows every provider. Its doc comment explains each reason member: `catalog-preflight` checks catalog resolution for lint and preflight messages, starts no session, and the run preflight applies the security filter before any phase runs.
- Call sites. `src/cli/definitions/review.ts` (two calls, allow-all today): pass `securityFilterFor(<the policy of the review session the command starts>)`, computed as executePlan.ts computes its review policies. `src/cli/definitions/artifactNew.ts` (allow-all today): pass `securityFilterFor(<the authoring session's policy>)`. `src/app/reviseArtifact.ts` (none today): pass `securityFilterFor(<the revise session's policy>)`. `src/cli/definitions/agent.ts` (none today): pass `securityFilterFor(<the agent session's policy>)`. `src/domain/decide/model.ts`: take a `securityFilter` parameter and pass it through; its caller passes `securityFilterFor(<the decide session's policy>)`. `src/domain/routing/preflight.ts`: pass `unfilteredRouting("catalog-preflight")`. estimatePlan.ts, executePlan.ts, restartCheck.ts and runPreflight.ts already pass `securityFilterFor` and stay unchanged.
- Where a call site has no policy in scope, derive it with `resolveSecurityPolicy` from the config and mode the session will run with, the way the nearest existing call does. Never fall back to an allow-all filter.
- Update every test that calls resolveModel with three arguments (grep `resolveModel(` in tests/): pass `unfilteredRouting("catalog-preflight")` only where the test is about catalog routing. Otherwise pass a real filter.
- Extend `tests/type/routing.ts`: a `// @ts-expect-error` on a three-argument `resolveModel` call, and a well-typed call with `unfilteredRouting("catalog-preflight")` (ac-routing-filter). Add a `// @ts-expect-error` on `unfilteredRouting("anything")`.
- Create `tests/unit/routing/requiredFilter.test.ts`. Given a filter that refuses claude-code (a fake capability table passed to `securityFilterFor`), routing a Claude request through each changed entry that can be called with fakes refuses with a security-skipped refusal: the decide model function, and the reviseArtifact routing step if it is reachable with fakes. Also add a source scan: every `resolveModel(` call in src/ has four arguments, and `() => ({ allowed: true })` appears nowhere in src/.

### Planned files to create

- `tests/unit/routing/requiredFilter.test.ts`

### Planned files to edit

- `src/domain/routing/resolve.ts`
- `src/domain/routing/preflight.ts`
- `src/domain/decide/model.ts`
- `src/app/reviseArtifact.ts`
- `src/cli/definitions/agent.ts`
- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/review.ts`
- `tests/type/routing.ts`

### Optional files that may be edited

- `src/app/decideArtifact.ts`
- `src/app/decideVerdicts.ts`
- `tests/unit/routing/resolve.test.ts`
- `tests/unit/routing/preflight.test.ts`
- `tests/unit/decide/model.test.ts`

### Boundary contracts

Producer: `resolveModel` (domain), which now requires its filter. Consumers: every use case and cli definition that routes a model. Each derives the filter from the policy of the session it will start. The one unfiltered consumer (the routing preflight) names its reason through `unfilteredRouting`.

### Test strategy

- a resolveModel call without a filter does not compile, and only a declared reason names the unfiltered choice — small · example · @ts-expect-error checked by pnpm test:type · in-phase · ac-routing-filter
- review, artifact new and revise, decide and agent pass a real security filter — small · example · source scan and a refusal under a filter that drops claude-code · in-phase · ac-routing-filter

### Implementation order

1. resolve.ts parameter and unfilteredRouting.
2. Domain callers (decide, preflight).
3. App and cli callers.
4. Tests: type, unit, adapted call sites.

### Excluded scope

- Changing any provider's security capability.
- Routing behaviour for today's providers, which all have a strong jail.

### Verification

`pnpm test:type` rejects a three-argument resolveModel call. The source scan finds no allow-all filter and no three-argument call in src/.

### Expected handoff content

Each call site with the filter it now passes and where its policy comes from, and every test adapted. Any deviation from the planned files, with the reason.

### Commit subject

`fix(routing): require a security filter on every model resolution`

### Commit body

resolveModel's security filter is now required. Review, artifact new and revise, decide and agent pass securityFilterFor of the session's policy instead of none or an allow-all filter, and the catalog routing preflight names its unfiltered choice through unfilteredRouting("catalog-preflight").

---

## phase-20 — Document phax.json trust, private run state and the checksum limit {#phase-20-security-docs}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** phax 0.51.0, whose catalog the run-start preflight checks, does not know claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5.

docs/security.md and SECURITY.md state that a repository's phax.json commands run with the user's rights and that run state is private, the release checksum claim is narrowed in the docs and the npm/bin/phax comment, and docs/upgrading.md tells operators under 0.52.0 how existing runs are tightened.

### Detailed instructions

- Follow the write-docs skill for every edit, and rewrite each touched paragraph whole.
- `docs/security.md`. Write the §11 page content for an operator deciding whether to run phax on a repository: a repository's phax.json setup, cleanup and gate commands run with your rights, so running phax on a cloned repository is as trusted as running its build. Run state under the state root is private: folders 0700, files 0600, an existing run tightened the first time a writing command opens it. Replace the paragraph at the line claiming a tampered, corrupted or misdirected asset can never be executed silently with the narrowed statement from spec §6. A single asset corrupted, misdirected or swapped on its own is never executed, and an attacker who can replace both the binary and its `.sha256` defeats the check. Also state the run lock's new rule (a live process keeps its lock, whatever its age), the skill-edit hook's own path check, that a relative `mcp.allow` entry resolves against the main checkout, and that sealed Codex completions ignore the user's config, wherever the page already describes these areas. Keep the MCP capability table, the Codex settings sentence and the unsafe banner that `tests/unit/securityDocs.test.ts` already pins, or keep their pinned wording if a paragraph around them is rewritten.
- `SECURITY.md`: state that phax.json's setup, cleanup and gate commands run with the user's rights. Narrow the `.sha256` sentence to the same limit.
- `npm/bin/phax`: rewrite only the comment that claims the checksum stops any tampered asset, so it states the single-asset guarantee and the paired-replacement limit. No code change.
- `docs/upgrading.md`, under `### 0.52.0`: add the entry from spec §6. Run state is now private, folders 0700 and files 0600. An existing run's folder is tightened the first time phax opens it. To tighten every run at once, run `chmod -R go-rwx .phax`, written relative to the state root, which is `~/.phax` by default. Also add a line that an old-format run lock is refused while its pid runs, naming the file to delete once that process is not phax, and a line that run-audit.sh now exits 2 on an unknown check.
- Edit `tests/unit/securityDocs.test.ts`, which already exists on main and pins docs/security.md's MCP capability table, its Codex settings sentence and its unsafe banner. Keep every existing test of the file unchanged. Add one new `describe` block for §5.31, §5.32 and the docs/upgrading.md entry, reading the files with readFileSync as the file already does. `docs/security.md` and `SECURITY.md` each contain `phax.json` and the words `your rights` or `user's rights`. Neither contains `never be executed silently`. `docs/security.md` and `npm/bin/phax` both mention `.sha256` together with the binary being replaced (assert a phrase the edits actually use, chosen when writing them). In `docs/upgrading.md`, the section between `### 0.52.0` and the next `### ` contains `0700`, `0600` and `chmod -R go-rwx .phax`.
- Check that `pnpm site:build` (a terminal gate step) still accepts the pages; it runs at the run's end.

### Planned files to create

- (none)

### Planned files to edit

- `docs/security.md`
- `SECURITY.md`
- `npm/bin/phax`
- `docs/upgrading.md`
- `tests/unit/securityDocs.test.ts`

### Optional files that may be edited

- `README.md`
- `docs/configuration.md`
- `scripts/security/README.md`

### Test strategy

- both security docs state phax.json's trust and the narrowed checksum limit, and none claims a tampered asset can never run silently — small · example · required and forbidden phrases in docs/security.md, SECURITY.md and npm/bin/phax · in-phase · ac-docs
- the 0.52.0 upgrade entry states the modes, when runs are tightened, and the chmod command — small · example · phrases inside the 0.52.0 section · in-phase · ac-upgrading-doc

### Implementation order

1. docs/security.md.
2. SECURITY.md and the npm/bin/phax comment.
3. docs/upgrading.md.
4. The new describe block in tests/unit/securityDocs.test.ts, with the existing tests left unchanged.

### Excluded scope

- NEXT_STEPS.md and its security roadmap (the operator's).
- The release split of SEC-13 (spec §7).
- Any code change in npm/bin/phax.
- Any change to the existing tests of tests/unit/securityDocs.test.ts.

### Verification

A reader of docs/security.md learns what a repository's phax.json may run and what the checksum does and does not stop. The docs test passes, its existing tests included.

### Expected handoff content

Each paragraph rewritten, by file and heading, and the phrases the new describe block pins. Confirmation that the existing tests of tests/unit/securityDocs.test.ts are unchanged and pass. Any deviation from the planned files, with the reason.

### Commit subject

`docs(security): state phax.json trust, private run state and the checksum limit`

### Commit body

docs/security.md and SECURITY.md now say that a repository's phax.json commands run with the user's rights and that run state is private. The release checksum statement in the docs and in npm/bin/phax is narrowed to a single swapped asset. docs/upgrading.md tells operators how existing runs are tightened under 0.52.0.

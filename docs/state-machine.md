# phax State Machine

phax is an explicit hierarchical state machine. Every real-world signal (gate result, rate limit, agent completion, archive request) produces a typed `PhaxEvent`. The pure reducer `interpret(state, event)` returns a `Disposition` — `Handled`, `Ignored`, `Stale`, `Rejected`, or `Unexpected` — plus optional `PhaxCommand` effects to execute. The single `dispatch()` entry point is the only writer to `status.json` and `run-status.json`.

## Architecture

```
port call / CLI signal
        │
        ▼
  eventAdapter.ts        ← converts port results + errors → typed PhaxEvent
        │
        ▼
  dispatcher.ts          ← reads PhaxState, calls interpret(), writes state
        │
        ├── interpret(state, event)  ← pure reducer (domain/reducer.ts)
        │        └── returns Disposition { kind, nextState?, effects[] }
        │
        └── effectRunner.ts         ← executes PhaxCommand[] via ports
```

**Single-writer invariant**: only `dispatcher.ts` and `effectRunner.ts` import `encodePhaseStatus` / `encodeRunStatus`. Enforced by `tests/unit/architecturalGuards.test.ts`.

**Sanctioned bypass**: `interruptHandler.ts` writes `run-status.json` directly in a synchronous SIGINT/SIGTERM handler that cannot `await` the dispatcher.

## Hierarchical State

The machine has two nested levels:

```
PhaxState (run level)
  ├── created
  ├── running        { phase: PhaseSubState }
  ├── rate_limited   { phase: PhaseSubState }   ← phase frozen
  ├── interrupted    { phase: PhaseSubState }
  ├── review_open    { phase: { state: "review_open" } }
  ├── failed         { cause: string }
  ├── completed
  ├── stopped
  └── archived

PhaseSubState
  ├── pending
  ├── setting_up_worktree
  ├── running
  ├── gates_failed   { attempt: number }
  ├── fixing         { attempt: number }
  ├── passed
  ├── committed      { hash: string }
  ├── cleaning_up
  ├── cleaned_up
  ├── handoff_failed { missing: string[] }   (HandoffMissing's decoder findings; [] for a failed turn)
  ├── failed         { cause: string }
  ├── skipped
  ├── rate_limited
  └── review_open
```

## Run-Level State Diagram

```mermaid
stateDiagram-v2
    [*] --> created
    created --> running : RunStarted
    running --> rate_limited : RateLimitDetected / NetworkFailureDetected
    running --> interrupted : RunInterruptRequested / PhaseHadNoChanges
    running --> failed : RunFailed
    running --> review_open : FinalReviewOpened
    running --> completed : RunCompleted
    rate_limited --> running : RunResumeRequested
    rate_limited --> interrupted : RunInterruptRequested
    rate_limited --> failed : RunFailed
    interrupted --> running : RunResumeRequested
    interrupted --> failed : RunFailed
    review_open --> archived : RunArchiveRequested
    completed --> archived : RunArchiveRequested
    failed --> [*]
    stopped --> [*]
    archived --> [*]
```

## Phase-Level State Diagram

(Active when run is `running`, `rate_limited`, or `interrupted`.)

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> setting_up_worktree : PhaseStartRequested
    setting_up_worktree --> running : WorktreeCreated
    running --> gates_failed : GateFailed
    running --> passed : GatePassed
    running --> rate_limited : RateLimitDetected / NetworkFailureDetected
    gates_failed --> fixing : GateStarted (fix attempt)
    fixing --> running : GateFailed (retry)
    fixing --> passed : GatePassed
    fixing --> handoff_failed : FixAttemptsExhausted
    passed --> committed : CommitCreated
    passed --> skipped : PhaseHadNoChanges
    committed --> cleaning_up : CleanupStarted
    committed --> review_open : FinalReviewOpened
    cleaning_up --> cleaned_up : CleanupCompleted
    rate_limited --> running : RunResumeRequested
    pending --> skipped : (plan skip)
    running --> failed : RunFailed
```

## Event Vocabulary

All events share a base shape:

```typescript
interface PhaxEventBase {
  eventId: string; // unique per event
  occurredAt: string; // ISO-8601
  run: RunId;
  phase?: PhaseId;
  correlationId?: string;
}
```

### Run-shaped events

| Event                   | Trigger                                                                                                                                                                            |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RunStarted`            | `phax run` initialises a new run                                                                                                                                                   |
| `RunResumeRequested`    | `phax resume` after rate-limit or interrupt                                                                                                                                        |
| `RunInterruptRequested` | SIGINT / SIGTERM received                                                                                                                                                          |
| `RunArchiveRequested`   | `phax archive` (carries `from`/`to` for the run folder and optional `worktreesFrom`/`worktreesTo` for the worktrees folder — both pairs moved into an umbrella `archive/{short}/`) |
| `RunFailed`             | unrecoverable error (carries `cause`)                                                                                                                                              |
| `FinalReviewOpened`     | last phase finished; review worktree opened (carries `info`)                                                                                                                       |
| `RunCompleted`          | all phases done, no review phase                                                                                                                                                   |

### Phase-shaped events

| Event                      | Trigger                                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `PhaseStartRequested`      | orchestrator starts the next phase (carries `phaseId`)                                                                    |
| `WorktreeCreated`          | `git worktree add` succeeded (carries `path`)                                                                             |
| `AgentInvocationStarted`   | Claude Code subprocess launched                                                                                           |
| `AgentInvocationCompleted` | Claude Code subprocess exited (carries `sessionId`)                                                                       |
| `GateStarted`              | gate suite begins (carries `attempt`)                                                                                     |
| `GatePassed`               | all gate commands exited 0 (carries `attempt`)                                                                            |
| `GateFailed`               | a gate command failed (carries `command`, `exitCode`, `logPath`, `attempt`)                                               |
| `FixStarted`               | fix-loop iteration begins (carries `attempt`)                                                                             |
| `FixCompleted`             | fix agent exited (carries `sessionId`)                                                                                    |
| `FixAttemptsExhausted`     | max fix attempts reached without passing                                                                                  |
| `HandoffRequested`         | orchestrator starts the handoff turn, in which the agent fills the phase's handoff draft                                  |
| `HandoffValidated`         | the handoff was accepted (carries `gaps`, the number of coverage gaps recorded with it; gaps are never a stop); no state change while the phase is `passed`, `committed`, or `handoff_failed` during a resume |
| `HandoffMissing`           | the handoff draft is still undecodable after the second corrective resume (carries `findings`, the rendered decoder findings, kept as `handoff_failed`'s `missing`), or the agent of the handoff turn could not start (no finding); persists `lastError` and `stoppedReason`, which is `handoff_refused` for the first and `handoff_turn_not_started` for the second |
| `HandoffTurnFailed`        | the handoff turn's session failed, any kind but a limit (carries the `AgentSessionFailedError`); takes `HandoffMissing`'s transitions with `missing: []`, persists `stoppedReason: handoff_turn_failed` and `lastError` |
| `HandoffProtectedPathsChanged` | a protected path differs from the phase commit after the handoff turn, at a resume out of a failed handoff, or at a held phase's hold-point re-entry (carries the non-empty `changes` and `worktreePath`); takes `HandoffMissing`'s transitions with `missing: []`, persists `stoppedReason: protected_paths_changed` and `lastError` (`Protected paths changed after the commit: <path>, …`), and writes `resume-instructions.md` naming each path and the two ways on |
| `CommitCreated`            | `git commit` succeeded (carries `hash`)                                                                                   |
| `CleanupStarted`           | cleanup shell commands starting                                                                                           |
| `CleanupCompleted`         | cleanup shell commands done (worktree stays on disk)                                                                      |
| `PhaseHadNoChanges`        | worktree clean after agent ran; phase skipped, run interrupted (carries `phaseId`, `worktreePath`, `sessionId`, `reason`) |

### Cross-cutting

| Event               | Trigger                                                                                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RateLimitDetected` | `RateLimitError` or `UsageLimitError` from Claude (carries `kind`, `resetAt?`, `cause`, `worktreePath?`, `sessionId?`)                                               |
| `NetworkFailureDetected` | a phase or fix turn's session failed with kind `network` (carries the `AgentSessionFailedError` as `cause`, `worktreePath?`, `sessionId?` from the failure). Takes `RateLimitDetected`'s dispositions and target states (run and phase `rate_limited`), persists `stoppedReason: network_failure` and `lastError`, and writes `resume-instructions.md` naming `phax resume <run> --yes`; the CLI exits 14 |
| `PhaseHadNoChanges` | `commitPhase` finds a clean worktree — real problem requiring user attention (transitions run to `interrupted`, phase to `skipped`; writes `resume-instructions.md`) |
| `ArtifactCompletionFailed` | run-completion step failed after the final phase committed (carries `phaseId`, `worktreePath`, `reason`; transitions run to `interrupted`, phase stays `committed`; writes `resume-instructions.md`) |

## Dispositions

Every `(state, event)` pair produces exactly one of:

| Kind         | Meaning                                                                                                         |
| ------------ | --------------------------------------------------------------------------------------------------------------- |
| `Handled`    | transition applied; `nextState` + `effects` populated                                                           |
| `Ignored`    | event valid but no state change needed (e.g. duplicate `RunResumeRequested` while already running)              |
| `Stale`      | event arrived after the machine moved past the state it targets (e.g. `GateFailed` against a `committed` phase) |
| `Rejected`   | event is illegal in this state (e.g. `RunStarted` while `running`)                                              |
| `Unexpected` | event should never occur here — signals a bug in the caller                                                     |

The disposition is recorded as a `SemanticTelemetryEvent` (`state.transition`) via `SystemTelemetry.recordTransition`, carrying `{ stateBefore, stateAfter, event, dispatcher }`. Non-transition dispositions (`ignored`, `stale`, `rejected`, `unexpected`) are recorded via `SystemTelemetry.recordEvent` with `type: "step.completed"` and the appropriate result field.

## Event-Disposition Matrix

The compile-time `phaxDispositionMatrix` in `src/domain/matrix.ts` declares the expected disposition kind for every `(run-state, event)` pair. TypeScript's `satisfies` keyword rejects any missing cell.

| Event ↓ / Run state →      | created | running | rate_limited | interrupted | review_open | failed | completed | stopped | archived |
| -------------------------- | ------- | ------- | ------------ | ----------- | ----------- | ------ | --------- | ------- | -------- |
| `RunStarted`               | **H**   | R       | R            | R           | R           | R      | R         | R       | R        |
| `RunResumeRequested`       | R       | I       | **H**        | **H**       | R           | R      | R         | R       | R        |
| `RunInterruptRequested`    | R       | **H**   | **H**        | I           | R           | R      | R         | R       | R        |
| `RunArchiveRequested`      | R       | R       | R            | R           | **H**       | R      | **H**     | R       | R        |
| `RunFailed`                | R       | **H**   | **H**        | **H**       | R           | I      | R         | R       | R        |
| `FinalReviewOpened`        | U       | U       | U            | U           | I           | R      | R         | R       | R        |
| `RunCompleted`             | U       | **H**   | R            | R           | R           | R      | I         | R       | R        |
| `PhaseStartRequested`      | R       | I       | R            | R           | R           | S      | S         | S       | S        |
| `WorktreeCreated`          | U       | I       | S            | S           | S           | S      | S         | S       | S        |
| `AgentInvocationStarted`   | U       | **H**   | U            | S           | U           | S      | S         | S       | S        |
| `AgentInvocationCompleted` | U       | **H**   | S            | S           | U           | S      | S         | S       | S        |
| `GateStarted`              | U       | **H**   | U            | S           | U           | S      | S         | S       | S        |
| `GatePassed`               | U       | **H**   | S            | S           | U           | S      | S         | S       | S        |
| `GateFailed`               | U       | **H**   | S            | S           | U           | S      | S         | S       | S        |
| `FixStarted`               | U       | U       | U            | S           | U           | S      | S         | S       | S        |
| `FixCompleted`             | U       | U       | S            | S           | U           | S      | S         | S       | S        |
| `FixAttemptsExhausted`     | U       | U       | S            | S           | U           | S      | S         | S       | S        |
| `HandoffRequested`         | U       | U       | U            | S           | U           | S      | S         | S       | S        |
| `HandoffValidated`         | U       | U       | U            | S           | U           | S      | S         | S       | S        |
| `HandoffMissing`           | U       | U       | U            | S           | U           | S      | S         | S       | S        |
| `HandoffTurnFailed`        | U       | U       | U            | S           | U           | S      | S         | S       | S        |
| `HandoffProtectedPathsChanged` | U   | U       | U            | S           | U           | S      | S         | S       | S        |
| `CommitCreated`            | U       | U       | U            | S           | U           | S      | S         | S       | S        |
| `CleanupStarted`           | U       | U       | U            | S           | U           | S      | S         | S       | S        |
| `CleanupCompleted`         | U       | U       | S            | S           | U           | S      | S         | S       | S        |
| `RateLimitDetected`        | U       | **H**   | I            | I           | S           | S      | S         | S       | S        |
| `NetworkFailureDetected`   | U       | **H**   | I            | I           | S           | S      | S         | S       | S        |
| `PhaseHadNoChanges`        | U       | **H**   | S            | S           | S           | S      | S         | S       | S        |
| `ArtifactCompletionFailed` | U       | **H**   | S            | S           | U           | S      | S         | S       | S        |

**H** = Handled, **I** = Ignored, **S** = Stale, **R** = Rejected, **U** = Unexpected

> Note: cells for `running` and `rate_limited` / `interrupted` reflect the _canonical_ phase substate (`running`). Phase-substates like `committed` or `cleaned_up` may produce a different kind — the reducer is the source of truth.

## Effect Commands

The reducer emits `PhaxCommand[]` for `Handled` dispositions. The effect runner executes them in order:

| Command                               | Effect                                             |
| ------------------------------------- | -------------------------------------------------- |
| `PersistState { patch }`              | write `run-status.json` + `status.json` atomically |
| `EmitTrace { name, status, details }` | record semantic event via `SystemTelemetry`        |
| `WriteResumeInstructions { ctx }`     | write `resume.md` with rate-limit context          |
| `RunCleanupShell { commands, cwd }`   | execute cleanup shell commands sequentially        |
| `WriteAtomic { path, content }`       | `FileSystem.writeAtomic`                           |
| `OpenRunReview { info }`              | open review worktree, write `review-handoff.md`    |
| `WriteFinalReport { info }`           | write final report                                 |
| `MoveRunToArchive { from, to }`       | rename run directory                               |
| `RecordCommitMetadata { hash }`       | write commit hash to phase metadata                |

## Happy-Path Trace Sequence

For a single-phase run, `semantic.jsonl` (written when `--trace` is set) must contain these `SemanticTelemetryEvent` entries in order:

```
state.transition     RunStarted              run: created → running
state.transition     PhaseStartRequested     phase: pending → setting_up_worktree
adapter.call.succeeded  adapter: "git", operation: "worktree.create"
state.transition     WorktreeCreated         phase: setting_up_worktree → running
adapter.call.started    adapter: "claude-code-cli", operation: "invoke"
adapter.call.succeeded  adapter: "claude-code-cli", operation: "invoke"
artifact.generated   artifact: "claude-session-id"
step.started         step: "gate"
step.completed       step: "gate", result: "success"
gate.evaluated       gate: "<gate-command>", result: "accepted"
state.transition     GatePassed              phase: running → passed
step.started         step: "handoff"
step.completed       step: "handoff", result: "success"
adapter.call.succeeded  adapter: "git", operation: "commit.create"
state.transition     CommitCreated           phase: passed → committed
state.transition     CleanupStarted          phase: committed → cleaning_up
state.transition     CleanupCompleted        phase: cleaning_up → cleaned_up
state.transition     FinalReviewOpened       run: running → review_open
```

A `Stale` or `Rejected` event must leave `status.json` byte-identical — proving the doctrine's "absence of transition is itself an explicit decision."

The E2E snapshot pinning this sequence lives at `tests/e2e/__snapshots__/semanticTrace.test.ts.snap`. See [`docs/observability.md`](observability.md) for the full observability architecture.

## How to Add a New Signal

1. **Define the event** in `src/domain/events.ts` — extend the `PhaxEvent` union.
2. **Add matrix cells** in `src/domain/matrix.ts` — one column for every run-state. TypeScript will refuse to compile until all cells are filled.
3. **Add reducer branches** in `src/domain/reducer.ts` — handle the new event type in each run-state's switch case. Return `Handled`, `Ignored`, `Stale`, `Rejected`, or `Unexpected` as declared in the matrix.
4. **Add unit tests** in `tests/unit/reducer.test.ts` — cover the non-trivial branches; confirm matrix agreement.
5. **Add an adapter** in `src/app/eventAdapter.ts` if the signal originates from a port call (success or error path).
6. **Emit the event** from the orchestrator or the relevant app module via `dispatch(newEvent(...))`.
7. **Run the verification suite**:
   ```bash
   pnpm typecheck && pnpm test:unit && pnpm test:integration && pnpm knip && pnpm lint
   ```
   The phase-00 snapshots in `tests/integration/__snapshots__/` are the regression contract — they must remain byte-identical unless the new signal intentionally changes observable output.

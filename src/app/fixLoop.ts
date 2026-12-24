import { Array as Arr, Clock, Effect, Result } from "effect";
import { randomUUID } from "node:crypto";
import { basename, join } from "node:path";
import type { ClaudeSessionId, PhaseId, RunId, WorktreePath } from "../domain/branded.js";
import {
  type AgentInvocationError,
  type AgentSessionFailedError,
  type AgentSessionIdMissingError,
  GateAttemptsExhaustedError,
  GateFailedError,
  GateStepRefusedError,
  GateStepWroteError,
  type LegacyRunRefusedError,
  type RateLimitError,
  type RegistryCorruptionError,
  type SecurityEnforcementError,
  type SetupCommandFailedError,
  type UsageLimitError,
} from "../domain/errors.js";
import type { PhaxEvent, PhaxEventBase } from "../domain/events.js";
import {
  describeProtectedChange,
  type NonEmptyProtectedChanges,
  type ProtectedChange,
  type ProtectedList,
} from "../domain/security/protectedPaths.js";
import { Backend, type AgentRunOptions } from "../ports/backend.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import { Git, type GitError } from "../ports/git.js";
import type { OutputPort } from "../ports/output.js";
import { Shell, type ShellError } from "../ports/shell.js";
import { SystemTelemetry } from "../ports/systemTelemetry.js";
import {
  makeStepStartedTelemetryEvent,
  makeStepCompletedTelemetryEvent,
  makeGateEvaluatedTelemetryEvent,
} from "../domain/telemetry/events.js";
import { makeSystemErrorReport } from "../domain/telemetry/errors.js";
import { isAgentFailure, reportAgentFailure } from "./telemetry/reportBuilders.js";
import { withInvocationCost } from "./costLedger.js";
import { dispatch } from "./dispatcher.js";
import {
  persistAttempt,
  runGates,
  type AcceptanceGateStep,
  type GateOutcome,
  type GateRunOutcome,
  type GateRunStep,
  type GateWriteWatch,
} from "./gates.js";
import type { MeasuredTime } from "../schemas/gateAttribution.js";
import { buildFixPrompt } from "../domain/gate/fixPrompt.js";
import { reportPathFor } from "../domain/gate/reportPath.js";
import {
  attemptLogName,
  fixTranscriptName,
  lastFixTranscriptName,
  nextAttemptNumber,
  previousRecordedAttempt,
  stepRecordPathFor,
} from "../domain/gate/attemptFiles.js";
import { stepCommandKey } from "../domain/gate/commandWords.js";
import { displayStepCommand, type StepCommand } from "../domain/gate/stepCommand.js";
import { hasProtectedWriter } from "../domain/gate/beforeGate.js";
import { readGateAttributionFile, readGateReport } from "../schemas/persisted.js";
import { protectedPathsResult, recordProtectedPaths } from "./gateAttribution.js";
import { checkProtectedPaths } from "./protectedPathsCheck.js";
import { measuredTime, timed } from "./gateTime.js";
import {
  beforeGateLogLine,
  restoreWorktreeQuietly,
  runBeforeGateSteps,
  type BeforeGateRun,
  type BeforeGateRunStep,
  type BeforeGateStepRun,
} from "./beforeGate.js";

/**
 * What failed an attempt: a configured or acceptance step (with the protected
 * changes the same attempt found, possibly none); the protected-paths check,
 * of the agent's changes or of a plain before-gate step's (`beforeGateStep`);
 * a before-gate step that exited non-zero; or a gate step that changed the
 * worktree beside a protected writer.
 */
type AttemptFailure = { readonly logPath: string } & (
  | {
      readonly failedStep: "configured" | "acceptance";
      readonly command: string;
      readonly exitCode: number;
      readonly reportFindings: GateFailedError["reportFindings"];
      readonly stderrExcerpt: string | undefined;
      readonly protectedChanges: readonly ProtectedChange[];
      /** A failing pipe step's command that gave it its exit, or null. */
      readonly failedPipeCommand: NonNullable<GateFailedError["failedPipeCommand"]> | null;
    }
  | {
      readonly failedStep: "protected-paths";
      readonly protectedChanges: NonEmptyProtectedChanges;
      /** The plain before-gate step that made the changes, or null for the agent's. */
      readonly beforeGateStep: { readonly id: string; readonly logPath: string } | null;
    }
  | {
      readonly failedStep: "before-gate";
      readonly id: string;
      /** The command of the step that exited non-zero, a pipe printed as `<producer> | <consumer>`. */
      readonly command: string;
      readonly exitCode: number;
      /** When that command is a pipe, its command that gave the exit; null otherwise. */
      readonly failedPipeCommand: NonNullable<GateFailedError["failedPipeCommand"]> | null;
    }
  | {
      readonly failedStep: "gate-write";
      readonly command: string;
      readonly exitCode: number;
      readonly changed: readonly [string, ...string[]];
    }
);

function pathsOf(changes: readonly ProtectedChange[]): string {
  return changes.map((change) => `\`${change.path}\``).join(", ");
}

/** The configured-step form of a failure, as the gate's events and errors carry it. */
function asStepFailure(failure: AttemptFailure):
  | {
      readonly failedStep: "configured" | "acceptance";
      readonly command: string;
      readonly exitCode: number;
      readonly protectedChanges: readonly ProtectedChange[];
    }
  | {
      readonly failedStep: "protected-paths";
      readonly protectedChanges: NonEmptyProtectedChanges;
    } {
  switch (failure.failedStep) {
    case "protected-paths":
      return { failedStep: "protected-paths", protectedChanges: failure.protectedChanges };
    case "before-gate":
    case "gate-write":
      return {
        failedStep: "configured",
        command: failure.command,
        exitCode: failure.exitCode,
        protectedChanges: [],
      };
    default:
      return {
        failedStep: failure.failedStep,
        command: failure.command,
        exitCode: failure.exitCode,
        protectedChanges: failure.protectedChanges,
      };
  }
}

/** What the exhaustion message says failed last. */
function describeFailure(failure: AttemptFailure): string {
  switch (failure.failedStep) {
    case "protected-paths":
      return failure.beforeGateStep === null
        ? `the protected paths ${pathsOf(failure.protectedChanges)} changed`
        : `the before-gate step \`${failure.beforeGateStep.id}\` changed the protected paths ${pathsOf(failure.protectedChanges)}`;
    case "before-gate":
      return `before-gate step \`${failure.id}\` failed, because \`${failure.command}\` exited ${failure.exitCode}`;
    case "gate-write":
      return `gate step \`${failure.command}\` changed ${failure.changed.map((path) => `\`${path}\``).join(", ")}`;
    default:
      return `\`${failure.command}\` exited ${failure.exitCode}${
        failure.protectedChanges.length === 0
          ? ""
          : `, and the protected paths ${pathsOf(failure.protectedChanges)} changed`
      }`;
  }
}

/** Why phax refused a protected writer: the protected paths outside its protectedWrites it changed. */
function refusalReason(changes: readonly ProtectedChange[]): string {
  const paths = pathsOf(changes);
  return changes.length === 1
    ? `it changed ${paths}, which is a protected path outside its \`protectedWrites\``
    : `it changed ${paths}, which are protected paths outside its \`protectedWrites\``;
}

export interface RunGatesWithFixLoopOptions {
  readonly steps: readonly GateRunStep[];
  /** The run order's before-gate steps: phax.json's global ones, then the
   *  profile's. Every attempt runs them after the agent check, before the gate. */
  readonly beforeGate: readonly BeforeGateRunStep[];
  readonly cwd: string;
  readonly phaseFolderPath: string;
  readonly sessionId: ClaudeSessionId;
  readonly agentOptions: AgentRunOptions;
  readonly maxFixAttempts: number;
  /** Where the cost ledger's warning goes. */
  readonly output: OutputPort;
  /** Run short name, for trace events. */
  readonly run: string;
  /** Current phase id, for trace events. */
  readonly phaseId: string;
  /** Run folder; the dispatcher reads run-status.json from here. */
  readonly runPath: string;
  /** Canonical worktree path emitted in FixAttemptsExhausted (defaults to cwd). */
  readonly worktreePath?: string;
  /** The phase's serialized gate request, passed unchanged to every attempt. */
  readonly gateRequest: string;
  /** The phase's acceptance step, passed unchanged to every attempt. */
  readonly acceptanceStep?: AcceptanceGateStep;
  /** The protected list and the phase base to check every attempt's files
   *  against, or null when the project declares none: then nothing is
   *  observed and no record is rewritten. */
  readonly protectedPaths: {
    readonly list: ProtectedList;
    readonly base: string;
  } | null;
}

/**
 * The gate of a phase, attempt after attempt, with a fix turn between two
 * (spec gate-tolerances §5.21 to §5.27). An attempt:
 * 1. checks the agent's changes against the phase base; a protected change
 *    fails it before any step runs;
 * 2. runs the before-gate steps in run order (`runBeforeGateSteps`); a step
 *    that exits non-zero, or a plain step's protected change, fails it, and a
 *    refused writer pauses the phase with no fix attempt counted;
 * 3. runs the gate's steps; beside a protected writer, a step that changes
 *    the worktree fails it;
 * 4. without a protected writer, checks the protected paths again after the
 *    gate, as before.
 * A failed attempt in which a writer ran has the worktree put back to the
 * tree it held just before the first writer, before the next turn or pause.
 */
export function runGatesWithFixLoop(
  opts: RunGatesWithFixLoopOptions,
): Effect.Effect<
  GateOutcome,
  | GateAttemptsExhaustedError
  | GateStepRefusedError
  | FsError
  | ShellError
  | GitError
  | SetupCommandFailedError
  | AgentInvocationError
  | AgentSessionFailedError
  | AgentSessionIdMissingError
  | RateLimitError
  | UsageLimitError
  | SecurityEnforcementError
  | RegistryCorruptionError
  | LegacyRunRefusedError,
  Shell | FileSystem | Backend | Git | SystemTelemetry
> {
  const {
    steps,
    beforeGate,
    cwd,
    phaseFolderPath,
    sessionId,
    agentOptions,
    maxFixAttempts,
    run,
    phaseId,
    runPath,
    gateRequest,
    acceptanceStep,
    protectedPaths,
  } = opts;
  const resolvedWorktreePath = opts.worktreePath ?? cwd;
  const attributionPath = join(phaseFolderPath, "gate-attribution.json");
  // Beside a protected writer, the gate only reads, and the per-step and
  // gate-write checks replace the protected check after the gate.
  const writerInOrder = hasProtectedWriter(beforeGate);

  const dispatchCtx = {
    runPath,
    shortName: run,
    phaseFolderPath,
    phaseId,
  } as const;

  function eventBase(): PhaxEventBase {
    return {
      eventId: randomUUID(),
      occurredAt: new Date().toISOString(),
      run: run as RunId,
      phase: phaseId as PhaseId,
    };
  }

  /**
   * A refusal goes to the operator: the gate is recorded as failed then
   * refused, and the phase pauses with no fix prompt and no fix attempt
   * counted. A refused gate step and a refused before-gate writer both end here.
   */
  function pauseOnRefusal(input: {
    readonly attempt: number;
    readonly sessionId: ClaudeSessionId;
    readonly message: string;
    readonly command: string;
    readonly reason: string;
    readonly remedy: string;
    readonly exitCode: number;
    readonly logPath: string;
    readonly failedStep: "configured" | "acceptance" | "before-gate";
    readonly protectedChanges: readonly ProtectedChange[];
  }) {
    return Effect.gen(function* () {
      yield* dispatch(
        {
          ...eventBase(),
          type: "GateFailed",
          failedStep: input.failedStep === "acceptance" ? "acceptance" : "configured",
          command: input.command,
          exitCode: input.exitCode,
          protectedChanges: input.protectedChanges,
          logPath: input.logPath,
          attempt: input.attempt,
        },
        dispatchCtx,
      );
      yield* dispatch(
        {
          ...eventBase(),
          type: "GateStepRefused",
          attempt: input.attempt,
          phaseId: phaseId as PhaseId,
          worktreePath: resolvedWorktreePath as WorktreePath,
          sessionId: input.sessionId,
          command: input.command,
          reason: input.reason,
          remedy: input.remedy,
          failedStep: input.failedStep,
          protectedChanges: input.protectedChanges,
        },
        dispatchCtx,
      );
      return yield* Effect.fail(
        new GateStepRefusedError({
          message: input.message,
          command: input.command,
          reason: input.reason,
          remedy: input.remedy,
          exitCode: input.exitCode,
          logPath: input.logPath,
          phaseId,
          failedStep: input.failedStep,
          protectedChanges: input.protectedChanges,
        }),
      );
    });
  }

  function logPath(attempt: number): string {
    return join(phaseFolderPath, attemptLogName(attempt));
  }

  /** The names in the phase folder, or none when it does not exist yet. */
  function phaseFolderNames(): Effect.Effect<readonly string[], FsError, FileSystem> {
    return Effect.gen(function* () {
      const fs = yield* FileSystem;
      if (!(yield* fs.exists(phaseFolderPath))) return [];
      return yield* fs.list(phaseFolderPath);
    });
  }

  /** The configured step results of an attempt's step record; null when it is absent or refused. */
  function recordedSteps(
    attempt: number,
  ): Effect.Effect<readonly { readonly command: StepCommand }[] | null, unknown, FileSystem> {
    return Effect.gen(function* () {
      const fs = yield* FileSystem;
      const recordPath = stepRecordPathFor(logPath(attempt));
      if (!(yield* fs.exists(recordPath))) return null;
      const recordRaw = yield* fs.readText(recordPath);
      const recordParsed = yield* Effect.try(() => JSON.parse(recordRaw) as unknown);
      const record = readGateAttributionFile(recordPath, recordParsed);
      return Result.isFailure(record) ? null : record.success.steps;
    });
  }

  /**
   * The finding ids of the checked report that the step with the same command
   * (`stepCommandKey`) printed in the previous recorded attempt (the
   * highest-numbered log below this one, across entries), found through that
   * attempt's step record. The failing step is the one at `failingStep`
   * (1-based, among the steps this attempt ran) in this attempt's step record.
   * No previous attempt, no step record (a folder written before step records),
   * no step with that command, or a report that is missing, unreadable or
   * refused gives the empty set.
   */
  function previousFindingIds(
    attempt: number,
    failingStep: number,
  ): Effect.Effect<ReadonlySet<string>, never, FileSystem> {
    const none: ReadonlySet<string> = new Set<string>();
    return Effect.gen(function* () {
      const fs = yield* FileSystem;
      const previous = previousRecordedAttempt(yield* phaseFolderNames(), attempt);
      if (previous === undefined) return none;
      const failing = (yield* recordedSteps(attempt))?.[failingStep - 1];
      if (failing === undefined) return none;
      const previousSteps = yield* recordedSteps(previous);
      if (previousSteps === null) return none;
      const key = stepCommandKey(failing.command);
      const index = previousSteps.findIndex((step) => stepCommandKey(step.command) === key);
      if (index === -1) return none;
      const path = reportPathFor(logPath(previous), index + 1);
      if (!(yield* fs.exists(path))) return none;
      const raw = yield* fs.readText(path);
      const parsed = yield* Effect.try(() => JSON.parse(raw) as unknown);
      const read = readGateReport(parsed);
      if (Result.isFailure(read) || read.success.outcome !== "checked") return none;
      return new Set(read.success.findings.map((finding) => finding.id));
    }).pipe(Effect.orElseSucceed(() => none));
  }

  /** The protected paths changed against the phase base now, with the check's time; null when the project declares none. */
  function protectedCheck(): Effect.Effect<
    { readonly changes: readonly ProtectedChange[]; readonly time: MeasuredTime } | null,
    GitError,
    Git
  > {
    if (protectedPaths === null) return Effect.succeed(null);
    return Effect.gen(function* () {
      const [checked, time] = yield* timed(
        checkProtectedPaths({
          worktree: cwd,
          base: protectedPaths.base,
          list: protectedPaths.list,
        }),
      );
      if (Result.isFailure(checked)) return yield* Effect.fail(checked.failure);
      return { changes: checked.success, time };
    });
  }

  /**
   * An attempt that stopped before the gate: its log (the agent check's
   * changes, or a line per before-gate step that ran) and its record, with
   * no gate step, no gate-write check and the agent check's result.
   */
  function persistStoppedAttempt(input: {
    readonly attempt: number;
    readonly startedAt: number;
    readonly logLines: readonly string[];
    readonly beforeGateRun: BeforeGateRun | null;
    readonly agentCheck: {
      readonly changes: readonly ProtectedChange[];
      readonly time: MeasuredTime;
    } | null;
  }): Effect.Effect<void, FsError, FileSystem> {
    return Effect.gen(function* () {
      const endedAt = yield* Clock.currentTimeMillis;
      yield* persistAttempt({
        attemptLogPath: logPath(input.attempt),
        logLines: input.logLines,
        attributionPath,
        attribution: {
          phase: phaseId,
          time: measuredTime(input.startedAt, endedAt),
          beforeGate: input.beforeGateRun?.steps.map((step) => step.entry) ?? [],
          steps: [],
          gateWrites: null,
          protectedPaths:
            input.agentCheck === null
              ? null
              : protectedPathsResult(input.agentCheck.changes, input.agentCheck.time),
        },
      });
    });
  }

  /** The record's protected-paths result, rewritten after the gate ran. */
  function recordCheck(
    attempt: number,
    check: { readonly changes: readonly ProtectedChange[]; readonly time: MeasuredTime },
  ): Effect.Effect<void, FsError, FileSystem> {
    return recordProtectedPaths({
      stepRecordPath: stepRecordPathFor(logPath(attempt)),
      attributionPath,
      changes: check.changes,
      time: check.time,
    });
  }

  function loop(
    currentSessionId: ClaudeSessionId,
    fixesUsed: number,
  ): Effect.Effect<
    GateOutcome,
    | GateAttemptsExhaustedError
    | GateStepRefusedError
    | FsError
    | ShellError
    | GitError
    | SetupCommandFailedError
    | AgentInvocationError
    | AgentSessionFailedError
    | AgentSessionIdMissingError
    | RateLimitError
    | UsageLimitError
    | SecurityEnforcementError
    | RegistryCorruptionError
    | LegacyRunRefusedError,
    Shell | FileSystem | Backend | Git | SystemTelemetry
  > {
    // The tree to put the worktree back to when this attempt ends in a fault
    // before its own restore: set once a writer ran, cleared once the attempt
    // restored the worktree itself (§5.27).
    let restoreTo: string | null = null;
    const attemptRun = Effect.gen(function* () {
      const telemetry = yield* SystemTelemetry;
      const git = yield* Git;
      const runId = run as unknown as RunId;
      // Numbered from the folder at every attempt, so numbering continues
      // across every entry into the gate and no existing file is overwritten.
      const attempt = nextAttemptNumber(yield* phaseFolderNames());
      const attemptStartedAt = yield* Clock.currentTimeMillis;

      yield* telemetry.recordEvent(
        makeStepStartedTelemetryEvent({ runId, operationId: phaseId, step: `gate.run` }),
      );

      const recordRejected = (reason: string) =>
        Effect.gen(function* () {
          yield* telemetry.recordEvent(
            makeStepCompletedTelemetryEvent({
              runId,
              operationId: phaseId,
              step: `gate.run`,
              result: "failure",
            }),
          );
          yield* telemetry.recordEvent(
            makeGateEvaluatedTelemetryEvent({
              runId,
              operationId: phaseId,
              gate: "checks",
              result: "rejected",
              reason,
            }),
          );
        });

      let failure: AttemptFailure | undefined;
      let refused: BeforeGateStepRun | undefined;
      let passed: GateRunOutcome | undefined;
      let beforeGateRun: BeforeGateRun | null = null;

      // 1. The agent's changes, against the phase base, before any step.
      const agentCheck = yield* protectedCheck();
      if (agentCheck !== null && Arr.isReadonlyArrayNonEmpty(agentCheck.changes)) {
        yield* persistStoppedAttempt({
          attempt,
          startedAt: attemptStartedAt,
          logLines: [
            "protected paths changed before any step ran:",
            ...agentCheck.changes.map((change) => `- ${describeProtectedChange(change)}`),
            "",
          ],
          beforeGateRun: null,
          agentCheck,
        });
        failure = {
          failedStep: "protected-paths",
          protectedChanges: agentCheck.changes,
          beforeGateStep: null,
          logPath: logPath(attempt),
        };
        yield* recordRejected(`protected paths: ${agentCheck.changes.length} changed`);
      } else {
        // 2. The before-gate steps, in run order.
        beforeGateRun = yield* runBeforeGateSteps({
          steps: beforeGate,
          cwd,
          attemptLogPath: logPath(attempt),
          list: protectedPaths?.list ?? null,
        });
        restoreTo = beforeGateRun.firstWriterTree;
        const preamble =
          beforeGateRun.steps.length === 0
            ? []
            : [...beforeGateRun.steps.map(beforeGateLogLine), ""];
        const stopped = beforeGateRun.stoppedAt;
        if (stopped !== null) {
          yield* persistStoppedAttempt({
            attempt,
            startedAt: attemptStartedAt,
            logLines: preamble,
            beforeGateRun,
            agentCheck,
          });
          const [atFault, ...moreAtFault] = stopped.atFault;
          if (stopped.entry.outcome === "refused") {
            refused = stopped;
          } else if (stopped.entry.outcome === "protected" && atFault !== undefined) {
            failure = {
              failedStep: "protected-paths",
              protectedChanges: [atFault, ...moreAtFault],
              beforeGateStep: { id: stopped.id, logPath: stopped.logPath },
              logPath: logPath(attempt),
            };
            yield* recordRejected(
              `before-gate ${stopped.id}: protected paths: ${stopped.atFault.length} changed`,
            );
          } else {
            const { failedPipe } = stopped;
            failure = {
              failedStep: "before-gate",
              id: stopped.id,
              // The pipe as printed, as a gate step's is; the side that gave
              // the exit goes on its own line.
              command:
                failedPipe !== null
                  ? displayStepCommand(failedPipe.pipe)
                  : (stopped.failedCommand ?? displayStepCommand(stopped.entry.command)),
              exitCode: stopped.entry.exitCode,
              failedPipeCommand:
                failedPipe === null
                  ? null
                  : {
                      side: failedPipe.side,
                      command: failedPipe.pipe.pipe[failedPipe.side === "producer" ? 0 : 1],
                    },
              logPath: stopped.logPath,
            };
            yield* recordRejected(`before-gate ${stopped.id}: exit ${stopped.entry.exitCode}`);
          }
        } else {
          // 3. The gate. Beside a protected writer it only reads.
          const watch: GateWriteWatch = {
            tree: () => git.worktreeTree(cwd),
            changed: (before, after) =>
              git
                .changedPathsBetween(cwd, before, after)
                .pipe(Effect.map((changes) => changes.map((change) => change.path))),
          };
          const gateResult = yield* Effect.result(
            runGates({
              steps,
              cwd,
              attemptLogPath: logPath(attempt),
              attributionPath,
              phaseId,
              gateRequest,
              ...(acceptanceStep === undefined ? {} : { acceptanceStep }),
              attemptStartedAt,
              beforeGate: beforeGateRun.steps.map((step) => step.entry),
              logPreamble: preamble,
              ...(writerInOrder ? { gateOnlyReads: watch } : {}),
            }),
          );

          // 4. Without a writer, the protected-paths check runs again after
          // the steps, whatever they did: a pass, a failure or a refusal
          // alike. Beside a writer, the record keeps the agent check's
          // result. A fault of the run itself (a shell, git or file error) is
          // judged by nothing and goes up unchecked.
          const judged =
            Result.isSuccess(gateResult) ||
            gateResult.failure instanceof GateFailedError ||
            gateResult.failure instanceof GateStepRefusedError ||
            gateResult.failure instanceof GateStepWroteError;
          let changes: readonly ProtectedChange[] = [];
          if (judged && agentCheck !== null) {
            if (writerInOrder) {
              yield* recordCheck(attempt, agentCheck);
            } else {
              const after = yield* protectedCheck();
              if (after !== null) {
                yield* recordCheck(attempt, after);
                changes = after.changes;
              }
            }
          }

          if (Result.isSuccess(gateResult)) {
            if (Arr.isReadonlyArrayNonEmpty(changes)) {
              // Every step passed, yet the attempt changed protected paths: it
              // fails for the check alone. No command failed, so no error report.
              failure = {
                failedStep: "protected-paths",
                protectedChanges: changes,
                beforeGateStep: null,
                logPath: gateResult.success.attemptLogPath,
              };
              yield* recordRejected(`protected paths: ${changes.length} changed`);
            } else {
              passed = gateResult.success;
            }
          } else {
            const error = gateResult.failure;
            if (error instanceof GateStepRefusedError) {
              // A refusal goes to the operator: the gate is recorded as
              // rejected and the phase pauses, with no fix prompt and no fix
              // attempt counted.
              yield* recordRejected(`refused: ${error.command}`);
              return yield* pauseOnRefusal({
                attempt,
                sessionId: currentSessionId,
                message: error.message,
                command: error.command,
                reason: error.reason,
                remedy: error.remedy,
                exitCode: error.exitCode,
                logPath: error.logPath,
                failedStep: error.failedStep,
                protectedChanges: changes,
              });
            }

            if (error instanceof GateStepWroteError) {
              failure = {
                failedStep: "gate-write",
                command: error.command,
                exitCode: error.exitCode,
                changed: error.changed,
                logPath: error.logPath,
              };
              yield* recordRejected(`gate write: ${error.command}`);
            } else if (error instanceof GateFailedError) {
              yield* recordRejected(`exit ${error.exitCode}: ${error.command}`);
              yield* telemetry.recordError(
                makeSystemErrorReport({
                  type: "gate.failed",
                  runId,
                  operationId: phaseId,
                  adapter: "shell",
                  operation: `gate.${error.command}`,
                  exitCode: error.exitCode,
                  ...(error.stderrExcerpt !== undefined
                    ? { stderrExcerpt: error.stderrExcerpt }
                    : {}),
                  cause: error,
                }),
              );
              failure = {
                failedStep: error.failedStep,
                command: error.command,
                exitCode: error.exitCode,
                reportFindings: error.reportFindings,
                stderrExcerpt: error.stderrExcerpt,
                protectedChanges: changes,
                failedPipeCommand: error.failedPipeCommand ?? null,
                logPath: error.logPath,
              };
            } else {
              return yield* Effect.fail(error);
            }
          }
        }
      }

      if (passed !== undefined) {
        yield* telemetry.recordEvent(
          makeStepCompletedTelemetryEvent({
            runId,
            operationId: phaseId,
            step: `gate.run`,
            result: "success",
          }),
        );
        yield* telemetry.recordEvent(
          makeGateEvaluatedTelemetryEvent({
            runId,
            operationId: phaseId,
            gate: "checks",
            result: "accepted",
          }),
        );
        yield* dispatch({ ...eventBase(), type: "GatePassed", attempt }, dispatchCtx);
        return {
          ...passed,
          beforeGate: {
            phaseTree: beforeGateRun?.firstWriterTree ?? null,
            writers: (beforeGateRun?.steps ?? []).flatMap((step) =>
              "treeBefore" in step.entry
                ? [
                    {
                      id: step.id,
                      treeBefore: step.treeBefore,
                      treeAfter: step.treeAfter,
                      changed: step.entry.changed,
                    },
                  ]
                : [],
            ),
          },
        };
      }

      // A failed attempt's tightening is not kept: the worktree goes back to
      // the tree it held just before the first writer ran, before the next
      // turn or the pause (§5.27).
      const firstWriterTree = beforeGateRun?.firstWriterTree ?? null;
      if (firstWriterTree !== null) {
        const now = yield* git.worktreeTree(cwd);
        yield* git.restoreWorktreeToTree(cwd, now, firstWriterTree);
      }
      restoreTo = null;

      if (refused !== undefined) {
        // phax refused a protected writer: it was undone, the gate is
        // recorded as rejected and the phase pauses, with no fix prompt and
        // no fix attempt counted, as for a refused gate step.
        const reason = refusalReason(refused.atFault);
        const remedy = `make the before-gate step \`${refused.id}\` write only its \`protectedWrites\`, or name the path in them in \`phax.json\` and resume with \`--reload-config\`, because a plain resume reads the run's configuration snapshot. A fix to the step's own script, which is a \`runsFrom\` path, must reach the run's base or be followed by \`phax reset-phase\``;
        yield* recordRejected(`refused: before-gate ${refused.id}`);
        return yield* pauseOnRefusal({
          attempt,
          sessionId: currentSessionId,
          message: `phax refused the before-gate step \`${refused.id}\`, because ${reason}`,
          command: refused.id,
          reason,
          remedy,
          exitCode: refused.entry.exitCode,
          logPath: refused.logPath,
          failedStep: "before-gate",
          protectedChanges: [],
        });
      }

      if (failure === undefined) {
        return yield* Effect.die(
          new Error("A gate attempt ended with neither a pass nor a failure"),
        );
      }

      const eventFailure = asStepFailure(failure);
      yield* dispatch(
        eventFailure.failedStep === "protected-paths"
          ? {
              ...eventBase(),
              type: "GateFailed",
              failedStep: eventFailure.failedStep,
              protectedChanges: eventFailure.protectedChanges,
              logPath: failure.logPath,
              attempt,
            }
          : {
              ...eventBase(),
              type: "GateFailed",
              failedStep: eventFailure.failedStep,
              command: eventFailure.command,
              exitCode: eventFailure.exitCode,
              protectedChanges: eventFailure.protectedChanges,
              logPath: failure.logPath,
              attempt,
            },
        dispatchCtx,
      );

      if (fixesUsed >= maxFixAttempts) {
        // The highest-numbered fix transcript of the phase folder, which an
        // earlier entry into the gate may have left, or none.
        const lastTranscript = lastFixTranscriptName(yield* phaseFolderNames());
        const lastFixTranscript =
          lastTranscript === undefined ? null : join(phaseFolderPath, lastTranscript);
        const exhaustedBase = {
          ...eventBase(),
          type: "FixAttemptsExhausted",
          attempt,
          phaseId: phaseId as PhaseId,
          worktreePath: resolvedWorktreePath as WorktreePath,
          sessionId: currentSessionId,
          lastFixTranscript,
        } as const;
        yield* dispatch(
          eventFailure.failedStep === "protected-paths"
            ? {
                ...exhaustedBase,
                failedStep: eventFailure.failedStep,
                protectedChanges: eventFailure.protectedChanges,
              }
            : {
                ...exhaustedBase,
                failedStep: eventFailure.failedStep,
                command: eventFailure.command,
                protectedChanges: eventFailure.protectedChanges,
              },
          dispatchCtx,
        );
        return yield* Effect.fail(
          new GateAttemptsExhaustedError({
            message: `the gate attempts are exhausted after ${maxFixAttempts} fix attempt(s): ${describeFailure(failure)}`,
            logPath: failure.logPath,
            attempt,
            phaseId,
            failure: eventFailure,
            lastFixTranscript,
          }),
        );
      }

      const fixStartedEvent: PhaxEvent = {
        ...eventBase(),
        type: "FixStarted",
        attempt,
      };
      yield* dispatch(fixStartedEvent, dispatchCtx);

      const fixPrompt = yield* fixPromptFor(failure, attempt);

      yield* telemetry.recordEvent(
        makeStepStartedTelemetryEvent({ runId, operationId: phaseId, step: "fix-loop" }),
      );
      const backend = yield* Backend;
      const fixResult = yield* telemetry.withOperation(
        `phax.${agentOptions.provider}.agent.resume`,
        { "phax.phase.id": phaseId },
        withInvocationCost(
          backend.resumeAgentSession(currentSessionId, fixPrompt, {
            ...agentOptions,
            outputJsonlPath: join(phaseFolderPath, fixTranscriptName(attempt)),
          }),
          {
            role: "fix",
            phase: phaseId,
            runId,
            runPath,
            provider: agentOptions.provider,
            streamPath: join(phaseFolderPath, fixTranscriptName(attempt)),
            output: opts.output,
          },
        ).pipe(
          Effect.tapError((e) =>
            isAgentFailure(e)
              ? telemetry.recordError(
                  reportAgentFailure(e, {
                    runId,
                    operationId: phaseId,
                    adapter: agentOptions.provider,
                    operation: "agent.resume",
                  }),
                )
              : Effect.void,
          ),
        ),
      );

      const fixCompletedEvent: PhaxEvent = {
        ...eventBase(),
        type: "FixCompleted",
        sessionId: fixResult.sessionId,
      };
      yield* dispatch(fixCompletedEvent, dispatchCtx);
      yield* telemetry.recordEvent(
        makeStepCompletedTelemetryEvent({
          runId,
          operationId: phaseId,
          step: "fix-loop",
          result: "success",
        }),
      );

      return yield* loop(fixResult.sessionId, fixesUsed + 1);
    });
    // Whatever ends an attempt in which a writer ran before it restored the
    // worktree itself (a refused gate step, a command that cannot be spawned,
    // a git or file error), the tightening is not kept.
    return attemptRun.pipe(
      Effect.onError(() =>
        restoreTo === null ? Effect.void : restoreWorktreeQuietly(cwd, restoreTo),
      ),
    );
  }

  /** The fix prompt of a failed attempt. */
  function fixPromptFor(
    failure: AttemptFailure,
    attempt: number,
  ): Effect.Effect<string, FsError, FileSystem> {
    return Effect.gen(function* () {
      const fs = yield* FileSystem;
      switch (failure.failedStep) {
        case "protected-paths":
          return buildFixPrompt({
            attempt,
            failedStep: failure.failedStep,
            protectedChanges: failure.protectedChanges,
            // Only a declared list fails an attempt on the check alone.
            protectedBase:
              protectedPaths === null
                ? yield* Effect.die(new Error("A protected-paths failure with no protected list"))
                : protectedPaths.base,
            beforeGateStep:
              failure.beforeGateStep === null
                ? null
                : { id: failure.beforeGateStep.id, log: basename(failure.beforeGateStep.logPath) },
          });
        case "before-gate":
          return buildFixPrompt({
            attempt,
            failedStep: failure.failedStep,
            id: failure.id,
            command: failure.command,
            exitCode: failure.exitCode,
            failedPipeCommand: failure.failedPipeCommand,
            logPath: failure.logPath,
            logContent: yield* fs.readText(failure.logPath),
          });
        case "gate-write":
          return buildFixPrompt({
            attempt,
            failedStep: failure.failedStep,
            command: failure.command,
            changed: failure.changed,
            logPath: failure.logPath,
          });
        default:
          return buildFixPrompt({
            command: failure.command,
            exitCode: failure.exitCode,
            attempt,
            logContent: yield* fs.readText(logPath(attempt)),
            logPath: failure.logPath,
            reportFindings: failure.reportFindings,
            stillFailing:
              failure.reportFindings === null
                ? new Set<string>()
                : yield* previousFindingIds(attempt, failure.reportFindings.step),
            failedStep: failure.failedStep,
            protectedChanges: failure.protectedChanges,
            protectedBase: protectedPaths?.base ?? null,
            failedPipeCommand: failure.failedPipeCommand,
          });
      }
    });
  }

  // Each entry into the gate keeps the full fix budget.
  return loop(sessionId, 0);
}

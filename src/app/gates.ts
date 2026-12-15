import { Clock, Effect, Result } from "effect";
import { basename, join } from "node:path";
import type { GateStep, ResolvedConfig } from "../schemas/phaxConfig.js";
import {
  GateFailedError,
  GateStepRefusedError,
  GateStepWroteError,
  LegacyRunRefusedError,
} from "../domain/errors.js";
import { Shell, type ShellError, type ShellRunResult } from "../ports/shell.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import type { GitError } from "../ports/git.js";
import {
  currentSchemaUrl,
  describeReportError,
  readGateReport,
  withSchemaUrl,
  type ReportError,
} from "../schemas/persisted.js";
import type { GateFinding } from "../schemas/gateReport.js";
import { reportPathFor } from "../domain/gate/reportPath.js";
import { encodeRunStatus } from "../schemas/status.js";
import {
  encodeGateAttributionFile,
  type BeforeGateEntry,
  type GateAttribution,
  type GateStepResult,
  type GateWritesResult,
  type MeasuredTime,
} from "../schemas/gateAttribution.js";
import { measuredTime, timed } from "./gateTime.js";
import { runStatusForWrite, writeRunStatus } from "./runStatusStore.js";
import { requestPathFor } from "../domain/gate/gateRequest.js";
import { producerCopyPathFor, stepRecordPathFor } from "../domain/gate/attemptFiles.js";
import { commandWords } from "../domain/gate/commandWords.js";
import {
  displayStepCommand,
  isPipe,
  type PipeCommand,
  type StepCommand,
} from "../domain/gate/stepCommand.js";
import {
  logWrites,
  pipeLog,
  pipeOutcome,
  type LogEntry,
  type PipeSide,
} from "../domain/gate/pipeOutcome.js";
import { GATE_ONLY_READS } from "../domain/gate/beforeGate.js";
import { resolveGateProfileById, undefinedGateProfileMessage } from "../domain/gate/gateProfile.js";
import { encodeGateRequestFile, type GateRequest } from "../schemas/gateRequest.js";
import {
  encodeAcceptanceRequestFile,
  type AcceptanceRequest,
} from "../schemas/acceptanceRequest.js";
import { acceptanceRequestPathFor } from "../domain/gate/acceptanceRequest.js";
import type { RecordedSurface, Surface } from "../schemas/surface.js";

/** What a passing run of the gate's steps answers. */
export interface GateRunOutcome {
  readonly attemptLogPath: string;
  /** The steps that ran, in order, each with its result: the attempt's step record. */
  readonly steps: readonly GateStepResult[];
}

/**
 * The before-gate steps of the passing attempt, as the phase's commits read
 * them: `phaseTree` is the worktree's tree just before the first protected
 * writer ran (null when none ran: the phase commit takes the whole worktree),
 * and `writers` each writer that ran, in run order, with the tree it ran on,
 * the tree it left and the paths it changed.
 */
interface GateBeforeGateOutcome {
  readonly phaseTree: string | null;
  readonly writers: readonly {
    readonly id: string;
    readonly treeBefore: string;
    readonly treeAfter: string;
    readonly changed: readonly string[];
  }[];
}

/** What the fix loop answers once an attempt passes. */
export interface GateOutcome extends GateRunOutcome {
  readonly beforeGate: GateBeforeGateOutcome;
}

/**
 * How the gate checks that it only reads, in a run whose order holds a
 * protected writer: the worktree's tree, taken before each step and after it,
 * and the paths two trees differ in.
 */
export interface GateWriteWatch {
  readonly tree: () => Effect.Effect<string, GitError>;
  readonly changed: (before: string, after: string) => Effect.Effect<readonly string[], GitError>;
}

/** A report step's stdout that is no JSON document at all, as the reader's malformed error. */
function unreadableReport(reason: string): ReportError {
  return { kind: "malformed", reads: currentSchemaUrl("gate-report"), reason };
}

/**
 * The exact bytes of a phase's gate request: what a declaring step reads on
 * stdin and what is saved as `checks-attempt-NN.request.json`. Stamped with
 * gate-request's current stamp, two-space indented, no trailing newline.
 */
export function serializeGateRequest(request: GateRequest): string {
  return JSON.stringify(encodeGateRequestFile(withSchemaUrl("gate-request", request)), null, 2);
}

/** The acceptance provider's wall-clock cap. Fixed: the `acceptance` block holds only `command`. */
export const ACCEPTANCE_PROVIDER_TIMEOUT_MS = 120_000;

/**
 * The exact bytes of an acceptance request: what the acceptance provider reads
 * on stdin and what is saved as `checks-attempt-NN.acceptance-request.json`.
 * Stamped with acceptance-request's current stamp, two-space indented, no
 * trailing newline.
 */
export function serializeAcceptanceRequest(request: AcceptanceRequest): string {
  return JSON.stringify(
    encodeAcceptanceRequestFile(withSchemaUrl("acceptance-request", request)),
    null,
    2,
  );
}

export function resolveGateProfile(
  config: ResolvedConfig,
  profileId: string,
  workspaceId?: string,
): readonly GateStep[] {
  const resolved = resolveGateProfileById(config.raw, profileId, workspaceId);
  if (Result.isFailure(resolved)) throw new Error(undefinedGateProfileMessage(resolved.failure));
  return resolved.success;
}

function parseCommandTokens(raw: string): readonly [string, ...string[]] {
  const parts = commandWords(raw);
  const first = parts[0];
  if (parts.length === 0 || first === undefined) {
    throw new Error(`Empty gate command: "${raw}"`);
  }
  return [first, ...parts.slice(1)];
}

/**
 * A gate step as the runner reads it: phax.json's `GateStep`, its command a
 * string or a pipe. A pipe's producer gets no stdin: the runner never hands
 * it the gate request, whatever `input` says.
 */
export type GateRunStep = Omit<GateStep, "command"> & { readonly command: StepCommand };

/** The command of a failing pipe that gave it its exit. */
type FailedPipeCommand = { readonly side: PipeSide; readonly command: string };

/** A step as its record names it: a configured step, or the acceptance step phax appends. */
type RecordedStep =
  | { readonly command: StepCommand; readonly surface: Surface }
  | { readonly command: string; readonly surface: "acceptance" };

export interface RunGatesOptions {
  readonly steps: readonly GateRunStep[];
  readonly cwd: string;
  /** The attempt's log. A report step's readable gate report is saved beside
   *  it as `reportPathFor(attemptLogPath, <the step's 1-based position>)`. */
  readonly attemptLogPath: string;
  /** When provided together with `phaseId`, the steps that ran (up to and
   *  including the first failure or refusal) are recorded here as a
   *  GateAttribution. */
  readonly attributionPath?: string;
  /** When provided, the attempt's step record (the same GateAttribution) is
   *  also saved beside its log as `stepRecordPathFor(attemptLogPath)`. */
  readonly phaseId?: string;
  /** The phase's serialized gate request (`serializeGateRequest`). Written on
   *  the stdin of every step that declares `input: "gate-request"`, and saved
   *  beside the attempt log before the attempt's first declaring step. */
  readonly gateRequest: string;
  /** The acceptance step, set exactly when the phase is an acceptance phase or
   *  the phase that passes one. Run once every configured step has passed,
   *  last, under the `acceptance` surface: `command` is split on whitespace (no
   *  shell), `request` is written on its stdin and saved beside the log as
   *  `acceptanceRequestPathFor(attemptLogPath)`, and `timeoutMs` caps it. A
   *  `skipped` step spawns nothing and writes no request: it is recorded as
   *  `skipped`, last, and the attempt passes. */
  readonly acceptanceStep?: AcceptanceGateStep;
  /** The attempt's start, when the fix loop checked the agent's changes and ran
   *  the before-gate steps first; the gate's own start otherwise. */
  readonly attemptStartedAt?: number;
  /** The attempt's before-gate steps, recorded as the record's `beforeGate`; none by default. */
  readonly beforeGate?: readonly BeforeGateEntry[];
  /** Lines the attempt log starts with: one per before-gate step that ran. */
  readonly logPreamble?: readonly string[];
  /** Set in a run whose order holds a protected writer: the first step that
   *  changes the worktree fails the attempt with a GateStepWroteError, and
   *  the record's `gateWrites` holds the check. Unset, the record's
   *  `gateWrites` is null and the steps run as they always have. */
  readonly gateOnlyReads?: GateWriteWatch;
}

/** The acceptance step: run with its command, serialized request and time cap, or
 *  skipped by the operator (`phax resume --skip-acceptance`), with its command only. */
export type AcceptanceGateStep =
  | {
      readonly kind: "run";
      readonly command: string;
      readonly request: string;
      readonly timeoutMs: number;
    }
  | { readonly kind: "skipped"; readonly command: string };

/**
 * Writes a log at `path` from its entries (`logWrites`): one holding no copy
 * in one atomic write of its lines joined by line breaks; one holding a pipe's
 * producer copy in pieces, the first atomic, each copy streamed onto the end
 * and then removed.
 */
export function writeLog(
  path: string,
  entries: readonly LogEntry[],
): Effect.Effect<void, FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    for (const write of logWrites(entries)) {
      if (write.kind === "create") yield* fs.writeAtomic(path, write.text);
      else if (write.kind === "append-line") yield* fs.appendLine(path, write.line);
      else {
        yield* fs.appendFrom(path, write.copy);
        yield* fs.remove(write.copy);
      }
    }
  });
}

/**
 * Removes producer copies a fault left unspliced, dropping any error: the
 * fault that called it is the one that goes up. A path already gone is no error.
 */
export function removeCopiesQuietly(
  paths: readonly string[],
): Effect.Effect<void, never, FileSystem> {
  if (paths.length === 0) return Effect.void;
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    for (const path of paths) yield* fs.remove(path).pipe(Effect.ignore);
  });
}

/**
 * Writes an attempt's log and, when `phaseId` is given, its step record
 * beside it and, when asked, the phase's `gate-attribution.json`: one
 * document. Shared by `runGates` and the fix loop's attempts that stop
 * before the gate.
 */
export function persistAttempt(input: {
  readonly attemptLogPath: string;
  /** The log's entries; a pipe's copy is spliced in, then removed (`writeLog`). */
  readonly logLines: readonly LogEntry[];
  readonly attributionPath?: string | undefined;
  readonly attribution: GateAttribution | undefined;
}): Effect.Effect<void, FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    yield* writeLog(input.attemptLogPath, input.logLines);
    if (input.attribution === undefined) return;
    const document = JSON.stringify(
      encodeGateAttributionFile(withSchemaUrl("gate-attribution", input.attribution)),
      null,
      2,
    );
    yield* fs.writeAtomic(stepRecordPathFor(input.attemptLogPath), document);
    if (input.attributionPath !== undefined) yield* fs.writeAtomic(input.attributionPath, document);
  });
}

export function runGates(
  opts: RunGatesOptions,
): Effect.Effect<
  GateRunOutcome,
  GateFailedError | GateStepRefusedError | GateStepWroteError | FsError | ShellError | GitError,
  Shell | FileSystem
> {
  const { steps, cwd, attemptLogPath, attributionPath, phaseId, gateRequest, acceptanceStep } =
    opts;
  const watch = opts.gateOnlyReads;
  const requestPath = requestPathFor(attemptLogPath);
  // The producer copies of the pipe steps that ran: spliced into the attempt
  // log and removed when it is written, removed quietly on a fault before that.
  const copies: string[] = [];
  const gate = Effect.gen(function* () {
    const shell = yield* Shell;
    const fs = yield* FileSystem;

    // The attempt's start: the fix loop's, or before the first gate-request write.
    const attemptStartedAt = opts.attemptStartedAt ?? (yield* Clock.currentTimeMillis);

    const logLines: LogEntry[] = [...(opts.logPreamble ?? [])];
    const stepResults: GateStepResult[] = [];
    let requestWritten = false;
    // The gate-only-reads check: null when unwatched, a pass until a step writes.
    let gateWrites: GateWritesResult = watch === undefined ? null : { result: "pass" };
    // The worktree's tree before the next step, taken once and kept while no step writes.
    let treeBeforeStep = watch === undefined ? undefined : yield* watch.tree();

    /** Ends the attempt, once its last step is judged: reads the attempt's end,
     *  writes the attempt log, then the attempt's step record beside it and,
     *  when asked, the phase's `gate-attribution.json`: one document, the
     *  steps that ran and the attempt's time. */
    function persistGateAttempt(): Effect.Effect<void, FsError> {
      return Effect.gen(function* () {
        const attemptEndedAt = yield* Clock.currentTimeMillis;
        yield* persistAttempt({
          attemptLogPath,
          logLines,
          attributionPath,
          attribution:
            phaseId === undefined
              ? undefined
              : {
                  phase: phaseId,
                  time: measuredTime(attemptStartedAt, attemptEndedAt),
                  beforeGate: opts.beforeGate ?? [],
                  steps: stepResults,
                  gateWrites,
                  protectedPaths: null,
                },
        }).pipe(Effect.provideService(FileSystem, fs));
      });
    }

    /**
     * After a step ran: in a watched gate, the paths it changed. The first
     * step that changed any is recorded as failed, the attempt persisted, and
     * the gate fails with a GateStepWroteError naming it and its paths.
     */
    function checkWrites(params: {
      readonly step: RecordedStep;
      readonly exitCode: number;
      readonly time: MeasuredTime;
    }): Effect.Effect<void, GateStepWroteError | GitError | FsError> {
      return Effect.gen(function* () {
        if (watch === undefined || treeBeforeStep === undefined) return;
        const after = yield* watch.tree();
        if (after === treeBeforeStep) return;
        const [first, ...rest] = yield* watch.changed(treeBeforeStep, after);
        treeBeforeStep = after;
        if (first === undefined) return;
        const changed: readonly [string, ...string[]] = [first, ...rest];
        const { step, exitCode, time } = params;
        const rawCommand = displayStepCommand(step.command);
        gateWrites = { result: "fail", command: step.command, changed };
        logLines.push(`gate step "${rawCommand}" changed ${changed.join(", ")}`);
        logLines.push(GATE_ONLY_READS, "");
        stepResults.push({ ...step, result: "fail", time });
        yield* persistGateAttempt();
        yield* Effect.fail(
          new GateStepWroteError({
            message: `gate step \`${rawCommand}\` changed ${changed.map((path) => `\`${path}\``).join(", ")}, but ${GATE_ONLY_READS}`,
            command: rawCommand,
            exitCode,
            changed,
            logPath: attemptLogPath,
          }),
        );
      });
    }

    /** Persist the transcript + attribution and fail the gate. Called once a
     *  step is judged to have failed; the caller has already recorded the
     *  `fail` step result. */
    function failGate(params: {
      readonly rawCommand: string;
      readonly surface: RecordedSurface;
      readonly exitCode: number;
      readonly message: string;
      readonly reportFindings?: {
        readonly step: number;
        readonly findings: readonly GateFinding[];
      };
      readonly stderr: string;
      /** A pipe step's command that gave it a non-zero exit, or null. */
      readonly failedPipeCommand: FailedPipeCommand | null;
    }): Effect.Effect<never, GateFailedError | FsError> {
      return Effect.gen(function* () {
        yield* persistGateAttempt();
        return yield* Effect.fail(
          new GateFailedError({
            message: params.message,
            command: params.rawCommand,
            exitCode: params.exitCode,
            logPath: attemptLogPath,
            reportFindings: params.reportFindings ?? null,
            failedStep: params.surface === "acceptance" ? "acceptance" : "configured",
            ...(params.stderr ? { stderrExcerpt: params.stderr } : {}),
            ...(params.failedPipeCommand === null
              ? {}
              : { failedPipeCommand: params.failedPipeCommand }),
          }),
        );
      });
    }

    /**
     * Judges a report step's result, a configured `output: "gate-report"` step
     * and the acceptance step alike, and records it. Succeeds only when the step
     * passed; any other verdict fails the gate.
     */
    function judgeReport(params: {
      readonly step: RecordedStep;
      readonly position: number;
      /** The step's result; a pipe's is its consumer's stdout under the pipe's exit. */
      readonly result: ShellRunResult;
      readonly stdoutLine: number;
      /** The step's command's time, around its `shell.run` or `shell.runPipe`. */
      readonly time: MeasuredTime;
      readonly failedPipeCommand: FailedPipeCommand | null;
    }): Effect.Effect<void, GateFailedError | GateStepRefusedError | FsError> {
      const { step, position, result, stdoutLine, time, failedPipeCommand } = params;
      const { surface } = step;
      const rawCommand = displayStepCommand(step.command);
      return Effect.gen(function* () {
        // The step promised a gate report on stdout; the verdict comes from the
        // report. Anything else is a broken step: it fails with the raw log,
        // and nothing is saved beside it.
        function unread(error: ReportError) {
          const line = describeReportError(error);
          logLines.push(`provider error: ${line}`);
          stepResults.push({ ...step, result: "fail", time });
          return failGate({
            rawCommand,
            surface,
            exitCode: result.exitCode,
            message: `gate step \`${rawCommand}\`: ${line}`,
            stderr: result.stderr,
            failedPipeCommand,
          });
        }

        // A lossy decode is not the report as printed, so it is never read or saved.
        if (result.stdoutEncoding === "invalid-utf8") {
          return yield* unread(unreadableReport("stdout is not valid UTF-8"));
        }
        if (result.stdout.trim() === "") {
          return yield* unread(unreadableReport("the step printed nothing on stdout"));
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(result.stdout) as unknown;
        } catch (cause) {
          return yield* unread(
            unreadableReport(
              `stdout is not JSON: ${cause instanceof Error ? cause.message : String(cause)}`,
            ),
          );
        }
        const read = readGateReport(parsed);
        if (Result.isFailure(read)) return yield* unread(read.failure);

        // A readable report is saved first, whatever the verdict, as the step
        // printed it: never re-serialized, trimmed or re-stamped.
        const reportPath = reportPathFor(attemptLogPath, position);
        yield* fs.writeAtomic(reportPath, result.stdout);
        // The log names the saved report in place of its text, so that a raw-log
        // fix prompt (a later step failing) never carries the report's review
        // notes to the agent.
        logLines[stdoutLine] = `report: ${basename(reportPath)}`;

        const report = read.success;
        if (report.outcome === "refused") {
          // A refusal stops the gate for the operator, whatever the exit code:
          // no later step runs, and the fix loop makes no attempt.
          logLines.push(`refused: ${report.reason} — remedy: ${report.remedy}`);
          stepResults.push({ ...step, result: "refused", time });
          yield* persistGateAttempt();
          return yield* Effect.fail(
            new GateStepRefusedError({
              message: `gate step \`${rawCommand}\` refused to run: ${report.reason}\nhelp: ${report.remedy}`,
              command: rawCommand,
              reason: report.reason,
              remedy: report.remedy,
              exitCode: result.exitCode,
              logPath: attemptLogPath,
              phaseId: phaseId ?? "",
              failedStep: surface === "acceptance" ? "acceptance" : "configured",
              protectedChanges: [],
            }),
          );
        }

        if (report.findings.length === 0) {
          // Review notes never fail a step.
          if (result.exitCode === 0) {
            stepResults.push({ ...step, result: "pass", time });
            return undefined;
          }
          const message = `gate step \`${rawCommand}\` exited ${result.exitCode} with no finding`;
          logLines.push(`provider error: ${message}`);
          stepResults.push({ ...step, result: "fail", time });
          return yield* failGate({
            rawCommand,
            surface,
            exitCode: result.exitCode,
            message,
            stderr: result.stderr,
            failedPipeCommand,
          });
        }

        // Any finding fails the step, whatever the exit code. The findings
        // keep the report's order.
        const count = report.findings.length;
        stepResults.push({ ...step, result: "fail", time });
        return yield* failGate({
          rawCommand,
          surface,
          exitCode: result.exitCode,
          message: `gate command \`${rawCommand}\` failed with ${count === 1 ? "1 finding" : `${count} findings`}`,
          reportFindings: { step: position, findings: report.findings },
          stderr: result.stderr,
          failedPipeCommand,
        });
      });
    }

    /**
     * Runs a pipe step through `shell.runPipe`, its producer's copy beside the
     * attempt log, and logs it (`pipeLog`). Answers its result as a string
     * step's: the pipe's exit (`pipeOutcome`), the consumer's stdout, and the
     * stderr of the command that gave the exit (the consumer's when none did).
     * A command that cannot be spawned is a `fail`, not a fault; only phax's
     * own fault with the copy is a ShellError, which goes up unchanged.
     */
    function runPipeStep(
      command: PipeCommand,
      position: number,
    ): Effect.Effect<
      {
        readonly result: ShellRunResult;
        readonly stdoutLine: number;
        readonly time: MeasuredTime;
        readonly failedPipeCommand: FailedPipeCommand | null;
      },
      ShellError
    > {
      return Effect.gen(function* () {
        const [producer, consumer] = command.pipe;
        const copyPath = producerCopyPathFor(attemptLogPath, position);
        copies.push(copyPath);
        const [ran, time] = yield* timed(
          shell.runPipe({
            producer: parseCommandTokens(producer),
            consumer: parseCommandTokens(consumer),
            cwd,
            producerCopyPath: copyPath,
          }),
        );
        if (Result.isFailure(ran)) return yield* Effect.fail(ran.failure);
        const run = ran.success;
        const outcome = pipeOutcome(command.exit, run.producer.end, run.consumer.end);
        const log = pipeLog({ command, run, outcome, copyPath });
        const stdoutLine = logLines.length + log.consumerStdout;
        logLines.push(...log.entries, "");
        const failed = outcome.failed;
        return {
          result: {
            exitCode: outcome.exitCode,
            stdout: run.consumer.stdout,
            stderr: failed === "producer" ? run.producer.stderr : run.consumer.stderr,
            stdoutEncoding: run.consumer.stdoutEncoding,
          },
          stdoutLine,
          time,
          failedPipeCommand:
            failed === null
              ? null
              : { side: failed, command: failed === "producer" ? producer : consumer },
        };
      });
    }

    /** Runs a string step, its stdin the gate request when it declares it, and logs it. */
    function runStringStep(
      step: GateRunStep,
      rawCommand: string,
    ): Effect.Effect<
      {
        readonly result: ShellRunResult;
        readonly stdoutLine: number;
        readonly time: MeasuredTime;
        readonly failedPipeCommand: null;
      },
      ShellError | FsError
    > {
      return Effect.gen(function* () {
        const command = parseCommandTokens(rawCommand);
        logLines.push(`$ ${rawCommand}`);

        if (step.input === "gate-request") {
          if (!requestWritten) {
            yield* fs.writeAtomic(requestPath, gateRequest);
            requestWritten = true;
          }
          logLines.push(`stdin: ${basename(requestPath)}`);
        }
        const [outcome, time] = yield* timed(
          step.input === "gate-request"
            ? shell.run({ command, cwd, stdin: gateRequest })
            : shell.run({ command, cwd }),
        );
        // A configured step that fails to spawn is a fault of the run, as
        // before: its ShellError propagates unchanged, with nothing written.
        if (Result.isFailure(outcome)) return yield* Effect.fail(outcome.failure);
        const result = outcome.success;
        return { result, stdoutLine: logResult(result), time, failedPipeCommand: null };
      });
    }

    /** Logs a step's output and exit; returns the index of its stdout line. */
    function logResult(result: ShellRunResult): number {
      const stdoutLine = logLines.length;
      if (result.stdout) logLines.push(result.stdout.trimEnd());
      if (result.stderr) logLines.push(result.stderr.trimEnd());
      logLines.push(`exit ${result.exitCode}`);
      logLines.push("");
      return stdoutLine;
    }

    for (const [index, step] of steps.entries()) {
      const command = step.command;
      const position = index + 1;
      const recorded: RecordedStep = { command, surface: step.surface };
      const { result, stdoutLine, time, failedPipeCommand } = isPipe(command)
        ? yield* runPipeStep(command, position)
        : yield* runStringStep(step, command);
      yield* checkWrites({ step: recorded, exitCode: result.exitCode, time });

      if (step.output === "gate-report") {
        yield* judgeReport({
          step: recorded,
          position,
          result,
          stdoutLine,
          time,
          failedPipeCommand,
        });
        continue;
      }

      if (result.exitCode !== 0) {
        const rawCommand = displayStepCommand(command);
        stepResults.push({ ...recorded, result: "fail", time });
        return yield* failGate({
          rawCommand,
          surface: step.surface,
          exitCode: result.exitCode,
          message: `gate command \`${rawCommand}\` failed with exit ${result.exitCode}`,
          stderr: result.stderr,
          failedPipeCommand,
        });
      }

      stepResults.push({ ...recorded, result: "pass", time });
    }

    if (acceptanceStep?.kind === "skipped") {
      // Every configured step passed: the operator skipped the acceptance step.
      logLines.push(`acceptance step skipped by the operator: ${acceptanceStep.command}`);
      logLines.push("");
      stepResults.push({
        command: acceptanceStep.command,
        surface: "acceptance",
        result: "skipped",
        time: { kind: "not-run" },
      });
    } else if (acceptanceStep !== undefined) {
      // Every configured step passed: phax appends the acceptance step, last.
      // Its request is saved beside the log before the provider reads it.
      const rawCommand = acceptanceStep.command;
      const acceptanceRequestPath = acceptanceRequestPathFor(attemptLogPath);
      yield* fs.writeAtomic(acceptanceRequestPath, acceptanceStep.request);
      logLines.push(`$ ${rawCommand}`);
      logLines.push(`stdin: ${basename(acceptanceRequestPath)}`);
      const [spawned, time] = yield* timed(
        shell.run({
          command: parseCommandTokens(rawCommand),
          cwd,
          stdin: acceptanceStep.request,
          timeoutMs: acceptanceStep.timeoutMs,
        }),
      );
      if (Result.isFailure(spawned)) {
        // The provider could not be spawned or outran the cap: there is no
        // report to judge, so the step is broken.
        const error = spawned.failure;
        logLines.push(`provider error: ${error.message}`);
        logLines.push("");
        stepResults.push({ command: rawCommand, surface: "acceptance", result: "fail", time });
        return yield* failGate({
          rawCommand,
          surface: "acceptance",
          exitCode: error.exitCode ?? -1,
          message: `gate step \`${rawCommand}\`: ${error.message}`,
          stderr: error.stderrExcerpt ?? "",
          failedPipeCommand: null,
        });
      }
      const result = spawned.success;
      const stdoutLine = logResult(result);
      const recorded: RecordedStep = { command: rawCommand, surface: "acceptance" };
      yield* checkWrites({ step: recorded, exitCode: result.exitCode, time });
      yield* judgeReport({
        step: recorded,
        position: steps.length + 1,
        result,
        stdoutLine,
        time,
        failedPipeCommand: null,
      });
    }

    yield* persistGateAttempt();
    return { attemptLogPath, steps: stepResults };
  });
  return gate.pipe(Effect.onError(() => removeCopiesQuietly(copies)));
}

/**
 * Records the gate profile that gates the run in its run-status.json, through the run-status
 * store: a run an earlier phax started is refused (LegacyRunRefusedError) and nothing is written;
 * a file that does not parse or decode is left as it is.
 */
export function recordGateProfileInRunStatus(
  runPath: string,
  profileId: string,
): Effect.Effect<void, FsError | LegacyRunRefusedError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const statusPath = join(runPath, "run-status.json");
    const raw = yield* fs.readText(statusPath);

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      return;
    }

    const current = runStatusForWrite(runPath, parsed);
    if (Result.isFailure(current) && current.failure instanceof LegacyRunRefusedError) {
      yield* Effect.fail(current.failure);
    }
    if (Result.isSuccess(current)) {
      const updated = {
        ...current.success,
        gateProfileId: profileId,
        updatedAt: new Date().toISOString(),
      };
      yield* writeRunStatus(runPath, encodeRunStatus(withSchemaUrl("run-status", updated)));
    }
  });
}

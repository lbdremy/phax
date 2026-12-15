// The before-gate runner (spec gate-tolerances §5.6, §5.7, §5.9, §5.22 to
// §5.26, §5.30): one attempt's run order, global steps then the profile's,
// each run to its end before the next starts, in the phase worktree.
//
// For each step: the worktree's tree is taken (`treeBefore`); each command of
// the step runs through the Shell port as phax.json writes it, split on
// whitespace with no shell, stdin not connected and nothing added, until the
// first one that exits non-zero; its output goes to the step's own log beside
// the attempt log (`beforeGateLogPathFor`). A pipe runs its two commands
// through `runPipe`, its producer's output copied beside the step's log, and
// its exit rule gives its exit (`pipeOutcome`); its copy is spliced into the
// log when the log is written, then removed. Then the tree after is taken, the
// two are diffed, and the changed paths are judged (`judgeStepChanges`). A
// writer's entry carries `treeBefore` and the blob of each path it changed. A
// refused writer has the worktree put back to `treeBefore`. The first step
// that does not pass (`fail`, `protected` or `refused`) is the last to run.
import { Clock, Effect, Result } from "effect";
import { basename } from "node:path";
import { beforeGateLogPathFor, producerCopyPathFor } from "../domain/gate/attemptFiles.js";
import { judgeStepChanges, stepProtectedChanges } from "../domain/gate/beforeGate.js";
import { commandWords } from "../domain/gate/commandWords.js";
import { pipeLog, pipeOutcome, type LogEntry, type PipeSide } from "../domain/gate/pipeOutcome.js";
import { isPipe, type PipeCommand, type StepCommand } from "../domain/gate/stepCommand.js";
import type { ProtectedChange, ProtectedList } from "../domain/security/protectedPaths.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import { Git, type GitError } from "../ports/git.js";
import { Shell, ShellError } from "../ports/shell.js";
import type { BeforeGateEntry } from "../schemas/gateAttribution.js";
import type { BeforeGateStep } from "../schemas/phaxConfig.js";
import { removeCopiesQuietly, writeLog } from "./gates.js";
import { measuredTime } from "./gateTime.js";

/**
 * A before-gate step as the runner reads it: phax.json's `BeforeGateStep`, its
 * command one step command (a string or a pipe) or a non-empty list of them.
 */
export type BeforeGateRunStep = Omit<BeforeGateStep, "command"> & {
  readonly command: StepCommand | readonly [StepCommand, ...StepCommand[]];
};

/** One step that ran, as the fix loop reads it. */
export interface BeforeGateStepRun {
  /** The step's id, as phax.json declares it. */
  readonly id: string;
  /** Its record entry, as gate-attribution.json writes it. */
  readonly entry: BeforeGateEntry;
  /** The step's own log, beside the attempt log. */
  readonly logPath: string;
  /**
   * The command that gave the step a non-zero exit, or null when every command
   * exited 0: a string command, or the command of a pipe its exit rule names.
   */
  readonly failedCommand: string | null;
  /**
   * When `failedCommand` is one side of a pipe: that pipe, as phax.json writes
   * it, and which side gave the exit. Null otherwise.
   */
  readonly failedPipe: { readonly pipe: PipeCommand; readonly side: PipeSide } | null;
  /** The protected changes that decided a `protected` or `refused` outcome; none otherwise. */
  readonly atFault: readonly ProtectedChange[];
  /** The worktree's tree before the step and after its last command (before any undo). */
  readonly treeBefore: string;
  readonly treeAfter: string;
}

/** The run order's steps that ran in one attempt. */
export interface BeforeGateRun {
  /** Every step that ran, in run order; the last is the one that stopped them, if any did. */
  readonly steps: readonly BeforeGateStepRun[];
  /** The step that did not pass (`fail`, `protected` or `refused`), or null when every step passed. */
  readonly stoppedAt: BeforeGateStepRun | null;
  /** The worktree's tree just before the first protected writer ran, or null when none ran. */
  readonly firstWriterTree: string | null;
}

export interface RunBeforeGateInput {
  /** The run order: phax.json's global steps, then the run's profile's. */
  readonly steps: readonly BeforeGateRunStep[];
  /** The phase worktree. */
  readonly cwd: string;
  /** The attempt's log; each step's log is named after it. */
  readonly attemptLogPath: string;
  /** The run's effective protected list, or null when phax.json declares none. */
  readonly list: ProtectedList | null;
}

/** The step's commands, as phax.json writes them. */
function commandsOf(step: BeforeGateRunStep): readonly StepCommand[] {
  return isCommandList(step.command) ? step.command : [step.command];
}

function isCommandList(
  command: BeforeGateRunStep["command"],
): command is readonly [StepCommand, ...StepCommand[]] {
  return Array.isArray(command);
}

/**
 * Put the worktree at `cwd` back to `tree`, whatever it holds now. A cleanup
 * after a fault: a git error here is dropped, so the fault that called it is
 * the one that goes up.
 */
export function restoreWorktreeQuietly(cwd: string, tree: string): Effect.Effect<void, never, Git> {
  return Effect.gen(function* () {
    const git = yield* Git;
    const now = yield* git.worktreeTree(cwd);
    if (now !== tree) yield* git.restoreWorktreeToTree(cwd, now, tree);
  }).pipe(Effect.ignore);
}

/**
 * Run the run order's steps. A fault of the run itself (a string command that
 * cannot be spawned, a git or file error) after a protected writer ran puts
 * the worktree back to the tree it held just before that writer (§5.27)
 * before it goes up. A pipe command that cannot be spawned is no fault: it
 * fails its step (piped-writers §5.11).
 */
export function runBeforeGateSteps(
  input: RunBeforeGateInput,
): Effect.Effect<BeforeGateRun, ShellError | GitError | FsError, Shell | Git | FileSystem> {
  const { cwd, attemptLogPath, list } = input;
  return Effect.suspend(() => {
    let firstWriterTree: string | null = null;
    // The producer copies of the pipes that ran: removed when their step's log
    // is written, removed quietly on a fault before that.
    const copies: string[] = [];
    const steps = Effect.gen(function* () {
      const shell = yield* Shell;
      const git = yield* Git;
      const ran: BeforeGateStepRun[] = [];

      for (const step of input.steps) {
        const writer = step.protectedWrites !== undefined;
        const treeBefore = yield* git.worktreeTree(cwd);
        if (writer) firstWriterTree ??= treeBefore;
        const logPath = beforeGateLogPathFor(attemptLogPath, step.id);
        const logLines: LogEntry[] = [];

        const startedAt = yield* Clock.currentTimeMillis;
        let exitCode = 0;
        let failedCommand: string | null = null;
        let failedPipe: BeforeGateStepRun["failedPipe"] = null;
        for (const [index, command] of commandsOf(step).entries()) {
          const empty = () =>
            new ShellError({ message: `before-gate step \`${step.id}\` has an empty command` });
          if (isPipe(command)) {
            const [producerRaw, consumerRaw] = command.pipe;
            const [producer, ...producerArgs] = commandWords(producerRaw);
            const [consumer, ...consumerArgs] = commandWords(consumerRaw);
            if (producer === undefined || consumer === undefined) {
              return yield* Effect.fail(empty());
            }
            const copyPath = producerCopyPathFor(logPath, index + 1);
            copies.push(copyPath);
            const piped = yield* Effect.result(
              shell.runPipe({
                producer: [producer, ...producerArgs],
                consumer: [consumer, ...consumerArgs],
                cwd,
                producerCopyPath: copyPath,
              }),
            );
            // A command of the pipe that cannot be spawned is in its result;
            // a ShellError is phax's own fault with the copy, a fault of the
            // run that goes up with the log written so far.
            if (Result.isFailure(piped)) {
              yield* writeLog(logPath, logLines);
              return yield* Effect.fail(piped.failure);
            }
            const pipeRun = piped.success;
            const outcome = pipeOutcome(command.exit, pipeRun.producer.end, pipeRun.consumer.end);
            logLines.push(...pipeLog({ command, run: pipeRun, outcome, copyPath }).entries, "");
            exitCode = outcome.exitCode;
            if (outcome.failed !== null) {
              failedCommand = outcome.failed === "producer" ? producerRaw : consumerRaw;
              failedPipe = { pipe: command, side: outcome.failed };
              break;
            }
            continue;
          }
          const [first, ...rest] = commandWords(command);
          if (first === undefined) return yield* Effect.fail(empty());
          logLines.push(`$ ${command}`);
          const outcome = yield* Effect.result(shell.run({ command: [first, ...rest], cwd }));
          // A command that fails to spawn is a fault of the run, as a gate
          // step's is: its ShellError goes up with the log written so far.
          if (Result.isFailure(outcome)) {
            yield* writeLog(logPath, logLines);
            return yield* Effect.fail(outcome.failure);
          }
          const result = outcome.success;
          if (result.stdout) logLines.push(result.stdout.trimEnd());
          if (result.stderr) logLines.push(result.stderr.trimEnd());
          logLines.push(`exit ${result.exitCode}`, "");
          exitCode = result.exitCode;
          if (exitCode !== 0) {
            failedCommand = command;
            break;
          }
        }
        const endedAt = yield* Clock.currentTimeMillis;
        // A pipe's copy is spliced in and removed: a log of strings alone is
        // one atomic write, as before.
        yield* writeLog(logPath, logLines);

        const treeAfter = yield* git.worktreeTree(cwd);
        const changes =
          treeAfter === treeBefore
            ? []
            : yield* git.changedPathsBetween(cwd, treeBefore, treeAfter);
        const changed = changes.map((change) => change.path);
        const judgement = judgeStepChanges(step, changed, list);
        // A protected write decides the outcome over the exit code: it is what
        // the operator, or the agent, has to act on.
        const outcome =
          judgement.outcome === "protected" || judgement.outcome === "refused"
            ? judgement.outcome
            : exitCode !== 0
              ? "fail"
              : judgement.outcome;
        const atFault =
          list === null || !("atFault" in judgement)
            ? []
            : stepProtectedChanges(changes, judgement.atFault, list);
        const time = measuredTime(startedAt, endedAt);
        const common = { id: step.id, command: step.command, exitCode, changed, time };

        let entry: BeforeGateEntry;
        if (writer) {
          const blobs = yield* git.blobIds(cwd, treeAfter, changed);
          entry = {
            ...common,
            outcome: outcome === "accepted" || outcome === "refused" ? outcome : "fail",
            treeBefore,
            written: changed.map((path) => ({ path, blob: blobs[path] ?? null })),
          };
        } else {
          entry = {
            ...common,
            outcome: outcome === "pass" || outcome === "protected" ? outcome : "fail",
          };
        }
        // A refused writer's changes are put back before anything else runs.
        if (entry.outcome === "refused") {
          yield* git.restoreWorktreeToTree(cwd, treeAfter, treeBefore);
        }

        const run: BeforeGateStepRun = {
          id: step.id,
          entry,
          logPath,
          failedCommand,
          failedPipe,
          atFault,
          treeBefore,
          treeAfter,
        };
        ran.push(run);
        if (entry.outcome !== "pass" && entry.outcome !== "accepted") {
          return { steps: ran, stoppedAt: run, firstWriterTree };
        }
      }
      return { steps: ran, stoppedAt: null, firstWriterTree };
    });
    return steps.pipe(
      Effect.onError(() =>
        Effect.andThen(
          removeCopiesQuietly(copies),
          firstWriterTree === null ? Effect.void : restoreWorktreeQuietly(cwd, firstWriterTree),
        ),
      ),
    );
  });
}

/** The attempt log's line for one step that ran: its id, outcome, exit code and log. */
export function beforeGateLogLine(run: BeforeGateStepRun): string {
  const changed = run.entry.changed.length === 0 ? "" : `, changed ${run.entry.changed.join(", ")}`;
  return `before-gate ${run.id}: ${run.entry.outcome} (exit ${run.entry.exitCode}${changed}) — ${basename(run.logPath)}`;
}

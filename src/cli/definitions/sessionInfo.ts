// `phax session-info <short-name>` as the runner reads it: the facts of a run's current phase,
// its agent binding, the stop of a run in awaiting_review and the commands that continue it, and
// today's text rendered from them alone. A run reference that does not resolve (an archived run
// included) is a declared error, exit 1, with the resolver's sentence.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Data, Effect, Result, type Layer } from "effect";
import * as Schema from "effect/Schema";
import { readAgentBinding } from "../../app/agentBinding.js";
import { planEnterPhase, type EnterPhaseResult } from "../../app/enterPhase.js";
import { loadConfig, loadConfigFromMainCheckout } from "../../app/loadConfig.js";
import { loadProviderConfig } from "../../app/loadRouting.js";
import { composePhaxState } from "../../app/phaxState.js";
import { effectiveStateRoot } from "../../app/projectContext.js";
import { findCurrentPhase, type RunReviewInfo } from "../../app/resolveRunInfo.js";
import { resolveRunRef } from "../../app/resolveRunRef.js";
import { canResume } from "../../app/resume.js";
import { readRecordedRun } from "../../app/reviewWaits.js";
import { readStopInfo } from "../../app/stopInfo.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { stepRef } from "../../domain/nextSteps/runRef.js";
import { runKey } from "../../domain/runRef.js";
import { DEFAULT_PROVIDER_CONFIG } from "../../domain/routing/defaults.js";
import {
  acceptanceExhaustedSteps,
  beforeGateRefusedSteps,
  closeRefusedSteps,
  failedSteps,
  finishedSteps,
  gateRefusedSteps,
  gatesExhaustedSteps,
  handoffTurnSteps,
  interruptedSteps,
  limitSteps,
  networkSteps,
  noChangesSteps,
  processPlanSteps,
  protectedPathsSteps,
  recordedStatesOf,
  runningSteps,
  stoppedSteps,
} from "../../domain/whatsNext.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import type { FileSystem } from "../../ports/fs.js";
import {
  type PhaseAgentBinding,
  PhaseAgentBindingSchema,
} from "../../schemas/phaseAgentBinding.js";
import { NextStep } from "../../schemas/nextStep.js";
import type { ProviderConfig } from "../../schemas/providerConfig.js";
import type { RunStatus } from "../../schemas/status.js";
import { noSteps, reject, withSteps } from "../commandLibrary/contract/index.js";
import {
  makeRepoRootedFileSystemLayer,
  makeStateRootedFileSystemLayer,
} from "../commands/runLayers.js";
import type { UsableHome } from "../../app/phaxHome.js";
import {
  exposeMessage,
  MessageFields,
  usableHomeOf,
  ShortNameArg,
  defineHomeCommand,
} from "./shared.js";
import { reviewStates } from "./runOutcome.js";

/** The run reference was refused: the resolver's sentence. */
class RunRefError extends Data.TaggedError("RunRefError")<{ readonly message: string }> {}
/** A run file stamped by a newer phax: refused, naming the file and saying to upgrade phax. */
class NewerRunFileError extends Data.TaggedError("NewerRunFileError")<{
  readonly message: string;
}> {}

const Stop = Schema.Struct({
  phaseId: Schema.String,
  phaseTitle: Schema.String,
  /** The held phase's commit, a full sha; null at a declared stop. */
  phaseCommit: Schema.NullOr(Schema.String),
  position: Schema.Number,
  of: Schema.Number,
  worktree: Schema.String,
  seed: Schema.String,
  session: Schema.NullOr(
    Schema.Struct({
      provider: Schema.String,
      sessionId: Schema.String,
      origin: Schema.String,
      enterPhase: Schema.String,
    }),
  ),
});

const SessionInfoOutput = Schema.Struct({
  qualifiedName: Schema.String,
  crossProject: Schema.Boolean,
  runId: Schema.String,
  state: Schema.String,
  /** The stop's cause, for a run in awaiting_review. */
  stopCause: Schema.NullOr(Schema.String),
  phase: Schema.Struct({ id: Schema.String, title: Schema.String, state: Schema.String }),
  stop: Schema.NullOr(Stop),
  /** The binding's recorded facts, without `version` or `$schema`, whatever shape its file was read in. */
  binding: Schema.NullOr(PhaseAgentBindingSchema),
  /** Why `phax enter-phase` cannot continue the session, when the binding says it cannot. */
  enterRefusal: Schema.NullOr(Schema.String),
  canEnter: Schema.Boolean,
  canResume: Schema.Boolean,
  lastError: Schema.NullOr(Schema.String),
  stoppedReason: Schema.NullOr(Schema.String),
  /** The raw metadata, only under `--debug`. */
  debug: Schema.NullOr(
    Schema.Struct({
      agentBinding: Schema.NullOr(PhaseAgentBindingSchema),
      modelResolution: Schema.NullOr(Schema.String),
    }),
  ),
  next: Schema.Array(NextStep),
});

/** The states a run is reported in, each with the function that builds its steps: those `phax run`
 *  and `phax resume` answer with, then the run's own. A refused handoff is not among them: the
 *  run's files do not tell it from a handoff turn whose agent could not start or from protected
 *  paths changed after the commit, so such a run is reported as interrupted. */
const sessionInfoAnswers = withSteps([
  ["running", runningSteps],
  ["paused:limit", limitSteps],
  ["paused:network", networkSteps],
  ["paused:handoff-turn", handoffTurnSteps],
  ["paused:gates-exhausted/configured", gatesExhaustedSteps],
  ["paused:gates-exhausted/acceptance", acceptanceExhaustedSteps],
  ["paused:gates-exhausted/protected-paths", protectedPathsSteps],
  ["paused:gate-refused/configured", gateRefusedSteps],
  ["paused:gate-refused/before-gate", beforeGateRefusedSteps],
  ["paused:no-changes", noChangesSteps],
  ["paused:close-refused", closeRefusedSteps],
  ["stopped", stoppedSteps],
  ...reviewStates,
  ["review_open/process-plan", processPlanSteps],
  ["interrupted", interruptedSteps],
  ["failed", failedSteps],
  ["finished", finishedSteps],
]);

const SessionInfoFlags = Schema.Struct({
  debug: Schema.optionalKey(
    Schema.Boolean.annotate({
      description: "Print the raw binding and model-resolution metadata",
    }),
  ),
});

interface Target {
  readonly namespace: string;
  readonly shortName: string;
  readonly stateRoot: string;
  readonly fsLayer: Layer.Layer<FileSystem>;
  /** The call's phax home, holding providers.json. */
  readonly home: UsableHome;
}

// What `phax enter-phase` would do for the phase, without running it: only whether it can, and
// why not. providers.json is read for the command's flags alone, so a file that cannot be read
// falls back to the defaults.
async function planEnter(
  target: Target,
  info: RunReviewInfo,
  phaseId: string,
): Promise<EnterPhaseResult> {
  const providerConfig: ProviderConfig = await Effect.runPromise(
    loadProviderConfig(target.home).pipe(
      Effect.provide(target.fsLayer),
      Effect.orElseSucceed(() => DEFAULT_PROVIDER_CONFIG),
    ),
  );
  const planned = await Effect.runPromise(
    Effect.result(
      planEnterPhase({
        namespace: target.namespace,
        shortName: target.shortName,
        info,
        phaseId,
        newSession: false,
        stateRoot: target.stateRoot,
        providerConfig,
      }).pipe(Effect.provide(target.fsLayer)),
    ),
  );
  return Result.isSuccess(planned)
    ? planned.success
    : { kind: "refused", message: planned.failure.message };
}

type Output = Schema.Schema.Type<typeof SessionInfoOutput>;

/** Today's text, from the answer alone. */
function renderSessionInfo(value: Output): string {
  const lines: string[] = [];
  if (value.crossProject) lines.push(`Target: ${value.qualifiedName}`);
  lines.push(`Run:              ${value.qualifiedName} (${value.runId})`);
  const { stop, binding } = value;
  lines.push(
    `Status:           ${stop !== null ? `${value.state} (${value.stopCause ?? ""})` : value.state}`,
  );
  lines.push(`Phase:            ${value.phase.id} — ${value.phase.title} (${value.phase.state})`);
  if (stop !== null) {
    lines.push(
      `Stopped phase:    ${stop.phaseId} — ${stop.phaseTitle} (${
        stop.phaseCommit === null
          ? "interactive"
          : `headless, committed ${stop.phaseCommit.slice(0, 7)}`
      }, ${stop.position}/${stop.of})`,
    );
    lines.push(`Worktree:         ${stop.worktree}`);
    lines.push(`Seed:             ${stop.seed}`);
    lines.push(
      `Session:          ${
        stop.session === null
          ? "none"
          : `${stop.session.provider} ${stop.session.sessionId} (${stop.session.origin})`
      }`,
    );
  } else if (binding !== null) {
    lines.push(`Provider:         ${binding.provider}`);
    lines.push(`Adapter:          ${binding.adapter}`);
    lines.push(`Model:            ${binding.model}`);
    lines.push(`Effort:           ${binding.effort}`);
    lines.push(`Session ID:       ${binding.sessionId ?? "(none)"}`);
    lines.push(`Session handle:   ${binding.sessionHandle ?? "(none)"}`);
    lines.push(`Worktree:         ${binding.worktreePath}`);
    lines.push(`Launched:         ${binding.launchedAt}`);
    lines.push(`Binding status:   ${binding.status}`);
    if (value.enterRefusal !== null) lines.push(`Resume:           ${value.enterRefusal}`);
  } else {
    lines.push("Provider:         (no agent binding recorded; --debug prints the raw metadata)");
  }
  if (value.lastError !== null) lines.push(`Last error:       ${value.lastError}`);
  if (value.stoppedReason !== null) lines.push(`Stopped reason:   ${value.stoppedReason}`);
  if (value.debug !== null) {
    lines.push(`\n--- Debug: agent-binding.json ---`);
    lines.push(
      value.debug.agentBinding === null
        ? "(not present)"
        : JSON.stringify(value.debug.agentBinding, null, 2),
    );
    lines.push(`\n--- Debug: model-resolution.json ---`);
    lines.push(value.debug.modelResolution ?? "(not present)");
  }
  if (value.next.length > 0) lines.push("", "Next steps:", stepList(value.next));
  return lines.join("\n");
}

export const sessionInfoCommand = defineHomeCommand({
  name: "session-info",
  summary: "Print a run's state, phase, worktree and session id",
  help: "phax session-info prints a run's current state, its active phase, its worktree path and its agent session id. For a run in awaiting_review, it prints the stop's cause, the stopped phase, its worktree, the seed and the current session, with the phax enter-phase command that continues that session. A held stop reads `headless, committed <short sha>`, and its session is the builder's.\n\nIt only reads, so it has no side effects.",
  examples: ["phax session-info usage-cli", "phax session-info usage-cli --debug"],
  input: {
    args: reject(Schema.Tuple([ShortNameArg])),
    flags: reject(SessionInfoFlags),
  },
  output: reject(SessionInfoOutput),
  answers: sessionInfoAnswers,
  run: ({ input, nextFor, progress, preflight }) =>
    Effect.gen(function* () {
      const home = yield* usableHomeOf(preflight, "session-info");
      const configResult = loadConfig(process.cwd(), home);
      const config = Result.isSuccess(configResult) ? configResult.success : undefined;
      const stateRoot = effectiveStateRoot(config, home);

      const resolved = resolveRunRef(input.args[0], config, stateRoot);
      if (Result.isFailure(resolved)) {
        return yield* Effect.fail(new RunRefError({ message: resolved.failure.message }));
      }
      const { namespace, shortName, info, crossProject } = resolved.success;
      const qualifiedName = runKey(namespace, shortName);
      // Every path read here is absolute: a run of another project needs no project config.
      const target: Target = {
        namespace,
        shortName,
        stateRoot,
        home,
        fsLayer:
          config !== undefined
            ? makeRepoRootedFileSystemLayer(config)
            : makeStateRootedFileSystemLayer(process.cwd(), stateRoot),
      };

      const currentPhase = findCurrentPhase(info.phaseStatuses);
      const finalPhaseId = currentPhase?.phaseId ?? info.finalPhaseId;
      const phaseFolderPath = join(info.runPath, finalPhaseId);
      const phaseTitle =
        info.planPhases.find((phase) => phase.id === finalPhaseId)?.title ?? info.finalPhaseTitle;

      const stopResult = yield* Effect.result(
        readStopInfo(info).pipe(Effect.provide(target.fsLayer)),
      );
      const stop = Result.isSuccess(stopResult) ? stopResult.success : null;

      const bindingResult = yield* Effect.promise(() => readAgentBinding(phaseFolderPath));
      if (Result.isFailure(bindingResult) && bindingResult.failure.reason === "newer-release") {
        return yield* Effect.fail(
          new NewerRunFileError({ message: bindingResult.failure.message }),
        );
      }
      const binding: PhaseAgentBinding | null = Result.isSuccess(bindingResult)
        ? bindingResult.success
        : null;

      const entered = yield* Effect.promise(() => planEnter(target, info, finalPhaseId));
      const runState = composePhaxState(
        info.runState as RunStatus["state"],
        info.lastError,
        currentPhase,
      );

      let debug: Output["debug"] = null;
      if (input.flags.debug === true) {
        const modelResolution = yield* Effect.promise(() =>
          readFile(join(phaseFolderPath, "model-resolution.json"), "utf8").then(
            (raw) => raw,
            () => null,
          ),
        );
        debug = { agentBinding: binding, modelResolution };
      }

      // A resume reads the findings and the plan with the main checkout's configuration.
      const main = Result.map(
        loadConfigFromMainCheckout(process.cwd(), home),
        (loaded) => loaded.config,
      );
      const recorded = yield* readRecordedRun({
        // Outside a project, a short name finds no run.
        runRef: stepRef({
          shortName,
          qualifiedName,
          crossProject: crossProject || config === undefined,
        }),
        ref: input.args[0],
        info,
        stop,
        config: Result.isSuccess(main) ? main.success : config,
        home,
        warn: progress,
      }).pipe(Effect.provide(target.fsLayer), Effect.provide(makeNodeGitLayer()));

      return {
        qualifiedName,
        crossProject,
        runId: info.runId,
        state: info.runState,
        stopCause: stop?.cause ?? null,
        phase: {
          id: finalPhaseId,
          title: phaseTitle,
          state: currentPhase?.state ?? "review_open",
        },
        stop:
          stop === null
            ? null
            : {
                phaseId: stop.phaseId,
                phaseTitle: stop.phaseTitle,
                phaseCommit: stop.phaseCommit,
                position: stop.position,
                of: stop.of,
                worktree: stop.worktree,
                seed: stop.seed,
                session:
                  stop.session === null
                    ? null
                    : {
                        provider: stop.session.provider,
                        sessionId: stop.session.sessionId,
                        origin: stop.session.origin,
                        enterPhase: stop.enterPhase,
                      },
              },
        binding,
        enterRefusal: entered.kind === "refused" ? entered.message : null,
        canEnter: entered.kind === "command",
        canResume: canResume(runState),
        lastError: info.lastError ? info.lastError : null,
        stoppedReason: info.stoppedReason ? info.stoppedReason : null,
        debug,
        next: sessionInfoAnswers.steps(recordedStatesOf(recorded), nextFor),
      };
    }).pipe(Effect.mapError(exposeMessage)),
  exits: { RunRefError: 1, NewerRunFileError: 1 },
  errors: { RunRefError: MessageFields, NewerRunFileError: MessageFields },
  next: { RunRefError: noSteps, NewerRunFileError: noSteps },
  texts: { RunRefError: (error) => error.message, NewerRunFileError: (error) => error.message },
  render: renderSessionInfo,
});

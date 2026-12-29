// `phax adjust-plan <plan> --landed <run>` as the runner reads it: open an interactive session that
// adjusts a plan.md after a landed run. It prompts, so `--json` refuses it with 64 before anything
// is read; without `--json` it writes today's lines before the session and exits the session's
// code. The plan is read through the FileSystem port, its path resolved against the invocation
// directory.
import { join, resolve } from "node:path";
import { Effect, Result, Layer } from "effect";
import * as Schema from "effect/Schema";
import { readAgentBinding } from "../../app/agentBinding.js";
import {
  landedRunRefusal,
  notLandedProblem,
  prepareAdjustPlanSession,
} from "../../app/adjustPlan.js";
import { loadConfig } from "../../app/loadConfig.js";
import { adjustedPlanSteps } from "../../domain/nextSteps/artifactSteps.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { DEFAULT_PROVIDER_CONFIG } from "../../domain/routing/defaults.js";
import type { Backend } from "../../ports/backend.js";
import { FileSystem } from "../../ports/fs.js";
import type { Session } from "../../ports/session.js";
import { NoopSystemTelemetryLayer } from "../../ports/systemTelemetry.js";
import { ProviderVariables } from "../../schemas/providerVariables.js";
import { NextStep } from "../../schemas/nextStep.js";
import { reject, strip, withSteps } from "../commandLibrary/contract/index.js";
import { makeProviderBackendLayer, makeRepoRootedFileSystemLayer } from "../commands/runLayers.js";
import { exposeMessage, ownNext, usableHomeOf, defineHomeCommand } from "./shared.js";
import {
  failedFor,
  handoverConfigRefused,
  HandoverRefusedError,
  notLandedRefused,
} from "./lifecycleErrors.js";
import {
  HandedOver,
  handOver,
  handoverErrors,
  handoverExits,
  handoverNext,
  handoverTexts,
  resolveTarget,
} from "./sessions.js";

const VALID_EFFORT_VALUES = ["low", "medium", "high"] as const;
type ValidEffort = (typeof VALID_EFFORT_VALUES)[number];

function isValidEffort(value: string): value is ValidEffort {
  return (VALID_EFFORT_VALUES as readonly string[]).includes(value);
}

// docs/model-catalog-record.md §4, 2026-12-22 read: 61.20 at high on AA v5.1;
// Sonnet 5.6 tops out at 59.14 at max, Fable 5.2 high scores 58.05 at 2× per token
export const DEFAULT_MODEL = "claude-opus-5-6";
export const DEFAULT_EFFORT: ValidEffort = "high";

/** Layers a test swaps for fakes; each defaults to the real adapter. */
export interface AdjustPlanDeps {
  readonly sessionLayer?: Layer.Layer<Session>;
  readonly backendLayer?: Layer.Layer<Backend>;
}

const ADJUST_PLAN_HELP =
  "phax adjust-plan opens an interactive, pre-prompted session that helps you adjust a plan.md after a landed run has introduced drift. In the session, the agent establishes which of the plan's declared files, line references and decisions the landed run's actual changes invalidate, and asks clarifying questions where needed. It proposes concrete edits and waits for your explicit approval, and only then edits and commits the plan, all within the session. The command itself changes nothing.\n\nThe landed run must have a global-file-reconciliation.json, which means that it reached review, so a run in awaiting_review is refused until it lands. Running the command again without --new-session resumes the same session.\n\nIt starts a long-lived interactive provider session, which uses the network. After the developer approves, that session may edit and commit the plan.md.";

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(schema);

/** The handed-over session, then what follows it. */
const AdjustPlanOutput = Schema.Struct({ ...HandedOver.fields, next: Schema.Array(NextStep) });

const adjustPlanAnswers = withSteps([["session-ended", adjustedPlanSteps]]);

export function makeAdjustPlanCommand(deps: AdjustPlanDeps = {}) {
  return defineHomeCommand({
    name: "adjust-plan",
    summary: "Open an interactive session to adjust a plan after a landed run",
    help: ADJUST_PLAN_HELP,
    examples: ["phax adjust-plan docs/plans/2609101030-plan-prune-plan.md --landed my-feature"],
    input: {
      args: reject(
        Schema.Tuple([
          Schema.String.annotate({
            identifier: "plan",
            description: "Adjust the plan.md at this path",
          }),
        ]),
      ),
      flags: reject(
        Schema.Struct({
          landed: Schema.String.annotate({
            identifier: "run",
            description: "Drive the adjustment with this landed run's actual changes",
          }),
          newSession: optional(
            Schema.Boolean.annotate({
              description: "Start a fresh adjustment session instead of resuming",
            }),
          ),
          model: optional(
            Schema.String.annotate({
              identifier: "model",
              description: "Override the model (default: claude-opus-5-6)",
            }),
          ),
          effort: optional(
            Schema.String.annotate({
              identifier: "effort",
              description: "Override the effort: low, medium or high",
            }),
          ),
        }),
      ),
      env: strip(ProviderVariables),
    },
    output: reject(AdjustPlanOutput),
    answers: adjustPlanAnswers,
    // The session is a person's terminal, and it has no flag that lifts that.
    prompts: () => true,
    run: ({ input, nextFor, say, preflight }) =>
      Effect.gen(function* () {
        const planPathArg = input.args[0];
        const flags = input.flags;
        const home = yield* usableHomeOf(preflight, "adjust-plan");
        const loaded = loadConfig(process.cwd(), home);
        if (Result.isFailure(loaded)) {
          return yield* Effect.fail(handoverConfigRefused(loaded.failure));
        }
        const config = loaded.success;
        if (flags.effort !== undefined && !isValidEffort(flags.effort)) {
          return yield* Effect.fail(
            new HandoverRefusedError({
              message: `Invalid --effort value "${flags.effort}". Allowed values: ${VALID_EFFORT_VALUES.join(" | ")}`,
              next: [],
            }),
          );
        }
        const effectiveModel = flags.model ?? DEFAULT_MODEL;
        const effectiveEffort: ValidEffort =
          flags.effort !== undefined && isValidEffort(flags.effort) ? flags.effort : DEFAULT_EFFORT;

        const target = yield* resolveTarget(flags.landed, home, config);
        const { info, qualifiedName, crossProject, stateRoot } = target;
        const notLanded = landedRunRefusal(qualifiedName, info.runState);
        if (notLanded !== null) {
          const problem = notLandedProblem(qualifiedName, info.runState) ?? notLanded;
          return yield* Effect.fail(notLandedRefused(target, flags.landed, notLanded, problem));
        }

        const fsLayer = makeRepoRootedFileSystemLayer(config);
        // Resolved against the invocation directory, not left to the file system's root.
        const planMarkdown = yield* Effect.gen(function* () {
          const fs = yield* FileSystem;
          return yield* fs.readText(resolve(process.cwd(), planPathArg));
        }).pipe(
          Effect.provide(fsLayer),
          Effect.mapError(() =>
            failedFor(
              target,
              `Cannot read plan.md at "${planPathArg}": file not found or not readable.`,
            ),
          ),
        );

        const binding = yield* Effect.promise(() =>
          readAgentBinding(join(info.runPath, info.finalPhaseId)),
        );
        if (Result.isFailure(binding)) {
          return yield* Effect.fail(
            failedFor(
              target,
              // A binding stamped by a newer phax is there: refused by its own message.
              binding.failure.reason === "newer-release"
                ? binding.failure.message
                : `No agent binding found for run "${qualifiedName}": ${binding.failure.message}`,
            ),
          );
        }

        const prepared = yield* prepareAdjustPlanSession({
          planPath: planPathArg,
          planMarkdown,
          runPath: info.runPath,
          runKey: qualifiedName,
          provider: binding.success.provider,
          cwd: process.cwd(),
          extract: {
            model: config.extractPlanModel,
            effort: config.extractPlanEffort,
            stateRoot,
          },
          newSession: flags.newSession ?? false,
          nowIso: new Date().toISOString(),
          ...(flags.model !== undefined ? { modelOverride: flags.model } : {}),
          ...(flags.effort !== undefined ? { effortOverride: flags.effort } : {}),
          model: effectiveModel,
          effort: effectiveEffort,
        }).pipe(
          Effect.provide(
            Layer.mergeAll(
              deps.backendLayer ?? makeProviderBackendLayer(DEFAULT_PROVIDER_CONFIG, input.env),
              fsLayer,
              NoopSystemTelemetryLayer,
            ),
          ),
          Effect.mapError((error) =>
            failedFor(target, `Unexpected error during adjust-plan preparation: ${error.message}`),
          ),
        );
        if (prepared.kind === "unsupported" || prepared.kind === "refused") {
          return yield* Effect.fail(failedFor(target, prepared.message));
        }

        const { invocation, mode } = prepared;
        if (crossProject) yield* say(`Target: ${qualifiedName}`);
        yield* say(
          mode === "new"
            ? `Starting plan adjustment session in ${invocation.cwd}`
            : `Resuming plan adjustment session in ${invocation.cwd}`,
        );
        const exit = yield* handOver(
          deps.sessionLayer,
          { ...invocation, env: {} },
          invocation.executable,
        );
        return {
          qualifiedName,
          crossProject,
          executable: invocation.executable,
          cwd: invocation.cwd,
          exit,
          next: adjustPlanAnswers.steps({ "session-ended": planPathArg }, nextFor),
        };
      }).pipe(Effect.mapError(exposeMessage)),
    exits: handoverExits,
    errors: handoverErrors,
    next: { ...handoverNext, HandoverRefusedError: ownNext, HandoverFailedError: ownNext },
    texts: handoverTexts,
    render: (value) => stepList(value.next),
    handsOver: (value) => value.exit,
  });
}

/** The command as the program declares it: real adapters. */
export const adjustPlanCommand = makeAdjustPlanCommand();

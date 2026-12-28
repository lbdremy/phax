import { Effect, Result } from "effect";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { AdjustPlanSession } from "../schemas/adjustPlanSession.js";
import { encodeAdjustPlanSessionFile } from "../schemas/adjustPlanSession.js";
import {
  buildAdjustPlanPrompt,
  buildAdjustPlanPositionalPrompt,
  ADJUST_PLAN_PROMPT_FILENAME,
} from "../domain/planOverlap/adjustPrompt.js";
import {
  buildFootprint,
  buildLandedFootprint,
  computeReadjustmentImpact,
} from "../domain/planOverlap/compute.js";
import { planInputFromPhaxPlan } from "../domain/planOverlap/fromPhaxPlan.js";
import type { LandedInput } from "../domain/planOverlap/types.js";
import {
  readAdjustPlanSessionFile,
  readGlobalFileReconciliationFile,
  withSchemaUrl,
} from "../schemas/persisted.js";
import { getSessionAdapter } from "../domain/session/index.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import { SystemTelemetry } from "../ports/systemTelemetry.js";
import { Backend } from "../ports/backend.js";
import {
  makeStepStartedTelemetryEvent,
  makeStepCompletedTelemetryEvent,
  makeArtifactGeneratedTelemetryEvent,
} from "../domain/telemetry/events.js";
import type { RunId } from "../domain/branded.js";
import { loadOrExtractPlan } from "./loadOrExtractPlan.js";
import type { ProviderId } from "../schemas/providerId.js";
import { newerRunFileMessage } from "./newerRunFile.js";

const GLOBAL_RECONCILIATION_FILENAME = "global-file-reconciliation.json";
const ADJUST_PLAN_SESSION_FILENAME = "session.json";
const ADJUST_PLAN_SESSIONS_DIR = "adjust-plan-sessions";

/** The text of session.json: the record stamped with adjust-plan-session's current `$schema`, first. */
function sessionRecordText(session: AdjustPlanSession): string {
  return JSON.stringify(
    encodeAdjustPlanSessionFile(withSchemaUrl("adjust-plan-session", session)),
    null,
    2,
  );
}

function slugify(path: string): string {
  return path
    .replace(/[^a-zA-Z0-9]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Why `--landed <run>` cannot drive an adjustment yet, or null. A run in
 * `awaiting_review` has not landed: its stopped phase is not committed, so
 * what it changed is not final. Checked before any session starts.
 */
export function landedRunRefusal(runKey: string, runState: string): string | null {
  const problem = notLandedProblem(runKey, runState);
  if (problem === null) return null;
  return `${problem} Close the stop with \`phax resume ${runKey} --yes\` and let the run finish first.`;
}

/** The same refusal without the command that closes the stop. */
export function notLandedProblem(runKey: string, runState: string): string | null {
  if (runState !== "awaiting_review") return null;
  return (
    `Cannot adjust a plan against run "${runKey}": it is awaiting_review, stopped at an interactive phase, ` +
    "so it has not landed."
  );
}

interface PrepareAdjustResultReady {
  readonly kind: "ready";
  readonly invocation: {
    readonly executable: string;
    readonly args: readonly string[];
    readonly cwd: string;
  };
  readonly mode: "new" | "resume";
}

interface PrepareAdjustResultUnsupported {
  readonly kind: "unsupported";
  readonly message: string;
}

interface PrepareAdjustResultRefused {
  readonly kind: "refused";
  readonly message: string;
}

export type PrepareAdjustResult =
  | PrepareAdjustResultReady
  | PrepareAdjustResultUnsupported
  | PrepareAdjustResultRefused;

export interface PrepareAdjustPlanSessionOpts {
  readonly planPath: string;
  readonly planMarkdown: string;
  readonly runPath: string;
  readonly runKey: string;
  readonly provider: ProviderId;
  readonly cwd: string;
  readonly extract: {
    readonly model: string;
    readonly effort: string;
    readonly stateRoot: string;
  };
  readonly newSession: boolean;
  readonly nowIso: string;
  readonly modelOverride?: string;
  readonly effortOverride?: string;
  readonly model: string;
  readonly effort: string;
}

export function prepareAdjustPlanSession(
  opts: PrepareAdjustPlanSessionOpts,
): Effect.Effect<PrepareAdjustResult, FsError, FileSystem | SystemTelemetry | Backend> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const telemetry = yield* SystemTelemetry;
    const runId = opts.runKey as RunId;
    const operationId = opts.runKey;
    const step = "plan.adjust.prepare";

    yield* telemetry.recordEvent(makeStepStartedTelemetryEvent({ runId, operationId, step }));

    const sessionDir = join(opts.runPath, ADJUST_PLAN_SESSIONS_DIR, slugify(opts.planPath));
    const sessionRecordPath = join(sessionDir, ADJUST_PLAN_SESSION_FILENAME);
    const promptPath = join(sessionDir, ADJUST_PLAN_PROMPT_FILENAME);

    // A session record stamped by a newer phax is refused on every path, with
    // or without --new-session, before any other read and before any write.
    const newer = yield* newerRunFileMessage(sessionRecordPath, readAdjustPlanSessionFile);
    if (newer !== null) {
      yield* telemetry.recordEvent(
        makeStepCompletedTelemetryEvent({ runId, operationId, step, result: "failure" }),
      );
      return { kind: "refused", message: newer } satisfies PrepareAdjustResult;
    }

    // Attempt to resume if a readable session record (of either shape) exists
    // and newSession is false
    let existingSession: AdjustPlanSession | undefined;
    if (!opts.newSession) {
      const sessionReadResult = yield* Effect.result(fs.readText(sessionRecordPath));
      if (Result.isSuccess(sessionReadResult)) {
        try {
          const sessionJson = JSON.parse(sessionReadResult.success) as unknown;
          const read = readAdjustPlanSessionFile(sessionRecordPath, sessionJson);
          if (Result.isSuccess(read)) {
            existingSession = read.success.value;
          }
        } catch {
          // Malformed JSON — treat as no record, fall through to new session
        }
      }
    }

    if (existingSession !== undefined) {
      // Resume branch
      const adapter = getSessionAdapter(opts.provider);
      const invocation = adapter.buildPrePromptedInvocation({
        cwd: opts.cwd,
        sessionId: existingSession.sessionId,
        initialPrompt: null,
        ...(opts.modelOverride !== undefined ? { model: opts.modelOverride } : {}),
        ...(opts.effortOverride !== undefined ? { effort: opts.effortOverride } : {}),
      });

      if ("unsupported" in invocation) {
        yield* telemetry.recordEvent(
          makeStepCompletedTelemetryEvent({ runId, operationId, step, result: "failure" }),
        );
        return {
          kind: "unsupported",
          message: invocation.unsupported,
        } satisfies PrepareAdjustResult;
      }

      const updated: AdjustPlanSession = { ...existingSession, updatedAt: opts.nowIso };
      yield* fs.writeAtomic(sessionRecordPath, sessionRecordText(updated));

      yield* telemetry.recordEvent(
        makeStepCompletedTelemetryEvent({ runId, operationId, step, result: "success" }),
      );

      return { kind: "ready", invocation, mode: "resume" } satisfies PrepareAdjustResult;
    }

    // New session branch
    const sessionId = randomUUID();

    // Read and decode global-file-reconciliation.json
    const reconciliationPath = join(opts.runPath, GLOBAL_RECONCILIATION_FILENAME);
    const reconciliationReadResult = yield* Effect.result(fs.readText(reconciliationPath));

    if (Result.isFailure(reconciliationReadResult)) {
      yield* telemetry.recordEvent(
        makeStepCompletedTelemetryEvent({ runId, operationId, step, result: "failure" }),
      );
      return {
        kind: "refused",
        message:
          `the run at \`${opts.runPath}\` has no \`global-file-reconciliation.json\`\n` +
          `  the run must have reached the review stage before \`adjust-plan\` can be used`,
      } satisfies PrepareAdjustResult;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(reconciliationReadResult.success) as unknown;
    } catch {
      yield* telemetry.recordEvent(
        makeStepCompletedTelemetryEvent({ runId, operationId, step, result: "failure" }),
      );
      return {
        kind: "refused",
        message: `\`global-file-reconciliation.json\` cannot be parsed\n  at: ${reconciliationPath}`,
      } satisfies PrepareAdjustResult;
    }

    const decodeResult = readGlobalFileReconciliationFile(reconciliationPath, parsed);
    if (Result.isFailure(decodeResult)) {
      yield* telemetry.recordEvent(
        makeStepCompletedTelemetryEvent({ runId, operationId, step, result: "failure" }),
      );
      return {
        kind: "refused",
        // A file stamped by a newer phax is refused with the reader's own message.
        message:
          decodeResult.failure.reason === "newer-release"
            ? decodeResult.failure.message
            : `\`global-file-reconciliation.json\` does not decode: ${decodeResult.failure.message}\n  at: ${reconciliationPath}`,
      } satisfies PrepareAdjustResult;
    }

    const reconciliation = decodeResult.success.value;
    const added: string[] = [];
    const modified: string[] = [];
    const deletedOrRenamed: string[] = [];
    for (const entry of reconciliation.files) {
      const actions = entry.actualActions;
      if (actions.includes("added")) added.push(entry.path);
      if (actions.includes("modified")) modified.push(entry.path);
      if (actions.includes("deleted") || actions.includes("renamed")) {
        deletedOrRenamed.push(entry.path);
      }
    }

    const landedInput: LandedInput = {
      id: opts.runPath,
      label: opts.runKey,
      added,
      modified,
      deletedOrRenamed,
    };
    const landedFootprint = buildLandedFootprint(landedInput);

    // Try to compute deterministic impact. If extraction fails, omit impact and continue.
    type ImpactBlock = NonNullable<Parameters<typeof buildAdjustPlanPrompt>[0]["impact"]>;
    let impact: ImpactBlock | undefined;

    const targetPlanResult = yield* Effect.result(
      loadOrExtractPlan({
        planMdPath: opts.planPath,
        model: opts.extract.model,
        effort: opts.extract.effort,
        stateRoot: opts.extract.stateRoot,
        nowIso: opts.nowIso,
        noExtract: false,
      }),
    );

    if (Result.isSuccess(targetPlanResult)) {
      const { plan } = targetPlanResult.success;
      const targetInput = planInputFromPhaxPlan(plan, opts.planPath, opts.planPath);
      const targetFootprint = buildFootprint(targetInput);
      const impactResult = computeReadjustmentImpact(landedFootprint, [targetFootprint]);
      if (impactResult.impacted.length > 0) {
        const impactedPlan = impactResult.impacted[0]!;
        impact = { shared: impactedPlan.shared, severity: impactedPlan.severity };
      }
    }
    // If extraction fails, impact remains undefined — proceed without it

    const promptContent = buildAdjustPlanPrompt({
      planPath: opts.planPath,
      planMarkdown: opts.planMarkdown,
      landedLabel: opts.runKey,
      landedChanges: { added, modified, deletedOrRenamed },
      ...(impact !== undefined ? { impact } : {}),
    });

    // Resolve the invocation before writing any files so an unsupported provider
    // does not leave a leaked prompt file on disk.
    const adapter = getSessionAdapter(opts.provider);
    const positionalPrompt = buildAdjustPlanPositionalPrompt(promptPath);
    const invocation = adapter.buildPrePromptedInvocation({
      cwd: opts.cwd,
      sessionId,
      initialPrompt: positionalPrompt,
      model: opts.model,
      effort: opts.effort,
    });

    if ("unsupported" in invocation) {
      yield* telemetry.recordEvent(
        makeStepCompletedTelemetryEvent({ runId, operationId, step, result: "failure" }),
      );
      return {
        kind: "unsupported",
        message: invocation.unsupported,
      } satisfies PrepareAdjustResult;
    }

    yield* fs.mkdirp(sessionDir);
    yield* fs.writeAtomic(promptPath, promptContent);

    yield* telemetry.recordEvent(
      makeArtifactGeneratedTelemetryEvent({
        runId,
        operationId,
        artifact: ADJUST_PLAN_PROMPT_FILENAME,
        path: promptPath,
      }),
    );

    const sessionRecord: AdjustPlanSession = {
      planPath: opts.planPath,
      landedRunKey: opts.runKey,
      provider: opts.provider,
      sessionId,
      cwd: opts.cwd,
      createdAt: opts.nowIso,
      updatedAt: opts.nowIso,
    };
    yield* fs.writeAtomic(sessionRecordPath, sessionRecordText(sessionRecord));

    yield* telemetry.recordEvent(
      makeStepCompletedTelemetryEvent({ runId, operationId, step, result: "success" }),
    );

    return { kind: "ready", invocation, mode: "new" } satisfies PrepareAdjustResult;
  });
}

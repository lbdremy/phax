import { Effect } from "effect";
import { join } from "node:path";
import { FileSystem, type FsError } from "../ports/fs.js";
import type { ShortName, RunId } from "../domain/branded.js";
import type { AppliedFinish } from "../domain/finish/resolveFinish.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import { withSchemaUrl } from "../schemas/persisted.js";
import { type DoRequestFile, encodeDoRequestFile } from "../schemas/doRequest.js";
import { encodePhaxPlanFile, type PhaxPlan } from "../schemas/phaxPlan.js";
import {
  type FixRecord,
  type RecordedPriority,
  type RecordedSecurity,
  type RunHold,
  type RunStatus,
} from "../schemas/status.js";
import { upsertRun } from "./registry.js";
import { RegistryCorruptionError } from "../domain/errors.js";
import { runKey } from "../domain/runRef.js";
import { takeConfigSnapshot, writeConfigSnapshot } from "./configSnapshot.js";
import type { LoadedConfig } from "./loadConfig.js";

function makeRunId(shortName: ShortName): RunId {
  return `${shortName}-${Date.now()}` as RunId;
}

function nowIso(): string {
  return new Date().toISOString();
}

export interface RunFolderResult {
  runPath: string;
  runId: RunId;
}

/**
 * What a new run records in its run-status.json about how it started: the effective security
 * mode and provider priority, each with its source, and the finish it applies after the gate.
 * `phax run` and `phax do` give all three.
 */
export interface RunRecording {
  readonly security: RecordedSecurity;
  readonly providerPriority: RecordedPriority;
  readonly finish: AppliedFinish;
}

/** The file a `phax do` run keeps its task in, as received: its presence marks a do run. */
export const DO_TASK_FILE = "do-task.json";
/** The file a `phax do` run keeps how the task came in, who asked and which model ran. */
const DO_REQUEST_FILE = "do-request.json";

/** What a `phax do` run keeps of its task: the do-task text as received, the request, and for a
 *  fix run what it fixes, written as run-status `fix` (null for any other task). */
interface RunTask {
  readonly text: string;
  readonly request: DoRequestFile;
  readonly fix: FixRecord | null;
}

export function createRunFolder(
  shortName: ShortName,
  planMd: string,
  plan: PhaxPlan,
  config: ResolvedConfig,
  // The security mode and provider priority the run starts with, recorded so a resume knows them.
  recording: RunRecording,
  // Repo-relative POSIX path of the plan, persisted into run-status.json so
  // `phax resume` can re-supply it to the run-completion step (spec 27).
  planRepoRelPath?: string,
  // `phax run --allow-skill-edits`; recorded only when given, so resume inherits it.
  allowSkillEdits?: boolean,
  // The hold the fresh-run preflight resolved; recorded so every resume holds the same phases.
  hold: RunHold = { selection: "none" },
  // The configuration `phax run` loaded from the main checkout: its layers are saved as the
  // run's config-snapshot.json as soon as the folder exists, before any phase starts.
  // Omitted only by tests that build a run folder by hand; their resumes take a snapshot then.
  loaded?: LoadedConfig,
  // A `phax do` run's task: the do-task.json text as kept and the do-request document. Written
  // into the run folder and, byte for byte, into the first phase's folder before any phase
  // starts, so the phase record carries them. `phax run` never passes it.
  task?: RunTask,
): Effect.Effect<RunFolderResult, FsError | RegistryCorruptionError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;

    const runId = makeRunId(shortName);
    const namespace = config.namespace;
    const runPath = join(config.stateRoot, "runs", runKey(namespace, shortName));

    yield* fs.mkdirp(runPath);

    if (loaded !== undefined) {
      yield* writeConfigSnapshot(runPath, takeConfigSnapshot(loaded, loaded.configRoot, nowIso()));
    }

    yield* fs.writeAtomic(join(runPath, "plan.md"), planMd);

    yield* fs.writeAtomic(
      join(runPath, "phax-plan.json"),
      JSON.stringify(encodePhaxPlanFile(withSchemaUrl("phax-plan", plan)), null, 2),
    );

    const now = nowIso();
    const runStatus: RunStatus = {
      namespace,
      shortName,
      runId,
      state: "created",
      createdAt: now,
      updatedAt: now,
      phasesCount: plan.phases.length,
      ...(planRepoRelPath !== undefined && planRepoRelPath.length > 0 ? { planRepoRelPath } : {}),
      ...(allowSkillEdits === true ? { allowSkillEdits: true } : {}),
      hold,
      security: recording.security,
      providerPriority: recording.providerPriority,
      finish: recording.finish,
      fix: task?.fix ?? null,
    };

    yield* fs.writeAtomic(
      join(runPath, "run-status.json"),
      JSON.stringify(withSchemaUrl("run-status", runStatus), null, 2),
    );

    yield* upsertRun(config.stateRoot, {
      namespace,
      shortName,
      runId,
      state: "created",
      branch: plan.run.branch,
      projectName: config.namespace,
      phasesCount: plan.phases.length,
      createdAt: now,
      updatedAt: now,
    });

    if (task !== undefined) {
      const request = `${JSON.stringify(encodeDoRequestFile(task.request), null, 2)}\n`;
      const [firstPhase] = plan.phases;
      const folders =
        firstPhase === undefined ? [runPath] : [runPath, join(runPath, firstPhase.id)];
      for (const folder of folders) {
        yield* fs.mkdirp(folder);
        yield* fs.writeAtomic(join(folder, DO_TASK_FILE), task.text);
        yield* fs.writeAtomic(join(folder, DO_REQUEST_FILE), request);
      }
    }

    return { runPath, runId };
  });
}

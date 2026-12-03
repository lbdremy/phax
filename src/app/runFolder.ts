import { Effect } from "effect";
import { join } from "node:path";
import { FileSystem, type FsError } from "../ports/fs.js";
import type { ShortName, RunId } from "../domain/branded.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import { withSchemaUrl } from "../schemas/persisted.js";
import { encodePhaxPlanFile, type PhaxPlan } from "../schemas/phaxPlan.js";
import { type RunHold, type RunStatus } from "../schemas/status.js";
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

export function createRunFolder(
  shortName: ShortName,
  planMd: string,
  plan: PhaxPlan,
  config: ResolvedConfig,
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

    yield* fs.writeAtomic(join(runPath, "phax.json"), JSON.stringify(config.raw, null, 2));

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

    return { runPath, runId };
  });
}

/**
 * `phax prune` still deletes a run an earlier phax started (spec run-state-truth, ac-legacy-prune):
 * prune never reads nor writes run-status.json, so an archived run whose run-status.json is in a
 * shape this release does not write is pruned like any other — its archive folder, its local
 * branches and its registry entry go, and the command exits 0.
 *
 * The run is the legacy-run fixture, built through `phax run` and paused at phase-03. This
 * release refuses to archive a legacy run, so the run is archived in the current shape and its
 * archived run-status.json is then rewritten as the 0.33.0 file an earlier phax's archive would
 * have left.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Result } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentSchemaUrl, readRunStatusFile } from "../../src/schemas/persisted.js";
import { createLegacyRun, type LegacyRun, parseJsonObject } from "../helpers/legacyRunFixture.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";
import { git } from "./helpers/preflightRepo.js";

// HOME goes to a temporary folder, so nothing reaches the developer's dotfiles.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});
// No provider CLI is reachable: every session is played by the fixture's fake provider.
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const effect = await import("effect");
  const { Backend } = await import("../../src/ports/backend.js");
  const { legacyRunBackend } = await import("../helpers/legacyRunFixture.js");
  return {
    ...actual,
    makeNodeBackendLayer: vi.fn(() => effect.Layer.succeed(Backend, legacyRunBackend())),
  };
});

const LEGACY_SCHEMA_URL = "https://docs.phax.run/schemas/run-status/0.33.0.json";

let run: LegacyRun;

beforeEach(async () => {
  run = await createLegacyRun();
}, 120_000);

afterEach(() => {
  run.cleanup();
});

function writeJson(path: string, document: Record<string, unknown>): void {
  writeFileSync(path, `${JSON.stringify(document, null, 2)}\n`);
}

/** The registry's entry names, read as the file holds them. */
function registeredRuns(): readonly string[] {
  const registry = parseJsonObject(readFileSync(run.registryPath, "utf8"));
  const runs = registry["runs"];
  if (!Array.isArray(runs)) throw new Error("registry.json holds no runs array");
  return runs.map((entry) => `${String(entry.namespace)}.${String(entry.shortName)}`);
}

describe("phax prune deletes a legacy run", { timeout: 120_000 }, () => {
  // ac-legacy-prune
  it("prunes an archived run whose run-status.json an earlier phax wrote, and exits 0", async () => {
    // The run in the current shape, so this release archives it.
    writeJson(run.runStatusPath, {
      ...parseJsonObject(readFileSync(run.runStatusPath, "utf8")),
      $schema: currentSchemaUrl("run-status"),
      ...RECORDED_RUN,
    });
    const archived = await run.call(["archive", run.runRef, "--force"]);
    expect(archived.code, archived.err).toBe(0);

    // The archived run-status.json, as an earlier phax's archive left it.
    const archivePath = join(run.stateRoot, "archive", run.qualifiedName);
    const archivedStatusPath = join(archivePath, "runs", "run-status.json");
    const {
      $schema: _schema,
      security: _security,
      providerPriority: _providerPriority,
      ...facts
    } = parseJsonObject(readFileSync(archivedStatusPath, "utf8"));
    writeJson(archivedStatusPath, { $schema: LEGACY_SCHEMA_URL, ...facts });
    const read = readRunStatusFile(
      archivedStatusPath,
      parseJsonObject(readFileSync(archivedStatusPath, "utf8")),
    );
    if (Result.isFailure(read)) throw new Error(read.failure.message);
    expect(read.success).toMatchObject({ kind: "legacy", stamp: "0.33.0" });
    expect(registeredRuns()).toContain(run.qualifiedName);

    const pruned = await run.call(["prune", run.shortName, "--force", "--yes"]);

    expect(pruned.code, pruned.err).toBe(0);
    expect(existsSync(archivePath)).toBe(false);
    expect(registeredRuns()).not.toContain(run.qualifiedName);
    expect(git(["branch", "--list", `phax/${run.shortName}*`], run.repo).trim()).toBe("");
    expect(run.lockFiles()).toEqual([]);
  });
});

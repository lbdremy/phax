/**
 * A run an earlier phax started is still read (spec run-state-truth, ac-legacy-read): the
 * commands that only read a run — `phax ls`, `phax ls --json`, `phax session-info --json` and
 * `phax path` —
 * show it from its run-status.json in each shape an earlier release wrote (0.33.0, 0.26.0, 0.17.0
 * and the pre-schema shape), never lift it, and leave every file of the run and the registry
 * byte-identical.
 *
 * The run is the legacy-run fixture: built through `phax run`, paused as `rate_limited` at
 * phase-03, its run-status.json rewritten as a 0.33.0 file with no `security` and no
 * `providerPriority`. Each older shape is that file restamped, without the keys the shape never
 * had.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createLegacyRun,
  type LegacyRun,
  parseJsonObject,
  providerSessions,
} from "../helpers/legacyRunFixture.js";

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

const url = (release: string): string => `https://docs.phax.run/schemas/run-status/${release}.json`;

type Shape = "0.33.0" | "0.26.0" | "0.17.0" | "pre-schema";

/** The fixture's 0.33.0 run-status.json, as the earlier release that wrote `shape` would have. */
function restamp(document: Record<string, unknown>, shape: Shape): Record<string, unknown> {
  const { $schema: _schema, hold, ...facts } = document;
  const shapes: Readonly<Record<Shape, Record<string, unknown>>> = {
    "0.33.0": document,
    "0.26.0": { $schema: url("0.26.0"), ...facts, hold },
    "0.17.0": { $schema: url("0.17.0"), ...facts },
    "pre-schema": { version: 1, ...facts },
  };
  return shapes[shape];
}

let run: LegacyRun;

beforeEach(async () => {
  run = await createLegacyRun();
}, 120_000);

afterEach(() => {
  run.cleanup();
});

/** Rewrite the run's run-status.json in `shape`; answers the document written. */
function writeShape(shape: Shape): Record<string, unknown> {
  const legacy = restamp(parseJsonObject(readFileSync(run.runStatusPath, "utf8")), shape);
  writeFileSync(run.runStatusPath, `${JSON.stringify(legacy, null, 2)}\n`);
  return legacy;
}

/** The JSON value `phax … --json` printed on stdout. */
function answerOf(out: string): unknown {
  return JSON.parse(out) as unknown;
}

const SHAPES: readonly Shape[] = ["0.33.0", "0.26.0", "0.17.0", "pre-schema"];

describe("the commands that only read show a legacy run", { timeout: 120_000 }, () => {
  for (const shape of SHAPES) {
    // ac-legacy-read
    it(`reads a run-status.json in the ${shape} shape and changes no file`, async () => {
      const written = writeShape(shape);
      expect(written["security"]).toBeUndefined();
      expect(written["providerPriority"]).toBeUndefined();
      const before = run.snapshot();

      const ls = await run.call(["ls"]);
      expect(ls.code, ls.err).toBe(0);
      expect(ls.out).toContain(run.shortName);
      expect(ls.out).toContain("rate_limited");

      const lsJson = await run.call(["ls", "--json"]);
      expect(lsJson.code, lsJson.err).toBe(0);
      expect(JSON.stringify(answerOf(lsJson.out))).toContain('"rate_limited"');
      expect(JSON.stringify(answerOf(lsJson.out))).toContain(`"${run.shortName}"`);

      const info = await run.call(["session-info", run.runRef, "--json"]);
      expect(info.code, info.err).toBe(0);
      const answer = JSON.stringify(answerOf(info.out));
      expect(answer).toContain('"rate_limited"');
      expect(answer).toContain("phase-03");

      const path = await run.call(["path", run.runRef]);
      expect(path.code, path.err).toBe(0);
      expect(path.out.trim()).not.toBe("");

      expect(run.snapshot()).toEqual(before);
      expect(run.lockFiles()).toEqual([]);
      expect(providerSessions).toEqual([]);
    });
  }
});

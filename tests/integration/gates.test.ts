import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Result, Layer } from "effect";
import { afterAll, describe, expect, it } from "vitest";
import {
  ACCEPTANCE_PROVIDER_TIMEOUT_MS,
  runGates,
  serializeGateRequest,
  serializeAcceptanceRequest,
} from "../../src/app/gates.js";
import { makeGateRequest } from "../../src/domain/gate/gateRequest.js";
import { makeAcceptanceRequest } from "../../src/domain/gate/acceptanceRequest.js";
import { FileSystem } from "../../src/ports/fs.js";
import { selectGateSteps } from "../../src/domain/gate/selectSteps.js";
import { GateFailedError, GateStepRefusedError } from "../../src/domain/errors.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeShellLayer } from "../../src/infra/shell.js";
import type { GateStep } from "../../src/schemas/phaxConfig.js";
import type { Surface } from "../../src/schemas/surface.js";
import type { GateAttribution } from "../../src/schemas/gateAttribution.js";
import { currentSchemaUrl, readGateAttributionFile } from "../../src/schemas/persisted.js";
import { CURRENT_STAMPS, PHAX_RELEASE } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { SCRIPT_BOUND_MS, boundedSpawn } from "../helpers/boundedSpawn.js";

/** A time phax measured: phase-02 pins it under a fixed clock. */
const MEASURED_TIME = {
  kind: "measured",
  startedAt: expect.any(String),
  durationMs: expect.any(Number),
};
const NOT_RUN_TIME = { kind: "not-run" };

/** A parsed document with every `time` key dropped, at any depth. */
function withoutTimes(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutTimes);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== "time")
      .map(([key, entry]) => [key, withoutTimes(entry)]),
  );
}

const cwd = "/fake/worktrees/my-run/phase-01";
const logPath = "/fake/runs/my-run/phase-01/checks-attempt-01.log";
const attributionPath = "/fake/runs/my-run/phase-01/gate-attribution.json";
const phaseId = "phase-01";
// A made-up gate request; only declaring steps ever see it.
const gateRequest = serializeGateRequest(
  makeGateRequest({
    phaseId,
    base: "0123456789abcdef0123456789abcdef01234567",
    terminal: false,
    phases: [
      { id: "phase-01", plannedFilesToCreate: ["src/greet.ts"], plannedFilesToEdit: [] },
      { id: "phase-02", plannedFilesToCreate: [], plannedFilesToEdit: ["src/greet.ts"] },
    ],
  }),
);

function steps(...commands: string[]): GateStep[] {
  return commands.map((command) => ({
    command,
    surface: "local",
    firing: "every-phase",
    output: "log",
  }));
}

function stepWithSurface(command: string, surface: Surface): GateStep {
  return { command, surface, firing: "every-phase", output: "log" };
}

/** A checked report stamped gate-report at `release`. */
function stamped(findings: ReadonlyArray<object>, release: string): string {
  return JSON.stringify({
    $schema: schemaUrl("gate-report", release),
    outcome: "checked",
    findings,
    review: [],
  });
}

/** A checked report at the current stamp. */
function report(findings: ReadonlyArray<object>): string {
  return JSON.stringify({
    $schema: currentSchemaUrl("gate-report"),
    outcome: "checked",
    findings,
    review: [],
  });
}

describe("runGates", () => {
  it("succeeds when all commands exit 0", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    fakeShell.impl.setDefaultResponse({ exitCode: 0, stdout: "ok", stderr: "" });

    const outcome = await Effect.runPromise(
      runGates({
        steps: steps("pnpm test", "pnpm lint"),
        cwd,
        attemptLogPath: logPath,
        gateRequest,
      }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer))),
    );

    expect(outcome.attemptLogPath).toBe(logPath);
    expect(fakeShell.impl.calls).toHaveLength(2);
    expect(fakeShell.impl.calls[0]?.command).toEqual(["pnpm", "test"]);
    expect(fakeShell.impl.calls[1]?.command).toEqual(["pnpm", "lint"]);
  });

  it("writes a log file on success", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    fakeShell.impl.setDefaultResponse({ exitCode: 0, stdout: "all good", stderr: "" });

    await Effect.runPromise(
      runGates({
        steps: steps("pnpm test"),
        cwd,
        attemptLogPath: logPath,
        gateRequest,
      }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer))),
    );

    const log = fakeFs.impl.getFile(logPath);
    expect(log).toBeDefined();
    expect(log).toContain("$ pnpm test");
    expect(log).toContain("exit 0");
  });

  it("fails with GateFailedError when a command exits non-zero", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("pnpm test", {
      exitCode: 1,
      stdout: "",
      stderr: "Test failures found",
    });

    const result = await Effect.runPromise(
      Effect.result(
        runGates({
          steps: steps("pnpm test"),
          cwd,
          attemptLogPath: logPath,
          gateRequest,
        }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer))),
      ),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(GateFailedError);
      const err = result.failure as GateFailedError;
      expect(err.exitCode).toBe(1);
      expect(err.command).toBe("pnpm test");
      expect(err.logPath).toBe(logPath);
    }
  });

  it("writes a log file on failure", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    fakeShell.impl.setDefaultResponse({ exitCode: 2, stdout: "", stderr: "error output" });

    await Effect.runPromise(
      Effect.ignore(
        runGates({
          steps: steps("pnpm test"),
          cwd,
          attemptLogPath: logPath,
          gateRequest,
        }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer))),
      ),
    );

    const log = fakeFs.impl.getFile(logPath);
    expect(log).toBeDefined();
    expect(log).toContain("exit 2");
    expect(log).toContain("error output");
  });

  it("stops at the first failing command and does not run subsequent ones", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("pnpm test", { exitCode: 1, stdout: "", stderr: "fail" });
    fakeShell.impl.setResponse("pnpm lint", { exitCode: 0, stdout: "ok", stderr: "" });

    await Effect.runPromise(
      Effect.ignore(
        runGates({
          steps: steps("pnpm test", "pnpm lint"),
          cwd,
          attemptLogPath: logPath,
          gateRequest,
        }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer))),
      ),
    );

    expect(fakeShell.impl.calls).toHaveLength(1);
    expect(fakeShell.impl.calls[0]?.command).toEqual(["pnpm", "test"]);
  });

  it("uses cwd for all shell commands", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    fakeShell.impl.setDefaultResponse({ exitCode: 0, stdout: "", stderr: "" });

    await Effect.runPromise(
      runGates({
        steps: steps("pnpm test"),
        cwd,
        attemptLogPath: logPath,
        gateRequest,
      }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer))),
    );

    expect(fakeShell.impl.calls[0]?.cwd).toBe(cwd);
  });

  it("includes stdout and stderr in the log", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    fakeShell.impl.setDefaultResponse({
      exitCode: 0,
      stdout: "stdout-output",
      stderr: "stderr-output",
    });

    await Effect.runPromise(
      runGates({
        steps: steps("pnpm test"),
        cwd,
        attemptLogPath: logPath,
        gateRequest,
      }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer))),
    );

    const log = fakeFs.impl.getFile(logPath);
    expect(log).toContain("stdout-output");
    expect(log).toContain("stderr-output");
  });

  describe("attribution", () => {
    it("does not write an attribution record when attributionPath/phaseId are omitted", async () => {
      const fakeFs = makeFakeFileSystem();
      const fakeShell = makeFakeShell();
      fakeShell.impl.setDefaultResponse({ exitCode: 0, stdout: "", stderr: "" });

      await Effect.runPromise(
        runGates({
          steps: steps("pnpm test"),
          cwd,
          attemptLogPath: logPath,
          gateRequest,
        }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer))),
      );

      expect(fakeFs.impl.getFile(attributionPath)).toBeUndefined();
    });

    it("records every run step as pass with its surface when the profile passes", async () => {
      const fakeFs = makeFakeFileSystem();
      const fakeShell = makeFakeShell();
      fakeShell.impl.setDefaultResponse({ exitCode: 0, stdout: "", stderr: "" });

      await Effect.runPromise(
        runGates({
          steps: [
            stepWithSurface("pnpm test", "local"),
            stepWithSurface("pnpm audit:architecture", "structural"),
          ],
          cwd,
          attemptLogPath: logPath,
          gateRequest,
          attributionPath,
          phaseId,
        }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer))),
      );

      const raw = fakeFs.impl.getFile(attributionPath);
      expect(raw).toBeDefined();
      const record = JSON.parse(raw!) as GateAttribution;
      expect(Object.keys(record)[0]).toBe("$schema");
      expect(record).toHaveProperty("$schema", currentSchemaUrl("gate-attribution"));
      expect(record).not.toHaveProperty("version");
      expect(record.phase).toBe(phaseId);
      expect(record.steps).toEqual([
        { command: "pnpm test", surface: "local", result: "pass", time: MEASURED_TIME },
        {
          command: "pnpm audit:architecture",
          surface: "structural",
          result: "pass",
          time: MEASURED_TIME,
        },
      ]);
    });

    it("records pass for steps before the failure and fail for the failing step, omitting steps after it", async () => {
      const fakeFs = makeFakeFileSystem();
      const fakeShell = makeFakeShell();
      fakeShell.impl.setResponse("pnpm test", { exitCode: 0, stdout: "", stderr: "" });
      fakeShell.impl.setResponse("pnpm lint", { exitCode: 1, stdout: "", stderr: "lint error" });
      fakeShell.impl.setResponse("pnpm build", { exitCode: 0, stdout: "", stderr: "" });

      await Effect.runPromise(
        Effect.ignore(
          runGates({
            steps: [
              stepWithSurface("pnpm test", "local"),
              stepWithSurface("pnpm lint", "local"),
              stepWithSurface("pnpm build", "product"),
            ],
            cwd,
            attemptLogPath: logPath,
            gateRequest,
            attributionPath,
            phaseId,
          }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer))),
        ),
      );

      const raw = fakeFs.impl.getFile(attributionPath);
      expect(raw).toBeDefined();
      const record = JSON.parse(raw!) as GateAttribution;
      expect(record.phase).toBe(phaseId);
      expect(record.steps).toEqual([
        { command: "pnpm test", surface: "local", result: "pass", time: MEASURED_TIME },
        { command: "pnpm lint", surface: "local", result: "fail", time: MEASURED_TIME },
      ]);
    });
  });

  describe("the step record", () => {
    const stepRecordPath = "/fake/runs/my-run/phase-01/checks-attempt-01.attribution.json";
    const lint: GateStep = stepWithSurface("node scripts/lint.mjs", "local");
    const audit: GateStep = {
      command: "node scripts/audit.mjs",
      surface: "structural",
      firing: "every-phase",
      output: "gate-report",
    };
    const auditLog: GateStep = { ...audit, output: "log" };

    async function attemptEndingOn(
      second: GateStep,
      response: { exitCode: number; stdout: string; stderr: string },
    ) {
      const fakeFs = makeFakeFileSystem();
      const fakeShell = makeFakeShell();
      fakeShell.impl.setResponse("node scripts/lint.mjs", { exitCode: 0, stdout: "", stderr: "" });
      fakeShell.impl.setResponse("node scripts/audit.mjs", response);
      await Effect.runPromise(
        Effect.ignore(
          runGates({
            steps: [lint, second],
            cwd,
            attemptLogPath: logPath,
            gateRequest,
            attributionPath,
            phaseId,
          }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer))),
        ),
      );
      const raw = fakeFs.impl.getFile(stepRecordPath);
      expect(raw).toBeDefined();
      // The same gate-attribution document as the per-phase file.
      expect(raw).toBe(fakeFs.impl.getFile(attributionPath));
      const decoded = readGateAttributionFile(stepRecordPath, JSON.parse(raw!) as unknown);
      if (Result.isFailure(decoded)) throw new Error("the step record does not decode");
      expect(decoded.success.phase).toBe(phaseId);
      return decoded.success.steps.map((step) => [step.command, step.result]);
    }

    it("lists the steps of an attempt that passes", async () => {
      expect(await attemptEndingOn(auditLog, { exitCode: 0, stdout: "", stderr: "" })).toEqual([
        ["node scripts/lint.mjs", "pass"],
        ["node scripts/audit.mjs", "pass"],
      ]);
    });

    it("lists the steps of an attempt that fails", async () => {
      expect(await attemptEndingOn(auditLog, { exitCode: 1, stdout: "", stderr: "x" })).toEqual([
        ["node scripts/lint.mjs", "pass"],
        ["node scripts/audit.mjs", "fail"],
      ]);
    });

    it("lists the steps of an attempt a step refused", async () => {
      const refused = JSON.stringify({
        $schema: currentSchemaUrl("gate-report"),
        outcome: "refused",
        reason: "no base",
        remedy: "fetch the base",
      });
      expect(await attemptEndingOn(audit, { exitCode: 0, stdout: refused, stderr: "" })).toEqual([
        ["node scripts/lint.mjs", "pass"],
        ["node scripts/audit.mjs", "refused"],
      ]);
    });

    it("lists the steps of an attempt stopped by a broken step", async () => {
      expect(
        await attemptEndingOn(audit, { exitCode: 1, stdout: "not json", stderr: "crashed" }),
      ).toEqual([
        ["node scripts/lint.mjs", "pass"],
        ["node scripts/audit.mjs", "fail"],
      ]);
    });

    it.each([
      ["passes", auditLog, { exitCode: 0, stdout: "", stderr: "" }],
      ["fails", auditLog, { exitCode: 1, stdout: "", stderr: "x" }],
      ["is stopped by a broken step", audit, { exitCode: 1, stdout: "not json", stderr: "" }],
    ] as const)(
      "writes a measured time on every step and the attempt of an attempt that %s, in both files alike",
      async (_label, second, response) => {
        const fakeFs = makeFakeFileSystem();
        const fakeShell = makeFakeShell();
        fakeShell.impl.setResponse("node scripts/lint.mjs", {
          exitCode: 0,
          stdout: "",
          stderr: "",
        });
        fakeShell.impl.setResponse("node scripts/audit.mjs", response);
        await Effect.runPromise(
          Effect.ignore(
            runGates({
              steps: [lint, second],
              cwd,
              attemptLogPath: logPath,
              gateRequest,
              attributionPath,
              phaseId,
            }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer))),
          ),
        );
        const read = (path: string) => {
          const decoded = readGateAttributionFile(path, JSON.parse(fakeFs.impl.getFile(path)!));
          if (Result.isFailure(decoded)) throw new Error(`${path} does not decode`);
          return decoded.success;
        };
        const stepRecord = read(stepRecordPath);
        expect(read(attributionPath)).toEqual(stepRecord);
        expect(stepRecord.time).toEqual(MEASURED_TIME);
        expect(stepRecord.steps).toHaveLength(2);
        for (const step of stepRecord.steps) expect(step.time).toEqual(MEASURED_TIME);
        expect(stepRecord.protectedPaths).toBeNull();
      },
    );

    it("is not written without a phase id", async () => {
      const fakeFs = makeFakeFileSystem();
      const fakeShell = makeFakeShell();
      await Effect.runPromise(
        runGates({ steps: [lint], cwd, attemptLogPath: logPath, gateRequest }).pipe(
          Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer)),
        ),
      );
      expect(fakeFs.impl.getFile(stepRecordPath)).toBeUndefined();
    });
  });

  describe("the versioned report", () => {
    const reportUrl = currentSchemaUrl("gate-report");
    const cycle = {
      id: "no-cycles src/example/a.ts",
      rule: "no module imports itself through another",
      location: { file: "src/example/a.ts", lines: [2, 2] },
      message: "a imports b, which imports a",
      related: [],
      guide: null,
    } as const;

    async function gate(stdout: string, exitCode = 0) {
      const fakeFs = makeFakeFileSystem();
      const fakeShell = makeFakeShell();
      fakeShell.impl.setResponse("node ./audit.mjs", { exitCode, stdout, stderr: "" });
      const result = await Effect.runPromise(
        Effect.result(
          runGates({
            steps: [reportStep("node ./audit.mjs")],
            cwd,
            attemptLogPath: logPath,
            gateRequest,
            attributionPath,
            phaseId,
          }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer))),
        ),
      );
      const attribution = JSON.parse(fakeFs.impl.getFile(attributionPath)!) as GateAttribution;
      return {
        result,
        error: Result.isFailure(result) ? (result.failure as GateFailedError) : undefined,
        log: fakeFs.impl.getFile(logPath)!,
        saved: savedReports(fakeFs),
        results: attribution.steps.map((step) => step.result),
      };
    }

    it("refuses a document without $schema, naming the URL phax reads", async () => {
      const { error, log, saved, results } = await gate(
        JSON.stringify({ outcome: "checked", findings: [cycle], review: [] }),
        1,
      );
      const refusal = `a gate-report document carries $schema; this phax reads ${reportUrl}`;
      expect(error?.message).toBe(`gate step \`node ./audit.mjs\`: ${refusal}`);
      expect(error?.reportFindings).toBeNull();
      expect(log).toContain(`provider error: ${refusal}`);
      expect(saved).toEqual([]);
      expect(results).toEqual(["fail"]);
    });

    it("refuses a newer release by name and lists none of its findings", async () => {
      const { error, log, saved, results } = await gate(stamped([cycle], "99.0.0"), 1);
      const refusal = `gate-report 99.0.0 is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it; this phax reads ${reportUrl}`;
      expect(error?.message).toBe(`gate step \`node ./audit.mjs\`: ${refusal}`);
      expect(error?.reportFindings).toBeNull();
      expect(log).toContain(`provider error: ${refusal}`);
      expect(saved).toEqual([]);
      expect(results).toEqual(["fail"]);
    });

    it("refuses an older shape, naming the URL phax reads, and lists none of its findings", async () => {
      // A made-up stamp below the current one.
      const { error, log, saved, results } = await gate(stamped([cycle], "0.20.0"), 1);
      const refusal = `gate-report 0.20.0 is an older shape — this phax reads ${reportUrl}`;
      expect(error?.message).toBe(`gate step \`node ./audit.mjs\`: ${refusal}`);
      expect(error?.reportFindings).toBeNull();
      expect(log).toContain(`provider error: ${refusal}`);
      expect(saved).toEqual([]);
      expect(results).toEqual(["fail"]);
    });

    it("names the saved report in the log, in place of its text", async () => {
      const print = stamped([cycle], CURRENT_STAMPS["gate-report"]);
      const { error, log, saved } = await gate(print, 1);
      expect(error?.reportFindings).toEqual({ step: 1, findings: [cycle] });
      expect(log.split("\n")).toContain("report: checks-attempt-01.report-01.json");
      expect(log).not.toContain(print);
      expect(saved).toHaveLength(1);
    });
  });

  describe("verdict", () => {
    const wiring = {
      id: "wire-adapters src/core/x.ts",
      rule: "every adapter is wired",
      location: { file: "src/core/x.ts", lines: null },
      message: "the adapter is not wired",
      related: [],
      guide: null,
    } as const;

    const noConsole = {
      id: "no-console src/index.ts",
      rule: "no console call ships",
      location: { file: "src/index.ts", lines: [3, 3] },
      message: "no console",
      related: [],
      guide: null,
    } as const;

    const auditStep: GateStep = reportStep("node ./audit.mjs");

    function run(opts: {
      readonly steps: readonly GateStep[];
      readonly setup: (shell: ReturnType<typeof makeFakeShell>) => void;
      readonly fakeFs?: ReturnType<typeof makeFakeFileSystem>;
      readonly attemptLogPath?: string;
    }) {
      const fakeFs = opts.fakeFs ?? makeFakeFileSystem();
      const fakeShell = makeFakeShell();
      opts.setup(fakeShell);
      const effect = runGates({
        steps: opts.steps,
        cwd,
        attemptLogPath: opts.attemptLogPath ?? logPath,
        gateRequest,
        attributionPath,
        phaseId,
      }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer)));
      return { fakeFs, fakeShell, effect };
    }

    it("gives the same verdict, file and failure on a terminal and a non-terminal phase", async () => {
      const reportPath = "/fake/runs/my-run/phase-01/checks-attempt-01.report-01.json";
      const outcomes = await Promise.all(
        [false, true].map(async (isTerminal) => {
          const { fakeFs, effect } = run({
            steps: selectGateSteps([auditStep], isTerminal),
            setup: (shell) => {
              shell.impl.setResponse("node ./audit.mjs", {
                exitCode: 1,
                stdout: report([wiring, noConsole]),
                stderr: "",
              });
            },
          });
          const result = await Effect.runPromise(Effect.result(effect));
          if (Result.isSuccess(result)) throw new Error("the gate passed");
          const err = result.failure as GateFailedError;
          return {
            message: err.message,
            command: err.command,
            exitCode: err.exitCode,
            reportFindings: err.reportFindings,
            saved: fakeFs.impl.getFile(reportPath),
            // The attribution without its times: the two phases ran at different instants.
            attribution: withoutTimes(JSON.parse(fakeFs.impl.getFile(attributionPath)!)),
          };
        }),
      );

      expect(outcomes[0]?.reportFindings).toEqual({ step: 1, findings: [wiring, noConsole] });
      expect(outcomes[0]?.message).toBe("gate command `node ./audit.mjs` failed with 2 findings");
      expect(outcomes[0]?.saved).toBe(report([wiring, noConsole]));
      expect(outcomes[1]).toEqual(outcomes[0]);
    });

    it("starts only the selected steps and logs only their entries", async () => {
      const { fakeFs, fakeShell, effect } = run({
        steps: selectGateSteps(
          [
            { command: "pnpm test", surface: "local", firing: "every-phase", output: "log" },
            auditStep,
          ],
          false,
        ),
        setup: (shell) => {
          shell.impl.setResponse("pnpm test", { exitCode: 0, stdout: "ok", stderr: "" });
          shell.impl.setResponse("node ./audit.mjs", {
            exitCode: 0,
            stdout: report([]),
            stderr: "",
          });
        },
      });

      await Effect.runPromise(effect);

      expect(fakeShell.impl.calls.map((call) => call.command)).toEqual([
        ["pnpm", "test"],
        ["node", "./audit.mjs"],
      ]);
      const log = fakeFs.impl.getFile(logPath)!.split("\n");
      expect(log.filter((line) => line.startsWith("$ "))).toEqual([
        "$ pnpm test",
        "$ node ./audit.mjs",
      ]);
      expect(log.some((line) => line.startsWith("stdin:"))).toBe(false);
    });

    it("records only pass or fail and writes only report files beside the log", async () => {
      const fakeFs = makeFakeFileSystem();
      const answers = [[wiring], [noConsole, wiring], []];
      const results: string[] = [];
      for (const [index, answer] of answers.entries()) {
        const attemptLogPath = `/fake/runs/my-run/phase-01/checks-attempt-0${index + 1}.log`;
        const { effect } = run({
          fakeFs,
          attemptLogPath,
          steps: [auditStep],
          setup: (shell) => {
            shell.impl.setResponse("node ./audit.mjs", {
              exitCode: 0,
              stdout: report(answer),
              stderr: "",
            });
          },
        });
        await Effect.runPromise(Effect.result(effect));
        const record = JSON.parse(fakeFs.impl.getFile(attributionPath)!) as GateAttribution;
        results.push(...record.steps.map((step) => step.result));
      }

      expect(results).toEqual(["fail", "fail", "pass"]);
      expect(
        [...fakeFs.impl.files.keys()].filter((path) => path.endsWith(".json")).toSorted(),
      ).toEqual([
        "/fake/runs/my-run/phase-01/checks-attempt-01.attribution.json",
        "/fake/runs/my-run/phase-01/checks-attempt-01.report-01.json",
        "/fake/runs/my-run/phase-01/checks-attempt-02.attribution.json",
        "/fake/runs/my-run/phase-01/checks-attempt-02.report-01.json",
        "/fake/runs/my-run/phase-01/checks-attempt-03.attribution.json",
        "/fake/runs/my-run/phase-01/checks-attempt-03.report-01.json",
        attributionPath,
      ]);
    });

    it("keeps the profile order, the stop at the first failure, terminal firing and attribution", async () => {
      const profile: readonly GateStep[] = [
        { command: "pnpm lint", surface: "local", firing: "every-phase", output: "log" },
        auditStep,
        { command: "pnpm test", surface: "local", firing: "every-phase", output: "log" },
        { command: "pnpm build", surface: "product", firing: "terminal", output: "log" },
      ];
      expect(selectGateSteps(profile, false).map((step) => step.command)).toEqual([
        "pnpm lint",
        "node ./audit.mjs",
        "pnpm test",
      ]);
      expect(selectGateSteps(profile, true).map((step) => step.command)).toEqual([
        "pnpm lint",
        "node ./audit.mjs",
        "pnpm test",
        "pnpm build",
      ]);

      const { fakeFs, fakeShell, effect } = run({
        steps: selectGateSteps(profile, true),
        setup: (shell) => {
          shell.impl.setDefaultResponse({ exitCode: 0, stdout: "", stderr: "" });
          shell.impl.setResponse("node ./audit.mjs", {
            exitCode: 0,
            stdout: report([wiring]),
            stderr: "",
          });
        },
      });

      const result = await Effect.runPromise(Effect.result(effect));

      expect(Result.isFailure(result)).toBe(true);
      expect(fakeShell.impl.calls.map((call) => call.command.join(" "))).toEqual([
        "pnpm lint",
        "node ./audit.mjs",
      ]);
      const record = JSON.parse(fakeFs.impl.getFile(attributionPath)!) as GateAttribution;
      expect(record.steps).toEqual([
        { command: "pnpm lint", surface: "local", result: "pass", time: MEASURED_TIME },
        { command: "node ./audit.mjs", surface: "structural", result: "fail", time: MEASURED_TIME },
      ]);
    });
  });
});

function plainStep(command: string, extra: Partial<GateStep> = {}): GateStep {
  return { command, surface: "structural", firing: "every-phase", output: "log", ...extra };
}

function declaring(command: string, extra: Partial<GateStep> = {}): GateStep {
  return plainStep(command, { input: "gate-request", ...extra });
}

/** The log line right after `line`, or undefined when `line` is absent. */
function lineAfter(lines: readonly string[], line: string): string | undefined {
  const index = lines.indexOf(line);
  return index === -1 ? undefined : lines[index + 1];
}

/** A temp dir holding the made-up scripts, and the attempt's paths in it. */
interface Workspace {
  readonly dir: string;
  readonly logPath: string;
  readonly requestPath: string;
  readonly attributionPath: string;
}

function runReal(ws: Workspace, gateSteps: readonly GateStep[], request: string = gateRequest) {
  return Effect.runPromise(
    Effect.result(
      runGates({
        steps: gateSteps,
        cwd: ws.dir,
        attemptLogPath: ws.logPath,
        attributionPath: ws.attributionPath,
        phaseId,
        gateRequest: request,
      }).pipe(Effect.provide(Layer.mergeAll(NodeFileSystemLayer, NodeShellLayer))),
    ),
  );
}

function readLogLines(ws: Workspace): string[] {
  return readFileSync(ws.logPath, "utf8").split("\n");
}

/** What the made-up oracles provider recorded: its stdin and cwd, or undefined when it never ran. */
function seen(ws: Workspace): { stdin: string; cwd: string } | undefined {
  const path = join(ws.dir, "oracle-seen.json");
  return existsSync(path)
    ? (JSON.parse(readFileSync(path, "utf8")) as { stdin: string; cwd: string })
    : undefined;
}

function readAttribution(ws: Workspace): GateAttribution {
  return JSON.parse(readFileSync(ws.attributionPath, "utf8")) as GateAttribution;
}

// The request on stdin, through the real Node shell so the pipe behaviour is
// exercised. Every script and request is made up and lives in a temp dir.
describe("runGates with a declaring step (Node shell)", () => {
  const finding = {
    id: "no-node-io src/io.ts",
    rule: "a module under src/ does no node: I/O",
    location: { file: "src/io.ts", lines: null },
    message: "src/io.ts imports node:fs",
    related: [],
    guide: null,
  };
  const scripts: Readonly<Record<string, string>> = {
    // Copies stdin to the file named by its argument, then summarises it.
    "echo.mjs": [
      'import { writeFileSync } from "node:fs";',
      'let input = "";',
      "for await (const chunk of process.stdin) input += chunk;",
      'writeFileSync(process.argv[2] ?? "stdin-copy.json", input);',
      "const request = JSON.parse(input);",
      "console.log(`phase=${request.phase} base=${request.base} terminal=${request.terminal} bytes=${Buffer.byteLength(input)}`);",
    ].join("\n"),
    // Counts the bytes it reads on stdin.
    "count.mjs": [
      "let bytes = 0;",
      "for await (const chunk of process.stdin) bytes += chunk.length;",
      "console.log(`bytes=${bytes}`);",
    ].join("\n"),
    // Exits with its argument at once, never reading stdin.
    "exit.mjs": "process.exit(Number(process.argv[2] ?? 0));",
    // Reads stdin to end of file, then prints a gate report with one finding.
    "report.mjs": [
      "for await (const _ of process.stdin);",
      `console.log(${JSON.stringify(
        JSON.stringify({
          $schema: currentSchemaUrl("gate-report"),
          outcome: "checked",
          findings: [finding],
          review: [],
        }),
      )});`,
    ].join("\n"),
  };

  const tempDirs: string[] = [];
  afterAll(() => {
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
  });

  function workspace(): Workspace {
    const dir = mkdtempSync(join(tmpdir(), "phax-gate-request-"));
    tempDirs.push(dir);
    for (const [name, content] of Object.entries(scripts)) {
      writeFileSync(join(dir, name), content);
    }
    const phaseFolder = join(dir, "phase-01");
    mkdirSync(phaseFolder);
    return {
      dir,
      logPath: join(phaseFolder, "checks-attempt-01.log"),
      requestPath: join(phaseFolder, "checks-attempt-01.request.json"),
      attributionPath: join(phaseFolder, "gate-attribution.json"),
    };
  }

  it("saves exactly the bytes a declaring step reads to end of file", async () => {
    const ws = workspace();

    const result = await runReal(ws, [declaring("node ./echo.mjs copy.json")]);

    expect(Result.isSuccess(result)).toBe(true);
    const saved = readFileSync(ws.requestPath);
    expect(readFileSync(join(ws.dir, "copy.json")).equals(saved)).toBe(true);
    expect(saved.toString("utf8")).toBe(gateRequest);
  });

  it("writes the same bytes to every declaring step of the attempt", async () => {
    const ws = workspace();

    await runReal(ws, [declaring("node ./echo.mjs a.json"), declaring("node ./echo.mjs b.json")]);

    const saved = readFileSync(ws.requestPath);
    expect(readFileSync(join(ws.dir, "a.json")).equals(saved)).toBe(true);
    expect(readFileSync(join(ws.dir, "b.json")).equals(saved)).toBe(true);
    expect(readLogLines(ws).filter((line) => line.startsWith("stdin:"))).toEqual([
      "stdin: checks-attempt-01.request.json",
      "stdin: checks-attempt-01.request.json",
    ]);
  });

  it("leaves a non-declaring step's stdin unconnected: no bytes, no line, no file", async () => {
    const ws = workspace();

    const result = await runReal(ws, [plainStep("node ./count.mjs")]);

    expect(Result.isSuccess(result)).toBe(true);
    const lines = readLogLines(ws);
    expect(lineAfter(lines, "$ node ./count.mjs")).toBe("bytes=0");
    expect(lines.some((line) => line.startsWith("stdin:"))).toBe(false);
    expect(existsSync(ws.requestPath)).toBe(false);
  });

  it("writes no request when a non-declaring step fails before the declaring one", async () => {
    const ws = workspace();

    const result = await runReal(ws, [
      plainStep("node ./exit.mjs 1"),
      declaring("node ./echo.mjs"),
    ]);

    expect(Result.isFailure(result)).toBe(true);
    expect(existsSync(ws.requestPath)).toBe(false);
    expect(readLogLines(ws).some((line) => line.startsWith("stdin:"))).toBe(false);
  });

  it("logs the stdin line directly after the declaring step's $ line only", async () => {
    const ws = workspace();
    writeFileSync(join(ws.dir, "audit.mjs"), scripts["echo.mjs"]!);

    await runReal(ws, [plainStep("node ./count.mjs"), declaring("node ./audit.mjs")]);

    const lines = readLogLines(ws);
    expect(lineAfter(lines, "$ node ./audit.mjs")).toBe("stdin: checks-attempt-01.request.json");
    expect(lineAfter(lines, "$ node ./count.mjs")).toBe("bytes=0");
  });

  it("keeps the exit-code verdict for a declaring log step", async () => {
    for (const [code, verdict] of [
      [0, "pass"],
      [1, "fail"],
    ] as const) {
      const ws = workspace();
      await runReal(ws, [declaring(`node ./exit.mjs ${code}`)]);
      expect(readAttribution(ws).steps.map((s) => s.result)).toEqual([verdict]);
    }
  });

  it("fails a declaring report step that reports one finding", async () => {
    const ws = workspace();

    const result = await runReal(ws, [declaring("node ./report.mjs", { output: "gate-report" })]);

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect((result.failure as GateFailedError).reportFindings).toEqual({
        step: 1,
        findings: [finding],
      });
    }
    expect(readAttribution(ws).steps.map((s) => s.result)).toEqual(["fail"]);
  });

  it("passes a declaring step that exits at once without reading a request over 128 KiB", async () => {
    const ws = workspace();
    const large = serializeGateRequest(
      makeGateRequest({
        phaseId,
        base: "0123456789abcdef0123456789abcdef01234567",
        terminal: false,
        phases: [
          {
            id: "phase-01",
            plannedFilesToCreate: Array.from(
              { length: 5000 },
              (_, i) => `src/generated/module-${String(i).padStart(4, "0")}.ts`,
            ),
            plannedFilesToEdit: [],
          },
        ],
      }),
    );
    expect(Buffer.byteLength(large)).toBeGreaterThan(128 * 1024);

    const result = await runReal(ws, [declaring("node ./exit.mjs 0")], large);

    expect(Result.isSuccess(result)).toBe(true);
    expect(readFileSync(ws.requestPath, "utf8")).toBe(large);
  });

  it("replays the step's gate-time output from the saved request", async () => {
    const ws = workspace();
    await runReal(ws, [declaring("node ./echo.mjs")]);
    const gateTime = lineAfter(readLogLines(ws), "stdin: checks-attempt-01.request.json");

    // node echo.mjs < phase-01/checks-attempt-01.request.json
    const replay = boundedSpawn(process.execPath, ["echo.mjs", "replay.json"], {
      boundMs: SCRIPT_BOUND_MS,
      cwd: ws.dir,
      input: readFileSync(ws.requestPath),
    });

    expect(replay.status).toBe(0);
    expect(gateTime).toMatch(/^phase=phase-01 base=[0-9a-f]{40} terminal=false bytes=\d+$/);
    expect(replay.stdout.trimEnd()).toBe(gateTime);
  });
});

/** A made-up script printing each byte part on its stream, 50 ms apart, so each lands in its own chunk. */
function splitWriter(parts: readonly { stream: "stdout" | "stderr"; bytes: Buffer }[]): string {
  const encoded = parts.map((part) => [part.stream, part.bytes.toString("base64")]);
  return [
    `const parts = ${JSON.stringify(encoded)};`,
    "let i = 0;",
    "const next = () => {",
    "  if (i === parts.length) return;",
    "  const [stream, b64] = parts[i++];",
    '  process[stream].write(Buffer.from(b64, "base64"));',
    "  setTimeout(next, 50);",
    "};",
    "next();",
  ].join("\n");
}

/** The names of the gate reports saved in the workspace's phase folder. */
function savedReportNames(ws: Workspace): string[] {
  return readdirSync(join(ws.dir, "phase-01")).filter((name) => /\.report-\d+\.json$/.test(name));
}

// Bytes reach phax as printed: each stream is decoded once, after the step ends.
describe("runGates over a step's split writes (Node shell)", () => {
  const tempDirs: string[] = [];
  afterAll(() => {
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
  });

  function workspace(script: string): Workspace {
    const dir = mkdtempSync(join(tmpdir(), "phax-gate-decode-"));
    tempDirs.push(dir);
    writeFileSync(join(dir, "print.mjs"), script);
    const phaseFolder = join(dir, "phase-01");
    mkdirSync(phaseFolder);
    return {
      dir,
      logPath: join(phaseFolder, "checks-attempt-01.log"),
      requestPath: join(phaseFolder, "checks-attempt-01.request.json"),
      attributionPath: join(phaseFolder, "gate-attribution.json"),
    };
  }

  it("saves a report whose character is split across two writes byte for byte", async () => {
    const finding = {
      id: "cafe-name src/café.ts",
      rule: "a module name is ASCII",
      location: { file: "src/café.ts", lines: null },
      message: "src/café.ts has a non-ASCII name",
      related: [],
      guide: null,
    };
    const printed = Buffer.from(`${report([finding])}\n`, "utf8");
    const split = printed.indexOf(0xc3) + 1;
    const ws = workspace(
      splitWriter([
        { stream: "stdout", bytes: printed.subarray(0, split) },
        { stream: "stdout", bytes: printed.subarray(split) },
      ]),
    );

    const result = await runReal(ws, [reportStep("node ./print.mjs")]);

    expect(failure(result).reportFindings).toEqual({ step: 1, findings: [finding] });
    const saved = readFileSync(join(ws.dir, "phase-01", "checks-attempt-01.report-01.json"));
    expect(saved.equals(printed)).toBe(true);
  });

  it("logs a log step's character split across two writes on stdout and on stderr", async () => {
    const check = Buffer.from("✓", "utf8");
    const ws = workspace(
      splitWriter([
        { stream: "stdout", bytes: check.subarray(0, 1) },
        { stream: "stdout", bytes: check.subarray(1) },
        { stream: "stderr", bytes: check.subarray(0, 2) },
        { stream: "stderr", bytes: check.subarray(2) },
      ]),
    );

    const result = await runReal(ws, [plainStep("node ./print.mjs")]);

    expect(Result.isSuccess(result)).toBe(true);
    const log = readFileSync(ws.logPath, "utf8");
    expect(log.split("✓")).toHaveLength(3);
    expect(log).not.toContain("�");
  });

  it("fails a report step whose stdout is not UTF-8 as a broken step, saving no report", async () => {
    const ws = workspace(
      splitWriter([{ stream: "stdout", bytes: Buffer.from([0x7b, 0xff, 0xfe, 0x7d]) }]),
    );

    const result = await runReal(ws, [reportStep("node ./print.mjs")]);

    expect(failure(result).reportFindings).toBeNull();
    expect(readLogLines(ws)).toContain(
      `provider error: stdout is not valid UTF-8; this phax reads ${currentSchemaUrl("gate-report")}`,
    );
    expect(savedReportNames(ws)).toEqual([]);
    expect(readAttribution(ws).steps.map((s) => s.result)).toEqual(["fail"]);
  });
});

function reportStep(command: string): GateStep {
  return { command, surface: "structural", firing: "every-phase", output: "gate-report" };
}

/** The gate's failure; fails the test when the gate passed. */
function failure(result: Result.Result<unknown, unknown>): GateFailedError {
  if (Result.isSuccess(result)) throw new Error("expected the gate to fail");
  expect(result.failure).toBeInstanceOf(GateFailedError);
  return result.failure as GateFailedError;
}

/** The gate's refusal; fails the test when the gate did not refuse. */
function refusedWith(result: Result.Result<unknown, unknown>): GateStepRefusedError {
  if (Result.isSuccess(result)) throw new Error("expected the gate to refuse");
  expect(result.failure).toBeInstanceOf(GateStepRefusedError);
  return result.failure as GateStepRefusedError;
}

/** The paths of every gate report the fake filesystem holds. */
function savedReports(fakeFs: ReturnType<typeof makeFakeFileSystem>): string[] {
  return [...fakeFs.impl.files.keys()].filter((path) => /\.report-\d+\.json$/.test(path));
}

// A step that declares "output": "gate-report", on fakes. Every report is made
// up, after the spec's examples.
describe("runGates with a report step", () => {
  const reportUrl = currentSchemaUrl("gate-report");
  const reportPath = "/fake/runs/my-run/phase-01/checks-attempt-01.report-01.json";

  const greetFinding = {
    id: "no-node-import src/greet.ts node:fs",
    rule: "a module under src/ imports no node: module",
    location: { file: "src/greet.ts", lines: [1, 1] },
    message: "imports node:fs",
    related: [{ file: "src/cli.ts", lines: [3, 5], why: "the caller, where the read belongs" }],
    guide: { summary: "keep I/O in the module's caller", read: "guides/no-node-import.md" },
  };
  const farewellFinding = {
    id: "exports-function src/farewell.ts",
    rule: "a module under src/ exports its function",
    location: { file: "src/farewell.ts", lines: null },
    message: "no exported function",
    related: [],
    guide: null,
  };
  const reviewNote = {
    owner: "hw-maintainers",
    note: "whether 'Hello, <name>!' is the greeting the product wants",
  };

  function checked(findings: ReadonlyArray<object>, review: ReadonlyArray<object> = []): string {
    return JSON.stringify({ $schema: reportUrl, outcome: "checked", findings, review });
  }

  const refused = {
    $schema: reportUrl,
    outcome: "refused",
    reason: "the checks need hw-rules 2, and 1 is installed",
    remedy: "pnpm add -D hw-rules@2",
  };

  async function runWith(
    gateSteps: readonly GateStep[],
    responses: Readonly<Record<string, { exitCode: number; stdout: string }>>,
    fakeFs = makeFakeFileSystem(),
    attemptLogPath = logPath,
  ) {
    const fakeShell = makeFakeShell();
    for (const [command, response] of Object.entries(responses)) {
      fakeShell.impl.setResponse(command, { ...response, stderr: "" });
    }
    const result = await Effect.runPromise(
      Effect.result(
        runGates({
          steps: gateSteps,
          cwd,
          attemptLogPath,
          gateRequest,
          attributionPath,
          phaseId,
        }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer))),
      ),
    );
    const attribution = JSON.parse(fakeFs.impl.getFile(attributionPath)!) as GateAttribution;
    return { result, fakeFs, fakeShell, attribution };
  }

  describe("a finding fails the step, whatever the exit code", () => {
    for (const exitCode of [0, 1]) {
      it(`fails on exit ${exitCode}, carrying the findings in the report's order`, async () => {
        const { result, attribution } = await runWith([reportStep("node ./audit.mjs")], {
          "node ./audit.mjs": { exitCode, stdout: checked([greetFinding, farewellFinding]) },
        });

        const err = failure(result);
        expect(err.exitCode).toBe(exitCode);
        expect(err.reportFindings).toEqual({ step: 1, findings: [greetFinding, farewellFinding] });
        expect(attribution.steps).toEqual([
          {
            command: "node ./audit.mjs",
            surface: "structural",
            result: "fail",
            time: MEASURED_TIME,
          },
        ]);
      });
    }
  });

  it("passes an empty list on exit 0 and saves it byte for byte beside checks-attempt-01.log", async () => {
    const stdout = checked([], [reviewNote]);
    const { result, fakeFs, attribution } = await runWith([reportStep("node ./audit.mjs")], {
      "node ./audit.mjs": { exitCode: 0, stdout },
    });

    expect(Result.isSuccess(result)).toBe(true);
    expect(fakeFs.impl.getFile(reportPath)).toBe(stdout);
    expect(attribution.steps).toEqual([
      { command: "node ./audit.mjs", surface: "structural", result: "pass", time: MEASURED_TIME },
    ]);
  });

  it("keeps a passing report's review notes out of the log a later failing step's fix prompt pastes", async () => {
    const stdout = checked([], [reviewNote]);
    const { result, fakeFs } = await runWith(
      [reportStep("node ./audit.mjs"), stepWithSurface("pnpm test", "local")],
      {
        "node ./audit.mjs": { exitCode: 0, stdout },
        "pnpm test": { exitCode: 1, stdout: "1 test failed" },
      },
    );

    const err = failure(result);
    expect(err.command).toBe("pnpm test");
    expect(err.reportFindings).toBeNull();
    const log = fakeFs.impl.getFile(logPath)!;
    expect(log).toContain("report: checks-attempt-01.report-01.json");
    expect(log).toContain("1 test failed");
    expect(log).not.toContain(reviewNote.note);
    expect(log).not.toContain(reviewNote.owner);
    expect(fakeFs.impl.getFile(reportPath)).toBe(stdout);
  });

  it("treats an empty list with a non-zero exit as a broken step, and saves the report", async () => {
    const stdout = checked([]);
    const { result, fakeFs, attribution } = await runWith([reportStep("node ./audit.mjs")], {
      "node ./audit.mjs": { exitCode: 2, stdout },
    });

    const err = failure(result);
    expect(err.reportFindings).toBeNull();
    expect(err.exitCode).toBe(2);
    expect(err.logPath).toBe(logPath);
    expect(err.message).toBe("gate step `node ./audit.mjs` exited 2 with no finding");
    expect(fakeFs.impl.getFile(reportPath)).toBe(stdout);
    expect(attribution.steps).toEqual([
      { command: "node ./audit.mjs", surface: "structural", result: "fail", time: MEASURED_TIME },
    ]);
  });

  for (const [label, stdout] of [
    ["empty stdout", ""],
    ["stdout that is not JSON", "not json"],
  ] as const) {
    it(`treats ${label} as a broken step naming the gate-report URL, saving nothing`, async () => {
      const { result, fakeFs, attribution } = await runWith([reportStep("node ./audit.mjs")], {
        "node ./audit.mjs": { exitCode: 0, stdout },
      });

      const err = failure(result);
      expect(err.reportFindings).toBeNull();
      expect(err.message.startsWith("gate step `node ./audit.mjs`: ")).toBe(true);
      expect(err.message.endsWith(reportUrl)).toBe(true);
      expect(savedReports(fakeFs)).toEqual([]);
      expect(fakeFs.impl.getFile(logPath)).toContain("provider error: ");
      expect(attribution.steps).toEqual([
        { command: "node ./audit.mjs", surface: "structural", result: "fail", time: MEASURED_TIME },
      ]);
    });
  }

  it("refuses another format by name, naming the gate-report URL", async () => {
    const others = [
      // A retired format, refused by name all the same.
      [
        "gate-diagnostics",
        {
          $schema: "https://docs.phax.run/schemas/gate-diagnostics/0.20.0.json",
          diagnostics: [],
        },
      ],
      [
        "brief-report",
        {
          $schema: schemaUrl("brief-report", CURRENT_STAMPS["brief-report"]),
          rules: [],
          findings: [],
        },
      ],
    ] as const;
    for (const [format, document] of others) {
      const { result, fakeFs } = await runWith([reportStep("node ./audit.mjs")], {
        "node ./audit.mjs": { exitCode: 0, stdout: JSON.stringify(document) },
      });

      const err = failure(result);
      expect(err.message).toBe(
        `gate step \`node ./audit.mjs\`: ${format} is not read by this phax — it reads ${reportUrl}`,
      );
      expect(err.reportFindings).toBeNull();
      expect(savedReports(fakeFs)).toEqual([]);
    }
  });

  describe("a malformed report is a broken step", () => {
    const cases: ReadonlyArray<readonly [string, object, string]> = [
      [
        "a finding id used twice",
        {
          outcome: "checked",
          findings: [greetFinding, { ...farewellFinding, id: greetFinding.id }],
          review: [],
        },
        `finding id "${greetFinding.id}" is used twice`,
      ],
      [
        "lines out of order",
        {
          outcome: "checked",
          findings: [{ ...greetFinding, location: { file: "src/greet.ts", lines: [3, 1] } }],
          review: [],
        },
        "lines [3, 1] of src/greet.ts are out of order",
      ],
      [
        "related lines out of order",
        {
          outcome: "checked",
          findings: [
            {
              ...greetFinding,
              related: [{ file: "src/cli.ts", lines: [5, 3], why: "the caller" }],
            },
          ],
          review: [],
        },
        "lines [5, 3] of src/cli.ts are out of order",
      ],
      [
        "a top-level key the format does not name",
        { outcome: "checked", findings: [], review: [], debt: [] },
        "debt",
      ],
      [
        "a nested key the format does not name",
        {
          outcome: "checked",
          findings: [{ ...greetFinding, guide: { ...greetFinding.guide, kind: "how-to" } }],
          review: [],
        },
        "findings[0].guide.kind",
      ],
      [
        "a brief finding's due",
        { outcome: "checked", findings: [{ ...greetFinding, due: "this-phase" }], review: [] },
        "findings[0].due",
      ],
      ["a checked report without review", { outcome: "checked", findings: [] }, "review"],
      [
        "a refused report carrying findings",
        { outcome: "refused", reason: "r", remedy: "m", findings: [] },
        "findings",
      ],
      ["an unknown outcome", { outcome: "passed", findings: [], review: [] }, "outcome"],
    ];

    for (const [label, body, named] of cases) {
      it(`refuses ${label}, naming ${named}`, async () => {
        const { result, fakeFs, attribution } = await runWith([reportStep("node ./audit.mjs")], {
          "node ./audit.mjs": {
            exitCode: 0,
            stdout: JSON.stringify({ $schema: reportUrl, ...body }),
          },
        });

        const err = failure(result);
        expect(err.reportFindings).toBeNull();
        expect(err.message).toContain(named);
        expect(err.message.endsWith(reportUrl)).toBe(true);
        expect(savedReports(fakeFs)).toEqual([]);
        expect(attribution.steps[0]?.result).toBe("fail");
      });
    }
  });

  it("runs no step after a step its findings failed", async () => {
    const { result, fakeFs, fakeShell, attribution } = await runWith(
      [reportStep("node ./audit.mjs"), ...steps("pnpm test")],
      {
        "node ./audit.mjs": { exitCode: 0, stdout: checked([farewellFinding]) },
        "pnpm test": { exitCode: 0, stdout: "ok" },
      },
    );

    failure(result);
    expect(fakeShell.impl.calls).toHaveLength(1);
    expect(fakeFs.impl.getFile(logPath)).not.toContain("$ pnpm test");
    expect(attribution.steps).toHaveLength(1);
  });

  it("numbers a saved report by the step's position among the steps the attempt runs", async () => {
    const { result, fakeFs } = await runWith(
      [...steps("pnpm test"), reportStep("node ./audit.mjs")],
      {
        "pnpm test": { exitCode: 0, stdout: "ok" },
        "node ./audit.mjs": { exitCode: 1, stdout: checked([farewellFinding]) },
      },
    );

    expect(failure(result).reportFindings?.step).toBe(2);
    expect(savedReports(fakeFs)).toEqual([
      "/fake/runs/my-run/phase-01/checks-attempt-01.report-02.json",
    ]);
  });

  it("saves every readable report as printed: attempt 1 checked, attempt 2 refused", async () => {
    const fakeFs = makeFakeFileSystem();
    const first = `${JSON.stringify(
      {
        $schema: reportUrl,
        outcome: "checked",
        findings: [greetFinding, farewellFinding],
        review: [reviewNote],
      },
      null,
      2,
    )}\n`;
    const second = `${JSON.stringify(refused, null, 4)}\n`;
    const secondLog = "/fake/runs/my-run/phase-01/checks-attempt-02.log";

    await runWith(
      [reportStep("node ./audit.mjs")],
      { "node ./audit.mjs": { exitCode: 1, stdout: first } },
      fakeFs,
    );
    const { result } = await runWith(
      [reportStep("node ./audit.mjs")],
      { "node ./audit.mjs": { exitCode: 0, stdout: second } },
      fakeFs,
      secondLog,
    );

    expect(fakeFs.impl.getFile(reportPath)).toBe(first);
    expect(fakeFs.impl.getFile("/fake/runs/my-run/phase-01/checks-attempt-02.report-01.json")).toBe(
      second,
    );

    expect(refusedWith(result).logPath).toBe(secondLog);
    expect(savedReports(fakeFs)).toHaveLength(2);
  });

  describe("a refused report stops the gate for the operator", () => {
    for (const exitCode of [0, 1]) {
      it(`fails with the step, the reason and the remedy on exit ${exitCode}`, async () => {
        const { result, fakeFs, attribution } = await runWith([reportStep("node ./audit.mjs")], {
          "node ./audit.mjs": { exitCode, stdout: JSON.stringify(refused) },
        });

        const err = refusedWith(result);
        expect(err).toMatchObject({
          command: "node ./audit.mjs",
          reason: "the checks need hw-rules 2, and 1 is installed",
          remedy: "pnpm add -D hw-rules@2",
          exitCode,
          logPath,
          phaseId,
        });
        expect(err.message).toBe(
          "gate step `node ./audit.mjs` refused to run: the checks need hw-rules 2, and 1 is installed\nhelp: pnpm add -D hw-rules@2",
        );
        expect(attribution.steps).toEqual([
          {
            command: "node ./audit.mjs",
            surface: "structural",
            result: "refused",
            time: MEASURED_TIME,
          },
        ]);
        expect(fakeFs.impl.getFile(logPath)).toContain(
          "refused: the checks need hw-rules 2, and 1 is installed — remedy: pnpm add -D hw-rules@2",
        );
        expect(fakeFs.impl.getFile(logPath)).not.toContain("provider error");
      });
    }

    it("saves the refused report as printed", async () => {
      const stdout = `${JSON.stringify(refused, null, 2)}\n`;
      const { fakeFs } = await runWith([reportStep("node ./audit.mjs")], {
        "node ./audit.mjs": { exitCode: 3, stdout },
      });

      expect(fakeFs.impl.getFile(reportPath)).toBe(stdout);
    });

    it("runs no step after a refusal", async () => {
      const { result, fakeFs, fakeShell, attribution } = await runWith(
        [reportStep("node ./audit.mjs"), ...steps("pnpm test")],
        {
          "node ./audit.mjs": { exitCode: 0, stdout: JSON.stringify(refused) },
          "pnpm test": { exitCode: 0, stdout: "ok" },
        },
      );

      refusedWith(result);
      expect(fakeShell.impl.calls).toHaveLength(1);
      expect(fakeFs.impl.getFile(logPath)).not.toContain("$ pnpm test");
      expect(attribution.steps).toHaveLength(1);
    });
  });

  it("judges nothing in the content: a missing file and a missing guide still fail the step", async () => {
    const nowhere = {
      ...greetFinding,
      id: "no-node-import src/nowhere.ts node:fs",
      location: { file: "src/nowhere.ts", lines: [4, 4] },
      related: [],
      guide: { summary: "keep I/O in the module's caller", read: "guides/missing.md" },
    };
    const { result } = await runWith([reportStep("node ./audit.mjs")], {
      "node ./audit.mjs": { exitCode: 0, stdout: checked([nowhere]) },
    });

    expect(failure(result).reportFindings).toEqual({ step: 1, findings: [nowhere] });
  });

  it("keeps a declaring report step's request and stdin line", async () => {
    const { result, fakeFs, fakeShell } = await runWith(
      [{ ...reportStep("node ./audit.mjs"), input: "gate-request" }],
      { "node ./audit.mjs": { exitCode: 0, stdout: checked([]) } },
    );

    expect(Result.isSuccess(result)).toBe(true);
    expect(fakeShell.impl.calls[0]?.stdin).toBe(gateRequest);
    expect(fakeFs.impl.getFile(logPath)).toContain("stdin: checks-attempt-01.request.json");
  });
});

// The acceptance step phax appends for an acceptance pair, through the real Node shell.
// The provider is a made-up script in a temp dir; it records its stdin and cwd.
describe("runGates with an acceptance step (Node shell)", () => {
  const reportUrl = currentSchemaUrl("gate-report");
  const oracleFiles = ["tests/refunds.test.ts", "tests/prune.test.ts"];
  const oracleRequest = serializeAcceptanceRequest(
    makeAcceptanceRequest({
      role: {
        role: "acceptance",
        pair: { acceptancePhase: "phase-01", passingPhase: "phase-02", files: oracleFiles },
      },
      phaseId,
      base: "0123456789abcdef0123456789abcdef01234567",
      acceptanceCommit: null,
    }),
  );
  const passedRequest = serializeAcceptanceRequest(
    makeAcceptanceRequest({
      role: {
        role: "passing",
        pair: { acceptancePhase: "phase-01", passingPhase: "phase-02", files: oracleFiles },
      },
      phaseId: "phase-02",
      base: "0123456789abcdef0123456789abcdef01234567",
      acceptanceCommit: "89abcdef0123456789abcdef0123456789abcdef",
    }),
  );
  const markerFinding = {
    id: "oracle-unmarked tests/refunds.test.ts",
    rule: "an oracle test is marked until its discharging phase",
    location: { file: "tests/refunds.test.ts", lines: [12, 12] },
    message: "the refund test is not marked",
    related: [],
    guide: null,
  };
  const outputs: Readonly<Record<string, string>> = {
    pass: JSON.stringify({ $schema: reportUrl, outcome: "checked", findings: [], review: [] }),
    finding: JSON.stringify({
      $schema: reportUrl,
      outcome: "checked",
      findings: [markerFinding],
      review: [],
    }),
    refused: JSON.stringify({
      $schema: reportUrl,
      outcome: "refused",
      reason: "the oracle files are not test files",
      remedy: "list test files under **Oracle files:**",
    }),
    nonjson: "not a report",
    noschema: JSON.stringify({ outcome: "checked", findings: [], review: [] }),
  };
  const provider = [
    'import { writeFileSync } from "node:fs";',
    'let input = "";',
    "for await (const chunk of process.stdin) input += chunk;",
    'writeFileSync("oracle-seen.json", JSON.stringify({ stdin: input, cwd: process.cwd() }));',
    "const mode = process.argv[2];",
    `const outputs = ${JSON.stringify(outputs)};`,
    'if (mode === "exit3") process.exit(3);',
    'if (mode === "sleep") await new Promise((done) => setTimeout(done, 5000));',
    "process.stdout.write(outputs[mode] ?? outputs.pass);",
  ].join("\n");

  const tempDirs: string[] = [];
  afterAll(() => {
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
  });

  function workspace(): Workspace & { readonly oracleRequestPath: string } {
    const dir = mkdtempSync(join(tmpdir(), "phax-oracle-step-"));
    tempDirs.push(dir);
    writeFileSync(join(dir, "oracles.mjs"), provider);
    writeFileSync(join(dir, "check.mjs"), "process.exit(Number(process.argv[2] ?? 0));");
    const phaseFolder = join(dir, "phase-01");
    mkdirSync(phaseFolder);
    return {
      dir,
      logPath: join(phaseFolder, "checks-attempt-01.log"),
      requestPath: join(phaseFolder, "checks-attempt-01.request.json"),
      oracleRequestPath: join(phaseFolder, "checks-attempt-01.acceptance-request.json"),
      attributionPath: join(phaseFolder, "gate-attribution.json"),
    };
  }

  function runOracle(
    ws: Workspace,
    gateSteps: readonly GateStep[],
    mode: string,
    timeoutMs = ACCEPTANCE_PROVIDER_TIMEOUT_MS,
    command = `node ./oracles.mjs ${mode}`,
    request = oracleRequest,
  ) {
    return Effect.runPromise(
      Effect.result(
        runGates({
          steps: gateSteps,
          cwd: ws.dir,
          attemptLogPath: ws.logPath,
          attributionPath: ws.attributionPath,
          phaseId,
          gateRequest,
          acceptanceStep: { kind: "run", command, request, timeoutMs },
        }).pipe(Effect.provide(Layer.mergeAll(NodeFileSystemLayer, NodeShellLayer))),
      ),
    );
  }

  const configured = [
    stepWithSurface("node ./check.mjs 0", "local"),
    stepWithSurface("node ./check.mjs 0", "structural"),
  ];

  it("caps the provider at 120 s", () => {
    expect(ACCEPTANCE_PROVIDER_TIMEOUT_MS).toBe(120_000);
  });

  it("spawns no provider when a configured step fails, and the record ends with that step", async () => {
    const ws = workspace();

    const result = await runOracle(
      ws,
      [configured[0]!, stepWithSurface("node ./check.mjs 1", "structural")],
      "pass",
    );

    expect(Result.isFailure(result)).toBe(true);
    expect(seen(ws)).toBeUndefined();
    expect(existsSync(ws.oracleRequestPath)).toBe(false);
    expect(readAttribution(ws).steps).toEqual([
      { command: "node ./check.mjs 0", surface: "local", result: "pass", time: MEASURED_TIME },
      { command: "node ./check.mjs 1", surface: "structural", result: "fail", time: MEASURED_TIME },
    ]);
  });

  describe("a skipped oracle step", () => {
    function runSkipped(ws: Workspace, gateSteps: readonly GateStep[]) {
      return Effect.runPromise(
        Effect.result(
          runGates({
            steps: gateSteps,
            cwd: ws.dir,
            attemptLogPath: ws.logPath,
            attributionPath: ws.attributionPath,
            phaseId,
            gateRequest,
            acceptanceStep: { kind: "skipped", command: "node ./oracles.mjs pass" },
          }).pipe(Effect.provide(Layer.mergeAll(NodeFileSystemLayer, NodeShellLayer))),
        ),
      );
    }

    it("spawns no provider, writes no request, passes, and records the skip last", async () => {
      const ws = workspace();

      const result = await runSkipped(ws, configured);

      expect(Result.isSuccess(result)).toBe(true);
      expect(seen(ws)).toBeUndefined();
      expect(existsSync(ws.oracleRequestPath)).toBe(false);
      const skipped = {
        command: "node ./oracles.mjs pass",
        surface: "acceptance",
        result: "skipped",
        time: NOT_RUN_TIME,
      };
      expect(readAttribution(ws).steps).toEqual([
        { command: "node ./check.mjs 0", surface: "local", result: "pass", time: MEASURED_TIME },
        {
          command: "node ./check.mjs 0",
          surface: "structural",
          result: "pass",
          time: MEASURED_TIME,
        },
        skipped,
      ]);
      expect(readFileSync(ws.logPath, "utf8")).toContain(
        "acceptance step skipped by the operator: node ./oracles.mjs pass",
      );
      const stepRecord = JSON.parse(
        readFileSync(join(ws.dir, "phase-01", "checks-attempt-01.attribution.json"), "utf8"),
      ) as GateAttribution;
      expect(stepRecord.steps.at(-1)).toEqual(skipped);
    });

    it("records no oracle step when a configured step fails first", async () => {
      const ws = workspace();

      const result = await runSkipped(ws, [
        configured[0]!,
        stepWithSurface("node ./check.mjs 1", "structural"),
      ]);

      expect(Result.isFailure(result)).toBe(true);
      expect(readAttribution(ws).steps).toEqual([
        { command: "node ./check.mjs 0", surface: "local", result: "pass", time: MEASURED_TIME },
        {
          command: "node ./check.mjs 1",
          surface: "structural",
          result: "fail",
          time: MEASURED_TIME,
        },
      ]);
    });
  });

  it("appends a passing oracle step last, after the configured steps unchanged and in order", async () => {
    const ws = workspace();
    const threeSteps = [...configured, stepWithSurface("node ./check.mjs 0", "product")];

    const result = await runOracle(ws, threeSteps, "pass");

    expect(Result.isSuccess(result)).toBe(true);
    expect(readAttribution(ws).steps).toEqual([
      { command: "node ./check.mjs 0", surface: "local", result: "pass", time: MEASURED_TIME },
      { command: "node ./check.mjs 0", surface: "structural", result: "pass", time: MEASURED_TIME },
      { command: "node ./check.mjs 0", surface: "product", result: "pass", time: MEASURED_TIME },
      {
        command: "node ./oracles.mjs pass",
        surface: "acceptance",
        result: "pass",
        time: MEASURED_TIME,
      },
    ]);
    // The report is saved byte for byte at position steps + 1.
    expect(readFileSync(join(ws.dir, "phase-01", "checks-attempt-01.report-04.json"), "utf8")).toBe(
      outputs["pass"],
    );
  });

  it("writes the request on stdin, saves it beside the log, and runs in the gate's cwd", async () => {
    const ws = workspace();

    await runOracle(ws, configured, "pass");

    expect(seen(ws)?.stdin).toBe(oracleRequest);
    expect(seen(ws)?.cwd).toBe(realpathSync(ws.dir));
    expect(readFileSync(ws.oracleRequestPath, "utf8")).toBe(oracleRequest);
    const lines = readLogLines(ws);
    expect(lineAfter(lines, "$ node ./oracles.mjs pass")).toBe(
      "stdin: checks-attempt-01.acceptance-request.json",
    );
    expect(lines).toContain("report: checks-attempt-01.report-03.json");
  });

  it("writes an authored acceptance-request stamped 0.33.0, with no acceptanceCommit", async () => {
    const ws = workspace();

    await runOracle(ws, configured, "pass");

    const stdin = JSON.parse(seen(ws)?.stdin ?? "null") as Record<string, unknown>;
    expect(stdin).toEqual({
      $schema: "https://docs.phax.run/schemas/acceptance-request/0.33.0.json",
      verdict: "authored",
      phase: phaseId,
      acceptancePhase: phaseId,
      base: "0123456789abcdef0123456789abcdef01234567",
      files: oracleFiles,
    });
    expect(Object.keys(stdin)).toEqual([
      "$schema",
      "verdict",
      "phase",
      "acceptancePhase",
      "base",
      "files",
    ]);
    expect(readFileSync(ws.oracleRequestPath, "utf8")).toBe(seen(ws)?.stdin);
    expect(existsSync(ws.oracleRequestPath.replace("acceptance-request", "oracle-request"))).toBe(
      false,
    );
  });

  it("writes a passed acceptance-request with acceptanceCommit, saved as the same bytes", async () => {
    const ws = workspace();

    await runOracle(
      ws,
      configured,
      "pass",
      ACCEPTANCE_PROVIDER_TIMEOUT_MS,
      "node ./oracles.mjs pass",
      passedRequest,
    );

    const stdin = JSON.parse(seen(ws)?.stdin ?? "null") as Record<string, unknown>;
    expect(stdin).toEqual({
      $schema: "https://docs.phax.run/schemas/acceptance-request/0.33.0.json",
      verdict: "passed",
      phase: "phase-02",
      acceptancePhase: "phase-01",
      base: "0123456789abcdef0123456789abcdef01234567",
      acceptanceCommit: "89abcdef0123456789abcdef0123456789abcdef",
      files: oracleFiles,
    });
    expect(readFileSync(ws.oracleRequestPath, "utf8")).toBe(passedRequest);
    expect(seen(ws)?.stdin).toBe(passedRequest);
  });

  it("fails on a finding, carrying it as the oracle step's report findings", async () => {
    const ws = workspace();

    const result = await runOracle(ws, configured, "finding");

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(GateFailedError);
      if (result.failure instanceof GateFailedError) {
        expect(result.failure.command).toBe("node ./oracles.mjs finding");
        expect(result.failure.reportFindings).toEqual({ step: 3, findings: [markerFinding] });
      }
    }
    expect(readAttribution(ws).steps.at(-1)).toEqual({
      command: "node ./oracles.mjs finding",
      surface: "acceptance",
      result: "fail",
      time: MEASURED_TIME,
    });
  });

  it("stops for the operator on a refusal, recording it refused", async () => {
    const ws = workspace();

    const result = await runOracle(ws, configured, "refused");

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(GateStepRefusedError);
      if (result.failure instanceof GateStepRefusedError) {
        expect(result.failure.reason).toBe("the oracle files are not test files");
        expect(result.failure.remedy).toBe("list test files under **Oracle files:**");
      }
    }
    expect(readAttribution(ws).steps.at(-1)).toEqual({
      command: "node ./oracles.mjs refused",
      surface: "acceptance",
      result: "refused",
      time: MEASURED_TIME,
    });
  });

  it.each([
    [
      "a missing command",
      "pass",
      ACCEPTANCE_PROVIDER_TIMEOUT_MS,
      "./no-such-oracles",
      "provider error:",
    ],
    ["non-JSON", "nonjson", ACCEPTANCE_PROVIDER_TIMEOUT_MS, undefined, "stdout is not JSON"],
    ["no $schema", "noschema", ACCEPTANCE_PROVIDER_TIMEOUT_MS, undefined, reportUrl],
    [
      "exit 3 with no finding",
      "exit3",
      ACCEPTANCE_PROVIDER_TIMEOUT_MS,
      undefined,
      "provider error:",
    ],
    ["the time cap", "sleep", 200, undefined, "timed out after 200ms"],
  ] as const)(
    "fails the oracle step as broken on %s",
    async (_label, mode, timeoutMs, command, logged) => {
      const ws = workspace();

      const result = await runOracle(ws, configured, mode, timeoutMs, command);

      expect(Result.isFailure(result)).toBe(true);
      if (Result.isFailure(result)) {
        expect(result.failure).toBeInstanceOf(GateFailedError);
        if (result.failure instanceof GateFailedError)
          expect(result.failure.reportFindings).toBeNull();
      }
      const recorded = readAttribution(ws).steps;
      expect(recorded).toHaveLength(3);
      expect(recorded.at(-1)).toMatchObject({ surface: "acceptance", result: "fail" });
      const log = readFileSync(ws.logPath, "utf8");
      expect(log).toContain("provider error:");
      expect(log).toContain(logged);
    },
  );
});

describe("runGates with an oracle step (fake ports)", () => {
  it("reads no oracle file: the provider alone looks at them", async () => {
    const fakeFs = makeFakeFileSystem();
    const touched: string[] = [];
    const recording = new Proxy(fakeFs.impl, {
      get(target, key, receiver) {
        const value = Reflect.get(target, key, receiver) as unknown;
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          if (key !== "writeAtomic") touched.push(String(args[0]));
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });
    const fakeShell = makeFakeShell();
    fakeShell.impl.setDefaultResponse({
      exitCode: 0,
      stdout: JSON.stringify({
        $schema: currentSchemaUrl("gate-report"),
        outcome: "checked",
        findings: [],
        review: [],
      }),
      stderr: "",
    });
    const request = serializeAcceptanceRequest(
      makeAcceptanceRequest({
        role: {
          role: "passing",
          pair: {
            acceptancePhase: "phase-00",
            passingPhase: phaseId,
            files: ["tests/refunds.test.ts"],
          },
        },
        phaseId,
        base: "0123456789abcdef0123456789abcdef01234567",
        acceptanceCommit: "89abcdef0123456789abcdef0123456789abcdef",
      }),
    );

    const result = await Effect.runPromise(
      Effect.result(
        runGates({
          steps: steps("pnpm test"),
          cwd,
          attemptLogPath: logPath,
          attributionPath,
          phaseId,
          gateRequest,
          acceptanceStep: { kind: "run", command: "./oracles --check", request, timeoutMs: 1000 },
        }).pipe(
          Effect.provide(Layer.mergeAll(Layer.succeed(FileSystem, recording), fakeShell.layer)),
        ),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);
    expect(touched.filter((path) => path.includes("refunds.test.ts"))).toEqual([]);
    expect(fakeShell.impl.calls.at(-1)).toMatchObject({
      command: ["./oracles", "--check"],
      cwd,
      stdin: request,
      timeoutMs: 1000,
    });
  });
});

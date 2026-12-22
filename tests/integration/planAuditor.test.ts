import { Effect, Result } from "effect";
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parsePlanAuditRequest } from "../../packages/schemas/src/index.js";
import { queryPlanAuditor } from "../../src/app/planAuditor.js";
import { PlanAuditorError } from "../../src/domain/errors.js";
import { auditorFailureFinding } from "../../src/domain/plan/lint.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeShellLayer } from "../../src/infra/shell.js";
import { removeTempDir } from "../helpers/tempGit.js";
import type { PlanAuditorConfig } from "../../src/schemas/phaxConfig.js";
import type { PlanAuditRequest } from "../../src/domain/plan/projection.js";
import { CURRENT_STAMPS } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";

const cwd = "/fake/repo";
const config: PlanAuditorConfig = { command: "audit-plan" };
const request: PlanAuditRequest = {
  phases: [
    { id: "phase-01", files: ["src/a.ts"] },
    { id: "phase-02", files: ["src/b.ts"] },
  ],
};
const REQUEST_URL = schemaUrl("plan-audit-request", CURRENT_STAMPS["plan-audit-request"]);
const REPORT_URL = schemaUrl("plan-audit-report", CURRENT_STAMPS["plan-audit-report"]);

describe("queryPlanAuditor", () => {
  it("returns the findings of a stamped answer, without its $schema, on a happy path", async () => {
    const fakeShell = makeFakeShell();
    fakeShell.impl.setDefaultResponse({
      exitCode: 0,
      stdout: JSON.stringify({
        $schema: REPORT_URL,
        findings: [{ message: "m", phases: ["phase-01"] }],
      }),
      stderr: "",
    });

    const result = await Effect.runPromise(
      queryPlanAuditor(config, request, cwd).pipe(Effect.provide(fakeShell.layer)),
    );

    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success).toEqual({ findings: [{ message: "m", phases: ["phase-01"] }] });
    }
    expect(fakeShell.impl.calls).toHaveLength(1);
    expect(fakeShell.impl.calls[0]?.command).toEqual(["audit-plan"]);
    expect(fakeShell.impl.calls[0]?.stdin).toBe(
      JSON.stringify({ $schema: REQUEST_URL, ...request }),
    );
  });

  it("returns a typed failure on a non-zero exit", async () => {
    const fakeShell = makeFakeShell();
    fakeShell.impl.setDefaultResponse({ exitCode: 1, stdout: "", stderr: "boom" });

    const result = await Effect.runPromise(
      queryPlanAuditor(config, request, cwd).pipe(Effect.provide(fakeShell.layer)),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(PlanAuditorError);
      expect(result.failure.exitCode).toBe(1);
      expect(result.failure.stderrExcerpt).toBe("boom");
      expect(result.failure.message).toContain("Plan auditor");
    }
  });

  it("returns a typed failure on garbage stdout", async () => {
    const fakeShell = makeFakeShell();
    fakeShell.impl.setDefaultResponse({ exitCode: 0, stdout: "not json", stderr: "" });

    const result = await Effect.runPromise(
      queryPlanAuditor(config, request, cwd).pipe(Effect.provide(fakeShell.layer)),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(PlanAuditorError);
      expect(result.failure.message).toContain("returned output that is not JSON");
    }
  });

  it("refuses an unstamped answer, naming the URL phax reads", async () => {
    const fakeShell = makeFakeShell();
    fakeShell.impl.setDefaultResponse({
      exitCode: 0,
      stdout: JSON.stringify({ findings: [] }),
      stderr: "",
    });

    const result = await Effect.runPromise(
      queryPlanAuditor(config, request, cwd).pipe(Effect.provide(fakeShell.layer)),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(PlanAuditorError);
      expect(result.failure.message).toBe(
        `a plan-audit-report document carries $schema; this phax reads ${REPORT_URL}`,
      );
    }
  });

  // A stamped answer whose body is off the shape: the warning names the first refused key
  // path, then the URL phax reads.
  it.each([
    {
      name: "an empty message",
      findings: [{ message: "", phases: ["phase-01"] }],
      reason: 'findings[0].message: Expected a non empty string, actual ""',
    },
    {
      name: "a phase that is not a string",
      findings: [{ message: "m", phases: [1] }],
      reason: "findings[0].phases[0]: Expected string, actual 1",
    },
  ])("warns with the refused key path for a stamped answer with $name", async (row) => {
    const fakeShell = makeFakeShell();
    fakeShell.impl.setDefaultResponse({
      exitCode: 0,
      stdout: JSON.stringify({ $schema: REPORT_URL, findings: row.findings }),
      stderr: "",
    });

    const result = await Effect.runPromise(
      queryPlanAuditor(config, request, cwd).pipe(Effect.provide(fakeShell.layer)),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(PlanAuditorError);
      expect(auditorFailureFinding(result.failure).message).toBe(
        `the plan auditor failed: ${row.reason}; this phax reads ${REPORT_URL}`,
      );
    }
  });

  it("returns a typed failure for a whitespace-only command without spawning", async () => {
    const fakeShell = makeFakeShell();

    const result = await Effect.runPromise(
      queryPlanAuditor({ command: "   " }, request, cwd).pipe(Effect.provide(fakeShell.layer)),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(PlanAuditorError);
      expect(result.failure.message).toContain("empty");
    }
    expect(fakeShell.impl.calls).toHaveLength(0);
  });
});

// The plan auditor as a real process through the Node shell adapter: a node script in a
// temporary folder that copies its stdin to a file and prints the answer file it is given.
describe("queryPlanAuditor against a scripted node auditor", () => {
  let dir: string;

  beforeAll(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "phax-plan-auditor-")));
    writeFileSync(
      join(dir, "audit.cjs"),
      [
        `const fs = require("node:fs");`,
        "const chunks = [];",
        `process.stdin.on("data", (chunk) => chunks.push(chunk));`,
        `process.stdin.on("end", () => {`,
        "  fs.writeFileSync(process.argv[3], Buffer.concat(chunks));",
        "  process.stdout.write(fs.readFileSync(process.argv[2]));",
        "});",
      ].join("\n"),
    );
  });

  afterAll(() => {
    removeTempDir(dir);
  });

  // Runs the auditor on `answer` printed as its stdout; answers the result and the stdin it read.
  async function audit(name: string, answer: unknown) {
    writeFileSync(join(dir, `${name}.answer.json`), JSON.stringify(answer));
    const command = `node audit.cjs ${name}.answer.json ${name}.stdin.json`;
    const result = await Effect.runPromise(
      queryPlanAuditor({ command }, request, dir).pipe(Effect.provide(NodeShellLayer)),
    );
    const stdin: unknown = JSON.parse(readFileSync(join(dir, `${name}.stdin.json`), "utf8"));
    return { result, stdin };
  }

  it("writes the stamped request on the auditor's stdin and reads a stamped answer", async () => {
    const { result, stdin } = await audit("stamped", {
      $schema: REPORT_URL,
      findings: [{ message: "m", phases: ["phase-01"] }],
    });

    expect(stdin).toEqual({ $schema: REQUEST_URL, ...request });
    expect(parsePlanAuditRequest(stdin)).toMatchObject({ ok: true });
    expect(result).toEqual(Result.succeed({ findings: [{ message: "m", phases: ["phase-01"] }] }));
  });

  it("turns an unstamped answer into one auditor-failure warning", async () => {
    const { result } = await audit("unstamped", {
      findings: [{ message: "m", phases: ["phase-01"] }],
    });

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(auditorFailureFinding(result.failure)).toEqual({
        severity: "warning",
        check: "advisory",
        phase: null,
        message: `the plan auditor failed: a plan-audit-report document carries $schema; this phax reads ${REPORT_URL}`,
      });
    }
  });
});

import { Effect, Result } from "effect";
import { describe, expect, it } from "vitest";
import { queryPlanAuditor } from "../../src/app/planAuditor.js";
import { PlanAuditorError } from "../../src/domain/errors.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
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

  it("returns a typed failure when the stamped answer fails schema validation", async () => {
    const fakeShell = makeFakeShell();
    fakeShell.impl.setDefaultResponse({
      exitCode: 0,
      stdout: JSON.stringify({ $schema: REPORT_URL, findings: [{ message: "", phases: [] }] }),
      stderr: "",
    });

    const result = await Effect.runPromise(
      queryPlanAuditor(config, request, cwd).pipe(Effect.provide(fakeShell.layer)),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(PlanAuditorError);
      expect(result.failure.message).toContain(REPORT_URL);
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

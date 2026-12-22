import { Result } from "effect";
import { describe, expect, it } from "vitest";
import {
  parsePlanAuditReport,
  parsePlanAuditRequest,
} from "../../../packages/schemas/src/index.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";
import {
  decodePlanAuditReportFile,
  decodePlanAuditRequestFile,
  decodePlanAuditResponse,
} from "../../../src/schemas/planAudit.js";

const REQUEST_URL = schemaUrl("plan-audit-request", "0.52.0");
const REPORT_URL = schemaUrl("plan-audit-report", "0.52.0");

describe("PlanAuditResponseSchema", () => {
  it("decodes a response with two findings", () => {
    const result = decodePlanAuditResponse({
      findings: [
        { message: "a", phases: ["phase-01"] },
        { message: "b", phases: ["phase-01", "phase-02"] },
      ],
    });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.findings).toHaveLength(2);
    }
  });

  it("decodes an empty findings array", () => {
    const result = decodePlanAuditResponse({ findings: [] });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("decodes a finding with an empty phases array", () => {
    const result = decodePlanAuditResponse({ findings: [{ message: "a", phases: [] }] });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("rejects a finding missing message", () => {
    const result = decodePlanAuditResponse({ findings: [{ phases: ["phase-01"] }] });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects a finding with an empty message", () => {
    const result = decodePlanAuditResponse({ findings: [{ message: "", phases: [] }] });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects a finding with a non-string phase", () => {
    const result = decodePlanAuditResponse({ findings: [{ message: "a", phases: [1] }] });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("ignores an unknown top-level key", () => {
    const result = decodePlanAuditResponse({ findings: [], extra: true });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("rejects an empty object", () => {
    const result = decodePlanAuditResponse({});
    expect(Result.isFailure(result)).toBe(true);
  });
});

describe("the plan-audit-request format", () => {
  const request = {
    $schema: REQUEST_URL,
    phases: [{ id: "phase-01", files: ["src/a.ts"] }],
  };

  it("decodes a stamped request", () => {
    expect(Result.isSuccess(decodePlanAuditRequestFile(request))).toBe(true);
  });

  it("refuses a request without $schema", () => {
    expect(Result.isFailure(decodePlanAuditRequestFile({ phases: request.phases }))).toBe(true);
  });

  it("refuses a request stamped for another format", () => {
    expect(Result.isFailure(decodePlanAuditRequestFile({ ...request, $schema: REPORT_URL }))).toBe(
      true,
    );
  });

  it("refuses an unknown key, at the top and in a phase", () => {
    expect(Result.isFailure(decodePlanAuditRequestFile({ ...request, extra: true }))).toBe(true);
    expect(
      Result.isFailure(
        decodePlanAuditRequestFile({
          ...request,
          phases: [{ id: "phase-01", files: [], extra: true }],
        }),
      ),
    ).toBe(true);
  });

  it("is read by the package as shape next", () => {
    const parsed = parsePlanAuditRequest(request);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.shape).toBe("next");
    expect(parsePlanAuditRequest({ phases: request.phases }).ok).toBe(false);
  });
});

describe("the plan-audit-report format", () => {
  const report = {
    $schema: REPORT_URL,
    findings: [{ message: "a", phases: ["phase-01"] }],
  };

  it("decodes a stamped report", () => {
    expect(Result.isSuccess(decodePlanAuditReportFile(report))).toBe(true);
    expect(Result.isSuccess(decodePlanAuditReportFile({ $schema: REPORT_URL, findings: [] }))).toBe(
      true,
    );
  });

  it("refuses a report without $schema", () => {
    expect(Result.isFailure(decodePlanAuditReportFile({ findings: [] }))).toBe(true);
  });

  it("refuses a report stamped for another format", () => {
    expect(
      Result.isFailure(decodePlanAuditReportFile({ $schema: REQUEST_URL, findings: [] })),
    ).toBe(true);
  });

  it("refuses an unknown key, at the top and in a finding", () => {
    expect(Result.isFailure(decodePlanAuditReportFile({ ...report, extra: true }))).toBe(true);
    expect(
      Result.isFailure(
        decodePlanAuditReportFile({
          $schema: REPORT_URL,
          findings: [{ message: "a", phases: [], extra: true }],
        }),
      ),
    ).toBe(true);
  });

  it("is read by the package as shape next", () => {
    const parsed = parsePlanAuditReport({ $schema: REPORT_URL, findings: [] });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.shape).toBe("next");
    expect(parsePlanAuditReport({ findings: [] }).ok).toBe(false);
  });
});

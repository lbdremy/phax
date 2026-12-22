import { Result } from "effect";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseReleaseLedger, shapeAt } from "../../behaviourCorpus/corpus.js";
import {
  parsePlanAuditReport,
  parsePlanAuditRequest,
} from "../../../packages/schemas/src/index.js";
import { describeReportError, readPlanAuditReport } from "../../../src/schemas/persisted.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";
import {
  decodePlanAuditReportFile,
  decodePlanAuditRequestFile,
} from "../../../src/schemas/planAudit.js";

const REQUEST_URL = schemaUrl("plan-audit-request", "0.52.0");
const REPORT_URL = schemaUrl("plan-audit-report", "0.52.0");

// The shape the package reads a 0.52.0 document as: `next` until the release cut lists
// 0.52.0 in the ledger, 0.52.0 after it.
const ledgerPath = fileURLToPath(
  new URL("../../../packages/schemas/releases.json", import.meta.url),
);
const releases = parseReleaseLedger(readFileSync(ledgerPath, "utf8"), ledgerPath);
const shapeOf = (document: unknown) => shapeAt("next", document, releases);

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

  it("is read by the package as shape next, or as 0.52.0 once it is cut", () => {
    const parsed = parsePlanAuditRequest(request);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.shape).toBe(shapeOf(request));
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

  it("is read by the package as shape next, or as 0.52.0 once it is cut", () => {
    const document = { $schema: REPORT_URL, findings: [] };
    const parsed = parsePlanAuditReport(document);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.shape).toBe(shapeOf(document));
    expect(parsePlanAuditReport({ findings: [] }).ok).toBe(false);
  });
});

describe("readPlanAuditReport", () => {
  const stamped = { $schema: REPORT_URL, findings: [{ message: "a", phases: ["phase-01"] }] };

  it("reads a stamped report whole", () => {
    const read = readPlanAuditReport(stamped);
    expect(Result.isSuccess(read)).toBe(true);
    if (Result.isSuccess(read)) expect(read.success).toEqual(stamped);
  });

  it("refuses an unstamped answer, naming the URL it reads", () => {
    const read = readPlanAuditReport({ findings: [] });
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isFailure(read)) {
      expect(describeReportError(read.failure)).toBe(
        `a plan-audit-report document carries $schema; this phax reads ${REPORT_URL}`,
      );
    }
  });

  it("refuses another format by name", () => {
    const read = readPlanAuditReport({ $schema: REQUEST_URL, findings: [] });
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isFailure(read)) {
      expect(describeReportError(read.failure)).toContain("plan-audit-request");
    }
  });

  it("refuses a stamp newer than the running release and one older than the current stamp", () => {
    const newer = readPlanAuditReport(
      { $schema: schemaUrl("plan-audit-report", "0.53.0"), findings: [] },
      { current: "0.52.0", running: "0.52.0" },
    );
    expect(Result.isFailure(newer) && newer.failure.kind).toBe("newer");
    const older = readPlanAuditReport(stamped, { current: "0.53.0", running: "0.53.0" });
    expect(Result.isFailure(older) && older.failure.kind).toBe("older");
  });
});

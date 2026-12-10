import { describe, expect, it } from "vitest";
import { Result } from "effect";
import { currentSchemaUrl, readGlobalFileReconciliationFile } from "../../src/schemas/persisted.js";

const FILE = "/work/garden/.phax/runs/garden-sync/global-file-reconciliation.json";

const VALID_ENTRY = {
  path: "src/foo.ts",
  plannedInPhases: ["phase-01"],
  touchedInPhases: ["phase-01"],
  optionalInPhases: [],
  expectedActions: ["create"],
  actualActions: ["added"],
  status: "matched",
  planned: true,
  unplanned: false,
  missing: false,
  extraTouch: false,
  attention: "ok",
  reviewCorrectedInPhases: [],
};

const VALID_RECONCILIATION = {
  $schema: currentSchemaUrl("global-file-reconciliation"),
  files: [VALID_ENTRY],
  unplanned: [],
  missing: [],
  attentionPoints: [],
};

function read(input: unknown) {
  return readGlobalFileReconciliationFile(FILE, input);
}

describe("readGlobalFileReconciliationFile", () => {
  it("reads a representative global-file-reconciliation.json", () => {
    const result = read(VALID_RECONCILIATION);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.shape).toBe("current");
      expect(result.success.value.files).toHaveLength(1);
      expect(result.success.value.files[0]?.path).toBe("src/foo.ts");
      expect(result.success.value.files[0]?.actualActions).toContain("added");
    }
  });

  it("reads entries with deleted and renamed actions", () => {
    const entry = { ...VALID_ENTRY, actualActions: ["deleted", "renamed"], status: "deleted" };
    expect(Result.isSuccess(read({ ...VALID_RECONCILIATION, files: [entry] }))).toBe(true);
  });

  it("fails when a required field is missing", () => {
    const { path: _dropped, ...withoutPath } = VALID_ENTRY;
    expect(Result.isFailure(read({ ...VALID_RECONCILIATION, files: [withoutPath] }))).toBe(true);
  });

  it("fails when status is an unknown value", () => {
    const entry = { ...VALID_ENTRY, status: "completely-unknown-status" };
    expect(Result.isFailure(read({ ...VALID_RECONCILIATION, files: [entry] }))).toBe(true);
  });

  it("fails when actualActions contains an unknown action", () => {
    const entry = { ...VALID_ENTRY, actualActions: ["teleported"] };
    expect(Result.isFailure(read({ ...VALID_RECONCILIATION, files: [entry] }))).toBe(true);
  });

  it("fails when attention is not ok or review", () => {
    const entry = { ...VALID_ENTRY, attention: "maybe" };
    expect(Result.isFailure(read({ ...VALID_RECONCILIATION, files: [entry] }))).toBe(true);
  });

  it("refuses an extra field on a stamped entry, and ignores it on one written before $schema", () => {
    const entry = { ...VALID_ENTRY, futureField: "ignored" };
    expect(Result.isFailure(read({ ...VALID_RECONCILIATION, files: [entry] }))).toBe(true);
    const { $schema: _schema, ...unstamped } = VALID_RECONCILIATION;
    const older = read({ ...unstamped, files: [entry] });
    expect(Result.isSuccess(older) && older.success.value.files[0]).toEqual(VALID_ENTRY);
  });

  it("reads an optional-touched entry", () => {
    const entry = {
      ...VALID_ENTRY,
      plannedInPhases: [],
      optionalInPhases: ["phase-01"],
      status: "optional-touched",
      planned: false,
    };
    expect(Result.isSuccess(read({ ...VALID_RECONCILIATION, files: [entry] }))).toBe(true);
  });

  it("fails when optionalInPhases is missing", () => {
    const { optionalInPhases: _dropped, ...withoutOptional } = VALID_ENTRY;
    expect(Result.isFailure(read({ ...VALID_RECONCILIATION, files: [withoutOptional] }))).toBe(
      true,
    );
  });
});

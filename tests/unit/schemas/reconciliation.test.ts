import { Result } from "effect";
import { describe, expect, it } from "vitest";
import {
  parsePhaseFileReconciliation,
  toLatestPhaseFileReconciliation,
} from "../../../packages/schemas/src/index.js";
import { readPhaseFileReconciliationFile, withSchemaUrl } from "../../../src/schemas/persisted.js";
import {
  decodePhaseFileReconciliationFile,
  encodePhaseFileReconciliationFile,
} from "../../../src/schemas/reconciliation.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";

function stamped<T extends object>(value: T) {
  return withSchemaUrl("phase-file-reconciliation", value);
}

const validPersistedRecon = {
  phaseId: "phase-01",
  createdAsPlanned: ["src/foo.ts"],
  editedAsPlanned: ["src/bar.ts"],
  missingPlannedCreate: [],
  missingPlannedEdit: [],
  createdButPlannedEdit: [],
  editedButPlannedCreate: [],
  unplannedCreated: [],
  unplannedEdited: [],
  optionalTouched: [],
  deletions: [],
  renames: [],
  deviations: [],
  reviewCorrections: [],
  hasDeviations: false,
} as const;

// The spec's example: a planned edit renamed by git, another removed with git rm,
// two unplanned fixtures and one planned doc left untouched, as phax 0.26.0 wrote it.
const specExampleV0_26_0 = {
  $schema: schemaUrl("phase-file-reconciliation", "0.26.0"),
  phaseId: "phase-02",
  createdAsPlanned: [],
  editedAsPlanned: [],
  missingPlannedCreate: [],
  missingPlannedEdit: ["src/legacy/csv.ts", "src/legacy/format.ts", "docs/export.md"],
  createdButPlannedEdit: [],
  editedButPlannedCreate: [],
  unplannedCreated: ["tests/fixtures/invoices/a.csv", "tests/fixtures/invoices/b.csv"],
  unplannedEdited: [],
  optionalTouched: [],
  deletions: ["src/legacy/format.ts"],
  renames: [{ from: "src/legacy/csv.ts", to: "src/app/csv.ts" }],
  reviewCorrections: [],
  hasDeviations: true,
};

const specExampleAfter = {
  phaseId: "phase-02",
  createdAsPlanned: [],
  editedAsPlanned: [],
  missingPlannedCreate: [],
  missingPlannedEdit: ["docs/export.md"],
  createdButPlannedEdit: [],
  editedButPlannedCreate: [],
  unplannedCreated: ["tests/fixtures/invoices/a.csv", "tests/fixtures/invoices/b.csv"],
  unplannedEdited: [],
  optionalTouched: [],
  deletions: ["src/legacy/format.ts"],
  renames: [{ from: "src/legacy/csv.ts", to: "src/app/csv.ts" }],
  deviations: [
    { kind: "renamed", path: "src/app/csv.ts", from: "src/legacy/csv.ts" },
    { kind: "deleted", path: "src/legacy/format.ts" },
    { kind: "unplanned-created", path: "tests/fixtures/invoices/a.csv" },
    { kind: "unplanned-created", path: "tests/fixtures/invoices/b.csv" },
    { kind: "missing-edit", path: "docs/export.md" },
  ],
  reviewCorrections: [],
  hasDeviations: true,
};

describe("decodePhaseFileReconciliationFile", () => {
  it("accepts a valid persisted reconciliation with $schema and phaseId", () => {
    expect(Result.isSuccess(decodePhaseFileReconciliationFile(stamped(validPersistedRecon)))).toBe(
      true,
    );
  });

  it("rejects a reconciliation without $schema", () => {
    expect(Result.isFailure(decodePhaseFileReconciliationFile(validPersistedRecon))).toBe(true);
  });

  it("rejects an object missing phaseId", () => {
    const { phaseId: _, ...noPhaseId } = validPersistedRecon;
    expect(Result.isFailure(decodePhaseFileReconciliationFile(stamped(noPhaseId)))).toBe(true);
  });

  it("rejects an empty string phaseId", () => {
    expect(
      Result.isFailure(
        decodePhaseFileReconciliationFile(stamped({ ...validPersistedRecon, phaseId: "" })),
      ),
    ).toBe(true);
  });

  it("rejects an object missing hasDeviations", () => {
    const { hasDeviations: _, ...noHasDeviation } = validPersistedRecon;
    expect(Result.isFailure(decodePhaseFileReconciliationFile(stamped(noHasDeviation)))).toBe(true);
  });

  it("rejects an object missing reviewCorrections", () => {
    const { reviewCorrections: _, ...noCorrections } = validPersistedRecon;
    expect(Result.isFailure(decodePhaseFileReconciliationFile(stamped(noCorrections)))).toBe(true);
  });

  it("round-trips encode/decode, $schema first", () => {
    const encoded = encodePhaseFileReconciliationFile(stamped(validPersistedRecon));
    expect(Object.keys(encoded)[0]).toBe("$schema");
    const decoded = Result.getOrThrow(decodePhaseFileReconciliationFile(encoded));
    expect(decoded.phaseId).toBe("phase-01");
    expect(decoded.createdAsPlanned).toEqual(["src/foo.ts"]);
    expect(decoded.hasDeviations).toBe(false);
  });

  it("round-trips a reconciliation with renames", () => {
    const withRenames = {
      ...validPersistedRecon,
      renames: [{ from: "src/old.ts", to: "src/new.ts" }],
    };
    const encoded = encodePhaseFileReconciliationFile(stamped(withRenames));
    const decoded = Result.getOrThrow(decodePhaseFileReconciliationFile(encoded));
    expect(decoded.renames).toEqual([{ from: "src/old.ts", to: "src/new.ts" }]);
  });
});

describe("readPhaseFileReconciliationFile", () => {
  const {
    reviewCorrections: _corrections,
    deviations: _deviations,
    ...beforeCorrections
  } = validPersistedRecon;
  const { deviations: _noDeviations, ...beforeDeviations } = validPersistedRecon;

  it("reads the spec's 0.26.0 example lifted to the current rules", () => {
    const read = readPhaseFileReconciliationFile("file-reconciliation.json", specExampleV0_26_0);
    expect(Result.getOrThrow(read)).toEqual(specExampleAfter);
  });

  it("reads the spec's example through the schemas package lifted the same way", () => {
    const parsed = parsePhaseFileReconciliation(specExampleV0_26_0);
    if (!parsed.ok) throw new Error(parsed.error.message);
    expect(parsed.shape).toBe("0.26.0");
    expect(toLatestPhaseFileReconciliation(parsed.value)).toEqual(specExampleAfter);
  });

  it("reads a 0.26.0 reconciliation without deviations as having none", () => {
    const read = readPhaseFileReconciliationFile("file-reconciliation.json", {
      $schema: schemaUrl("phase-file-reconciliation", "0.26.0"),
      ...beforeDeviations,
    });
    expect(Result.getOrThrow(read)).toEqual(validPersistedRecon);
  });

  it("lifts a 0.17.0 reconciliation's deleted planned file out of the missing list", () => {
    const read = readPhaseFileReconciliationFile("file-reconciliation.json", {
      $schema: schemaUrl("phase-file-reconciliation", "0.17.0"),
      ...beforeCorrections,
      missingPlannedCreate: ["src/gone.ts"],
      deletions: ["src/gone.ts"],
      hasDeviations: true,
    });
    const lifted = Result.getOrThrow(read);
    expect(lifted.missingPlannedCreate).toEqual([]);
    expect(lifted.deviations).toEqual([{ kind: "deleted", path: "src/gone.ts" }]);
    expect(lifted.reviewCorrections).toEqual([]);
  });

  it("refuses the current stamp without deviations", () => {
    expect(
      Result.isFailure(
        readPhaseFileReconciliationFile("file-reconciliation.json", stamped(beforeDeviations)),
      ),
    ).toBe(true);
  });

  it("refuses a current deviation of an unknown kind, a renamed one without from, or an extra key", () => {
    for (const deviation of [
      { kind: "moved", path: "src/a.ts" },
      { kind: "renamed", path: "src/a.ts" },
      { kind: "deleted", path: "src/a.ts", why: "gone" },
      { kind: "deleted", path: "" },
    ]) {
      const read = readPhaseFileReconciliationFile(
        "file-reconciliation.json",
        stamped({ ...validPersistedRecon, deviations: [deviation], hasDeviations: true }),
      );
      expect(Result.isFailure(read), JSON.stringify(deviation)).toBe(true);
    }
  });

  it("reads a 0.17.0 reconciliation lifted with reviewCorrections: []", () => {
    const read = readPhaseFileReconciliationFile("file-reconciliation.json", {
      $schema: schemaUrl("phase-file-reconciliation", "0.17.0"),
      ...beforeCorrections,
    });
    expect(Result.getOrThrow(read)).toEqual({ ...validPersistedRecon, reviewCorrections: [] });
  });

  it("reads a pre-schema reconciliation lifted with reviewCorrections: []", () => {
    const read = readPhaseFileReconciliationFile("file-reconciliation.json", beforeCorrections);
    expect(Result.getOrThrow(read).reviewCorrections).toEqual([]);
  });

  it("reads the current shape with its corrections", () => {
    const read = readPhaseFileReconciliationFile(
      "file-reconciliation.json",
      stamped({ ...validPersistedRecon, reviewCorrections: ["src/invoice.ts"] }),
    );
    expect(Result.getOrThrow(read).reviewCorrections).toEqual(["src/invoice.ts"]);
  });

  it("refuses the current stamp without reviewCorrections", () => {
    expect(
      Result.isFailure(
        readPhaseFileReconciliationFile("file-reconciliation.json", stamped(beforeCorrections)),
      ),
    ).toBe(true);
  });
});

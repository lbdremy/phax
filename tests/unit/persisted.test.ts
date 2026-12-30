import { readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  currentSchemaUrl,
  describeReportError,
  readBriefRecordFile,
  readBriefReport,
  readBriefRequestFile,
  readCodeReviewFile,
  readComplianceReviewFile,
  readDocumentSidecar,
  readGateAttributionFile,
  readGateReport,
  readPersisted,
  readPhaseFileReconciliationFile,
  readPhaxPlanFile,
  readPlanApprovalsFile,
  readPlanDocumentFile,
  readPlanRecordFile,
  readRecordManifestFile,
  readPhaseStatusFile,
  readRegistryFile,
  readRunStatusFile,
  readSchemaBornPersisted,
  readSpecApprovalsFile,
  readSpecDocumentFile,
  readSpecRecordFile,
  runStatusView,
  withSchemaUrl,
  type AnswerBounds,
  type MissingFact,
  type PersistedReadError,
  type PersistedSpec,
  type ReportError,
} from "../../src/schemas/persisted.js";
import { CURRENT_STAMPS, PHAX_RELEASE } from "../../src/schemas/release.js";
import { ANSWER_FORMATS } from "../../src/schemas/answerSchemas.js";
import { readTestStrategyText } from "../../src/domain/plan/testLineGrammar.js";
import { SURFACE_SUMMARY_PLACEHOLDER } from "../../src/schemas/specDocument.js";
import {
  FORMAT_IDS,
  compareReleases,
  schemaUrl,
  type FormatId,
} from "../../src/schemas/schemaUrl.js";
import {
  codeReviewV0_29_0Document,
  codeReviewV0_32_0Document,
  complianceReviewV0_17_0Document,
  complianceReviewV0_32_0Document,
  EXAMPLE_BASE,
  EXAMPLE_SURFACE_SUMMARY,
  heldPhaseRecordManifestDocument,
  latestPreSchema,
  phaxLatestPreSchema,
  preSchemaDocuments,
  validDocuments,
  versionOnePhaseRecordManifest,
  withKey,
  withSurfaceSummary,
  withoutSurfaceSummary,
  withoutKey,
  withModelReasons,
  withTestStrategyStrings,
  EXAMPLE_TEST_LINES,
  withoutGateProfile,
  withoutPhaseKinds,
  withoutPreambleQuestions,
  withOracleKeys,
  withOracleRole,
  withoutTestLines,
  type Doc,
} from "./schemasPackage/documents.js";
import type { PlanDocumentWithoutGateProfile } from "../../src/schemas/planDocument.js";

// Toy formats: a pre-schema shape with `version: 1`, and a current shape with
// a `$schema` string. Every document is made up.
const ToyPreSchema = Schema.Struct({ version: Schema.Literal(1), name: Schema.NonEmptyString });
const ToyCurrent = Schema.Struct({ $schema: Schema.String, name: Schema.NonEmptyString });

type Toy = { readonly name: string; readonly from: "current" | "pre-schema" };

const FILE = "/work/example-repo/toy.json";

function spec(
  overrides: Partial<PersistedSpec<typeof ToyCurrent.Type, typeof ToyPreSchema.Type, Toy>> = {},
): PersistedSpec<typeof ToyCurrent.Type, typeof ToyPreSchema.Type, Toy> & {
  readonly calls: { current: number; preSchema: number };
} {
  const calls = { current: 0, preSchema: 0 };
  const decodeCurrent = Schema.decodeUnknownResult(ToyCurrent, { reportInput: true });
  const decodePreSchema = Schema.decodeUnknownResult(ToyPreSchema, { reportInput: true });
  return {
    format: "registry",
    label: "toy document",
    file: FILE,
    decodeCurrent: (input) => {
      calls.current += 1;
      return decodeCurrent(input);
    },
    decodePreSchema: (input) => {
      calls.preSchema += 1;
      return decodePreSchema(input);
    },
    fromCurrent: (value) => ({ name: value.name, from: "current" }),
    fromPreSchema: (value) => Result.succeed({ name: value.name, from: "pre-schema" }),
    ...overrides,
    calls,
  };
}

function left<A>(result: Result.Result<A, PersistedReadError>): PersistedReadError {
  if (Result.isSuccess(result))
    throw new Error(`expected a refusal, got ${JSON.stringify(result)}`);
  return result.failure;
}

/**
 * A plan document with what an older shape lifts to: the preamble's empty
 * question arrays, a null `assignmentReason` on every phase, and each test
 * strategy string read as its test lines.
 */
function withEmptyQuestions(doc: Readonly<Record<string, unknown>>) {
  return {
    ...doc,
    preamble: { ...(doc["preamble"] as object), openQuestions: [], arbitratedQuestions: [] },
    phases: (doc["phases"] as Array<Record<string, unknown>>).map((phase) => ({
      ...withTestLines(phase),
      mode: "headless",
      acceptance: null,
      assignmentReason: null,
    })),
  };
}

/** A phase whose test strategy string is read as its test lines. */
function withTestLines(phase: Record<string, unknown>) {
  const text = phase["testStrategy"] as string;
  return { ...phase, testStrategy: readTestStrategyText(text).lines.map(({ line }) => line) };
}

/** `readPhaxPlanFile`'s plan, whatever shape it read: the lift the display readers take. */
const readPhaxPlan = (file: string, input: unknown) =>
  Result.map(readPhaxPlanFile(file, input), (read) => read.plan);

/** A plan document with every test line in `loop`. */
function withLoops(doc: Doc, loop: string): Doc {
  return {
    ...doc,
    phases: (doc["phases"] as Doc[]).map((phase) => ({
      ...phase,
      testStrategy: (phase["testStrategy"] as Doc[]).map((line) => ({ ...line, loop })),
    })),
  };
}

/** A phax-plan whose phases each hold one test line in `loop`. */
function phaxPlanWithLoop(loop: string): Doc {
  return {
    ...validDocuments["phax-plan"],
    phases: (validDocuments["phax-plan"]["phases"] as Doc[]).map((phase) => ({
      ...phase,
      testLines: [
        { guarantee: "g", size: "small", technique: "example", oracle: "o", loop, criterion: null },
      ],
    })),
  };
}

/** A record manifest document restamped at `release` of its own format. */
const phaseManifestStampedAt = (doc: Doc, release: string): Doc =>
  withKey(doc, "$schema", schemaUrl("phase-record-manifest", release));
const decisionManifestStampedAt = (doc: Doc, release: string): Doc =>
  withKey(doc, "$schema", schemaUrl("decision-record-manifest", release));

function right<A>(result: Result.Result<A, PersistedReadError>): A {
  if (Result.isFailure(result)) throw new Error(`expected a value, got ${result.failure.message}`);
  return result.success;
}

/**
 * A plan sidecar as phax lifts it before an operator names its gate profile:
 * an older sidecar's lift that passes every check, every recorded fact but the
 * profile it never recorded; a current one's document; otherwise the refusal
 * `readPlanDocumentFile` gives.
 */
function readLiftedPlan(
  file: string,
  input: unknown,
): Result.Result<PlanDocumentWithoutGateProfile, PersistedReadError> {
  const sidecar = readDocumentSidecar("plan", file, input);
  if (Result.isSuccess(sidecar) && sidecar.success.shape !== "current") {
    const { lift } = sidecar.success;
    if (lift.kind === "missing-gate-profile") return Result.succeed(lift.document);
  }
  return readPlanDocumentFile(file, input);
}

/** The current plan document phax writes, as an older shape carried it: no gate profile. */
const currentPlanWithoutGateProfile = (): Doc =>
  withoutGateProfile(validDocuments["plan-document"]);

describe("readPersisted", () => {
  it("refuses a non-object, naming the file", () => {
    for (const input of [null, [], "text", 3]) {
      const error = left(readPersisted(input, spec()));
      expect(error).toEqual({
        _tag: "PersistedReadError",
        file: FILE,
        format: "registry",
        reason: "unreadable",
        message: `${FILE}: a toy document is a JSON object`,
      });
    }
  });

  it("reads a $schema document only by the current decoder, even when the pre-schema decoder would accept it", () => {
    const toy = spec();
    const doc = { $schema: "https://example.test/toy.json", version: 1, name: "alpha" };
    expect(right(readPersisted(doc, toy))).toEqual({ name: "alpha", from: "current" });
    expect(toy.calls).toEqual({ current: 1, preSchema: 0 });
  });

  it("refuses a $schema document the current decoder rejects, naming the file and the violation", () => {
    const toy = spec();
    const doc = { $schema: "https://example.test/toy.json", version: 1, name: "" };
    const error = left(readPersisted(doc, toy));
    expect(error.message).toMatch(new RegExp(`^${FILE}: name: `));
    expect(toy.calls).toEqual({ current: 1, preSchema: 0 });
  });

  it("reads a document without $schema through the pre-schema decoder and its step", () => {
    const toy = spec();
    expect(right(readPersisted({ version: 1, name: "beta" }, toy))).toEqual({
      name: "beta",
      from: "pre-schema",
    });
    expect(toy.calls).toEqual({ current: 0, preSchema: 1 });
  });

  it("refuses a pre-schema document whose step reports a missing fact, naming the file and the fact", () => {
    const missing: MissingFact = { fact: "the run's branch" };
    const toy = spec({ fromPreSchema: () => Result.fail(missing) });
    const error = left(readPersisted({ version: 1, name: "gamma" }, toy));
    expect(error.message).toBe(
      `${FILE}: toy document written before $schema lacks the run's branch, which phax needs — not supported`,
    );
  });

  it("refuses a document without $schema that the pre-schema decoder rejects, naming the file and the violation", () => {
    const toy = spec();
    const error = left(readPersisted({ version: 2, name: "delta" }, toy));
    expect(error.message).toMatch(
      new RegExp(
        `^${FILE}: toy document without \\$schema is not in the pre-schema shape — older than the first release that writes \\$schema, or damaged \\(version: `,
      ),
    );
    expect(toy.calls).toEqual({ current: 0, preSchema: 1 });
  });

  it("never throws, even when a decoder sees an odd value", () => {
    expect(() => readPersisted(Object.create(null), spec())).not.toThrow();
  });
});

describe("readSchemaBornPersisted", () => {
  function bornSpec() {
    const calls = { current: 0 };
    const decodeCurrent = Schema.decodeUnknownResult(ToyCurrent, { reportInput: true });
    return {
      format: "plan-approval-record" as const,
      label: "toy record",
      file: FILE,
      decodeCurrent: (input: unknown) => {
        calls.current += 1;
        return decodeCurrent(input);
      },
      fromCurrent: (value: typeof ToyCurrent.Type): Toy => ({ name: value.name, from: "current" }),
      calls,
    };
  }

  it("refuses a non-object, naming the file", () => {
    for (const input of [null, [], "text", 3]) {
      expect(left(readSchemaBornPersisted(input, bornSpec()))).toEqual({
        _tag: "PersistedReadError",
        file: FILE,
        format: "plan-approval-record",
        reason: "unreadable",
        message: `${FILE}: a toy record is a JSON object`,
      });
    }
  });

  it("reads a $schema document by the current decoder", () => {
    const toy = bornSpec();
    const doc = { $schema: "https://example.test/toy.json", name: "alpha" };
    expect(right(readSchemaBornPersisted(doc, toy))).toEqual({ name: "alpha", from: "current" });
    expect(toy.calls).toEqual({ current: 1 });
  });

  it("refuses a document without $schema, naming the file, and tries no decoder", () => {
    const toy = bornSpec();
    const error = left(readSchemaBornPersisted({ version: 1, name: "beta" }, toy));
    expect(error.message).toBe(
      `${FILE}: toy record has no $schema — every toy record is written with one`,
    );
    expect(toy.calls).toEqual({ current: 0 });
  });

  it("refuses a document stamped newer than the running version, before decoding it", () => {
    const toy = bornSpec();
    const release = `${Number(PHAX_RELEASE.split(".")[0]) + 1}.0.0`;
    const doc = { $schema: schemaUrl("plan-approval-record", release), name: "gamma" };
    expect(left(readSchemaBornPersisted(doc, toy)).message).toBe(
      `${FILE}: toy record ${release} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`,
    );
    expect(toy.calls).toEqual({ current: 0 });
  });
});

describe("withSchemaUrl", () => {
  it("puts $schema first, naming the format at its current stamp", () => {
    const stamped = withSchemaUrl("registry", { runs: [] });
    expect(Object.keys(stamped)).toEqual(["$schema", "runs"]);
    expect(stamped.$schema).toBe(currentSchemaUrl("registry"));
    expect(stamped.$schema).toBe(
      `https://docs.phax.run/schemas/registry/${CURRENT_STAMPS.registry}.json`,
    );
  });

  // A format that last changed before the running version is stamped with that
  // earlier release; no stamp is ever above the running version.
  it.each(FORMAT_IDS)("stamps %s with its current stamp, not the running version", (id) => {
    expect(withSchemaUrl(id, {}).$schema).toBe(currentSchemaUrl(id));
    expect(currentSchemaUrl(id)).toBe(schemaUrl(id, CURRENT_STAMPS[id]));
    expect(compareReleases(CURRENT_STAMPS[id], PHAX_RELEASE)).toBeLessThanOrEqual(0);
  });

  it("keeps the value's own keys in their order", () => {
    expect(Object.keys(withSchemaUrl("run-status", { b: 1, a: 2 }))).toEqual(["$schema", "b", "a"]);
  });
});

describe("format readers", () => {
  it("readRegistryFile reads a pre-schema registry, dropping version", () => {
    const registry = right(
      readRegistryFile("/home/example/.phax/registry.json", preSchemaDocuments.registry),
    );
    const { version: _version, ...rest } = preSchemaDocuments.registry;
    expect(registry).toEqual(rest);
    expect(registry).not.toHaveProperty("version");
  });

  it("readRegistryFile reads a registry phax wrote, dropping $schema", () => {
    const registry = right(
      readRegistryFile("/home/example/.phax/registry.json", validDocuments.registry),
    );
    expect(registry).toEqual({ runs: preSchemaDocuments.registry["runs"] });
    expect(registry).not.toHaveProperty("$schema");
  });

  it("readRegistryFile reads a registry another release wrote in the same shape", () => {
    const doc = withKey(validDocuments.registry, "$schema", schemaUrl("registry", "0.1.0"));
    expect(right(readRegistryFile("registry.json", doc)).runs).toHaveLength(1);
  });

  it("readRegistryFile refuses a $schema registry the current decoder rejects, naming the file", () => {
    const file = "/home/example/.phax/registry.json";
    const doc = withKey(validDocuments.registry, "$schema", schemaUrl("run-status", "0.1.0"));
    const error = left(readRegistryFile(file, doc));
    expect(error.format).toBe("registry");
    expect(error.message).toMatch(new RegExp(`^${file}: .*\\$schema`));
    expect(error.message).not.toContain("without $schema");
  });

  it("readRegistryFile does not rescue a $schema registry with the pre-schema decoder", () => {
    const doc = withKey(preSchemaDocuments.registry, "$schema", "not a url");
    expect(Result.isFailure(readRegistryFile("registry.json", doc))).toBe(true);
  });

  it("readRegistryFile refuses a registry in no known shape, naming the file", () => {
    const file = "/home/example/.phax/registry.json";
    const error = left(readRegistryFile(file, withKey(preSchemaDocuments.registry, "version", 7)));
    expect(error.format).toBe("registry");
    expect(error.message).toMatch(new RegExp(`^${file}: run registry without \\$schema`));
  });

  it("run-status: reads the current shape as current and the pre-schema one as legacy, never lifted", () => {
    const file = "/home/example/.phax/runs/example.example-run/run-status.json";
    const preSchema = preSchemaDocuments["run-status"];
    const fromPreSchema = right(readRunStatusFile(file, preSchema));
    const fromCurrent = right(readRunStatusFile(file, validDocuments["run-status"]));
    expect(fromPreSchema).toEqual({ kind: "legacy", stamp: "pre-schema", status: preSchema });
    expect(fromCurrent).toEqual({
      kind: "current",
      status: withoutKey(validDocuments["run-status"], "$schema"),
    });
    // A command that only reads sees the same facts in both; only the current one has a hold.
    expect(runStatusView(fromCurrent)).toEqual({
      ...runStatusView(fromPreSchema),
      hold: { selection: "none" },
    });
    expect(runStatusView(fromPreSchema)).not.toHaveProperty("version");
    expect(runStatusView(fromCurrent)).not.toHaveProperty("$schema");
    expect(runStatusView(fromCurrent)).not.toHaveProperty("security");
    expect(runStatusView(fromCurrent)).not.toHaveProperty("providerPriority");

    // A stamp older than every frozen shape is read by the oldest stamped one.
    const another = withKey(
      validDocuments["run-status"],
      "$schema",
      schemaUrl("run-status", "0.1.0"),
    );
    expect(right(readRunStatusFile(file, another))).toMatchObject({
      kind: "legacy",
      stamp: "0.17.0",
    });

    const rejected = left(readRunStatusFile(file, withKey(preSchema, "state", "paused")));
    expect(rejected.format).toBe("run-status");
    expect(rejected.message).toMatch(new RegExp(`^${file}: run status without \\$schema`));

    const wrongUrl = withKey(
      validDocuments["run-status"],
      "$schema",
      schemaUrl("registry", "0.1.0"),
    );
    const refused = left(readRunStatusFile(file, wrongUrl));
    expect(refused.message).toMatch(new RegExp(`^${file}: .*\\$schema`));
    expect(refused.message).not.toContain("without $schema");
  });

  describe("run-status: hold, mode and priority", () => {
    const file = "/home/example/.phax/runs/example.example-run/run-status.json";

    it("reads a 0.17.0 run status in its own shape, with no hold", () => {
      const { $schema: _schema, hold: _hold, ...recorded } = validDocuments["run-status"];
      const older = { $schema: schemaUrl("run-status", "0.17.0"), ...recorded };
      const read = right(readRunStatusFile(file, older));
      expect(read).toMatchObject({ kind: "legacy", stamp: "0.17.0" });
      expect(runStatusView(read)).not.toHaveProperty("hold");
    });

    it.each(["hold", "security", "providerPriority"] as const)(
      "refuses a current-stamp run status without %s",
      (key) => {
        const without = withoutKey(validDocuments["run-status"], key);
        expect(left(readRunStatusFile(file, without)).message).toContain(key);
      },
    );
  });

  describe("phase-status: base", () => {
    const file = "/home/example/.phax/runs/example.example-run/phase-01/status.json";

    it("reads a status with base back unchanged, dropping $schema", () => {
      const { $schema: _schema, ...expected } = validDocuments["phase-status"];
      const status = right(readPhaseStatusFile(file, validDocuments["phase-status"]));
      expect(status).toEqual(expected);
      expect(status).toHaveProperty("base", EXAMPLE_BASE);
    });

    it("refuses a $schema status without base, naming the file", () => {
      const error = left(
        readPhaseStatusFile(file, withoutKey(validDocuments["phase-status"], "base")),
      );
      expect(error.format).toBe("phase-status");
      expect(error.message).toMatch(new RegExp(`^${file}: .*base`));
      expect(error.message).not.toContain("without $schema");
    });

    it("refuses a pre-schema status: it lacks base", () => {
      const error = left(readPhaseStatusFile(file, preSchemaDocuments["phase-status"]));
      expect(error.format).toBe("phase-status");
      expect(error.message).toBe(
        `${file}: phase status written before $schema lacks base, which phax needs — not supported`,
      );
    });

    it("refuses a base that is not a full commit sha", () => {
      const short = withKey(validDocuments["phase-status"], "base", "0123456");
      expect(left(readPhaseStatusFile(file, short)).message).toMatch(new RegExp(`^${file}: `));
    });
  });

  type StrictReader = (file: string, input: unknown) => Result.Result<object, PersistedReadError>;
  type StrictFormat =
    | "phax-plan"
    | "plan-approvals"
    | "spec-approvals"
    | "spec-document"
    | "plan-document";
  const RUN_DIR = "/home/example/.phax/runs/example.example-run";
  it.each<readonly [StrictFormat, StrictReader, string, string]>([
    ["phax-plan", readPhaxPlan, "phax-plan", `${RUN_DIR}/phax-plan.json`],
    ["plan-approvals", readPlanApprovalsFile, "plan approvals ledger", "docs/plans/approvals.json"],
    ["spec-approvals", readSpecApprovalsFile, "spec approvals ledger", "docs/specs/approvals.json"],
    ["spec-document", readSpecDocumentFile, "spec document", "docs/specs/2609230835-example.json"],
    ["plan-document", readLiftedPlan, "plan document", "docs/plans/2609230835-example-plan.json"],
  ])("%s: reads both shapes to the same in-memory value", (id, read, label, file) => {
    const expected = phaxLatestPreSchema(id);
    // The current document records a summary; the pre-schema one is lifted with the placeholder.
    // The current phax-plan records its test lines; the pre-schema one is never given any.
    // The current plan document and phax-plan declare their gate profile; the
    // pre-schema ones lift without one.
    const expectedCurrent =
      id === "spec-document"
        ? withSurfaceSummary(expected, EXAMPLE_SURFACE_SUMMARY)
        : id === "phax-plan"
          ? {
              ...expected,
              run: validDocuments["phax-plan"]["run"],
              phases: (expected["phases"] as Doc[]).map((p) => ({ ...p, testLines: [] })),
            }
          : id === "plan-document"
            ? { ...expected, run: validDocuments["plan-document"]["run"] }
            : expected;
    const fromPreSchema = right(read(file, preSchemaDocuments[id]));
    const fromCurrent = right(read(file, validDocuments[id]));
    expect(fromPreSchema).toEqual(expected);
    expect(fromCurrent).toEqual(expectedCurrent);
    expect(fromCurrent).not.toHaveProperty("$schema");
    expect(fromPreSchema).not.toHaveProperty("version");

    // Both shapes stay strict: an unknown key is refused, naming the file.
    const strictPre = left(read(file, withKey(preSchemaDocuments[id], "extra", true)));
    expect(strictPre.format).toBe(id);
    expect(strictPre.message).toMatch(new RegExp(`^${file}: ${label} without \\$schema`));
    const strictCurrent = left(read(file, withKey(validDocuments[id], "extra", true)));
    expect(strictCurrent.message).toMatch(new RegExp(`^${file}: `));
    expect(strictCurrent.message).not.toContain("without $schema");

    // A $schema document is never rescued by the pre-schema decoder.
    const both = left(
      read(file, withKey(preSchemaDocuments[id], "$schema", schemaUrl(id, "0.1.0"))),
    );
    expect(both.message).not.toContain("without $schema");
  });

  // A compliance review is read with the shape it was written in: an older
  // shape has no ledger and is never lifted with empty ones.
  describe("compliance-review: shape-tagged read", () => {
    const file = `${RUN_DIR}/compliance-review.json`;
    const ledgers = ["unplannedChanges", "unmetPromises"];
    const { $schema: _schema, ...currentReview } = validDocuments["compliance-review"];

    it("reads a current file as current, with both ledgers and an id on each finding", () => {
      const read = right(readComplianceReviewFile(file, validDocuments["compliance-review"]));
      expect(read.shape).toBe("current");
      expect(read.review).toEqual(currentReview);
      expect(read.review).not.toHaveProperty("$schema");
      expect(read.review).toHaveProperty("unplannedChanges");
      expect(read.review).toHaveProperty("unmetPromises");
      expect(read.review.perPhase[0]?.findings[0]).toHaveProperty("id", "C1");
    });

    it("reads a 0.32.0 file as 0.32.0: both ledgers, no id given by the reader", () => {
      const read = right(readComplianceReviewFile(file, complianceReviewV0_32_0Document));
      expect(read.shape).toBe("0.32.0");
      expect(read.review).not.toHaveProperty("$schema");
      expect(read.review).toHaveProperty("unplannedChanges");
      expect(read.review.perPhase[0]?.findings[0]).not.toHaveProperty("id");
    });

    it("refuses a current file whose finding has no id, naming it and the file", () => {
      const error = left(
        readComplianceReviewFile(file, {
          ...complianceReviewV0_32_0Document,
          $schema: validDocuments["compliance-review"]["$schema"],
        }),
      );
      expect(error.format).toBe("compliance-review");
      expect(error.message).toMatch(new RegExp(`^${file}: `));
      expect(error.message).toContain("perPhase[0].findings[0].id");
    });

    it("refuses a 0.32.0 file that carries a finding id", () => {
      const error = left(
        readComplianceReviewFile(file, {
          ...validDocuments["compliance-review"],
          $schema: complianceReviewV0_32_0Document["$schema"],
        }),
      );
      expect(error.message).toMatch(new RegExp(`^${file}: `));
      expect(error.message).toContain("perPhase[0].findings[0].id");
    });

    it("reads a 0.17.0 file as 0.17.0, with no ledger key", () => {
      const read = right(readComplianceReviewFile(file, complianceReviewV0_17_0Document));
      expect(read.shape).toBe("0.17.0");
      expect(read.review).toEqual(phaxLatestPreSchema("compliance-review"));
      for (const key of ledgers) expect(read.review).not.toHaveProperty(key);
      expect(read.review).not.toHaveProperty("$schema");
    });

    it("reads a pre-schema file as pre-schema, with no ledger key", () => {
      const read = right(readComplianceReviewFile(file, preSchemaDocuments["compliance-review"]));
      expect(read.shape).toBe("pre-schema");
      expect(read.review).toEqual(phaxLatestPreSchema("compliance-review"));
      for (const key of ledgers) expect(read.review).not.toHaveProperty(key);
      expect(read.review).not.toHaveProperty("version");
    });

    it.each(ledgers)("refuses a current file without %s, naming it and the file", (key) => {
      const error = left(
        readComplianceReviewFile(file, withoutKey(validDocuments["compliance-review"], key)),
      );
      expect(error.format).toBe("compliance-review");
      expect(error.message).toMatch(new RegExp(`^${file}: `));
      expect(error.message).toContain(key);
    });

    it.each(ledgers)("refuses a 0.17.0 file that carries %s", (key) => {
      const error = left(
        readComplianceReviewFile(file, withKey(complianceReviewV0_17_0Document, key, [])),
      );
      expect(error.message).toMatch(new RegExp(`^${file}: `));
      expect(error.message).toContain(key);
    });

    it("keeps the pre-schema read strict: an unknown key is refused naming the file", () => {
      const error = left(
        readComplianceReviewFile(file, withKey(preSchemaDocuments["compliance-review"], "x", 1)),
      );
      expect(error.message).toMatch(new RegExp(`^${file}: compliance review without \\$schema`));
    });

    it("refuses a current file with an unknown key", () => {
      const error = left(
        readComplianceReviewFile(file, withKey(validDocuments["compliance-review"], "extra", true)),
      );
      expect(error.message).toMatch(new RegExp(`^${file}: `));
      expect(error.message).not.toContain("without $schema");
    });
  });

  // A code review is read with the shape it was written in: an older shape has
  // no finding id, and its reader never gives it one.
  describe("code-review: shape-tagged read", () => {
    const file = `${RUN_DIR}/code-review.json`;
    const { $schema: _schema, ...currentReview } = validDocuments["code-review"];

    it("reads a current file as current, with an id on each finding", () => {
      const read = right(readCodeReviewFile(file, validDocuments["code-review"]));
      expect(read.shape).toBe("current");
      expect(read.review).toEqual(currentReview);
      expect(read.review).not.toHaveProperty("$schema");
      expect(read.review.findings[0]).toHaveProperty("id", "F1");
    });

    it.each([
      ["0.32.0", codeReviewV0_32_0Document],
      ["0.29.0", codeReviewV0_29_0Document],
    ] as const)("reads a %s file as that shape, findings without an id", (shape, document) => {
      const read = right(readCodeReviewFile(file, document));
      expect(read.shape).toBe(shape);
      expect(read.review).not.toHaveProperty("$schema");
      expect(read.review.findings).toHaveLength(1);
      expect(read.review.findings[0]).not.toHaveProperty("id");
    });

    it("refuses a current file whose finding has no id, naming it and the file", () => {
      const error = left(
        readCodeReviewFile(file, {
          ...codeReviewV0_32_0Document,
          $schema: validDocuments["code-review"]["$schema"],
        }),
      );
      expect(error.format).toBe("code-review");
      expect(error.message).toMatch(new RegExp(`^${file}: `));
      expect(error.message).toContain("findings[0].id");
    });

    it.each(["C1", "F0", "F", "f1", "F01"])(
      "refuses a current file with the finding id %s",
      (id) => {
        const [finding] = validDocuments["code-review"]["findings"] as Doc[];
        const error = left(
          readCodeReviewFile(file, {
            ...validDocuments["code-review"],
            findings: [{ ...finding, id }],
          }),
        );
        expect(error.message).toMatch(new RegExp(`^${file}: `));
        expect(error.message).toContain("F<n>");
      },
    );

    it("refuses a 0.32.0 file that carries a finding id", () => {
      const error = left(
        readCodeReviewFile(file, {
          ...validDocuments["code-review"],
          $schema: codeReviewV0_32_0Document["$schema"],
        }),
      );
      expect(error.message).toContain("findings[0].id");
    });

    it("refuses a file without $schema", () => {
      expect(left(readCodeReviewFile(file, currentReview)).message).toContain("$schema");
    });
  });

  describe("plan-document: completesSpec", () => {
    const file = "docs/plans/2609230835-example-plan.json";
    const specPath = "docs/specs/2609230835-example.md";

    it("steps a spec-less pre-schema sidecar to completesSpec: null", () => {
      expect(right(readLiftedPlan(file, preSchemaDocuments["plan-document"]))).toMatchObject({
        sourceSpec: null,
        completesSpec: null,
      });
    });

    it("refuses a pre-schema sidecar beside a spec path rather than invent completesSpec", () => {
      const beside = withKey(preSchemaDocuments["plan-document"], "sourceSpec", specPath);
      expect(left(readPlanDocumentFile(file, beside)).message).toBe(
        `${file}: plan document written before $schema lacks completesSpec, which phax needs — not supported`,
      );
    });

    it("refuses a $schema sidecar written before completesSpec (0.17.0–0.19.x)", () => {
      const { completesSpec: _unrecorded, ...older } = withoutPreambleQuestions(
        validDocuments["plan-document"],
      );
      const refused = left(
        readPlanDocumentFile(file, withKey(older, "$schema", schemaUrl("plan-document", "0.19.0"))),
      );
      expect(refused.message).toBe(`${file}: completesSpec: is missing`);
    });

    it("reads a current sidecar beside a spec path with its boolean", () => {
      const current = {
        ...validDocuments["plan-document"],
        sourceSpec: specPath,
        completesSpec: false,
      };
      expect(right(readPlanDocumentFile(file, current))).toMatchObject({
        sourceSpec: specPath,
        completesSpec: false,
      });
    });
  });

  // Literal frozen stamps: these sidecars are the shapes phax wrote before
  // questions were arbitrated, whatever release is current.
  describe("spec-document: lifted by the rationale marker", () => {
    const file = "docs/specs/2609251400-plan-prune.json";
    const options = [
      { id: "keep-10", label: "ten runs", abandons: "older trajectories" },
      { id: "keep-20", label: "twenty runs", abandons: "a small archive" },
    ];
    const marked = {
      id: "Q1",
      question: "How many runs are kept? (Decided by the author on 2026-09-28; not reopened.)",
      options,
      recommendation: "keep-20",
      rationale: "Decided by the author on 2026-09-28, against the previous recommendation.",
    };
    const unmarked = {
      id: "Q2",
      question: "Is pruning manual? (Decided by the author on 2026-09-29; not reopened.)",
      options,
      recommendation: "keep-10",
      rationale: "ten matches the default keep",
    };
    const older = withKey(
      withKey(
        withoutKey(withoutSurfaceSummary(validDocuments["spec-document"]), "arbitratedQuestions"),
        "openQuestions",
        [marked, unmarked],
      ),
      "$schema",
      schemaUrl("spec-document", "0.17.0"),
    );
    const lifted = {
      ...withSurfaceSummary(withoutKey(older, "$schema"), SURFACE_SUMMARY_PLACEHOLDER),
      openQuestions: [unmarked],
      arbitratedQuestions: [
        {
          ...marked,
          verdict: {
            kind: "lifted",
            chosen: "keep-20",
            abandoned: ["keep-10"],
            why: marked.rationale,
            at: "2026-09-28",
            by: { kind: "unattributed" },
          },
          history: [],
        },
      ],
    };

    it("lifts a sidecar stamped 0.17.0", () => {
      expect(right(readSpecDocumentFile(file, older))).toEqual(lifted);
    });

    it("lifts a sidecar written before $schema by the same rule", () => {
      const preSchema = withKey(withoutKey(older, "$schema"), "version", 1);
      expect(right(readSpecDocumentFile(file, preSchema))).toEqual(lifted);
    });

    it("refuses a 0.17.0 sidecar carrying arbitratedQuestions, naming the file", () => {
      const refused = left(readSpecDocumentFile(file, withKey(older, "arbitratedQuestions", [])));
      expect(refused.message).toMatch(new RegExp(`^${file}: arbitratedQuestions: is unexpected`));
    });

    it("reports the stamped shape and the frozen value", () => {
      expect(right(readDocumentSidecar("spec", file, older))).toEqual({
        kind: "spec",
        shape: "0.17.0",
        document: lifted,
        older: withoutKey(older, "$schema"),
      });
      const preSchema = withKey(withoutKey(older, "$schema"), "version", 1);
      expect(right(readDocumentSidecar("spec", file, preSchema))).toMatchObject({
        shape: "pre-schema",
        older: withoutKey(older, "$schema"),
      });
      expect(right(readDocumentSidecar("spec", file, validDocuments["spec-document"]))).toEqual({
        kind: "spec",
        shape: "current",
        document: withoutKey(validDocuments["spec-document"], "$schema"),
      });
    });

    // The 0.25.0 sidecar already carries its questions: they are kept as
    // recorded, and only the summary is lifted.
    it("reads a sidecar stamped 0.25.0 as shape 0.25.0, with the placeholder on every element", () => {
      const v0_25_0 = withKey(
        withoutSurfaceSummary(validDocuments["spec-document"]),
        "$schema",
        schemaUrl("spec-document", "0.25.0"),
      );
      const recorded = withoutKey(v0_25_0, "$schema");
      const expected = withSurfaceSummary(recorded, SURFACE_SUMMARY_PLACEHOLDER);
      expect(right(readSpecDocumentFile(file, v0_25_0))).toEqual(expected);
      expect(right(readDocumentSidecar("spec", file, v0_25_0))).toEqual({
        kind: "spec",
        shape: "0.25.0",
        document: expected,
        older: recorded,
      });
    });

    it("refuses a 0.25.0 sidecar carrying a summary, naming the file", () => {
      const v0_25_0 = withKey(
        validDocuments["spec-document"],
        "$schema",
        schemaUrl("spec-document", "0.25.0"),
      );
      expect(left(readSpecDocumentFile(file, v0_25_0)).message).toMatch(
        new RegExp(`^${file}: surface\\[0\\]\\.summary: is unexpected`),
      );
    });
  });

  describe("plan-document: lifted with empty preamble questions", () => {
    const file = "docs/plans/2609251400-plan-prune-plan.json";
    const specPath = "docs/specs/2609251400-plan-prune.md";
    const v0_20_0 = withKey(
      withoutPreambleQuestions({
        ...validDocuments["plan-document"],
        sourceSpec: specPath,
        completesSpec: true,
      }),
      "$schema",
      schemaUrl("plan-document", "0.20.0"),
    );

    it("lifts a sidecar stamped 0.20.0", () => {
      expect(right(readLiftedPlan(file, v0_20_0))).toEqual(
        withEmptyQuestions(withoutKey(v0_20_0, "$schema")),
      );
    });

    // No shape before the current one recorded a gate profile, and phax never
    // invents one: the reader of a current document refuses every older sidecar
    // whose lift passes, naming run.gateProfile.
    it("refuses, as a current document, every older sidecar whose lift passes, naming run.gateProfile", () => {
      const v0_38_0 = withKey(
        currentPlanWithoutGateProfile(),
        "$schema",
        schemaUrl("plan-document", "0.38.0"),
      );
      for (const older of [v0_20_0, v0_38_0, preSchemaDocuments["plan-document"]]) {
        expect(left(readPlanDocumentFile(file, older)).message).toBe(
          `${file}: the plan declares no gate profile (run.gateProfile)`,
        );
      }
      expect(right(readDocumentSidecar("plan", file, v0_38_0))).toEqual({
        kind: "plan",
        shape: "0.38.0",
        lift: { kind: "missing-gate-profile", document: withoutKey(v0_38_0, "$schema") },
        older: withoutKey(v0_38_0, "$schema"),
      });
    });

    it("lifts a sidecar stamped 0.25.0 with each modelReason carried over as assignmentReason", () => {
      const reasoned = withKey(
        withModelReasons({
          ...validDocuments["plan-document"],
          phases: (validDocuments["plan-document"]["phases"] as Doc[]).map((phase, i) => ({
            ...phase,
            assignmentReason: i === 0 ? "Designs a state machine." : null,
          })),
        }),
        "$schema",
        schemaUrl("plan-document", "0.25.0"),
      );
      const lifted = right(readLiftedPlan(file, reasoned));
      expect(lifted).toEqual({
        ...withoutKey(reasoned, "$schema"),
        phases: (reasoned["phases"] as Doc[]).map(({ modelReason, model, effort, ...phase }) => ({
          ...withTestLines(phase),
          mode: "headless",
          acceptance: null,
          assignmentReason: modelReason,
          model,
          effort,
        })),
      });
      expect(lifted.phases.map((phase) => phase.assignmentReason)).toContain(
        "Designs a state machine.",
      );
      expect(JSON.stringify(lifted)).not.toContain("modelReason");
      const sidecar = right(readDocumentSidecar("plan", file, reasoned));
      expect(sidecar).toMatchObject({
        kind: "plan",
        shape: "0.25.0",
        older: withoutKey(reasoned, "$schema"),
      });
    });

    it("lifts a sidecar stamped 0.26.0 whose test strategies follow the line format to their lines", () => {
      const v0_26_0 = withKey(
        withTestStrategyStrings(validDocuments["plan-document"]),
        "$schema",
        schemaUrl("plan-document", "0.26.0"),
      );
      const read = right(readDocumentSidecar("plan", file, v0_26_0));
      expect(read).toEqual({
        kind: "plan",
        shape: "0.26.0",
        lift: {
          kind: "missing-gate-profile",
          document: withoutKey(currentPlanWithoutGateProfile(), "$schema"),
        },
        older: withoutKey(v0_26_0, "$schema"),
      });
      expect(right(readLiftedPlan(file, v0_26_0))).toEqual(
        withoutKey(currentPlanWithoutGateProfile(), "$schema"),
      );
    });

    it("reads a 0.26.0 sidecar holding a prose test strategy, its lift refused at the first departing line", () => {
      const phases = validDocuments["plan-document"]["phases"] as Doc[];
      const prose = withKey(
        withTestStrategyStrings({
          ...validDocuments["plan-document"],
          phases: phases.map((phase) => ({ ...phase, testStrategy: [] })),
        }),
        "$schema",
        schemaUrl("plan-document", "0.26.0"),
      );
      const proseWithText = {
        ...prose,
        phases: (prose["phases"] as Doc[]).map((phase) => ({
          ...phase,
          testStrategy: "Write the store test first.\nThen the command.",
        })),
      };
      const read = right(readDocumentSidecar("plan", file, proseWithText));
      expect(read).toMatchObject({
        shape: "0.26.0",
        lift: {
          kind: "refused",
          phase: "phase-01",
          departure: {
            line: 1,
            text: "Write the store test first. Then the command.",
            kind: "format",
          },
        },
      });
      expect(left(readPlanDocumentFile(file, proseWithText)).message).toBe(
        `${file}: phase-01 testStrategy cannot be read as test lines: test line 1 departs from the format: "Write the store test first. Then the command."`,
      );
    });

    it("lifts a 0.25.0 sidecar whose lines are formatted with every modelReason as assignmentReason, and refuses a prose one", () => {
      const reasoned = withKey(
        withModelReasons(validDocuments["plan-document"]),
        "$schema",
        schemaUrl("plan-document", "0.25.0"),
      );
      const lifted = right(readDocumentSidecar("plan", file, reasoned));
      expect(lifted.shape !== "current" && lifted.lift.kind).toBe("missing-gate-profile");
      const prose = {
        ...reasoned,
        phases: (reasoned["phases"] as Doc[]).map((phase) => ({ ...phase, testStrategy: "Unit." })),
      };
      const refused = right(readDocumentSidecar("plan", file, prose));
      expect(refused.shape !== "current" && refused.lift).toEqual({
        kind: "refused",
        phase: "phase-01",
        departure: { line: 1, text: "Unit.", kind: "format" },
      });
    });

    it("names the phase and the line when a current sidecar's test line is refused", () => {
      const phases = validDocuments["plan-document"]["phases"] as Doc[];
      const { loop: _loop, ...noLoop } = EXAMPLE_TEST_LINES[0];
      const broken = {
        ...validDocuments["plan-document"],
        phases: phases.map((phase) => ({
          ...phase,
          testStrategy: [EXAMPLE_TEST_LINES[0], noLoop],
        })),
      };
      expect(left(readPlanDocumentFile(file, broken)).message).toBe(
        `${file}: phase-01 test line 2 loop: is missing`,
      );
    });

    // The test line loop `oracle` became `acceptance` at 0.33.0: a sidecar stamped
    // 0.28.0 or 0.32.0 is read by its frozen decoder, which still states the
    // old loop, and lifted through src/schemas/acceptanceLift.ts.
    // Its phases carry the `oracle` key too, renamed `acceptance` at 0.33.0.
    const withOldLoops = (doc: Doc): Doc => withOracleKeys(withLoops(doc, "oracle"));

    it.each([
      ["0.32.0", "0.32.0"],
      ["0.28.0", "0.28.0"],
      ["0.31.0", "0.28.0"],
    ])(
      "lifts a sidecar stamped %s, shape %s, with the loop oracle read as acceptance",
      (release, shape) => {
        const older = withKey(
          withOldLoops(validDocuments["plan-document"]),
          "$schema",
          schemaUrl("plan-document", release),
        );
        const sidecar = right(readDocumentSidecar("plan", file, older));
        expect(sidecar).toMatchObject({ kind: "plan", shape, older: withoutKey(older, "$schema") });
        const lifted = right(readLiftedPlan(file, older));
        expect(lifted).toEqual(
          withoutKey(withLoops(currentPlanWithoutGateProfile(), "acceptance"), "$schema"),
        );
        // The value the frozen decoder read keeps the loop it was written with.
        if (sidecar.kind !== "plan" || sidecar.shape === "current") throw new Error("not older");
        expect(JSON.stringify(sidecar.older)).toContain('"loop":"oracle"');
      },
    );

    // A 0.26.0 test strategy is text, read by the grammar as a section written
    // before 0.33.0: its loop `oracle` is read as `acceptance`, not refused.
    it("lifts a 0.26.0 sidecar whose test strategy states the loop oracle, reading it as acceptance", () => {
      const strings = withTestStrategyStrings(validDocuments["plan-document"]);
      const v0_26_0 = withKey(
        {
          ...strings,
          phases: (strings["phases"] as Doc[]).map((phase) => ({
            ...phase,
            testStrategy: String(phase["testStrategy"]).replaceAll(" · in-phase", " · oracle"),
          })),
        },
        "$schema",
        schemaUrl("plan-document", "0.26.0"),
      );
      const lifted = right(readLiftedPlan(file, v0_26_0));
      const lines = lifted.phases.flatMap((phase) => phase.testStrategy);
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.every((l) => l.loop === "acceptance")).toBe(true);
    });

    it("keeps the loop in-phase, and every other fact, when a 0.32.0 sidecar lifts", () => {
      const older = withKey(
        withOracleKeys(validDocuments["plan-document"]),
        "$schema",
        schemaUrl("plan-document", "0.32.0"),
      );
      expect(right(readLiftedPlan(file, older))).toEqual(
        withoutKey(currentPlanWithoutGateProfile(), "$schema"),
      );
    });

    it("refuses the loop acceptance in a 0.32.0 sidecar and the loop oracle in a current one, naming the file, phase and line", () => {
      const acceptance = withKey(
        withOracleKeys({
          ...validDocuments["plan-document"],
          phases: (validDocuments["plan-document"]["phases"] as Doc[]).map((phase) => ({
            ...phase,
            testStrategy: (phase["testStrategy"] as Doc[]).map((line) => ({
              ...line,
              loop: "acceptance",
            })),
          })),
        }),
        "$schema",
        schemaUrl("plan-document", "0.32.0"),
      );
      expect(left(readPlanDocumentFile(file, acceptance)).message).toBe(
        `${file}: phase-01 test line 1 loop: Expected "oracle" | "in-phase", actual "acceptance"`,
      );
      expect(
        left(readPlanDocumentFile(file, withLoops(validDocuments["plan-document"], "oracle")))
          .message,
      ).toBe(
        `${file}: phase-01 test line 1 loop: Expected "acceptance" | "in-phase", actual "oracle"`,
      );
    });

    it("refuses a 0.25.0 sidecar that carries assignmentReason, naming the file", () => {
      const refused = left(
        readPlanDocumentFile(
          file,
          withKey(currentPlanWithoutGateProfile(), "$schema", schemaUrl("plan-document", "0.25.0")),
        ),
      );
      expect(refused.message).toContain(file);
      expect(refused.message).toContain("modelReason");
    });

    it("lifts a sidecar written before $schema with sourceSpec: null, with completesSpec: null", () => {
      expect(right(readLiftedPlan(file, preSchemaDocuments["plan-document"]))).toEqual(
        latestPreSchema("plan-document"),
      );
    });

    it("refuses a 0.20.0 sidecar carrying preamble questions, naming the file", () => {
      const preamble = v0_20_0["preamble"] as object;
      const refused = left(
        readPlanDocumentFile(
          file,
          withKey(v0_20_0, "preamble", { ...preamble, openQuestions: [] }),
        ),
      );
      expect(refused.message).toMatch(
        new RegExp(`^${file}: preamble\\.openQuestions: is unexpected`),
      );
    });

    it("reports the stamped shape and the frozen value", () => {
      expect(right(readDocumentSidecar("plan", file, v0_20_0))).toEqual({
        kind: "plan",
        shape: "0.20.0",
        lift: {
          kind: "missing-gate-profile",
          document: withEmptyQuestions(withoutKey(v0_20_0, "$schema")),
        },
        older: withoutKey(v0_20_0, "$schema"),
      });
      const { version: _version, ...preSchema } = preSchemaDocuments["plan-document"];
      expect(
        right(readDocumentSidecar("plan", file, preSchemaDocuments["plan-document"])),
      ).toMatchObject({ shape: "pre-schema", older: { ...preSchema, completesSpec: null } });
      expect(
        right(readDocumentSidecar("plan", file, validDocuments["plan-document"])),
      ).toMatchObject({ kind: "plan", shape: "current" });
    });

    it("refuses, through the shape-reporting reader too, a plan stamped 0.19.0 and one written before $schema that names a spec", () => {
      const { completesSpec: _unrecorded, ...v0_19_0 } = withKey(
        v0_20_0,
        "$schema",
        schemaUrl("plan-document", "0.19.0"),
      );
      expect(left(readDocumentSidecar("plan", file, v0_19_0)).message).toBe(
        `${file}: completesSpec: is missing`,
      );
      const beside = withKey(preSchemaDocuments["plan-document"], "sourceSpec", specPath);
      expect(left(readDocumentSidecar("plan", file, beside)).message).toContain(
        "lacks completesSpec",
      );
    });
  });

  it.each<readonly ["phase-record-manifest" | "authoring-record-manifest", string, string]>([
    ["phase-record-manifest", "phase record manifest", "run-0001/phase-01/record.json"],
    ["authoring-record-manifest", "authoring record manifest", "authoring/auth-0001/record.json"],
  ])(
    "readRecordManifestFile reads both %s shapes to the same in-memory value",
    (id, label, file) => {
      const { version: _version, ...recorded } = preSchemaDocuments[id];
      // A pre-schema authoring session was never retried and recorded no routing: it
      // upgrades with retry none, routing null and doctrine null (not recorded). The
      // current one names the routing and the doctrine phax wrote.
      // A pre-schema phase manifest predates oracle phases, stops, userConfig,
      // the gate profile and the finish: it upgrades with acceptance null, mode
      // headless, stop null, userConfig loaded, gateProfile null and finish null
      // (not recorded). The current one names the profile and the finish phax wrote.
      const expected =
        id === "authoring-record-manifest"
          ? { ...recorded, retry: "none", routing: null, doctrine: null }
          : {
              ...recorded,
              userConfig: "loaded",
              gateProfile: null,
              finish: null,
              acceptance: null,
              mode: "headless",
              stop: null,
            };
      const fromPreSchema = right(readRecordManifestFile(file, preSchemaDocuments[id]));
      const fromCurrent = right(readRecordManifestFile(file, validDocuments[id]));
      expect(fromPreSchema).toEqual(expected);
      expect(fromCurrent).toEqual(
        id === "authoring-record-manifest"
          ? {
              ...expected,
              routing: validDocuments[id]["routing"],
              doctrine: validDocuments[id]["doctrine"],
            }
          : { ...expected, gateProfile: "standard", finish: { id: null } },
      );
      expect(fromCurrent).not.toHaveProperty("$schema");
      expect(fromPreSchema).not.toHaveProperty("version");

      // Both shapes stay strict: an unknown key is refused, naming the file.
      const strictPre = left(readRecordManifestFile(file, withKey(preSchemaDocuments[id], "x", 1)));
      expect(strictPre.format).toBe(id);
      expect(strictPre.message).toMatch(new RegExp(`^${file}: ${label} without \\$schema`));
      const strictCurrent = left(readRecordManifestFile(file, withKey(validDocuments[id], "x", 1)));
      expect(strictCurrent.message).toMatch(new RegExp(`^${file}: `));
      expect(strictCurrent.message).not.toContain("without $schema");

      // A $schema manifest is never rescued by the pre-schema decoder.
      const both = left(
        readRecordManifestFile(
          file,
          withKey(preSchemaDocuments[id], "$schema", currentSchemaUrl(id)),
        ),
      );
      expect(both.message).not.toContain("without $schema");
    },
  );

  it("readRecordManifestFile keeps an authoring manifest's kind and never invents a sourceSha", () => {
    const { sourceSha: _sha, ...uncommitted } = validDocuments["authoring-record-manifest"];
    const manifest = right(readRecordManifestFile("authoring/auth-0001/record.json", uncommitted));
    expect(manifest).toMatchObject({ kind: "authoring" });
    expect(manifest).not.toHaveProperty("sourceSha");
  });

  // Found by the property tests: a record manifest dispatches on its `kind`, so a stamp newer
  // than this phax whose body lacks the kind (or names another) was refused for the kind, not
  // for the release.
  it.each([
    "phase-record-manifest",
    "authoring-record-manifest",
    "decision-record-manifest",
    "review-record-manifest",
    "revision-record-manifest",
  ] as const)(
    "readRecordManifestFile refuses a %s stamped above this phax, naming the release, whatever its kind",
    (id) => {
      const [major] = PHAX_RELEASE.split(".").map(Number) as [number];
      const release = `${major + 1}.0.0`;
      for (const body of [{}, { kind: "review" }, { kind: "decision" }, { kind: "made-up" }]) {
        const error = left(
          readRecordManifestFile("run-0001/phase-01/record.json", {
            $schema: schemaUrl(id, release),
            ...body,
          }),
        );
        expect(error.format).toBe(id);
        expect(error.message).toContain(`${release} is newer than this phax (${PHAX_RELEASE})`);
      }
    },
  );

  it("readRecordManifestFile refuses a version-1 phase manifest, naming the file", () => {
    const file = "run-0001/phase-01/record.json";
    const error = left(readRecordManifestFile(file, versionOnePhaseRecordManifest));
    expect(error.format).toBe("phase-record-manifest");
    expect(error.message).toMatch(
      new RegExp(
        `^${file}: phase record manifest without \\$schema is not in the pre-schema shape — older than the first release that writes \\$schema, or damaged`,
      ),
    );
  });

  it("readRecordManifestFile lifts a manifest stamped 0.17.0 to acceptance null, mode headless, stop null, userConfig loaded and gateProfile null, and refuses a current one without any of them", () => {
    const file = "run-0001/phase-01/record.json";
    const unstopped = withoutKey(
      withoutKey(
        withoutKey(
          withoutKey(withoutKey(validDocuments["phase-record-manifest"], "mode"), "stop"),
          "userConfig",
        ),
        "gateProfile",
      ),
      "finish",
    );
    const older = withKey(
      withoutKey(unstopped, "acceptance"),
      "$schema",
      schemaUrl("phase-record-manifest", "0.17.0"),
    );
    expect(right(readRecordManifestFile(file, older))).toMatchObject({
      userConfig: "loaded",
      gateProfile: null,
      finish: null,
      acceptance: null,
      mode: "headless",
      stop: null,
    });
    expect(right(readRecordManifestFile(file, older))).not.toHaveProperty("$schema");

    // q-dev-records: a current-stamped manifest without mode, stop, userConfig, gateProfile or
    // finish stays refused.
    for (const key of ["acceptance", "mode", "stop", "userConfig", "gateProfile", "finish"]) {
      const current = withoutKey(validDocuments["phase-record-manifest"], key);
      expect(left(readRecordManifestFile(file, current)).format).toBe("phase-record-manifest");
    }
  });

  describe("readRecordManifestFile: userConfig", () => {
    const file = "run-0001/phase-01/record.json";
    const current = validDocuments["phase-record-manifest"];
    const expected = {
      ...withoutKey(current, "$schema"),
      userConfig: "loaded",
      gateProfile: null,
      finish: null,
    };
    const withoutUserConfig = withoutKey(
      withoutKey(withoutKey(current, "userConfig"), "gateProfile"),
      "finish",
    );
    const stamped = phaseManifestStampedAt;
    const unstopped = withoutKey(
      withoutKey(withoutKey(withoutUserConfig, "acceptance"), "mode"),
      "stop",
    );

    // One raw manifest per earlier shape, each in its frozen shape.
    it.each<readonly [string, Doc]>([
      ["pre-schema", preSchemaDocuments["phase-record-manifest"]],
      ["0.17.0", stamped(unstopped, "0.17.0")],
      ["0.26.0", stamped(withOracleRole(withoutUserConfig), "0.26.0")],
      ["0.30.0", stamped(withOracleRole(withoutUserConfig), "0.30.0")],
      ["0.33.0", stamped(withoutUserConfig, "0.33.0")],
    ])("reads a %s manifest as current, with userConfig loaded after provider", (name, raw) => {
      const manifest = right(readRecordManifestFile(file, raw));
      expect(manifest).toMatchObject({ userConfig: "loaded", provider: "claude-code" });
      expect(manifest).not.toHaveProperty("$schema");
      expect(manifest).not.toHaveProperty("version");
      const keys = Object.keys(manifest);
      expect(keys[keys.indexOf("provider") + 1]).toBe("userConfig");
      // Every other field is as the existing lift gives it.
      if (name !== "pre-schema" && name !== "0.17.0") expect(manifest).toEqual(expected);
    });

    it("keeps the userConfig a current manifest recorded", () => {
      for (const userConfig of ["excluded", "loaded"]) {
        expect(
          right(readRecordManifestFile(file, withKey(current, "userConfig", userConfig))),
        ).toMatchObject({ userConfig });
      }
    });

    it("refuses an unknown userConfig, naming the file", () => {
      const error = left(readRecordManifestFile(file, withKey(current, "userConfig", "partial")));
      expect(error.format).toBe("phase-record-manifest");
      expect(error.message).toMatch(new RegExp(`^${file}: `));
    });

    it("refuses a userConfig in a frozen 0.33.0 manifest, where it was never written", () => {
      expect(left(readRecordManifestFile(file, stamped(current, "0.33.0"))).format).toBe(
        "phase-record-manifest",
      );
    });
  });

  describe("readRecordManifestFile: gateProfile", () => {
    const file = "run-0001/phase-01/record.json";
    const current = validDocuments["phase-record-manifest"];
    const unprofiled = withoutKey(withoutKey(current, "gateProfile"), "finish");
    const unconfigured = withoutKey(unprofiled, "userConfig");
    const stamped = phaseManifestStampedAt;
    const unstopped = withoutKey(
      withoutKey(withoutKey(unconfigured, "acceptance"), "mode"),
      "stop",
    );

    // One raw manifest per earlier shape: each reads with the profile not
    // recorded, never a guessed id, and its bytes stay as they were.
    it.each<readonly [string, Doc]>([
      ["pre-schema", preSchemaDocuments["phase-record-manifest"]],
      ["0.17.0", stamped(unstopped, "0.17.0")],
      ["0.26.0", stamped(withOracleRole(unconfigured), "0.26.0")],
      ["0.30.0", stamped(withOracleRole(unconfigured), "0.30.0")],
      ["0.33.0", stamped(unconfigured, "0.33.0")],
      ["0.34.0", stamped(unprofiled, "0.34.0")],
    ])("reads a %s manifest with gateProfile null right after userConfig", (name, raw) => {
      const bytes = JSON.stringify(raw);
      const manifest = right(readRecordManifestFile(file, raw));
      expect(manifest).toHaveProperty("gateProfile", null);
      const keys = Object.keys(manifest);
      expect(keys[keys.indexOf("userConfig") + 1]).toBe("gateProfile");
      if (name !== "pre-schema" && name !== "0.17.0") {
        expect(manifest).toEqual({
          ...withoutKey(current, "$schema"),
          gateProfile: null,
          finish: null,
        });
      }
      expect(JSON.stringify(raw)).toBe(bytes);
    });

    it("keeps the gate profile a current manifest recorded, a string or null", () => {
      for (const gateProfile of ["light", null]) {
        expect(
          right(readRecordManifestFile(file, withKey(current, "gateProfile", gateProfile))),
        ).toMatchObject({ gateProfile });
      }
    });

    it("refuses an empty gateProfile, naming the file", () => {
      const error = left(readRecordManifestFile(file, withKey(current, "gateProfile", "")));
      expect(error.format).toBe("phase-record-manifest");
      expect(error.message).toMatch(new RegExp(`^${file}: `));
    });

    it("refuses a gateProfile in a frozen 0.34.0 manifest, where it was never written", () => {
      expect(left(readRecordManifestFile(file, stamped(current, "0.34.0"))).format).toBe(
        "phase-record-manifest",
      );
    });
  });

  describe("readRecordManifestFile: decision failure", () => {
    const file = "decision/2610160930-example/01/record.json";
    const failed = withKey(
      withKey(withoutKey(validDocuments["decision-record-manifest"], "commit"), "commit", null),
      "outcome",
      "failed",
    );
    const stamped = decisionManifestStampedAt;

    it("reads a manifest stamped 0.30.0 unchanged but for $schema and its doctrine, lifted", () => {
      // The frozen shape names its doctrine as a skill or a file with a fingerprint.
      const frozenDoctrine = [
        { kind: "skill", name: "phax-decide-spec", source: "bundled", fingerprint: "a".repeat(64) },
        { kind: "file", path: "docs/doctrine/spec.md", fingerprint: "b".repeat(64) },
      ];
      const old = stamped(
        withKey(withKey(failed, "failure", "usage-limit"), "doctrine", frozenDoctrine),
        "0.30.0",
      );
      expect(right(readRecordManifestFile(file, old))).toEqual({
        ...withoutKey(old, "$schema"),
        doctrine: failed["doctrine"],
      });
    });

    it("reads not-authenticated in a current manifest and refuses it in a 0.30.0 one", () => {
      const doc = withKey(failed, "failure", "not-authenticated");
      expect(right(readRecordManifestFile(file, doc))).toMatchObject({
        failure: "not-authenticated",
      });
      expect(left(readRecordManifestFile(file, stamped(doc, "0.30.0"))).format).toBe(
        "decision-record-manifest",
      );
    });
  });

  it("readRecordManifestFile reads each stop variant, and refuses a stop with an extra key", () => {
    const file = "run-0001/phase-01/record.json";
    const held = heldPhaseRecordManifestDocument;
    const stop = held["stop"] as Doc;
    const closedBy = stop["closedBy"];
    const sessions = stop["sessions"];
    const variants = [
      stop,
      { cause: "held", outcome: "unchanged", closedBy, sessions: [] },
      { cause: "declared", outcome: "corrected", closedBy, sessions },
      { cause: "declared", outcome: "unchanged", closedBy, sessions: [] },
    ];
    for (const variant of variants) {
      expect(right(readRecordManifestFile(file, withKey(held, "stop", variant)))).toMatchObject({
        stop: variant,
      });
    }
    expect(
      left(readRecordManifestFile(file, withKey(held, "stop", withKey(stop, "note", "x")))).format,
    ).toBe("phase-record-manifest");
    expect(
      left(
        readRecordManifestFile(
          file,
          withKey(held, "stop", { ...(variants[3] as Doc), reviewCommit: "2".repeat(40) }),
        ),
      ).format,
    ).toBe("phase-record-manifest");
  });

  it("readRecordManifestFile refuses a stop session whose id is unsafe to join into a path", () => {
    const file = "run-0001/phase-01/record.json";
    const held = heldPhaseRecordManifestDocument;
    const stop = held["stop"] as Doc;
    const [first] = stop["sessions"] as readonly Doc[];
    for (const id of ["../../x", "..", "a/b"]) {
      const unsafe = withKey(stop, "sessions", [withKey(first as Doc, "sessionId", id)]);
      expect(left(readRecordManifestFile(file, withKey(held, "stop", unsafe))).format).toBe(
        "phase-record-manifest",
      );
    }
  });

  it.each(["0.21.0", "0.26.0"])(
    "readGateAttributionFile reads a %s-stamped attribution with protectedPaths null",
    (release) => {
      const { protectedPaths: _protectedPaths, ...older } = validDocuments["gate-attribution"];
      const stamped = withKey(older, "$schema", schemaUrl("gate-attribution", release));
      expect(
        right(readGateAttributionFile("run-0001/phase-01/gate-attribution.json", stamped)),
      ).toEqual(phaxLatestPreSchema("gate-attribution"));
    },
  );

  it("readGateAttributionFile refuses a current-stamped attribution without protectedPaths", () => {
    const { protectedPaths: _protectedPaths, ...missing } = validDocuments["gate-attribution"];
    expect(
      left(readGateAttributionFile("run-0001/phase-01/gate-attribution.json", missing)).message,
    ).toContain("protectedPaths");
  });

  it("readRecordManifestFile refuses a non-object as a record manifest", () => {
    expect(left(readRecordManifestFile("record.json", [])).message).toBe(
      "record.json: a record manifest is a JSON object",
    );
  });

  type TimelineReader = (file: string, input: unknown) => Result.Result<object, PersistedReadError>;
  type TimelineFormat = "gate-attribution" | "phase-file-reconciliation";
  it.each<readonly [TimelineFormat, TimelineReader, string, string, string]>([
    [
      "gate-attribution",
      readGateAttributionFile,
      "gate attribution",
      `${RUN_DIR}/phase-01/gate-attribution.json`,
      "steps",
    ],
    [
      "phase-file-reconciliation",
      readPhaseFileReconciliationFile,
      "phase file reconciliation",
      `${RUN_DIR}/phase-01/file-reconciliation.json`,
      "hasDeviations",
    ],
  ])("%s: reads both shapes to the same in-memory value", (id, read, label, file, wrongKey) => {
    // The pre-schema file never carried a version: it is the in-memory value as
    // it is, but for the facts a later shape added (`reviewCorrections: []`).
    const expected = phaxLatestPreSchema(id);
    const fromPreSchema = right(read(file, preSchemaDocuments[id]));
    const fromCurrent = right(read(file, validDocuments[id]));
    expect(fromPreSchema).toEqual(expected);
    expect(fromCurrent).toEqual(expected);
    expect(fromCurrent).not.toHaveProperty("$schema");

    // Both shapes ignore an unknown key, as they always have.
    expect(right(read(file, withKey(preSchemaDocuments[id], "extra", true)))).toMatchObject(
      expected,
    );
    expect(right(read(file, withKey(validDocuments[id], "extra", true)))).toMatchObject(expected);

    const rejected = left(read(file, withKey(preSchemaDocuments[id], wrongKey, "none")));
    expect(rejected.format).toBe(id);
    expect(rejected.message).toMatch(new RegExp(`^${file}: ${label} without \\$schema`));

    // A $schema document is never rescued by the pre-schema decoder.
    const wrongUrl = withKey(validDocuments[id], "$schema", currentSchemaUrl("registry"));
    const refused = left(read(file, wrongUrl));
    expect(refused.message).toMatch(new RegExp(`^${file}: .*\\$schema`));
    expect(refused.message).not.toContain("without $schema");
  });
});

describe("documents from another release", () => {
  // Every release derives from PHAX_RELEASE, so a release cut leaves the table
  // right; each row asserts its own precondition, so a cut that voids one fails
  // loudly instead of silently testing nothing.
  const [major, minor, patch] = PHAX_RELEASE.split(".").map(Number) as [number, number, number];
  const older =
    patch > 0
      ? `${major}.${minor}.${patch - 1}`
      : minor > 0
        ? `${major}.${minor - 1}.0`
        : `${major - 1}.0.0`;

  // `sortsAbove`: whether the release string sorts above PHAX_RELEASE, for the
  // rows where lexical and numeric order must disagree.
  type Case = readonly [name: string, release: string, newer: boolean, sortsAbove: boolean | null];
  const releases: ReadonlyArray<Case> = [
    ["newer patch", `${major}.${minor}.${patch + 1}`, true, null],
    ["newer minor", `${major}.${minor + 1}.0`, true, null],
    ["newer major", `${major + 1}.0.0`, true, null],
    // A minor with more digits: numerically newer, sorts lower as a string.
    ["newer but lexically lower", `${major}.${10 ** String(minor).length}.0`, true, false],
    ["equal", PHAX_RELEASE, false, null],
    ["older", older, false, null],
    // A single-digit minor below a two-digit one: older, sorts higher as a string.
    ["older but lexically higher", `${major}.9.0`, false, true],
  ];

  it.each(releases)("the %s case (%s) holds its precondition", (_name, release, newer, above) => {
    const order = compareReleases(release, PHAX_RELEASE);
    if (newer) expect(order).toBeGreaterThan(0);
    else expect(order).toBeLessThanOrEqual(0);
    if (above !== null) expect(release > PHAX_RELEASE).toBe(above);
  });

  type AnyReader = (file: string, input: unknown) => Result.Result<object, PersistedReadError>;
  const readers: ReadonlyArray<readonly [FormatId, AnyReader, string]> = [
    ["registry", readRegistryFile, "run registry"],
    ["run-status", readRunStatusFile, "run status"],
    ["phase-status", readPhaseStatusFile, "phase status"],
    ["phax-plan", readPhaxPlan, "phax-plan"],
    ["compliance-review", readComplianceReviewFile, "compliance review"],
    ["plan-approvals", readPlanApprovalsFile, "plan approvals ledger"],
    ["spec-approvals", readSpecApprovalsFile, "spec approvals ledger"],
    ["spec-document", readSpecDocumentFile, "spec document"],
    ["plan-document", readLiftedPlan, "plan document"],
    ["gate-attribution", readGateAttributionFile, "gate attribution"],
    ["phase-file-reconciliation", readPhaseFileReconciliationFile, "phase file reconciliation"],
    ["phase-record-manifest", readRecordManifestFile, "phase record manifest"],
    ["authoring-record-manifest", readRecordManifestFile, "authoring record manifest"],
    ["plan-approval-record", readPlanRecordFile, "plan approval record"],
    ["spec-approval-record", readSpecRecordFile, "spec approval record"],
    ["brief-request", readBriefRequestFile, "brief request"],
    ["brief-record", readBriefRecordFile, "brief record"],
  ];

  const table = readers.flatMap(([id, read, label]) =>
    releases.map(([name, release, newer]) => [id, name, read, label, release, newer] as const),
  );

  it.each(table)("%s at the %s release", (id, _name, read, label, release, newer) => {
    const file = `/home/example/.phax/example/${id}.json`;
    // An authoring manifest stamped below its current stamp is read as the
    // frozen 0.17.0 shape, which has no retry; an approval record, as the
    // frozen 0.19.0 shape, which has no approvedBy.
    // A spec document, as the frozen 0.25.0 shape (no surface summary) or the
    // frozen 0.17.0 shape (no arbitratedQuestions either); a plan document, as the frozen
    // 0.26.0 shape (test strategies as strings), the frozen 0.25.0 shape (modelReason) or
    // the frozen 0.20.0 shape, which has no preamble questions.
    // A phase manifest stamped 0.43.0 or later, below its current stamp, is
    // read as the frozen 0.43.0 shape, which has no `finish`; one stamped 0.34.0
    // or later, as the frozen 0.34.0 shape, which has no `gateProfile` either; one stamped
    // 0.33.0 or later, as the frozen 0.33.0 shape, which has no `userConfig`
    // either; one stamped
    // 0.26.0 or later, as the frozen shape of that release, which carries the
    // role under `oracle` and no `userConfig` either; an authoring manifest stamped 0.23.0 or later, as the frozen
    // shape of that release, which differs from the current one only in a
    // Vibe usage.
    const below = compareReleases(release, CURRENT_STAMPS[id]) < 0;
    const document = !below
      ? validDocuments[id]
      : id === "authoring-record-manifest"
        ? // No frozen authoring shape records the session's doctrine, and none before 0.45.0 its routing.
          compareReleases(release, "0.45.0") >= 0
          ? withoutKey(validDocuments[id], "doctrine")
          : compareReleases(release, "0.23.0") >= 0
            ? withoutKey(withoutKey(validDocuments[id], "routing"), "doctrine")
            : withoutKey(withoutKey(withoutKey(validDocuments[id], "retry"), "routing"), "doctrine")
        : id === "phase-record-manifest"
          ? compareReleases(release, "0.43.0") >= 0
            ? withoutKey(validDocuments[id], "finish")
            : compareReleases(release, "0.34.0") >= 0
              ? withoutKey(withoutKey(validDocuments[id], "gateProfile"), "finish")
              : withoutKey(
                  withoutKey(
                    withoutKey(
                      compareReleases(release, "0.33.0") >= 0
                        ? validDocuments[id]
                        : compareReleases(release, "0.26.0") >= 0
                          ? withOracleRole(validDocuments[id])
                          : withoutKey(
                              withoutKey(withoutKey(validDocuments[id], "acceptance"), "mode"),
                              "stop",
                            ),
                      "userConfig",
                    ),
                    "gateProfile",
                  ),
                  "finish",
                )
          : id === "plan-approval-record"
            ? // From 0.25.0, the frozen shape names its approver and has no
              // `code`; below it, neither.
              compareReleases(release, "0.25.0") >= 0
              ? withoutKey(validDocuments[id], "code")
              : withoutKey(withoutKey(validDocuments[id], "approvedBy"), "code")
            : id === "spec-approval-record"
              ? withoutKey(validDocuments[id], "approvedBy")
              : id === "spec-document"
                ? compareReleases(release, "0.27.0") >= 0
                  ? validDocuments[id]
                  : compareReleases(release, "0.25.0") >= 0
                    ? withoutSurfaceSummary(validDocuments[id])
                    : withoutKey(withoutSurfaceSummary(validDocuments[id]), "arbitratedQuestions")
                : id === "plan-document"
                  ? compareReleases(release, "0.33.0") >= 0
                    ? withoutGateProfile(validDocuments[id])
                    : compareReleases(release, "0.28.0") >= 0
                      ? withOracleKeys(validDocuments[id])
                      : compareReleases(release, "0.26.0") >= 0
                        ? withTestStrategyStrings(validDocuments[id])
                        : compareReleases(release, "0.25.0") >= 0
                          ? withModelReasons(validDocuments[id])
                          : withoutPreambleQuestions(validDocuments[id])
                  : id === "compliance-review"
                    ? compareReleases(release, "0.32.0") >= 0
                      ? complianceReviewV0_32_0Document
                      : complianceReviewV0_17_0Document
                    : id === "phax-plan"
                      ? compareReleases(release, "0.33.0") >= 0
                        ? withoutGateProfile(validDocuments[id])
                        : compareReleases(release, "0.28.0") >= 0
                          ? withOracleKeys(validDocuments[id])
                          : compareReleases(release, "0.26.0") >= 0
                            ? withOracleKeys(withoutTestLines(validDocuments[id]))
                            : withoutPhaseKinds(validDocuments[id])
                      : validDocuments[id];
    const result = read(file, withKey(document, "$schema", schemaUrl(id, release)));
    // An answer format's $schema is a const of its own stamps: a release above
    // its current stamp that this phax did not outgrow names no shape it wrote,
    // and nor does one between the plan document's frozen 0.33.0 stamp and its
    // current one but its frozen 0.38.0 stamp; so does the compliance review's frozen 0.32.0 shape, whose
    // `$schema` is a const of its one stamp.
    const constAbove =
      (id in ANSWER_FORMATS || id === "code-review" || id === "compliance-review") &&
      !newer &&
      (compareReleases(release, CURRENT_STAMPS[id]) > 0 ||
        (id === "plan-document" &&
          below &&
          compareReleases(release, "0.33.0") > 0 &&
          release !== "0.38.0") ||
        (id === "compliance-review" && below && compareReleases(release, "0.32.0") > 0));
    if (constAbove) {
      expect(left(result).message).toContain(`$schema`);
      return;
    }
    if (!newer) {
      right(result);
      return;
    }
    const error = left(result);
    expect(error).toEqual({
      _tag: "PersistedReadError",
      file,
      format: id,
      reason: "newer-release",
      message: `${file}: ${label} ${release} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`,
    });
  });
});

// Both reports are born at 0.21.0: `BORN` plays the release that opened them,
// `MOVED` a later one whose current stamp moved on.
const BORN = { current: "0.21.0", running: "0.21.0" } as const;
const MOVED = { current: "0.22.0", running: "0.22.0" } as const;

const reportFinding = {
  id: "no-node-import src/greet.ts node:fs",
  rule: "a module under src/ imports no node: module",
  location: { file: "src/greet.ts", lines: [1, 1] },
  message: "imports node:fs",
  related: [{ file: "src/cli.ts", lines: [3, 5], why: "the caller, where the read belongs" }],
  guide: { summary: "keep I/O in the module's caller", read: "guides/no-node-import.md" },
} as const;

const gateReportAt = (release: string) => ({
  $schema: schemaUrl("gate-report", release),
  outcome: "checked",
  findings: [reportFinding],
  review: [],
});

const briefReportAt = (release: string) => ({
  $schema: schemaUrl("brief-report", release),
  rules: [],
  findings: [{ ...reportFinding, due: null }],
});

function reportRefusal(result: Result.Result<unknown, ReportError>): ReportError {
  if (Result.isSuccess(result))
    throw new Error(`expected a refusal, got ${JSON.stringify(result)}`);
  return result.failure;
}

const GATE_REPORT_URL = "https://docs.phax.run/schemas/gate-report/0.21.0.json";
const BRIEF_REPORT_URL = "https://docs.phax.run/schemas/brief-report/0.21.0.json";

interface ReportReaderCase {
  readonly format: "gate-report" | "brief-report";
  readonly read: (input: unknown, bounds?: AnswerBounds) => Result.Result<unknown, ReportError>;
  readonly at: (release: string) => Readonly<Record<string, unknown>>;
  readonly url: string;
  /**
   * Another format's document, known to this build or retired: its id, a
   * release and its body without `$schema`.
   */
  readonly others: ReadonlyArray<readonly [string, string, Readonly<Record<string, unknown>>]>;
}

const REPORT_READERS: ReadonlyArray<ReportReaderCase> = [
  {
    format: "gate-report",
    read: readGateReport,
    at: gateReportAt,
    url: GATE_REPORT_URL,
    others: [
      ["gate-request", "0.20.0", withoutKey(validDocuments["gate-request"], "$schema")],
      ["brief-report", "0.21.0", { rules: [], findings: [] }],
    ],
  },
  {
    format: "brief-report",
    read: readBriefReport,
    at: briefReportAt,
    url: BRIEF_REPORT_URL,
    others: [
      ["brief-answer", "0.20.0", { guarantees: [] }],
      ["gate-report", "0.21.0", { outcome: "checked", findings: [], review: [] }],
    ],
  },
];

describe.each(REPORT_READERS)("$format reader", ({ format, read, at, url, others }) => {
  it("reads a document at its current stamp whole, $schema included", () => {
    expect(read(at("0.21.0"), BORN)).toEqual(Result.succeed(at("0.21.0")));
  });

  it("reads with the current stamp and the running version by default", () => {
    expect(currentSchemaUrl(format)).toBe(url);
    expect(read(at(CURRENT_STAMPS[format]))).toEqual(Result.succeed(at(CURRENT_STAMPS[format])));
  });

  it.each(others)(
    "refuses a %s/%s document by name, giving the URL it reads",
    (other, release, body) => {
      const $schema = `https://docs.phax.run/schemas/${other}/${release}.json`;
      const error = reportRefusal(read({ $schema, ...body }, BORN));
      expect(error).toEqual({
        kind: "malformed",
        reads: url,
        reason: `${other} is not read by this phax — it reads ${url}`,
      });
      expect(describeReportError(error)).toBe(
        `${other} is not read by this phax — it reads ${url}`,
      );
    },
  );

  it("refuses a format id unknown to this build by name", () => {
    const error = reportRefusal(
      read({ $schema: "https://docs.phax.run/schemas/lint-report/0.21.0.json" }, BORN),
    );
    expect(describeReportError(error)).toBe(
      `lint-report is not read by this phax — it reads ${url}`,
    );
  });

  it("refuses a stamp above the running version by name", () => {
    const message = `${format} 0.22.0 is newer than this phax (0.21.0) — upgrade phax to read it`;
    const error = reportRefusal(read(at("0.22.0"), BORN));
    expect(error).toEqual({ kind: "newer", reads: url, message });
    expect(describeReportError(error)).toBe(`${message}; this phax reads ${url}`);
  });

  it("refuses a stamp below the current stamp as an older shape, naming the URL it reads", () => {
    const moved = schemaUrl(format, "0.22.0");
    const message = `${format} 0.21.0 is an older shape — this phax reads ${moved}`;
    const error = reportRefusal(read(at("0.21.0"), MOVED));
    expect(error).toEqual({ kind: "older", reads: moved, message });
    expect(describeReportError(error)).toBe(message);
  });

  it("refuses a document without $schema, naming the URL it reads", () => {
    const { $schema: _schema, ...unstamped } = at("0.21.0");
    const error = reportRefusal(read(unstamped, BORN));
    expect(error.kind).toBe("malformed");
    expect(describeReportError(error)).toBe(
      `a ${format} document carries $schema; this phax reads ${url}`,
    );
  });

  it("refuses a $schema that is not a phax schema URL, naming the value", () => {
    const error = reportRefusal(read({ ...at("0.21.0"), $schema: "not a url" }, BORN));
    expect(describeReportError(error)).toBe(
      `$schema "not a url" is not a phax schema URL; this phax reads ${url}`,
    );
  });

  it("refuses a non-object as malformed and never throws", () => {
    for (const value of [null, undefined, 3, "text", ["a"]]) {
      expect(reportRefusal(read(value, BORN)).kind).toBe("malformed");
    }
  });

  it("refuses a decode failure with the key path, naming the URL it reads", () => {
    const error = reportRefusal(read({ ...at("0.21.0"), debt: [] }, BORN));
    expect(error.kind).toBe("malformed");
    expect(describeReportError(error)).toMatch(
      new RegExp(`^debt: is unexpected, .*; this phax reads ${url.replaceAll(".", "\\.")}$`),
    );
  });

  // The reader decodes every stamp with the current decoder, which is right
  // only while one shape exists: the `next` snapshot or one release-named.
  it("is written for a single report shape", () => {
    const dir = resolve(
      dirname(fileURLToPath(import.meta.url)),
      `../../packages/schemas/snapshots/${format}`,
    );
    expect(
      readdirSync(dir),
      `a second ${format} shape: teach its reader to decode each release with its own shape`,
    ).toHaveLength(1);
  });
});

// A file another release wrote in the same shape stays readable: the stamp
// names the shape, not the build, so neither a cut nor an opening refuses it.
describe("files stamped by an earlier release in the current shape", () => {
  type Reader = (file: string, input: unknown) => Result.Result<object, PersistedReadError>;
  it.each<readonly [FormatId, Reader, string]>([
    ["registry", readRegistryFile, "0.20.0"],
    ["run-status", readRunStatusFile, "0.20.0"],
    ["phase-status", readPhaseStatusFile, "0.20.0"],
    ["run-status", readRunStatusFile, "0.19.0"],
  ])("reads a %s stamped %s", (id, read, release) => {
    const document = withKey(validDocuments[id], "$schema", schemaUrl(id, release));
    expect(Result.isSuccess(read(`${id}.json`, document))).toBe(true);
  });
});

// A phax-plan reports the shape it read, so the reader that hands a plan to a
// run can refuse an older one while the display readers take the lift.
describe("readPhaxPlanFile's shapes", () => {
  const file = "/home/example/.phax/runs/example.example-run/phax-plan.json";
  // phax's lift: mode headless, acceptance null, and never a `testLines` key.
  const lifted = phaxLatestPreSchema("phax-plan");

  it("reads a file at the current stamp as shape current", () => {
    expect(right(readPhaxPlanFile(file, validDocuments["phax-plan"]))).toEqual({
      shape: "current",
      plan: withoutKey(validDocuments["phax-plan"], "$schema"),
    });
  });

  // Literal releases: the answer must not change when a release is cut.
  it.each(["0.26.0", "0.27.0"])(
    "reads a file stamped %s as shape 0.26.0, its phases given no testLines",
    (release) => {
      const older = withKey(
        withOracleKeys(withoutTestLines(validDocuments["phax-plan"])),
        "$schema",
        schemaUrl("phax-plan", release),
      );
      const read = right(readPhaxPlanFile(file, older));
      // The phases' `oracle` key is read as `acceptance`.
      expect(read).toEqual({
        shape: "0.26.0",
        plan: withoutKey(withoutTestLines(validDocuments["phax-plan"]), "$schema"),
      });
      expect(read.plan.phases.every((p) => !("testLines" in p))).toBe(true);
    },
  );

  // A run plan an earlier release extracted states its test lines with the old
  // loop: it is read for display, never handed to a run (ac-in-flight).
  it.each([
    ["0.32.0", "0.32.0"],
    ["0.31.0", "0.28.0"],
    ["0.28.0", "0.28.0"],
  ])(
    "reads a file stamped %s as shape %s, its phases given no testLines and their old loop accepted",
    (release, shape) => {
      const line = {
        guarantee: "every pair is refused as the table says",
        size: "small",
        technique: "table",
        oracle: "transition table",
        loop: "oracle",
        criterion: "AC-1",
      };
      const older = withKey(
        withOracleKeys({
          ...validDocuments["phax-plan"],
          phases: (validDocuments["phax-plan"]["phases"] as Doc[]).map((phase) => ({
            ...phase,
            testLines: [line],
          })),
        }),
        "$schema",
        schemaUrl("phax-plan", release),
      );
      const read = right(readPhaxPlanFile(file, older));
      expect(read).toEqual({
        shape,
        plan: withoutKey(withoutTestLines(validDocuments["phax-plan"]), "$schema"),
      });
      expect(read.plan.phases.every((p) => !("testLines" in p))).toBe(true);
    },
  );

  // A run plan an earlier release extracted names no gate profile: it is read
  // for display, without one, never handed to a run.
  it.each(["0.38.0", "0.42.0"])(
    "reads a file stamped %s as shape 0.38.0, its run naming no gate profile",
    (release) => {
      const older = withKey(
        withoutGateProfile(validDocuments["phax-plan"]),
        "$schema",
        schemaUrl("phax-plan", release),
      );
      const read = right(readPhaxPlanFile(file, older));
      expect(read).toEqual({
        shape: "0.38.0",
        plan: withoutKey(withoutTestLines(validDocuments["phax-plan"]), "$schema"),
      });
      expect(read.plan.run).not.toHaveProperty("gateProfile");
    },
  );

  it("refuses a 0.38.0-stamped file whose run names a gate profile, and a current one whose run names none", () => {
    const older = withKey(validDocuments["phax-plan"], "$schema", schemaUrl("phax-plan", "0.38.0"));
    expect(left(readPhaxPlanFile(file, older)).message).toBe(
      `${file}: run.gateProfile: is unexpected, expected: "shortName" | "title" | "branch" | "requiredCommands"`,
    );
    const current = withoutGateProfile(validDocuments["phax-plan"]);
    expect(left(readPhaxPlanFile(file, current)).message).toMatch(
      new RegExp(`^${file}: run\\.gateProfile`),
    );
  });

  it("refuses the loop acceptance in a 0.32.0-stamped file, and the loop oracle in a current one, naming the file", () => {
    const stamped = withKey(
      withOracleKeys(phaxPlanWithLoop("acceptance")),
      "$schema",
      schemaUrl("phax-plan", "0.32.0"),
    );
    expect(left(readPhaxPlanFile(file, stamped)).message).toMatch(new RegExp(`^${file}: `));
    expect(left(readPhaxPlanFile(file, phaxPlanWithLoop("oracle"))).message).toMatch(
      new RegExp(`^${file}: `),
    );
  });

  it("refuses a 0.26.0-stamped file whose phases carry testLines, naming the file", () => {
    const older = withKey(validDocuments["phax-plan"], "$schema", schemaUrl("phax-plan", "0.26.0"));
    expect(left(readPhaxPlanFile(file, older)).message).toMatch(new RegExp(`^${file}: `));
  });

  it("refuses a current-stamped file whose phases carry no testLines, naming the file", () => {
    const current = withoutTestLines(validDocuments["phax-plan"]);
    expect(left(readPhaxPlanFile(file, current)).message).toMatch(new RegExp(`^${file}: `));
  });

  // Literal release: the answer must not change when a release is cut.
  it("reads a file stamped 0.20.0 as shape 0.17.0, lifted with mode headless and acceptance null", () => {
    const older = withKey(
      withoutPhaseKinds(validDocuments["phax-plan"]),
      "$schema",
      schemaUrl("phax-plan", "0.20.0"),
    );
    const read = right(readPhaxPlanFile(file, older));
    expect(read).toEqual({ shape: "0.17.0", plan: lifted });
    expect(read.plan.phases.every((p) => p.mode === "headless" && p.acceptance === null)).toBe(
      true,
    );
  });

  it("reads a file without $schema as shape pre-schema, lifted the same way", () => {
    expect(right(readPhaxPlanFile(file, preSchemaDocuments["phax-plan"]))).toEqual({
      shape: "pre-schema",
      plan: lifted,
    });
  });

  it("refuses an older-stamped file that carries mode, and a current one that lacks it, naming the file", () => {
    const olderWithMode = withKey(
      validDocuments["phax-plan"],
      "$schema",
      schemaUrl("phax-plan", "0.20.0"),
    );
    expect(left(readPhaxPlanFile(file, olderWithMode)).message).toMatch(new RegExp(`^${file}: `));
    const currentWithout = withoutPhaseKinds(validDocuments["phax-plan"]);
    expect(left(readPhaxPlanFile(file, currentWithout)).message).toMatch(new RegExp(`^${file}: `));
  });
});

describe("brief request and record files", () => {
  const requestFile = "/work/example-repo/.phax-context/brief-request.json";
  const recordFile = "/home/example/.phax/runs/example/phase-02/brief-01.json";

  it("readBriefRequestFile reads the phase request, dropping $schema", () => {
    const document = validDocuments["brief-request"];
    expect(right(readBriefRequestFile(requestFile, document))).toEqual(
      withoutKey(document, "$schema"),
    );
  });

  it("readBriefRequestFile reads the outside request, dropping $schema", () => {
    const document = { $schema: currentSchemaUrl("brief-request"), files: ["src/a.ts"] };
    expect(right(readBriefRequestFile(requestFile, document))).toEqual({ files: ["src/a.ts"] });
  });

  it("readBriefRecordFile drops only the record's own $schema", () => {
    const document = validDocuments["brief-record"];
    const record = right(readBriefRecordFile(recordFile, document));
    expect(record).toEqual(withoutKey(document, "$schema"));
    expect(record.request).toHaveProperty("$schema");
    expect(record.outcome.kind === "answered" && record.outcome.answer).toHaveProperty("$schema");
  });

  type BriefReader = (file: string, input: unknown) => Result.Result<object, PersistedReadError>;
  it.each<readonly [string, BriefReader, string, Readonly<Record<string, unknown>>]>([
    [requestFile, readBriefRequestFile, "brief request", validDocuments["brief-request"]],
    [recordFile, readBriefRecordFile, "brief record", validDocuments["brief-record"]],
  ])("%s without $schema is refused", (file, read, label, document) => {
    expect(left(read(file, withoutKey(document, "$schema"))).message).toBe(
      `${file}: ${label} has no $schema — every ${label} is written with one`,
    );
  });
});

// The phase key `oracle: { dischargedBy, files }` became `acceptance: { passedBy,
// files }` at 0.33.0: phax's readers lift every older plan to it, in the key's
// place, and keep a run plan of the 0.32.0 and 0.28.0 shapes readable for display.
describe("a plan's phase key, acceptance with passedBy", () => {
  const files = ["tests/a.test.ts", "tests/b.test.ts"];
  const acceptanceOf = (i: number) => (i === 0 ? { passedBy: "phase-02", files } : null);
  const planDocument: Doc = {
    ...validDocuments["plan-document"],
    phases: (validDocuments["plan-document"]["phases"] as Doc[]).map((phase, i) => ({
      ...phase,
      acceptance: acceptanceOf(i),
    })),
  };
  const phaxPlan: Doc = {
    ...validDocuments["phax-plan"],
    phases: (validDocuments["phax-plan"]["phases"] as Doc[]).map((phase, i) => ({
      ...phase,
      acceptance: acceptanceOf(i),
    })),
  };
  const docFile = "/work/example-repo/docs/plans/plan.json";
  const planFile = "/home/example/.phax/runs/example.example-run/phax-plan.json";

  it.each([
    ["0.32.0", withOracleKeys(planDocument)],
    ["0.28.0", withOracleKeys(planDocument)],
    ["0.26.0", withTestStrategyStrings(planDocument)],
  ])("lifts a plan sidecar stamped %s to acceptance, passedBy and files kept", (release, doc) => {
    const older = withKey(doc, "$schema", schemaUrl("plan-document", release));
    const lifted = right(readLiftedPlan(docFile, older));
    expect(lifted.phases.map((phase) => phase.acceptance)).toEqual([
      { passedBy: "phase-02", files },
    ]);
    const keys = Object.keys(lifted.phases[0]!);
    expect(keys).not.toContain("oracle");
    expect(keys[keys.indexOf("mode") + 1]).toBe("acceptance");
  });

  it("refuses a current plan sidecar that carries the oracle phase key", () => {
    // The current shape's run declares its gate profile; only the phase key is old.
    const withOracle = { ...withOracleKeys(planDocument), run: planDocument["run"] };
    expect(left(readPlanDocumentFile(docFile, withOracle)).message).toContain("oracle");
  });

  it.each([
    ["0.32.0", "0.32.0", withOracleKeys(phaxPlan)],
    ["0.28.0", "0.28.0", withOracleKeys(phaxPlan)],
    ["0.26.0", "0.26.0", withOracleKeys(withoutTestLines(phaxPlan))],
  ])("lifts a run plan stamped %s, shape %s, to acceptance for display", (release, shape, doc) => {
    const older = withKey(doc, "$schema", schemaUrl("phax-plan", release));
    const read = right(readPhaxPlanFile(planFile, older));
    expect(read.shape).toBe(shape);
    expect(read.plan.phases.map((phase) => phase.acceptance)).toEqual([
      { passedBy: "phase-02", files },
    ]);
    expect(read.plan.phases.every((phase) => !("oracle" in phase))).toBe(true);
  });

  it("refuses a current run plan that carries the oracle phase key", () => {
    // The current shape's run names its gate profile; only the phase key is old.
    const withOracle = { ...withOracleKeys(phaxPlan), run: phaxPlan["run"] };
    expect(left(readPhaxPlanFile(planFile, withOracle)).message).toContain("oracle");
  });
});

describe("readPlanRecordFile and the code key", () => {
  const file = "/home/example/docs/plans/approvals/2601010900-example.json";
  const record = {
    artifact: "docs/plans/2601010900-example.md",
    planFingerprint: "plan-fingerprint-0001",
    approvedAt: "2026-01-01T09:00:00.000Z",
    baseline: "0123456789abcdef0123456789abcdef01234567",
    sourceSpec: null,
  };
  const operator = { kind: "operator", name: "Ada Example" };

  it("reads a 0.19.0 record as code: null and unattributed", () => {
    const stamped = { $schema: schemaUrl("plan-approval-record", "0.19.0"), ...record };
    expect(right(readPlanRecordFile(file, stamped))).toEqual({
      ...record,
      code: null,
      approvedBy: { kind: "unattributed" },
    });
  });

  it("reads a 0.25.0 record as code: null, keeping its approver", () => {
    const stamped = {
      $schema: schemaUrl("plan-approval-record", "0.25.0"),
      ...record,
      approvedBy: operator,
    };
    expect(right(readPlanRecordFile(file, stamped))).toEqual({
      ...record,
      code: null,
      approvedBy: operator,
    });
  });

  it("refuses a current-stamp record without code, naming code", () => {
    const stamped = {
      $schema: currentSchemaUrl("plan-approval-record"),
      ...record,
      approvedBy: operator,
    };
    expect(left(readPlanRecordFile(file, stamped)).message).toContain("code");
  });

  it("round-trips a current record with a code baseline", () => {
    const code = { root: "code", baseline: "fedcba9876543210fedcba9876543210fedcba98" };
    const stamped = {
      $schema: currentSchemaUrl("plan-approval-record"),
      ...record,
      code,
      approvedBy: operator,
    };
    expect(right(readPlanRecordFile(file, stamped))).toMatchObject({ code });
  });
});

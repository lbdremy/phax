import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { FORMAT_DEFINITIONS } from "../../../packages/schemas/build/jsonSchemas.js";
import { CURRENT_SHAPES, PACKAGE_VERSION } from "../../../packages/schemas/src/generated/index.js";
import {
  parseComplianceReview,
  parseDocument,
  parsePhaseStatus,
  parsePhaxPlan,
  PhaseStatusSchema,
  parseRegistry,
  parseRunStatus,
  toLatestComplianceReview,
  toLatestPhaseStatus,
  toLatestPhaxPlan,
  toLatestRegistry,
  toLatestRunStatus,
  UNKNOWN,
  isUnknown,
} from "../../../packages/schemas/src/index.js";
import { newerReleaseMessage } from "../../../packages/schemas/src/shapes.js";
import { decodeComplianceReviewFile } from "../../../src/schemas/complianceReview.js";
import { decodePhaxPlanFile } from "../../../src/schemas/phaxPlan.js";
import { decodeRegistryFile } from "../../../src/schemas/registry.js";
import type { PreSchemaFormatId } from "../../../src/schemas/schemaUrl.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";
import { decodePhaseStatusFile, decodeRunStatusFile } from "../../../src/schemas/status.js";
import {
  complianceReviewV0_17_0Document,
  complianceReviewV0_32_0Document,
  EXAMPLE_BASE,
  preSchemaDocuments,
  preSchemaUnsupported,
  validDocuments,
  withKey,
  withOracleKey,
  withOracleKeys,
  withoutGateProfile,
  withoutKey,
  type Doc,
} from "./documents.js";

type Decode = (input: unknown) => Result.Result<unknown, Schema.SchemaError>;

interface RunDirectoryFormat {
  readonly id: PreSchemaFormatId;
  readonly parse: (input: unknown) => {
    readonly ok: boolean;
    readonly shape?: string;
    readonly value?: unknown;
  };
  readonly phax: Decode;
  readonly toLatest: (value: never) => unknown;
  /** Facts a later shape added, as the upgrade marks them on a pre-schema document. */
  readonly unrecorded?: Doc;
  /** What the upgrade gives every phase of an older document, as the shape it read never carried it. */
  readonly phaseLift?: Doc;
  /** What the upgrade gives every finding of every `perPhase` entry, as the shape it read never carried it. */
  readonly findingLift?: Doc;
}

/** `doc` with `lift` laid under every finding of `perPhase`, or, with `strip`, those keys removed from each. */
function liftFindings(doc: Doc, lift: Doc, strip = false): Doc {
  const perPhase = (doc["perPhase"] as { findings: Doc[] }[]).map((phase) => ({
    ...phase,
    findings: phase.findings.map((finding) =>
      strip ? Object.keys(lift).reduce(withoutKey, finding) : { ...lift, ...finding },
    ),
  }));
  return { ...doc, perPhase };
}

const FORMATS: ReadonlyArray<RunDirectoryFormat> = [
  { id: "registry", parse: parseRegistry, phax: decodeRegistryFile, toLatest: toLatestRegistry },
  {
    id: "run-status",
    parse: parseRunStatus,
    phax: decodeRunStatusFile,
    toLatest: toLatestRunStatus,
    // No phax that wrote a pre-schema status could hold a run, or recorded its mode, priority
    // and finish; none ran a fix run.
    unrecorded: {
      hold: { selection: "none" },
      security: UNKNOWN,
      providerPriority: UNKNOWN,
      finish: UNKNOWN,
      fix: null,
    },
  },
  {
    id: "phase-status",
    parse: parsePhaseStatus,
    phax: decodePhaseStatusFile,
    toLatest: toLatestPhaseStatus,
    // No phax that wrote a pre-schema status could run an interactive phase or stop.
    unrecorded: { base: UNKNOWN, mode: "headless", stop: null },
  },
  {
    id: "phax-plan",
    parse: parsePhaxPlan,
    phax: decodePhaxPlanFile,
    toLatest: toLatestPhaxPlan,
    // Every phase an older phax ran was headless, and no acceptance phase existed;
    // no older phax read test lines.
    phaseLift: { mode: "headless", acceptance: null, testLines: UNKNOWN },
  },
  {
    id: "compliance-review",
    parse: parseComplianceReview,
    phax: decodeComplianceReviewFile,
    toLatest: toLatestComplianceReview,
    // No older phax recorded the ledgers: an empty list would say its run had no
    // unplanned change and no unmet promise.
    unrecorded: { unplannedChanges: UNKNOWN, unmetPromises: UNKNOWN },
    // Nor did any phax before 0.40.0 record a finding's id.
    findingLift: { id: UNKNOWN },
  },
];

const decodeFile: { readonly [F in "phax-plan" | "compliance-review"]: Decode } = {
  "phax-plan": decodePhaxPlanFile,
  "compliance-review": decodeComplianceReviewFile,
};

// Derived from the package version, so a release bump never breaks these tests.
const NEWER_RELEASE = `${Number(PACKAGE_VERSION.split(".")[0]) + 1}.0.0`;

describe.each(FORMATS)("$id", (format) => {
  const document = validDocuments[format.id];
  const preSchema = preSchemaDocuments[format.id];
  const current = CURRENT_SHAPES[format.id];

  it("parses the pre-schema document as shape pre-schema", () => {
    expect(format.parse(preSchema)).toEqual({ ok: true, shape: "pre-schema", value: preSchema });
  });

  it("parses the document phax writes as its current shape, with phax's value", () => {
    const phax = format.phax(document);
    if (Result.isFailure(phax)) throw new Error("document rejected by phax");
    expect(format.parse(document)).toEqual({ ok: true, shape: current, value: phax.success });
  });

  it("identifies the document phax writes by its $schema alone as its current shape (ac-identify-alone)", () => {
    expect(parseDocument(document)).toMatchObject({ ok: true, format: format.id, shape: current });
  });

  it("drops $schema when upgrading the document phax writes, and carries no version", () => {
    const result = format.parse(document);
    if (!result.ok) throw new Error("document rejected");
    const latest = format.toLatest(result.value as never);
    expect(latest).toEqual(withoutKey(document, "$schema"));
    expect(latest).not.toHaveProperty("version");
  });

  it("fails a document the frozen decoder rejects as older than the first supported release", () => {
    const result = format.parse(withKey(preSchema, "version", 0)) as {
      readonly ok: boolean;
      readonly error?: { readonly path: string; readonly message: string };
    };
    expect(result.ok).toBe(false);
    expect(result.error?.path).toBe("version");
    expect(result.error?.message).toContain(
      preSchemaUnsupported(FORMAT_DEFINITIONS[format.id].label),
    );
  });

  it("upgrades by dropping version, keeping everything else and marking what it never recorded", () => {
    const result = format.parse(preSchema);
    if (!result.ok) throw new Error("document rejected");
    const withoutVersion = withoutKey(preSchema, "version");
    const recorded =
      format.findingLift === undefined
        ? withoutVersion
        : liftFindings(withoutVersion, format.findingLift);
    const phaseLift = format.phaseLift;
    expect(format.toLatest(result.value as never)).toEqual({
      ...recorded,
      ...format.unrecorded,
      ...(phaseLift === undefined
        ? {}
        : { phases: (recorded["phases"] as Doc[]).map((phase) => ({ ...phase, ...phaseLift })) }),
    });
  });

  it("upgrades the pre-schema document and the document phax writes to the same recorded facts", () => {
    const old = format.parse(preSchema);
    const written = format.parse(document);
    if (!old.ok || !written.ok) throw new Error("document rejected");
    // The facts the pre-schema shape never recorded, on the document and on each phase, are left out.
    const recorded = (latest: unknown): Doc => {
      const unlifted = Object.keys(format.unrecorded ?? {}).reduce(withoutKey, latest as Doc);
      const doc =
        format.findingLift === undefined
          ? unlifted
          : liftFindings(unlifted, format.findingLift, true);
      const phaseLift = format.phaseLift;
      if (phaseLift === undefined) return doc;
      const phases = (doc["phases"] as Doc[]).map((phase) =>
        Object.keys(phaseLift).reduce(withoutKey, phase),
      );
      // No older phax-plan recorded a gate profile, and the package invents none.
      return { ...withoutGateProfile(doc), phases };
    };
    expect(recorded(format.toLatest(written.value as never))).toEqual(
      recorded(format.toLatest(old.value as never)),
    );
  });

  it("fails a document written by a newer release with the upgrade message", () => {
    const newer = withKey(document, "$schema", schemaUrl(format.id, NEWER_RELEASE));
    const message = newerReleaseMessage(format.id, NEWER_RELEASE, PACKAGE_VERSION);
    for (const result of [format.parse(newer), parseDocument(newer)]) {
      expect(result).toEqual({ ok: false, error: { path: "$schema", message } });
    }
  });
});

describe.each([
  { id: "run-status", parse: parseRunStatus },
  { id: "phase-status", parse: parsePhaseStatus },
] as const)("$id written by phax", ({ id, parse }) => {
  const written = validDocuments[id];

  it("fails at state when the state is unknown (ac-failure)", () => {
    const result = parse(withKey(written, "state", "paused"));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.path).toBe("state");
  });
});

describe.each([
  { id: "phax-plan", parse: parsePhaxPlan },
  { id: "compliance-review", parse: parseComplianceReview },
] as const)("$id written by phax", ({ id, parse }) => {
  const written = validDocuments[id];

  it("rejects an unknown key, as phax's strict decoder does", () => {
    const result = parse(withKey(written, "extra", true));
    expect(result.ok).toBe(false);
    expect(Result.isFailure(decodeFile[id](withKey(written, "extra", true)))).toBe(true);
  });

  it("rejects a document that carries both $schema and version", () => {
    expect(parse(withKey(written, "version", 1)).ok).toBe(false);
  });
});

// The exported Schema value refuses an unknown key on a stop by itself, as
// Effect 3's per-node option did: a consumer composing it needs no decode option.
describe("the exported PhaseStatusSchema's stop", () => {
  const waiting = { ...validDocuments["phase-status"], stop: { cause: "held", status: "waiting" } };

  it("accepts a stop that names only its own keys", () => {
    expect(Result.isSuccess(Schema.decodeUnknownResult(PhaseStatusSchema)(waiting))).toBe(true);
  });

  it("refuses an unknown key on the stop, with no decode option", () => {
    const extra = { ...waiting, stop: { ...waiting.stop, extra: 1 } };
    expect(Result.isFailure(Schema.decodeUnknownResult(PhaseStatusSchema)(extra))).toBe(true);
  });

  it("still ignores an unknown key outside the stop", () => {
    const extra = { ...waiting, extra: 1 };
    expect(Result.isSuccess(Schema.decodeUnknownResult(PhaseStatusSchema)(extra))).toBe(true);
  });
});

describe("the compliance review's ledger history", () => {
  const ledgers = ["unplannedChanges", "unmetPromises"] as const;

  it("parses a 0.17.0 document as shape 0.17.0 through the frozen module", () => {
    expect(parseComplianceReview(complianceReviewV0_17_0Document)).toEqual({
      ok: true,
      shape: "0.17.0",
      value: complianceReviewV0_17_0Document,
    });
  });

  it("lifts a 0.17.0 document with Unknown ledgers, never an empty list", () => {
    const result = parseComplianceReview(complianceReviewV0_17_0Document);
    if (!result.ok || result.shape !== "0.17.0") throw new Error("document rejected");
    const latest = toLatestComplianceReview(result.value);
    expect(latest).toEqual({
      ...liftFindings(withoutKey(complianceReviewV0_17_0Document, "$schema"), { id: UNKNOWN }),
      unplannedChanges: UNKNOWN,
      unmetPromises: UNKNOWN,
    });
    for (const key of ledgers) expect(latest[key]).toBe(UNKNOWN);
  });

  it("parses a 0.32.0 document as shape 0.32.0 through the frozen module", () => {
    expect(parseComplianceReview(complianceReviewV0_32_0Document)).toEqual({
      ok: true,
      shape: "0.32.0",
      value: complianceReviewV0_32_0Document,
    });
  });

  it("lifts a 0.32.0 document with its ledgers as recorded and each finding's id Unknown", () => {
    const result = parseComplianceReview(complianceReviewV0_32_0Document);
    if (!result.ok || result.shape !== "0.32.0") throw new Error("document rejected");
    expect(toLatestComplianceReview(result.value)).toEqual(
      liftFindings(withoutKey(complianceReviewV0_32_0Document, "$schema"), { id: UNKNOWN }),
    );
  });

  it("refuses a current document whose finding has no id", () => {
    const withoutIds = withKey(
      complianceReviewV0_32_0Document,
      "$schema",
      validDocuments["compliance-review"]["$schema"],
    );
    expect(parseComplianceReview(withoutIds).ok).toBe(false);
  });

  it("keeps the ledgers of a current document as recorded", () => {
    const result = parseComplianceReview(validDocuments["compliance-review"]);
    if (!result.ok) throw new Error("document rejected");
    const latest = toLatestComplianceReview(result.value);
    expect(latest.unplannedChanges).toEqual(
      validDocuments["compliance-review"]["unplannedChanges"],
    );
    expect(latest.unmetPromises).toEqual(validDocuments["compliance-review"]["unmetPromises"]);
  });

  it.each(ledgers)("refuses a current document without %s", (key) => {
    const result = parseComplianceReview(withoutKey(validDocuments["compliance-review"], key));
    expect(result.ok).toBe(false);
  });

  it("refuses a 0.17.0 document that carries a ledger", () => {
    expect(
      parseComplianceReview(withKey(complianceReviewV0_17_0Document, "unmetPromises", [])).ok,
    ).toBe(false);
  });
});

describe("toLatestPhaxPlan", () => {
  it("keeps run.requiredCommands and every phase's planned-file lists as recorded", () => {
    const result = parsePhaxPlan(validDocuments["phax-plan"]);
    if (!result.ok) throw new Error("document rejected");
    const latest = toLatestPhaxPlan(result.value);
    expect(latest.run.requiredCommands).toEqual(result.value.run.requiredCommands);
    expect(latest.phases[0].plannedFilesToCreate).toEqual(["src/example.ts"]);
    expect(latest.phases[0].plannedFilesToEdit).toEqual(["src/index.ts"]);
    expect(latest.phases[0].optionalFilesToEdit).toEqual(["README.md"]);
  });
});

describe("the phax-plan's mode, oracle and test lines history", () => {
  // Every shape before the current one recorded no gate profile.
  const current = withoutGateProfile(validDocuments["phax-plan"]);
  /** A phax-plan as phax 0.26.0 and 0.27.x wrote it: `$schema`, phases without testLines, the `oracle` key. */
  function withoutLines(release: string): Doc {
    const phases = (current["phases"] as Doc[]).map((phase) =>
      withOracleKey(withoutKey(phase, "testLines")),
    );
    return withKey(withKey(current, "phases", phases), "$schema", schemaUrl("phax-plan", release));
  }
  /** A phax-plan as phax 0.17.0 through 0.25.x wrote it: `$schema`, phases without mode, oracle and testLines. */
  function older(release: string): Doc {
    const phases = (withoutLines(release)["phases"] as Doc[]).map((phase) =>
      withoutKey(withoutKey(phase, "mode"), "oracle"),
    );
    return withKey(withKey(current, "phases", phases), "$schema", schemaUrl("phax-plan", release));
  }
  /** The current document's latest value with every phase's `testLines` Unknown. */
  const liftedCurrent = (): Doc => {
    const latest = withoutKey(current, "$schema");
    const phases = (latest["phases"] as Doc[]).map((phase) => ({ ...phase, testLines: UNKNOWN }));
    return { ...latest, phases };
  };

  // Literal releases, not PACKAGE_VERSION: the answer must not change when a release is cut.
  it.each(["0.26.0", "0.27.0"])(
    "parses a document stamped %s as shape 0.26.0 through the frozen module",
    (release) => {
      const document = withoutLines(release);
      expect(parsePhaxPlan(document)).toEqual({ ok: true, shape: "0.26.0", value: document });
    },
  );

  it("lifts a 0.26.0 document's phases with testLines Unknown, keeping every recorded fact", () => {
    const result = parsePhaxPlan(withoutLines("0.26.0"));
    if (!result.ok) throw new Error("document rejected");
    expect(toLatestPhaxPlan(result.value)).toEqual(liftedCurrent());
  });

  // 0.28.0 is the last shape before the strict strings: the same keys but the
  // phase key, so its lift is the document with `oracle` read as `acceptance`.
  it.each(["0.28.0", "0.31.0"])(
    "parses a document stamped %s as shape 0.28.0 through the frozen module, lifting its phase key to acceptance",
    (release) => {
      const document = withKey(withOracleKeys(current), "$schema", schemaUrl("phax-plan", release));
      const result = parsePhaxPlan(document);
      expect(result).toEqual({ ok: true, shape: "0.28.0", value: document });
      if (!result.ok) throw new Error("document rejected");
      expect(toLatestPhaxPlan(result.value)).toEqual(withoutKey(current, "$schema"));
    },
  );

  it("refuses a document at the current stamp that lacks testLines", () => {
    const written = validDocuments["phax-plan"];
    const phases = (written["phases"] as Doc[]).map((phase) => withoutKey(phase, "testLines"));
    expect(parsePhaxPlan(withKey(written, "phases", phases))).toMatchObject({ ok: false });
  });

  it("parses a 0.17.0 document as shape 0.17.0 through the frozen module", () => {
    const document = older("0.17.0");
    expect(parsePhaxPlan(document)).toEqual({ ok: true, shape: "0.17.0", value: document });
  });

  // Literal releases, not PACKAGE_VERSION: the answer must not change when a release is cut.
  it("reads a document stamped 0.25.0, the last release without mode, as shape 0.17.0", () => {
    expect(parsePhaxPlan(older("0.25.0"))).toMatchObject({ ok: true, shape: "0.17.0" });
  });

  it("refuses a document stamped 0.26.0, the first release with mode, that lacks it", () => {
    expect(parsePhaxPlan(older("0.26.0"))).toMatchObject({ ok: false });
  });

  it("lifts an older document's phases with mode headless, acceptance null and testLines Unknown, keeping every recorded fact", () => {
    const result = parsePhaxPlan(older("0.17.0"));
    if (!result.ok) throw new Error("document rejected");
    expect(toLatestPhaxPlan(result.value)).toEqual(liftedCurrent());
  });

  it("keeps an interactive phase and its acceptance tests as recorded", () => {
    const written = validDocuments["phax-plan"];
    const phases = (written["phases"] as Doc[]).map((phase) => ({
      ...phase,
      mode: "interactive",
      acceptance: { passedBy: "phase-02", files: ["tests/a.test.ts"] },
    }));
    const result = parsePhaxPlan(withKey(written, "phases", phases));
    if (!result.ok) throw new Error("document rejected");
    expect(toLatestPhaxPlan(result.value).phases[0]).toMatchObject({
      mode: "interactive",
      acceptance: { passedBy: "phase-02", files: ["tests/a.test.ts"] },
    });
  });
});

describe("the phase status's base history", () => {
  const current = validDocuments["phase-status"];
  /** A status as phax 0.20.0 through 0.26.x wrote it: `$schema` and base, no mode or stop. */
  const withBase = withoutKey(withoutKey(current, "mode"), "stop");
  /** A status as phax 0.17.0 through 0.19.x wrote it: `$schema`, no base. */
  function older(release: string): Doc {
    return withKey(withoutKey(withBase, "base"), "$schema", schemaUrl("phase-status", release));
  }

  it("parses a 0.20.0 document as shape 0.20.0 and lifts it as headless and never stopped", () => {
    const document = withKey(withBase, "$schema", schemaUrl("phase-status", "0.20.0"));
    const result = parsePhaseStatus(document);
    expect(result).toEqual({ ok: true, shape: "0.20.0", value: document });
    if (!result.ok) return;
    expect(toLatestPhaseStatus(result.value)).toEqual({
      ...withoutKey(document, "$schema"),
      mode: "headless",
      stop: null,
    });
  });

  it("parses a 0.17.0 document as shape 0.17.0 through the frozen module", () => {
    const document = older("0.17.0");
    expect(parsePhaseStatus(document)).toEqual({ ok: true, shape: "0.17.0", value: document });
  });

  // Literal releases, not PACKAGE_VERSION: the answer must not change when a release is cut.
  it("reads a document stamped 0.19.0, the last release without base, as shape 0.17.0", () => {
    expect(parsePhaseStatus(older("0.19.0"))).toMatchObject({ ok: true, shape: "0.17.0" });
  });

  it("refuses a document stamped 0.20.0, the first release with base, that lacks it", () => {
    expect(parsePhaseStatus(older("0.20.0"))).toMatchObject({ ok: false, error: { path: "base" } });
  });

  it("upgrades an older document with base Unknown, never a sha", () => {
    for (const document of [older("0.17.0"), preSchemaDocuments["phase-status"]]) {
      const result = parsePhaseStatus(document);
      if (!result.ok) throw new Error("document rejected");
      expect(isUnknown(toLatestPhaseStatus(result.value).base)).toBe(true);
    }
  });

  it("reads a document with base as the current shape and keeps its base", () => {
    const result = parsePhaseStatus(current);
    expect(result).toMatchObject({ ok: true, shape: CURRENT_SHAPES["phase-status"] });
    if (!result.ok) return;
    expect(toLatestPhaseStatus(result.value).base).toBe(EXAMPLE_BASE);
  });

  it("never keeps a base that is not a full commit sha", () => {
    const result = parsePhaseStatus(withKey(current, "base", "0123456"));
    expect(result).toMatchObject({ ok: false, error: { path: "base" } });
  });
});

// The test line's loop `oracle` became `acceptance` at 0.33.0: a phax-plan
// stamped 0.28.0 up to 0.32.0 states its lines with the old loop and the
// package lifts it to `acceptance`, keeping every other fact (ac-read-old).
describe("the phax-plan's test line loop", () => {
  const current = validDocuments["phax-plan"];
  const line = {
    guarantee: "every pair is refused as the table says",
    size: "small",
    technique: "table",
    oracle: "transition table",
    criterion: "AC-1",
  };
  const withLines = (doc: Doc, loop: string): Doc =>
    withKey(
      doc,
      "phases",
      (doc["phases"] as Doc[]).map((phase) => ({ ...phase, testLines: [{ ...line, loop }] })),
    );

  it.each([
    ["0.32.0", "0.32.0"],
    ["0.28.0", "0.28.0"],
    ["0.31.0", "0.28.0"],
  ])(
    "parses a plan stamped %s as shape %s and lifts the loop oracle to acceptance",
    (release, shape) => {
      const old = withKey(
        withOracleKeys(withLines(current, "oracle")),
        "$schema",
        schemaUrl("phax-plan", release),
      );
      const result = parsePhaxPlan(old);
      expect(result).toEqual({ ok: true, shape, value: old });
      if (!result.ok) throw new Error("document rejected");
      // No older shape recorded a gate profile, and the package invents none.
      expect(toLatestPhaxPlan(result.value)).toEqual(
        withoutGateProfile(withoutKey(withLines(current, "acceptance"), "$schema")),
      );
    },
  );

  // 0.33.0 reserves `acceptance`, which an earlier release took as a criterion id.
  it.each(["0.28.0", "0.32.0"])(
    "records Unknown the test lines of a %s phase whose line names the criterion acceptance",
    (release) => {
      const reserved = withKey(
        current,
        "phases",
        (current["phases"] as Doc[]).map((phase) => ({
          ...phase,
          testLines: [{ ...line, loop: "in-phase", criterion: "acceptance" }],
        })),
      );
      const old = withKey(withOracleKeys(reserved), "$schema", schemaUrl("phax-plan", release));
      const result = parsePhaxPlan(old);
      if (!result.ok) throw new Error("document rejected");
      for (const phase of toLatestPhaxPlan(result.value).phases) {
        expect(phase.testLines).toBe(UNKNOWN);
      }
    },
  );

  it("refuses the loop acceptance in a 0.32.0 plan, and the loop oracle at the current stamp", () => {
    const stamped = withKey(
      withOracleKeys(withLines(current, "acceptance")),
      "$schema",
      schemaUrl("phax-plan", "0.32.0"),
    );
    expect(parsePhaxPlan(stamped).ok).toBe(false);
    expect(parsePhaxPlan(withLines(current, "oracle")).ok).toBe(false);
    expect(parsePhaxPlan(withLines(current, "acceptance")).ok).toBe(true);
  });
});

const withoutLines = (doc: Doc): Doc =>
  withKey(
    doc,
    "phases",
    (doc["phases"] as Doc[]).map((phase) => withoutKey(phase, "testLines")),
  );

// The phase key `oracle: { dischargedBy, files }` became `acceptance: { passedBy,
// files }` at 0.33.0: every older phax-plan lifts to it (ac-read-old).
describe("the phax-plan's phase key", () => {
  const current = validDocuments["phax-plan"];
  const files = ["tests/a.test.ts", "tests/b.test.ts"];
  const withAcceptance: Doc = withKey(
    current,
    "phases",
    (current["phases"] as Doc[]).map((phase, i) => ({
      ...phase,
      acceptance: i === 0 ? { passedBy: "phase-02", files } : null,
    })),
  );

  it.each([
    ["0.32.0", withOracleKeys(withAcceptance)],
    ["0.28.0", withOracleKeys(withAcceptance)],
    ["0.26.0", withOracleKeys(withoutLines(withAcceptance))],
  ])("lifts the oracle key of a plan stamped %s to acceptance with passedBy", (release, doc) => {
    const old = withKey(doc, "$schema", schemaUrl("phax-plan", release));
    const parsed = parsePhaxPlan(old);
    if (!parsed.ok) throw new Error("document rejected");
    const [first, second] = toLatestPhaxPlan(parsed.value).phases;
    expect(first.acceptance).toEqual({ passedBy: "phase-02", files });
    expect(second?.acceptance ?? null).toBeNull();
    const keys = Object.keys(first);
    expect(keys).not.toContain("oracle");
    expect(keys.slice(keys.indexOf("mode"), keys.indexOf("mode") + 2)).toEqual([
      "mode",
      "acceptance",
    ]);
  });

  it("refuses an oracle phase key at the current stamp", () => {
    expect(parsePhaxPlan(withOracleKeys(withAcceptance)).ok).toBe(false);
  });
});

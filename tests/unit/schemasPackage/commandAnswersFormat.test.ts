import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { CURRENT_SHAPES } from "../../../packages/schemas/src/generated/index.js";
import {
  parseArtifactStatus,
  parseDocument,
  parseFindingList,
  parsePlanLint,
  parsePlanOverview,
  parseRunList,
  toLatestArtifactStatus,
  toLatestFindingList,
  toLatestPlanLint,
  toLatestPlanOverview,
  toLatestRunList,
  UNKNOWN,
} from "../../../packages/schemas/src/index.js";
import {
  ArtifactStatusFileSchema,
  decodeArtifactStatusFile,
  encodeArtifactStatusFile,
} from "../../../src/schemas/artifactStatusDocument.js";
import {
  decodeFindingListFile,
  encodeFindingListFile,
  FindingListFileSchema,
} from "../../../src/schemas/findingList.js";
import {
  decodePlanLintFile,
  encodePlanLintFile,
  PlanLintFileSchema,
} from "../../../src/schemas/planLint.js";
import {
  decodePlanOverviewFile,
  encodePlanOverviewFile,
  PlanOverviewFileSchema,
} from "../../../src/schemas/planOverview.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";
import { fromSchema } from "../../helpers/property/fromEffect.js";
import { checkProperty, propertyTimeout } from "../../helpers/property/harness.js";
import { validDocuments, withKey, withoutKey, type Doc } from "./documents.js";

// parse, toLatest and parseDocument for the published command answers: their
// current shapes, which carry `next`, their frozen releases, which do not, and
// run-list's frozen 0.30.0 beside its current shape.

type AnswerId = "artifact-status" | "plan-overview" | "plan-lint" | "finding-list";

/** Reads a document of any release of a format, then lifts what it read. */
type Lift = (value: never) => object;
type Parse = (
  input: unknown,
) =>
  | { readonly ok: true; readonly shape: string; readonly value: unknown }
  | { readonly ok: false };

const FORMATS: ReadonlyArray<readonly [AnswerId, Parse, Lift]> = [
  ["artifact-status", parseArtifactStatus, toLatestArtifactStatus],
  ["plan-overview", parsePlanOverview, toLatestPlanOverview],
  ["plan-lint", parsePlanLint, toLatestPlanLint],
  ["finding-list", parseFindingList, toLatestFindingList],
];

/** The format's valid document as the release wrote it, before `next`. */
const olderDocument = (id: AnswerId, release: string): Doc => ({
  ...withoutKey(validDocuments[id], "next"),
  $schema: schemaUrl(id, release),
});

/** Parses a document and lifts what it read, or answers null when it does not parse. */
const lifting =
  <T>(
    parse: (input: unknown) => { readonly ok: true; readonly value: T } | { readonly ok: false },
    toLatest: (value: T) => object,
  ) =>
  (input: unknown): object | null => {
    const parsed = parse(input);
    return parsed.ok ? toLatest(parsed.value) : null;
  };

const OLDER: ReadonlyArray<readonly [AnswerId, string, Parse, (input: unknown) => object | null]> =
  [
    [
      "artifact-status",
      "0.34.0",
      parseArtifactStatus,
      lifting(parseArtifactStatus, toLatestArtifactStatus),
    ],
    [
      "plan-overview",
      "0.34.0",
      parsePlanOverview,
      lifting(parsePlanOverview, toLatestPlanOverview),
    ],
    ["plan-lint", "0.34.0", parsePlanLint, lifting(parsePlanLint, toLatestPlanLint)],
    ["plan-lint", "0.43.0", parsePlanLint, lifting(parsePlanLint, toLatestPlanLint)],
    ["finding-list", "0.44.0", parseFindingList, lifting(parseFindingList, toLatestFindingList)],
  ];

describe.each(OLDER)("%s %s, before next", (id, release, parse, lift) => {
  const older = olderDocument(id, release);

  it("is still parsed, at its own shape", () => {
    const parsed = parse(older);
    expect(parsed.ok && parsed.shape).toBe(release);
    const identified = parseDocument(older);
    expect(identified.ok && [identified.format, identified.shape]).toEqual([id, release]);
  });

  it("lifts with next Unknown, never an empty list, and keeps every other fact", () => {
    const { $schema: _schema, ...recorded } = older;
    expect(lift(older)).toEqual({ ...recorded, next: UNKNOWN });
  });

  it("refuses next under its own stamp", () => {
    expect(parse({ ...validDocuments[id], $schema: schemaUrl(id, release) }).ok).toBe(false);
  });
});

/** The documents of a format as its current schema generates them, encoded, and its decoder. */
const generated = <S extends Schema.Constraint>(
  id: AnswerId,
  schema: S,
  encode: (value: S["Type"]) => unknown,
  decode: (input: unknown) => Result.Result<unknown, unknown>,
) => ({ id, documents: fromSchema(id, schema).map((value) => encode(value)), decode });

const asDocument = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Unknown));

describe("a document of any content", () => {
  it.each([
    generated(
      "artifact-status",
      ArtifactStatusFileSchema,
      encodeArtifactStatusFile,
      decodeArtifactStatusFile,
    ),
    generated(
      "plan-overview",
      PlanOverviewFileSchema,
      encodePlanOverviewFile,
      decodePlanOverviewFile,
    ),
    generated("plan-lint", PlanLintFileSchema, encodePlanLintFile, decodePlanLintFile),
    generated("finding-list", FindingListFileSchema, encodeFindingListFile, decodeFindingListFile),
  ])(
    "of $id reads back with its next, its last key, and is refused without it",
    ({ documents, decode }) => {
      checkProperty(documents, (document) => {
        const written = asDocument(JSON.parse(JSON.stringify(document)));
        const read = decode(written);
        expect(Result.isSuccess(read) && read.success).toEqual(written);
        expect(Object.keys(written).at(-1)).toBe("next");
        return Result.isFailure(decode(withoutKey(written, "next")));
      });
    },
    propertyTimeout(),
  );
});

describe.each(FORMATS)("%s", (id, parse, toLatest) => {
  const document = validDocuments[id];

  it("parses its current shape", () => {
    const parsed = parse(document);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.shape).toBe(CURRENT_SHAPES[id]);
  });

  it("lifts to a value without $schema and keeps every other fact", () => {
    const parsed = parse(document);
    if (!parsed.ok) throw new Error("the document does not parse");
    const { $schema: _schema, ...rest } = document;
    expect(toLatest(parsed.value as never)).toEqual(rest);
  });

  it("refuses an extra key, a missing key and a document without $schema", () => {
    expect(parse(withKey(document, "extra", 1)).ok).toBe(false);
    expect(parse(withoutKey(document, "$schema")).ok).toBe(false);
    const [first] = Object.keys(document).slice(1);
    expect(parse(withoutKey(document, first ?? "")).ok).toBe(false);
  });

  it("is identified by parseDocument from its $schema alone", () => {
    const parsed = parseDocument(document);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.format).toBe(id);
      expect(parsed.shape).toBe(CURRENT_SHAPES[id]);
    }
  });

  it("refuses another format's $schema", () => {
    const other = { ...document, $schema: schemaUrl("run-list", "0.34.0") };
    expect(parse(other).ok).toBe(false);
  });
});

describe("finding-list 0.40.0", () => {
  const by = { kind: "operator", name: "Ada Example" };
  const at = "2026-11-01T13:30:00Z";
  const fix = { fate: "fixed", commit: "1".repeat(40), pathClasses: ["code"], by, at };
  const finding = (id: string, fate: string, history: readonly unknown[]) => ({
    id,
    source: "code-review",
    severity: "bug",
    file: "src/example.ts",
    line: 12,
    message: "An empty name is accepted.",
    lens: "edge",
    escape: "unexplored-input",
    criterion: null,
    suggestion: "Refuse an empty name.",
    fate,
    history,
  });
  const findings = [
    finding("F1", "open", []),
    finding("F2", "fixed", [fix]),
    finding("F3", "deferred", [{ fate: "deferred", to: "NEXT_STEPS.md", why: "Later.", by, at }]),
    finding("F4", "unrecorded", []),
    {
      id: "C1",
      source: "compliance-review",
      severity: "deviation",
      phaseId: "phase-02",
      dimension: "files",
      message: "A planned file was not touched.",
      fate: "fixed",
      history: [fix],
    },
  ];
  const frozen: Doc = {
    $schema: schemaUrl("finding-list", "0.40.0"),
    run: { namespace: "garden", shortName: "garden-sync", runId: "r-1", state: "review_open" },
    records: "read",
    findings,
  };

  it("is still parsed, at its own shape", () => {
    const parsed = parseFindingList(frozen);
    expect(parsed.ok && parsed.shape).toBe("0.40.0");
    const identified = parseDocument(frozen);
    expect(identified.ok && identified.format === "finding-list" && identified.shape).toBe(
      "0.40.0",
    );
  });

  it("lifts with landed Unknown on a fixed finding and null on every other, never a guess", () => {
    const parsed = parseFindingList(frozen);
    if (!parsed.ok) throw new Error("the 0.40.0 list does not parse");
    const lifted = toLatestFindingList(parsed.value);
    expect(lifted.findings.map((entry) => [entry.id, entry.landed])).toEqual([
      ["F1", null],
      ["F2", UNKNOWN],
      ["F3", null],
      ["F4", null],
      ["C1", UNKNOWN],
    ]);
    expect(lifted.next).toEqual(UNKNOWN);
    expect(lifted.run.baseBranch).toEqual(UNKNOWN);
    expect(lifted.findings.map((entry) => entry.history)).toEqual(
      findings.map((entry) => entry.history),
    );
    expect("$schema" in lifted).toBe(false);
  });
});

describe("run-list 0.30.0", () => {
  const current: Doc = validDocuments["run-list"];
  const rows = current["runs"] as ReadonlyArray<Record<string, unknown>>;
  const frozen: Doc = {
    ...current,
    $schema: schemaUrl("run-list", "0.30.0"),
    runs: rows.map(({ pullRequest: _pullRequest, ...rest }) => rest),
  };

  it("is still parsed, at its own shape", () => {
    const parsed = parseRunList(frozen);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.shape).toBe("0.30.0");
    const identified = parseDocument(frozen);
    expect(identified.ok && identified.format === "run-list" && identified.shape).toBe("0.30.0");
  });

  it("lifts with pullRequest null on every row", () => {
    const parsed = parseRunList(frozen);
    if (!parsed.ok) throw new Error("the 0.30.0 list does not parse");
    const latest = toLatestRunList(parsed.value as never);
    expect(latest.runs.map((row) => row.pullRequest)).toEqual([null, null]);
  });

  it("lifts a current list unchanged apart from $schema", () => {
    const parsed = parseRunList(current);
    if (!parsed.ok) throw new Error("the current list does not parse");
    expect(parsed.shape).toBe(CURRENT_SHAPES["run-list"]);
    const { $schema: _schema, ...rest } = current;
    expect(toLatestRunList(parsed.value as never)).toEqual(rest);
  });
});

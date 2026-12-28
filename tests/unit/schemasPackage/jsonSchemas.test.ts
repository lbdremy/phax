import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ajv } from "ajv";
import { Result, Schema } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  JSON_SCHEMA_FORMATS,
  findJsonSchemaGaps,
  renderJsonSchemas,
  type JsonSchemaFormat,
} from "../../../packages/schemas/build/jsonSchemas.js";
import {
  briefRecordFormat,
  briefRequestFormat,
} from "../../../packages/schemas/src/formats/brief.js";
import {
  authoringRecordManifestFormat,
  decisionRecordManifestFormat,
  findingFateRecordManifestFormat,
  phaseRecordManifestFormat,
  reviewRecordManifestFormat,
  revisionRecordManifestFormat,
} from "../../../packages/schemas/src/formats/recordManifests.js";
import {
  gateAttributionFormat,
  gateRequestFormat,
  phaseFileReconciliationFormat,
} from "../../../packages/schemas/src/formats/recordTimeline.js";
import {
  planApprovalRecordFormat,
  planApprovalsFormat,
  planDocumentFormat,
  specApprovalRecordFormat,
  specApprovalsFormat,
  specDocumentFormat,
} from "../../../packages/schemas/src/formats/repository.js";
import {
  briefReportFormat,
  gateReportFormat,
} from "../../../packages/schemas/src/formats/reports.js";
import {
  decideVerdictsFormat,
  handDecisionAnswerFormat,
  phaxPlanExtractionFormat,
  planHandDecisionAnswerFormat,
  specHandDecisionAnswerFormat,
} from "../../../packages/schemas/src/formats/answers.js";
import {
  architectureReportFormat,
  architectureRequestFormat,
} from "../../../packages/schemas/src/formats/architecture.js";
import {
  firstReadingFormat,
  interactiveHandoffFormat,
  interactiveSessionFormat,
  reviewStopFormat,
  runListFormat,
} from "../../../packages/schemas/src/formats/interactive.js";
import {
  handoffFindingsFormat,
  phaseHandoffFormat,
} from "../../../packages/schemas/src/formats/phaseHandoff.js";
import { doRequestFormat, doTaskFormat } from "../../../packages/schemas/src/formats/doTask.js";
import {
  planAuditReportFormat,
  planAuditRequestFormat,
} from "../../../packages/schemas/src/formats/planAudit.js";
import { messageLineFormat } from "../../../packages/schemas/src/formats/messageLine.js";
import {
  codeReviewSessionFormat,
  publicationFormat,
  agentBindingFormat,
  modelResolutionFormat,
  globalFileReconciliationFormat,
  configSnapshotFormat,
  securityPostureFormat,
  adjustPlanSessionFormat,
} from "../../../packages/schemas/src/formats/runFiles.js";
import {
  phaxConfigFormat,
  phaxUserOverlayFormat,
} from "../../../packages/schemas/src/formats/configLayers.js";
import {
  acceptanceRequestFormat,
  oracleRequestFormat,
} from "../../../packages/schemas/src/formats/acceptanceRequest.js";
import {
  artifactStatusFormat,
  findingListFormat,
  planLintFormat,
  planOverviewFormat,
} from "../../../packages/schemas/src/formats/commandAnswers.js";
import {
  codeReviewAnswerFormat,
  complianceReviewAnswerFormat,
} from "../../../packages/schemas/src/formats/answers.js";
import {
  codeReviewFormat,
  complianceReviewFormat,
  costLedgerFormat,
  phaseStatusFormat,
  phaxPlanFormat,
  registryFormat,
  runStatusFormat,
} from "../../../packages/schemas/src/formats/runDirectory.js";
import { judgeEquivalence } from "../../../packages/schemas/build/equivalence.js";
import { CURRENT_SHAPES } from "../../../packages/schemas/src/generated/index.js";
import { readCorpusDocuments } from "../../../scripts/schemas-check.js";
import { writeJsonSchemas } from "../../../scripts/schemas-json.js";
import { BranchNameSchema } from "../../../src/domain/branded.js";
import { decodeRecordManifestFile } from "../../../src/schemas/authoringRecord.js";
import { draft07JsonSchema, FORMAT_IDS, type FormatId } from "../../../src/schemas/schemaUrl.js";
import { answerJsonSchema } from "../../../src/schemas/answerSchemas.js";
import { renderPublishedJsonSchema } from "../../../src/schemas/publishedJsonSchema.js";
import { SpecDocumentFileSchema } from "../../../src/schemas/specDocument.js";
import { isExportedPattern } from "../../../src/schemas/strictString.js";
import { parseCorpusFile } from "../../behaviourCorpus/corpus.js";
import { phaseStatusStopDocuments, validDocuments, withoutKey } from "./documents.js";

type Decode = (input: unknown) => Result.Result<unknown, Schema.SchemaError>;
type JsonSchemaFormatId = FormatId | "record-manifest";

const phaseManifest = validDocuments["phase-record-manifest"];
const authoringManifest = validDocuments["authoring-record-manifest"];
const decisionManifest = validDocuments["decision-record-manifest"];
const reviewManifest = validDocuments["review-record-manifest"];
const revisionManifest = validDocuments["revision-record-manifest"];

/** The test documents of each file, before phax's verdict. */
function documentsOf(format: JsonSchemaFormatId): ReadonlyArray<unknown> {
  switch (format) {
    case "phase-record-manifest":
      return [phaseManifest, withoutKey(phaseManifest, "sourceSha")];
    case "authoring-record-manifest":
      return [authoringManifest, withoutKey(authoringManifest, "sourceSha")];
    case "decision-record-manifest":
      return [
        decisionManifest,
        { ...decisionManifest, outcome: "failed", commit: null, failure: "network" },
      ];
    case "review-record-manifest":
      // A code review names its doctrine; a compliance review takes none.
      return [
        reviewManifest,
        {
          ...reviewManifest,
          review: "code-review",
          doctrine: [{ kind: "default", name: "phax-review", sha256: "c".repeat(64) }],
        },
      ];
    case "revision-record-manifest":
      return [
        revisionManifest,
        { ...revisionManifest, outcome: "unchanged", commit: null },
        { ...revisionManifest, outcome: "failed", commit: null, failure: "answer-refused" },
      ];
    case "record-manifest":
      return [phaseManifest, authoringManifest, decisionManifest, reviewManifest, revisionManifest];
    default:
      return [validDocuments[format]];
  }
}

/** phax's own current decoder for each file. */
const DECODERS: { readonly [F in JsonSchemaFormatId]: Decode } = {
  registry: registryFormat.current.shape.decode,
  "run-status": runStatusFormat.current.shape.decode,
  "phase-status": phaseStatusFormat.current.shape.decode,
  "phax-plan": phaxPlanFormat.current.shape.decode,
  "compliance-review": complianceReviewFormat.current.shape.decode,
  "plan-approvals": planApprovalsFormat.current.shape.decode,
  "spec-approvals": specApprovalsFormat.current.shape.decode,
  "phase-record-manifest": phaseRecordManifestFormat.current.shape.decode,
  "authoring-record-manifest": authoringRecordManifestFormat.current.shape.decode,
  "gate-attribution": gateAttributionFormat.current.shape.decode,
  "phase-file-reconciliation": phaseFileReconciliationFormat.current.shape.decode,
  "spec-document": specDocumentFormat.current.shape.decode,
  "plan-document": planDocumentFormat.current.shape.decode,
  "plan-approval-record": planApprovalRecordFormat.current.shape.decode,
  "spec-approval-record": specApprovalRecordFormat.current.shape.decode,
  "gate-request": gateRequestFormat.current.shape.decode,
  "brief-request": briefRequestFormat.current.shape.decode,
  "brief-record": briefRecordFormat.current.shape.decode,
  "gate-report": gateReportFormat.current.shape.decode,
  "brief-report": briefReportFormat.current.shape.decode,
  "hand-decision-answer": handDecisionAnswerFormat.current.shape.decode,
  "spec-hand-decision-answer": specHandDecisionAnswerFormat.current.shape.decode,
  "plan-hand-decision-answer": planHandDecisionAnswerFormat.current.shape.decode,
  "decision-record-manifest": decisionRecordManifestFormat.current.shape.decode,
  "review-record-manifest": reviewRecordManifestFormat.current.shape.decode,
  "revision-record-manifest": revisionRecordManifestFormat.current.shape.decode,
  "cost-ledger": costLedgerFormat.current.shape.decode,
  "code-review": codeReviewFormat.current.shape.decode,
  "code-review-answer": codeReviewAnswerFormat.current.shape.decode,
  "compliance-review-answer": complianceReviewAnswerFormat.current.shape.decode,
  "architecture-request": architectureRequestFormat.current.shape.decode,
  "architecture-report": architectureReportFormat.current.shape.decode,
  "oracle-request": oracleRequestFormat.current.shape.decode,
  "acceptance-request": acceptanceRequestFormat.current.shape.decode,
  "artifact-status": artifactStatusFormat.current.shape.decode,
  "plan-overview": planOverviewFormat.current.shape.decode,
  "plan-lint": planLintFormat.current.shape.decode,
  "finding-list": findingListFormat.current.shape.decode,
  "finding-fate-record-manifest": findingFateRecordManifestFormat.current.shape.decode,
  "phase-handoff": phaseHandoffFormat.current.shape.decode,
  "handoff-findings": handoffFindingsFormat.current.shape.decode,
  "code-review-session": codeReviewSessionFormat.current.shape.decode,
  publication: publicationFormat.current.shape.decode,
  "agent-binding": agentBindingFormat.current.shape.decode,
  "model-resolution": modelResolutionFormat.current.shape.decode,
  "global-file-reconciliation": globalFileReconciliationFormat.current.shape.decode,
  "config-snapshot": configSnapshotFormat.current.shape.decode,
  "security-posture": securityPostureFormat.current.shape.decode,
  "adjust-plan-session": adjustPlanSessionFormat.current.shape.decode,
  "phax-config": phaxConfigFormat.current.shape.decode,
  "phax-user-overlay": phaxUserOverlayFormat.current.shape.decode,
  "do-task": doTaskFormat.current.shape.decode,
  "do-request": doRequestFormat.current.shape.decode,
  "plan-audit-request": planAuditRequestFormat.current.shape.decode,
  "plan-audit-report": planAuditReportFormat.current.shape.decode,
  "message-line": messageLineFormat.current.shape.decode,
  "first-reading": firstReadingFormat.current.shape.decode,
  "interactive-handoff": interactiveHandoffFormat.current.shape.decode,
  "interactive-session": interactiveSessionFormat.current.shape.decode,
  "review-stop": reviewStopFormat.current.shape.decode,
  "run-list": runListFormat.current.shape.decode,
  "decide-verdicts": decideVerdictsFormat.current.shape.decode,
  "phax-plan-extraction": phaxPlanExtractionFormat.current.shape.decode,
  "record-manifest": decodeRecordManifestFile,
};

const rendered = renderJsonSchemas(JSON_SCHEMA_FORMATS);

function renderedSchema(entry: JsonSchemaFormat): Record<string, unknown> {
  const content = rendered.files.get(entry.fileName);
  if (content === undefined) throw new Error(`no file for ${entry.format}`);
  return JSON.parse(content) as Record<string, unknown>;
}

function withoutTitle(schema: object): object {
  const { title: _title, ...rest } = schema as Record<string, unknown>;
  return rest;
}

function acceptedDocuments(entry: JsonSchemaFormat): unknown[] {
  const format = entry.format as JsonSchemaFormatId;
  return documentsOf(format).filter((document) => Result.isSuccess(DECODERS[format](document)));
}

describe("the JSON Schema table", () => {
  it("has one entry per format id, then the record-manifest union", () => {
    expect(JSON_SCHEMA_FORMATS.map(({ format }) => format)).toEqual([
      ...FORMAT_IDS,
      "record-manifest",
    ]);
  });

  it("names each file after its format, uniquely", () => {
    const names = JSON_SCHEMA_FORMATS.map(({ fileName }) => fileName);
    expect(new Set(names).size).toBe(names.length);
    for (const entry of JSON_SCHEMA_FORMATS) {
      expect(entry.fileName).toBe(`${entry.format}.schema.json`);
      expect(entry.title).toMatch(/^phax [a-z]/);
    }
  });

  it("renders the schema each format's parse function decodes with", () => {
    const definitions = [
      registryFormat,
      runStatusFormat,
      phaseStatusFormat,
      phaxPlanFormat,
      complianceReviewFormat,
      planApprovalsFormat,
      specApprovalsFormat,
      phaseRecordManifestFormat,
      authoringRecordManifestFormat,
      gateAttributionFormat,
      phaseFileReconciliationFormat,
      specDocumentFormat,
      planDocumentFormat,
      planApprovalRecordFormat,
      specApprovalRecordFormat,
      briefRequestFormat,
      briefRecordFormat,
      gateReportFormat,
      briefReportFormat,
      handDecisionAnswerFormat,
      specHandDecisionAnswerFormat,
      planHandDecisionAnswerFormat,
      decisionRecordManifestFormat,
      reviewRecordManifestFormat,
      revisionRecordManifestFormat,
      costLedgerFormat,
      codeReviewFormat,
      architectureRequestFormat,
      architectureReportFormat,
      oracleRequestFormat,
      acceptanceRequestFormat,
      artifactStatusFormat,
      planOverviewFormat,
      planLintFormat,
      findingListFormat,
      findingFateRecordManifestFormat,
      phaseHandoffFormat,
      handoffFindingsFormat,
      codeReviewSessionFormat,
      publicationFormat,
      agentBindingFormat,
      modelResolutionFormat,
      globalFileReconciliationFormat,
      configSnapshotFormat,
      securityPostureFormat,
      adjustPlanSessionFormat,
      phaxConfigFormat,
      phaxUserOverlayFormat,
      firstReadingFormat,
      interactiveHandoffFormat,
      interactiveSessionFormat,
      reviewStopFormat,
      runListFormat,
      decideVerdictsFormat,
      doTaskFormat,
      doRequestFormat,
      planAuditRequestFormat,
      planAuditReportFormat,
      messageLineFormat,
    ];
    for (const definition of definitions) {
      const entry = JSON_SCHEMA_FORMATS.find(({ format }) => format === definition.id);
      expect(entry?.schema, definition.id).toBe(definition.current.shape.schema);
      expect(entry?.title).toBe(`phax ${definition.label}`);
    }
  });

  it("allows extra properties exactly for the formats whose decoder ignores them", () => {
    expect(
      JSON_SCHEMA_FORMATS.filter(({ excess }) => excess === "ignore").map(({ format }) => format),
    ).toEqual([
      "registry",
      "run-status",
      "phase-status",
      "gate-attribution",
      "phase-file-reconciliation",
    ]);
  });
});

describe("renderJsonSchemas over the real table", () => {
  it("renders 64 files and no failure", () => {
    expect(rendered.failures).toEqual([]);
    expect([...rendered.files.keys()]).toEqual(JSON_SCHEMA_FORMATS.map(({ fileName }) => fileName));
    expect(rendered.files.size).toBe(64);
  });

  it.each(JSON_SCHEMA_FORMATS)(
    "$format: a draft-07 schema titled from the table, as 2-space JSON",
    (entry) => {
      const content = rendered.files.get(entry.fileName) ?? "";
      const schema = renderedSchema(entry);
      expect(schema["$schema"]).toBe("http://json-schema.org/draft-07/schema#");
      expect(schema["title"]).toBe(entry.title);
      expect(content).toBe(`${JSON.stringify(schema, null, 2)}\n`);
    },
  );

  it.each(JSON_SCHEMA_FORMATS.filter(({ excess }) => excess === "error"))(
    "$format: equals JSONSchema.make of its schema, apart from the title",
    (entry) => {
      expect(withoutTitle(renderedSchema(entry))).toEqual(
        withoutTitle(draft07JsonSchema(entry.schema)),
      );
    },
  );

  it("renders the spec document's file schema, with its traceability description", () => {
    const entry = JSON_SCHEMA_FORMATS.find(({ format }) => format === "spec-document");
    if (entry === undefined) throw new Error("no spec-document entry");
    const schema = renderedSchema(entry);
    expect(schema["title"]).toBe("phax spec document");
    expect(withoutTitle(schema)).toEqual(withoutTitle(draft07JsonSchema(SpecDocumentFileSchema)));
    expect(schema["description"]).toContain("`refs` entry names an existing requirement");
  });

  // A headless authoring session answers the published document schema
  // itself: the answer schema phax states and prints is the current snapshot,
  // equal by the corpus documents both accept and refuse (§5.19).
  it.each(["spec-document", "plan-document"] as const)(
    "%s: the authoring answer schema is its current file snapshot",
    (format) => {
      const verdict = judgeEquivalence({
        released: readSnapshot(format, CURRENT_SHAPES[format]),
        generated: answerJsonSchema(format),
        documents: readCorpusDocuments(join(import.meta.dirname, "../../..")).get(format) ?? [],
      });
      expect(verdict).toEqual({ equivalent: true, disagreements: [], problem: null });
    },
  );
});

function readSnapshot(id: string, name: string): object {
  return JSON.parse(
    readFileSync(
      join(import.meta.dirname, `../../../packages/schemas/snapshots/${id}/${name}.schema.json`),
      "utf8",
    ),
  );
}

const isEven = (n: number) => n % 2 === 0;

describe("findJsonSchemaGaps", () => {
  it("finds nothing in the real schemas", () => {
    for (const entry of JSON_SCHEMA_FORMATS) {
      expect(findJsonSchemaGaps(entry.schema), entry.format).toEqual([]);
    }
  });

  it("returns the path of a filter without a jsonSchema annotation", () => {
    const Toy = Schema.Struct({
      a: Schema.Array(Schema.Struct({ n: Schema.Number.check(Schema.makeFilter(isEven)) })),
      b: Schema.Record(Schema.String, Schema.Number.check(Schema.makeFilter(isEven))),
    });
    expect(findJsonSchemaGaps(Toy)).toEqual(["a[].n", "b.*"]);
  });

  it("names a filter on the root as (root)", () => {
    const Toy = Schema.Struct({ n: Schema.Number }).check(Schema.makeFilter(({ n }) => isEven(n)));
    expect(findJsonSchemaGaps(Toy)).toEqual(["(root)"]);
  });

  it("does not flag a brand-only refinement, an annotated filter or effect's built-ins", () => {
    const Toy = Schema.Struct({
      id: Schema.String.pipe(Schema.brand("Id")),
      even: Schema.Number.check(
        Schema.makeFilter(isEven, { toJsonSchema: () => ({ multipleOf: 2 }) }),
      ),
      count: Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0)),
      name: Schema.String.check(Schema.isMinLength(1), Schema.isPattern(/^[a-z]+$/)),
      branch: BranchNameSchema,
    });
    expect(findJsonSchemaGaps(Toy)).toEqual([]);
  });

  it("follows a suspended schema once, and terminates on a recursive one", () => {
    interface Tree {
      readonly n: number;
      readonly children: ReadonlyArray<Tree>;
    }
    const Tree: Schema.Schema<Tree> = Schema.Struct({
      n: Schema.Number.check(Schema.makeFilter(isEven)),
      children: Schema.Array(Schema.suspend(() => Tree)),
    });
    expect(findJsonSchemaGaps(Tree)).toEqual(["n", "children[].n"]);
  });
});

const cleanEntry: JsonSchemaFormat = {
  format: "toy-clean",
  fileName: "toy-clean.schema.json",
  title: "phax toy",
  schema: Schema.Struct({ a: Schema.String }),
  excess: "error",
};
const gapEntry: JsonSchemaFormat = {
  format: "toy-gap",
  fileName: "toy-gap.schema.json",
  title: "phax toy with a gap",
  schema: Schema.Struct({ n: Schema.Number.check(Schema.makeFilter((n) => n > 1)) }),
  excess: "error",
};

describe("renderJsonSchemas", () => {
  it("fails a format JSONSchema.make throws on, naming it, and writes no file for it", () => {
    const throwing: JsonSchemaFormat = {
      ...cleanEntry,
      format: "toy-throws",
      fileName: "toy-throws.schema.json",
      // Effect 4's generator throws on a property name that is not a string.
      schema: Schema.Struct({ [Symbol.for("phax/toy")]: Schema.String }),
    };
    const { files, failures } = renderJsonSchemas([throwing, cleanEntry]);
    expect(failures.map(({ format }) => format)).toEqual(["toy-throws"]);
    expect(failures[0]?.reason).not.toBe("");
    expect([...files.keys()]).toEqual(["toy-clean.schema.json"]);
  });

  it("allows extra properties throughout an ignore entry, and forbids them in an error entry", () => {
    const Nested = Schema.Struct({ inner: Schema.Struct({ a: Schema.String }) });
    const { files } = renderJsonSchemas([
      { ...cleanEntry, schema: Nested, excess: "ignore" },
      { ...gapEntry, fileName: "strict.schema.json", schema: Nested },
    ]);
    const allow = JSON.parse(files.get("toy-clean.schema.json") ?? "{}") as {
      additionalProperties: unknown;
      properties: { inner: { additionalProperties: unknown } };
    };
    const strict = JSON.parse(files.get("strict.schema.json") ?? "{}") as typeof allow;
    expect(allow.additionalProperties).toBe(true);
    expect(allow.properties.inner.additionalProperties).toBe(true);
    expect(strict.additionalProperties).toBe(false);
    expect(strict.properties.inner.additionalProperties).toBe(false);
  });
});

describe("writeJsonSchemas: a format without a JSON Schema fails the build", () => {
  let errors: string[];

  beforeEach(() => {
    errors = [];
    vi.spyOn(console, "error").mockImplementation((line: string) => {
      errors.push(line);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns one failure naming the format, writes the clean file and none for the failing one", () => {
    const outDir = join(mkdtempSync(join(tmpdir(), "phax-schemas-json-")), "json");
    const failures = writeJsonSchemas([gapEntry, cleanEntry], outDir);
    expect(failures).toHaveLength(1);
    expect(failures[0]?.format).toBe("toy-gap");
    expect(failures[0]?.reason).toContain("n");
    expect(errors).toEqual([`✗ toy-gap: ${failures[0]?.reason}`]);
    expect(readdirSync(outDir)).toEqual(["toy-clean.schema.json"]);
    expect(existsSync(join(outDir, "toy-gap.schema.json"))).toBe(false);
  });

  it("clears what an earlier build left in the directory", () => {
    const outDir = mkdtempSync(join(tmpdir(), "phax-schemas-json-"));
    writeFileSync(join(outDir, "stale.schema.json"), "{}\n");
    expect(writeJsonSchemas([cleanEntry], outDir)).toEqual([]);
    expect(readdirSync(outDir)).toEqual(["toy-clean.schema.json"]);
  });
});

describe("every exported format has a usable JSON Schema", () => {
  it.each(JSON_SCHEMA_FORMATS)("$format: compiles in a standard draft-07 validator", (entry) => {
    expect(() => new Ajv().compile(renderedSchema(entry))).not.toThrow();
  });

  it.each(FORMAT_IDS)("%s: validates the valid test document", (id) => {
    const entry = JSON_SCHEMA_FORMATS.find(({ format }) => format === id);
    if (entry === undefined) throw new Error(`no entry for ${id}`);
    const validate = new Ajv().compile(renderedSchema(entry));
    expect(validate(validDocuments[id]), JSON.stringify(validate.errors)).toBe(true);
  });

  it.each(JSON_SCHEMA_FORMATS)(
    "$format: validates every document phax's current decoder accepts",
    (entry) => {
      const validate = new Ajv().compile(renderedSchema(entry));
      const accepted = acceptedDocuments(entry);
      expect(accepted).toHaveLength(documentsOf(entry.format as JsonSchemaFormatId).length);
      for (const document of accepted) {
        const valid = validate(document);
        expect(valid, JSON.stringify(validate.errors)).toBe(true);
      }
    },
  );

  it.each(JSON_SCHEMA_FORMATS)(
    "$format: admits an unknown key exactly when the entry says ignore, as phax's decoder does",
    (entry) => {
      const validate = new Ajv().compile(renderedSchema(entry));
      const [document] = acceptedDocuments(entry);
      const withUnknownKey = { ...(document as object), unknownKey: true };
      const ignores = entry.excess === "ignore";
      expect(validate(withUnknownKey)).toBe(ignores);
      expect(Result.isSuccess(DECODERS[entry.format as JsonSchemaFormatId](withUnknownKey))).toBe(
        ignores,
      );
    },
  );
});

describe("a phase status's stop", () => {
  // status.json ignores unknown keys, but its stop refuses one: the published
  // contract says so too, so a validator and phax's decoder agree on each variant.
  it.each(Object.entries(phaseStatusStopDocuments))(
    "is refused with an unknown key in its %s stop, by the JSON Schema and by phax",
    (_label, document) => {
      const entry = JSON_SCHEMA_FORMATS.find(({ format }) => format === "phase-status");
      if (entry === undefined) throw new Error("no entry for phase-status");
      const validate = new Ajv().compile(renderedSchema(entry));
      const { stop } = document as { stop: object };
      const withUnknownStopKey = { ...(document as object), stop: { ...stop, unknownKey: true } };
      expect(validate(document)).toBe(true);
      expect(validate(withUnknownStopKey)).toBe(false);
      expect(Result.isSuccess(DECODERS["phase-status"](withUnknownStopKey))).toBe(false);
    },
  );
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

describe("a template literal part with a non-empty check", () => {
  const patternOf = (part: Schema.String | Schema.NonEmptyString): unknown => {
    const document = renderPublishedJsonSchema({
      schema: Schema.Struct({ origin: Schema.TemplateLiteral(["prefix:", part]) }),
      title: "garden-sync origin",
      excess: "error",
    });
    const properties = document["properties"];
    if (!isRecord(properties) || !isRecord(properties["origin"])) {
      throw new Error("no origin property");
    }
    return properties["origin"]["pattern"];
  };

  it("renders [\\s\\S]+, refusing an empty part", () => {
    expect(patternOf(Schema.NonEmptyString)).toBe(String.raw`^prefix:[\s\S]+$`);
  });

  it("leaves a plain string part as [\\s\\S]*?", () => {
    expect(patternOf(Schema.String)).toBe(String.raw`^prefix:[\s\S]*?$`);
  });

  // The rendered tree does not say which node a pattern came from, so a schema where another
  // node renders the corrected template's pattern is refused rather than tightened by mistake.
  const render = (fields: Schema.Struct.Fields) => () =>
    renderPublishedJsonSchema({
      schema: Schema.Struct(fields),
      title: "garden-sync origins",
      excess: "error",
    });

  it("refuses to render a plain-string template beside a non-empty one of the same pattern", () => {
    expect(
      render({
        planted: Schema.TemplateLiteral(["bed:", Schema.NonEmptyString]),
        sown: Schema.TemplateLiteral(["bed:", Schema.String]),
      }),
    ).toThrow(String.raw`^bed:[\s\S]*?$`);
  });

  it("refuses to render a hand-written pattern equal to a corrected template's", () => {
    expect(
      render({
        planted: Schema.TemplateLiteral(["bed:", Schema.NonEmptyString]),
        label: Schema.String.check(isExportedPattern(/^bed:[\s\S]*?$/)),
      }),
    ).toThrow(String.raw`^bed:[\s\S]*?$`);
  });

  it("refuses two templates of one rendered pattern corrected differently", () => {
    expect(
      render({
        first: Schema.TemplateLiteral(["bed:", Schema.NonEmptyString, Schema.String]),
        last: Schema.TemplateLiteral(["bed:", Schema.String, Schema.NonEmptyString]),
      }),
    ).toThrow("cannot tell them apart");
  });

  it("corrects a template whose pattern no other node renders", () => {
    const document = render({
      planted: Schema.TemplateLiteral(["bed:", Schema.NonEmptyString]),
      sown: Schema.TemplateLiteral(["row:", Schema.String]),
    })();
    const properties = document["properties"];
    if (
      !isRecord(properties) ||
      !isRecord(properties["planted"]) ||
      !isRecord(properties["sown"])
    ) {
      throw new Error("no planted or sown property");
    }
    expect([properties["planted"]["pattern"], properties["sown"]["pattern"]]).toEqual([
      String.raw`^bed:[\s\S]+$`,
      String.raw`^row:[\s\S]*?$`,
    ]);
  });
});

describe("the security-posture snapshots' beforeGate origin", () => {
  const corpus = parseCorpusFile(
    readFileSync(
      join(import.meta.dirname, "../../behaviourCorpus/cases/formats/security-posture.json"),
      "utf8",
    ),
    "security-posture.json",
  );
  if (!("format" in corpus)) throw new Error("security-posture.json is not a format case file");

  const inputOf = (
    cases: ReadonlyArray<{ name: string; input: unknown }> | undefined,
    name: string,
  ) => {
    const found = cases?.find((each) => each.name === name);
    if (found === undefined) throw new Error(`no corpus case ${name}`);
    return found.input;
  };

  /** The document with its first protected glob's origin set to `origin`. */
  const withFirstOrigin = (document: unknown, origin: string): Record<string, unknown> => {
    const copy: unknown = JSON.parse(JSON.stringify(document));
    if (!isRecord(copy)) throw new Error("not an object");
    const protectedPaths = copy["protectedPaths"];
    if (!isRecord(protectedPaths)) throw new Error("no protected paths");
    const globs: unknown = protectedPaths["globs"];
    if (!Array.isArray(globs)) throw new Error("no protected globs");
    const first: unknown = globs[0];
    if (!isRecord(first)) throw new Error("no protected glob");
    first["origin"] = origin;
    return copy;
  };

  const snapshots = [
    {
      snapshot: CURRENT_SHAPES["security-posture"],
      document: inputOf(corpus.current, "accepts the spec's after example"),
    },
    {
      snapshot: "pre-schema",
      document: inputOf(
        corpus.shapes["pre-schema"],
        "accepts version 5 with every agent-command source, the mcp-narrowed mark and a closed stop",
      ),
    },
  ];

  it.each(snapshots)("$snapshot refuses beforeGate: at the origin", ({ snapshot, document }) => {
    const validate = new Ajv({ strict: false }).compile(readSnapshot("security-posture", snapshot));
    expect(validate(withFirstOrigin(document, "beforeGate:"))).toBe(false);
    expect(validate.errors?.map((error) => error.instancePath)).toContain(
      "/protectedPaths/globs/0/origin",
    );
  });

  it.each(snapshots)("$snapshot accepts beforeGate:lint", ({ snapshot, document }) => {
    const validate = new Ajv({ strict: false }).compile(readSnapshot("security-posture", snapshot));
    const valid = validate(withFirstOrigin(document, "beforeGate:lint"));
    expect(valid, JSON.stringify(validate.errors)).toBe(true);
  });
});

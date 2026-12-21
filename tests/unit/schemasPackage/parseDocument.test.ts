import { Schema } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  MISSING_SCHEMA_MESSAGE,
  makeDocumentParser,
} from "../../../packages/schemas/src/document.js";
import {
  phaseRecordManifestFormat,
  type PhaseRecordManifestShapes,
} from "../../../packages/schemas/src/formats/recordManifests.js";
import { CURRENT_SHAPES, PACKAGE_VERSION } from "../../../packages/schemas/src/generated/index.js";
import { parseComplianceReview, parseDocument } from "../../../packages/schemas/src/index.js";
import type { Parsed } from "../../../packages/schemas/src/parsed.js";
import {
  defineFormat,
  developmentBuildMessage,
  newerReleaseMessage,
  unknownFormatMessage,
  type Shape,
} from "../../../packages/schemas/src/shapes.js";
import { FORMAT_DEFINITIONS } from "../../../packages/schemas/build/jsonSchemas.js";
import { ANSWER_FORMATS, type AnswerFormatId } from "../../../src/schemas/answerSchemas.js";
import { CURRENT_STAMPS } from "../../../src/schemas/release.js";
import { FORMAT_IDS, schemaUrl, type FormatId } from "../../../src/schemas/schemaUrl.js";
import {
  belowOwnReleaseMessage,
  complianceReviewV0_17_0Document,
  preSchemaDocuments,
  validDocuments,
} from "./documents.js";

// A version-2 phase manifest as 0.16.0 wrote it: no `$schema`.
const v2Manifest = preSchemaDocuments["phase-record-manifest"];

// Derived from the package version, so a release bump never breaks these tests.
const NEWER_RELEASE = `${Number(PACKAGE_VERSION.split(".")[0]) + 1}.0.0`;
const NEXT_PACKAGE_VERSION = `${PACKAGE_VERSION.split(".")[0]}.${Number(PACKAGE_VERSION.split(".")[1]) + 1}.0`;

// The answer formats: each reads under a `$schema` const naming its own stamp.
const ANSWER_FORMAT_IDS = Object.keys(ANSWER_FORMATS) as ReadonlyArray<AnswerFormatId>;
// The code review and compliance review files carry such a const too, though they are no
// answer format any more: the review sessions answer code-review-answer and
// compliance-review-answer. So does the phase handoff, though it is no provider answer:
// the agent writes it through `phax handoff`, and the spec keeps it strict at its stamp.
// So does the do-task document, a strict input `phax do` reads at its stamp alone.
const CONST_STAMPED_IDS: ReadonlyArray<FormatId> = [
  ...ANSWER_FORMAT_IDS,
  "code-review",
  "compliance-review",
  "phase-handoff",
  "do-task",
];

/** The stamp a document of `formatId` carries to be read as the package's current shape. */
function ownStamp(formatId: FormatId): string {
  return CONST_STAMPED_IDS.includes(formatId) ? CURRENT_STAMPS[formatId] : PACKAGE_VERSION;
}

function expectFailure(result: Parsed<unknown>, path: string, message?: string) {
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.error.path).toBe(path);
  expect(result.error.message).not.toBe("");
  if (message !== undefined) expect(result.error.message).toBe(message);
}

describe("parseDocument", () => {
  it("fails a document without $schema, pointing to parsePhaseRecordManifest", () => {
    const result = parseDocument(v2Manifest);
    expectFailure(result, "$schema", MISSING_SCHEMA_MESSAGE);
    expect(result.ok ? "" : result.error.message).toContain("parsePhaseRecordManifest");
  });

  it("fails an unknown format id, naming the URL and the package version", () => {
    const url = "https://docs.phax.run/schemas/launch-codes/0.16.0.json";
    const result = parseDocument({ $schema: url });
    expectFailure(result, "$schema", unknownFormatMessage(url, PACKAGE_VERSION));
    expect(result.ok ? "" : result.error.message).toBe(
      `${url} names a format unknown to @lbdremy/phax-schemas ${PACKAGE_VERSION} — upgrade the package`,
    );
  });

  it.each([
    ["gate-diagnostics", "0.20.0", " (replaced by gate-report)"],
    ["brief-answer", "0.20.0", " (replaced by brief-report)"],
    ["gate-pending", "0.19.0", ""],
  ])(
    "refuses a retired %s document by name, without advising an upgrade",
    (id, release, successor) => {
      const url = `https://docs.phax.run/schemas/${id}/${release}.json`;
      const result = parseDocument({ $schema: url });
      expect(result.ok ? "" : result.error.message).toBe(
        `${url} names ${id}, a retired format that @lbdremy/phax-schemas no longer reads${successor}`,
      );
    },
  );

  it("fails a manifest written by a newer release with the spec's message", () => {
    const result = parseDocument({
      ...v2Manifest,
      $schema: schemaUrl("phase-record-manifest", NEWER_RELEASE),
    });
    expectFailure(
      result,
      "$schema",
      `phase-record-manifest ${NEWER_RELEASE} is newer than @lbdremy/phax-schemas ${PACKAGE_VERSION} — upgrade the package`,
    );
    expect(result.ok ? "" : result.error.message).toBe(
      newerReleaseMessage("phase-record-manifest", NEWER_RELEASE, PACKAGE_VERSION),
    );
  });

  it("fails a timeline file without $schema, pointing to its parse function", () => {
    const result = parseDocument(preSchemaDocuments["gate-attribution"]);
    expectFailure(result, "$schema", MISSING_SCHEMA_MESSAGE);
    expect(result.ok ? "" : result.error.message).toContain("parseGateAttribution");
  });

  it("fails a format the package does not read yet with the upgrade message", () => {
    const url = "https://docs.phax.run/schemas/not-a-format/0.16.0.json";
    expectFailure(
      parseDocument({ $schema: url }),
      "$schema",
      unknownFormatMessage(url, PACKAGE_VERSION),
    );
  });

  it.each(FORMAT_IDS)(
    "reaches the %s definition, which reads no $schema shape below its own release",
    (formatId) => {
      expectFailure(
        parseDocument({ ...validDocuments[formatId], $schema: schemaUrl(formatId, "0.1.0") }),
        "$schema",
        belowOwnReleaseMessage(formatId, "0.1.0"),
      );
    },
  );

  // An answer format's `$schema` is a const, its current stamp: it reads only
  // that stamp. Any other format reads any stamp up to the package's release.
  it.each(FORMAT_IDS)(
    "reads a %s at the package's own release with phax's decoder, as its current shape",
    (formatId) => {
      const document = {
        ...validDocuments[formatId],
        $schema: schemaUrl(formatId, ownStamp(formatId)),
      };
      expect(parseDocument(document)).toEqual({
        ok: true,
        format: formatId,
        shape: CURRENT_SHAPES[formatId],
        value: document,
      });
    },
  );

  // The compliance review's and the code review's `$schema` are consts since 0.32.0, as an
  // answer format's is.
  it.each(CONST_STAMPED_IDS)(
    "refuses a %s stamped above its current stamp at $schema, once a release has named its shape",
    (formatId) => {
      // The format as the next release leaves it: its `next` shape renamed to
      // the stamp, the package one release later. The stamp's const reads only
      // itself, so a later stamp maps to that shape and fails there.
      const definition = FORMAT_DEFINITIONS[formatId];
      const released = defineFormat(
        {
          ...definition,
          current: { name: CURRENT_STAMPS[formatId], shape: definition.current.shape },
        } as never,
        { packageVersion: NEXT_PACKAGE_VERSION },
      );
      const above = {
        ...validDocuments[formatId],
        $schema: schemaUrl(formatId, NEXT_PACKAGE_VERSION),
      };
      const result = released.parse(above);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.path).toBe("$schema");
      const own = {
        ...validDocuments[formatId],
        $schema: schemaUrl(formatId, CURRENT_STAMPS[formatId]),
      };
      expect(released.parse(own).ok).toBe(true);
    },
  );

  // The compliance review reads at each of its shapes: pre-schema, its frozen
  // 0.17.0 stamp, and its own 0.32.0 stamp; each by its own decoder.
  it("reads a compliance review at 0.17.0 as shape 0.17.0, and at its own stamp as the current shape", () => {
    expect(parseDocument(complianceReviewV0_17_0Document)).toEqual({
      ok: true,
      format: "compliance-review",
      shape: "0.17.0",
      value: complianceReviewV0_17_0Document,
    });
    const current = validDocuments["compliance-review"];
    expect(parseDocument(current)).toMatchObject({
      ok: true,
      format: "compliance-review",
      shape: CURRENT_SHAPES["compliance-review"],
    });
  });

  it("reads a compliance review without $schema as shape pre-schema", () => {
    expect(parseComplianceReview(preSchemaDocuments["compliance-review"])).toMatchObject({
      ok: true,
      shape: "pre-schema",
    });
  });

  it.each(["unplannedChanges", "unmetPromises"])(
    "refuses a compliance review at its own stamp without %s, naming it",
    (key) => {
      const { [key]: _gone, ...without } = validDocuments["compliance-review"];
      const result = parseDocument(without);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.path).toContain(key);
    },
  );

  it.each(FORMAT_IDS)(
    "reads every format id: a %s written by a newer release is named, never unknown",
    (formatId) => {
      const url = schemaUrl(formatId, NEWER_RELEASE);
      const result = parseDocument({ $schema: url });
      expectFailure(
        result,
        "$schema",
        newerReleaseMessage(formatId, NEWER_RELEASE, PACKAGE_VERSION),
      );
      expect(result.ok ? "" : result.error.message).not.toBe(
        unknownFormatMessage(url, PACKAGE_VERSION),
      );
    },
  );

  it("fails a phase-record-manifest at the package's own release with its current shape's own violation", () => {
    const result = parseDocument({
      ...v2Manifest,
      $schema: schemaUrl("phase-record-manifest", PACKAGE_VERSION),
    });
    // The current shape carries no `version`, and the manifest rejects unknown keys.
    expectFailure(result, "version");
    expect(result.ok ? "" : result.error.message).not.toContain("shape is known");
  });

  it.each([
    ["a non-URL string", "record.json"],
    ["a number", 3],
    ["a URL without a release", "https://docs.phax.run/schemas/phase-record-manifest.json"],
  ])("fails a malformed $schema (%s)", (_label, value) => {
    const result = parseDocument({ $schema: value });
    expectFailure(result, "$schema");
    expect(result.ok ? "" : result.error.message).toContain("expected https://docs.phax.run");
  });

  it.each([
    ["null", null],
    ["an array", [v2Manifest]],
    ["a string", "{}"],
    ["undefined", undefined],
  ])("fails a non-object (%s) at the root", (_label, value) => {
    expectFailure(parseDocument(value), "");
  });

  it("never throws", () => {
    const inputs: ReadonlyArray<unknown> = [
      undefined,
      null,
      0,
      "x",
      [],
      {},
      v2Manifest,
      { $schema: null },
      { $schema: "https://docs.phax.run/schemas/constructor/0.1.0.json" },
      { $schema: "https://docs.phax.run/schemas/__proto__/0.1.0.json" },
      { $schema: schemaUrl("phase-record-manifest", "0.1.0") },
      { $schema: schemaUrl("phase-record-manifest", "99.0.0") },
    ];
    for (const input of inputs) expect(() => parseDocument(input)).not.toThrow();
  });
});

// A toy format with a frozen pre-schema shape and a release-named current
// shape that carries $schema, so identification by $schema alone is proven
// before any real format has one.
function toyShape<A, I>(schema: Schema.Codec<A, I>): Shape<A> {
  return {
    schema,
    decode: Schema.decodeUnknownResult(schema, { onExcessProperty: "error", reportInput: true }),
  };
}
const PreSchemaToy = Schema.Struct({ a: Schema.String });
const Toy = Schema.Struct({ $schema: Schema.String, a: Schema.String });
type ToyShapes = { "pre-schema": typeof PreSchemaToy.Type; "0.12.0": typeof Toy.Type };
const toy = defineFormat<ToyShapes>(
  {
    id: "gate-attribution",
    label: "toy document",
    preSchema: toyShape(PreSchemaToy),
    releases: [],
    current: { name: "0.12.0", shape: toyShape(Toy) },
  },
  { packageVersion: "0.13.0", firstSupportedRelease: null },
);
const parseToyDocument = makeDocumentParser<{ "gate-attribution": ToyShapes }>(
  { "gate-attribution": toy },
  { packageVersion: "0.13.0" },
);

describe("makeDocumentParser", () => {
  it("identifies two documents with identical content the same way, whatever their files are named", () => {
    const content = JSON.stringify({ $schema: schemaUrl("gate-attribution", "0.12.0"), a: "x" });
    const files = new Map([
      ["gate-attribution.json", content],
      ["renamed-copy.json", content],
    ]);
    const results = [...files.values()].map((text) => parseToyDocument(JSON.parse(text)));
    for (const result of results) {
      expect(result).toEqual({
        ok: true,
        format: "gate-attribution",
        shape: "0.12.0",
        value: { $schema: schemaUrl("gate-attribution", "0.12.0"), a: "x" },
      });
    }
  });

  it("resolves a later release to the latest shape at or below it", () => {
    const result = parseToyDocument({ $schema: schemaUrl("gate-attribution", "0.13.0"), a: "x" });
    expect(result.ok && result.format === "gate-attribution" && result.shape).toBe("0.12.0");
  });

  it("names another format as unknown to the parser with its own package version", () => {
    const url = schemaUrl("registry", "0.12.0");
    expectFailure(
      parseToyDocument({ $schema: url }),
      "$schema",
      unknownFormatMessage(url, "0.13.0"),
    );
  });

  it("fails a pre-schema document, even one its format reads, pointing to the parse function", () => {
    expect(toy.parse({ a: "x" })).toEqual({ ok: true, shape: "pre-schema", value: { a: "x" } });
    expectFailure(parseToyDocument({ a: "x" }), "$schema", MISSING_SCHEMA_MESSAGE);
  });

  it("reports the definition's own failure when the document does not match its shape", () => {
    const result = parseToyDocument({ $schema: schemaUrl("gate-attribution", "0.12.0"), a: 1 });
    expectFailure(result, "a");
  });

  it("fails a real format's document below an injected first supported release as a development build", () => {
    // The phase record manifest's own shapes, read by a package whose first
    // supported release is its own version: as a release cut leaves it.
    const manifest = defineFormat<PhaseRecordManifestShapes>(phaseRecordManifestFormat, {
      packageVersion: NEWER_RELEASE,
      firstSupportedRelease: NEWER_RELEASE,
    });
    const parse = makeDocumentParser<{ "phase-record-manifest": PhaseRecordManifestShapes }>(
      { "phase-record-manifest": manifest },
      { packageVersion: NEWER_RELEASE },
    );
    const url = schemaUrl("phase-record-manifest", PACKAGE_VERSION);
    const document = { ...validDocuments["phase-record-manifest"], $schema: url };
    expectFailure(parse(document), "$schema", developmentBuildMessage(url, NEWER_RELEASE));
    expectFailure(manifest.parse(document), "$schema", developmentBuildMessage(url, NEWER_RELEASE));
  });

  it("takes exactly one parameter: the value", () => {
    expect(parseToyDocument.length).toBe(1);
    expect(parseDocument.length).toBe(1);
    expectTypeOf<Parameters<typeof parseToyDocument>>().toEqualTypeOf<[input: unknown]>();
    expectTypeOf<Parameters<typeof parseDocument>>().toEqualTypeOf<[input: unknown]>();
  });
});

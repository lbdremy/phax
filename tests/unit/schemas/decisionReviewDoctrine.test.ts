import { Result, Schema } from "effect";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  parseDecisionRecordManifest,
  parseReviewRecordManifest,
  toLatestDecisionRecordManifest,
  toLatestReviewRecordManifest,
} from "../../../packages/schemas/src/formats/recordManifests.js";
import {
  decodeDecisionRecordManifestFile,
  encodeDecisionRecordManifest,
} from "../../../src/schemas/decisionRecord.js";
import {
  CodeReviewDoctrineSourceSchema,
  SessionDoctrineSourceSchema,
  type CodeReviewDoctrineSource,
  type SessionDoctrineSource,
} from "../../../src/schemas/doctrineSource.js";
import { readRecordManifestFile, withSchemaUrl } from "../../../src/schemas/persisted.js";
import {
  decodeReviewRecordManifestFile,
  encodeReviewRecordManifest,
  type WrittenReviewRecordManifest,
} from "../../../src/schemas/reviewRecord.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";
import { directRouting } from "../../helpers/routingRecord.js";
import { validDocuments } from "../schemasPackage/documents.js";

// The decision record and the code-review record name their doctrine: a decision record as the
// session sources the authoring and revision records already use, a code-review record as the
// default review skill or the project's copy at the run base.

const A = "a".repeat(64);
const B = "b".repeat(64);
const C = "c".repeat(64);
const BASE = "0123456789abcdef0123456789abcdef01234567";
const BASE_256 = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const decisionFile = (): Record<string, unknown> => ({
  ...(validDocuments["decision-record-manifest"] as Record<string, unknown>),
});

describe("a decision record's doctrine", () => {
  const SOURCES: readonly SessionDoctrineSource[] = [
    { kind: "default", name: "phax-decide-spec", sha256: A },
    { kind: "project", path: ".claude/skills/phax-decide-spec/SKILL.md", sha256: B },
    { kind: "file", path: "docs/doctrine/spec.md", sha256: C },
  ];

  it("is accepted with a source of each kind, and written back as it was read", () => {
    const document = { ...decisionFile(), doctrine: SOURCES };
    const decoded = decodeDecisionRecordManifestFile(document);
    expect(Result.isSuccess(decoded)).toBe(true);
    if (Result.isFailure(decoded)) return;
    expect(encodeDecisionRecordManifest(decoded.success)).toEqual(document);
  });

  it.each([
    ["a skill source", { kind: "skill", name: "phax-decide-spec", source: "bundled", sha256: A }],
    [
      "a source with a fingerprint",
      { kind: "file", path: "docs/doctrine/spec.md", fingerprint: A },
    ],
    ["a default source with a path", { kind: "default", name: "x", path: "y", sha256: A }],
  ])("refuses %s", (_label, source) => {
    expect(
      Result.isFailure(decodeDecisionRecordManifestFile({ ...decisionFile(), doctrine: [source] })),
    ).toBe(true);
    const read = readRecordManifestFile("decision/x/01/record.json", {
      ...decisionFile(),
      doctrine: [source],
    });
    expect(Result.isFailure(read)).toBe(true);
  });

  // A frozen decision manifest names a skill, bundled or the project's copy, or a file, each with a
  // `fingerprint`. One lift serves every frozen shape: the default skill, the project's copy at
  // its conventional path, or the file, and the fingerprint as the sha256.
  const FROZEN_SHAPES = ["0.25.0", "0.28.0", "0.30.0", "0.34.0"] as const;
  const LIFTS: ReadonlyArray<
    readonly [label: string, frozen: object, lifted: SessionDoctrineSource]
  > = [
    [
      "a bundled skill",
      { kind: "skill", name: "phax-decide-spec", source: "bundled", fingerprint: A },
      { kind: "default", name: "phax-decide-spec", sha256: A },
    ],
    [
      "a project skill",
      { kind: "skill", name: "phax-decide-plan", source: "project", fingerprint: B },
      { kind: "project", path: ".claude/skills/phax-decide-plan/SKILL.md", sha256: B },
    ],
    [
      "a file",
      { kind: "file", path: "docs/doctrine/spec.md", fingerprint: C },
      { kind: "file", path: "docs/doctrine/spec.md", sha256: C },
    ],
  ];

  describe.each(FROZEN_SHAPES)("a manifest stamped %s", (release) => {
    it.each(LIFTS)(
      "lifts %s to its current source, with the same hash",
      (_label, frozen, lifted) => {
        const old = {
          ...decisionFile(),
          $schema: schemaUrl("decision-record-manifest", release),
          doctrine: [frozen],
        };
        const read = readRecordManifestFile("decision/x/01/record.json", old);
        expect(Result.isSuccess(read) && read.success).toMatchObject({ doctrine: [lifted] });

        const parsed = parseDecisionRecordManifest(old);
        if (!parsed.ok) throw new Error("document rejected");
        expect(parsed.shape).toBe(release);
        expect(toLatestDecisionRecordManifest(parsed.value)).toMatchObject({ doctrine: [lifted] });
      },
    );

    it("refuses a source of the current shape", () => {
      const old = {
        ...decisionFile(),
        $schema: schemaUrl("decision-record-manifest", release),
        doctrine: [{ kind: "default", name: "phax-decide-spec", sha256: A }],
      };
      expect(Result.isFailure(readRecordManifestFile("decision/x/01/record.json", old))).toBe(true);
    });
  });
});

describe("a code-review record's doctrine", () => {
  const RUN = { kind: "review", runId: "2610270900-example", review: "code-review" } as const;
  const SOURCES: readonly CodeReviewDoctrineSource[] = [
    { kind: "default", name: "phax-review", sha256: A },
    { kind: "project", path: ".claude/skills/phax-review/SKILL.md", base: BASE, sha256: B },
  ];
  const codeFile = (doctrine: unknown = SOURCES): Record<string, unknown> => ({
    ...encodeReviewRecordManifest(
      withSchemaUrl("review-record-manifest", {
        ...RUN,
        routing: directRouting(),
        doctrine: [],
      } satisfies WrittenReviewRecordManifest),
    ),
    doctrine,
  });
  const complianceFile = (): Record<string, unknown> => {
    const { doctrine: _doctrine, ...rest } = codeFile();
    return { ...rest, review: "compliance-review" };
  };

  it("is accepted with a source of each kind, a project copy naming its run base in full", () => {
    expect(Result.isSuccess(decodeReviewRecordManifestFile(codeFile()))).toBe(true);
    const sha256Base = [{ ...SOURCES[1], base: BASE_256 }];
    expect(Result.isSuccess(decodeReviewRecordManifestFile(codeFile(sha256Base)))).toBe(true);
  });

  it("is required of a code review, with no key left out", () => {
    const { doctrine: _doctrine, ...without } = codeFile();
    expect(Result.isFailure(decodeReviewRecordManifestFile(without))).toBe(true);
    expect(Result.isFailure(readRecordManifestFile("run/code-review/record.json", without))).toBe(
      true,
    );
  });

  it("is refused of a compliance review, which follows none", () => {
    expect(Result.isSuccess(decodeReviewRecordManifestFile(complianceFile()))).toBe(true);
    const withDoctrine = { ...complianceFile(), doctrine: SOURCES };
    expect(Result.isFailure(decodeReviewRecordManifestFile(withDoctrine))).toBe(true);
    expect(
      Result.isFailure(readRecordManifestFile("run/compliance-review/record.json", withDoctrine)),
    ).toBe(true);
  });

  it.each([
    ["a file source", { kind: "file", path: "docs/doctrine/review.md", sha256: A }],
    ["a project source without its base", { kind: "project", path: "x.md", sha256: A }],
    ["a base of 39 characters", { ...SOURCES[1], base: BASE.slice(1) }],
    ["a base that is a branch name", { ...SOURCES[1], base: "main" }],
    ["a base in capitals", { ...SOURCES[1], base: BASE.toUpperCase() }],
    ["a default source with a base", { ...SOURCES[0], base: BASE }],
    ["a sha256 of 63 characters", { ...SOURCES[0], sha256: "a".repeat(63) }],
  ])("refuses %s", (_label, source) => {
    expect(Result.isFailure(decodeReviewRecordManifestFile(codeFile([source])))).toBe(true);
  });

  it("reads a 0.45.0 code review, which recorded none, as not recorded", () => {
    const { doctrine: _doctrine, ...rest } = codeFile();
    const older = { ...rest, $schema: schemaUrl("review-record-manifest", "0.45.0") };
    const read = readRecordManifestFile("run/code-review/record.json", older);
    expect(Result.isSuccess(read) && read.success).toEqual({
      kind: "review",
      runId: RUN.runId,
      review: "code-review",
      routing: directRouting(),
      doctrine: null,
    });
    const parsed = parseReviewRecordManifest(older);
    if (!parsed.ok) throw new Error("document rejected");
    expect(parsed.shape).toBe("0.45.0");
    expect(toLatestReviewRecordManifest(parsed.value)).toMatchObject({ doctrine: null });
  });

  it("reads a 0.45.0 compliance review as it was, with no doctrine key at all", () => {
    const older = { ...complianceFile(), $schema: schemaUrl("review-record-manifest", "0.45.0") };
    const read = readRecordManifestFile("run/compliance-review/record.json", older);
    expect(Result.isSuccess(read)).toBe(true);
    expect(Result.isSuccess(read) && read.success).not.toHaveProperty("doctrine");
  });

  it("refuses a doctrine in a 0.45.0 manifest, which had none", () => {
    const older = { ...codeFile(), $schema: schemaUrl("review-record-manifest", "0.45.0") };
    expect(Result.isFailure(readRecordManifestFile("run/code-review/record.json", older))).toBe(
      true,
    );
  });
});

describe("doctrine sources round-trip through their schemas", () => {
  const hex = (length: number) => fc.stringMatching(new RegExp(`^[0-9a-f]{${length}}$`));
  const word = fc.stringMatching(/^[a-z][a-z0-9-]{0,20}$/);
  const path = fc.stringMatching(/^[a-z][a-z0-9/.-]{0,30}$/);

  const sessionSource: fc.Arbitrary<SessionDoctrineSource> = fc.oneof(
    fc.record({ kind: fc.constant("default" as const), name: word, sha256: hex(64) }),
    fc.record({ kind: fc.constant("project" as const), path, sha256: hex(64) }),
    fc.record({ kind: fc.constant("file" as const), path, sha256: hex(64) }),
  );
  const reviewSource: fc.Arbitrary<CodeReviewDoctrineSource> = fc.oneof(
    fc.record({ kind: fc.constant("default" as const), name: word, sha256: hex(64) }),
    fc.record({
      kind: fc.constant("project" as const),
      path,
      base: fc.oneof(hex(40), hex(64)),
      sha256: hex(64),
    }),
  );

  it("as a decision record's doctrine, and as a code review's", () => {
    fc.assert(
      fc.property(fc.array(sessionSource, { maxLength: 4 }), (doctrine) => {
        const document = { ...decisionFile(), doctrine };
        const decoded = decodeDecisionRecordManifestFile(document);
        expect(Result.isSuccess(decoded)).toBe(true);
        if (Result.isSuccess(decoded)) {
          expect(encodeDecisionRecordManifest(decoded.success)).toEqual(document);
        }
      }),
    );
    fc.assert(
      fc.property(fc.array(reviewSource, { maxLength: 4 }), (doctrine) => {
        const decoded = Schema.decodeUnknownResult(Schema.Array(CodeReviewDoctrineSourceSchema))(
          doctrine,
        );
        expect(Result.isSuccess(decoded)).toBe(true);
        const file = encodeReviewRecordManifest(
          withSchemaUrl("review-record-manifest", {
            kind: "review",
            runId: "2610270900-example",
            review: "code-review",
            routing: directRouting(),
            doctrine,
          }),
        );
        const again = decodeReviewRecordManifestFile(file);
        expect(Result.isSuccess(again) && again.success).toEqual(file);
      }),
    );
  });

  it("and a code review names no file source, which only a session's doctrine can be", () => {
    const decodeSession = Schema.decodeUnknownResult(SessionDoctrineSourceSchema);
    const decodeReview = Schema.decodeUnknownResult(CodeReviewDoctrineSourceSchema);
    const file = { kind: "file", path: "x", sha256: A };
    expect(Result.isSuccess(decodeSession(file))).toBe(true);
    expect(Result.isFailure(decodeReview(file))).toBe(true);
  });
});

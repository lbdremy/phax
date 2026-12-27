import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { decodeRecordManifestFile } from "../../src/schemas/authoringRecord.js";
import {
  currentSchemaUrl,
  readRecordManifestFile,
  withSchemaUrl,
} from "../../src/schemas/persisted.js";
import {
  REVIEW_RECORD_FILES,
  ReviewRecordKindSchema,
  decodeReviewRecordManifestFile,
  encodeReviewRecordManifest,
  isReviewRecordManifest,
  type ReviewRecordKind,
  type ReviewRecordManifest,
  type WrittenReviewRecordManifest,
} from "../../src/schemas/reviewRecord.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { defaultReviewDoctrine } from "../helpers/doctrineRecord.js";
import { directRouting } from "../helpers/routingRecord.js";

// The review record manifest (spec headless-code-review §5.25): born with
// `$schema`, every key required. It names the routing the review ran on and,
// for a code review, the doctrine it followed; the 0.29.0 and 0.45.0 shapes
// are frozen.

const REVIEWS: readonly ReviewRecordKind[] = ["compliance-review", "code-review"];

const RUN = { kind: "review", runId: "2610270900-example" } as const;

function written(review: ReviewRecordKind): WrittenReviewRecordManifest {
  return review === "code-review"
    ? { ...RUN, review, routing: directRouting(), doctrine: defaultReviewDoctrine() }
    : { ...RUN, review, routing: directRouting() };
}

function manifest(review: ReviewRecordKind): ReviewRecordManifest {
  return written(review);
}

function file(review: ReviewRecordKind): Record<string, unknown> {
  return {
    ...encodeReviewRecordManifest(withSchemaUrl("review-record-manifest", written(review))),
  };
}

describe("the review record manifest", () => {
  it.each(REVIEWS)("decodes a %s manifest and writes $schema first", (review) => {
    const fileOf = file(review);
    expect(Object.keys(fileOf)).toEqual([
      "$schema",
      "kind",
      "runId",
      "review",
      "routing",
      ...(review === "code-review" ? ["doctrine"] : []),
    ]);
    expect(fileOf["$schema"]).toBe(currentSchemaUrl("review-record-manifest"));
    expect(Result.isSuccess(decodeReviewRecordManifestFile(fileOf))).toBe(true);
  });

  it("refuses a current manifest without its routing", () => {
    const { routing: _routing, ...unrouted } = file("code-review");
    expect(Result.isFailure(decodeReviewRecordManifestFile(unrouted))).toBe(true);
    expect(Result.isFailure(readRecordManifestFile("record.json", unrouted))).toBe(true);
  });

  it("reads a 0.29.0 manifest, which recorded no routing, as not recorded", () => {
    const { routing: _routing, ...unrouted } = file("compliance-review");
    const older = { ...unrouted, $schema: schemaUrl("review-record-manifest", "0.29.0") };
    const read = readRecordManifestFile("record.json", older);
    expect(Result.isSuccess(read) && read.success).toEqual({
      kind: "review",
      runId: "2610270900-example",
      review: "compliance-review",
      routing: null,
    });
    // A 0.29.0 stamp never carries a routing: the frozen shape refuses the key.
    expect(
      Result.isFailure(
        readRecordManifestFile("record.json", {
          ...file("compliance-review"),
          $schema: schemaUrl("review-record-manifest", "0.29.0"),
        }),
      ),
    ).toBe(true);
  });

  it("names each review's file by its kind", () => {
    expect(REVIEW_RECORD_FILES).toEqual({
      "compliance-review": "compliance-review.json",
      "code-review": "code-review.json",
    });
    expect(Object.keys(REVIEW_RECORD_FILES).toSorted()).toEqual(
      [...ReviewRecordKindSchema.literals].toSorted(),
    );
  });

  it.each([
    ["an unknown key", { ...file("compliance-review"), shape: "full" }],
    ["a missing runId", { ...file("compliance-review"), runId: undefined }],
    ["an empty runId", { ...file("compliance-review"), runId: "" }],
    ["a missing review", { ...file("code-review"), review: undefined }],
    ["a review outside the two kinds", { ...file("code-review"), review: "style-review" }],
    ["a wrong kind", { ...file("code-review"), kind: "decision" }],
    ["no $schema", { ...file("code-review"), $schema: undefined }],
  ])("refuses %s", (_label, input) => {
    expect(Result.isFailure(decodeReviewRecordManifestFile(input))).toBe(true);
  });

  it("is told apart by its kind, and read by the bridge reader without its $schema", () => {
    expect(isReviewRecordManifest(manifest("code-review"))).toBe(true);
    expect(isReviewRecordManifest({ kind: "decision" })).toBe(false);
    expect(isReviewRecordManifest({})).toBe(false);
    for (const review of REVIEWS) {
      const read = readRecordManifestFile("record.json", file(review));
      expect(Result.isSuccess(read) && read.success).toEqual(manifest(review));
      expect(Result.isSuccess(decodeRecordManifestFile(file(review)))).toBe(true);
    }
  });

  it("is born with $schema: the reader refuses a manifest without one", () => {
    const { $schema: _schema, ...bare } = file("compliance-review");
    expect(Result.isFailure(readRecordManifestFile("record.json", bare))).toBe(true);
  });
});

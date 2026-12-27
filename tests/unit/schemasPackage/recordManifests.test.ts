import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { CURRENT_SHAPES, PACKAGE_VERSION } from "../../../packages/schemas/src/generated/index.js";
import {
  parseAuthoringRecordManifest,
  parseDecisionRecordManifest,
  parseDocument,
  parseRecordManifest,
  parseReviewRecordManifest,
  parseRevisionRecordManifest,
  toLatestAuthoringRecordManifest,
  toLatestDecisionRecordManifest,
  toLatestReviewRecordManifest,
  toLatestRevisionRecordManifest,
} from "../../../packages/schemas/src/index.js";
import {
  malformedSchemaUrlMessage,
  newerReleaseMessage,
  notAnObjectMessage,
  unknownFormatMessage,
} from "../../../packages/schemas/src/shapes.js";
import { decodeAuthoringRecordManifestFile } from "../../../src/schemas/authoringRecord.js";
import { decodeDecisionRecordManifestFile } from "../../../src/schemas/decisionRecord.js";
import { decodeReviewRecordManifestFile } from "../../../src/schemas/reviewRecord.js";
import { decodeRevisionRecordManifestFile } from "../../../src/schemas/revisionRecord.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";
import {
  belowOwnReleaseMessage,
  preSchemaDocuments,
  preSchemaUnsupported,
  validDocuments,
  versionOnePhaseRecordManifest,
  withKey,
  withoutKey,
} from "./documents.js";

const PHASE_CURRENT = CURRENT_SHAPES["phase-record-manifest"];
const AUTHORING_CURRENT = CURRENT_SHAPES["authoring-record-manifest"];

// As 0.16.0 wrote them: `version`, no `$schema`.
const authoring = preSchemaDocuments["authoring-record-manifest"];
const phase = preSchemaDocuments["phase-record-manifest"];
// As phax writes them now: `$schema` first, no `version`.
const writtenAuthoring = validDocuments["authoring-record-manifest"];
const writtenPhase = validDocuments["phase-record-manifest"];
const writtenDecision = validDocuments["decision-record-manifest"];
const DECISION_CURRENT = CURRENT_SHAPES["decision-record-manifest"];
const writtenReview = validDocuments["review-record-manifest"];
const REVIEW_CURRENT = CURRENT_SHAPES["review-record-manifest"];
const writtenRevision = validDocuments["revision-record-manifest"];
const REVISION_CURRENT = CURRENT_SHAPES["revision-record-manifest"];

// Derived from the package version, so a release bump never breaks these tests.
const NEWER_RELEASE = `${Number(PACKAGE_VERSION.split(".")[0]) + 1}.0.0`;

// phax has always written `sourceSha` as optional: absent when the session did not commit.
const AUTHORING = [
  ["with sourceSha", authoring],
  ["without sourceSha", withoutKey(authoring, "sourceSha")],
] as const;

describe("the authoring record manifest", () => {
  it.each(AUTHORING)("parses a manifest %s as shape pre-schema", (_label, document) => {
    expect(parseAuthoringRecordManifest(document)).toEqual({
      ok: true,
      shape: "pre-schema",
      value: document,
    });
  });

  it("parses a manifest phax writes as its current shape, with phax's value", () => {
    expect(Object.keys(writtenAuthoring)[0]).toBe("$schema");
    expect(writtenAuthoring).not.toHaveProperty("version");
    const phax = decodeAuthoringRecordManifestFile(writtenAuthoring);
    if (Result.isFailure(phax)) throw new Error("document rejected by phax");
    expect(parseAuthoringRecordManifest(writtenAuthoring)).toEqual({
      ok: true,
      shape: AUTHORING_CURRENT,
      value: phax.success,
    });
  });

  it("upgrades both shapes to the same value but for the routing and doctrine, keeping kind authoring", () => {
    const before = parseAuthoringRecordManifest(authoring);
    const after = parseAuthoringRecordManifest(writtenAuthoring);
    if (!before.ok || !after.ok) throw new Error("expected both manifests to parse");
    const latest = toLatestAuthoringRecordManifest(after.value);
    // The pre-schema manifest recorded no routing and no doctrine: not recorded, never guessed.
    expect({ ...latest, routing: null, doctrine: null }).toEqual(
      toLatestAuthoringRecordManifest(before.value),
    );
    expect(latest.routing).toEqual(writtenAuthoring["routing"]);
    expect(latest.doctrine).toEqual(writtenAuthoring["doctrine"]);
    expect(latest).not.toHaveProperty("$schema");
    expect(latest.kind).toBe("authoring");
  });

  it("parses a 0.30.0 manifest, which recorded no routing, and upgrades it with routing null", () => {
    const older = withKey(
      withoutKey(withoutKey(writtenAuthoring, "routing"), "doctrine"),
      "$schema",
      schemaUrl("authoring-record-manifest", "0.30.0"),
    );
    const parsed = parseAuthoringRecordManifest(older);
    expect(parsed.ok && parsed.shape).toBe("0.30.0");
    if (!parsed.ok) return;
    expect(toLatestAuthoringRecordManifest(parsed.value)).toEqual({
      ...withoutKey(older, "$schema"),
      routing: null,
      doctrine: null,
    });
    // A 0.30.0 manifest never carried a routing: one that does is not that shape.
    expect(
      parseAuthoringRecordManifest(
        withKey(writtenAuthoring, "$schema", schemaUrl("authoring-record-manifest", "0.30.0")),
      ).ok,
    ).toBe(false);
  });

  it.each(AUTHORING)(
    "upgrades a manifest %s by dropping version and adding retry none and routing null, never adding sourceSha",
    (_label, document) => {
      const result = parseAuthoringRecordManifest(document);
      if (!result.ok) throw new Error("document rejected");
      const latest = toLatestAuthoringRecordManifest(result.value);
      expect(latest).toEqual({
        ...withoutKey(document, "version"),
        retry: "none",
        routing: null,
        doctrine: null,
      });
      expect(Object.hasOwn(latest, "version")).toBe(false);
      expect(Object.hasOwn(latest, "sourceSha")).toBe(Object.hasOwn(document, "sourceSha"));
    },
  );

  it("fails a document written by a newer release with the upgrade message", () => {
    const document = withKey(
      authoring,
      "$schema",
      schemaUrl("authoring-record-manifest", NEWER_RELEASE),
    );
    const failure = {
      ok: false,
      error: {
        path: "$schema",
        message: newerReleaseMessage("authoring-record-manifest", NEWER_RELEASE, PACKAGE_VERSION),
      },
    };
    expect(parseAuthoringRecordManifest(document)).toEqual(failure);
    expect(parseDocument(document)).toEqual(failure);
    expect(parseRecordManifest(document)).toEqual(failure);
  });
});

describe("the decision record manifest", () => {
  it("parses a manifest phax writes as its current shape, with phax's value", () => {
    expect(Object.keys(writtenDecision)[0]).toBe("$schema");
    const phax = decodeDecisionRecordManifestFile(writtenDecision);
    if (Result.isFailure(phax)) throw new Error("document rejected by phax");
    expect(parseDecisionRecordManifest(writtenDecision)).toEqual({
      ok: true,
      shape: DECISION_CURRENT,
      value: phax.success,
    });
  });

  it("upgrades by dropping $schema alone, keeping kind decision and every fact", () => {
    const result = parseDecisionRecordManifest(writtenDecision);
    if (!result.ok) throw new Error("document rejected");
    const latest = toLatestDecisionRecordManifest(result.value);
    expect(latest).toEqual(withoutKey(writtenDecision, "$schema"));
    expect(latest.kind).toBe("decision");
  });

  it("parses a 0.30.0 failed manifest as shape 0.30.0 and upgrades it by dropping $schema", () => {
    // The frozen shape names its doctrine as a skill or a file with a fingerprint; it upgrades to
    // the default skill and the file the written manifest names, hash for hash.
    const failed = {
      ...withKey(writtenDecision, "$schema", schemaUrl("decision-record-manifest", "0.30.0")),
      doctrine: [
        { kind: "skill", name: "phax-decide-spec", source: "bundled", fingerprint: "a".repeat(64) },
        { kind: "file", path: "docs/doctrine/spec.md", fingerprint: "b".repeat(64) },
      ],
      outcome: "failed",
      commit: null,
      failure: "usage-limit",
    };
    const result = parseDecisionRecordManifest(failed);
    if (!result.ok) throw new Error("document rejected");
    expect(result.shape).toBe("0.30.0");
    expect(toLatestDecisionRecordManifest(result.value)).toEqual({
      ...withoutKey(failed, "$schema"),
      doctrine: writtenDecision["doctrine"],
    });
  });

  it("refuses not-authenticated in a 0.30.0 manifest and reads it in a current one", () => {
    const failed = { ...writtenDecision, outcome: "failed", commit: null };
    const older = withKey(
      withKey(failed, "failure", "not-authenticated"),
      "$schema",
      schemaUrl("decision-record-manifest", "0.30.0"),
    );
    expect(parseDecisionRecordManifest(older).ok).toBe(false);
    const current = parseDecisionRecordManifest(withKey(failed, "failure", "not-authenticated"));
    if (!current.ok) throw new Error("document rejected");
    expect(current.shape).toBe(DECISION_CURRENT);
    expect(toLatestDecisionRecordManifest(current.value)).toMatchObject({
      failure: "not-authenticated",
    });
  });

  it("is born with $schema: a manifest without one is unreadable", () => {
    const result = parseDecisionRecordManifest(withoutKey(writtenDecision, "$schema"));
    expect(result.ok).toBe(false);
    expect(parseRecordManifest(withoutKey(writtenDecision, "$schema")).ok).toBe(false);
  });

  it("refuses a session id", () => {
    expect(parseDecisionRecordManifest(withKey(writtenDecision, "sessionId", "abc")).ok).toBe(
      false,
    );
  });
});

describe("the review record manifest", () => {
  it("parses a 0.29.0 manifest, which recorded no routing, and upgrades it with routing null", () => {
    const older = withKey(
      withoutKey(writtenReview, "routing"),
      "$schema",
      schemaUrl("review-record-manifest", "0.29.0"),
    );
    const parsed = parseReviewRecordManifest(older);
    expect(parsed.ok && parsed.shape).toBe("0.29.0");
    if (!parsed.ok) return;
    expect(toLatestReviewRecordManifest(parsed.value)).toEqual({
      ...withoutKey(older, "$schema"),
      routing: null,
    });
  });

  it("parses a manifest phax writes as its current shape, naming its routing", () => {
    expect(Object.keys(writtenReview)[0]).toBe("$schema");
    expect(writtenReview["$schema"]).toBe(currentSchemaUrl("review-record-manifest"));
    expect(writtenReview["routing"]).toMatchObject({ route: { kind: "anchor" } });
    const phax = decodeReviewRecordManifestFile(writtenReview);
    if (Result.isFailure(phax)) throw new Error("document rejected by phax");
    expect(parseReviewRecordManifest(writtenReview)).toEqual({
      ok: true,
      shape: REVIEW_CURRENT,
      value: phax.success,
    });
  });

  it("upgrades by dropping $schema alone, keeping kind review and every fact", () => {
    const result = parseReviewRecordManifest(writtenReview);
    if (!result.ok) throw new Error("document rejected");
    const latest = toLatestReviewRecordManifest(result.value);
    expect(latest).toEqual(withoutKey(writtenReview, "$schema"));
    expect(latest.kind).toBe("review");
  });

  it("is born with $schema: a manifest without one is unreadable", () => {
    const unstamped = withoutKey(writtenReview, "$schema");
    expect(parseReviewRecordManifest(unstamped).ok).toBe(false);
    expect(parseRecordManifest(unstamped).ok).toBe(false);
  });

  it("refuses an unknown key and a review outside the two kinds", () => {
    expect(parseReviewRecordManifest(withKey(writtenReview, "shape", "full")).ok).toBe(false);
    expect(parseReviewRecordManifest(withKey(writtenReview, "review", "style-review")).ok).toBe(
      false,
    );
  });
});

describe("the revision record manifest", () => {
  it("parses a 0.38.0 manifest, which recorded no routing, and upgrades it with routing null", () => {
    const older = withKey(
      withoutKey(withoutKey(writtenRevision, "routing"), "doctrine"),
      "$schema",
      schemaUrl("revision-record-manifest", "0.38.0"),
    );
    const parsed = parseRevisionRecordManifest(older);
    expect(parsed.ok && parsed.shape).toBe("0.38.0");
    if (!parsed.ok) return;
    expect(toLatestRevisionRecordManifest(parsed.value)).toEqual({
      ...withoutKey(older, "$schema"),
      routing: null,
      doctrine: null,
    });
  });

  it("parses a manifest phax writes as its current shape, naming its routing", () => {
    expect(Object.keys(writtenRevision)[0]).toBe("$schema");
    expect(writtenRevision["$schema"]).toBe(currentSchemaUrl("revision-record-manifest"));
    expect(writtenRevision["routing"]).toMatchObject({ route: { kind: "direct" } });
    const phax = decodeRevisionRecordManifestFile(writtenRevision);
    if (Result.isFailure(phax)) throw new Error("document rejected by phax");
    expect(parseRevisionRecordManifest(writtenRevision)).toEqual({
      ok: true,
      shape: REVISION_CURRENT,
      value: phax.success,
    });
  });

  it("upgrades by dropping $schema alone, keeping kind revision and every fact", () => {
    const result = parseRevisionRecordManifest(writtenRevision);
    if (!result.ok) throw new Error("document rejected");
    const latest = toLatestRevisionRecordManifest(result.value);
    expect(latest).toEqual(withoutKey(writtenRevision, "$schema"));
    expect(latest.kind).toBe("revision");
  });

  it("is born with $schema: a manifest without one is unreadable", () => {
    const unstamped = withoutKey(writtenRevision, "$schema");
    expect(parseRevisionRecordManifest(unstamped).ok).toBe(false);
    expect(parseRecordManifest(unstamped).ok).toBe(false);
  });

  it("refuses an unknown key and a commit that does not match the outcome", () => {
    expect(parseRevisionRecordManifest(withKey(writtenRevision, "sessionId", "abc")).ok).toBe(
      false,
    );
    expect(parseRevisionRecordManifest(withKey(writtenRevision, "commit", null)).ok).toBe(false);
    expect(parseRevisionRecordManifest(withKey(writtenRevision, "outcome", "unchanged")).ok).toBe(
      false,
    );
  });
});

describe("parseRecordManifest", () => {
  it("reads a revision manifest phax writes as a revision record manifest", () => {
    expect(parseRecordManifest(writtenRevision)).toEqual({
      ok: true,
      format: "revision-record-manifest",
      shape: REVISION_CURRENT,
      value: writtenRevision,
    });
    expect(parseDocument(writtenRevision)).toMatchObject({
      ok: true,
      format: "revision-record-manifest",
      shape: REVISION_CURRENT,
    });
  });

  it("reads a review manifest phax writes as a review record manifest", () => {
    expect(parseRecordManifest(writtenReview)).toEqual({
      ok: true,
      format: "review-record-manifest",
      shape: REVIEW_CURRENT,
      value: writtenReview,
    });
    expect(parseDocument(writtenReview)).toMatchObject({
      ok: true,
      format: "review-record-manifest",
      shape: REVIEW_CURRENT,
    });
  });

  it("reads a decision manifest phax writes as a decision record manifest", () => {
    expect(parseRecordManifest(writtenDecision)).toEqual({
      ok: true,
      format: "decision-record-manifest",
      shape: DECISION_CURRENT,
      value: writtenDecision,
    });
    expect(parseDocument(writtenDecision)).toMatchObject({
      ok: true,
      format: "decision-record-manifest",
      shape: DECISION_CURRENT,
    });
  });

  it("reads an authoring manifest as an authoring record manifest", () => {
    expect(parseRecordManifest(authoring)).toEqual({
      ok: true,
      format: "authoring-record-manifest",
      shape: "pre-schema",
      value: authoring,
    });
  });

  it("reads a phase manifest as a phase record manifest", () => {
    expect(parseRecordManifest(phase)).toEqual({
      ok: true,
      format: "phase-record-manifest",
      shape: "pre-schema",
      value: phase,
    });
  });

  it("reads the manifests phax writes by their $schema, as their current shapes", () => {
    expect(parseRecordManifest(writtenPhase)).toEqual({
      ok: true,
      format: "phase-record-manifest",
      shape: PHASE_CURRENT,
      value: writtenPhase,
    });
    expect(parseRecordManifest(writtenAuthoring)).toEqual({
      ok: true,
      format: "authoring-record-manifest",
      shape: AUTHORING_CURRENT,
      value: writtenAuthoring,
    });
  });

  it("identifies a manifest phax writes from its content alone (ac-identify-alone)", () => {
    expect(parseDocument(writtenPhase)).toMatchObject({
      ok: true,
      format: "phase-record-manifest",
      shape: PHASE_CURRENT,
    });
    expect(parseDocument(writtenAuthoring)).toMatchObject({
      ok: true,
      format: "authoring-record-manifest",
      shape: AUTHORING_CURRENT,
    });
  });

  it("fails a version-1 phase manifest as older than the first supported release", () => {
    const result = parseRecordManifest(versionOnePhaseRecordManifest);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message.startsWith(preSchemaUnsupported("phase record manifest"))).toBe(
        true,
      );
    }
  });

  it("dispatches on $schema before kind", () => {
    // A phase $schema sends an authoring document to the phase record manifest,
    // which reads no shape at that release: kind is never consulted.
    const document = withKey(authoring, "$schema", schemaUrl("phase-record-manifest", "0.1.0"));
    expect(parseRecordManifest(document)).toEqual({
      ok: false,
      error: {
        path: "$schema",
        message: belowOwnReleaseMessage("phase-record-manifest", "0.1.0"),
      },
    });
  });

  it("dispatches on $schema before kind at the package's own release: phax's phase decoder reads it", () => {
    // The authoring manifest phax writes, under a phase $schema: the phase
    // decoder rejects its kind and names only phase keys.
    const document = withKey(
      writtenAuthoring,
      "$schema",
      schemaUrl("phase-record-manifest", PACKAGE_VERSION),
    );
    const result = parseRecordManifest(document);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.path).toBe("kind");
    expect(result.error.message).toMatch(/^is unexpected, expected: .*"runId" \| "phaseId"/);
  });

  it("fails a document of another format, naming its URL", () => {
    const url = schemaUrl("registry", PACKAGE_VERSION);
    expect(parseRecordManifest({ $schema: url, version: 1, runs: [] })).toEqual({
      ok: false,
      error: { path: "$schema", message: `${url} is a registry document, not a record manifest` },
    });
  });

  it("fails a malformed $schema and an unknown format with the shared messages", () => {
    expect(parseRecordManifest({ $schema: "record.json" })).toEqual({
      ok: false,
      error: { path: "$schema", message: malformedSchemaUrlMessage("record.json") },
    });
    const unknown = "https://docs.phax.run/schemas/not-a-format/0.16.0.json";
    expect(parseRecordManifest({ $schema: unknown })).toEqual({
      ok: false,
      error: { path: "$schema", message: unknownFormatMessage(unknown, PACKAGE_VERSION) },
    });
  });

  it("fails a non-object at the root", () => {
    for (const input of [null, "record.json", 1, [authoring]]) {
      expect(parseRecordManifest(input)).toEqual({
        ok: false,
        error: { path: "", message: notAnObjectMessage("record manifest", input) },
      });
    }
  });

  it("reads a kind-less document as a phase record manifest, with its failure", () => {
    const result = parseRecordManifest(withoutKey(authoring, "kind"));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.path).not.toBe("kind");
  });

  it("never throws", () => {
    const inputs: ReadonlyArray<unknown> = [
      undefined,
      {},
      { kind: "authoring" },
      { $schema: 1 },
      { version: "1" },
      Object.create(null),
      withKey(authoring, "usage", null),
    ];
    for (const input of inputs) {
      expect(() => parseRecordManifest(input)).not.toThrow();
      expect(parseRecordManifest(input).ok).toBe(false);
    }
  });
});

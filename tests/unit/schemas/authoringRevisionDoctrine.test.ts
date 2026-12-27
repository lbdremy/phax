import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { snapshotPath } from "../../../packages/schemas/build/snapshots.js";
import {
  parseAuthoringRecordManifest,
  parseRevisionRecordManifest,
  toLatestAuthoringRecordManifest,
  toLatestRevisionRecordManifest,
} from "../../../packages/schemas/src/formats/recordManifests.js";
import { doctrineSourcesOf, type DoctrineSource } from "../../../src/domain/doctrine/sources.js";
import {
  decodeAuthoringRecordManifestFile,
  encodeAuthoringRecordManifest,
  type WrittenAuthoringRecordManifest,
} from "../../../src/schemas/authoringRecord.js";
import { SessionDoctrineSourceSchema } from "../../../src/schemas/doctrineSource.js";
import { decodeAuthoringRecordManifestV0_45_0 } from "../../../src/schemas/history/authoring-record-manifest/0.45.0.js";
import { decodeRevisionRecordManifestV0_45_0 } from "../../../src/schemas/history/revision-record-manifest/0.45.0.js";
import { readRecordManifestFile, withSchemaUrl } from "../../../src/schemas/persisted.js";
import {
  decodeRevisionRecordManifestFile,
  encodeRevisionRecordManifest,
  type WrittenRevisionRecordManifest,
} from "../../../src/schemas/revisionRecord.js";
import { CURRENT_STAMPS } from "../../../src/schemas/release.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";
import { defaultDoctrine } from "../../helpers/doctrineRecord.js";
import { directRouting } from "../../helpers/routingRecord.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..");

// The package names the current shape `next` until the release cut renames its snapshot to the
// release, then by that release: the label follows the snapshot on disk.
const currentShape = (format: "authoring-record-manifest" | "revision-record-manifest"): string =>
  existsSync(join(REPO_ROOT, snapshotPath(format, "next"))) ? "next" : CURRENT_STAMPS[format];

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

const SOURCES: readonly DoctrineSource[] = [
  { kind: "default", name: "phax-spec-doctrine", sha256: "a".repeat(64) },
  { kind: "project", path: ".phax/doctrine/spec.md", sha256: "b".repeat(64) },
  { kind: "file", path: "docs/doctrine/session.md", sha256: "c".repeat(64) },
];

const AUTHORING: WrittenAuthoringRecordManifest = {
  kind: "authoring",
  authoringId: "2612271038-example",
  artifact: "docs/specs/2612271038-example.md",
  artifactKind: "spec",
  shape: "full",
  sourceSha: "abc1234",
  provider: "claude-code",
  model: "claude-opus-5-5",
  effort: "high",
  routing: directRouting(),
  doctrine: SOURCES,
  outcome: "committed",
  retry: "none",
  usage: { available: false },
};

const REVISION: WrittenRevisionRecordManifest = {
  kind: "revision",
  revisionId: "2612271038-example/01",
  artifact: "docs/specs/2612271038-example.md",
  artifactKind: "spec",
  session: "new",
  requester: { kind: "operator", name: "Ada Example" },
  newQuestions: [],
  sourceSha: "abc1234",
  shape: "full",
  provider: "claude-code",
  model: "claude-opus-5-5",
  requestedModel: "claude-opus-5-5",
  effort: "high",
  routing: directRouting(),
  doctrine: SOURCES,
  usage: { available: false },
  outcome: "committed",
  commit: "def5678",
};

const authoringFile = (): Record<string, unknown> => ({
  ...encodeAuthoringRecordManifest(withSchemaUrl("authoring-record-manifest", AUTHORING)),
});
const revisionFile = (): Record<string, unknown> => ({
  ...encodeRevisionRecordManifest(withSchemaUrl("revision-record-manifest", REVISION)),
});

/** A document of a frozen 0.45.0 shape: the current one, without `doctrine`, stamped 0.45.0. */
function frozen(
  file: Record<string, unknown>,
  format: "authoring-record-manifest" | "revision-record-manifest",
): Record<string, unknown> {
  const { doctrine: _doctrine, ...rest } = file;
  return { ...rest, $schema: schemaUrl(format, "0.45.0") };
}

describe("a doctrine source", () => {
  // As the manifest decoders read it: a key the source does not name is refused.
  const decode = Schema.decodeUnknownResult(SessionDoctrineSourceSchema, {
    onExcessProperty: "error",
  });

  it("is a default skill by name, or a project or session file by repository path, with its sha256", () => {
    for (const source of SOURCES) expect(Result.isSuccess(decode(source))).toBe(true);
  });

  it.each([
    ["an unknown kind", { ...SOURCES[0], kind: "bundled" }],
    ["a default without a name", { kind: "default", sha256: "a".repeat(64) }],
    ["a project without a path", { kind: "project", sha256: "a".repeat(64) }],
    ["a sha256 of 63 characters", { ...SOURCES[0], sha256: "a".repeat(63) }],
    ["a sha256 of 65 characters", { ...SOURCES[0], sha256: "a".repeat(65) }],
    ["a sha256 in capitals", { ...SOURCES[0], sha256: "A".repeat(64) }],
    ["a sha256 that is not hex", { ...SOURCES[0], sha256: "g".repeat(64) }],
    ["a default with a path", { ...SOURCES[0], path: "x" }],
  ])("is refused with %s", (_label, source) => {
    expect(Result.isFailure(decode(source))).toBe(true);
  });
});

describe("the doctrine sources a session records", () => {
  it("are the sha256 of the exact text sent, as the default doctrine skill", () => {
    const input = {
      contract: "# contract",
      doctrine: { kind: "default", name: "phax-spec-doctrine", text: "# Doctrine\n\nBe brief.\n" },
    } as const;
    expect(doctrineSourcesOf(input)).toEqual([
      { kind: "default", name: "phax-spec-doctrine", sha256: sha256(input.doctrine.text) },
    ]);
    expect(sha256("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(defaultDoctrine("x\n")).toEqual([
      { kind: "default", name: "phax-spec-doctrine", sha256: sha256("x\n") },
    ]);
  });
});

/** One format's readers, as the shared cases below use them. */
interface FormatRow {
  readonly format: "authoring-record-manifest" | "revision-record-manifest";
  readonly file: () => Record<string, unknown>;
  readonly written: object;
  readonly decodeCurrent: (input: unknown) => Result.Result<unknown, unknown>;
  readonly decodeFrozen: (input: unknown) => Result.Result<unknown, unknown>;
  /** The package's reading of a document: the shape it names and the latest value, if it reads. */
  readonly read: (input: unknown) => { readonly shape: string; readonly latest: unknown } | null;
}

describe.each<FormatRow>([
  {
    format: "authoring-record-manifest",
    file: authoringFile,
    written: AUTHORING,
    decodeCurrent: decodeAuthoringRecordManifestFile,
    decodeFrozen: decodeAuthoringRecordManifestV0_45_0,
    read: (input) => {
      const parsed = parseAuthoringRecordManifest(input);
      return parsed.ok
        ? { shape: parsed.shape, latest: toLatestAuthoringRecordManifest(parsed.value) }
        : null;
    },
  },
  {
    format: "revision-record-manifest",
    file: revisionFile,
    written: REVISION,
    decodeCurrent: decodeRevisionRecordManifestFile,
    decodeFrozen: decodeRevisionRecordManifestV0_45_0,
    read: (input) => {
      const parsed = parseRevisionRecordManifest(input);
      return parsed.ok
        ? { shape: parsed.shape, latest: toLatestRevisionRecordManifest(parsed.value) }
        : null;
    },
  },
])("the $format", ({ format, file, written, decodeCurrent, decodeFrozen, read: readByPackage }) => {
  const FILE = `${format}/record.json`;

  it("names its doctrine sources, in order, after its routing", () => {
    const document = file();
    expect(document["doctrine"]).toEqual(SOURCES);
    const keys = Object.keys(document);
    expect(keys[keys.indexOf("routing") + 1]).toBe("doctrine");
    const read = readRecordManifestFile(FILE, document);
    expect(Result.isSuccess(read) && read.success).toEqual(written);
  });

  it("records no doctrine as an empty list, never as a missing field", () => {
    const document = { ...file(), doctrine: [] };
    expect(Result.isSuccess(decodeCurrent(document))).toBe(true);
    const { doctrine: _doctrine, ...without } = file();
    expect(Result.isFailure(decodeCurrent(without))).toBe(true);
    const read = readRecordManifestFile(FILE, without);
    expect(Result.isFailure(read) && read.failure.message).toContain("doctrine");
  });

  it("refuses a source whose sha256 is not 64 lowercase hex characters", () => {
    for (const refused of ["a".repeat(63), "A".repeat(64), "z".repeat(64), ""]) {
      const document = { ...file(), doctrine: [{ ...SOURCES[0], sha256: refused }] };
      expect(Result.isFailure(decodeCurrent(document))).toBe(true);
      const read = readRecordManifestFile(FILE, document);
      expect(Result.isFailure(read) && read.failure.message).toContain("doctrine");
    }
  });

  it("reads a 0.45.0-stamped manifest through its frozen decoder, with doctrine not recorded", () => {
    const older = frozen(file(), format);
    expect(Result.isSuccess(decodeFrozen(older))).toBe(true);
    // The frozen shape names no doctrine: one that does is not that shape.
    expect(Result.isFailure(decodeFrozen({ ...older, doctrine: [] }))).toBe(true);

    const read = readRecordManifestFile(FILE, older);
    expect(Result.isSuccess(read) && read.success).toEqual({ ...written, doctrine: null });
    // `doctrine: null` sits right after `routing`, where a current manifest names it.
    expect(Result.isSuccess(read) && Object.keys(read.success)).toEqual(Object.keys(written));

    const byPackage = readByPackage(older);
    expect(byPackage?.shape).toBe("0.45.0");
    expect(byPackage?.latest).toEqual({ ...written, doctrine: null });
  });

  it("is read by the package at the current stamp with its doctrine", () => {
    const byPackage = readByPackage(file());
    expect(byPackage?.shape).toBe(currentShape(format));
    expect(byPackage?.latest).toEqual(written);
  });
});

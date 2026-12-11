// Every registered format's committed snapshots held to its decoder over the
// behaviour corpus: the real tree gives no finding, and altering the corpus or
// the released-gap list in memory makes the check name the format, the shape
// and the case.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CURRENT_SHAPES } from "../../../packages/schemas/src/generated/index.js";
import {
  listCaseFiles,
  parseCorpusFile,
  parseReleaseLedger,
  type BeyondJsonSchema,
  type Case,
  type FormatCaseFile,
} from "../../behaviourCorpus/corpus.js";
import {
  snapshotParityFindings,
  type ReleasedGap,
  type SnapshotParityInput,
} from "../../helpers/snapshotParity.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const snapshotsDir = join(root, "packages", "schemas", "snapshots");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isReleasedGap(value: unknown): value is ReleasedGap {
  return (
    isRecord(value) &&
    Object.keys(value).every((key) => ["format", "snapshot", "case", "rule"].includes(key)) &&
    typeof value["format"] === "string" &&
    typeof value["snapshot"] === "string" &&
    /^(\d+\.\d+\.\d+|pre-schema)$/.test(value["snapshot"]) &&
    typeof value["case"] === "string" &&
    typeof value["rule"] === "string"
  );
}

function readGaps(): ReleasedGap[] {
  const parsed: unknown = JSON.parse(
    readFileSync(join(root, "tests", "behaviourCorpus", "releasedGaps.json"), "utf8"),
  );
  const gaps = isRecord(parsed) ? parsed["gaps"] : undefined;
  if (!Array.isArray(gaps) || !gaps.every(isReleasedGap)) {
    throw new Error("releasedGaps.json: expected { gaps: [{ format, snapshot, case, rule }] }");
  }
  return gaps;
}

function readFormatFiles(): FormatCaseFile[] {
  return listCaseFiles(join(root, "tests", "behaviourCorpus", "cases", "formats")).map((path) => {
    const file = parseCorpusFile(readFileSync(path, "utf8"), path);
    if (!("format" in file)) throw new Error(`${path}: not a format case file`);
    return file;
  });
}

const snapshots = new Map<string, object | null>();
function snapshot(format: string, shape: string): object | null {
  const path = join(snapshotsDir, format, `${shape}.schema.json`);
  if (!snapshots.has(path)) {
    const parsed: unknown = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
    snapshots.set(path, isRecord(parsed) ? parsed : null);
  }
  return snapshots.get(path) ?? null;
}

const real: SnapshotParityInput = {
  files: readFormatFiles(),
  snapshot,
  releases: parseReleaseLedger(
    readFileSync(join(snapshotsDir, "..", "releases.json"), "utf8"),
    "packages/schemas/releases.json",
  ),
  gaps: readGaps(),
};

const FORMAT = "security-posture";
const NEWER = "refuses a security posture stamped by a newer release";
const MODE_ENUM = "constraint mode enum";

/** `real` with security-posture's current cases changed by `change`. */
function withCurrentCases(change: (c: Case) => Case): SnapshotParityInput {
  return {
    ...real,
    files: real.files.map((file) =>
      file.format === FORMAT ? { ...file, current: file.current.map(change) } : file,
    ),
  };
}

function currentCase(name: string): Case {
  const file = real.files.find((f) => f.format === FORMAT);
  const found = file?.current.find((c) => c.name === name);
  if (found === undefined) throw new Error(`${FORMAT}: no current case "${name}"`);
  return found;
}

describe("the schema-decoder parity check", () => {
  it("finds every registered format's case file", () => {
    expect(real.files.map((file) => file.format).toSorted()).toEqual(
      Object.keys(CURRENT_SHAPES).toSorted(),
    );
  });

  it("finds no disagreement on the tree", () => {
    expect(snapshotParityFindings(real)).toEqual([]);
  });

  it("names the format, the current shape and the case when a newer-release case loses its beyond mark", () => {
    expect(currentCase(NEWER).jsonSchema?.kind).toBe("beyond");
    const findings = snapshotParityFindings(
      withCurrentCases((c) =>
        c.name === NEWER ? { name: c.name, input: c.input, expected: c.expected } : c,
      ),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toContain(FORMAT);
    expect(findings[0]).toContain(CURRENT_SHAPES[FORMAT]);
    expect(findings[0]).toContain(`"${NEWER}"`);
    expect(findings[0]).toContain("neither marked beyond JSON Schema nor listed as a released gap");
  });

  it("names a case marked beyond JSON Schema that its snapshot rejects", () => {
    expect(currentCase(MODE_ENUM).jsonSchema).toBeUndefined();
    const mark: BeyondJsonSchema = { kind: "beyond", rule: "a mode is secure, unsafe or isolated" };
    const findings = snapshotParityFindings(
      withCurrentCases((c) => (c.name === MODE_ENUM ? { ...c, jsonSchema: mark } : c)),
    );
    expect(findings).toEqual([
      `${FORMAT} ${CURRENT_SHAPES[FORMAT]} [current] "${MODE_ENUM}": marked beyond JSON Schema but rejected by its snapshot`,
    ]);
  });

  it("names a gap listed against an unreleased snapshot", () => {
    const findings = snapshotParityFindings({
      ...real,
      gaps: [...real.gaps, { format: FORMAT, snapshot: "next", case: MODE_ENUM, rule: "a mode" }],
    });
    const named = findings.filter((finding) => finding.includes(`"${MODE_ENUM}"`));
    expect(named.length).toBeGreaterThan(0);
    expect(named).toContain(
      `${FORMAT} next "${MODE_ENUM}": listed as a released gap, but the snapshot is unreleased`,
    );
  });

  it("lists every real released gap against a cut release or a released pre-schema snapshot", () => {
    for (const gap of real.gaps) {
      if (gap.snapshot === "pre-schema") {
        expect(real.releases.some((release) => snapshot(gap.format, release) !== null)).toBe(true);
      } else {
        expect(real.releases).toContain(gap.snapshot);
      }
    }
  });
});

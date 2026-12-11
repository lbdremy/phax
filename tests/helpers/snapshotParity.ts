// The schema-decoder parity check: every registered format's behaviour-corpus
// cases against the JSON Schema snapshot of the shape the package reads them
// as. An accepted case validates; a refused one is rejected, unless the corpus
// marks it beyond JSON Schema with its rule, or a released snapshot lists it
// as a gap (tests/behaviourCorpus/releasedGaps.json). Pure: it reads no file,
// the caller hands it the case files, the snapshots, the ledger and the gaps.
import { Ajv, type ValidateFunction } from "ajv";
import { CURRENT_SHAPES } from "../../packages/schemas/src/generated/index.js";
import { shapeAt, type Case, type FormatCaseFile } from "../behaviourCorpus/corpus.js";

/**
 * A released snapshot that accepts a document its decoder refuses, a gap
 * JSON Schema could express but a released snapshot never changes to close.
 * `snapshot` is an X.Y.Z release or `pre-schema`; `case` the case's name in the
 * format's case file.
 */
export interface ReleasedGap {
  readonly format: string;
  readonly snapshot: string;
  readonly case: string;
  readonly rule: string;
}

export interface SnapshotParityInput {
  /** Every format's case file (`tests/behaviourCorpus/cases/formats/*.json`). */
  readonly files: ReadonlyArray<FormatCaseFile>;
  /** The committed snapshot `<format>/<shape>.schema.json`, or null when there is none. */
  readonly snapshot: (format: string, shape: string) => object | null;
  /** The cut releases (packages/schemas/releases.json). */
  readonly releases: ReadonlyArray<string>;
  /** The released gaps (tests/behaviourCorpus/releasedGaps.json). */
  readonly gaps: ReadonlyArray<ReleasedGap>;
}

/** One case and the snapshot that judges it. */
interface Judged {
  readonly format: string;
  /** `current`, or the frozen shape whose list holds the case. */
  readonly list: string;
  /** The snapshot's shape name (`next`, `pre-schema`, X.Y.Z). */
  readonly shape: string;
  readonly case: Case;
}

/** The release a document's `$schema` names (`…/<format-id>/<X.Y.Z>.json`), if it names one. */
function schemaRelease(document: unknown): string | undefined {
  if (typeof document !== "object" || document === null || Array.isArray(document)) {
    return undefined;
  }
  const url: unknown = Object.getOwnPropertyDescriptor(document, "$schema")?.value;
  if (typeof url !== "string") return undefined;
  return /\/(\d+\.\d+\.\d+)\.json$/.exec(url)?.[1];
}

function currentShapeOf(format: string): string | undefined {
  return Object.getOwnPropertyDescriptor(CURRENT_SHAPES, format)?.value;
}

/**
 * The shape whose snapshot judges a case. A frozen shape's case: that shape.
 * An accepted current case: the shape its expectation names, as the tree's
 * ledger names it. A refused current case: the release its `$schema` names
 * when the format has that snapshot, else the format's current shape.
 */
function judgingShape(
  file: FormatCaseFile,
  list: string,
  c: Case,
  input: SnapshotParityInput,
): string | undefined {
  if (list !== "current") return list;
  if (c.expected?.ok === true && c.expected.shape !== undefined) {
    return shapeAt(c.expected.shape, c.input, input.releases);
  }
  const release = schemaRelease(c.input);
  if (release !== undefined && input.snapshot(file.format, release) !== null) return release;
  return currentShapeOf(file.format);
}

/**
 * Whether a snapshot is unreleased: `next`, or `pre-schema` of a format with no
 * snapshot named after a cut release (one first registered for the opened
 * release). Every other snapshot is released and never changes.
 */
function isUnreleased(format: string, shape: string, input: SnapshotParityInput): boolean {
  if (shape === "next") return true;
  if (shape !== "pre-schema") return false;
  return !input.releases.some((release) => input.snapshot(format, release) !== null);
}

function label(j: Judged): string {
  return `${j.format} ${j.shape} [${j.list}] "${j.case.name}"`;
}

/**
 * The disagreements between the corpus and the snapshots, one readable line
 * each naming the format, the snapshot's shape (and the case list, `current`
 * or a frozen shape) and the case. Empty when every snapshot agrees with its
 * decoder over the corpus, as far as JSON Schema can say.
 */
export function snapshotParityFindings(input: SnapshotParityInput): string[] {
  const findings: string[] = [];
  const validators = new Map<string, ValidateFunction | null>();
  const validator = (format: string, shape: string): ValidateFunction | null => {
    const key = `${format}/${shape}`;
    if (!validators.has(key)) {
      const schema = input.snapshot(format, shape);
      validators.set(key, schema === null ? null : new Ajv({ strict: false }).compile(schema));
    }
    return validators.get(key) ?? null;
  };

  const judged: Judged[] = [];
  for (const file of input.files) {
    const lists: ReadonlyArray<readonly [string, ReadonlyArray<Case>]> = [
      ["current", file.current],
      ...Object.entries(file.shapes),
    ];
    for (const [list, cases] of lists) {
      for (const c of cases) {
        if (c.expected === null) continue;
        const shape = judgingShape(file, list, c, input);
        if (shape === undefined) {
          findings.push(`${file.format} [${list}] "${c.name}": no shape judges the case`);
          continue;
        }
        judged.push({ format: file.format, list, shape, case: c });
      }
    }
  }

  const validates = new Map<Judged, boolean>();
  for (const j of judged) {
    const validate = validator(j.format, j.shape);
    if (validate === null) {
      findings.push(`${label(j)}: the snapshot ${j.format}/${j.shape}.schema.json does not exist`);
      continue;
    }
    const valid = validate(j.case.input);
    validates.set(j, valid);
    const { expected, jsonSchema } = j.case;
    if (expected === null) continue;
    if (jsonSchema !== undefined && jsonSchema.rule.trim().length === 0) {
      findings.push(`${label(j)}: marked beyond JSON Schema with no rule`);
    }
    if (expected.ok) {
      if (!valid)
        findings.push(`${label(j)}: accepted by its decoder but rejected by its snapshot`);
      if (jsonSchema !== undefined) {
        findings.push(`${label(j)}: marked beyond JSON Schema but accepted by its decoder`);
      }
      continue;
    }
    if (jsonSchema !== undefined) {
      if (!valid)
        findings.push(`${label(j)}: marked beyond JSON Schema but rejected by its snapshot`);
      continue;
    }
    if (!valid) continue;
    const listed = input.gaps.some(
      (gap) => gap.format === j.format && gap.snapshot === j.shape && gap.case === j.case.name,
    );
    if (!listed) {
      findings.push(
        `${label(j)}: refused by its decoder but valid against its snapshot, ` +
          "neither marked beyond JSON Schema nor listed as a released gap",
      );
    }
  }

  for (const gap of input.gaps) {
    const where = `${gap.format} ${gap.snapshot} "${gap.case}"`;
    if (gap.rule.trim().length === 0) findings.push(`${where}: a released gap with no rule`);
    if (isUnreleased(gap.format, gap.snapshot, input)) {
      findings.push(`${where}: listed as a released gap, but the snapshot is unreleased`);
    }
    const cases = judged.filter(
      (j) => j.format === gap.format && j.shape === gap.snapshot && j.case.name === gap.case,
    );
    if (cases.length === 0) {
      findings.push(
        `${where}: listed as a released gap, but no such case is judged by that snapshot`,
      );
      continue;
    }
    if (cases.some((j) => j.case.expected?.ok !== false)) {
      findings.push(`${where}: listed as a released gap, but the case is not a refusal`);
    }
    if (cases.every((j) => validates.get(j) === false)) {
      findings.push(`${where}: listed as a released gap, but its snapshot rejects the case`);
    }
  }
  return findings;
}

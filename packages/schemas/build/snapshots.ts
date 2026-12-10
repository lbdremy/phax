// Pure rules behind the snapshot half of scripts/schemas-check.ts: every
// format's current shape is recorded as a JSON Schema snapshot under
// packages/schemas/snapshots/<format id>/, named `pre-schema`, a release
// `X.Y.Z` or `next`. A released snapshot never changes; a shape change is
// recorded as `next`, which the release renames to the release it ships in.
// A format with a frozen pre-schema module has a `pre-schema` snapshot
// rendered from that module, written the first time `--write` sees it missing.
// The snapshots also name each format's current shape (`CURRENT_SHAPES`):
// `next` while it exists, else the highest release. A release-named snapshot
// that is not the current shape must have a frozen decoder in the format's
// `releases`. Snapshots are compared as parsed JSON, so reformatting one
// changes nothing. A comparison with the latest released snapshot is the
// equivalence judge (./equivalence.ts): equal once the annotation keywords
// `description`, `title` and `examples` are dropped, so a wording-only change
// is not a new shape and moves no stamp, or, given the format's corpus
// documents, no document judged differently, so a rendering that changed only
// in form (Effect 4's generator) is not one either. `next` is still held equal
// to the generated schema, annotations included, and is redundant only when it
// has the latest released snapshot's very shape. A hidden entry (its name
// starts with `.`, like .DS_Store) is ignored everywhere; any other
// unexpected file or directory is a finding.
import { isDeepStrictEqual } from "node:util";
import {
  FORMAT_IDS,
  compareReleases,
  isFormatId,
  isRelease,
  type FormatId,
} from "../../../src/schemas/schemaUrl.js";
import { judgeEquivalence } from "./equivalence.js";
import { WRITE_COMMAND } from "./generated.js";

export const SNAPSHOTS_DIR = "packages/schemas/snapshots";

const SUFFIX = ".schema.json";
const NEXT = "next";
const PRE_SCHEMA = "pre-schema";

/** True for a path with a hidden segment (`.DS_Store`, `.cache/x`): never a snapshot, never reported. */
function isHidden(path: string): boolean {
  return path.split("/").some((segment) => segment.startsWith("."));
}

export function snapshotPath(formatId: string, name: string): string {
  return `${SNAPSHOTS_DIR}/${formatId}/${name}${SUFFIX}`;
}

/** The snapshot name a file name records (`pre-schema`, `next` or `X.Y.Z`), or undefined. */
export function parseSnapshotName(fileName: string): string | undefined {
  if (!fileName.endsWith(SUFFIX)) return undefined;
  const name = fileName.slice(0, -SUFFIX.length);
  return name === PRE_SCHEMA || name === NEXT || isRelease(name) ? name : undefined;
}

/**
 * The latest released snapshot name: the highest release, else `pre-schema`
 * when present, else undefined. `next` is not released.
 */
export function latestReleased(names: Iterable<string>): string | undefined {
  let latest: string | undefined;
  for (const name of names) {
    if (isRelease(name)) {
      if (latest === undefined || latest === PRE_SCHEMA || compareReleases(name, latest) > 0) {
        latest = name;
      }
    } else if (name === PRE_SCHEMA && latest === undefined) {
      latest = name;
    }
  }
  return latest;
}

/**
 * The first supported release: the lowest release-named snapshot (`X.Y.Z`)
 * across every format directory, or null when there is none. `pre-schema`
 * and `next` are not releases; a directory that names no format and a hidden
 * entry are ignored.
 */
export function firstSupportedRelease(
  snapshots: ReadonlyMap<string, ReadonlyMap<string, string>>,
): string | null {
  let lowest: string | null = null;
  for (const [dir, files] of snapshots) {
    if (isHidden(dir) || !isFormatId(dir)) continue;
    for (const fileName of files.keys()) {
      const name = parseSnapshotName(fileName);
      if (name === undefined || !isRelease(name)) continue;
      if (lowest === null || compareReleases(name, lowest) < 0) lowest = name;
    }
  }
  return lowest;
}

/** The current shape name one format directory records: `next`, else its highest release. */
function currentShapeNameOf(files: ReadonlyMap<string, string> | undefined): string | undefined {
  let highest: string | undefined;
  for (const fileName of files?.keys() ?? []) {
    if (isHidden(fileName)) continue;
    const name = parseSnapshotName(fileName);
    if (name === NEXT) return NEXT;
    if (name === undefined || !isRelease(name)) continue;
    if (highest === undefined || compareReleases(name, highest) > 0) highest = name;
  }
  return highest;
}

/** Every format's current shape name, as the snapshots record it. */
export interface CurrentShapeNames {
  /** Format id → `next` or a release, in `FORMAT_IDS` order; a format with neither is absent. */
  readonly names: Readonly<Partial<Record<FormatId, string>>>;
  /** One `✗ …` line per format with neither a `next` nor a release-named snapshot. */
  readonly findings: ReadonlyArray<string>;
}

/**
 * The current shape name of every format id: `next` when its directory holds
 * `next.schema.json`, else its highest release-named snapshot. `pre-schema`
 * never names a current shape. A directory that names no format and a hidden
 * entry are ignored.
 */
export function currentShapeNames(
  snapshots: ReadonlyMap<string, ReadonlyMap<string, string>>,
): CurrentShapeNames {
  const names: Partial<Record<FormatId, string>> = {};
  const findings: string[] = [];
  for (const id of FORMAT_IDS) {
    const name = currentShapeNameOf(snapshots.get(id));
    if (name === undefined) {
      findings.push(`✗ ${id}: no next or release-named snapshot — run ${WRITE_COMMAND}`);
    } else {
      names[id] = name;
    }
  }
  return { names, findings };
}

/** What `renderJsonSchemas` renders for one table entry, or why it could not. */
type Rendering =
  | { readonly ok: true; readonly content: string }
  | { readonly ok: false; readonly reason: string };

export interface SnapshotFormat {
  readonly id: FormatId;
  /** The format's current shape name in this process: `pre-schema`, `next` or a release. */
  readonly currentShape: string;
  /** The names of the format's `releases` entries: the released shapes it has a frozen decoder for. */
  readonly releasedShapes: ReadonlyArray<string>;
  /** What `renderJsonSchemas` renders for the format id, or why it could not. */
  readonly generated: Rendering;
  /**
   * What `renderJsonSchemas` renders for the format's frozen pre-schema
   * module (`preSchemaTableEntry`), its `pre-schema` snapshot; null for a
   * format with none (born with `$schema`, or whose current shape is still
   * the pre-schema one).
   */
  readonly preSchema: Rendering | null;
}

export interface SnapshotsInput {
  readonly formats: ReadonlyArray<SnapshotFormat>;
  /** Directory name under `SNAPSHOTS_DIR` → file name → content. */
  readonly snapshots: ReadonlyMap<string, ReadonlyMap<string, string>>;
  /** The names of the files directly under `SNAPSHOTS_DIR`, outside every format directory. */
  readonly snapshotRootFiles: ReadonlyArray<string>;
  /**
   * Format id → the documents a generated schema is judged by against a
   * released snapshot (`judgeEquivalence`): the format's corpus inputs. A
   * format without documents is judged by its shape alone.
   */
  readonly documents?: ReadonlyMap<string, ReadonlyArray<unknown>>;
}

function parseJson(content: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(content) as unknown };
  } catch {
    return { ok: false };
  }
}

function sameJson(a: string | undefined, b: string): boolean {
  if (a === undefined) return false;
  const left = parseJson(a);
  const right = parseJson(b);
  return left.ok && right.ok && isDeepStrictEqual(left.value, right.value);
}

/**
 * True when `generated` states the contract of the released snapshot `released`:
 * both parse and `judgeEquivalence` finds them equal annotations aside, or
 * finds no document of a non-empty list judged differently.
 */
function equivalentToReleased(
  released: string | undefined,
  generated: string,
  documents: ReadonlyArray<unknown>,
): boolean {
  if (released === undefined) return false;
  const left = parseJson(released);
  const right = parseJson(generated);
  return (
    left.ok &&
    right.ok &&
    judgeEquivalence({ released: left.value, generated: right.value, documents }).equivalent
  );
}

/** Both parse and record the same shape: equal once annotations are dropped, whatever the documents. */
function sameShape(a: string | undefined, b: string): boolean {
  return equivalentToReleased(a, b, []);
}

function documentsOf(input: SnapshotsInput, id: string): ReadonlyArray<unknown> {
  return input.documents?.get(id) ?? [];
}

interface FormatSnapshots {
  /** Snapshot name → content, for every file whose name is a snapshot name. */
  readonly byName: ReadonlyMap<string, string>;
  readonly latest: string | undefined;
  readonly next: string | undefined;
}

function formatSnapshots(files: ReadonlyMap<string, string> | undefined): FormatSnapshots {
  const byName = new Map<string, string>();
  for (const [fileName, content] of files ?? []) {
    const name = parseSnapshotName(fileName);
    if (name !== undefined) byName.set(name, content);
  }
  return { byName, latest: latestReleased(byName.keys()), next: byName.get(NEXT) };
}

/** Every snapshot finding, one `✗ …` line each; empty when the snapshots are current. */
export function checkSnapshots(input: SnapshotsInput): string[] {
  const findings: string[] = [];
  for (const file of input.snapshotRootFiles) {
    if (isHidden(file)) continue;
    findings.push(`✗ ${SNAPSHOTS_DIR}/${file} is outside every format directory`);
  }
  for (const [dir, files] of input.snapshots) {
    if (isHidden(dir)) continue;
    if (!isFormatId(dir)) {
      findings.push(`✗ ${SNAPSHOTS_DIR}/${dir}/ names no format`);
      continue;
    }
    for (const [fileName, content] of files) {
      if (isHidden(fileName)) continue;
      const path = `${SNAPSHOTS_DIR}/${dir}/${fileName}`;
      if (parseSnapshotName(fileName) === undefined) {
        findings.push(
          `✗ ${path} is not a snapshot name (pre-schema, next or X.Y.Z, then ${SUFFIX})`,
        );
      } else if (!parseJson(content).ok) {
        findings.push(`✗ ${path} is not valid JSON`);
      }
    }
  }
  for (const format of input.formats) {
    if (format.preSchema === null) continue;
    if (!format.preSchema.ok) {
      findings.push(`✗ ${format.id}: pre-schema: ${format.preSchema.reason}`);
    } else if (!formatSnapshots(input.snapshots.get(format.id)).byName.has(PRE_SCHEMA)) {
      findings.push(
        `✗ ${format.id}: no ${snapshotPath(format.id, PRE_SCHEMA)} for its frozen pre-schema ` +
          `module — run ${WRITE_COMMAND}`,
      );
    }
  }
  for (const format of input.formats) {
    if (!format.generated.ok) {
      findings.push(`✗ ${format.id}: ${format.generated.reason}`);
      continue;
    }
    const generated = format.generated.content;
    const { byName, latest, next } = formatSnapshots(input.snapshots.get(format.id));
    const nextPath = snapshotPath(format.id, NEXT);
    if (latest === undefined && next === undefined) {
      findings.push(`✗ ${format.id}: no snapshot — run ${WRITE_COMMAND}`);
      continue;
    }
    const latestContent = latest === undefined ? undefined : byName.get(latest);
    const documents = documentsOf(input, format.id);
    if (next === undefined) {
      if (!equivalentToReleased(latestContent, generated, documents)) {
        const latestPath = snapshotPath(format.id, latest ?? PRE_SCHEMA);
        findings.push(
          `✗ ${format.id}: the generated schema differs from the latest released snapshot ${latestPath} ` +
            `and from ${nextPath} — record ${nextPath} (run ${WRITE_COMMAND})`,
        );
      }
      continue;
    }
    if (!sameJson(next, generated)) {
      findings.push(`✗ ${nextPath} differs from the generated schema — run ${WRITE_COMMAND}`);
    }
    if (latest !== undefined && sameShape(latestContent, next)) {
      findings.push(
        `✗ ${nextPath} equals the latest released snapshot ${snapshotPath(format.id, latest)} — ` +
          `delete it (run ${WRITE_COMMAND})`,
      );
    }
  }
  // Compared with the name the snapshots record, never the in-process
  // `current.name`: a release cut renames snapshots under a running process.
  for (const format of input.formats) {
    const files = input.snapshots.get(format.id);
    const current = currentShapeNameOf(files);
    for (const fileName of files?.keys() ?? []) {
      if (isHidden(fileName)) continue;
      const name = parseSnapshotName(fileName);
      if (name === undefined || !isRelease(name)) continue;
      if (name === current || format.releasedShapes.includes(name)) continue;
      findings.push(
        `✗ ${format.id}: snapshot ${name} is released but no decoder reads it — freeze it as ` +
          `src/schemas/history/${format.id}/${name}.ts and add it to the format's releases`,
      );
    }
  }
  return findings;
}

/**
 * What `--write` does to the snapshots. A format with a frozen pre-schema
 * module and no `pre-schema` snapshot gets it, rendered from that module, and
 * the rest of the plan reads the format as having it: a newly registered
 * format with pre-schema history gets both its `pre-schema` and its `next`
 * snapshot from one `--write`. A format with no snapshot gets its
 * current shape's (`pre-schema`, else `next`). One without `next` gets it
 * when its generated schema is not equivalent to its latest released snapshot
 * (`equivalentToReleased`, by the corpus documents). One with `next` loses it
 * only when its generated schema has the released snapshot's very shape,
 * annotations aside, and else has it rewritten to the generated schema when
 * they differ: a recorded shape change stays until the shape returns. A
 * released snapshot is never written once it exists, nor removed. Stray
 * directories and files, and formats that failed to render, are left alone.
 */
export function planSnapshotWrites(input: SnapshotsInput): {
  readonly writes: ReadonlyMap<string, string>;
  readonly removals: ReadonlyArray<string>;
} {
  const writes = new Map<string, string>();
  const removals: string[] = [];
  for (const format of input.formats) {
    const files = new Map(input.snapshots.get(format.id));
    const preSchemaFile = `${PRE_SCHEMA}${SUFFIX}`;
    if (format.preSchema?.ok === true && !formatSnapshots(files).byName.has(PRE_SCHEMA)) {
      writes.set(snapshotPath(format.id, PRE_SCHEMA), format.preSchema.content);
      files.set(preSchemaFile, format.preSchema.content);
    }
    if (!format.generated.ok) continue;
    const generated = format.generated.content;
    const { byName, latest, next } = formatSnapshots(files);
    const nextPath = snapshotPath(format.id, NEXT);
    if (latest === undefined && next === undefined) {
      const name = format.currentShape === PRE_SCHEMA ? PRE_SCHEMA : NEXT;
      writes.set(snapshotPath(format.id, name), generated);
    } else if (next === undefined) {
      const released = latest === undefined ? undefined : byName.get(latest);
      if (!equivalentToReleased(released, generated, documentsOf(input, format.id))) {
        writes.set(nextPath, generated);
      }
    } else if (latest !== undefined && sameShape(byName.get(latest), generated)) {
      removals.push(nextPath);
    } else if (!sameJson(next, generated)) {
      writes.set(nextPath, generated);
    }
  }
  return { writes, removals };
}

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { WRITE_COMMAND } from "../../../packages/schemas/build/generated.js";
import { renderJsonSchemas } from "../../../packages/schemas/build/jsonSchemas.js";
import {
  SNAPSHOTS_DIR,
  checkSnapshots,
  currentShapeNames,
  latestReleased,
  parseSnapshotName,
  planSnapshotWrites,
  snapshotPath,
  type SnapshotFormat,
  type SnapshotsInput,
} from "../../../packages/schemas/build/snapshots.js";
import { readSchemasState } from "../../../scripts/schemas-check.js";
import { FORMAT_IDS } from "../../../src/schemas/schemaUrl.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

const ID = "phase-record-manifest";
const PRE_SCHEMA_PATH = `${SNAPSHOTS_DIR}/${ID}/pre-schema.schema.json`;
const NEXT_PATH = `${SNAPSHOTS_DIR}/${ID}/next.schema.json`;

/** What `renderJsonSchemas` renders for a toy struct under the id `phase-record-manifest`. */
function render(schema: Schema.Top): string {
  const { files, failures } = renderJsonSchemas([
    { format: ID, fileName: `${ID}.schema.json`, title: "toy", schema, excess: "error" },
  ]);
  expect(failures).toEqual([]);
  const content = files.get(`${ID}.schema.json`);
  if (content === undefined) throw new Error("toy schema did not render");
  return content;
}

const original = render(Schema.Struct({ name: Schema.String }));
const widened = render(Schema.Struct({ name: Schema.String, count: Schema.Number }));
const narrowed = render(Schema.Struct({ count: Schema.Number }));

function format(
  content: string,
  currentShape = "pre-schema",
  releasedShapes: ReadonlyArray<string> = [],
  preSchema: string | null = null,
): SnapshotFormat {
  return {
    id: ID,
    currentShape,
    releasedShapes,
    generated: { ok: true, content },
    preSchema: preSchema === null ? null : { ok: true, content: preSchema },
  };
}

function input(
  generated: SnapshotFormat,
  files: Record<string, string>,
  extra: Record<string, Record<string, string>> = {},
  snapshotRootFiles: ReadonlyArray<string> = [],
): SnapshotsInput {
  const snapshots = new Map<string, ReadonlyMap<string, string>>();
  if (Object.keys(files).length > 0) snapshots.set(ID, new Map(Object.entries(files)));
  for (const [dir, dirFiles] of Object.entries(extra)) {
    snapshots.set(dir, new Map(Object.entries(dirFiles)));
  }
  return { formats: [generated], snapshots, snapshotRootFiles };
}

/** The state after `--write`'s plan is applied to it. */
function apply(state: SnapshotsInput): SnapshotsInput {
  const { writes, removals } = planSnapshotWrites(state);
  const snapshots = new Map<string, Map<string, string>>();
  for (const [dir, files] of state.snapshots) snapshots.set(dir, new Map(files));
  for (const [path, content] of writes) {
    const [dir, file] = path.slice(SNAPSHOTS_DIR.length + 1).split("/") as [string, string];
    const files = snapshots.get(dir) ?? new Map<string, string>();
    files.set(file, content);
    snapshots.set(dir, files);
  }
  for (const path of removals) {
    const [dir, file] = path.slice(SNAPSHOTS_DIR.length + 1).split("/") as [string, string];
    snapshots.get(dir)?.delete(file);
  }
  return { ...state, snapshots };
}

// Invariants of the committed tree that hold whatever shapes it records, before
// and after a `next` snapshot exists.
describe("snapshots on the committed tree", () => {
  const state = readSchemasState(repoRoot);

  it("passes the snapshot check", () => {
    expect(state.snapshots.size).toBeGreaterThan(0);
    expect(checkSnapshots(state)).toEqual([]);
  });

  it("--write changes nothing", () => {
    expect(planSnapshotWrites(state)).toEqual({ writes: new Map(), removals: [] });
  });
});

describe("snapshot names", () => {
  it("parses pre-schema, next and releases, and nothing else", () => {
    expect(parseSnapshotName("pre-schema.schema.json")).toBe("pre-schema");
    expect(parseSnapshotName("next.schema.json")).toBe("next");
    expect(parseSnapshotName("0.10.0.schema.json")).toBe("0.10.0");
    expect(parseSnapshotName("v1.schema.json")).toBeUndefined();
    expect(parseSnapshotName("0.10.schema.json")).toBeUndefined();
    expect(parseSnapshotName("pre-schema.json")).toBeUndefined();
  });

  it("orders 0.10.0 above 0.9.0 and every release above pre-schema", () => {
    expect(latestReleased(["0.9.0", "0.10.0", "pre-schema", "next"])).toBe("0.10.0");
    expect(latestReleased(["pre-schema", "0.1.0"])).toBe("0.1.0");
    expect(latestReleased(["0.1.0", "pre-schema"])).toBe("0.1.0");
    expect(latestReleased(["pre-schema", "next"])).toBe("pre-schema");
    expect(latestReleased(["next"])).toBeUndefined();
  });

  it("builds the path under the snapshots directory", () => {
    expect(snapshotPath(ID, "next")).toBe(NEXT_PATH);
  });
});

describe("the snapshot gate (ac-snapshot-gate)", () => {
  it("passes when the generated schema equals the latest released snapshot", () => {
    const state = input(format(original), { "pre-schema.schema.json": original });
    expect(checkSnapshots(state)).toEqual([]);
    expect(planSnapshotWrites(state)).toEqual({ writes: new Map(), removals: [] });
  });

  it("compares as parsed JSON: a reformatted snapshot records the same shape", () => {
    const reformatted = JSON.stringify(JSON.parse(original));
    expect(
      checkSnapshots(input(format(original), { "pre-schema.schema.json": reformatted })),
    ).toEqual([]);
  });

  it("fails a shape change without next, naming the format and the next snapshot to record", () => {
    const state = input(format(widened), { "pre-schema.schema.json": original });
    const findings = checkSnapshots(state);
    expect(findings).toEqual([
      `✗ ${ID}: the generated schema differs from the latest released snapshot ${PRE_SCHEMA_PATH} ` +
        `and from ${NEXT_PATH} — record ${NEXT_PATH} (run ${WRITE_COMMAND})`,
    ]);
    const { writes, removals } = planSnapshotWrites(state);
    expect(writes).toEqual(new Map([[NEXT_PATH, widened]]));
    expect(removals).toEqual([]);
    const applied = apply(state);
    expect(applied.snapshots.get(ID)?.get("pre-schema.schema.json")).toBe(original);
    expect(checkSnapshots(applied)).toEqual([]);
    expect(planSnapshotWrites(applied)).toEqual({ writes: new Map(), removals: [] });
  });

  it("compares against the highest release, not pre-schema", () => {
    const state = input(format(widened, "0.10.0", ["0.9.0"]), {
      "pre-schema.schema.json": original,
      "0.9.0.schema.json": original,
      "0.10.0.schema.json": widened,
    });
    expect(checkSnapshots(state)).toEqual([]);
    const regressed = input(format(original, "0.10.0", ["0.9.0"]), {
      "pre-schema.schema.json": original,
      "0.9.0.schema.json": original,
      "0.10.0.schema.json": widened,
    });
    expect(checkSnapshots(regressed)[0]).toContain(`${SNAPSHOTS_DIR}/${ID}/0.10.0.schema.json`);
  });

  it("reports and removes a next equal to the latest released snapshot", () => {
    const state = input(format(original), {
      "pre-schema.schema.json": original,
      "next.schema.json": original,
    });
    expect(checkSnapshots(state)).toEqual([
      `✗ ${NEXT_PATH} equals the latest released snapshot ${PRE_SCHEMA_PATH} — delete it (run ${WRITE_COMMAND})`,
    ]);
    expect(planSnapshotWrites(state)).toEqual({ writes: new Map(), removals: [NEXT_PATH] });
    expect(checkSnapshots(apply(state))).toEqual([]);
  });

  it("reports and rewrites a stale next", () => {
    const state = input(format(narrowed), {
      "pre-schema.schema.json": original,
      "next.schema.json": widened,
    });
    expect(checkSnapshots(state)).toEqual([
      `✗ ${NEXT_PATH} differs from the generated schema — run ${WRITE_COMMAND}`,
    ]);
    expect(planSnapshotWrites(state).writes).toEqual(new Map([[NEXT_PATH, narrowed]]));
    expect(checkSnapshots(apply(state))).toEqual([]);
  });

  it("never writes a differing released snapshot", () => {
    const state = input(format(widened), {
      "pre-schema.schema.json": original,
      "0.1.0.schema.json": narrowed,
    });
    const { writes, removals } = planSnapshotWrites(state);
    expect([...writes.keys()]).toEqual([NEXT_PATH]);
    expect(removals).toEqual([]);
  });

  it("bootstraps a format with no snapshot under its current shape's name", () => {
    const missing = input(format(original), {});
    expect(checkSnapshots(missing)).toEqual([`✗ ${ID}: no snapshot — run ${WRITE_COMMAND}`]);
    expect(planSnapshotWrites(missing).writes).toEqual(new Map([[PRE_SCHEMA_PATH, original]]));
    expect(checkSnapshots(apply(missing))).toEqual([]);
    const released = input(format(original, "next"), {});
    expect(planSnapshotWrites(released).writes).toEqual(new Map([[NEXT_PATH, original]]));
    expect(checkSnapshots(apply(released))).toEqual([]);
  });
});

// A format registered with pre-schema history (a frozen pre-schema module and a current shape
// named `next`) gets both snapshots from one --write: `pre-schema` from the frozen module,
// `next` from the current shape.
describe("a newly registered format with a frozen pre-schema module", () => {
  it("gets its pre-schema and its next snapshot from one --write", () => {
    const registered = input(format(widened, "next", [], original), {});
    expect(checkSnapshots(registered)).toEqual([
      `✗ ${ID}: no ${PRE_SCHEMA_PATH} for its frozen pre-schema module — run ${WRITE_COMMAND}`,
      `✗ ${ID}: no snapshot — run ${WRITE_COMMAND}`,
    ]);
    expect(planSnapshotWrites(registered)).toEqual({
      writes: new Map([
        [PRE_SCHEMA_PATH, original],
        [NEXT_PATH, widened],
      ]),
      removals: [],
    });
    const applied = apply(registered);
    expect(checkSnapshots(applied)).toEqual([]);
    expect(planSnapshotWrites(applied)).toEqual({ writes: new Map(), removals: [] });
  });

  it("reports a missing pre-schema snapshot beside next, and --write adds only it", () => {
    const halfway = input(format(widened, "next", [], original), { "next.schema.json": widened });
    expect(checkSnapshots(halfway)).toEqual([
      `✗ ${ID}: no ${PRE_SCHEMA_PATH} for its frozen pre-schema module — run ${WRITE_COMMAND}`,
    ]);
    expect(planSnapshotWrites(halfway)).toEqual({
      writes: new Map([[PRE_SCHEMA_PATH, original]]),
      removals: [],
    });
    expect(checkSnapshots(apply(halfway))).toEqual([]);
  });

  it("never rewrites a committed pre-schema snapshot from the frozen module", () => {
    const committed = input(format(widened, "next", [], narrowed), {
      "pre-schema.schema.json": original,
      "next.schema.json": widened,
    });
    expect(planSnapshotWrites(committed)).toEqual({ writes: new Map(), removals: [] });
  });

  it("reports a frozen module that failed to render", () => {
    const failed = input(
      { ...format(widened, "next"), preSchema: { ok: false, reason: "boom" } },
      { "pre-schema.schema.json": original, "next.schema.json": widened },
    );
    expect(checkSnapshots(failed)).toEqual([`✗ ${ID}: pre-schema: boom`]);
    expect(planSnapshotWrites(failed)).toEqual({ writes: new Map(), removals: [] });
  });
});

describe("annotations in the snapshot gate", () => {
  /** A toy shape with annotations on the struct, a nested property and a union member. */
  function annotated(notes: { top?: string; nested?: string; member?: string; title?: string }) {
    const nested = Schema.Struct({
      label: Schema.String.annotate(
        notes.nested === undefined ? {} : { description: notes.nested },
      ),
    });
    // Effect 4 renders Schema.Number through a JSON encoding that drops its
    // annotations; Schema.Finite renders as a plain JSON number.
    const member = Schema.Finite.annotate(
      notes.member === undefined ? {} : { description: notes.member, examples: [1, 2] },
    );
    return render(
      Schema.Struct({
        name: Schema.String,
        nested,
        either: Schema.Union([Schema.String, member]),
      }).annotate({
        ...(notes.top === undefined ? {} : { description: notes.top }),
        ...(notes.title === undefined ? {} : { title: notes.title }),
      }),
    );
  }

  const base = annotated({ top: "one", nested: "a label", member: "a count" });
  const reworded = annotated({
    top: "two",
    nested: "another label",
    member: "another count",
    title: "Toy",
  });

  it("renders the annotations it varies, so the cases below compare real differences", () => {
    expect(reworded).not.toBe(base);
    expect(base).toContain("a label");
    expect(base).toContain("a count");
    expect(reworded).toContain('"title"');
  });

  it("gives no finding and an empty --write plan for an annotation-only difference", () => {
    const state = input(format(reworded, "0.17.0"), { "0.17.0.schema.json": base });
    expect(checkSnapshots(state)).toEqual([]);
    expect(planSnapshotWrites(state)).toEqual({ writes: new Map(), removals: [] });
  });

  it("ignores changed examples", () => {
    const withExamples = JSON.parse(base) as Record<string, unknown>;
    const changed = JSON.stringify({ ...withExamples, examples: [{ name: "x" }] });
    const state = input(format(changed, "0.17.0"), { "0.17.0.schema.json": base });
    expect(checkSnapshots(state)).toEqual([]);
    expect(planSnapshotWrites(state)).toEqual({ writes: new Map(), removals: [] });
  });

  it("still reports a type change, and --write plans next", () => {
    const retyped = render(
      Schema.Struct({
        name: Schema.Number,
        nested: Schema.Struct({ label: Schema.String }),
        either: Schema.Union([Schema.String, Schema.Number]),
      }),
    );
    const state = input(format(retyped, "0.17.0"), { "0.17.0.schema.json": base });
    const latestPath = `${SNAPSHOTS_DIR}/${ID}/0.17.0.schema.json`;
    expect(checkSnapshots(state)).toEqual([
      `✗ ${ID}: the generated schema differs from the latest released snapshot ${latestPath} ` +
        `and from ${NEXT_PATH} — record ${NEXT_PATH} (run ${WRITE_COMMAND})`,
    ]);
    expect(planSnapshotWrites(state).writes).toEqual(new Map([[NEXT_PATH, retyped]]));
  });

  it("still reports an added property literally named description", () => {
    const named = render(Schema.Struct({ name: Schema.String, description: Schema.String }));
    const state = input(format(named, "0.17.0"), { "0.17.0.schema.json": original });
    expect(checkSnapshots(state)).toHaveLength(1);
    expect(planSnapshotWrites(state).writes).toEqual(new Map([[NEXT_PATH, named]]));
  });

  it.each([
    ["enum", (note: string) => ({ enum: [{ description: note }] })],
    ["const", (note: string) => ({ const: { title: note } })],
    ["default", (note: string) => ({ default: { examples: [note] } })],
  ])("never strips inside %s", (_keyword, keyword) => {
    const schema = (note: string) => JSON.stringify({ type: "object", ...keyword(note) });
    const state = input(format(schema("b"), "0.17.0"), { "0.17.0.schema.json": schema("a") });
    expect(checkSnapshots(state)).toHaveLength(1);
  });

  it("holds a next strictly equal to the generated schema: a description-only difference is stale", () => {
    const state = input(format(annotated({ top: "two" }), "next", ["0.17.0"]), {
      "0.17.0.schema.json": original,
      "next.schema.json": annotated({ top: "one" }),
    });
    expect(checkSnapshots(state)).toEqual([
      `✗ ${NEXT_PATH} differs from the generated schema — run ${WRITE_COMMAND}`,
    ]);
    expect(planSnapshotWrites(state).writes).toEqual(
      new Map([[NEXT_PATH, annotated({ top: "two" })]]),
    );
    expect(checkSnapshots(apply(state))).toEqual([]);
  });

  it("reports and removes a next that differs from the latest released snapshot only in annotations", () => {
    const state = input(format(reworded, "next", ["0.17.0"]), {
      "0.17.0.schema.json": base,
      "next.schema.json": reworded,
    });
    expect(checkSnapshots(state)).toEqual([
      `✗ ${NEXT_PATH} equals the latest released snapshot ${SNAPSHOTS_DIR}/${ID}/0.17.0.schema.json — ` +
        `delete it (run ${WRITE_COMMAND})`,
    ]);
    expect(planSnapshotWrites(state)).toEqual({ writes: new Map(), removals: [NEXT_PATH] });
  });
});

/** A snapshot directory holding one file per name; a hidden name is kept as is. */
function snapshotFiles(names: ReadonlyArray<string>): ReadonlyMap<string, string> {
  return new Map(names.map((name) => [name.startsWith(".") ? name : `${name}.schema.json`, "{}"]));
}

/** Every format directory holding `next` and `pre-schema`, with `overrides` replacing some. */
function everyFormat(
  overrides: Record<string, ReadonlyArray<string>> = {},
  extra: Record<string, ReadonlyArray<string>> = {},
): ReadonlyMap<string, ReadonlyMap<string, string>> {
  const dirs = new Map<string, ReadonlyMap<string, string>>();
  for (const id of FORMAT_IDS) dirs.set(id, snapshotFiles(overrides[id] ?? ["pre-schema", "next"]));
  for (const [dir, names] of Object.entries(extra)) dirs.set(dir, snapshotFiles(names));
  return dirs;
}

describe("currentShapeNames", () => {
  it("names next while it exists, even beside a release", () => {
    const { names, findings } = currentShapeNames(
      everyFormat({ registry: ["pre-schema", "0.17.0", "next"] }),
    );
    expect(findings).toEqual([]);
    expect(names.registry).toBe("next");
    expect(Object.keys(names)).toEqual([...FORMAT_IDS]);
  });

  it("names the highest release when there is no next, ordering 0.10.0 above 0.9.0", () => {
    const { names, findings } = currentShapeNames(
      everyFormat({ registry: ["pre-schema", "0.9.0", "0.10.0"], "gate-attribution": ["0.17.0"] }),
    );
    expect(findings).toEqual([]);
    expect(names.registry).toBe("0.10.0");
    expect(names["gate-attribution"]).toBe("0.17.0");
    expect(names["run-status"]).toBe("next");
  });

  it("reports a format with neither next nor a release-named snapshot, naming the --write command", () => {
    const snapshots = new Map(everyFormat({ registry: ["pre-schema"] }));
    snapshots.delete("run-status");
    const { names, findings } = currentShapeNames(snapshots);
    expect(findings).toEqual([
      `✗ registry: no next or release-named snapshot — run ${WRITE_COMMAND}`,
      `✗ run-status: no next or release-named snapshot — run ${WRITE_COMMAND}`,
    ]);
    expect(names).not.toHaveProperty("registry");
    expect(names).not.toHaveProperty("run-status");
  });

  it("ignores hidden entries and directories that name no format", () => {
    const { names, findings } = currentShapeNames(
      everyFormat(
        { registry: ["pre-schema", "0.17.0", ".next.schema.json"] },
        { ".cache": ["next"], "launch-codes": ["0.1.0"] },
      ),
    );
    expect(findings).toEqual([]);
    expect(names.registry).toBe("0.17.0");
    expect(names).not.toHaveProperty("launch-codes");
  });
});

describe("a released snapshot without a decoder", () => {
  const unfrozen = (release: string) =>
    `✗ ${ID}: snapshot ${release} is released but no decoder reads it — freeze it as ` +
    `src/schemas/history/${ID}/${release}.ts and add it to the format's releases`;

  it("passes when the release is the current shape the snapshots name", () => {
    // `currentShape` is the in-process name: the check ignores it, as a cut
    // renames snapshots under a running process.
    const state = input(format(widened, "next"), {
      "pre-schema.schema.json": original,
      "0.17.0.schema.json": widened,
    });
    expect(checkSnapshots(state)).toEqual([]);
  });

  it("passes when the release is one of the format's releases", () => {
    const state = input(format(widened, "next", ["0.17.0"]), {
      "pre-schema.schema.json": original,
      "0.17.0.schema.json": original,
      "next.schema.json": widened,
    });
    expect(checkSnapshots(state)).toEqual([]);
  });

  it("fails a release that is neither, naming the module to freeze", () => {
    const state = input(format(narrowed, "next", ["0.17.0"]), {
      "pre-schema.schema.json": original,
      "0.17.0.schema.json": original,
      "0.18.0.schema.json": widened,
      "next.schema.json": narrowed,
    });
    expect(checkSnapshots(state)).toEqual([unfrozen("0.18.0")]);
    expect(planSnapshotWrites(state)).toEqual({ writes: new Map(), removals: [] });
  });
});

describe("stray snapshot files", () => {
  it("reports a directory that names no format, and leaves it alone", () => {
    const state = input(
      format(original),
      { "pre-schema.schema.json": original },
      { "not-a-format": { "pre-schema.schema.json": original } },
    );
    expect(checkSnapshots(state)).toEqual([`✗ ${SNAPSHOTS_DIR}/not-a-format/ names no format`]);
    expect(planSnapshotWrites(state)).toEqual({ writes: new Map(), removals: [] });
  });

  it("reports a file outside every format directory, and leaves it alone", () => {
    const state = input(format(original), { "pre-schema.schema.json": original }, {}, [
      "registry.schema.json",
    ]);
    expect(checkSnapshots(state)).toEqual([
      `✗ ${SNAPSHOTS_DIR}/registry.schema.json is outside every format directory`,
    ]);
    expect(planSnapshotWrites(state)).toEqual({ writes: new Map(), removals: [] });
  });

  it("ignores hidden files and directories everywhere", () => {
    const state = input(
      format(original),
      { "pre-schema.schema.json": original, ".DS_Store": "", ".cache/next.schema.json": "{" },
      { ".git-keep": { "notes.txt": "" } },
      [".DS_Store"],
    );
    expect(checkSnapshots(state)).toEqual([]);
    expect(planSnapshotWrites(state)).toEqual({ writes: new Map(), removals: [] });
  });

  it("reports a file whose name is not a snapshot name", () => {
    const state = input(format(original), {
      "pre-schema.schema.json": original,
      "v1.json": original,
    });
    expect(checkSnapshots(state)).toEqual([
      `✗ ${SNAPSHOTS_DIR}/${ID}/v1.json is not a snapshot name (pre-schema, next or X.Y.Z, then .schema.json)`,
    ]);
    expect(planSnapshotWrites(state)).toEqual({ writes: new Map(), removals: [] });
  });

  it("reports a snapshot that is not valid JSON", () => {
    const state = input(format(original), {
      "pre-schema.schema.json": original,
      "0.1.0.schema.json": "{",
    });
    const findings = checkSnapshots(state);
    expect(findings[0]).toBe(`✗ ${SNAPSHOTS_DIR}/${ID}/0.1.0.schema.json is not valid JSON`);
    expect(planSnapshotWrites(state).writes.has(`${SNAPSHOTS_DIR}/${ID}/0.1.0.schema.json`)).toBe(
      false,
    );
  });

  it("reports a format that failed to render, and skips it on --write", () => {
    const state: SnapshotsInput = {
      formats: [
        {
          id: ID,
          currentShape: "pre-schema",
          releasedShapes: [],
          generated: { ok: false, reason: "boom" },
          preSchema: null,
        },
      ],
      snapshots: new Map(),
      snapshotRootFiles: [],
    };
    expect(checkSnapshots(state)).toEqual([`✗ ${ID}: boom`]);
    expect(planSnapshotWrites(state)).toEqual({ writes: new Map(), removals: [] });
  });
});

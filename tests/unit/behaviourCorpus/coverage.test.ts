// What the behaviour corpus must cover before the Effect 4 migration may rely on it:
// every persisted format has a case file; the accepted documents of its current shape
// together set every property path of its latest released JSON Schema (the later
// equivalence check compares Effect 4's generated schema with these snapshots, and a
// field no accepted document sets would be compared with nothing); every format has a
// refused current case; every frozen decoder has an accepted and a refused case.
// Effect-free: it imports nothing from `effect`, directly or through the corpus,
// so it reads the format ids from the source of `schemaUrl.ts` rather than importing them.
//
// Path notation, one string per declared property: `a.b` for a property, `a[]` for the
// items of an array, `a.*` for the values of a record (`additionalProperties` or
// `patternProperties` holding a schema). `$ref` is followed into `$defs` with a cycle
// guard, and the branches of `anyOf`, `oneOf` and `allOf` all count. A document sets a
// path when it holds a value there: a key present, an array with an element, a record
// with an entry.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PACKAGE_VERSION } from "../../../packages/schemas/src/generated/index.js";
import {
  expectedAt,
  parseCorpusFile,
  parseReleaseLedger,
  shapeAt,
  type CorpusFile,
  type Expected,
  type FormatCaseFile,
  type ReplayTree,
} from "../../behaviourCorpus/corpus.js";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const formatsRoot = `${repoRoot}tests/behaviourCorpus/cases/formats/`;
const snapshotsRoot = `${repoRoot}packages/schemas/snapshots/`;
const ledgerPath = `${repoRoot}packages/schemas/releases.json`;

type JsonObject = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The ids of `FORMAT_IDS`, read from its source: this file imports no Effect module. */
function formatIds(): string[] {
  const source = readFileSync(`${repoRoot}src/schemas/schemaUrl.ts`, "utf8");
  const list = /export const FORMAT_IDS = \[([^\]]*)\] as const;/.exec(source)?.[1];
  if (list === undefined) throw new Error("schemaUrl.ts: FORMAT_IDS list not found");
  return [...list.matchAll(/"([a-z0-9-]+)"/g)].map((match) => match[1] ?? "");
}

/** The frozen modules of packages/schemas/history.lock.json, as `<format-id>/<shape>`. */
function frozenModules(): string[] {
  const lock: unknown = JSON.parse(
    readFileSync(`${repoRoot}packages/schemas/history.lock.json`, "utf8"),
  );
  if (!isRecord(lock)) throw new Error("history.lock.json: not an object");
  return Object.keys(lock).map((path) => {
    const match = /^src\/schemas\/history\/([a-z0-9-]+)\/([^/]+)\.ts$/.exec(path);
    if (match === null) throw new Error(`history.lock.json: unexpected path ${path}`);
    return `${match[1] ?? ""}/${match[2] ?? ""}`;
  });
}

function compareReleases(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * The highest release a format has a snapshot for. A format born in the release being
 * developed has only its `next` snapshot until the release is cut, and `next` is its latest.
 */
function latestRelease(id: string): string {
  const release = readdirSync(`${snapshotsRoot}${id}`)
    .map((name) => name.replace(/\.schema\.json$/, ""))
    .filter((name) => /^\d+\.\d+\.\d+$/.test(name))
    .toSorted(compareReleases)
    .at(-1);
  if (release !== undefined) return release;
  if (existsSync(`${snapshotsRoot}${id}/next.schema.json`)) return "next";
  throw new Error(`no snapshot for ${id}`);
}

function readSnapshot(id: string, release: string): JsonObject {
  const parsed: unknown = JSON.parse(
    readFileSync(`${snapshotsRoot}${id}/${release}.schema.json`, "utf8"),
  );
  if (!isRecord(parsed)) throw new Error(`${id} ${release}: snapshot is not an object`);
  return parsed;
}

function child(prefix: string, key: string): string {
  return prefix === "" ? key : `${prefix}.${key}`;
}

function asNodes(value: unknown): JsonObject[] {
  const list = Array.isArray(value) ? value : [value];
  return list.filter(isRecord);
}

/** Every property path the schema declares, in the notation above. */
function schemaPaths(schema: JsonObject): string[] {
  const defs = isRecord(schema["$defs"]) ? schema["$defs"] : {};
  const found = new Set<string>();
  const walk = (node: JsonObject, prefix: string, refs: ReadonlyArray<string>): void => {
    const ref = node["$ref"];
    if (typeof ref === "string") {
      const name = ref.replace("#/$defs/", "");
      const target = defs[name];
      if (refs.includes(name) || !isRecord(target)) return;
      walk(target, prefix, [...refs, name]);
    }
    for (const key of ["anyOf", "oneOf", "allOf"]) {
      for (const branch of asNodes(node[key])) walk(branch, prefix, refs);
    }
    const properties = node["properties"];
    if (isRecord(properties)) {
      for (const [key, sub] of Object.entries(properties)) {
        const path = child(prefix, key);
        found.add(path);
        for (const subNode of asNodes(sub)) walk(subNode, path, refs);
      }
    }
    const records: unknown[] = [];
    const additional = node["additionalProperties"];
    if (isRecord(additional)) records.push(additional);
    const patterned = node["patternProperties"];
    if (isRecord(patterned)) records.push(...Object.values(patterned));
    for (const sub of records) {
      const path = child(prefix, "*");
      found.add(path);
      for (const subNode of asNodes(sub)) walk(subNode, path, refs);
    }
    // `items: false` (an empty tuple) admits no item: its path is unreachable.
    if (node["items"] !== undefined && node["items"] !== false) {
      const path = `${prefix}[]`;
      found.add(path);
      for (const subNode of asNodes(node["items"])) walk(subNode, path, refs);
    }
  };
  walk(schema, "", []);
  return [...found].toSorted();
}

/** Every path a document sets. */
function documentPaths(value: unknown, prefix = "", into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    if (value.length > 0) {
      const path = `${prefix}[]`;
      into.add(path);
      for (const item of value) documentPaths(item, path, into);
    }
  } else if (isRecord(value)) {
    for (const [key, item] of Object.entries(value)) {
      for (const path of [child(prefix, key), child(prefix, "*")]) {
        into.add(path);
        documentPaths(item, path, into);
      }
    }
  }
  return into;
}

function readFormatFile(id: string): FormatCaseFile | undefined {
  const path = `${formatsRoot}${id}.json`;
  if (!existsSync(path)) return undefined;
  const file: CorpusFile = parseCorpusFile(readFileSync(path, "utf8"), path);
  return "format" in file ? file : undefined;
}

const CONSTRAINT_KEYWORDS = ["pattern", "minLength", "maxLength", "minItems", "enum", "const"];

interface Constraint {
  readonly path: string;
  readonly keyword: string;
}

/**
 * Every distinct constraint of a snapshot, in the notation above: pattern, minLength,
 * maxLength, minItems, enum and const at the node's own path, `required` at each listed
 * key's own path. Sorted, each (path, keyword) once.
 */
function constraintPaths(schema: JsonObject): Constraint[] {
  const defs = isRecord(schema["$defs"]) ? schema["$defs"] : {};
  const found = new Map<string, Constraint>();
  const add = (path: string, keyword: string): void => {
    found.set(`${path}\u0000${keyword}`, { path, keyword });
  };
  const walk = (node: JsonObject, prefix: string, refs: ReadonlyArray<string>): void => {
    const ref = node["$ref"];
    if (typeof ref === "string") {
      const name = ref.replace("#/$defs/", "");
      const target = defs[name];
      if (!refs.includes(name) && isRecord(target)) walk(target, prefix, [...refs, name]);
    }
    for (const key of ["anyOf", "oneOf", "allOf"]) {
      for (const branch of asNodes(node[key])) walk(branch, prefix, refs);
    }
    for (const keyword of CONSTRAINT_KEYWORDS) {
      if (node[keyword] !== undefined && prefix !== "") add(prefix, keyword);
    }
    if (Array.isArray(node["required"])) {
      for (const key of node["required"]) {
        if (typeof key === "string") add(child(prefix, key), "required");
      }
    }
    const properties = node["properties"];
    if (isRecord(properties)) {
      for (const [key, sub] of Object.entries(properties)) {
        for (const subNode of asNodes(sub)) walk(subNode, child(prefix, key), refs);
      }
    }
    const records: unknown[] = [];
    const additional = node["additionalProperties"];
    if (isRecord(additional)) records.push(additional);
    const patterned = node["patternProperties"];
    if (isRecord(patterned)) records.push(...Object.values(patterned));
    for (const sub of records) {
      for (const subNode of asNodes(sub)) walk(subNode, child(prefix, "*"), refs);
    }
    if (node["items"] !== undefined) {
      for (const subNode of asNodes(node["items"])) walk(subNode, `${prefix}[]`, refs);
    }
  };
  walk(schema, "", []);
  return [...found.values()].toSorted(
    (a, b) => a.path.localeCompare(b.path) || a.keyword.localeCompare(b.keyword),
  );
}

/** The lowest release a format has a snapshot for, or undefined when it has none. */
function firstRelease(id: string): string | undefined {
  return readdirSync(`${snapshotsRoot}${id}`)
    .map((name) => name.replace(/\.schema\.json$/, ""))
    .filter((name) => /^\d+\.\d+\.\d+$/.test(name))
    .toSorted(compareReleases)
    .at(0);
}

/**
 * How the package words a document of format `id` without `$schema` that its
 * pre-schema decoder refuses: older than its own first `$schema` release, its
 * lowest release-named snapshot, or, with none yet, older than the first
 * release that writes `$schema`.
 */
function olderThanFirstRelease(id: string): string {
  const first = firstRelease(id);
  return first === undefined
    ? "older than the first release that writes $schema"
    : `older than phax ${first}, the first supported release`;
}

/** Whether a refusal line of format `id` names the path of the constraint case `name` (see the test). */
function refusedAtItsPath(id: string, name: string, refusal: string): boolean {
  const [, path = "", keyword = ""] = /^constraint (\S+) (\S+)$/.exec(name) ?? [];
  if (path === "$schema" && keyword === "required" && refusal.includes(olderThanFirstRelease(id))) {
    return true;
  }
  const field = /^phases\[\]\.testStrategy\[\]\.(\w+)$/.exec(path)?.[1];
  if (field !== undefined && new RegExp(`^phase-\\d+ test line \\d+ ${field}:`).test(refusal)) {
    return true;
  }
  // phax.json's loader words a brief push of its own, with no colon.
  if (path === "brief.push" && /(?:^|\n)\s*brief\.push must be /.test(refusal)) return true;
  // A partial declares files, diff or both: its case for either key drops both, and the
  // at-least-one rule refuses the partial itself.
  const partial =
    keyword === "required" ? /^(.*\.partial)\.(?:files|diff)$/.exec(path)?.[1] : undefined;
  let pattern = "";
  for (const segment of (partial ?? path).match(/[^.[\]]+|\[\]/g) ?? []) {
    if (segment === "[]") pattern += String.raw`(?:\.\d+|\[\d+\])`;
    else if (segment === "*") pattern += String.raw`\.[^:\s[]+`;
    else pattern += (pattern === "" ? "" : String.raw`\.`) + segment.replace(/[$]/g, "\\$&");
  }
  return new RegExp(String.raw`(?:^|\n)\s*${pattern}(?:\.\d+|\[\d+\])?:`).test(refusal);
}

/** The name of the current case that holds a format's current document without `$schema`. */
const SCHEMA_REQUIRED_CASE = "constraint $schema required";

/**
 * How each format reads its current document without `$schema` (the case named
 * `SCHEMA_REQUIRED_CASE`). Never as its current shape: phax reads a document without
 * `$schema` only by its pre-schema decoder. Where the pre-schema shape requires a key the
 * current document lacks (`version`), the document is refused at `$schema`, in the wording
 * of `olderThanFirstRelease` (`refused`). Where the pre-schema shape requires no such key
 * and reads today's keys (global-file-reconciliation, model-resolution, and the user overlay,
 * whose 0.47 shape holds every key it holds today), the document is accepted with shape
 * `pre-schema` (`pre-schema`). A format is `refused` unless listed here.
 */
const UNSTAMPED_CURRENT_READS_AS_PRE_SCHEMA: ReadonlyArray<string> = [
  "model-resolution",
  "global-file-reconciliation",
  "phax-user-overlay",
];

type UnstampedReading = "refused" | "pre-schema";

function unstampedReading(id: string): UnstampedReading {
  return UNSTAMPED_CURRENT_READS_AS_PRE_SCHEMA.includes(id) ? "pre-schema" : "refused";
}

/** Whether `expected` is the outcome `reading` names for a current document without `$schema`. */
function readsUnstampedAs(
  reading: UnstampedReading,
  expected: Expected | null,
  input: unknown,
): boolean {
  if (expected === null) return false;
  if (reading === "refused") return !expected.ok;
  return expected.ok && shapeAt(expected.shape, input, releases) === "pre-schema";
}

function constraintCaseName(c: Constraint): string {
  return `constraint ${c.path} ${c.keyword}`;
}

/** Names of the cases that phax refuses. */
function refusedNames(cases: ReadonlyArray<{ name: string; expected: unknown }>): Set<string> {
  const names = new Set<string>();
  for (const c of cases) {
    if (isRecord(c.expected) && c.expected["ok"] === false) names.add(c.name);
  }
  return names;
}

/**
 * The formats phax writes: one of its `src/schemas` modules exports a `Schema.encode*`
 * writer of the format's file. Left out, because phax only reads them or writes them
 * without a Schema encoder:
 * - gate-report, brief-report: provider output phax reads as printed ("there is no encoder").
 * - hand-decision-answer, spec-hand-decision-answer, plan-hand-decision-answer: a decide
 *   session's answer, read only.
 * - code-review-answer, compliance-review-answer: a review session's answer, read only.
 * - decide-verdicts: the person's verdicts, read only.
 * - architecture-report: the provider's report, read only.
 * - architecture-request: written on the provider's stdin without a Schema encoder.
 * - cost-ledger: written with `withSchemaUrl`, no Schema encoder.
 * - oracle-request: frozen at 0.26.0, replaced by acceptance-request; phax no longer writes it.
 */
const WRITTEN_FORMATS = [
  "registry",
  "run-status",
  "phase-status",
  "phax-plan",
  "compliance-review",
  "plan-approvals",
  "spec-approvals",
  "phase-record-manifest",
  "authoring-record-manifest",
  "gate-attribution",
  "phase-file-reconciliation",
  "spec-document",
  "plan-document",
  "plan-approval-record",
  "spec-approval-record",
  "gate-request",
  "brief-request",
  "brief-record",
  "decision-record-manifest",
  "first-reading",
  "interactive-handoff",
  "interactive-session",
  "review-stop",
  "run-list",
  "review-record-manifest",
  "code-review",
  "phax-plan-extraction",
  "acceptance-request",
  "artifact-status",
  "plan-overview",
  "plan-lint",
  "revision-record-manifest",
  "finding-list",
  "finding-fate-record-manifest",
  "phase-handoff",
  "handoff-findings",
  "code-review-session",
  "publication",
  "agent-binding",
  "model-resolution",
  "global-file-reconciliation",
  "config-snapshot",
  "security-posture",
  "adjust-plan-session",
  "phax-config",
  "do-task",
  "do-request",
];

const encodeRoot = `${repoRoot}tests/behaviourCorpus/cases/encode/`;

const ids = formatIds();
const modules = frozenModules();
// A case captured as `next` counts for the release that cut it, as the replay reads it.
const releases = parseReleaseLedger(readFileSync(ledgerPath, "utf8"), ledgerPath);
// A refusal is read as this tree words it, as the replay reads it (`expectedAt`).
const tree: ReplayTree = { packageVersion: PACKAGE_VERSION, releases };

describe("behaviour corpus coverage", () => {
  it("reads every format id and every frozen module", () => {
    expect(ids.length).toBe(new Set(ids).size);
    expect(ids.length).toBeGreaterThan(0);
    expect(modules.length).toBe(new Set(modules).size);
    expect(modules.length).toBeGreaterThan(0);
  });

  it("walks the notation on a small schema", () => {
    const schema: JsonObject = {
      $defs: {
        Name: { type: "string" },
        Tree: { properties: { child: { $ref: "#/$defs/Tree" } } },
      },
      properties: {
        name: { $ref: "#/$defs/Name" },
        list: { type: "array", items: { properties: { id: { type: "string" } } } },
        byKey: { type: "object", additionalProperties: { properties: { n: { type: "number" } } } },
        either: { anyOf: [{ properties: { a: { type: "string" } } }, { properties: { b: {} } }] },
        tree: { $ref: "#/$defs/Tree" },
      },
    };
    expect(schemaPaths(schema)).toEqual([
      "byKey",
      "byKey.*",
      "byKey.*.n",
      "either",
      "either.a",
      "either.b",
      "list",
      "list[]",
      "list[].id",
      "name",
      "tree",
      "tree.child",
    ]);
    // A key counts for its own path and for the `*` path of the record it sits in.
    const set = documentPaths({ list: [{ id: "x" }], byKey: { k: { n: 1 } }, either: { a: "y" } });
    for (const path of [
      "byKey",
      "byKey.*",
      "byKey.*.n",
      "either.a",
      "list",
      "list[]",
      "list[].id",
    ]) {
      expect(set.has(path), path).toBe(true);
    }
    expect(set.has("either.b")).toBe(false);
    expect(documentPaths({ list: [] }).has("list[]")).toBe(false);
  });

  for (const id of ids) {
    describe(id, () => {
      const file = readFormatFile(id);

      it("has a case file naming its format", () => {
        expect(file?.format).toBe(id);
      });

      it("sets every property path of its latest released JSON Schema", () => {
        if (file === undefined) throw new Error(`no case file for ${id}`);
        const release = latestRelease(id);
        const set = new Set<string>();
        for (const c of file.current) {
          if (c.expected?.ok === true && shapeAt(c.expected.shape, c.input, releases) === release) {
            for (const path of documentPaths(c.input)) set.add(path);
          }
        }
        const unset = schemaPaths(readSnapshot(id, release)).filter((path) => !set.has(path));
        expect(unset, `${id} ${release}: paths no accepted current case sets`).toEqual([]);
      });

      it("has a refused current case", () => {
        if (file === undefined) throw new Error(`no case file for ${id}`);
        expect(file.current.some((c) => c.expected?.ok === false)).toBe(true);
      });

      it("lists exactly the shapes of its frozen modules", () => {
        if (file === undefined) throw new Error(`no case file for ${id}`);
        const expected = modules
          .filter((module) => module.startsWith(`${id}/`))
          .map((module) => module.slice(id.length + 1))
          .toSorted();
        expect(Object.keys(file.shapes).toSorted()).toEqual(expected);
      });
    });
  }

  for (const module of modules) {
    it(`${module} has an accepted and a refused case`, () => {
      const slash = module.indexOf("/");
      const file = readFormatFile(module.slice(0, slash));
      const cases = file?.shapes[module.slice(slash + 1)] ?? [];
      expect(cases.some((c) => c.expected?.ok === true)).toBe(true);
      expect(cases.some((c) => c.expected?.ok === false)).toBe(true);
    });
  }

  it("reads a current document without $schema as each format's reading names", () => {
    expect(UNSTAMPED_CURRENT_READS_AS_PRE_SCHEMA.filter((id) => !ids.includes(id))).toEqual([]);
    const refusal: Expected = { ok: false, refusal: "version: x older than y" };
    const preSchema: Expected = { ok: true, value: {}, shape: "pre-schema" };
    const current: Expected = { ok: true, value: {}, shape: "next" };
    expect(readsUnstampedAs("refused", refusal, {})).toBe(true);
    expect(readsUnstampedAs("refused", preSchema, {})).toBe(false);
    expect(readsUnstampedAs("pre-schema", preSchema, {})).toBe(true);
    expect(readsUnstampedAs("pre-schema", refusal, {})).toBe(false);
    expect(readsUnstampedAs("pre-schema", current, {})).toBe(false);
    expect(readsUnstampedAs("pre-schema", null, {})).toBe(false);
  });

  // The `$schema required` constraint is guarded by a case that holds the current document
  // without `$schema`, read as its format's reading names (`unstampedReading`): refused, or
  // read as `pre-schema`; never read as the current shape. Every other constraint is guarded
  // by a refused case.
  for (const id of ids) {
    it(`${id} has a refused current case per constraint of its latest snapshot`, () => {
      const file = readFormatFile(id);
      if (file === undefined) throw new Error(`no case file for ${id}`);
      const release = latestRelease(id);
      const refused = refusedNames(file.current);
      const missing = constraintPaths(readSnapshot(id, release))
        .map(constraintCaseName)
        .filter((name) => (name === SCHEMA_REQUIRED_CASE ? false : !refused.has(name)));
      expect(missing, `${id} ${release}: constraints without a refused current case`).toEqual([]);
    });

    it(`${id} reads its current document without $schema as ${unstampedReading(id)}`, () => {
      const file = readFormatFile(id);
      if (file === undefined) throw new Error(`no case file for ${id}`);
      const release = latestRelease(id);
      const required = constraintPaths(readSnapshot(id, release))
        .map(constraintCaseName)
        .includes(SCHEMA_REQUIRED_CASE);
      const cases = file.current.filter((c) => c.name === SCHEMA_REQUIRED_CASE);
      if (!required) {
        expect(cases, `${id} ${release}: no $schema constraint, so no such case`).toEqual([]);
        return;
      }
      expect(cases.length, `${id}: one "${SCHEMA_REQUIRED_CASE}" case`).toBe(1);
      for (const c of cases) {
        expect(readsUnstampedAs(unstampedReading(id), c.expected, c.input), c.name).toBe(true);
        if (isRecord(c.input)) expect(Object.hasOwn(c.input, "$schema"), c.name).toBe(false);
      }
    });
  }

  for (const module of modules) {
    it(`${module} has a refused case per constraint of its snapshot`, () => {
      const slash = module.indexOf("/");
      const id = module.slice(0, slash);
      const shape = module.slice(slash + 1);
      const snapshotPath = `${snapshotsRoot}${id}/${shape}.schema.json`;
      if (!existsSync(snapshotPath)) throw new Error(`${module}: no snapshot at ${snapshotPath}`);
      const parsed: unknown = JSON.parse(readFileSync(snapshotPath, "utf8"));
      if (!isRecord(parsed)) throw new Error(`${module}: snapshot is not an object`);
      const file = readFormatFile(id);
      const refused = refusedNames(file?.shapes[shape] ?? []);
      const missing = constraintPaths(parsed)
        .map(constraintCaseName)
        .filter((name) => !refused.has(name));
      expect(missing, `${module}: constraints without a refused case`).toEqual([]);
    });
  }

  // A constraint case guards its constraint only when that constraint is what refuses it: a
  // case refused at another path would replay the same line with the constraint loosened.
  // Four readings stand in for the path: a document with no `$schema` is refused by its
  // pre-schema decoder, in the wording of its own format's first `$schema` release
  // (`olderThanFirstRelease`); a plan's test line is named by its phase and line
  // (`phase-01 test line 1 loop: …`); phax.json's brief push by its own line
  // (`brief.push must be …`); and a partial's `files` or `diff` at the partial, whose
  // at-least-one rule refuses both keys dropped.
  for (const id of ids) {
    it(`${id} refuses each constraint case at the path it names`, () => {
      const file = readFormatFile(id);
      if (file === undefined) throw new Error(`no case file for ${id}`);
      const elsewhere = [file.current, ...Object.values(file.shapes)]
        .flat()
        .filter((c) => c.name.startsWith("constraint ") && c.expected?.ok === false)
        .filter((c) => {
          if (c.expected?.ok !== false) return false;
          const expected = expectedAt(c.expected, tree, c.input);
          return !expected.ok && !refusedAtItsPath(id, c.name, expected.refusal);
        })
        .map((c) => c.name);
      expect(elsewhere, `${id}: constraint cases refused at another path`).toEqual([]);
    });
  }

  for (const id of WRITTEN_FORMATS) {
    it(`${id} has encode cases that set every property path of its latest snapshot`, () => {
      expect(ids, `${id} is not a format id`).toContain(id);
      const path = `${encodeRoot}${id}.json`;
      if (!existsSync(path)) throw new Error(`no encode case file for ${id}`);
      const file = parseCorpusFile(readFileSync(path, "utf8"), path);
      if (!("subject" in file)) throw new Error(`${path}: not a subject case file`);
      expect(file.subject).toBe(`encode/${id}`);
      expect(file.cases.length).toBeGreaterThan(0);
      const set = new Set<string>();
      for (const c of file.cases) {
        expect(c.expected?.ok, `${c.name}: encoded value must be accepted`).toBe(true);
        if (c.expected?.ok === true) {
          for (const p of documentPaths(c.expected.value)) set.add(p);
        }
      }
      const release = latestRelease(id);
      const unset = schemaPaths(readSnapshot(id, release)).filter((p) => !set.has(p));
      expect(unset, `${id} ${release}: paths no encoded case sets`).toEqual([]);
    });
  }
});

// What the behaviour corpus must cover before the Effect 4 migration may rely on it:
// every persisted format has a case file; the accepted documents of its current shape
// together set every property path of its latest released JSON Schema, and of its `next`
// snapshot once it has moved (the later equivalence check compares Effect 4's generated
// schema with these snapshots, and a field no accepted document sets would be compared
// with nothing); every format has a refused current case; every frozen decoder has an
// accepted and a refused case.
// Effect-free: it imports nothing from `effect`, directly or through the corpus,
// so it reads the format ids from the source of `schemaUrl.ts` rather than importing them.
// The path notation is documented in `tests/behaviourCorpus/coverage.ts`.
///<reference types="vite/client" />
import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PACKAGE_VERSION } from "../../../packages/schemas/src/generated/index.js";
import {
  checkedSnapshots,
  constraintCaseName,
  constraintPaths,
  documentPaths,
  compareReleases,
  asRecord,
  SCHEMA_REQUIRED_CASE,
  schemaPaths,
  uncoveredConstraints,
  uncoveredConstraintsMessage,
  unsetEncodedPathsMessage,
  unsetPaths,
  unsetPathsMessage,
  type JsonObject,
} from "../../behaviourCorpus/coverage.js";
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

// Every file this test reads enters its module graph as raw text (`?raw` loads it without
// running it), so `vitest --changed` selects this test when only one of them changes.
const snapshotFiles = import.meta.glob("../../../packages/schemas/snapshots/*/*.schema.json", {
  query: "?raw",
  import: "default",
  eager: true,
});
const formatFiles = import.meta.glob("../../behaviourCorpus/cases/formats/*.json", {
  query: "?raw",
  import: "default",
  eager: true,
});
const encodeFiles = import.meta.glob("../../behaviourCorpus/cases/encode/*.json", {
  query: "?raw",
  import: "default",
  eager: true,
});
const ledgerFiles = import.meta.glob("../../../packages/schemas/releases.json", {
  query: "?raw",
  import: "default",
  eager: true,
});
const lockFiles = import.meta.glob("../../../packages/schemas/history.lock.json", {
  query: "?raw",
  import: "default",
  eager: true,
});
const schemaUrlFiles = import.meta.glob("../../../src/schemas/schemaUrl.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});

// The `../../behaviourCorpus/...` keys are relative to tests/unit/behaviourCorpus, so they
// resolve under `tests/`; the others climb to the repository root.
function repoPathOf(key: string): string {
  if (key.startsWith("../../behaviourCorpus/")) return key.replace("../../", "tests/");
  return key.replace(/^(\.\.\/){3}/, "");
}

/** A glob map re-keyed by repo-relative path. */
function byPath(files: Record<string, string>): Map<string, string> {
  return new Map(Object.entries(files).map(([key, text]) => [repoPathOf(key), text]));
}

const snapshotTexts = byPath(snapshotFiles);
const formatTexts = byPath(formatFiles);
const encodeTexts = byPath(encodeFiles);
const ledgerText = [...byPath(ledgerFiles).values()][0] ?? "";
const lockText = [...byPath(lockFiles).values()][0] ?? "";
const schemaUrlText = [...byPath(schemaUrlFiles).values()][0] ?? "";

const snapshotsDir = "packages/schemas/snapshots/";
const formatsDir = "tests/behaviourCorpus/cases/formats/";
const encodeDir = "tests/behaviourCorpus/cases/encode/";

/** The stems of a format's snapshot files (`0.48.0`, `pre-schema`, `next`, …). */
function snapshotStems(id: string): string[] {
  const prefix = `${snapshotsDir}${id}/`;
  return [...snapshotTexts.keys()]
    .filter((path) => path.startsWith(prefix))
    .map((path) => path.slice(prefix.length).replace(/\.schema\.json$/, ""));
}

/** The ids of `FORMAT_IDS`, read from its source: this file imports no Effect module. */
function formatIds(): string[] {
  const list = /export const FORMAT_IDS = \[([^\]]*)\] as const;/.exec(schemaUrlText)?.[1];
  if (list === undefined) throw new Error("schemaUrl.ts: FORMAT_IDS list not found");
  return [...list.matchAll(/"([a-z0-9-]+)"/g)].map((match) => match[1] ?? "");
}

/** The frozen modules of packages/schemas/history.lock.json, as `<format-id>/<shape>`. */
function frozenModules(): string[] {
  const lock = asRecord(JSON.parse(lockText));
  if (lock === undefined) throw new Error("history.lock.json: not an object");
  return Object.keys(lock).map((path) => {
    const match = /^src\/schemas\/history\/([a-z0-9-]+)\/([^/]+)\.ts$/.exec(path);
    if (match === null) throw new Error(`history.lock.json: unexpected path ${path}`);
    return `${match[1] ?? ""}/${match[2] ?? ""}`;
  });
}

/**
 * The snapshots a format is held to: its highest release, plus `next` once it has moved.
 * A format born in the release being developed has only its `next` snapshot until the
 * release is cut, and `next` is its latest.
 */
function snapshotsOf(id: string): ReadonlyArray<string> {
  return checkedSnapshots(snapshotStems(id));
}

/** The latest snapshot a format has: its highest release, or `next` when it has none. */
function latestRelease(id: string): string {
  const [latest] = snapshotsOf(id);
  if (latest === undefined) throw new Error(`no snapshot for ${id}`);
  return latest;
}

function readSnapshot(id: string, release: string): JsonObject {
  const text = snapshotTexts.get(`${snapshotsDir}${id}/${release}.schema.json`);
  if (text === undefined) throw new Error(`${id} ${release}: no snapshot`);
  const parsed = asRecord(JSON.parse(text));
  if (parsed === undefined) throw new Error(`${id} ${release}: snapshot is not an object`);
  return parsed;
}

function readFormatFile(id: string): FormatCaseFile | undefined {
  const path = `${formatsDir}${id}.json`;
  const text = formatTexts.get(path);
  if (text === undefined) return undefined;
  const file: CorpusFile = parseCorpusFile(text, path);
  return "format" in file ? file : undefined;
}

/** The lowest release a format has a snapshot for, or undefined when it has none. */
function firstRelease(id: string): string | undefined {
  return snapshotStems(id)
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
  // at-least-one rule refuses the partial itself. A finish likewise sets complianceReview,
  // codeReview or publish: its case for any of them drops all three, and the rule refuses the
  // finish itself.
  const atLeastOne =
    keyword === "required"
      ? (/^(.*\.partial)\.(?:files|diff)$/.exec(path)?.[1] ??
        /^(finishes\.\*)\.(?:complianceReview|codeReview|publish)$/.exec(path)?.[1])
      : undefined;
  let pattern = "";
  for (const segment of (atLeastOne ?? path).match(/[^.[\]]+|\[\]/g) ?? []) {
    if (segment === "[]") pattern += String.raw`(?:\.\d+|\[\d+\])`;
    else if (segment === "*") pattern += String.raw`\.[^:\s[]+`;
    else pattern += (pattern === "" ? "" : String.raw`\.`) + segment.replace(/[$]/g, "\\$&");
  }
  return new RegExp(String.raw`(?:^|\n)\s*${pattern}(?:\.\d+|\[\d+\])?:`).test(refusal);
}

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

/** Names of the cases that phax refuses. */
function refusedNames(cases: ReadonlyArray<{ name: string; expected: unknown }>): Set<string> {
  const names = new Set<string>();
  for (const c of cases) {
    if (asRecord(c.expected)?.["ok"] === false) names.add(c.name);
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
 * - plan-audit-request: written on the plan auditor's stdin with `withSchemaUrl`, no Schema encoder.
 * - plan-audit-report: the plan auditor's answer, read only.
 * - message-line: written on a command's stderr by the command library, no Schema encoder.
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

const ids = formatIds();
const modules = frozenModules();
// A case captured as `next` counts for the release that cut it, as the replay reads it.
const releases = parseReleaseLedger(ledgerText, "packages/schemas/releases.json");
// A refusal is read as this tree words it, as the replay reads it (`expectedAt`).
const tree: ReplayTree = { packageVersion: PACKAGE_VERSION, releases };

/**
 * The title of a per-snapshot check. The latest released snapshot, or `next` on a format
 * that has nothing else, keeps its "latest" wording; the `next` of a moved format says "next".
 */
function isLatest(id: string, snapshot: string): boolean {
  return latestRelease(id) === snapshot;
}

describe("behaviour corpus coverage", () => {
  it("reads every format id and every frozen module", () => {
    expect(ids.length).toBe(new Set(ids).size);
    expect(ids.length).toBeGreaterThan(0);
    expect(modules.length).toBe(new Set(modules).size);
    expect(modules.length).toBeGreaterThan(0);
  });

  it("reads every snapshot and case file through its module graph", () => {
    const listing = (dir: string, suffix: string, nested: boolean): string[] =>
      nested
        ? readdirSync(dir).flatMap((sub) =>
            readdirSync(`${dir}${sub}`)
              .filter((name) => name.endsWith(suffix))
              .map((name) => `${dir}${sub}/${name}`),
          )
        : readdirSync(dir)
            .filter((name) => name.endsWith(suffix))
            .map((name) => `${dir}${name}`);
    expect([...snapshotTexts.keys()].toSorted()).toEqual(
      listing(snapshotsDir, ".schema.json", true).toSorted(),
    );
    expect([...formatTexts.keys()].toSorted()).toEqual(
      listing(formatsDir, ".json", false).toSorted(),
    );
    expect([...encodeTexts.keys()].toSorted()).toEqual(
      listing(encodeDir, ".json", false).toSorted(),
    );
    expect(ledgerText).not.toBe("");
    expect(lockText).not.toBe("");
    expect(schemaUrlText).not.toBe("");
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

      for (const snapshot of snapshotsOf(id)) {
        const title = isLatest(id, snapshot)
          ? "sets every property path of its latest released JSON Schema"
          : "sets every property path of its next JSON Schema";
        it(title, () => {
          if (file === undefined) throw new Error(`no case file for ${id}`);
          const documents = file.current
            .filter(
              (c) =>
                c.expected?.ok === true &&
                shapeAt(c.expected.shape, c.input, releases) === snapshot,
            )
            .map((c) => c.input);
          expect(
            unsetPaths(readSnapshot(id, snapshot), documents),
            unsetPathsMessage(id, snapshot),
          ).toEqual([]);
        });
      }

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
    for (const snapshot of snapshotsOf(id)) {
      const title = isLatest(id, snapshot)
        ? `${id} has a refused current case per constraint of its latest snapshot`
        : `${id} has a refused current case per constraint of its next snapshot`;
      it(title, () => {
        const file = readFormatFile(id);
        if (file === undefined) throw new Error(`no case file for ${id}`);
        const missing = uncoveredConstraints(
          readSnapshot(id, snapshot),
          refusedNames(file.current),
        );
        expect(missing, uncoveredConstraintsMessage(id, snapshot)).toEqual([]);
      });
    }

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
        const input = asRecord(c.input);
        if (input !== undefined) expect(Object.hasOwn(input, "$schema"), c.name).toBe(false);
      }
    });
  }

  for (const module of modules) {
    it(`${module} has a refused case per constraint of its snapshot`, () => {
      const slash = module.indexOf("/");
      const id = module.slice(0, slash);
      const shape = module.slice(slash + 1);
      const snapshotPath = `${snapshotsDir}${id}/${shape}.schema.json`;
      const text = snapshotTexts.get(snapshotPath);
      if (text === undefined) throw new Error(`${module}: no snapshot at ${snapshotPath}`);
      const parsed = asRecord(JSON.parse(text));
      if (parsed === undefined) throw new Error(`${module}: snapshot is not an object`);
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
    for (const snapshot of snapshotsOf(id)) {
      const title = isLatest(id, snapshot)
        ? `${id} has encode cases that set every property path of its latest snapshot`
        : `${id} has encode cases that set every property path of its next snapshot`;
      it(title, () => {
        expect(ids, `${id} is not a format id`).toContain(id);
        const path = `${encodeDir}${id}.json`;
        const text = encodeTexts.get(path);
        if (text === undefined) throw new Error(`no encode case file for ${id}`);
        const file = parseCorpusFile(text, path);
        if (!("subject" in file)) throw new Error(`${path}: not a subject case file`);
        expect(file.subject).toBe(`encode/${id}`);
        expect(file.cases.length).toBeGreaterThan(0);
        const values: unknown[] = [];
        for (const c of file.cases) {
          expect(c.expected?.ok, `${c.name}: encoded value must be accepted`).toBe(true);
          if (c.expected?.ok === true) values.push(c.expected.value);
        }
        // A path the released snapshot has and `next` dropped is one phax no longer writes
        // (a source's `fingerprint` once it became a `sha256`), so no encoded value can set
        // it: only the paths `next` keeps are held to the released snapshot.
        const moved = snapshotsOf(id).includes("next") && snapshot !== "next";
        const kept = moved ? new Set(schemaPaths(readSnapshot(id, "next"))) : undefined;
        expect(
          unsetPaths(readSnapshot(id, snapshot), values).filter(
            (unset) => kept === undefined || kept.has(unset),
          ),
          unsetEncodedPathsMessage(id, snapshot),
        ).toEqual([]);
      });
    }
  }
});

// The pure projection of a fix run's target (src/domain/fixRun/fixTask.ts): its subject, short
// name, start line and default files, by table, and its intent carrying each recorded field.
import { describe, expect, it } from "vitest";
import {
  fixShortName,
  fixStartLine,
  fixTaskDocument,
  type FixTaskTarget,
} from "../../../src/domain/fixRun/fixTask.js";
import type { DoTaskFile } from "../../../src/schemas/doTask.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";

const F2 = {
  id: "F2",
  file: "src/gate/retry.ts",
  line: 12,
  severity: "bug",
  message: "The retry count is read too early.\nIt is always `0`.",
  escape: "wrong-oracle",
  criterion: "ac-retry-count",
  suggestion: "Parse `--retries` first.",
} as const;

const F5 = {
  id: "F5",
  file: "src/gate/loop.ts",
  line: null,
  severity: "concern",
  message: "The loop swallows the error.",
  escape: "omission",
  criterion: null,
  suggestion: "Surface it.",
} as const;

/** F7 is about the same file as F2. */
const F7 = { ...F5, id: "F7", file: "src/gate/retry.ts", line: 40 } as const;

const target = (overrides: Partial<FixTaskTarget> = {}): FixTaskTarget => ({
  reviewed: { qualifiedName: "acme.gate-retry", shortName: "gate-retry", runId: "gate-retry-1" },
  root: { qualifiedName: "acme.gate-retry", shortName: "gate-retry", runId: "gate-retry-1" },
  findings: [F2, F5],
  finalBranch: "phax/gate-retry--phase-02",
  pullRequest: "https://github.com/acme/app/pull/42",
  gateProfile: "standard",
  ...overrides,
});

const noCall = {
  task: null,
  files: null,
  presentAtStart: new Set<string>(),
  gate: null,
  model: null,
  effort: null,
} as const;

/** The target with `ids` (each F5's fields under its id) and the root `root`. */
const withIds = (ids: ReadonlyArray<string>, root: string): FixTaskTarget =>
  target({
    findings: ids.map((id) => ({ ...F5, id })),
    root: { qualifiedName: `acme.${root}`, shortName: root, runId: `${root}-1` },
  });

describe("the fix subject", () => {
  it.each([
    [["F2"], "gate-retry", "fix(review): F2 of gate-retry"],
    [["F5", "F2"], "gate-retry", "fix(review): F5, F2 of gate-retry"],
    [["F2", "F5", "F9"], "export", "fix(review): F2, F5, F9 of export"],
  ] as const)("%j of %s is %s", (ids, root, subject) => {
    expect(fixTaskDocument(withIds(ids, root), noCall).commit.subject).toBe(subject);
  });
});

describe("fixShortName", () => {
  // 62 characters: `fix-` and it is past 64.
  const long = `run-${"x".repeat(58)}`;
  it.each([
    ["gate-retry", ["F2", "F5"], "fix-gate-retry-f2-f5"],
    ["gate-retry", ["F12"], "fix-gate-retry-f12"],
    // Past 64 characters, the ids are dropped, then the root's short name.
    [`run-${"x".repeat(50)}`, ["F2", "F5", "F10"], `fix-run-${"x".repeat(50)}`],
    [long, ["F2"], "fix"],
  ] as const)("%s and %j give %s", (root, ids, name) => {
    expect(fixShortName(root, ids)).toBe(name);
  });
});

describe("fixStartLine", () => {
  it.each([
    [
      target(),
      "fixes F2, F5 of acme.gate-retry · lands on phax/gate-retry--phase-02 · updates https://github.com/acme/app/pull/42 · opens no pull request",
    ],
    [
      target({ pullRequest: null, findings: [F5] }),
      "fixes F5 of acme.gate-retry · lands on phax/gate-retry--phase-02 · updates no pull request · opens no pull request",
    ],
    [
      target({
        reviewed: {
          qualifiedName: "acme.fix-gate-retry-f2",
          shortName: "fix-gate-retry-f2",
          runId: "fix-1",
        },
        findings: [F2],
      }),
      "fixes F2 of acme.fix-gate-retry-f2 · lands on phax/gate-retry--phase-02 · updates https://github.com/acme/app/pull/42 · opens no pull request",
    ],
  ])("%#: %s", (given, line) => {
    expect(fixStartLine(given, "pull-request")).toBe(line);
  });

  // F9 of fix-runs-that-land
  it.each([
    ["pull-request", "updates https://github.com/acme/app/pull/42"],
    ["push", "updates https://github.com/acme/app/pull/42"],
    ["none", "updates no pull request (publishes nothing)"],
  ] as const)("under the publication level %s, it says %s", (level, updates) => {
    expect(fixStartLine(target(), level).split(" · ")).toEqual([
      "fixes F2, F5 of acme.gate-retry",
      "lands on phax/gate-retry--phase-02",
      updates,
      "opens no pull request",
    ]);
  });
});

/** The intent of a fix with no `--task`. */
const fixIntent = (given: FixTaskTarget): string => fixTaskDocument(given, noCall).intent;

describe("the fix intent", () => {
  it("names the findings and the reviewed run, and holds each recorded field verbatim on its own line", () => {
    const intent = fixIntent(target());
    expect(intent.split("\n")[0]).toContain("F2, F5 of the run acme.gate-retry");
    for (const finding of [F2, F5]) {
      expect(intent).toContain(`id: ${finding.id}`);
      expect(intent).toContain(`severity: ${finding.severity}`);
      expect(intent).toContain(`message: ${finding.message}`);
      expect(intent).toContain(`escape: ${finding.escape}`);
      expect(intent).toContain(`suggestion: ${finding.suggestion}`);
    }
    expect(intent).toContain("location: src/gate/retry.ts:12");
    expect(intent).toContain("criterion: ac-retry-count");
    expect(intent).toContain("location: src/gate/loop.ts\n");
    expect(intent).toContain("criterion: none");
  });
});

describe("fixTaskDocument", () => {
  const task = (overrides: Partial<DoTaskFile> = {}): DoTaskFile => ({
    $schema: currentSchemaUrl("do-task"),
    title: "A task",
    intent: "Also rename the flag.",
    gateProfile: "docs",
    model: "claude-sonnet-5-5",
    effort: "low",
    plannedFilesToCreate: ["src/gate/flag.ts"],
    plannedFilesToEdit: ["docs/gate.md", "src/gate/retry.ts"],
    optionalFilesToEdit: ["README.md"],
    commit: { subject: "fix(gate): the retry count", body: "Fixes it." },
    ...overrides,
  });

  it.each([
    {
      name: "the findings' files alone, deduplicated in order",
      target: target({ findings: [F2, F5, F7] }),
      call: noCall,
      files: { create: [], edit: ["src/gate/retry.ts", "src/gate/loop.ts"], optional: [] },
    },
    {
      name: "--files, split by the start tip",
      target: target(),
      call: {
        ...noCall,
        files: ["docs/gate.md", "src/gate/new.ts", "src/gate/loop.ts"],
        presentAtStart: new Set(["docs/gate.md", "src/gate/loop.ts"]),
      },
      files: {
        create: ["src/gate/new.ts"],
        edit: ["src/gate/retry.ts", "src/gate/loop.ts", "docs/gate.md"],
        optional: [],
      },
    },
    {
      name: "the --task document's lists",
      target: target(),
      call: { ...noCall, task: task() },
      files: {
        create: ["src/gate/flag.ts"],
        edit: ["src/gate/retry.ts", "src/gate/loop.ts", "docs/gate.md"],
        optional: ["README.md"],
      },
    },
  ])("plans $name", ({ target: given, call, files }) => {
    const document = fixTaskDocument(given, call);
    expect({
      create: document.plannedFilesToCreate,
      edit: document.plannedFilesToEdit,
      optional: document.optionalFilesToEdit,
    }).toEqual(files);
  });

  it("defaults to the target's gate profile, no model or effort and the fix subject", () => {
    const document = fixTaskDocument(target(), noCall);
    expect(document.title).toBe("Fix F2, F5 of gate-retry");
    expect(document.gateProfile).toBe("standard");
    expect([document.model, document.effort]).toEqual([null, null]);
    expect(document.commit.subject).toBe("fix(review): F2, F5 of gate-retry");
    expect(document.commit.body).toContain("F2, F5 of the run acme.gate-retry");
  });

  it("takes the flags over the target", () => {
    const document = fixTaskDocument(target(), {
      ...noCall,
      gate: "docs",
      model: "claude-opus-5-5",
      effort: "high",
    });
    expect([document.gateProfile, document.model, document.effort]).toEqual([
      "docs",
      "claude-opus-5-5",
      "high",
    ]);
  });

  it("adds the --task document's intent after the findings and takes its commit, profile and assignment", () => {
    const document = fixTaskDocument(target(), { ...noCall, task: task() });
    expect(document.intent).toBe(`${fixIntent(target())}\n\nAlso rename the flag.`);
    expect(document.title).toBe("Fix F2, F5 of gate-retry");
    expect(document.commit).toEqual({ subject: "fix(gate): the retry count", body: "Fixes it." });
    expect([document.gateProfile, document.model, document.effort]).toEqual([
      "docs",
      "claude-sonnet-5-5",
      "low",
    ]);
  });
});

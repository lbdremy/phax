// Acceptance tests of the `phax handoff` commands (spec §5.11–§5.25, §5.32), frozen before their
// code: what justify, add, check and deviations must do in a phase worktree, and outside one.
// Each test runs the commands through phaxProgram's runner from the fixture's phase worktree (or
// its main checkout), and asserts the exit code first, then the lines that must name a path and
// its kind (or a field), then the draft's bytes. The wording of a line is free; the path, the
// kind and the field it names are not. Every test is marked as expected to fail until the
// commands are implemented.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  draftOf,
  type HandoffCall,
  makePhaseWorktree,
  type PhaseWorktree,
  reconciliationOf,
} from "../fixtures/handoff/phaseWorktree.js";

const A_CSV = "tests/fixtures/invoices/a.csv";
const B_CSV = "tests/fixtures/invoices/b.csv";
const RENAMED = "src/app/csv.ts";
const RENAMED_FROM = "src/legacy/csv.ts";
const DELETED = "src/legacy/format.ts";
const EXPORT_DOC = "docs/export.md";
const PLANNED = "src/app/extra.ts";

const OUTSIDE_SENTENCE = "works on a phase worktree's handoff draft and reconciliation";

/** The four sections, filled. */
const SECTIONS = {
  delivered: ["src/app/exportInvoices.ts: the CSV export use case"],
  decisions: [{ decision: "Amounts in minor units", why: "the ledger stores cents" }],
  locations: [{ path: "src/app/exportInvoices.ts", names: ["exportInvoices", "ExportError"] }],
  mustKnow: ["An export reads at most 10 000 invoices per call"],
};

/** Two justifications covering the example's five deviations once each. */
const COVERING = [
  { paths: [A_CSV, B_CSV], why: "fixtures the plan named by folder" },
  {
    paths: [RENAMED, DELETED, EXPORT_DOC],
    why: "the legacy module moved into src/app, and the export page waits for the release notes",
  },
];

const worlds: PhaseWorktree[] = [];

/** A phase worktree for this test, removed after it. */
function phase(...args: Parameters<typeof makePhaseWorktree>): PhaseWorktree {
  const world = makePhaseWorktree(...args);
  worlds.push(world);
  return world;
}

afterEach(() => {
  for (const world of worlds.splice(0)) world.remove();
});

/** The draft phax writes for `world`, with the sections filled and `justifications`. */
function filled(
  world: PhaseWorktree,
  justifications: ReadonlyArray<{ readonly paths: ReadonlyArray<string>; readonly why: string }>,
) {
  return {
    ...draftOf(world.reconciliation),
    ...SECTIONS,
    deviationJustifications: justifications,
  };
}

/** The draft on disk, as a JSON object. */
function draftOfDisk(world: PhaseWorktree): Readonly<Record<string, unknown>> {
  const value: unknown = JSON.parse(world.draftBytes().toString("utf8"));
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`the draft is not a JSON object: ${JSON.stringify(value)}`);
  }
  return Object.fromEntries(Object.entries(value));
}

const shown = (result: HandoffCall): string =>
  `exit ${result.code}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`;

const nonEmptyLines = (text: string): ReadonlyArray<string> =>
  text.split("\n").filter((line) => line.trim() !== "");

/** Each entry of `wanted` (the strings a line must all hold) matched by a line of its own. */
function expectLinesNaming(
  text: string,
  wanted: ReadonlyArray<ReadonlyArray<string>>,
  context = text,
): void {
  const lines = nonEmptyLines(text);
  const candidates = wanted.map((needles) =>
    lines.flatMap((line, index) =>
      needles.every((needle) => line.includes(needle)) ? [index] : [],
    ),
  );
  const assign = (at: number, used: ReadonlySet<number>): boolean =>
    at === wanted.length ||
    (candidates[at] ?? []).some(
      (index) => !used.has(index) && assign(at + 1, new Set([...used, index])),
    );
  expect(
    assign(0, new Set()),
    `a line of its own naming each of ${JSON.stringify(wanted)}, in:\n${context}`,
  ).toBe(true);
}

/** Every file under `root` but `.git`, with its contents. */
function snapshot(root: string): Readonly<Record<string, string>> {
  const files: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      if (name === ".git") continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else files[relative(root, path)] = readFileSync(path, "utf8");
    }
  };
  walk(root);
  return files;
}

describe("phax handoff justify (acceptance)", () => {
  // ac-edit
  it.fails("adds one justification naming exactly the given paths and changes nothing outside .phax-context (ac-edit)", async () => {
    const world = phase();
    const result = await world.handoff(
      world.worktree,
      "handoff",
      "justify",
      A_CSV,
      B_CSV,
      "--why",
      "fixtures the plan named by folder",
    );
    expect(result.code, shown(result)).toBe(0);
    expect(draftOfDisk(world)).toEqual({
      ...draftOf(world.reconciliation),
      deviationJustifications: [
        { paths: [A_CSV, B_CSV], why: "fixtures the plan named by folder" },
      ],
    });
    expect(
      world.gitStatus(world.worktree).filter((line) => !line.slice(3).startsWith(".phax-context/")),
    ).toEqual([]);
  });

  // ac-justify-refused
  it.fails("refuses an already covered path and an old rename path, naming them, the draft byte-identical (ac-justify-refused)", async () => {
    const world = phase();
    world.writeDraft({
      ...draftOf(world.reconciliation),
      deviationJustifications: [{ paths: [A_CSV], why: "a fixture the plan named by folder" }],
    });
    const before = world.draftBytes();

    const covered = await world.handoff(
      world.worktree,
      "handoff",
      "justify",
      A_CSV,
      EXPORT_DOC,
      "--why",
      "kept",
    );
    expect(covered.code, shown(covered)).toBe(1);
    expectLinesNaming(`${covered.stdout}\n${covered.stderr}`, [[A_CSV]], shown(covered));
    expect(world.draftBytes().equals(before)).toBe(true);

    const oldPath = await world.handoff(
      world.worktree,
      "handoff",
      "justify",
      RENAMED_FROM,
      "--why",
      "moved",
    );
    expect(oldPath.code, shown(oldPath)).toBe(1);
    expectLinesNaming(`${oldPath.stdout}\n${oldPath.stderr}`, [[RENAMED]], shown(oldPath));
    expect(world.draftBytes().equals(before)).toBe(true);
  });
});

describe("phax handoff add (acceptance)", () => {
  // ac-add
  it.fails("appends exactly the given items to delivered, decisions and locations (ac-add)", async () => {
    const world = phase();
    for (const argv of [
      ["handoff", "add", "delivered", "the CSV export use case"],
      ["handoff", "add", "decision", "Amounts in minor units", "--why", "the ledger stores cents"],
      [
        "handoff",
        "add",
        "location",
        "src/app/exportInvoices.ts",
        "--names",
        "exportInvoices,ExportError",
      ],
    ]) {
      const result = await world.handoff(world.worktree, ...argv);
      expect(result.code, `${argv.join(" ")}\n${shown(result)}`).toBe(0);
    }
    const draft = draftOfDisk(world);
    expect(draft["delivered"]).toEqual(["the CSV export use case"]);
    expect(draft["decisions"]).toEqual([
      { decision: "Amounts in minor units", why: "the ledger stores cents" },
    ]);
    expect(draft["locations"]).toEqual([
      { path: "src/app/exportInvoices.ts", names: ["exportInvoices", "ExportError"] },
    ]);
  });
});

describe("phax handoff check (acceptance)", () => {
  // ac-unfilled
  it.fails("refuses the draft as phax writes it: delivered, and each deviation uncovered by path and kind (ac-unfilled)", async () => {
    const world = phase();
    const result = await world.handoff(world.worktree, "handoff", "check");
    expect(result.code, shown(result)).toBe(1);
    expectLinesNaming(
      result.stdout,
      [
        ["delivered"],
        [RENAMED, "renamed"],
        [DELETED, "deleted"],
        [A_CSV, "unplanned-created"],
        [B_CSV, "unplanned-created"],
        [EXPORT_DOC, "missing-edit"],
      ],
      shown(result),
    );
  });

  // ac-strict
  it.fails("refuses on stdin a document lacking mustKnow and carrying notes, with exactly those two findings (ac-strict)", async () => {
    const world = phase();
    const whole = filled(world, COVERING);
    const document = {
      $schema: whole.$schema,
      delivered: whole.delivered,
      decisions: whole.decisions,
      locations: whole.locations,
      notes: ["a key the format does not name"],
      deviations: whole.deviations,
      deviationJustifications: whole.deviationJustifications,
    };
    const result = await world.handoffWithStdin(
      world.worktree,
      `${JSON.stringify(document, null, 2)}\n`,
      "handoff",
      "check",
      "-",
    );
    expect(result.code, shown(result)).toBe(1);
    const lines = nonEmptyLines(result.stdout);
    expect(
      lines.filter((line) => line.includes("mustKnow")),
      shown(result),
    ).toHaveLength(1);
    expect(
      lines.filter((line) => line.includes("notes")),
      shown(result),
    ).toHaveLength(1);
    // The two findings, and at most the line that says the document is refused.
    expect(lines.length, shown(result)).toBeLessThanOrEqual(3);
  });

  // ac-folder-justification
  it.fails("covers nothing by a folder named in mustKnow, and accepts the same paths in one justification (ac-folder-justification)", async () => {
    const world = phase(reconciliationOf({ unplannedCreated: ["app/src/a.rs", "app/src/b.rs"] }));
    world.writeDraft({
      ...draftOf(world.reconciliation),
      delivered: ["the case sources under app/src/"],
      mustKnow: ["the case sources under app/src/ were named by folder"],
    });
    const byFolder = await world.handoff(world.worktree, "handoff", "check");
    expect(byFolder.code, shown(byFolder)).toBe(1);
    expectLinesNaming(
      byFolder.stdout,
      [
        ["app/src/a.rs", "unplanned-created"],
        ["app/src/b.rs", "unplanned-created"],
      ],
      shown(byFolder),
    );

    world.writeDraft({
      ...draftOf(world.reconciliation),
      delivered: ["the case sources under app/src/"],
      deviationJustifications: [
        {
          paths: ["app/src/a.rs", "app/src/b.rs"],
          why: "the case sources the plan named by folder",
        },
      ],
    });
    const byPaths = await world.handoff(world.worktree, "handoff", "check");
    expect(byPaths.code, shown(byPaths)).toBe(0);
  });

  // ac-path-in-text-only
  it.fails("leaves uncovered a deviation path written only in a decision's reason (ac-path-in-text-only)", async () => {
    const world = phase();
    world.writeDraft({
      ...filled(world, [
        { paths: [A_CSV, B_CSV], why: "fixtures the plan named by folder" },
        { paths: [RENAMED, DELETED], why: "the legacy module moved into src/app" },
      ]),
      decisions: [
        {
          decision: "The export page is left for later",
          why: `${EXPORT_DOC} waits for the release notes`,
        },
      ],
    });
    const result = await world.handoff(world.worktree, "handoff", "check");
    expect(result.code, shown(result)).toBe(1);
    expectLinesNaming(result.stdout, [[EXPORT_DOC, "missing-edit"]], shown(result));
  });

  // ac-twice
  it.fails("flags a path named by two justifications, naming both (ac-twice)", async () => {
    const world = phase();
    world.writeDraft(
      filled(world, [
        { paths: [A_CSV], why: "a fixture the plan named by folder" },
        {
          paths: [B_CSV, RENAMED, DELETED, EXPORT_DOC],
          why: "the legacy module moved, and the page waits",
        },
        { paths: [A_CSV], why: "the same fixture, named again" },
      ]),
    );
    const result = await world.handoff(world.worktree, "handoff", "check");
    expect(result.code, shown(result)).toBe(1);
    expectLinesNaming(
      result.stdout,
      [[A_CSV, "deviationJustifications[0]", "deviationJustifications[2]"]],
      shown(result),
    );
  });

  // ac-unknown
  it.fails("flags an old rename path and a planned path as not deviations, and the rename as uncovered (ac-unknown)", async () => {
    const world = phase();
    world.writeDraft(
      filled(world, [
        { paths: [RENAMED_FROM, PLANNED], why: "the legacy module moved" },
        { paths: [DELETED, A_CSV, B_CSV, EXPORT_DOC], why: "the rest of the phase's changes" },
      ]),
    );
    const result = await world.handoff(world.worktree, "handoff", "check");
    expect(result.code, shown(result)).toBe(1);
    expectLinesNaming(
      result.stdout,
      [
        [RENAMED_FROM, RENAMED],
        [PLANNED, "not a deviation"],
        [RENAMED, "renamed"],
      ],
      shown(result),
    );
  });

  // ac-unplanned-delete
  it.fails("flags an unplanned deletion without a justification by its path and kind (ac-unplanned-delete)", async () => {
    const world = phase(
      reconciliationOf({ createdAsPlanned: ["src/app/kept.ts"], deletions: ["src/unused.ts"] }),
    );
    world.writeDraft({ ...draftOf(world.reconciliation), ...SECTIONS });
    const result = await world.handoff(world.worktree, "handoff", "check");
    expect(result.code, shown(result)).toBe(1);
    expectLinesNaming(result.stdout, [["src/unused.ts", "deleted"]], shown(result));
  });

  // ac-check-refuses
  it.fails("refuses an uncovered path in the draft and on stdin, naming the path and kind (ac-check-refuses)", async () => {
    const world = phase();
    const uncovered = filled(world, [
      { paths: [A_CSV, B_CSV], why: "fixtures the plan named by folder" },
      { paths: [RENAMED, DELETED], why: "the legacy module moved into src/app" },
    ]);
    world.writeDraft(uncovered);
    const ofDraft = await world.handoff(world.worktree, "handoff", "check");
    expect(ofDraft.code, shown(ofDraft)).toBe(1);
    expectLinesNaming(ofDraft.stdout, [[EXPORT_DOC, "missing-edit"]], shown(ofDraft));

    // The draft on disk now covers everything: `check -` judges the document piped in.
    world.writeDraft(filled(world, COVERING));
    const ofStdin = await world.handoffWithStdin(
      world.worktree,
      `${JSON.stringify(uncovered, null, 2)}\n`,
      "handoff",
      "check",
      "-",
    );
    expect(ofStdin.code, shown(ofStdin)).toBe(1);
    expectLinesNaming(ofStdin.stdout, [[EXPORT_DOC, "missing-edit"]], shown(ofStdin));
  });

  // ac-check-accepts
  it.fails("accepts a covering, filled draft with its deviation and justification counts (ac-check-accepts)", async () => {
    const world = phase();
    world.writeDraft(filled(world, COVERING));
    const result = await world.handoff(world.worktree, "handoff", "check");
    expect(result.code, shown(result)).toBe(0);
    expect(result.stdout, shown(result)).toContain("5 deviations");
    expect(result.stdout, shown(result)).toContain("2 justifications");
  });
});

describe("phax handoff deviations (acceptance)", () => {
  // ac-deviations
  it.fails("lists each deviation with its kind, the rename with its old path, then the paths as JSON (ac-deviations)", async () => {
    const world = phase();
    const result = await world.handoff(world.worktree, "handoff", "deviations");
    expect(result.code, shown(result)).toBe(0);
    const lines = nonEmptyLines(result.stdout);
    expectLinesNaming(
      lines.slice(0, -1).join("\n"),
      [
        ["renamed", RENAMED, RENAMED_FROM],
        ["deleted", DELETED],
        ["unplanned-created", A_CSV],
        ["unplanned-created", B_CSV],
        ["missing-edit", EXPORT_DOC],
      ],
      shown(result),
    );
    expect(JSON.parse(lines.at(-1) ?? "")).toEqual([RENAMED, DELETED, A_CSV, B_CSV, EXPORT_DOC]);
  });
});

describe("phax handoff outside a phase worktree (acceptance)", () => {
  // ac-outside
  it.fails("refuses check, justify and deviations in the main checkout with the sentence, changing nothing (ac-outside)", async () => {
    const world = phase();
    const files = snapshot(world.mainCheckout);
    const status = world.gitStatus(world.mainCheckout);
    for (const argv of [
      ["handoff", "check"],
      ["handoff", "justify", "src/a.ts", "--why", "x"],
      ["handoff", "deviations"],
    ]) {
      const result = await world.handoff(world.mainCheckout, ...argv);
      expect(result.code, `${argv.join(" ")}\n${shown(result)}`).toBe(1);
      expectLinesNaming(
        `${result.stdout}\n${result.stderr}`,
        [[OUTSIDE_SENTENCE]],
        `${argv.join(" ")}\n${shown(result)}`,
      );
    }
    expect(snapshot(world.mainCheckout)).toEqual(files);
    expect(world.gitStatus(world.mainCheckout)).toEqual(status);
  });
});

describe("phax handoff in a single-phase worktree (acceptance)", () => {
  // ac-single-phase
  it.fails("works from a worktree holding only the reconciliation and the draft (ac-single-phase)", async () => {
    const world = phase();
    expect(readdirSync(world.phaxContext).toSorted()).toEqual([
      "file-reconciliation.json",
      "handoff.json",
    ]);
    const deviations = await world.handoff(world.worktree, "handoff", "deviations");
    expect(deviations.code, shown(deviations)).toBe(0);

    world.writeDraft(filled(world, COVERING));
    const check = await world.handoff(world.worktree, "handoff", "check");
    expect(check.code, shown(check)).toBe(0);
    expect(readdirSync(world.phaxContext).toSorted()).toEqual([
      "file-reconciliation.json",
      "handoff.json",
    ]);
  });
});

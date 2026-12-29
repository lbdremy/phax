// In-phase tests of the `phax handoff` commands, beside their acceptance tests, each in its own
// temporary repository: a malformed call is refused with 64 and leaves the draft byte-identical
// (ac-call-refused); each command's `--json` answer matches the output it declares; a linked draft
// is refused unread; a file argument is read relative to the current directory; and no command
// changes a file of the worktree but .phax-context/handoff.json (ac-guard).
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { Readable } from "node:stream";
import { Ajv } from "ajv";
import { afterEach, describe, expect, it } from "vitest";
import { stepList } from "../../src/domain/nextSteps/render.js";
import { declaredSteps } from "../helpers/declaredSteps.js";
import {
  draftOf,
  type HandoffCall,
  makePhaseWorktree,
  type PhaseWorktree,
} from "../fixtures/handoff/phaseWorktree.js";

const A_CSV = "tests/fixtures/invoices/a.csv";
const B_CSV = "tests/fixtures/invoices/b.csv";
const RENAMED = "src/app/csv.ts";
const RENAMED_FROM = "src/legacy/csv.ts";
const DELETED = "src/legacy/format.ts";
const EXPORT_DOC = "docs/export.md";

const SECTIONS = {
  delivered: ["src/app/exportInvoices.ts: the CSV export use case"],
  decisions: [{ decision: "Amounts in minor units", why: "the ledger stores cents" }],
  locations: [{ path: "src/app/exportInvoices.ts", names: ["exportInvoices", "ExportError"] }],
  mustKnow: ["An export reads at most 10 000 invoices per call"],
};

const COVERING = [
  { paths: [A_CSV, B_CSV], why: "fixtures the plan named by folder" },
  { paths: [RENAMED, DELETED, EXPORT_DOC], why: "the legacy module moved into src/app" },
];

const worlds: PhaseWorktree[] = [];

/** The lines a command's text ends with in the states of `calls`. */
const stepsText = (command: string, calls: object): string =>
  `${stepList(declaredSteps(command, calls))}\n`;

function phase(): PhaseWorktree {
  const world = makePhaseWorktree();
  worlds.push(world);
  return world;
}

afterEach(() => {
  for (const world of worlds.splice(0)) world.remove();
});

/** A JSON object, as a record; anything else fails the test. */
function record(value: unknown): Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`not a JSON object: ${JSON.stringify(value)}`);
  }
  return Object.fromEntries(Object.entries(value));
}

const shown = (result: HandoffCall): string =>
  `exit ${result.code}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`;

/** Every file under `root` but `.git`, with its bytes as text. */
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

/** The files whose bytes differ between two snapshots, or that only one holds. */
function changedFiles(
  before: Readonly<Record<string, string>>,
  after: Readonly<Record<string, string>>,
): ReadonlyArray<string> {
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...names].filter((name) => before[name] !== after[name]).toSorted();
}

/** `process.stdin` replaced by a terminal while `run` runs. */
async function withTerminalStdin<T>(run: () => Promise<T>): Promise<T> {
  const original = Object.getOwnPropertyDescriptor(process, "stdin");
  const terminal = Object.assign(Readable.from([]), { isTTY: true });
  Object.defineProperty(process, "stdin", { configurable: true, get: () => terminal });
  try {
    return await run();
  } finally {
    if (original === undefined) Reflect.deleteProperty(process, "stdin");
    else Object.defineProperty(process, "stdin", original);
  }
}

describe("phax handoff: malformed calls (ac-call-refused)", () => {
  const calls: ReadonlyArray<ReadonlyArray<string>> = [
    ["handoff", "justify", EXPORT_DOC, "--why", ""],
    ["handoff", "justify", "--why", "x"],
    ["handoff", "justify", A_CSV, B_CSV, A_CSV, "--why", "fixtures"],
    ["handoff", "add", "colour", "x"],
    ["handoff", "add", "delivered", ""],
    ["handoff", "add", "decision", "Amounts in minor units"],
    ["handoff", "add", "location", "src/app/exportInvoices.ts"],
    ["handoff", "add", "location", "src/app/exportInvoices.ts", "--names", "a,,b"],
  ];
  for (const argv of calls) {
    it(`refuses \`${argv.join(" ")}\` with 64, the draft byte-identical`, async () => {
      const world = phase();
      const before = world.draftBytes();
      const result = await world.handoff(world.worktree, ...argv);
      expect(result.code, shown(result)).toBe(64);
      expect(world.draftBytes().equals(before)).toBe(true);
    });
  }

  it("refuses `check -` with a terminal on stdin with 64", async () => {
    const world = phase();
    const result = await withTerminalStdin(() =>
      world.handoff(world.worktree, "handoff", "check", "-"),
    );
    expect(result.code, shown(result)).toBe(64);
    expect(result.stderr).toContain("stdin is a terminal");
  });
});

describe("phax handoff --json: each answer matches its declared output", () => {
  /** The command's declared output, from its own `--json-schema`. */
  async function validatorOf(world: PhaseWorktree, command: string) {
    const entry = await world.handoff(world.worktree, "handoff", command, "--json-schema");
    expect(entry.code, shown(entry)).toBe(0);
    const { $schema: _dialect, ...schema } = record(record(JSON.parse(entry.stdout))["output"]);
    const validate = new Ajv({ strict: false }).compile(schema);
    expect(validate({}), "the declared output refuses an empty object").toBe(false);
    return validate;
  }

  async function answer(world: PhaseWorktree, command: string, ...argv: string[]) {
    const result = await world.handoff(world.worktree, "handoff", command, ...argv, "--json");
    const value: unknown = JSON.parse(result.stdout);
    const validate = await validatorOf(world, command);
    expect(validate(value), JSON.stringify(validate.errors)).toBe(true);
    return { code: result.code, value };
  }

  it("justify answers the justifications, the paths covered and those left", async () => {
    const world = phase();
    const { code, value } = await answer(world, "justify", A_CSV, B_CSV, "--why", "fixtures");
    expect(code).toBe(0);
    expect(value).toEqual({
      justifications: 1,
      covered: [A_CSV, B_CSV],
      remaining: [RENAMED, DELETED, EXPORT_DOC],
      next: declaredSteps("handoff justify", { remaining: [RENAMED, DELETED, EXPORT_DOC] }),
    });
  });

  it("add answers the field and the draft without $schema", async () => {
    const world = phase();
    const { code, value } = await answer(
      world,
      "add",
      "location",
      "src/app/exportInvoices.ts",
      "--names",
      "exportInvoices,ExportError",
    );
    expect(code).toBe(0);
    const { $schema: _schema, ...draft } = draftOf(world.reconciliation);
    expect(value).toEqual({
      field: "location",
      draft: {
        ...draft,
        locations: [
          { path: "src/app/exportInvoices.ts", names: ["exportInvoices", "ExportError"] },
        ],
      },
      next: declaredSteps("handoff add", { added: true }),
    });
  });

  it("check answers acceptance with its counts", async () => {
    const world = phase();
    world.writeDraft({
      ...draftOf(world.reconciliation),
      ...SECTIONS,
      deviationJustifications: COVERING,
    });
    const { code, value } = await answer(world, "check");
    expect(code).toBe(0);
    expect(value).toEqual({
      accepted: true,
      deviations: 5,
      justifications: 2,
      findings: [],
      next: [],
    });
  });

  it("check answers each finding with its kind, field and path, and exits 1", async () => {
    const world = phase();
    world.writeDraft({
      ...draftOf(world.reconciliation),
      ...SECTIONS,
      deviationJustifications: [
        { paths: [RENAMED_FROM, A_CSV, B_CSV], why: "moved" },
        { paths: [DELETED, EXPORT_DOC, A_CSV], why: "rest" },
      ],
    });
    const { code, value } = await answer(world, "check");
    expect(code).toBe(1);
    expect(value).toEqual({
      accepted: false,
      deviations: 5,
      justifications: 2,
      findings: [
        {
          kind: "uncovered",
          field: null,
          path: RENAMED,
          message: `deviation \`${RENAMED}\` (renamed from \`${RENAMED_FROM}\`) is covered by no justification`,
        },
        {
          kind: "unknown",
          field: "deviationJustifications[0].paths[0]",
          path: RENAMED_FROM,
          message: `deviationJustifications[0].paths[0]: \`${RENAMED_FROM}\` is not a deviation of this phase, because it is the old path of the rename to \`${RENAMED}\`, so name \`${RENAMED}\``,
        },
        {
          kind: "twice",
          field: "deviationJustifications[1].paths[2]",
          path: A_CSV,
          message: `deviationJustifications[1].paths[2]: \`${A_CSV}\` is also named by deviationJustifications[0].paths[1]`,
        },
      ],
      next: declaredSteps("handoff check", { uncovered: [RENAMED] }),
    });
  });

  it("check answers a decoder finding by its field, with no path", async () => {
    const world = phase();
    const { code, value } = await answer(world, "check");
    expect(code).toBe(1);
    expect(value).toEqual({
      accepted: false,
      deviations: 5,
      justifications: 0,
      findings: [
        { kind: "field", field: "delivered", path: null, message: "delivered: must not be empty" },
        ...[RENAMED, DELETED, A_CSV, B_CSV, EXPORT_DOC].map((path) =>
          expect.objectContaining({ kind: "uncovered", field: null, path }),
        ),
      ],
      next: declaredSteps("handoff check", {
        uncovered: [RENAMED, DELETED, A_CSV, B_CSV, EXPORT_DOC],
        field: "delivered",
      }),
    });
  });

  it("deviations answers each deviation, from null but for the rename, and the paths", async () => {
    const world = phase();
    const { code, value } = await answer(world, "deviations");
    expect(code).toBe(0);
    expect(value).toEqual({
      deviations: [
        { kind: "renamed", path: RENAMED, from: RENAMED_FROM },
        { kind: "deleted", path: DELETED, from: null },
        { kind: "unplanned-created", path: A_CSV, from: null },
        { kind: "unplanned-created", path: B_CSV, from: null },
        { kind: "missing-edit", path: EXPORT_DOC, from: null },
      ],
      paths: [RENAMED, DELETED, A_CSV, B_CSV, EXPORT_DOC],
      next: declaredSteps("handoff deviations", {
        uncovered: [RENAMED, DELETED, A_CSV, B_CSV, EXPORT_DOC],
      }),
    });
  });
});

describe("phax handoff: what the commands read", () => {
  it("refuses a linked draft, unread and left as it is, with 1", async () => {
    const world = phase();
    const elsewhere = join(world.phaxContext, "..", "..", "elsewhere.json");
    writeFileSync(elsewhere, `${JSON.stringify(draftOf(world.reconciliation), null, 2)}\n`);
    const draft = join(world.phaxContext, "handoff.json");
    const before = readFileSync(elsewhere);
    // The fixture's draft is replaced by a link to a file outside the worktree.
    rmSync(draft);
    symlinkSync(elsewhere, draft);

    for (const argv of [
      ["handoff", "justify", A_CSV, "--why", "x"],
      ["handoff", "add", "delivered", "x"],
    ]) {
      const result = await world.handoff(world.worktree, ...argv);
      expect(result.code, `${argv.join(" ")}\n${shown(result)}`).toBe(1);
      expect(`${result.stdout}${result.stderr}`).toContain("is a symbolic link");
    }
    const check = await world.handoff(world.worktree, "handoff", "check");
    expect(check.code, shown(check)).toBe(1);
    expect(check.stdout).toContain(".phax-context/handoff.json: is a symbolic link");
    expect(readFileSync(elsewhere).equals(before)).toBe(true);
  });

  it("refuses a phase worktree with no reconciliation, naming the file", async () => {
    const world = phase();
    rmSync(join(world.phaxContext, "file-reconciliation.json"));
    const result = await world.handoff(world.worktree, "handoff", "deviations");
    expect(result.code, shown(result)).toBe(1);
    expect(result.stderr).toContain(
      "phax handoff deviations works on a phase worktree's handoff draft and reconciliation",
    );
    expect(result.stderr).toContain(".phax-context/file-reconciliation.json is missing");
  });

  it("reads a file argument relative to the current directory", async () => {
    const world = phase();
    const sub = join(world.worktree, "notes");
    mkdirSync(sub);
    writeFileSync(
      join(sub, "other.json"),
      JSON.stringify({
        ...draftOf(world.reconciliation),
        ...SECTIONS,
        deviationJustifications: COVERING,
      }),
    );
    const result = await world.handoff(sub, "handoff", "check", "other.json");
    expect(result.code, shown(result)).toBe(0);
    expect(result.stdout).toContain("✓ handoff accepted: 5 deviations, 2 justifications");

    const missing = await world.handoff(sub, "handoff", "check", "absent.json");
    expect(missing.code, shown(missing)).toBe(1);
    expect(missing.stdout).toContain("absent.json: is missing");
  });
});

describe("phax handoff: the spec's examples, as text", () => {
  it("justify, add, check and deviations print their lines with their exit codes", async () => {
    const world = phase();
    const call = (...argv: string[]) => world.handoff(world.worktree, "handoff", ...argv);

    const justified = await call(
      "justify",
      A_CSV,
      B_CSV,
      "--why",
      "fixtures the plan named by folder",
    );
    expect([justified.code, justified.stdout]).toEqual([
      0,
      `✓ 1 justification covers 2 deviations (3 deviations still need a reason)\n${stepsText("handoff justify", { remaining: [RENAMED, DELETED, EXPORT_DOC] })}`,
    ]);

    const covered = await call("justify", A_CSV, EXPORT_DOC, "--why", "kept as planned");
    expect([covered.code, covered.stderr]).toEqual([
      1,
      [
        `✗ \`${A_CSV}\` is already covered by \`deviationJustifications[0]\``,
        "  the draft is unchanged",
        "help: `--replace` moves a path that is already covered",
        "",
      ].join("\n"),
    ]);

    const oldPath = await call("justify", RENAMED_FROM, "--why", "moved");
    expect([oldPath.code, oldPath.stderr]).toEqual([
      1,
      [
        `✗ \`${RENAMED_FROM}\` is not a deviation of this phase, because it is the old path of the rename to \`${RENAMED}\``,
        "  the draft is unchanged",
        `help: name \`${RENAMED}\``,
        "",
      ].join("\n"),
    ]);

    const emptyWhy = await call("justify", EXPORT_DOC, "--why", "");
    expect(emptyWhy.code, shown(emptyWhy)).toBe(64);
    expect(emptyWhy.stderr).toContain("--why");

    for (const argv of [
      ["add", "delivered", "src/app/exportInvoices.ts: the CSV export use case"],
      ["add", "decision", "Amounts in minor units", "--why", "the ledger stores cents"],
      ["add", "location", "src/app/exportInvoices.ts", "--names", "exportInvoices,ExportError"],
      ["add", "must-know", "An export reads at most 10 000 invoices per call"],
    ]) {
      const added = await call(...argv);
      expect([added.code, added.stdout]).toEqual([
        0,
        `✓ added to .phax-context/handoff.json\n${stepsText("handoff add", { added: true })}`,
      ]);
    }

    const refused = await call("check");
    expect([refused.code, refused.stdout]).toEqual([
      1,
      [
        "✗ handoff refused: 3 findings",
        `  deviation \`${RENAMED}\` (renamed from \`${RENAMED_FROM}\`) is covered by no justification`,
        `  deviation \`${DELETED}\` (deleted) is covered by no justification`,
        `  deviation \`${EXPORT_DOC}\` (missing-edit) is covered by no justification`,
        stepsText("handoff check", { uncovered: [RENAMED, DELETED, EXPORT_DOC] }),
      ].join("\n"),
    ]);

    const rest = await call("justify", RENAMED, DELETED, EXPORT_DOC, "--why", "the module moved");
    expect([rest.code, rest.stdout]).toEqual([
      0,
      `✓ 1 justification covers 3 deviations (0 deviations still need a reason)\n${stepsText("handoff justify", { covered: true })}`,
    ]);
    const accepted = await call("check");
    expect([accepted.code, accepted.stdout]).toEqual([
      0,
      "✓ handoff accepted: 5 deviations, 2 justifications\n",
    ]);

    const deviations = await call("deviations");
    expect([deviations.code, deviations.stdout]).toEqual([
      0,
      [
        "renamed            src/app/csv.ts  (from src/legacy/csv.ts)",
        "deleted            src/legacy/format.ts",
        "unplanned-created  tests/fixtures/invoices/a.csv",
        "unplanned-created  tests/fixtures/invoices/b.csv",
        "missing-edit       docs/export.md",
        stepsText("handoff deviations", { none: true }).trimEnd(),
        "",
        '["src/app/csv.ts", "src/legacy/format.ts", "tests/fixtures/invoices/a.csv", "tests/fixtures/invoices/b.csv", "docs/export.md"]',
        "",
      ].join("\n"),
    ]);

    const outside = await world.handoff(world.mainCheckout, "handoff", "check");
    expect([outside.code, outside.stderr]).toEqual([
      1,
      "✗ phax handoff check works on a phase worktree's handoff draft and reconciliation; run it inside the phase worktree\n",
    ]);
  });
});

describe("phax handoff: what the commands write (ac-guard)", () => {
  const calls: ReadonlyArray<{
    readonly argv: ReadonlyArray<string>;
    readonly changed: ReadonlyArray<string>;
  }> = [
    {
      argv: ["handoff", "justify", A_CSV, B_CSV, "--why", "fixtures"],
      changed: [".phax-context/handoff.json"],
    },
    {
      argv: ["handoff", "add", "must-know", "An export reads at most 10 000 invoices"],
      changed: [".phax-context/handoff.json"],
    },
    { argv: ["handoff", "check"], changed: [] },
    { argv: ["handoff", "deviations"], changed: [] },
  ];
  for (const { argv, changed } of calls) {
    it(`\`${argv.join(" ")}\` changes no file but the draft`, async () => {
      const world = phase();
      const worktreeBefore = snapshot(world.worktree);
      const mainBefore = snapshot(world.mainCheckout);
      const result = await world.handoff(world.worktree, ...argv);
      expect([0, 1], shown(result)).toContain(result.code);
      expect(world.gitStatus(world.worktree)).toEqual([]);
      expect(changedFiles(worktreeBefore, snapshot(world.worktree))).toEqual(changed);
      expect(snapshot(world.mainCheckout)).toEqual(mainBefore);
    });
  }
});

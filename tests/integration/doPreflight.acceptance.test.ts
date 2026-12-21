// What `phax do` does before a run is named: acceptance tests of the spec phax-do, frozen against
// the stub of src/cli/definitions/do.ts and passed by the plan's phase-04. Each call runs through
// the runner's memory Io with fake layers (tests/fixtures/do/doRepo.ts), and each test asserts the
// exit code first, then the `do-dry-run` report of the --json answer or the refusal's lines, by
// the values they must name (the wording is indicative), then that nothing was created.
import * as Schema from "effect/Schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RunAnswer } from "../../src/cli/definitions/runOutcome.js";
import { DEFAULT_MODEL_ROUTING } from "../../src/domain/routing/defaults.js";
import { PHASE_MODEL_POLICY } from "../../src/domain/routing/phaseModelPolicy.js";
import {
  type DoCallResult,
  type DoRepo,
  GATE_PROFILES,
  makeDoRepo,
  NOTHING_CREATED,
  OPERATOR,
} from "../fixtures/do/doRepo.js";

// A temporary home for the modules that compute their ~/.phax paths.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

let repo: DoRepo;
beforeEach(() => {
  repo = makeDoRepo();
});
afterEach(() => {
  vi.restoreAllMocks();
  repo.dispose();
});

/** A call with nothing on stdin and no terminal: a script's. */
const headless = { terminal: false } as const;
/** A call with a person at the terminal. */
const attended = { terminal: true } as const;

/** The stderr lines of a call. */
const linesOf = (result: DoCallResult): ReadonlyArray<string> =>
  result.stderr.split("\n").filter((line) => line !== "");

/** Whether one stderr line holds every one of `values`. */
const aLineHolds = (result: DoCallResult, values: ReadonlyArray<string>): boolean =>
  linesOf(result).some((line) => values.every((value) => line.includes(value)));

type DoDryRunOutcome = Extract<RunAnswer["outcome"], { readonly kind: "do-dry-run" }>;

/** The `do-dry-run` report of a --json answer, decoded against the answer's contract. */
function reportOf(result: DoCallResult): DoDryRunOutcome["report"] {
  const { outcome } = Schema.decodeUnknownSync(RunAnswer)(JSON.parse(result.stdout));
  expect(outcome.kind).toBe("do-dry-run");
  if (outcome.kind !== "do-dry-run") throw new Error(`not a do dry run: ${outcome.kind}`);
  return outcome.report;
}

/** The steps of a profile as the report names them. */
const stepsOf = (profile: keyof typeof GATE_PROFILES) =>
  GATE_PROFILES[profile].steps.map((step) => ({ command: step.command, firing: step.firing }));

describe("phax do before a run is named", () => {
  // ac-task-file-and-stdin
  it("reads the same document from a file and from stdin, and refuses a terminal on stdin", async () => {
    repo.writeTask(repo.taskDocument());
    const bytes = JSON.stringify(repo.taskDocument(), null, 2);

    const fromFile = await repo.doCall(
      ["do", "--task", "task.json", "--by", "operator", "--dry-run", "--json"],
      headless,
    );
    expect(fromFile.code, fromFile.stderr).toBe(0);
    // A task on stdin leaves no file out of the clean-tree check, so task.json goes first.
    repo.removeFile("task.json");
    const fromStdin = await repo.doCall(
      ["do", "--task", "-", "--by", "operator", "--dry-run", "--json"],
      { stdin: bytes, terminal: false },
    );
    expect(fromStdin.code, fromStdin.stderr).toBe(0);

    const fileReport = reportOf(fromFile);
    const stdinReport = reportOf(fromStdin);
    expect(fileReport.input).toBe("task-file");
    expect(stdinReport.input).toBe("task-stdin");
    expect({ ...stdinReport, input: "task-file" }).toEqual(fileReport);

    const onTerminal = await repo.doCall(["do", "--task", "-", "--by", "operator"], attended);
    expect(onTerminal.code).toBe(64);
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  // The --task file is the caller's input, not a change to the repository.
  it("leaves out the untracked --task file from the clean-tree check, and nothing else", async () => {
    repo.writeTask(repo.taskDocument());
    const dryRun = ["--by", "operator", "--dry-run", "--json"];

    const alone = await repo.doCall(["do", "--task", "task.json", ...dryRun], headless);
    expect(alone.code, alone.stderr).toBe(0);

    repo.writeUntracked("notes.txt", "draft\n");
    const second = await repo.doCall(["do", "--task", "task.json", ...dryRun], headless);
    expect(second.code, second.stderr).toBe(3);
    expect(second.stderr).toContain("the working tree is not clean");
  });

  it("counts the task file as dirty when it comes on stdin or is tracked and modified", async () => {
    repo.writeTask(repo.taskDocument());
    const bytes = JSON.stringify(repo.taskDocument(), null, 2);
    const dryRun = ["--by", "operator", "--dry-run", "--json"];

    const piped = await repo.doCall(["do", "--task", "-", ...dryRun], {
      stdin: bytes,
      terminal: false,
    });
    expect(piped.code, piped.stderr).toBe(3);
    expect(piped.stderr).toContain("the working tree is not clean");

    repo.commitFile("task.json");
    repo.writeTask(repo.taskDocument({ title: "Export invoices as CSV, edited" }));
    const modified = await repo.doCall(["do", "--task", "task.json", ...dryRun], headless);
    expect(modified.code, modified.stderr).toBe(3);
    expect(modified.stderr).toContain("the working tree is not clean");
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  // ac-input-exclusive
  it("refuses --task with an intent, --files or --gate, naming both inputs", async () => {
    repo.writeTask(repo.taskDocument());
    const cases: ReadonlyArray<{ readonly extra: ReadonlyArray<string>; readonly other: string }> =
      [
        { extra: ["Fix it"], other: "intent" },
        { extra: ["--files", "README.md"], other: "--files" },
        { extra: ["--gate", "docs"], other: "--gate" },
      ];
    for (const { extra, other } of cases) {
      const result = await repo.doCall(
        ["do", "--task", "task.json", ...extra, "--by", "operator"],
        headless,
      );
      expect(result.code, other).toBe(64);
      expect(aLineHolds(result, ["--task", other]), result.stderr).toBe(true);
    }
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  // ac-gate-unknown
  it("refuses an unknown gate profile with exit 2, naming it and the defined profiles", async () => {
    const shorthand = await repo.doCall(
      ["do", "x", "--files", "README.md", "--gate", "light", "--by", "operator"],
      headless,
    );
    expect(shorthand.code, shorthand.stderr).toBe(2);
    expect(aLineHolds(shorthand, ["light", "standard", "docs"]), shorthand.stderr).toBe(true);

    repo.writeTask(repo.taskDocument({ gateProfile: "light" }));
    const document = await repo.doCall(["do", "--task", "task.json", "--by", "operator"], headless);
    expect(document.code, document.stderr).toBe(2);
    expect(aLineHolds(document, ["light", "standard", "docs"]), document.stderr).toBe(true);
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  // ac-gate-missing
  it("refuses a shorthand without --gate with exit 64, naming the defined profiles", async () => {
    const result = await repo.doCall(
      ["do", "x", "--files", "README.md", "--by", "operator"],
      headless,
    );
    expect(result.code, result.stderr).toBe(64);
    expect(aLineHolds(result, ["standard", "docs"]), result.stderr).toBe(true);
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  // ac-bound
  it("refuses a task beyond the bound with exit 11, and lets one at the bound through", async () => {
    repo.setMaxFiles(3);
    repo.writeTask(
      repo.taskDocument({
        plannedFilesToCreate: ["src/b.ts", "src/c.ts"],
        plannedFilesToEdit: ["a.ts"],
        optionalFilesToEdit: ["README.md"],
      }),
    );
    const beyond = await repo.doCall(["do", "--task", "task.json", "--by", "operator"], headless);
    expect(beyond.code, beyond.stderr).toBe(11);
    expect(aLineHolds(beyond, ["4", "3", "phax.json do.maxFiles"]), beyond.stderr).toBe(true);
    expect(aLineHolds(beyond, ["phax artifact new plan"]), beyond.stderr).toBe(true);
    expect(repo.created()).toEqual(NOTHING_CREATED);

    repo.setMaxFiles(null);
    const nine = [
      "a.ts",
      "README.md",
      "docs/export.md",
      "src/n1.ts",
      "src/n2.ts",
      "src/n3.ts",
      "src/n4.ts",
      "src/n5.ts",
      "src/n6.ts",
    ];
    const shorthand = await repo.doCall(
      ["do", "x", "--files", nine.join(","), "--gate", "standard", "--by", "operator"],
      headless,
    );
    expect(shorthand.code, shorthand.stderr).toBe(11);
    expect(aLineHolds(shorthand, ["9", "8", "phax.json do.maxFiles"]), shorthand.stderr).toBe(true);
    expect(aLineHolds(shorthand, ["phax artifact new plan"]), shorthand.stderr).toBe(true);
    expect(repo.created()).toEqual(NOTHING_CREATED);

    repo.setMaxFiles(3);
    repo.writeTask(
      repo.taskDocument({
        plannedFilesToCreate: ["src/b.ts"],
        plannedFilesToEdit: ["a.ts"],
        optionalFilesToEdit: ["README.md"],
      }),
    );
    const atBound = await repo.doCall(
      ["do", "--task", "task.json", "--by", "operator", "--dry-run", "--json"],
      headless,
    );
    expect(atBound.code, atBound.stderr).toBe(0);
    expect(reportOf(atBound).bound).toEqual({
      count: 3,
      max: 3,
      source: "phax.json do.maxFiles",
    });
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  // ac-protected
  it("refuses a protected planned or optional file with exit 11, naming it", async () => {
    const shorthand = await repo.doCall(
      ["do", "x", "--files", "pnpm-lock.yaml", "--gate", "standard", "--by", "operator"],
      headless,
    );
    expect(shorthand.code, shorthand.stderr).toBe(11);
    expect(aLineHolds(shorthand, ["pnpm-lock.yaml"]), shorthand.stderr).toBe(true);

    repo.writeTask(repo.taskDocument({ optionalFilesToEdit: ["pnpm-lock.yaml"] }));
    const document = await repo.doCall(["do", "--task", "task.json", "--by", "operator"], headless);
    expect(document.code, document.stderr).toBe(11);
    expect(aLineHolds(document, ["pnpm-lock.yaml"]), document.stderr).toBe(true);
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  // ac-files-malformed
  it("refuses a missing, duplicate, absolute or escaping --files value with exit 64, naming it", async () => {
    const cases: ReadonlyArray<{ readonly files: ReadonlyArray<string>; readonly named: string }> =
      [
        { files: [], named: "--files" },
        { files: ["--files", "a.ts,a.ts"], named: "a.ts" },
        { files: ["--files", "/etc/passwd"], named: "/etc/passwd" },
        { files: ["--files", "../x.ts"], named: "../x.ts" },
      ];
    for (const { files, named } of cases) {
      const result = await repo.doCall(
        ["do", "x", ...files, "--gate", "standard", "--by", "operator"],
        headless,
      );
      expect(result.code, named).toBe(64);
      expect(aLineHolds(result, [named]), result.stderr).toBe(true);
    }
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  // ac-intent-empty
  it("refuses no task, a blank intent and an empty stdin intent, and reads one on stdin", async () => {
    const none = await repo.doCall(["do", "--by", "operator"], headless);
    expect(none.code, none.stderr).toBe(64);
    const blank = await repo.doCall(
      ["do", "  ", "--files", "a.ts", "--gate", "standard", "--by", "operator"],
      headless,
    );
    expect(blank.code, blank.stderr).toBe(64);
    const empty = await repo.doCall(
      ["do", "-", "--files", "a.ts", "--gate", "standard", "--by", "operator"],
      { stdin: "", terminal: false },
    );
    expect(empty.code, empty.stderr).toBe(64);
    expect(repo.created()).toEqual(NOTHING_CREATED);

    const piped = await repo.doCall(
      [
        "do",
        "-",
        "--files",
        "a.ts",
        "--gate",
        "standard",
        "--by",
        "operator",
        "--dry-run",
        "--json",
      ],
      { stdin: "Fix it", terminal: false },
    );
    expect(piped.code, piped.stderr).toBe(0);
    expect(reportOf(piped).title).toBe("Fix it");
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  // ac-requester-headless
  it("refuses a call with no terminal and no --by with exit 64, naming both --by forms", async () => {
    repo.writeTask(repo.taskDocument());
    const result = await repo.doCall(["do", "--task", "task.json", "--json"], headless);
    expect(result.code, result.stderr).toBe(64);
    expect(aLineHolds(result, ["--by operator", "--by machine:<grant>"]), result.stderr).toBe(true);
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  // ac-requester (refusal part)
  it("refuses a machine grant that is not kebab-case with exit 64", async () => {
    repo.writeTask(repo.taskDocument());
    const result = await repo.doCall(
      ["do", "--task", "task.json", "--by", "machine:Not_Kebab"],
      headless,
    );
    expect(result.code, result.stderr).toBe(64);
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  // ac-model-effort (refusal part)
  it("refuses an effort outside the governing assignment bound with exit 11, naming the bound", async () => {
    repo.setAssignments([
      {
        kind: "globs",
        globs: ["**"],
        model: PHASE_MODEL_POLICY.defaultAssignment.model,
        effort: { min: "medium", max: "high" },
      },
    ]);
    repo.writeTask(repo.taskDocument({ effort: "max" }));
    const result = await repo.doCall(["do", "--task", "task.json", "--by", "operator"], headless);
    expect(result.code, result.stderr).toBe(11);
    expect(aLineHolds(result, ["assignments[0]"]), result.stderr).toBe(true);
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  // ac-security-priority (refusal part)
  it("refuses --security isolated with exit 2 and phax run's sentence", async () => {
    repo.writeTask(repo.taskDocument());
    const result = await repo.doCall(
      ["do", "--task", "task.json", "--by", "operator", "--security", "isolated"],
      headless,
    );
    expect(result.code, result.stderr).toBe(2);
    expect(result.stderr).toContain(
      "External sandbox mode is planned but not available yet. Use 'secure' for provider-native restrictions or 'unsafe' for host-unrestricted execution.",
    );
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  // ac-dry-run
  it("previews the shorthand's run, creating nothing", async () => {
    const argv = [
      "do",
      "Export invoices as CSV",
      "--files",
      "src/app/exportInvoices.ts,docs/export.md",
      "--gate",
      "standard",
      "--dry-run",
    ];
    const result = await repo.doCall([...argv, "--json"], attended);
    expect(result.code, result.stderr).toBe(0);
    const report = reportOf(result);
    expect(report.qualifiedName).toBe("acme.export-invoices-as-csv");
    expect(report.input).toBe("arguments");
    expect(report.title).toBe("Export invoices as CSV");
    expect(report.gateProfile).toEqual({ id: "standard", steps: stepsOf("standard") });
    expect(report.files).toEqual({
      create: ["src/app/exportInvoices.ts"],
      edit: ["docs/export.md"],
      optional: [],
    });
    expect(report.bound).toEqual({ count: 2, max: 8, source: "default" });
    expect(report.model).toBe(PHASE_MODEL_POLICY.defaultAssignment.model);
    expect(report.effort).toBe(PHASE_MODEL_POLICY.defaultAssignment.effort);
    expect(report.modelSource).toBe("catalog");
    expect(report.effortSource).toBe("catalog");
    expect(report.security).toEqual({ mode: "secure", source: "config" });
    expect(report.providerPriority).toEqual({
      providers: DEFAULT_MODEL_ROUTING.providerPriority,
      source: "model-routing",
    });
    expect(report.requester).toEqual({
      kind: "operator",
      name: OPERATOR.name,
      email: OPERATOR.email,
    });
    expect(repo.created()).toEqual(NOTHING_CREATED);

    const text = await repo.doCall(argv, attended);
    expect(text.code, text.stderr).toBe(0);
    expect(text.stdout).toContain("2 of 8");
    expect(
      text.stdout
        .split("\n")
        .some((line) => line.includes("2 of 8") && line.includes("phax.json do.maxFiles")),
      text.stdout,
    ).toBe(true);
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  // ac-create-edit-split
  it("plans a path at the start commit for edit and an untracked one for create", async () => {
    repo.writeUntracked("b.ts", "export const b = 2;\n");
    const result = await repo.doCall(
      [
        "do",
        "x",
        "--files",
        "a.ts,b.ts",
        "--gate",
        "standard",
        "--dry-run",
        "--allow-dirty",
        "--json",
      ],
      attended,
    );
    expect(result.code, result.stderr).toBe(0);
    expect(reportOf(result).files).toEqual({ create: ["b.ts"], edit: ["a.ts"], optional: [] });
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });
});

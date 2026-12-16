import { describe, it, expect } from "vitest";
import { Result } from "effect";
import { fromMarkdown } from "mdast-util-from-markdown";
import { PlanValidationError } from "../../src/domain/errors.js";
import { nodeText } from "../../src/domain/plan/nodeText.js";
import {
  extractPlanDeterministic,
  collectPlanStructureErrors,
  readPlanDeterministic,
  readPlanTestStrategies,
  readPlanUnplannablePaths,
} from "../../src/domain/plan/parsePlanMarkdown.js";
import { readPhaseHeaders } from "../../src/domain/plan/phaseHeader.js";
import {
  locatePlanSections,
  phaseHeadingIds,
  phaseHeadingSources,
} from "../../src/domain/plan/sections.js";
import { readTestStrategyText } from "../../src/domain/plan/testLineGrammar.js";
import { planCacheKey } from "../../src/domain/planCache/key.js";

function makePhase(
  overrides: {
    id?: string;
    anchor?: string;
    title?: string;
    model?: string;
    effort?: string;
    reason?: string;
    /** Header lines after the effort and reason lines: Mode, Acceptance phase, Acceptance test files. */
    header?: readonly string[];
    create?: string;
    edit?: string;
    optional?: string;
    /** The `### Test strategy` section's text, after the optional files; none when absent. */
    testStrategy?: string;
    subject?: string;
    body?: string;
  } = {},
): string {
  const id = overrides.id ?? "phase-01";
  const anchor = overrides.anchor ?? `${id}-alpha`;
  const title = overrides.title ?? "Alpha";
  const model = overrides.model ?? "claude-opus-4-8";
  const effort = overrides.effort ?? "medium";
  const create = overrides.create ?? "- src/foo.ts";
  const edit = overrides.edit ?? "- src/bar.ts";
  const optional = overrides.optional ?? "- (none)";
  const subject = overrides.subject ?? `feat(${id}): do a thing`;
  const body = overrides.body ?? "Body one line.";
  return [
    `## ${id} — ${title} {#${anchor}}`,
    ``,
    `**Recommended model:** ${model}`,
    `**Recommended effort:** ${effort}` +
      (overrides.reason === undefined ? "" : `\n**Assignment reason:** ${overrides.reason}`) +
      (overrides.header ?? []).map((line) => `\n${line}`).join(""),
    ``,
    `### Planned files to create`,
    ``,
    create,
    ``,
    `### Planned files to edit`,
    ``,
    edit,
    ``,
    `### Optional files that may be edited`,
    ``,
    optional,
    ``,
    ...(overrides.testStrategy === undefined
      ? []
      : [`### Test strategy`, ``, overrides.testStrategy, ``]),
    `### Commit subject`,
    ``,
    subject,
    ``,
    `### Commit body`,
    ``,
    body,
  ].join("\n");
}

function makePlan(
  opts: {
    title?: string;
    requiredCommands?: string;
    /** The `## Gate profile` section's text; `standard` by default, none when null. */
    gateProfile?: string | null;
    phases?: string[];
    extraContext?: string;
  } = {},
): string {
  const title = opts.title ?? "Deterministic plan";
  const rc = opts.requiredCommands ?? "- (none)";
  const phases = opts.phases ?? [makePhase()];
  const gateProfile = opts.gateProfile === undefined ? "`standard`" : opts.gateProfile;
  return [
    `# ${title}`,
    ``,
    opts.extraContext ?? "",
    ...(gateProfile === null ? [] : [`## Gate profile`, ``, gateProfile, ``]),
    `## Required commands`,
    ``,
    rc,
    ``,
    ...phases.flatMap((p) => [p, "", "---", ""]),
  ].join("\n");
}

describe("extractPlanDeterministic", () => {
  it("extracts a conforming multi-phase plan", () => {
    const md = makePlan({
      title: "Deterministic plan",
      requiredCommands: "- pnpm add\n- pnpm test",
      phases: [
        makePhase({
          id: "phase-01",
          anchor: "phase-01-alpha",
          title: "Alpha",
          model: "claude-opus-4-8",
          effort: "medium",
          create: "- src/a.ts\n- src/b.ts",
          edit: "- package.json",
          optional: "- (none)",
          subject: "feat(a): alpha",
          body: "Alpha body paragraph.",
        }),
        makePhase({
          id: "phase-02",
          anchor: "phase-02-beta",
          title: "Beta",
          model: "claude-sonnet-4-6",
          effort: "low",
          create: "- src/c.ts",
          edit: "- src/d.ts",
          optional: "- src/e.ts",
          subject: "feat(b): beta",
          body: "Beta body paragraph.",
        }),
      ],
    });
    const result = extractPlanDeterministic(md);
    expect(Result.isSuccess(result)).toBe(true);
    if (!Result.isSuccess(result)) return;
    expect(result.success).toEqual({
      version: 1,
      run: {
        shortName: "Deterministic plan",
        title: "Deterministic plan",
        requiredCommands: ["pnpm add", "pnpm test"],
        gateProfile: "standard",
      },
      phases: [
        {
          id: "phase-01",
          model: "claude-opus-4-8",
          effort: "medium",
          planMarkdownAnchor: "#phase-01-alpha",
          plannedFilesToCreate: ["src/a.ts", "src/b.ts"],
          plannedFilesToEdit: ["package.json"],
          optionalFilesToEdit: [],
          mode: "headless",
          acceptance: null,
          testLines: [],
          commit: { subject: "feat(a): alpha", body: "Alpha body paragraph." },
        },
        {
          id: "phase-02",
          model: "claude-sonnet-4-6",
          effort: "low",
          planMarkdownAnchor: "#phase-02-beta",
          plannedFilesToCreate: ["src/c.ts"],
          plannedFilesToEdit: ["src/d.ts"],
          optionalFilesToEdit: ["src/e.ts"],
          mode: "headless",
          acceptance: null,
          testLines: [],
          commit: { subject: "feat(b): beta", body: "Beta body paragraph." },
        },
      ],
    });
  });

  it("treats `- (none)` as an empty list in required commands and planned file sections", () => {
    const md = makePlan({
      requiredCommands: "- (none)",
      phases: [
        makePhase({
          create: "- (none)",
          edit: "- (none)",
          optional: "- (none)",
        }),
      ],
    });
    const result = extractPlanDeterministic(md);
    expect(Result.isSuccess(result)).toBe(true);
    if (!Result.isSuccess(result)) return;
    expect(result.success.run.requiredCommands).toEqual([]);
    expect(result.success.phases[0]!.plannedFilesToCreate).toEqual([]);
    expect(result.success.phases[0]!.plannedFilesToEdit).toEqual([]);
    expect(result.success.phases[0]!.optionalFilesToEdit).toEqual([]);
  });

  it("stores a backtick-wrapped commit subject unwrapped", () => {
    const md = makePlan({
      phases: [makePhase({ subject: "`feat(x): backtick subject`" })],
    });
    const result = extractPlanDeterministic(md);
    expect(Result.isSuccess(result)).toBe(true);
    if (!Result.isSuccess(result)) return;
    expect(result.success.phases[0]!.commit.subject).toBe("feat(x): backtick subject");
  });

  // Found by the plan-parser round-trip property: the renderer writes a subject as one code span
  // whose content is the subject, so backticks at both ends of the subject are its own.
  it.each([
    { written: "``` `` ```", subject: "``" },
    { written: "`` `code` ``", subject: "`code`" },
    { written: "`` `code` fix `x` ``", subject: "`code` fix `x`" },
  ])("keeps the backticks of a subject written as one code span: $written", (row) => {
    const md = makePlan({ phases: [makePhase({ subject: row.written })] });
    const result = extractPlanDeterministic(md);
    if (Result.isFailure(result)) throw new Error(result.failure.message);
    expect(result.success.phases[0]!.commit.subject).toBe(row.subject);
  });

  it("preserves the author's line wrapping in a commit body paragraph verbatim", () => {
    const wrapped = [
      "This is a commit body the author hard-wrapped",
      "across three source",
      "lines.",
    ].join("\n");
    const md = makePlan({ phases: [makePhase({ body: wrapped })] });
    const result = extractPlanDeterministic(md);
    expect(Result.isSuccess(result)).toBe(true);
    if (!Result.isSuccess(result)) return;
    expect(result.success.phases[0]!.commit.body).toBe(wrapped);
  });

  it("preserves blank-line paragraph breaks in a multi-paragraph commit body", () => {
    const body = [
      "First paragraph wrapped",
      "over two lines.",
      "",
      "Second paragraph also",
      "wrapped.",
    ].join("\n");
    const md = makePlan({ phases: [makePhase({ body })] });
    const result = extractPlanDeterministic(md);
    expect(Result.isSuccess(result)).toBe(true);
    if (!Result.isSuccess(result)) return;
    expect(result.success.phases[0]!.commit.body).toBe(body);
  });

  it("preserves list structure in a commit body", () => {
    const body = ["Summary line.", "", "- first item", "- second item"].join("\n");
    const md = makePlan({ phases: [makePhase({ body })] });
    const result = extractPlanDeterministic(md);
    expect(Result.isSuccess(result)).toBe(true);
    if (!Result.isSuccess(result)) return;
    expect(result.success.phases[0]!.commit.body).toBe(body);
  });

  it("parses em-dash, en-dash, and hyphen heading separators", () => {
    for (const sep of ["—", "–", "-"]) {
      const md = makePlan({
        phases: [
          [
            `## phase-01 ${sep} Alpha {#phase-01-alpha}`,
            ``,
            `**Recommended model:** claude-opus-4-8`,
            `**Recommended effort:** medium`,
            ``,
            `### Planned files to create`,
            ``,
            `- (none)`,
            ``,
            `### Planned files to edit`,
            ``,
            `- (none)`,
            ``,
            `### Optional files that may be edited`,
            ``,
            `- (none)`,
            ``,
            `### Commit subject`,
            ``,
            `feat: dash ${sep}`,
            ``,
            `### Commit body`,
            ``,
            `Body.`,
          ].join("\n"),
        ],
      });
      const result = extractPlanDeterministic(md);
      expect(Result.isSuccess(result), `separator ${sep}`).toBe(true);
    }
  });

  it("fails when the Recommended model line is missing", () => {
    const md = makePlan({
      phases: [
        [
          `## phase-01 — Alpha {#phase-01-alpha}`,
          ``,
          `**Recommended effort:** medium`,
          ``,
          `### Planned files to create`,
          ``,
          `- (none)`,
          ``,
          `### Planned files to edit`,
          ``,
          `- (none)`,
          ``,
          `### Optional files that may be edited`,
          ``,
          `- (none)`,
          ``,
          `### Commit subject`,
          ``,
          `feat: x`,
          ``,
          `### Commit body`,
          ``,
          `Body.`,
        ].join("\n"),
      ],
    });
    const result = extractPlanDeterministic(md);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.message).toMatch(/phase-01/);
      expect(result.failure.message).toMatch(/Recommended model/i);
    }
  });

  it("fails when a phase heading has no {#anchor}", () => {
    const md = makePlan({
      phases: [
        [
          `## phase-01 — Alpha`,
          ``,
          `**Recommended model:** claude-opus-4-8`,
          `**Recommended effort:** medium`,
          ``,
          `### Planned files to create`,
          ``,
          `- (none)`,
          ``,
          `### Planned files to edit`,
          ``,
          `- (none)`,
          ``,
          `### Optional files that may be edited`,
          ``,
          `- (none)`,
          ``,
          `### Commit subject`,
          ``,
          `feat: x`,
          ``,
          `### Commit body`,
          ``,
          `Body.`,
        ].join("\n"),
      ],
    });
    const result = extractPlanDeterministic(md);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.message).toMatch(/anchor/i);
    }
  });

  it("fails when a planned-file section is missing", () => {
    const md = makePlan({
      phases: [
        [
          `## phase-01 — Alpha {#phase-01-alpha}`,
          ``,
          `**Recommended model:** claude-opus-4-8`,
          `**Recommended effort:** medium`,
          ``,
          `### Planned files to edit`,
          ``,
          `- (none)`,
          ``,
          `### Optional files that may be edited`,
          ``,
          `- (none)`,
          ``,
          `### Commit subject`,
          ``,
          `feat: x`,
          ``,
          `### Commit body`,
          ``,
          `Body.`,
        ].join("\n"),
      ],
    });
    const result = extractPlanDeterministic(md);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.message).toMatch(/phase-01/);
      expect(result.failure.message).toMatch(/Planned files to create/);
    }
  });

  it("fails on an invalid effort value", () => {
    const md = makePlan({
      phases: [makePhase({ effort: "extreme" })],
    });
    const result = extractPlanDeterministic(md);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.message).toMatch(/phase-01/);
      expect(result.failure.message).toMatch(/effort/i);
    }
  });

  it("extracts a frontmatter-carrying plan identically to its header-line equivalent", () => {
    const headerLineMd = makePlan({
      title: "Frontmatter parity plan",
      requiredCommands: "- pnpm add\n- pnpm test",
      phases: [
        makePhase({
          create: "- src/a.ts",
          edit: "- package.json",
          optional: "- (none)",
          subject: "feat(x): frontmatter parity",
          body: [
            "This is a hard-wrapped commit body",
            "spanning several source",
            "lines.",
            "",
            "- with a list item",
            "- and another",
          ].join("\n"),
        }),
      ],
    });
    const frontmatterMd = [
      "---",
      "status: Approved",
      "source-spec: null",
      "---",
      "",
      headerLineMd,
    ].join("\n");

    const headerResult = extractPlanDeterministic(headerLineMd);
    const frontmatterResult = extractPlanDeterministic(frontmatterMd);
    expect(Result.isSuccess(headerResult)).toBe(true);
    expect(Result.isSuccess(frontmatterResult)).toBe(true);
    if (!Result.isSuccess(headerResult) || !Result.isSuccess(frontmatterResult)) return;
    expect(frontmatterResult.success).toEqual(headerResult.success);
  });
});

describe("the ## Gate profile declaration", () => {
  it("reads a declared light into run.gateProfile on the deterministic path", () => {
    const read = readPlanDeterministic(makePlan({ gateProfile: "`light`" }));
    if (Result.isFailure(read)) throw new Error(read.failure.message);
    expect(read.success.plan.run).toEqual({
      shortName: "Deterministic plan",
      title: "Deterministic plan",
      requiredCommands: [],
      gateProfile: "light",
    });
  });

  it.each([
    ["no section", null, "the plan declares no gate profile in `## Gate profile`"],
    [
      "two ids",
      "`light` `standard`",
      "the plan declares more than one gate profile in `## Gate profile`",
    ],
  ])(
    "reports %s as one plan-level structure error before the required commands",
    (_, text, message) => {
      const md = makePlan({ gateProfile: text, requiredCommands: "" });
      expect(collectPlanStructureErrors(md)).toEqual([
        { phase: null, message },
        { phase: null, message: "the `## Required commands` section has no list" },
      ]);
      const read = readPlanDeterministic(md);
      if (Result.isSuccess(read)) throw new Error("unexpected success");
      expect(read.failure.message).toBe(message);
    },
  );

  it("reads a section placed after the required commands, still in the preamble", () => {
    const md = makePlan({ gateProfile: null }).replace(
      "## phase-01",
      "## Gate profile\n\nlight\n\n## phase-01",
    );
    const read = readPlanDeterministic(md);
    if (Result.isFailure(read)) throw new Error(read.failure.message);
    expect(read.success.plan.run.gateProfile).toBe("light");
  });
});

describe("collectPlanStructureErrors", () => {
  it("accumulates every structural error in document order, split by phase", () => {
    const phase02MissingEditSection = [
      `## phase-02 — Beta {#phase-02-beta}`,
      ``,
      `**Recommended model:** claude-opus-4-8`,
      `**Recommended effort:** medium`,
      ``,
      `### Planned files to create`,
      ``,
      `- (none)`,
      ``,
      `### Optional files that may be edited`,
      ``,
      `- (none)`,
      ``,
      `### Commit subject`,
      ``,
      `feat(b): beta`,
      ``,
      `### Commit body`,
      ``,
      `Beta body.`,
    ].join("\n");
    const phase03MissingEffortAndEmptySubject = [
      `## phase-03 — Gamma {#phase-03-gamma}`,
      ``,
      `**Recommended model:** claude-opus-4-8`,
      `**Recommended effort:**`,
      ``,
      `### Planned files to create`,
      ``,
      `- (none)`,
      ``,
      `### Planned files to edit`,
      ``,
      `- (none)`,
      ``,
      `### Optional files that may be edited`,
      ``,
      `- (none)`,
      ``,
      `### Commit subject`,
      ``,
      "``",
      ``,
      `### Commit body`,
      ``,
      `Gamma body.`,
    ].join("\n");
    const md = makePlan({
      phases: [
        makePhase({ id: "phase-01", anchor: "phase-01-alpha" }),
        phase02MissingEditSection,
        phase03MissingEffortAndEmptySubject,
      ],
    });

    const errors = collectPlanStructureErrors(md);

    expect(errors).toEqual([
      { phase: "phase-02", message: "the `### Planned files to edit` section is missing" },
      { phase: "phase-03", message: "the `Recommended effort:` line has no value" },
      { phase: "phase-03", message: "the commit subject is empty" },
    ]);
  });

  it("still returns the first error, re-prefixed, from extractPlanDeterministic", () => {
    const phase02MissingEditSection = [
      `## phase-02 — Beta {#phase-02-beta}`,
      ``,
      `**Recommended model:** claude-opus-4-8`,
      `**Recommended effort:** medium`,
      ``,
      `### Planned files to create`,
      ``,
      `- (none)`,
      ``,
      `### Optional files that may be edited`,
      ``,
      `- (none)`,
      ``,
      `### Commit subject`,
      ``,
      `feat(b): beta`,
      ``,
      `### Commit body`,
      ``,
      `Beta body.`,
    ].join("\n");
    const md = makePlan({
      phases: [makePhase({ id: "phase-01", anchor: "phase-01-alpha" }), phase02MissingEditSection],
    });

    const result = extractPlanDeterministic(md);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.message).toBe(
        "phase-02: the `### Planned files to edit` section is missing",
      );
    }
  });

  it("reports a plan-level error with a null phase", () => {
    const md = [
      `# Deterministic plan`,
      ``,
      makePhase({ id: "phase-01", anchor: "phase-01-alpha" }),
      ``,
      `---`,
      ``,
    ].join("\n");

    const errors = collectPlanStructureErrors(md);

    expect(errors).toContainEqual({
      phase: null,
      message: "the `## Required commands` section is missing",
    });
  });
});

// A plan's preamble may carry question sections in the §9 format, between
// `## Required commands` and the first phase; the projection never reads them.
describe("preamble question sections", () => {
  const QUESTIONS = [
    "## Open questions",
    "",
    "### q-owner — Does phase-01 own the cache write?",
    "",
    "- p1 — phase-01 writes it — abandons: a smaller first phase",
    "- p2 — phase-02 writes it — abandons: an early cache",
    "",
    "Recommendation: p1 — the schema phase already touches the cache.",
    "",
    "## Arbitrated questions",
    "",
    "### q-keep — How many entries are kept?",
    "",
    "- keep-10 — Ten — abandons: older entries",
    "- keep-20 — Twenty — abandons: disk space",
    "",
    "Recommendation: keep-10 — ten covers a week.",
    "",
    "Decision: keep-20 — by operator (Ada Lovelace), 2026-10-20",
    "Why: two weeks are asked for. Advocate: ten is enough. Principles: none. Reversibility: cheap. Revised: none. Phase: phase-01.",
    "",
    "## Decision log",
    "",
    "- 2026-10-20 q-keep decided keep-20 — operator (Ada Lovelace)",
    "",
    "---",
    "",
    "",
  ].join("\n");

  function withQuestions(md: string): string {
    const at = md.indexOf("## phase-01");
    return `${md.slice(0, at)}${QUESTIONS}${md.slice(at)}`;
  }

  it("extracts the same plan, required commands included", () => {
    const plain = makePlan({ requiredCommands: "- pnpm test" });
    const questioned = withQuestions(plain);
    expect(questioned).toContain("### q-keep");
    const before = extractPlanDeterministic(plain);
    const after = extractPlanDeterministic(questioned);
    expect(Result.isSuccess(after)).toBe(true);
    expect(after).toEqual(before);
  });

  it("adds no structure error", () => {
    expect(collectPlanStructureErrors(withQuestions(makePlan()))).toEqual([]);
  });
});

describe("an `**Assignment reason:**` line under the effort line", () => {
  const plan = (reason?: string) =>
    makePlan({
      phases: [
        makePhase(),
        makePhase({
          id: "phase-02",
          title: "Beta",
          model: "claude-haiku-5-5",
          effort: "low",
          ...(reason === undefined ? {} : { reason }),
        }),
      ],
    });

  it("parses with no error to the same projection as the plan without it", () => {
    const reasoned = plan("Renames files only, so the lightest model is enough.");
    const plain = plan();
    expect(reasoned).toContain("\n**Assignment reason:** ");
    expect(collectPlanStructureErrors(reasoned)).toEqual([]);
    const withReason = extractPlanDeterministic(reasoned);
    expect(Result.isSuccess(withReason)).toBe(true);
    expect(withReason).toEqual(extractPlanDeterministic(plain));
    if (Result.isSuccess(withReason)) {
      expect(withReason.success.phases[1]).toMatchObject({
        model: "claude-haiku-5-5",
        effort: "low",
      });
    }
  });
});

/** The phases a plan extracts to on the deterministic path. */
function extractedPhases(md: string) {
  const result = extractPlanDeterministic(md);
  if (Result.isFailure(result)) throw new Error(`plan does not extract: ${result.failure.message}`);
  return result.success.phases;
}

describe("mode and oracle, read from the header lines", () => {
  const ids = ["phase-01", "phase-02", "phase-03", "phase-04", "phase-05", "phase-06"];
  const plan = (headers: Readonly<Record<string, readonly string[]>>) =>
    makePlan({ phases: ids.map((id) => makePhase({ id, header: headers[id] ?? [] })) });

  it("extracts the mode: phase-03 interactive, the other five headless", () => {
    const extracted = extractedPhases(plan({ "phase-03": ["**Mode:** interactive"] }));
    expect(extracted.map((p) => p.mode)).toEqual([
      "headless",
      "headless",
      "interactive",
      "headless",
      "headless",
      "headless",
    ]);
    expect(extracted.every((p) => p.acceptance === null)).toBe(true);
  });

  it("puts mode and acceptance directly after optionalFilesToEdit, then testLines", () => {
    const [first] = extractedPhases(plan({}));
    expect(Object.keys(first!).slice(-5)).toEqual([
      "optionalFilesToEdit",
      "mode",
      "acceptance",
      "testLines",
      "commit",
    ]);
  });

  it("defaults an oracle phase to the next phase, files in declaration order", () => {
    const extracted = extractedPhases(
      plan({
        "phase-02": [
          "**Acceptance phase:** yes",
          "**Acceptance test files:** `tests/z.test.ts`, `tests/a.test.ts`",
        ],
      }),
    );
    expect(extracted[1]!.acceptance).toEqual({
      passedBy: "phase-03",
      files: ["tests/z.test.ts", "tests/a.test.ts"],
    });
    expect(extracted[1]!.mode).toBe("headless");
  });

  it("keeps an explicit discharging phase", () => {
    const extracted = extractedPhases(
      plan({
        "phase-02": [
          "**Acceptance phase:** passed by phase-05",
          "**Acceptance test files:** tests/b.test.ts, `tests/a.test.ts`",
        ],
      }),
    );
    expect(extracted[1]!.acceptance).toEqual({
      passedBy: "phase-05",
      files: ["tests/b.test.ts", "tests/a.test.ts"],
    });
  });

  it("reads a malformed or unresolvable declaration as headless with no oracle, and still extracts", () => {
    const md = plan({
      "phase-01": ["**Mode:** review"],
      "phase-02": ["**Acceptance phase:** maybe", "**Acceptance test files:** `tests/a.test.ts`"],
      "phase-03": ["**Acceptance phase:** yes"],
      "phase-06": ["**Acceptance phase:** yes", "**Acceptance test files:** `tests/a.test.ts`"],
    });
    expect(collectPlanStructureErrors(md)).toEqual([]);
    const extracted = extractedPhases(md);
    expect(extracted.map((p) => [p.mode, p.acceptance])).toEqual(ids.map(() => ["headless", null]));
  });
});

const exporterLine = {
  guarantee: "an invoice row renders its amount in cents",
  size: "small",
  technique: "example",
  oracle: "the expected CSV row",
  loop: "in-phase",
  criterion: "ac-row",
} as const;

const EXPORTER_LINE_TEXT =
  "- an invoice row renders its amount in cents — small · example · the expected CSV row · in-phase · ac-row";

describe("test lines, read from each phase's ### Test strategy", () => {
  it("extracts a hand-written plan's formatted test lines with their coordinates", () => {
    const md = makePlan({
      phases: [
        makePhase({
          testStrategy: [
            EXPORTER_LINE_TEXT,
            "- a malformed row is refused — small · table · the refusal · acceptance",
          ].join("\n"),
        }),
      ],
    });
    expect(extractedPhases(md)[0]!.testLines).toEqual([
      exporterLine,
      {
        guarantee: "a malformed row is refused",
        size: "small",
        technique: "table",
        oracle: "the refusal",
        loop: "acceptance",
        criterion: null,
      },
    ]);
  });

  it("carries each phase's lines in plan order, and [] for a phase with none", () => {
    const md = makePlan({
      phases: [
        makePhase({ id: "phase-01", testStrategy: EXPORTER_LINE_TEXT }),
        makePhase({ id: "phase-02" }),
        makePhase({ id: "phase-03", testStrategy: "- (none)" }),
        makePhase({ id: "phase-04", testStrategy: "" }),
      ],
    });
    expect(extractedPhases(md).map((p) => p.testLines)).toEqual([[exporterLine], [], [], []]);
  });

  it("gives two plans that differ in one line different extractions and cache seeds", () => {
    const one = makePlan({ phases: [makePhase({ testStrategy: EXPORTER_LINE_TEXT })] });
    const other = one.replace("· in-phase · ac-row", "· acceptance · ac-row");
    expect(extractedPhases(one)[0]!.testLines[0]!.loop).toBe("in-phase");
    expect(extractedPhases(other)[0]!.testLines[0]!.loop).toBe("acceptance");
    expect(planCacheKey(one, "m", "low")).not.toBe(planCacheKey(other, "m", "low"));
  });

  it("matches the heading case-insensitively and ends the section at a thematic break or the next ###", () => {
    const md = makePlan({
      phases: [
        makePhase({
          testStrategy: [EXPORTER_LINE_TEXT, "", "### Notes", "", "- not a test line"].join("\n"),
        }),
        makePhase({ id: "phase-02" }).replace(
          "### Commit subject",
          ["### TEST STRATEGY", "", EXPORTER_LINE_TEXT, "", "---", "", "### Commit subject"].join(
            "\n",
          ),
        ),
      ],
    });
    const strategies = readPlanTestStrategies(md);
    expect(strategies.map((s) => [s.phase, s.departures.length, s.lines.length])).toEqual([
      ["phase-01", 0, 1],
      ["phase-02", 0, 1],
    ]);
  });

  it("reads from the raw source, skipping the frontmatter, so code spans reach the grammar verbatim", () => {
    const md = [
      "---",
      "status: Draft",
      "---",
      makePlan({
        phases: [
          makePhase({
            testStrategy:
              "- `parse(x)` keeps `a · b` whole — small · example · `parse`'s value · in-phase",
          }),
        ],
      }),
    ].join("\n");
    expect(extractedPhases(md)[0]!.testLines).toEqual([
      {
        guarantee: "`parse(x)` keeps `a · b` whole",
        size: "small",
        technique: "example",
        oracle: "`parse`'s value",
        loop: "in-phase",
        criterion: null,
      },
    ]);
  });

  // Each settled edge case of the grammar reads the same through the parser as
  // through `readTestStrategyText` on the same section text.
  it.each([
    {
      name: "a guarantee holding ' — ' and ' · '",
      text: "- a — b · c — small · example · x · in-phase",
    },
    { name: "an oracle holding ' · '", text: "- g — small · example · x · y · in-phase · ac-1" },
    { name: "an oracle holding ' — '", text: "- g — small · example · x — y · in-phase" },
    { name: "a coordinate in backticks", text: "- g — `small` · example · x · in-phase" },
    { name: "a backticked criterion", text: "- g — small · example · x · in-phase · `ac-1`" },
    { name: "doubled spaces around a separator", text: "- g —  small · example · x · in-phase" },
    { name: "`--` in place of `—`", text: "- g -- small · example · x · in-phase" },
    { name: "a wrapped continuation line", text: "- g — small · example ·\n  x · in-phase" },
    { name: "a second paragraph", text: "- g — small · example · x · in-phase\n\n  more prose" },
    {
      name: "stray text before the list",
      text: "Write these first:\n\n- g — small · example · x · in-phase",
    },
    { name: "`(none)` beside an entry", text: "- (none)\n- g — small · example · x · in-phase" },
    { name: "a lone `- (none)`", text: "- (none)" },
    {
      name: "`*` and `+` bullets",
      text: "* g — small · example · x · in-phase\n+ h — large · smoke · y · acceptance",
    },
    { name: "an unknown size", text: "- g — huge · example · x · in-phase" },
    { name: "a U+2028 inside an entry", text: "- g h — small · example · x · in-phase" },
  ])("reads $name as the grammar does", ({ text }) => {
    const md = makePlan({ phases: [makePhase({ testStrategy: text })] });
    const grammar = readTestStrategyText(text);
    const [strategy] = readPlanTestStrategies(md);
    expect({ lines: strategy!.lines, departures: strategy!.departures }).toEqual(grammar);
    const reading = readPlanDeterministic(md);
    if (Result.isFailure(reading)) throw new Error(reading.failure.message);
    expect(reading.success.plan.phases[0].testLines).toEqual(grammar.lines.map((l) => l.line));
  });

  it("leaves departing entries out of the plan, reports them, and keeps each kept line's source item number", () => {
    const md = makePlan({
      phases: [
        makePhase({
          id: "phase-01",
          testStrategy: ["- add unit tests for the exporter", EXPORTER_LINE_TEXT].join("\n"),
        }),
        makePhase({ id: "phase-02", testStrategy: EXPORTER_LINE_TEXT }),
      ],
    });
    const reading = readPlanDeterministic(md);
    if (Result.isFailure(reading)) throw new Error(reading.failure.message);
    expect(reading.success.plan.phases.map((p) => p.testLines)).toEqual([
      [exporterLine],
      [exporterLine],
    ]);
    expect(reading.success.departures).toEqual([
      {
        phase: "phase-01",
        departure: { line: 1, text: "add unit tests for the exporter", kind: "format" },
      },
    ]);
    expect(reading.success.lineItems).toEqual([
      { phase: "phase-01", items: [2] },
      { phase: "phase-02", items: [1] },
    ]);
  });

  it("fails readPlanDeterministic only on a structure error, never on a departure", () => {
    const broken = makePlan({ phases: [makePhase({ testStrategy: "- nope", subject: "" })] });
    expect(Result.isFailure(readPlanDeterministic(broken))).toBe(true);
    const departing = makePlan({ phases: [makePhase({ testStrategy: "- nope" })] });
    expect(Result.isSuccess(readPlanDeterministic(departing))).toBe(true);
    expect(collectPlanStructureErrors(departing)).toEqual([]);
  });

  it("refuses the first departure in plan order through extractPlanDeterministic", () => {
    const md = makePlan({
      phases: [
        makePhase({ id: "phase-01", testStrategy: EXPORTER_LINE_TEXT }),
        makePhase({ id: "phase-02", testStrategy: `${EXPORTER_LINE_TEXT}\n- add unit tests` }),
        makePhase({ id: "phase-03", testStrategy: "- also not a line" }),
      ],
    });
    const result = extractPlanDeterministic(md);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.message).toBe(
        'phase-02: test line 2 departs from the format: "add unit tests"',
      );
    }
  });

  it("reads a phase whose heading has no anchor, which the walk skips", () => {
    const md = makePlan({
      phases: [makePhase({ testStrategy: "- nope" }).replace(" {#phase-01-alpha}", "")],
    });
    expect(readPlanTestStrategies(md)).toEqual([
      { phase: "phase-01", lines: [], departures: [{ line: 1, text: "nope", kind: "format" }] },
    ]);
  });
});

describe("plan paths, read in canonical form", () => {
  it("reads each item of the three lists as its canonical form", () => {
    const written = makePlan({
      phases: [
        makePhase({
          create: "- ./src/a.ts",
          edit: "- src//b.ts\n- src/c/../d.ts",
          optional: "- ./docs/e.md",
        }),
      ],
    });
    const canonical = makePlan({
      phases: [
        makePhase({
          create: "- src/a.ts",
          edit: "- src/b.ts\n- src/d.ts",
          optional: "- docs/e.md",
        }),
      ],
    });
    expect(Result.isSuccess(extractPlanDeterministic(written))).toBe(true);
    expect(extractPlanDeterministic(written)).toEqual(extractPlanDeterministic(canonical));
  });

  const sections = [
    ["Planned files to create", "create"],
    ["Planned files to edit", "edit"],
    ["Optional files that may be edited", "optional"],
  ] as const;
  const reasons = [
    ["/src/x.ts", "is absolute"],
    ["../x.ts", "leaves the repository"],
    ["src/", "names a directory"],
    ["./", "is empty"],
    ["src\\x.ts", "contains a backslash"],
  ] as const;

  for (const [title, key] of sections) {
    for (const [written, reason] of reasons) {
      it(`reports ${JSON.stringify(written)} under ${title}: ${reason}`, () => {
        const md = makePlan({ phases: [makePhase({ [key]: `- \`${written}\`` })] });
        expect(collectPlanStructureErrors(md)).toEqual([
          { phase: "phase-01", message: `${title}: ${JSON.stringify(written)} ${reason}` },
        ]);
      });
    }
  }

  it("reports every unplannable item of a phase in list order", () => {
    const md = makePlan({
      phases: [makePhase({ edit: "- `../a.ts`\n- src/ok.ts\n- `/b.ts`" })],
    });
    expect(collectPlanStructureErrors(md).map((e) => e.message)).toEqual([
      `Planned files to edit: "../a.ts" leaves the repository`,
      `Planned files to edit: "/b.ts" is absolute`,
    ]);
  });
});

describe("a text nested deeper than the call stack", () => {
  // `mdast-util-to-string` recurses once per level, so flattening a list item that holds this many
  // nested block quotes threw a RangeError instead of answering. 30,000 levels is 60,000 bytes,
  // under the 64 KiB the parser is meant to read. The plan readers now refuse it before parsing
  // (the nesting limit); the flattening still reads the parser's tree of it as its text.
  const deepQuote = `${"> ".repeat(30_000)}x`;
  const lineOf = (md: string): number =>
    md.split(/\r\n|\r|\n/).findIndex((line) => line.includes("> > >")) + 1;

  it("flattens the parser's tree of nested block quotes as its text", () => {
    expect(nodeText(fromMarkdown(`- ${deepQuote}`))).toBe("x");
  });

  it("refuses a planned file of nested block quotes, naming its line", () => {
    const md = makePlan({ phases: [makePhase({ optional: `- ${deepQuote}` })] });
    const message = `line ${lineOf(md)}: blockquotes and lists nest over 32 levels deep`;
    expect(collectPlanStructureErrors(md)).toEqual([{ phase: null, message }]);
    expect(failureOf(extractPlanDeterministic(md))).toEqual({ failed: message });
  });

  it("refuses a required command of nested block quotes, naming its line", () => {
    const md = makePlan({ requiredCommands: `- ${deepQuote}` });
    const message = `line ${lineOf(md)}: blockquotes and lists nest over 32 levels deep`;
    expect(collectPlanStructureErrors(md)).toEqual([{ phase: null, message }]);
  });
});

// ── The deep-pass counter-examples ───────────────────────────────────────────
// The bounded-time property's deep pass (seed 1253054900, origin `large: character-run`) drew
// 61,440 `>` characters, which cost the Markdown parser seconds of CPU per read. A nested list
// over 60 KiB, built like the `nested-lists` fragment, is the other near-cap container input.
// Every plan reader refuses both before parsing, in at most 2,000 ms of CPU, fastest of three.

const TIME_BOUND_MS = 2000;

// The CPU time `call` takes, user and system together, in milliseconds: never wall-clock time,
// which a busy gate inflates.
const cpuMs = (call: () => unknown): number => {
  const start = process.cpuUsage();
  call();
  const used = process.cpuUsage(start);
  return (used.user + used.system) / 1000;
};

const fastestOfThree = (call: () => unknown): number =>
  Math.min(cpuMs(call), cpuMs(call), cpuMs(call));

const nestedListUnder64KiB = (): string => {
  let text = "";
  for (let i = 0; ; i += 1) {
    const next = `${i === 0 ? "" : "\n"}${"  ".repeat(i)}- item`;
    if (text.length + next.length >= 64 * 1024) return text;
    text += next;
  }
};

const refusal = (line: number): string =>
  `line ${line}: blockquotes and lists nest over 32 levels deep`;

// An extraction's failure as its class and message: `toEqual` does not compare an error's message.
const failureOf = (
  read: Result.Result<unknown, PlanValidationError>,
): { readonly failed: string } | "succeeded" | "not a PlanValidationError" =>
  Result.isSuccess(read)
    ? "succeeded"
    : read.failure instanceof PlanValidationError
      ? { failed: read.failure.message }
      : "not a PlanValidationError";

const PROBE = [{ id: "phase-01", planMarkdownAnchor: "#phase-01-probe" }] as const;

const COUNTER_EXAMPLES: ReadonlyArray<readonly [string, string, number]> = [
  ["61,440 `>` characters", ">".repeat(61_440), 1],
  ["a nested list over 60 KiB", nestedListUnder64KiB(), 33],
];

// The worst texts the guard lets through: lines nested exactly 32 levels deep, repeated to
// just under 64 KiB. q-limit rests on their reading time, which the generator rarely draws.
const repeatedUnder64KiB = (block: string): string => {
  let text = block;
  while (text.length + 1 + block.length < 64 * 1024) text += `\n${block}`;
  return text;
};

const AT_LIMIT: ReadonlyArray<readonly [string, string]> = [
  ["`> ` quotes holding a list item, 32 deep", repeatedUnder64KiB(`${"> ".repeat(31)}- item`)],
  [
    "a 2-space list 32 deep",
    repeatedUnder64KiB(Array.from({ length: 32 }, (_, i) => `${"  ".repeat(i)}- item`).join("\n")),
  ],
];

describe("the deepest texts the limit accepts", () => {
  for (const [name, text] of AT_LIMIT) {
    it(`${name} is over 60 KiB, refused by no reader, and read by each within ${TIME_BOUND_MS} ms of CPU`, () => {
      expect(text.length).toBeGreaterThan(60 * 1024);
      expect(text.length).toBeLessThan(64 * 1024);
      const readers: ReadonlyArray<readonly [string, () => unknown]> = [
        ["collectPlanStructureErrors", () => collectPlanStructureErrors(text)],
        ["readPlanDeterministic", () => readPlanDeterministic(text)],
        ["extractPlanDeterministic", () => extractPlanDeterministic(text)],
        ["readPlanUnplannablePaths", () => readPlanUnplannablePaths(text)],
        ["readPlanTestStrategies", () => readPlanTestStrategies(text)],
        ["readPhaseHeaders", () => readPhaseHeaders(text)],
        ["locatePlanSections", () => locatePlanSections(text, PROBE)],
        ["phaseHeadingIds", () => phaseHeadingIds(text)],
        ["phaseHeadingSources", () => phaseHeadingSources(text)],
      ];
      expect(JSON.stringify(collectPlanStructureErrors(text))).not.toContain("nest over 32");
      for (const [reader, call] of readers) {
        // Timed again, fastest of three, only when one timing is over: as the property does.
        const once = cpuMs(call);
        const timing = once <= TIME_BOUND_MS ? once : fastestOfThree(call);
        expect(timing, reader).toBeLessThanOrEqual(TIME_BOUND_MS);
      }
    });
  }
});

describe("the deep-pass counter-examples", () => {
  it("the nested list is over 60 KiB and under 64 KiB", () => {
    const length = COUNTER_EXAMPLES[1]![1].length;
    expect(length).toBeGreaterThan(60 * 1024);
    expect(length).toBeLessThan(64 * 1024);
  });

  for (const [name, text, line] of COUNTER_EXAMPLES) {
    const failure = { failed: refusal(line) };
    const readers: ReadonlyArray<readonly [string, () => unknown, unknown]> = [
      [
        "collectPlanStructureErrors",
        () => collectPlanStructureErrors(text),
        [{ phase: null, message: refusal(line) }],
      ],
      ["readPlanDeterministic", () => failureOf(readPlanDeterministic(text)), failure],
      ["extractPlanDeterministic", () => failureOf(extractPlanDeterministic(text)), failure],
      ["readPlanUnplannablePaths", () => readPlanUnplannablePaths(text), []],
      ["readPlanTestStrategies", () => readPlanTestStrategies(text), []],
      ["readPhaseHeaders", () => readPhaseHeaders(text), []],
      ["locatePlanSections", () => locatePlanSections(text, PROBE), Result.fail(["phase-01"])],
      ["phaseHeadingIds", () => phaseHeadingIds(text), []],
      ["phaseHeadingSources", () => phaseHeadingSources(text), []],
    ];
    for (const [reader, call, expected] of readers) {
      it(`${reader} refuses ${name} on line ${line} within ${TIME_BOUND_MS} ms of CPU`, () => {
        expect(call()).toEqual(expected);
        expect(fastestOfThree(call)).toBeLessThanOrEqual(TIME_BOUND_MS);
      });
    }
  }
});

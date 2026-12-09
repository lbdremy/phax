// The handoff turn's prompts: the turn names the draft, each deviation with its kind, the four
// `phax handoff` commands and the schema it is given, and no provider; a corrective resume lists
// every finding line it is given, in order.
import { describe, expect, it } from "vitest";
import {
  buildCorrectionPrompt,
  buildHandoffPrompt,
  MAX_HANDOFF_CORRECTIONS,
} from "../../../src/domain/handoff/prompt.js";
import type { Deviation } from "../../../src/schemas/deviation.js";

const DEVIATIONS: ReadonlyArray<Deviation> = [
  { kind: "renamed", path: "src/app/csv.ts", from: "src/legacy/csv.ts" },
  { kind: "deleted", path: "src/legacy/format.ts" },
  { kind: "unplanned-created", path: "tests/fixtures/invoices/a.csv" },
  { kind: "unplanned-edited", path: "src/app/index.ts" },
  { kind: "missing-create", path: "src/app/report.ts" },
  { kind: "missing-edit", path: "docs/export.md" },
];

// A made-up schema text holding a run of three backticks, which the fence must outgrow.
const SCHEMA = '{\n  "title": "phax phase handoff",\n  "description": "```"\n}';

const COMMANDS = [
  "phax handoff justify",
  "phax handoff add",
  "phax handoff check",
  "phax handoff deviations",
];

const PROVIDERS = /claude|codex|vibe|mistral|openai|anthropic/i;

describe("buildHandoffPrompt", () => {
  const prompt = buildHandoffPrompt({ deviations: DEVIATIONS, schema: SCHEMA });

  it("names the draft and says it is filled only through phax handoff commands", () => {
    expect(prompt).toContain("`.phax-context/handoff.json`");
    expect(prompt).toContain("only through `phax handoff` commands");
  });

  it("gives the deviation count and each deviation with its kind, a rename with its old path", () => {
    expect(prompt).toContain("This phase has 6 deviations");
    expect(prompt).toContain("- renamed src/app/csv.ts (from src/legacy/csv.ts)\n");
    expect(prompt).toContain("- deleted src/legacy/format.ts\n");
    expect(prompt).toContain("- unplanned-created tests/fixtures/invoices/a.csv\n");
    expect(prompt).toContain("- unplanned-edited src/app/index.ts\n");
    expect(prompt).toContain("- missing-create src/app/report.ts\n");
    expect(prompt).toContain("- missing-edit docs/export.md\n");
  });

  it("explains justify: several paths per reason, each covered once, a rename by its new path, --replace", () => {
    expect(prompt).toContain("One reason may cover several paths, and each path is covered once.");
    expect(prompt).toContain("A rename is named by its new path.");
    expect(prompt).toContain("phax handoff justify --replace");
  });

  it("names the four commands and each add field, and asks for a check before the turn ends", () => {
    for (const command of COMMANDS) expect(prompt).toContain(command);
    for (const field of ["delivered", "decision", "location", "must-know"]) {
      expect(prompt).toContain(`phax handoff add ${field}`);
    }
    expect(prompt).toContain("Before you end your turn, run `phax handoff check`");
  });

  it("ends with the schema in a fence longer than any backtick run in it", () => {
    expect(prompt.trimEnd().endsWith(`\`\`\`\`json\n${SCHEMA}\n\`\`\`\``)).toBe(true);
  });

  it("names no provider", () => {
    expect(prompt).not.toMatch(PROVIDERS);
  });

  it("says a phase with no deviations has none, and still asks for the sections", () => {
    const none = buildHandoffPrompt({ deviations: [], schema: SCHEMA });
    expect(none).toContain("This phase has no deviations");
    expect(none).not.toContain("phax handoff justify <path>");
    expect(none).toContain('phax handoff add delivered "<text>"');
    expect(none).toContain("phax handoff check");
    expect(none).not.toMatch(PROVIDERS);
  });

  it("counts a single deviation in the singular", () => {
    const one = buildHandoffPrompt({ deviations: DEVIATIONS.slice(1, 2), schema: SCHEMA });
    expect(one).toContain("This phase has 1 deviation, already listed");
  });
});

describe("buildCorrectionPrompt", () => {
  const findings = [
    'deviation "docs/export.md" (missing-edit) is covered by no justification',
    "delivered: must not be empty",
  ];

  it("lists every finding line in order, under the draft's path", () => {
    const prompt = buildCorrectionPrompt({ findings, attempt: 1 });
    expect(prompt).toContain("`.phax-context/handoff.json`");
    expect(prompt).toContain(`- ${findings[0]}\n- ${findings[1]}\n`);
    expect(prompt).toContain(`corrective resume 1 of ${MAX_HANDOFF_CORRECTIONS}`);
    expect(prompt).toContain("phax handoff check");
    expect(prompt).not.toContain("This is the last corrective resume");
    expect(prompt).not.toMatch(PROVIDERS);
  });

  it("says on the last resume that the draft is then recorded as it stands", () => {
    const prompt = buildCorrectionPrompt({ findings, attempt: MAX_HANDOFF_CORRECTIONS });
    expect(prompt).toContain(`corrective resume 2 of 2`);
    expect(prompt).toContain("This is the last corrective resume.");
  });
});

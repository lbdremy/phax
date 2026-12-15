import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_EFFORT, DEFAULT_MODEL } from "../../src/cli/definitions/adjustPlan.js";
import { isClaudeFamily, entryFor } from "../../src/domain/routing/catalog.js";
import { DEFAULT_PROVIDER_CONFIG } from "../../src/domain/routing/defaults.js";
import { PHASE_MODEL_POLICY } from "../../src/domain/routing/phaseModelPolicy.js";
import {
  DEFAULT_AUTHORING_EFFORT,
  DEFAULT_AUTHORING_MODEL,
  DEFAULT_CODE_REVIEW_MODEL,
  DEFAULT_COMPLIANCE_REVIEW_MODEL,
  DEFAULT_DECIDE_EFFORT,
  DEFAULT_DECIDE_MODEL,
  DEFAULT_EXTRACT_MODEL,
  DEFAULT_VERDICTS_EFFORT,
  DEFAULT_VERDICTS_MODEL,
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
} from "../../src/schemas/phaxConfig.js";

// docs/model-catalog-record.md §4, the cost basis and the built-in defaults, against
// the constants in code: each job row names its pick, effort, previous value and
// a justification on the 2026-12-01 reading (ac-defaults), and every AA figure in
// §4 rests on Intelligence Index v5.0.2 (ac-one-read).

const REPO = join(import.meta.dirname, "../..");
const readRepoFile = (path: string): string => readFileSync(join(REPO, path), "utf8");

function sectionOf(doc: string, from: string, to: string): string {
  const start = doc.indexOf(`\n${from}`);
  const end = doc.indexOf(`\n${to}`, start + 1);
  expect(start, from).toBeGreaterThanOrEqual(0);
  expect(end, to).toBeGreaterThan(start);
  return doc.slice(start, end);
}

const cellsOf = (line: string): readonly string[] =>
  line
    .split("|")
    .slice(1, -1)
    .map((cell) => cell.trim());

/** The markdown table whose header row starts with `| <firstHeader>`: header and body rows. */
function tableOf(
  section: string,
  firstHeader: string,
): { readonly header: readonly string[]; readonly rows: readonly (readonly string[])[] } {
  const lines = section.split("\n");
  const start = lines.findIndex((line) => new RegExp(`^\\|\\s*${firstHeader}\\s*\\|`).test(line));
  expect(start, firstHeader).toBeGreaterThanOrEqual(0);
  const body: string[] = [];
  for (const line of lines.slice(start + 2)) {
    if (!line.startsWith("|")) break;
    body.push(line);
  }
  return { header: cellsOf(lines[start] ?? ""), rows: body.map(cellsOf) };
}

const unticked = (cell: string): string => cell.replaceAll("`", "");

// The extraction effort default is an inline literal in loadConfig's resolution.
const extractEffort = /extractPlan\?\.effort \?\? "([a-z]+)"/.exec(
  readRepoFile("src/app/loadConfig.ts"),
)?.[1];

// Each job of §4, keyed by its row's Job cell, with the default the code applies.
const DEFAULTS_IN_CODE: Readonly<Record<string, { model: string; effort: string | undefined }>> = {
  "Code review": {
    model: DEFAULT_CODE_REVIEW_MODEL,
    effort: resolveCodeReviewConfig(undefined).effort,
  },
  "Plan adjustment": { model: DEFAULT_MODEL, effort: DEFAULT_EFFORT },
  Decide: { model: DEFAULT_DECIDE_MODEL, effort: DEFAULT_DECIDE_EFFORT },
  "Decide verdicts": { model: DEFAULT_VERDICTS_MODEL, effort: DEFAULT_VERDICTS_EFFORT },
  "Compliance review": {
    model: DEFAULT_COMPLIANCE_REVIEW_MODEL,
    effort: resolveComplianceReviewConfig(undefined).effort,
  },
  "Headless authoring": { model: DEFAULT_AUTHORING_MODEL, effort: DEFAULT_AUTHORING_EFFORT },
  "Plan extraction": { model: DEFAULT_EXTRACT_MODEL, effort: extractEffort },
  "Planning skill default phase assignment": {
    model: PHASE_MODEL_POLICY.defaultAssignment.model,
    effort: PHASE_MODEL_POLICY.defaultAssignment.effort,
  },
};

const section4 = sectionOf(readRepoFile("docs/model-catalog-record.md"), "## 4.", "## 5.");
const jobs = tableOf(section4, "Job");
const costs = tableOf(section4, "Model");

describe("ac-defaults: each built-in default equals its §4 row's pick", () => {
  it("has the job table's columns", () => {
    expect(jobs.header).toEqual(["Job", "Where", "Default", "Effort", "Justification", "Previous"]);
  });

  it("has one row per built-in default, and no other", () => {
    expect(jobs.rows.map((row) => row[0])).toEqual(
      expect.arrayContaining(Object.keys(DEFAULTS_IN_CODE)),
    );
    expect(jobs.rows).toHaveLength(Object.keys(DEFAULTS_IN_CODE).length);
  });

  it("names the model and the effort the code applies", () => {
    for (const [job, where, model, effort] of jobs.rows) {
      const inCode = DEFAULTS_IN_CODE[job ?? ""];
      expect(inCode, job).toBeDefined();
      expect(unticked(model ?? ""), job).toBe(inCode?.model);
      expect(unticked(effort ?? ""), job).toBe(inCode?.effort);
      expect(where, job).toMatch(/`[A-Z_]+`/);
    }
  });

  it("names the 2026-12-01 reading, a justification and the previous value in every row", () => {
    for (const [job, , , , justification, previous] of jobs.rows) {
      expect(justification, job).toContain("2026-12-01");
      expect(justification?.length ?? 0, job).toBeGreaterThan(100);
      expect(previous, job).toMatch(/^`[a-z0-9.-]+` `[a-z]+`/);
    }
  });

  it("picks Claude models only", () => {
    for (const { model } of Object.values(DEFAULTS_IN_CODE)) {
      const location = entryFor(model, DEFAULT_PROVIDER_CONFIG);
      expect(location?.provider, model).toBe("claude-code");
      expect(location !== undefined && isClaudeFamily(location.family), model).toBe(true);
    }
  });

  it("gives headless spec and plan authoring the authoring default", () => {
    const authoring = resolveAuthoringConfig(undefined);
    expect(authoring.spec).toEqual({
      model: DEFAULT_AUTHORING_MODEL,
      effort: DEFAULT_AUTHORING_EFFORT,
    });
    expect(authoring.plan).toEqual(authoring.spec);
  });
});

describe("ac-one-read: §4's figures rest on AA v5.0.2, read 2026-12-01", () => {
  it("names Intelligence Index v5.0.2 and the reading date in the cost table's index column", () => {
    const indexColumn = costs.header.find((cell) => cell.includes("Intelligence Index"));
    expect(indexColumn).toContain("v5.0.2");
    expect(indexColumn).toContain("2026-12-01");
  });

  it("lists every active Claude entry in the cost table", () => {
    const listed = costs.rows.map((row) => unticked(row[0] ?? ""));
    const claude = Object.values(DEFAULT_PROVIDER_CONFIG.providers["claude-code"]?.families ?? {})
      .flatMap((family) => family.models)
      .filter((entry) => entry.status === "active")
      .map((entry) => entry.id);
    expect(listed).toEqual(expect.arrayContaining(claude));
  });

  it("cites v5.0.2 wherever a default's justification uses the Intelligence Index", () => {
    for (const [job, , , , justification] of jobs.rows) {
      if (justification?.includes("Intelligence Index")) {
        expect(justification, job).toContain("Intelligence Index v5.0.2");
      }
    }
  });

  it("carries no figure from an earlier read in its tables", () => {
    const tableLines = section4.split("\n").filter((line) => line.startsWith("|"));
    for (const line of tableLines) {
      expect(line).not.toMatch(/2026-(0[1-9]|1[01])-\d\d/);
      expect(line).not.toMatch(/\bscale\)/);
    }
  });
});

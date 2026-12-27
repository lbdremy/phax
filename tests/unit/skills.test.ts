import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  BEGIN_POLICY_MARKER,
  END_POLICY_MARKER,
  renderPhaseModelPolicy,
} from "../../scripts/generate-model-catalog.js";
import { defaultBundleRoot } from "../../src/cli/definitions/skills.js";
import { readTestStrategyText } from "../../src/domain/plan/testLineGrammar.js";
import { PHASE_MODEL_POLICY } from "../../src/domain/routing/phaseModelPolicy.js";

const SKILLS_DIR = join(import.meta.dirname, "../../.claude/skills");

function readSkill(name: string): string {
  return readFileSync(join(SKILLS_DIR, name), "utf-8");
}

describe("phax-planning skill — the plan contract", () => {
  const content = readSkill("phax-planning/SKILL.md");

  it("exists and is non-empty", () => {
    expect(content.length).toBeGreaterThan(0);
  });

  it("has YAML frontmatter with name and description", () => {
    expect(content).toMatch(/^---\n/);
    expect(content).toContain("name: phax-planning");
    expect(content).toMatch(/description: .+/);
  });

  it("has required headings", () => {
    expect(content).toContain("## What phax expects");
    expect(content).toContain("## Per-phase field set");
    expect(content).toContain("## Heading format");
    expect(content).toContain("## Planning constraints");
    expect(content).toContain("## Headless authoring");
  });

  it("documents extracted fields", () => {
    expect(content).toContain("planMarkdownAnchor");
    expect(content).toContain("commit.subject");
    expect(content).toContain("commit.body");
  });

  it("lists all valid model IDs", () => {
    expect(content).toContain("claude-sonnet-4-6");
    expect(content).toContain("claude-sonnet-5-5");
    expect(content).toContain("claude-sonnet-5-6");
    expect(content).toContain("claude-opus-5-6");
    expect(content).toContain("claude-opus-4-8");
    expect(content).toContain("claude-haiku-5-5");
    expect(content).toContain("claude-haiku-4-5-20251001");
    expect(content).toContain("claude-fable-5-1");
    expect(content).toContain("claude-opus-5-5");
    expect(content).toContain("`claude-opus-5`");
    expect(content).toContain("gpt-6-astra");
  });

  it("lists per-family effort values", () => {
    expect(content).toContain("claude-haiku");
    expect(content).toContain("none");
    expect(content).toContain("claude-sonnet");
    expect(content).toContain("low");
    expect(content).toContain("medium");
    expect(content).toContain("high");
    expect(content).toContain("max");
    expect(content).toContain("claude-opus");
    expect(content).toContain("xhigh");
    expect(content).toContain("ultracode");
    expect(content).toContain("mistral-medium");
    expect(content).toContain("off");
    expect(content).toContain("openai-gpt");
  });

  describe("assignment bounds", () => {
    const section = sectionOf(content, "## Assignment bounds");

    it("reads the bounds through phax architecture, even on its no-provider exit", () => {
      expect(section).toContain("Read the assignment bounds before assigning");
      expect(section).toContain("`phax architecture` prints them after the parts");
      expect(section).toContain("also when it exits 1 with its no-provider line");
    });

    it("lets the first matching bound govern, with the default as the fallback", () => {
      expect(section).toContain("The first bound that matches any file the phase plans to");
      expect(section).toContain("With no match, phax's default assignment stands in");
    });

    it("defines conformity and when a reason is due", () => {
      expect(section).toContain(
        "takes the governing bound's model at an effort inside the bound's range; with no governing bound, when it takes the default's model and effort exactly",
      );
      expect(section).toContain(
        "A conforming phase has `assignmentReason: null` and no `**Assignment reason:**` line",
      );
      expect(section).toContain("fail an unstated departure from a bound");
      expect(section).toContain("An unstated departure from the default is a warning");
    });
  });

  it("directs headless reasons into assignmentReason, never the arbitrations", () => {
    const section = sectionOf(content, "## Headless authoring");
    expect(section).toContain("assignmentReason");
    expect(section).toContain("`assignmentReason: null`");
    expect(section).toContain("preamble.technicalArbitrations");
  });

  it("no longer names the old model reason", () => {
    expect(content).not.toContain("modelReason");
    expect(content).not.toContain("**Model reason:**");
  });

  it("never lets a security loss be accepted silently", () => {
    const section = sectionOf(content, "## Security floor");
    expect(section).toContain("is always a question for the person");
    expect(section).toContain(
      "it never appears among the technical arbitrations as a loss accepted",
    );
    expect(section).toContain("`preamble.openQuestions`");
  });

  it("writes one line per guarantee on four coordinates", () => {
    const tests = sectionOf(content, "## Test strategy");
    expect(tests).toContain(
      "- <guarantee> — <size> · <technique> · <oracle> · <acceptance | in-phase>[ · <acceptance criterion id>]",
    );
    expect(tests).toContain("`phax plans lint`");
    expect(tests).toContain("phax plans overview");
  });

  it("describes testStrategy as an array of test lines in the headless section", () => {
    const section = sectionOf(content, "## Headless authoring");
    expect(section).toContain("`testStrategy`: an array of test lines");
    expect(section).toContain("{ guarantee, size, technique, oracle, loop, criterion }");
    expect(section).toContain("`criterion` null");
  });

  it("shows only test lines that read through the grammar with no departure", () => {
    const tests = sectionOf(content, "## Test strategy");
    const blocks = [...tests.matchAll(/```markdown\n([\s\S]*?)```/g)].map((m) => m[1] ?? "");
    const shown = blocks
      .join("")
      .split("\n")
      .filter((line) => !line.startsWith("- <guarantee>"))
      .join("\n");
    // The example phase sits in a code fence whose own `## phase-NN` heading would cut sectionOf short.
    const example = content.slice(content.indexOf("\n## Example well-formed phase\n"));
    const heading = "### Test strategy\n";
    const start = example.indexOf(heading);
    expect(start).toBeGreaterThan(-1);
    const end = example.indexOf("\n### Excluded scope", start);
    for (const shownText of [shown, example.slice(start + heading.length, end)]) {
      const reading = readTestStrategyText(shownText);
      expect(reading.departures).toEqual([]);
      expect(reading.lines.length).toBeGreaterThan(0);
    }
  });
});

describe("phax-planning-doctrine skill — the default planning doctrine", () => {
  const content = readSkill("phax-planning-doctrine/SKILL.md");

  describe("choosing a model and effort", () => {
    const section = sectionOf(content, "## Choosing a model and effort");

    it("writes every phase first and assigns its model last", () => {
      expect(section).toContain(
        "Cut and write every phase first. Choose its model and effort last, from what the written phase asks for.",
      );
    });

    it("carries the generated policy block", () => {
      const begin = section.indexOf(BEGIN_POLICY_MARKER);
      const end = section.indexOf(END_POLICY_MARKER);
      expect(begin).toBeGreaterThan(-1);
      expect(section.slice(begin + BEGIN_POLICY_MARKER.length, end)).toBe(
        `\n${renderPhaseModelPolicy(PHASE_MODEL_POLICY)}\n`,
      );
    });

    it("no longer makes Opus 5.5 the default phase model", () => {
      expect(content).not.toContain("The default phase model is `claude-opus-5-5`");
    });

    it("names when to go stronger and when to go lighter", () => {
      expect(section).toContain("a new state machine");
      expect(section).toContain("an adapter to a system the code does not reach yet");
      expect(section).toContain("a choice that crosses several parts of the architecture");
      expect(section).toMatch(/Lighter \(`claude-haiku-5-5`\).*a configured gate checks it/);
    });
  });

  it("no longer names the old model reason", () => {
    expect(content).not.toContain("modelReason");
    expect(content).not.toContain("**Model reason:**");
  });

  it("names no layer in the outside-in, inside-out bullets", () => {
    const doctrine = sectionOf(content, "## Outside-in, inside-out");
    const bullets = doctrine.slice(0, doctrine.indexOf("\n### "));
    expect(bullets).toContain("Plan outside-in");
    for (const word of ["view-model", "port", "adapter", "domain"]) {
      expect(bullets).not.toMatch(new RegExp(`\\b${word}\\b`, "i"));
    }
  });

  it("presents the layer chain and boundary list as the example architecture", () => {
    const example = sectionOf(content, "### One example architecture");
    expect(example).toContain("page → view-model → command → domain → port → adapter");
    expect(example).toContain("Use it only where the repository is built this way.");

    const boundaries = sectionOf(content, "### Describing a boundary");
    expect(boundaries).toMatch(/in the example\s+architecture: page\/cli\/surface → view-model/);
  });

  it("keys test defaults on the kind of code", () => {
    const tests = sectionOf(content, "## Test defaults by kind of code");
    expect(tests).toContain("Read the kind from the repository's architecture");
    expect(tests).toMatch(/\| Kind of code\s+\|/);
    expect(tests).not.toMatch(/\| Layer\s+\|/);
  });

  it("holds acceptance tests to the acceptance loop", () => {
    const section = sectionOf(content, "## What makes a good acceptance test");
    expect(section).toContain("the acceptance loop, not test-driven development");
    expect(section).toContain("**It fails for the reason it states.**");
    expect(section).toContain("**Not every test is an acceptance test.**");
  });

  it("reads the repository's architecture from `phax architecture`, or from its code and documentation", () => {
    const section = sectionOf(content, "### Read the repository's architecture first");
    expect(section).toContain("`phax architecture`");
    expect(section).toContain("exits 1");
    expect(section).toContain("README");
    expect(section).toContain("CLAUDE.md");
    expect(section).toContain("carry on");
    expect(section).toContain("not a failure of the repository");
  });

  it("keeps the comprehensive-instructions constraint", () => {
    expect(content).toContain(
      "**Comprehensive instructions.** Make sure each phase has enough detail for the\n  model and effort you picked to execute it successfully.",
    );
  });
});

describe("phax-review skill (the review contract)", () => {
  const content = readSkill("phax-review/SKILL.md");

  it("has YAML frontmatter with name and description", () => {
    expect(content).toMatch(/^---\n/);
    expect(content).toContain("name: phax-review");
    expect(content).toMatch(/description: .+/);
  });

  it("gives every finding a severity, a lens and an escape", () => {
    const finding = sectionOf(content, "## What a finding holds");
    expect(finding).toContain("**severity**");
    expect(finding).toContain("**lens**");
    expect(finding).toContain("**escape**");
    expect(finding).toContain("The escape turns a finding into a test.");
  });

  it("never edits a test to make the code pass, in an interactive review", () => {
    const session = sectionOf(content, "## With the developer");
    expect(session).toMatch(/Never edit a test to make the code\s+pass/);
  });
});

describe("phax-review-doctrine skill (the default review doctrine)", () => {
  const content = readSkill("phax-review-doctrine/SKILL.md");

  it("reviews outside-in, using the change before reading it", () => {
    const order = sectionOf(content, "## The order: outside-in");
    expect(order).toContain("1. **Use it before you read it.**");
    expect(order).toContain("2. **Acceptance criteria, then their tests.**");
    expect(order).toMatch(/Read the test against the criterion's\s+text, not against the code\./);
  });

  it("aims at the tests' blind spots, one escape id each", () => {
    const blind = sectionOf(content, "## Aim at what the tests cannot see");
    for (const id of [
      "wrong-oracle",
      "same-author",
      "weakened",
      "fake-drift",
      "unexplored-input",
      "omission",
      "untestable",
    ]) {
      expect(blind).toContain(`| \`${id}\` |`);
    }
  });
});

describe("phax-spec skill — surface summary", () => {
  const content = readSkill("phax-spec/SKILL.md");

  it("lists the surface summary in the sidecar field table and defines it once (ac-skill)", () => {
    expect(content).toContain(
      "| `surface`            | `[{ surface, summary, binding, before, after }]`",
    );
    const lines = content.split("\n");
    const good = lines.filter((line) => line.startsWith("Good:"));
    const bad = lines.filter((line) => line.startsWith("Bad:"));
    expect(good).toHaveLength(1);
    expect(bad).toHaveLength(1);
    const surface = sectionOf(content, "## Surface — the consumption contract");
    expect(surface).toContain(good[0]);
    expect(surface).toContain(bad[0]);
  });

  it("shows a Summary line directly under a §6 element heading in the template (ac-template)", () => {
    const template = content.slice(
      content.indexOf("## 6. Surface"),
      content.indexOf("## 7. Non-goals"),
    );
    expect(template).toMatch(/^### <kind>: <name> — normative \| indicative\n\nSummary: .+\n/m);
  });
});

// The text from `heading` up to the next heading of the same or a higher level.
function sectionOf(content: string, heading: string): string {
  const start = content.indexOf(`\n${heading}\n`);
  if (start === -1) throw new Error(`SKILL.md has no ${heading} section`);
  const level = heading.indexOf(" ");
  const rest = content.slice(start + heading.length + 2);
  const next = rest.search(new RegExp(`\\n#{1,${level}} `));
  return next === -1 ? rest : rest.slice(0, next);
}

describe("defaultBundleRoot", () => {
  it("names the bundled skills tree, which holds phax-review/SKILL.md", () => {
    expect(existsSync(join(defaultBundleRoot(), "phax-review", "SKILL.md"))).toBe(true);
  });

  // A spec, plan or review session reads the contract and the default doctrine from the bundle.
  it("holds each authoring and review contract and its default doctrine, all shipped in the package", () => {
    const pkg = Schema.decodeUnknownSync(Schema.Struct({ files: Schema.Array(Schema.String) }))(
      JSON.parse(readFileSync(join(import.meta.dirname, "../../package.json"), "utf-8")),
    );
    for (const skill of [
      "phax-spec",
      "phax-spec-doctrine",
      "phax-planning",
      "phax-planning-doctrine",
      "phax-review",
      "phax-review-doctrine",
    ]) {
      expect(existsSync(join(defaultBundleRoot(), skill, "SKILL.md"))).toBe(true);
      expect(pkg.files).toContain(`.claude/skills/${skill}`);
    }
  });
});

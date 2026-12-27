import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { headlessContract } from "../../src/domain/doctrine/contract.js";
import { sessionInstructions } from "../../src/domain/doctrine/instructions.js";
import {
  AUTHORING_PROMPT_FILENAME,
  buildAuthoringPrompt,
  renderGateProfileList,
} from "../../src/domain/authoring/prompt.js";
import type { SpecCriteria } from "../../src/domain/plan/criterionCoverage.js";
import { buildRevisePrompt } from "../../src/domain/revise/prompt.js";
import { GATE_PROFILES, GATE_PROFILE_SECTION } from "../helpers/gateProfilePrompt.js";
import { PLAN } from "./decide/verdictsFixtures.js";

const JSON_SCHEMA = { title: "phax spec document (experimental)", type: "object" };

function specPrompt(): string {
  return buildAuthoringPrompt({
    kind: "spec",
    instructions: "# phax-spec\n\nSKILL-TEXT-MARKER\n",
    jsonSchema: JSON_SCHEMA,
    brief: "BRIEF-MARKER: prune archived runs.",
    sourceSpec: null,
    completesSpec: null,
    slug: "plan-prune",
    architectureProvider: null,
    assignmentBounds: null,
    acceptanceProvider: null,
    gateProfiles: null,
  });
}

const SPEC_PATH = "docs/specs/2609091412-plan-prune.md";
const CRITERIA: SpecCriteria = {
  kind: "criteria",
  spec: SPEC_PATH,
  slug: "plan-prune",
  criteria: [
    { id: "ac-prune", name: "Pruning frees the slug" },
    { id: "ac-keep", name: "A live run is kept" },
  ],
};

function planPrompt(
  completesSpec: boolean,
  architectureProvider = false,
  assignmentBounds = false,
  acceptanceProvider = false,
  criteria: SpecCriteria = CRITERIA,
): string {
  return buildAuthoringPrompt({
    kind: "plan",
    instructions: "# phax-planning\n",
    jsonSchema: { title: "phax plan document (experimental)" },
    brief: "BRIEF-MARKER",
    sourceSpec: {
      path: SPEC_PATH,
      markdown: "---\nstatus: Approved\n---\n# SPEC-BODY-MARKER\n",
      criteria,
    },
    completesSpec,
    slug: "plan-prune",
    architectureProvider,
    assignmentBounds,
    acceptanceProvider,
    gateProfiles: GATE_PROFILES,
  });
}

describe("buildAuthoringPrompt", () => {
  it("names the session's prompt file", () => {
    expect(AUTHORING_PROMPT_FILENAME).toBe("prompt.md");
  });

  it("contains the instructions, the JSON Schema and the brief, in that order", () => {
    const prompt = specPrompt();
    const skill = prompt.indexOf("SKILL-TEXT-MARKER");
    const schema = prompt.indexOf('"title": "phax spec document (experimental)"');
    const brief = prompt.indexOf("BRIEF-MARKER");

    expect(skill).toBeGreaterThanOrEqual(0);
    expect(schema).toBeGreaterThan(skill);
    expect(brief).toBeGreaterThan(schema);
  });

  it("states the JSON-only output contract before the schema", () => {
    const prompt = specPrompt();
    const contract = prompt.indexOf("Return ONLY a JSON object");

    expect(contract).toBeGreaterThan(prompt.indexOf("SKILL-TEXT-MARKER"));
    expect(contract).toBeLessThan(prompt.indexOf('"title": "phax spec document'));
    expect(prompt).toContain("No code fences");
    expect(prompt).toContain("Write no files");
    expect(prompt).toContain("final message");
  });

  it("is deterministic", () => {
    expect(specPrompt()).toBe(specPrompt());
  });

  it("a spec prompt carries no source spec", () => {
    expect(specPrompt()).not.toContain("Source spec");
  });

  it("a spec prompt says nothing of completesSpec", () => {
    expect(specPrompt()).not.toContain("completesSpec");
  });

  it("a plan prompt includes the source spec between the schema and the brief", () => {
    const prompt = planPrompt(true);
    const schema = prompt.indexOf('"title": "phax plan document (experimental)"');
    const spec = prompt.indexOf("SPEC-BODY-MARKER");
    const brief = prompt.indexOf("BRIEF-MARKER");

    expect(spec).toBeGreaterThan(schema);
    expect(brief).toBeGreaterThan(spec);
    expect(prompt).toContain("Set `sourceSpec` to `docs/specs/2609091412-plan-prune.md`");
  });

  it("a plan prompt with a source spec states completesSpec: true (--last) or false (--not-last)", () => {
    expect(planPrompt(true)).toContain("- Set `completesSpec` to `true`.");
    expect(planPrompt(false)).toContain("- Set `completesSpec` to `false`.");
    expect(planPrompt(false)).not.toContain("`completesSpec` to `true`");
  });

  it("a spec prompt asks for an empty arbitratedQuestions, before the schema", () => {
    const prompt = specPrompt();
    const line =
      "- Set `arbitratedQuestions` to `[]`: an authoring session leaves every question open, in `openQuestions`.";
    expect(prompt).toContain(line);
    expect(prompt.indexOf(line)).toBeLessThan(prompt.indexOf('"title": "phax spec document'));
    expect(prompt).not.toContain("preamble.openQuestions");
  });

  it("a plan prompt invites open questions in the spec's shape, keeps settled arbitrations prose and arbitrates none, before the schema", () => {
    for (const prompt of [planPrompt(true), planPrompt(false)]) {
      const invite =
        "- Leave each technical arbitration you cannot settle as an open question in `preamble.openQuestions`, in the same shape as a spec's: `id`, `question`, `options` (each with `id`, `label` and `abandons`), `recommendation` naming one option id, and `rationale`. The operator answers them before the plan is approved.";
      expect(prompt).toContain(invite);
      expect(prompt).toContain(
        "- Settled arbitrations stay prose in `preamble.technicalArbitrations`.",
      );
      expect(prompt).toContain(
        "- Set `preamble.arbitratedQuestions` to `[]`: an authoring session arbitrates no question.",
      );
      expect(prompt).not.toContain("Set `preamble.openQuestions`");
      expect(prompt).not.toContain("an authoring session leaves every question open");
      expect(prompt.indexOf(invite)).toBeLessThan(prompt.indexOf('"title": "phax plan document'));
    }
  });

  it("a plan prompt states whether an acceptance provider is configured, a spec prompt neither", () => {
    expect(planPrompt(true, false, false, true)).toContain(
      '- An acceptance provider is configured ("acceptance" in phax config): you may declare an acceptance phase and its passing phase, under the contract\'s acceptance rules.',
    );
    expect(planPrompt(true, false, false, false)).toContain(
      "- No acceptance provider is configured: declare no acceptance phase; every phase's `acceptance` is null.",
    );
    expect(specPrompt()).not.toContain("acceptance provider");
  });

  it("places the acceptance bullet right after the architecture bullet", () => {
    const lines = planPrompt(true, false, false, true).split("\n");
    const architecture = lines.findIndex((l) => l.includes("No architecture provider"));
    expect(lines[architecture + 1]).toContain("An acceptance provider is configured");
  });

  it("names no decide command", () => {
    for (const prompt of [specPrompt(), planPrompt(true)]) {
      expect(prompt).not.toContain("decide");
    }
  });

  it("a plan prompt without a source spec asks for a null sourceSpec and completesSpec", () => {
    const prompt = buildAuthoringPrompt({
      kind: "plan",
      instructions: "# phax-planning\n",
      jsonSchema: {},
      brief: "brief",
      sourceSpec: null,
      completesSpec: null,
      slug: "catalog-refresh",
      architectureProvider: false,
      assignmentBounds: false,
      acceptanceProvider: false,
      gateProfiles: GATE_PROFILES,
    });

    expect(prompt).toContain("Set `sourceSpec` to null");
    expect(prompt).toContain("- Set `completesSpec` to null: this plan has no source spec.");
    expect(prompt).toContain(
      "- Set every test line's `criterion` to null: this plan has no source spec.",
    );
    expect(prompt).not.toContain("## Source spec");
  });

  it("a plan prompt lists the source spec's criterion ids and names after the spec, before the brief", () => {
    const prompt = planPrompt(true);
    const heading = prompt.indexOf(
      `## Source spec acceptance criteria (${SPEC_PATH}, ids from its JSON sidecar)`,
    );

    expect(heading).toBeGreaterThan(prompt.indexOf("SPEC-BODY-MARKER"));
    expect(prompt.indexOf("BRIEF-MARKER")).toBeGreaterThan(heading);
    expect(prompt.slice(heading)).toContain(
      "\n\n- `ac-prune` — Pruning frees the slug\n- `ac-keep` — A live run is kept\n",
    );
  });

  it("a plan prompt asks for the id on each line that proves a criterion, in the output contract", () => {
    const prompt = planPrompt(true);
    const line =
      "- On each test line that proves one of the source spec's acceptance criteria, set `criterion` to that criterion's id, from the list under \"Source spec acceptance criteria\" below; a line that proves none has `criterion` null.";

    expect(prompt).toContain(line);
    expect(prompt.indexOf(line)).toBeLessThan(prompt.indexOf('"title": "phax plan document'));
  });

  it("a plan prompt whose source spec has no sidecar says so and lists no criterion", () => {
    const prompt = planPrompt(true, false, false, false, {
      kind: "no-criterion-ids",
      spec: SPEC_PATH,
      reason: "no-sidecar",
      message: `source spec ${SPEC_PATH} has no JSON sidecar: no criterion id is checked`,
    });

    expect(prompt).toContain(
      "- The source spec has no JSON sidecar, so its acceptance criteria carry no id: set every test line's `criterion` to null.",
    );
    expect(prompt).not.toContain("## Source spec acceptance criteria");
    expect(prompt).not.toContain("On each test line that proves");
  });

  it("a plan prompt whose source spec's sidecar cannot be read names why", () => {
    const message =
      "source spec sidecar docs/specs/x.json cannot be read (bad JSON): no criterion id is checked";
    const prompt = planPrompt(true, false, false, false, {
      kind: "no-criterion-ids",
      spec: SPEC_PATH,
      reason: "unreadable",
      message,
    });

    expect(prompt).toContain(
      `- The source spec's criterion ids cannot be read (${message}): set every test line's \`criterion\` to null.`,
    );
    expect(prompt).not.toContain("## Source spec acceptance criteria");
  });

  it("a plan prompt with a provider tells the planner to run phax architecture, before the output contract", () => {
    const prompt = planPrompt(true, true);
    const line = prompt.indexOf(
      "- An architecture provider is configured: before cutting phases and assigning models, run `phax architecture` (or `phax architecture <path>...` for the parts the plan touches) and plan against its answer.",
    );

    expect(line).toBeGreaterThan(prompt.indexOf("You are authoring the plan"));
    expect(line).toBeLessThan(prompt.indexOf("- Return ONLY"));
    expect(prompt).not.toContain("No architecture provider is configured");
  });

  it("a plan prompt without a provider says so and does not ask to run the command", () => {
    const prompt = planPrompt(true, false);

    expect(prompt).toContain(
      "- No architecture provider is configured: do not run `phax architecture`; read the architecture from the code and its documentation (README, CLAUDE.md or equivalent).",
    );
    expect(prompt).not.toContain("An architecture provider is configured");
    expect(prompt.indexOf("No architecture provider")).toBeLessThan(
      prompt.indexOf("- Return ONLY"),
    );
  });

  it("a plan prompt with a provider and bounds adds the sentence about the bounds", () => {
    const prompt = planPrompt(true, true, true);

    expect(prompt).toContain(
      "and plan against its answer. It lists the assignment bounds (phax.json `assignments`) after the parts: assign each phase against them.\n",
    );
    expect(prompt).not.toContain("No architecture provider is configured");
  });

  it("a plan prompt with bounds and no provider sends the planner to the command", () => {
    const prompt = planPrompt(true, false, true);
    const line = prompt.indexOf("- Assignment bounds are declared (phax.json `assignments`)");

    expect(prompt).toContain(
      "- Assignment bounds are declared (phax.json `assignments`), and no architecture provider is configured: before cutting phases and assigning models, run `phax architecture`. It exits 1 with its no-provider line, then lists the bounds; read the architecture from the code and its documentation (README, CLAUDE.md or equivalent).",
    );
    expect(line).toBeLessThan(prompt.indexOf("- Return ONLY"));
    expect(prompt).not.toContain("do not run `phax architecture`");
  });

  it("lists no bound in any plan prompt", () => {
    for (const prompt of [planPrompt(true, true, true), planPrompt(true, false, true)]) {
      expect(prompt).not.toContain("assignments[");
      expect(prompt).not.toContain("globs `");
    }
  });

  it("a spec prompt carries no architecture statement", () => {
    expect(specPrompt()).not.toMatch(/architecture provider|phax architecture/);
  });

  it("a plan prompt lists every profile with each step's firing and command", () => {
    // After the JSON Schema section, before the source spec.
    expect(planPrompt(true)).toContain(
      `"title": "phax plan document (experimental)"\n}\n\n${GATE_PROFILE_SECTION}\n\n## Source spec (`,
    );
  });

  it("a spec prompt carries no gate-profile section", () => {
    expect(specPrompt()).not.toMatch(/Gate profile|gateProfile/);
  });

  it("an empty profile set renders its none line", () => {
    expect(renderGateProfileList([])).toBe("(none: phax.json defines no gate profile)");
  });

  it("states in both kinds' output contract that other is reserved", () => {
    const sentence =
      "`other` is a reserved id, implicit on every question: never list an option with the id `other`, and never recommend it.";
    for (const prompt of [specPrompt(), planPrompt(true)]) {
      const at = prompt.indexOf(sentence);
      expect(at).toBeGreaterThan(prompt.indexOf("Return ONLY a JSON object"));
      expect(at).toBeLessThan(prompt.search(/^## .* JSON Schema$/m));
    }
  });
});

// The spec instructions as the CLI builds them from the bundle: the headless phax-spec contract,
// the contract-wins sentence, then the default spec doctrine.
const SKILLS_DIR = join(import.meta.dirname, "../../.claude/skills");
const readSkill = (name: string): string =>
  readFileSync(join(SKILLS_DIR, name, "SKILL.md"), "utf-8");

function bundledSpecPrompt(): string {
  const contract = headlessContract(readSkill("phax-spec"));
  if (Result.isFailure(contract)) throw new Error(contract.failure);
  return buildAuthoringPrompt({
    kind: "spec",
    instructions: sessionInstructions({
      contract: contract.success,
      doctrine: {
        kind: "default",
        name: "phax-spec-doctrine",
        text: readSkill("phax-spec-doctrine"),
      },
    }),
    jsonSchema: JSON_SCHEMA,
    brief: "BRIEF-MARKER",
    sourceSpec: null,
    completesSpec: null,
    slug: "plan-prune",
    architectureProvider: null,
    assignmentBounds: null,
    acceptanceProvider: null,
    gateProfiles: null,
  });
}

describe("the headless spec prompt built from the bundle", () => {
  const prompt = bundledSpecPrompt();
  const doctrineHeading = "# Doctrine — default (`phax-spec-doctrine`)";
  const winsLine =
    "Where the doctrine or the session doctrine file contradicts the contract, the contract applies.";

  it("starts with the contract and holds its rules before the doctrine", () => {
    expect(prompt.startsWith("# Contract\n")).toBe(true);
    // Rules wrap across lines in the skill: compare with every run of whitespace as one space.
    const flat = prompt.replace(/\s+/g, " ");
    const doctrine = flat.indexOf(doctrineHeading);
    expect(doctrine).toBeGreaterThan(0);
    for (const rule of [
      "every requirement is referenced by at least one criterion",
      "An option whose loss weakens a security boundary is always a question for the person",
      "`other` is a reserved option id",
    ]) {
      const at = flat.indexOf(rule);
      expect(at, rule).toBeGreaterThan(0);
      expect(at, rule).toBeLessThan(doctrine);
    }
  });

  // ac-contract-wins: after the contract, before the doctrine.
  it("states that the contract wins, after the contract and before the doctrine", () => {
    const wins = prompt.indexOf(winsLine);
    expect(wins).toBeGreaterThan(prompt.indexOf("## Security floor"));
    expect(wins).toBeLessThan(prompt.indexOf(doctrineHeading));
    expect(prompt.indexOf(doctrineHeading)).toBeLessThan(prompt.indexOf("## Brief"));
  });

  // ac-no-layout: none of the Markdown layout reaches a headless session.
  it("holds no frontmatter block, Context skeleton, §9 Markdown format or worked example", () => {
    expect(prompt).not.toContain("status: Draft | Approved | Abandoned | Completed");
    expect(prompt).not.toMatch(/^## 1\. Context$/m);
    expect(prompt).not.toContain("Recommendation: <option id> — <rationale>");
    expect(prompt).not.toContain("# Push Branch and Create Pull Request");
    expect(prompt).not.toContain("<!-- BEGIN layout -->");
    expect(prompt).not.toContain("name: phax-spec\n");
  });

  it("sends the default spec doctrine verbatim", () => {
    expect(prompt).toContain(`${doctrineHeading}\n\n${readSkill("phax-spec-doctrine").trimEnd()}`);
  });
});

// The plan instructions as the CLI builds them from the bundle: the headless phax-planning
// contract, the contract-wins sentence, then the default planning doctrine.
function bundledPlanInstructions(): string {
  const contract = headlessContract(readSkill("phax-planning"));
  if (Result.isFailure(contract)) throw new Error(contract.failure);
  return sessionInstructions({
    contract: contract.success,
    doctrine: {
      kind: "default",
      name: "phax-planning-doctrine",
      text: readSkill("phax-planning-doctrine"),
    },
  });
}

describe("the headless plan prompts built from the bundle", () => {
  const instructions = bundledPlanInstructions();
  const authoring = buildAuthoringPrompt({
    kind: "plan",
    instructions,
    jsonSchema: JSON_SCHEMA,
    brief: "BRIEF-MARKER",
    sourceSpec: null,
    completesSpec: null,
    slug: "plan-prune",
    architectureProvider: false,
    assignmentBounds: false,
    acceptanceProvider: true,
    gateProfiles: GATE_PROFILES,
  });
  const revise = buildRevisePrompt({
    kind: "plan",
    artifactPath: "docs/plans/2610250900-log-rotation-plan.md",
    session: "new",
    instructions,
    brief: null,
    document: PLAN,
    amendment: "AMENDMENT-MARKER",
    schemaUrl: "https://example.test/plan-document.json",
    gateProfiles: GATE_PROFILES,
  });
  const doctrineHeading = "# Doctrine — default (`phax-planning-doctrine`)";
  const winsLine =
    "Where the doctrine or the session doctrine file contradicts the contract, the contract applies.";

  // ac-contract-rules, ac-security-floor-plan: the §5.7 rules and the floor, before the doctrine.
  it("starts with the contract and holds its rules and the security floor before the doctrine", () => {
    expect(authoring.startsWith("# Contract\n")).toBe(true);
    const flat = authoring.replace(/\s+/g, " ");
    const doctrine = flat.indexOf(doctrineHeading);
    expect(doctrine).toBeGreaterThan(0);
    for (const rule of [
      "Each acceptance test file is one of its phase's planned files",
      "Declare every skill file the phase writes",
      "A phase outside its governing bound says why: its `assignmentReason`",
      "A criterion id is never `acceptance`, `in-phase` (the test-line loop words) or the retired `oracle`",
      "Never instruct a phase to approve, complete or abandon an artifact, or to run, resume, archive or publish.",
      "An option whose loss weakens a security boundary is always a question for the person: it stays open even when only one option seems viable",
      "a credential or token within reach.",
    ]) {
      const at = flat.indexOf(rule);
      expect(at, rule).toBeGreaterThan(0);
      expect(at, rule).toBeLessThan(doctrine);
    }
  });

  it("states that the contract wins, after the contract and before the doctrine", () => {
    for (const prompt of [authoring, revise]) {
      const wins = prompt.indexOf(winsLine);
      expect(wins).toBeGreaterThan(prompt.indexOf("## Security floor"));
      expect(wins).toBeLessThan(prompt.indexOf(doctrineHeading));
    }
    expect(authoring.indexOf(doctrineHeading)).toBeLessThan(authoring.indexOf("## Brief"));
  });

  it("sends the model catalog in the contract and the model policy in the doctrine", () => {
    const doctrine = authoring.indexOf(doctrineHeading);
    expect(authoring.indexOf("<!-- BEGIN generated: model-catalog -->")).toBeGreaterThan(0);
    expect(authoring.indexOf("<!-- BEGIN generated: model-catalog -->")).toBeLessThan(doctrine);
    expect(authoring.indexOf("<!-- BEGIN generated: phase-model-policy -->")).toBeGreaterThan(
      doctrine,
    );
  });

  // ac-no-layout: none of the plan's Markdown layout reaches a headless plan session.
  it("holds no frontmatter block, phase skeleton or worked example, new or revised", () => {
    for (const prompt of [authoring, revise]) {
      expect(prompt).not.toContain("completes-spec: false");
      expect(prompt).not.toMatch(/^## phase-NN — <Title> \{#phase-NN-<slug>\}$/m);
      expect(prompt).not.toContain("<Objective — one short paragraph");
      expect(prompt).not.toContain("## phase-03 — Run folder model and atomic writes");
      expect(prompt).not.toContain("<!-- BEGIN layout -->");
      expect(prompt).not.toContain("name: phax-planning\n");
    }
  });

  it("sends the default planning doctrine verbatim", () => {
    expect(authoring).toContain(
      `${doctrineHeading}\n\n${readSkill("phax-planning-doctrine").trimEnd()}`,
    );
  });

  it("names no section of a skill in the acceptance line", () => {
    const line = authoring.split("\n").find((l) => l.includes("An acceptance provider is"));
    expect(line).toBeDefined();
    expect(line).not.toMatch(/section/);
  });
});

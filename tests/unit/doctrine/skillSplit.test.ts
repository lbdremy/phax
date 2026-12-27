// The split of each kind's skill into a contract (phax's, with its Markdown layout between
// layout markers) and a default doctrine (phax's habits, which a project may replace). What can
// be checked mechanically is checked here, kind by kind; the triage of every block of the old
// skills is in docs/briefs/customizable-authoring-skills-triage.md.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import {
  BEGIN_MARKER,
  BEGIN_POLICY_MARKER,
  END_MARKER,
  END_POLICY_MARKER,
  renderCatalogTable,
} from "../../../scripts/generate-model-catalog.js";
import { buildAuthoringPrompt } from "../../../src/domain/authoring/prompt.js";
import { headlessContract } from "../../../src/domain/doctrine/contract.js";
import { buildRevisePrompt } from "../../../src/domain/revise/prompt.js";
import { DEFAULT_PROVIDER_CONFIG } from "../../../src/domain/routing/defaults.js";
import { answerJsonSchema } from "../../../src/schemas/answerSchemas.js";
import { PLAN, SPEC } from "../decide/verdictsFixtures.js";

const SKILLS_DIR = join(import.meta.dirname, "../../../.claude/skills");

const readSkill = (name: string): string =>
  readFileSync(join(SKILLS_DIR, name, "SKILL.md"), "utf-8");

/** Every run of whitespace as one space: a rule may wrap anywhere in the skill. */
const flat = (text: string): string => text.replace(/\s+/g, " ");

function headless(name: string): string {
  const result = headlessContract(readSkill(name));
  if (Result.isFailure(result)) throw new Error(`${name}: ${result.failure}`);
  return result.success;
}

/** The text of each Markdown heading outside fenced blocks, without its `#`s. */
function headingsOf(text: string): string[] {
  const headings: string[] = [];
  let fenced = false;
  for (const line of text.split("\n")) {
    if (line.trimStart().startsWith("```")) fenced = !fenced;
    else if (!fenced && /^#{1,6} /.test(line)) headings.push(line.replace(/^#+ /, "").trim());
  }
  return headings;
}

/** The non-blank lines that are neither a heading, a fence line nor a frontmatter delimiter. */
function proseLines(text: string): Set<string> {
  return new Set(
    text
      .split("\n")
      .map((line) => line.trim())
      .filter(
        (line) => line !== "" && line !== "---" && !line.startsWith("#") && !line.startsWith("```"),
      ),
  );
}

// The security floor, in the sentences phases 03 and 11 reuse for the plan and decide contracts.
const SECURITY_FLOOR_SENTENCE =
  "An option whose loss weakens a security boundary is always a question for the person: it stays open even when only one option seems viable, and it is never a settled arbitration or a loss accepted in silence.";
const SECURITY_LOSSES = [
  "a command granted to a session;",
  "a wider write scope;",
  "a wider sandbox or network path;",
  "a process that runs outside the sandbox;",
  "a file an agent can edit that decides what another command runs;",
  "a credential or token within reach.",
];

interface KindSplit {
  readonly contractSkill: string;
  readonly doctrineSkill: string;
  readonly projectDoctrine: string;
  /** The work the pointer paragraph names: `writing a spec`, `writing a plan`. */
  readonly work: string;
  /** Whether the contract states the security floor: every kind that settles an option does. */
  readonly securityFloor: boolean;
  /** Binding rules the headless contract states, as phrases (whitespace flattened). */
  readonly rules: readonly string[];
  /** Fragments of the layout blocks: in the whole skill, never in the headless contract. */
  readonly layout: readonly (string | RegExp)[];
}

const SPEC_SPLIT: KindSplit = {
  contractSkill: "phax-spec",
  doctrineSkill: "phax-spec-doctrine",
  projectDoctrine: ".phax/doctrine/spec.md",
  work: "writing a spec",
  securityFloor: true,
  rules: [
    // ac-spec-contract-rules: traceability.
    "Every §5 requirement is referenced by at least one acceptance criterion.",
    "every requirement is referenced by at least one criterion",
    "every acceptance criterion's `refs` names existing requirement `id`s",
    // ac-spec-contract-rules: `other` is reserved.
    "`other` is a reserved option id, implicit on every question: never list an option with the id `other`, and never recommend it.",
    // The sections and what each holds.
    "**§1 Context** —",
    "**§2 Problem** —",
    "**§3 Product goal** —",
    "**§4 Terminology** —",
    "**§5 Functional requirements** —",
    "**§6 Surface** —",
    "**§7 Non-goals** —",
    "**§8 Acceptance criteria** —",
    "**§9 Open questions** —",
    "**§9b Arbitrated questions** —",
    "**§10 Implementation-planning note** —",
    "**§11 Docs page** —",
    // EARS, the surface kinds and the summary.
    "Every requirement in §5 must follow one of the five EARS",
    "prefixed by one of `cli: `, `config: `, `file: `, `api: `, `package: `, `internal: `",
    "Every surface element carries a `summary`",
    // The criterion id rule.
    "A criterion id cannot be `acceptance` or `in-phase`",
  ],
  layout: [
    "status: Draft | Approved | Abandoned | Completed",
    /^## 1\. Context$/m,
    "Recommendation: <option id> — <rationale>",
    "Decision: <option id> — by operator (<name>), <YYYY-MM-DD>",
    "# Push Branch and Create Pull Request",
    // What phax does itself for a headless spec: its status, its approval and its file name.
    "Draft ──▶ Approved ──▶ Completed",
    "**Approval needs an empty `## 9. Open questions` section.**",
    "Never compute the stamp yourself.",
  ],
};

const PLAN_SPLIT: KindSplit = {
  contractSkill: "phax-planning",
  doctrineSkill: "phax-planning-doctrine",
  projectDoctrine: ".phax/doctrine/plan.md",
  work: "writing a plan",
  securityFloor: true,
  rules: [
    // ac-contract-rules (§5.7): an acceptance test file is one of its phase's planned files.
    "**Each acceptance test file is one of its phase's planned files** to create or edit",
    // ac-contract-rules (§5.7): a skill file must be declared editable.
    "a secure phase can write a `.claude/skills/...` file only when that exact file is listed in the phase's planned-file sections. Declare every skill file the phase writes",
    // ac-contract-rules (§5.7): a phase outside its assignment bound gives an `assignmentReason`.
    "A phase outside its governing bound says why: its `assignmentReason` (headless)",
    // ac-contract-rules (§5.7): a criterion id is not a test-line loop word.
    "**A criterion id is never `acceptance`, `in-phase` (the test-line loop words) or the retired `oracle`**",
    // ac-contract-rules (§5.7): no phase runs a lifecycle command.
    "**No phax lifecycle commands in a phase.**",
    "Never instruct a phase to approve, complete or abandon an artifact, or to run, resume, archive or publish.",
    // The security floor, for a plan.
    "Headless, it goes in `preamble.openQuestions`, never in `preamble.technicalArbitrations`",
    // Planned files, their reconciliation and their order.
    "Each phase declares the files it expects to touch.",
    "a file to create does not exist before its phase, and a file to edit exists or an earlier phase creates it",
    "A plan that declares skill files must be run with `phax run --allow-skill-edits`",
    // Acceptance and interactive phases.
    "**Declare one only when an `acceptance` provider is configured.**",
    "Removing the markers is its only change to the acceptance test files.",
    "one phase passes one acceptance phase",
    "**It plans no file to create or edit.**",
    "It is never the first phase (no earlier phase has set a pattern), never the last",
    // The test line's grammar and its coordinates.
    "- <guarantee> — <size> · <technique> · <oracle> · <acceptance | in-phase>[ · <acceptance criterion id>]",
    "**Size — what the test touches.**",
    "**Where — which loop owns the test.**",
    "Separators are exactly ` — ` (U+2014) and ` · ` (U+00B7)",
    "**A line in the `acceptance` loop sits only on an acceptance phase**",
    // Questions, the catalog, the assignment and the run-level declarations.
    "**An arbitration you cannot settle stays an open question**",
    "**`other` is a reserved option id**",
    "the run-start preflight rejects any phase whose id or effort is not listed here",
    "A conforming phase has `assignmentReason: null` and no `**Assignment reason:**` line.",
    "Every plan declares, before its first phase, exactly one gate profile of `phax.json`",
    "The preflight check in `phax run` fails the run early",
    "**A phase reads its own section.**",
    "**Briefs are already in the prompt.**",
    // The headless answer.
    "**The JSON object is your final message**",
    "`testStrategy`: an array of test lines `{ guarantee, size, technique, oracle, loop, criterion }`",
    "Never put a reason in `preamble.technicalArbitrations`.",
  ],
  layout: [
    // The frontmatter block, and what phax does itself for a headless plan: its file name, its
    // status and its approval.
    "completes-spec: false",
    "Never compute the stamp yourself.",
    "Extraction is never gated, so a `Draft` still extracts for preview.",
    "with its Decision block, into the arbitrated section",
    // The phase section skeleton, the heading format and the field-location table.
    /^## phase-NN — <Title> \{#phase-NN-<slug>\}$/m,
    "The anchor must be on the same line as the heading.",
    /\| Location in section\s+\|/,
    "`**Acceptance phase:** passed by phase-NN`",
    "```markdown\n## Gate profile\n\n`standard`\n```",
    "## Required PHAX security configuration changes\n\nThis plan requires",
    // The Markdown extraction and the lint a person runs by hand.
    "**Deterministic first.**",
    "A `Draft` plan lints like any other",
    // The worked example.
    "## phase-03 — Run folder model and atomic writes",
  ],
};

const REVIEW_SPLIT: KindSplit = {
  contractSkill: "phax-review",
  doctrineSkill: "phax-review-doctrine",
  projectDoctrine: ".phax/doctrine/review.md",
  work: "reviewing a run",
  // A review settles no option: it has no question to keep open for a person.
  securityFloor: false,
  rules: [
    // The finding's fields.
    "One finding per cause; findings that share a cause are one finding.",
    "- **where**: the file and line, or the surface",
    "- **what is wrong, for whom**:",
    "- **severity**: how much it matters",
    "- **lens**: the part of the change it concerns",
    "- **escape**: why the run's tests did not catch it",
    "- **criterion**: the acceptance criterion it touches, when one does;",
    "- **suggestion**: what would fix it.",
    "The escape turns a finding into a test.",
    "(`<guarantee> — <size> · <technique> · <oracle> · <loop>`)",
    "A `weakened` finding names the fix attempt that weakened the test.",
    // Each severity, lens and escape value with its meaning.
    "The scale of `phax-decide-review`:",
    "- `bug`: incorrect behaviour.",
    "- `deviation`: a departure from the spec or the plan.",
    "- `concern`: a risk, a missing test, a security point.",
    "- `info`: style, preference.",
    "- `surface`: what the change's user meets",
    "- `acceptance`: the spec's acceptance criteria and the tests that assert them.",
    "- `boundary`: where the change meets what it does not own",
    "- `core`: invariants and state transitions",
    "- `edge`: adapters and side effects",
    "- `tests`: the tests themselves, as code that judges the change.",
    "- `architecture`: the repository's architecture and its boundaries.",
    "- `docs`: what the docs, the help text and the README claim, against the behaviour.",
    "- `wrong-oracle`: a test compares with what its author believed. A frozen acceptance test whose oracle is wrong passes the whole run.",
    "- `same-author`: an `in-phase` test is written by the agent that wrote the code, with the same misreading.",
    "- `weakened`: under a failing gate, a fix attempt may delete an assertion, skip a test or widen a matcher.",
    "- `fake-drift`: a small test runs against a fake; nothing binds the fake to the real adapter.",
    "- `unexplored-input`: an example covers the points chosen; a property covers what its generator produces.",
    "- `omission`: a test cannot fail on what nobody wrote.",
    "- `untestable`: no assertion reaches it.",
    // The doctrine in force is the one the run's base holds.
    "phax reads the project doctrine as the run's base holds it, never as a phase of the run left it",
  ],
  layout: [
    // What only an interactive review needs: the developer in the session.
    "## With the developer",
    /the developer takes part and owns every change/,
    /apply one only when the developer confirms it/,
    /Never edit a test to make the code\s+pass/,
  ],
};

const has = (text: string, fragment: string | RegExp): boolean =>
  typeof fragment === "string" ? text.includes(fragment) : fragment.test(text);

function checkSplit(split: KindSplit): void {
  const whole = readSkill(split.contractSkill);
  const contract = headless(split.contractSkill);
  const doctrine = readSkill(split.doctrineSkill);

  it("states each binding rule in the headless contract", () => {
    const missing = split.rules.filter((rule) => !flat(contract).includes(flat(rule)));
    expect(missing).toEqual([]);
  });

  if (split.securityFloor) {
    it("states the security floor and its six losses in the headless contract", () => {
      expect(flat(contract)).toContain(SECURITY_FLOOR_SENTENCE);
      for (const loss of SECURITY_LOSSES) expect(contract).toContain(`- ${loss}`);
    });
  }

  it("points an interactive agent to the doctrine in force, before its first section", () => {
    const pointer = `The project doctrine for ${split.work} is \`${split.projectDoctrine}\`: when that file exists, follow it; otherwise follow the \`${split.doctrineSkill}\` skill. Where either contradicts this contract, the contract applies.`;
    const at = flat(contract).indexOf(pointer);
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(flat(contract).indexOf(" ## "));
  });

  it("names no heading of the default doctrine, anywhere in the contract skill", () => {
    const named = headingsOf(doctrine).filter((heading) =>
      whole.toLowerCase().includes(heading.toLowerCase()),
    );
    expect(named).toEqual([]);
  });

  it("shares no line other than headings and fences with the default doctrine", () => {
    const doctrineLines = proseLines(doctrine);
    const shared = [...proseLines(whole)].filter((line) => doctrineLines.has(line));
    expect(shared).toEqual([]);
  });

  // ac-no-layout: each layout fragment sits inside a layout block.
  it("keeps the layout blocks in the whole skill and out of the headless contract", () => {
    for (const fragment of split.layout) {
      expect(has(whole, fragment), String(fragment)).toBe(true);
      expect(has(contract, fragment), String(fragment)).toBe(false);
    }
  });

  it("gives the default doctrine its own frontmatter name", () => {
    expect(doctrine).toMatch(new RegExp(`^---\\nname: ${split.doctrineSkill}\\ndescription: .+`));
  });
}

describe("spec: phax-spec and phax-spec-doctrine", () => {
  checkSplit(SPEC_SPLIT);

  it("leaves no heading of the default doctrine in the prompt text phax builds around it", () => {
    const built = [
      buildAuthoringPrompt({
        kind: "spec",
        instructions: "",
        jsonSchema: answerJsonSchema("spec-document"),
        brief: "",
        sourceSpec: null,
        completesSpec: null,
        slug: "example",
        architectureProvider: null,
        assignmentBounds: null,
        acceptanceProvider: null,
        gateProfiles: null,
      }),
      buildRevisePrompt({
        kind: "spec",
        artifactPath: "docs/specs/2610250900-example.md",
        session: "new",
        instructions: "",
        brief: null,
        document: SPEC,
        amendment: "",
        schemaUrl: "https://example.test/spec-document.json",
        gateProfiles: null,
      }),
    ]
      .join("\n")
      .toLowerCase();
    const named = headingsOf(readSkill(SPEC_SPLIT.doctrineSkill)).filter((heading) =>
      built.includes(heading.toLowerCase()),
    );
    expect(named).toEqual([]);
  });
});

describe("review: phax-review and phax-review-doctrine", () => {
  // The ids themselves are checked against the answer schema in
  // tests/unit/review/codeReviewSkillIds.test.ts; here, each with its meaning.
  checkSplit(REVIEW_SPLIT);
});

describe("plan: phax-planning and phax-planning-doctrine", () => {
  checkSplit(PLAN_SPLIT);

  // ac-generated: each generated block lives in its own file.
  it("holds the model-catalog block only in the contract, the phase-model-policy block only in the doctrine", () => {
    const contract = readSkill(PLAN_SPLIT.contractSkill);
    const doctrine = readSkill(PLAN_SPLIT.doctrineSkill);
    for (const marker of [BEGIN_MARKER, END_MARKER]) {
      expect(contract.split(marker)).toHaveLength(2);
      expect(doctrine).not.toContain(marker);
    }
    for (const marker of [BEGIN_POLICY_MARKER, END_POLICY_MARKER]) {
      expect(doctrine.split(marker)).toHaveLength(2);
      expect(contract).not.toContain(marker);
    }
  });

  // The model catalog is contract: a headless plan session receives it.
  it("sends the model catalog in the headless contract", () => {
    expect(headless(PLAN_SPLIT.contractSkill)).toContain(
      `${BEGIN_MARKER}\n${renderCatalogTable(DEFAULT_PROVIDER_CONFIG)}\n${END_MARKER}`,
    );
  });

  it("leaves no heading of the default doctrine in the prompt text phax builds around it", () => {
    const built = [
      buildAuthoringPrompt({
        kind: "plan",
        instructions: "",
        jsonSchema: answerJsonSchema("plan-document"),
        brief: "",
        sourceSpec: null,
        completesSpec: null,
        slug: "example",
        architectureProvider: true,
        assignmentBounds: true,
        acceptanceProvider: true,
        gateProfiles: [],
      }),
      ...[false, true].map((provider) =>
        buildAuthoringPrompt({
          kind: "plan",
          instructions: "",
          jsonSchema: answerJsonSchema("plan-document"),
          brief: "",
          sourceSpec: null,
          completesSpec: null,
          slug: "example",
          architectureProvider: provider,
          assignmentBounds: !provider,
          acceptanceProvider: false,
          gateProfiles: [],
        }),
      ),
      buildRevisePrompt({
        kind: "plan",
        artifactPath: "docs/plans/2610250900-example-plan.md",
        session: "new",
        instructions: "",
        brief: null,
        document: PLAN,
        amendment: "",
        schemaUrl: "https://example.test/plan-document.json",
        gateProfiles: [],
      }),
    ]
      .join("\n")
      .toLowerCase();
    const named = headingsOf(readSkill(PLAN_SPLIT.doctrineSkill)).filter((heading) =>
      built.includes(heading.toLowerCase()),
    );
    expect(named).toEqual([]);
  });
});

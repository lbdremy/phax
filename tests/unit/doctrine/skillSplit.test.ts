// The split of each kind's skill into a contract (phax's, with its Markdown layout between
// layout markers) and a default doctrine (phax's habits, which a project may replace). What can
// be checked mechanically is checked here, kind by kind; the triage of every block of the old
// skills is in docs/briefs/customizable-authoring-skills-triage.md.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { buildAuthoringPrompt } from "../../../src/domain/authoring/prompt.js";
import { headlessContract } from "../../../src/domain/doctrine/contract.js";
import { buildRevisePrompt } from "../../../src/domain/revise/prompt.js";
import { answerJsonSchema } from "../../../src/schemas/answerSchemas.js";
import { SPEC } from "../decide/verdictsFixtures.js";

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
  /** Binding rules the headless contract states, as phrases (whitespace flattened). */
  readonly rules: readonly string[];
  /** Fragments of the layout blocks: in the whole skill, never in the headless contract. */
  readonly layout: readonly (string | RegExp)[];
}

const SPEC_SPLIT: KindSplit = {
  contractSkill: "phax-spec",
  doctrineSkill: "phax-spec-doctrine",
  projectDoctrine: ".phax/doctrine/spec.md",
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

  it("states the security floor and its six losses in the headless contract", () => {
    expect(flat(contract)).toContain(SECURITY_FLOOR_SENTENCE);
    for (const loss of SECURITY_LOSSES) expect(contract).toContain(`- ${loss}`);
  });

  it("points an interactive agent to the doctrine in force, before its first section", () => {
    const pointer = `The project doctrine for writing a spec is \`${split.projectDoctrine}\`: when that file exists, follow it; otherwise follow the \`${split.doctrineSkill}\` skill. Where either contradicts this contract, the contract applies.`;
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

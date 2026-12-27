import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { sessionInstructions } from "../../../src/domain/doctrine/instructions.js";
import { decidePrincipleIds } from "../../../src/domain/doctrine/principles.js";
import { buildVerdictsPrompt } from "../../../src/domain/decide/verdictsPrompt.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";
import {
  BOUND_FOLLOW,
  BOUND_HAND_Q1,
  BOUND_KEEP_20,
  BOUND_NAMES_OTHER,
  BOUND_PLAN_Q1,
  BOUND_REARBITRATE_KEEP_20,
  BOUND_RESTORE_KEEP,
  BOUND_RESTORE_KEEP_UNREVISED,
  HAND_SPEC_MD,
  PLAN,
  SPEC,
  SPEC_KEEP_20_DECIDED,
  SPEC_KEEP_20_UNREVISED,
  SPEC_KEEP_DECIDED,
  SPEC_PATH,
} from "./verdictsFixtures.js";

// The verdicts-mode writer prompt (spec artifact-decide-verdicts §5.6, §5.7).
// The spec, the verdicts and the doctrine are made up.

/** What the writer is sent first, and the ids it may cite: a made-up contract and doctrine. */
function instructed(
  text = "# Spec doctrine\n\n- `S1` **Adopt the recommendation.**\n- `S2` **Argue the other side.**\n",
): { readonly instructions: string; readonly principleIds: ReadonlySet<string> } {
  const doctrine = { kind: "default", name: "phax-decide-spec-doctrine", text } as const;
  const ids = decidePrincipleIds({ doctrine, sessionFile: null });
  if (Result.isFailure(ids)) throw new Error(ids.failure);
  return {
    instructions: sessionInstructions({
      contract: "# Made-up decide contract\n\nA verdict cites loaded ids.",
      doctrine,
    }),
    principleIds: ids.success,
  };
}

const SPEC_URL = currentSchemaUrl("spec-document");

function specPrompt(bound = BOUND_FOLLOW, document = SPEC): string {
  return buildVerdictsPrompt({
    kind: "spec",
    artifactPath: SPEC_PATH,
    ...instructed(),
    bound,
    authoring: { variant: "headless", document },
    schemaUrl: SPEC_URL,
  });
}

describe("buildVerdictsPrompt — a headless spec", () => {
  const prompt = specPrompt();

  it("is the same text for the same input", () => {
    expect(specPrompt()).toBe(prompt);
  });

  it("states the role: transcribe, decide nothing, write no file", () => {
    expect(prompt).toContain("You transcribe verdicts a person has already made");
    expect(prompt).toContain("you decide nothing");
    expect(prompt).toContain("Never write a file, and never run a command that changes");
  });

  it("has no framing question and no interactive ending", () => {
    expect(prompt).not.toMatch(/- F[1-5]:/);
    expect(prompt).not.toContain("Framing");
    expect(prompt).not.toContain("exit the session");
  });

  it("gives each verdict with its options, abandons, recommendation, choice and note", () => {
    expect(prompt).toContain("### q-keep — How many logs does rotation keep?");
    expect(prompt).toContain("- keep-10 — Ten logs — abandons: a longer history");
    expect(prompt).toContain("- keep-20 — Twenty logs — abandons: disk space");
    expect(prompt).toContain("Recommendation: keep-10");
    expect(prompt).toContain("Chosen: keep-10 — it follows the recommendation");
    expect(prompt).toContain("Note: Ten logs cover a week of runs.");
    // q-scope has no note: phax uses the rationale.
    expect(prompt).toContain("### q-scope — What does one rotation cover?");
    expect(prompt).toContain(
      "Note: none — phax sets this verdict's `why` to the question's rationale.",
    );
  });

  it("gives the verdicts in the order they are bound, and names the question left open", () => {
    expect(prompt.indexOf("### q-keep —")).toBeLessThan(prompt.indexOf("### q-scope —"));
    expect(prompt).not.toContain("### q-names —");
    expect(prompt).toContain("q-names stays open");
  });

  it("lists only the loaded principle ids", () => {
    expect(prompt).toContain("only ids the doctrine above defines (S1, S2)");
  });

  it("names none when the doctrine in force defines no id", () => {
    const noIds = buildVerdictsPrompt({
      kind: "spec",
      artifactPath: SPEC_PATH,
      ...instructed("Adopt the recommendation unless the spec says otherwise.\n"),
      bound: BOUND_FOLLOW,
      authoring: { variant: "headless", document: SPEC },
      schemaUrl: SPEC_URL,
    });
    expect(noIds).toContain("only ids the doctrine above defines (none)");
  });

  it("asks for the whole document, $schema first at the current stamp, and says phax sets why, by and at", () => {
    expect(prompt).toContain(`set to \`${SPEC_URL}\``);
    expect(prompt).toContain("phax sets each verdict's `why`, `by` and `at` itself");
    expect(prompt).toContain("`openQuestions`");
    expect(prompt).toContain("`arbitratedQuestions`");
    expect(prompt).toContain("`revised: []`");
  });

  it("opens with the instructions and closes with the document and the answer's JSON Schema", () => {
    expect(prompt.startsWith("# Contract\n\n# Made-up decide contract\n")).toBe(true);
    const doctrineAt = prompt.indexOf("# Doctrine — default (`phax-decide-spec-doctrine`)");
    const roleAt = prompt.indexOf("You transcribe verdicts");
    const documentAt = prompt.indexOf("## The spec document");
    const schemaAt = prompt.indexOf("## Revised spec document JSON Schema");
    expect(doctrineAt).toBeGreaterThan(0);
    expect(prompt.indexOf("# Spec doctrine")).toBeGreaterThan(doctrineAt);
    expect(roleAt).toBeGreaterThan(prompt.indexOf("# Spec doctrine"));
    expect(documentAt).toBeGreaterThan(prompt.indexOf("## 6. Your answer"));
    expect(schemaAt).toBeGreaterThan(documentAt);
  });
});

describe("buildVerdictsPrompt — departures", () => {
  it("names the body revisions a departing verdict implies, in revised", () => {
    const prompt = specPrompt(BOUND_KEEP_20);
    expect(prompt).toContain("Chosen: keep-20 — it departs from the recommendation");
    expect(prompt).toContain("Note: Support asks for a fortnight of runs.");
    expect(prompt).toContain("keeping traceability");
    expect(prompt).toContain("name each revised section in `revised`");
  });

  it("tells the writer to apply an `other` choice from the note and never add an option", () => {
    const prompt = specPrompt(BOUND_NAMES_OTHER);
    expect(prompt).toContain("Chosen: other — a choice off the menu");
    expect(prompt).toContain("apply the choice the note describes; never add an option");
  });

  it("shows an arbitrated question's current verdict and says the new one replaces it", () => {
    const prompt = specPrompt(BOUND_REARBITRATE_KEEP_20, SPEC_KEEP_DECIDED);
    expect(prompt).toContain("Current verdict (decided, by the operator (Grace Hopper)");
    expect(prompt).toContain("being re-arbitrated");
    expect(prompt).toContain("moves to the end of its `history`");
  });
});

describe("buildVerdictsPrompt — a verdict that restores the recommendation", () => {
  it("asks the writer to undo the departure's revisions and name the sections it restores", () => {
    const prompt = specPrompt(BOUND_RESTORE_KEEP, SPEC_KEEP_20_DECIDED);
    expect(prompt).toContain("Chosen: keep-10 — it restores the recommendation");
    expect(prompt).toContain("undo those revisions and name the sections you restore in `revised`");
  });

  it("keeps the body and revised [] after a departure that revised nothing", () => {
    const prompt = specPrompt(BOUND_RESTORE_KEEP_UNREVISED, SPEC_KEEP_20_UNREVISED);
    expect(prompt).toContain("without revising the body, so the body stays and `revised` is `[]`");
  });
});

describe("buildVerdictsPrompt — a headless plan", () => {
  const prompt = buildVerdictsPrompt({
    kind: "plan",
    artifactPath: "docs/plans/2610250900-log-rotation-plan.md",
    ...instructed(),
    bound: BOUND_PLAN_Q1,
    authoring: { variant: "headless", document: PLAN },
    schemaUrl: currentSchemaUrl("plan-document"),
  });

  it("asks each verdict for its phase and points at the preamble's arrays", () => {
    expect(prompt).toContain("- phase: the id of the plan phase the verdict bears on;");
    expect(prompt).toContain("`preamble.openQuestions`");
    expect(prompt).toContain("`preamble.arbitratedQuestions`");
    expect(prompt).toContain("## Revised plan document JSON Schema");
  });
});

describe("buildVerdictsPrompt — a hand-authored spec", () => {
  const prompt = buildVerdictsPrompt({
    kind: "spec",
    artifactPath: "docs/specs/2610250900-log-retention.md",
    ...instructed(),
    bound: BOUND_HAND_Q1,
    authoring: { variant: "hand", markdown: HAND_SPEC_MD },
    schemaUrl: currentSchemaUrl("spec-hand-decision-answer"),
  });

  it("asks for a hand decision answer: its decisions and the Markdown unchanged", () => {
    expect(prompt).toContain("hand decision answer JSON Schema");
    expect(prompt).toContain(`set to \`${currentSchemaUrl("spec-hand-decision-answer")}\``);
    expect(prompt).toContain("exactly one `{ id, verdict }` per verdict above (Q1)");
    expect(prompt).toContain(
      "When no verdict departs and every `revised` is `[]`, return the Markdown unchanged.",
    );
    expect(prompt).not.toContain("## Revised spec document JSON Schema");
  });

  it("points at the question in the Markdown and carries the artifact below it", () => {
    expect(prompt).toContain("### Q1");
    expect(prompt).toContain("under `### Q1 — …` in the artifact below");
    expect(prompt).toContain("```markdown");
    expect(prompt).toContain("### Q1 — Retention: ten logs or twenty?");
  });
});

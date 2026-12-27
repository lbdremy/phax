import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { serializeSidecar } from "../../../src/domain/artifact/sidecar.js";
import { headlessContract } from "../../../src/domain/doctrine/contract.js";
import { sessionInstructions } from "../../../src/domain/doctrine/instructions.js";
import { buildRevisePrompt, buildReviseRetryPrompt } from "../../../src/domain/revise/prompt.js";
import { GATE_PROFILES, GATE_PROFILE_SECTION } from "../../helpers/gateProfilePrompt.js";
import { SPEC } from "../decide/verdictsFixtures.js";

const INPUT = {
  kind: "spec",
  artifactPath: "docs/specs/2610250900-log-rotation.md",
  session: "new",
  instructions: "SKILL-TEXT-MARKER: how a spec is authored.",
  brief: "BRIEF-MARKER: rotate the logs.",
  document: SPEC,
  amendment: "AMENDMENT-MARKER: keep twenty logs.\n  second line",
  schemaUrl: "https://example.test/spec-document.json",
  gateProfiles: null,
} as const;

describe("buildRevisePrompt", () => {
  it("a new session carries the instructions, the kept brief, the document and the amendment", () => {
    const prompt = buildRevisePrompt(INPUT);
    expect(prompt).toContain("SKILL-TEXT-MARKER");
    expect(prompt).toContain("BRIEF-MARKER");
    expect(prompt).toContain(serializeSidecar(SPEC).trimEnd());
    expect(prompt).toContain("AMENDMENT-MARKER: keep twenty logs.\n  second line");
    expect(prompt).toContain(INPUT.schemaUrl);
    expect(prompt.indexOf("SKILL-TEXT-MARKER")).toBeLessThan(prompt.indexOf("BRIEF-MARKER"));
  });

  // The revision record names what the session followed, so a resumed session gets it again.
  it("a resumed prompt still starts with the instructions, without the brief", () => {
    const prompt = buildRevisePrompt({ ...INPUT, session: "resume" });
    expect(prompt.startsWith("SKILL-TEXT-MARKER")).toBe(true);
    expect(prompt).not.toContain("BRIEF-MARKER");
    expect(prompt).toContain(serializeSidecar(SPEC).trimEnd());
    expect(prompt).toContain("AMENDMENT-MARKER");
  });

  it("leaves out a null brief", () => {
    const prompt = buildRevisePrompt({ ...INPUT, brief: null });
    expect(prompt).toContain("SKILL-TEXT-MARKER");
    expect(prompt).not.toContain("authored from");
  });

  it("states the rules", () => {
    const prompt = buildRevisePrompt(INPUT);
    expect(prompt).toContain("Never change, remove or reorder a question");
    expect(prompt).toContain("appended at the end of the open questions");
  });
});

describe("the gate profiles in a revision prompt", () => {
  const rule = "- `run.gateProfile` names exactly one of the gate profiles below.";

  it("a plan prompt adds the rule, then the profile list after the rules", () => {
    const prompt = buildRevisePrompt({ ...INPUT, kind: "plan", gateProfiles: GATE_PROFILES });
    expect(prompt).toContain(
      `- Write no files: this session is read-only.\n${rule}\n\n${GATE_PROFILE_SECTION}\n\n## The current document (`,
    );
  });

  it("a spec prompt carries neither", () => {
    expect(buildRevisePrompt(INPUT)).not.toMatch(/Gate profile|gateProfile/);
  });
});

describe("a spec revision prompt built from the bundle", () => {
  const skillsDir = join(import.meta.dirname, "../../../.claude/skills");
  const readSkill = (name: string): string =>
    readFileSync(join(skillsDir, name, "SKILL.md"), "utf-8");
  const contract = headlessContract(readSkill("phax-spec"));
  if (Result.isFailure(contract)) throw new Error(contract.failure);
  const instructions = sessionInstructions({
    contract: contract.success,
    doctrine: {
      kind: "default",
      name: "phax-spec-doctrine",
      text: readSkill("phax-spec-doctrine"),
    },
  });
  const winsLine =
    "Where the doctrine or the session doctrine file contradicts the contract, the contract applies.";
  const doctrineHeading = "# Doctrine — default (`phax-spec-doctrine`)";

  // ac-contract-wins, for a new session and a resumed one alike.
  it.each(["new", "resume"] as const)(
    "a %s session's first turn has the contract, the contract-wins line, then the doctrine",
    (session) => {
      const prompt = buildRevisePrompt({ ...INPUT, instructions, session });
      expect(prompt.startsWith("# Contract\n")).toBe(true);
      const wins = prompt.indexOf(winsLine);
      expect(wins).toBeGreaterThan(prompt.indexOf("## Security floor"));
      expect(wins).toBeLessThan(prompt.indexOf(doctrineHeading));
      expect(prompt.indexOf(doctrineHeading)).toBeLessThan(prompt.indexOf("## The amendment"));
      expect(prompt).not.toMatch(/^## 1\. Context$/m);
    },
  );
});

describe("buildReviseRetryPrompt", () => {
  it("names the refusal and asks for the whole document again", () => {
    const prompt = buildReviseRetryPrompt("openQuestions[1]: the writer changed question q-scope");
    expect(prompt).toContain("openQuestions[1]: the writer changed question q-scope");
    expect(prompt).toContain("whole revised document again");
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { headlessContract, interactiveContract } from "../../../src/domain/doctrine/contract.js";
import { answerJsonSchema } from "../../../src/schemas/answerSchemas.js";
import { CURRENT_STAMPS } from "../../../src/schemas/release.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";
import {
  CODE_REVIEW_ESCAPES,
  CODE_REVIEW_LENSES,
  CODE_REVIEW_SEVERITIES,
} from "../../../src/schemas/codeReview.js";
import {
  buildHeadlessCodeReviewPrompt,
  buildCodeReviewPrompt,
  buildCodeReviewPositionalPrompt,
  CODE_REVIEW_PROMPT_FILENAME,
} from "../../../src/domain/review/codeReviewPrompt.js";

const baseAttentionPoints = [
  { path: "src/foo.ts", status: "modified", phaseRef: "phase-01" },
  { path: "src/bar.ts", status: "added", phaseRef: "phase-02" },
];

const contract = {
  interactive:
    "# Review contract\n\nInteractive rule.\n\n<!-- BEGIN layout -->\nWith the developer.\n<!-- END layout -->",
  headless: "# Review contract\n\nInteractive rule.",
};

const defaultDoctrine = {
  kind: "default" as const,
  name: "phax-review-doctrine",
  text: "---\nname: phax-review-doctrine\ndescription: How to review.\n---\n\n# phax review doctrine\n\nUse it before you read it.\n",
};

const baseInput = {
  worktreePath: "/home/user/.phax/worktrees/my-run/phase-03",
  attentionPoints: baseAttentionPoints,
  complianceMissing: false,
  instructions: { contract, doctrine: defaultDoctrine },
};

const projectDoctrine = {
  kind: "project" as const,
  path: ".phax/doctrine/review.md",
  text: "# Our review rules\n\nRead the diff, then the tests.\n",
};

/** The real review contract and default doctrine, as a review reads them from the bundle. */
const SKILLS_DIR = join(import.meta.dirname, "../../../.claude/skills");
const realContractSkill = readFileSync(join(SKILLS_DIR, "phax-review", "SKILL.md"), "utf-8");
const realDoctrineSkill = readFileSync(
  join(SKILLS_DIR, "phax-review-doctrine", "SKILL.md"),
  "utf-8",
);
const realContract = (() => {
  const contracts = Result.all({
    interactive: interactiveContract(realContractSkill),
    headless: headlessContract(realContractSkill),
  });
  if (Result.isFailure(contracts)) throw new Error(contracts.failure);
  return contracts.success;
})();

/** The text of each Markdown heading of `text` outside fenced blocks, without its `#`s. */
function headingsOf(text: string): string[] {
  const headings: string[] = [];
  let fenced = false;
  for (const line of text.split("\n")) {
    if (line.trimStart().startsWith("```")) fenced = !fenced;
    else if (!fenced && /^#{1,6} /.test(line)) headings.push(line.replace(/^#+ /, "").trim());
  }
  return headings;
}

describe("buildCodeReviewPrompt", () => {
  describe("without compliance block", () => {
    const inputNoCoverage = { ...baseInput, complianceMissing: true };

    it("lists each attention point path", () => {
      const prompt = buildCodeReviewPrompt(inputNoCoverage);
      expect(prompt).toContain("src/foo.ts");
      expect(prompt).toContain("src/bar.ts");
    });

    it("lists each attention point status", () => {
      const prompt = buildCodeReviewPrompt(inputNoCoverage);
      expect(prompt).toContain("modified");
      expect(prompt).toContain("added");
    });

    it("lists each attention point phaseRef", () => {
      const prompt = buildCodeReviewPrompt(inputNoCoverage);
      expect(prompt).toContain("phase-01");
      expect(prompt).toContain("phase-02");
    });

    it("includes the worktree path", () => {
      const prompt = buildCodeReviewPrompt(inputNoCoverage);
      expect(prompt).toContain(baseInput.worktreePath);
    });

    it("includes the 'run review-compliance first' note", () => {
      const prompt = buildCodeReviewPrompt(inputNoCoverage);
      expect(prompt).toContain("review-compliance");
    });

    it("frames the session as interactive and developer-driven", () => {
      const prompt = buildCodeReviewPrompt(inputNoCoverage);
      const lower = prompt.toLowerCase();
      expect(lower).toMatch(/interactive|developer/);
    });

    it("states it is NOT a gate", () => {
      const prompt = buildCodeReviewPrompt(inputNoCoverage);
      const lower = prompt.toLowerCase();
      expect(lower).toMatch(/not a gate|not an? gate/);
    });

    it("is deterministic for the same input", () => {
      const a = buildCodeReviewPrompt(inputNoCoverage);
      const b = buildCodeReviewPrompt(inputNoCoverage);
      expect(a).toBe(b);
    });
  });

  describe("with compliance block", () => {
    const compliance = {
      attentionPoints: ["Double-check the config merge logic"],
      pointers: ["Possible bug at src/app/loadConfig.ts:42 — confirm via code review"],
      deviationFindings: [
        {
          phaseId: "phase-01",
          dimension: "files",
          severity: "deviation",
          message: "src/extra.ts was created but not planned",
        },
      ],
    };

    const inputWithCompliance = { ...baseInput, compliance, complianceMissing: false };

    it("includes compliance attention points", () => {
      const prompt = buildCodeReviewPrompt(inputWithCompliance);
      expect(prompt).toContain("Double-check the config merge logic");
    });

    it("includes compliance pointers", () => {
      const prompt = buildCodeReviewPrompt(inputWithCompliance);
      expect(prompt).toContain("src/app/loadConfig.ts:42");
    });

    it("includes deviation findings with phaseId, dimension, severity, and message", () => {
      const prompt = buildCodeReviewPrompt(inputWithCompliance);
      expect(prompt).toContain("phase-01");
      expect(prompt).toContain("files");
      expect(prompt).toContain("deviation");
      expect(prompt).toContain("src/extra.ts was created but not planned");
    });

    it("omits the 'run review-compliance first' note when compliance is present", () => {
      const prompt = buildCodeReviewPrompt(inputWithCompliance);
      // Should not suggest running review-compliance when we already have compliance data
      expect(prompt).not.toMatch(/run.*review-compliance.*first/i);
    });

    it("includes worktree path", () => {
      const prompt = buildCodeReviewPrompt(inputWithCompliance);
      expect(prompt).toContain(baseInput.worktreePath);
    });

    it("is deterministic for the same input", () => {
      const a = buildCodeReviewPrompt(inputWithCompliance);
      const b = buildCodeReviewPrompt(inputWithCompliance);
      expect(a).toBe(b);
    });
  });

  describe("empty attention points", () => {
    it("handles an empty attentionPoints array without throwing", () => {
      const input = { ...baseInput, attentionPoints: [], complianceMissing: true };
      expect(() => buildCodeReviewPrompt(input)).not.toThrow();
    });
  });
});

describe("buildCodeReviewPrompt instructions", () => {
  it("opens with the whole contract, the contract-wins line, then the doctrine named with its source", () => {
    const prompt = buildCodeReviewPrompt(baseInput);
    const order = [
      "# Contract",
      "# Review contract",
      "With the developer.",
      "Where the doctrine or the session doctrine file contradicts the contract, the contract applies.",
      "# Doctrine — default (`phax-review-doctrine`)",
      "Use it before you read it.",
      "# Code review session",
      "## How to proceed",
    ].map((fragment) => prompt.indexOf(fragment));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    expect(prompt.startsWith("# Contract\n")).toBe(true);
  });

  it("sends the default doctrine verbatim", () => {
    expect(buildCodeReviewPrompt(baseInput)).toContain(defaultDoctrine.text);
  });

  it("names a project doctrine by its path", () => {
    const prompt = buildCodeReviewPrompt({
      ...baseInput,
      instructions: { contract, doctrine: projectDoctrine },
    });
    expect(prompt).toContain("# Doctrine — project (`.phax/doctrine/review.md`)");
    expect(prompt).toContain(projectDoctrine.text);
    expect(prompt).not.toContain("Use it before you read it.");
  });

  it("asks for findings with their severity, lens, escape and suggestion", () => {
    const prompt = buildCodeReviewPrompt(baseInput);
    expect(prompt).toContain("Follow the contract and the doctrine above.");
    expect(prompt).toContain("each finding with its severity, lens, escape and suggestion");
  });
});

// ac-contract-neutral: for a project doctrine that has none of the default doctrine's headings,
// no part of either prompt outside the doctrine names one of them, nor a step of its order.
describe("the review prompts name no section of the default review doctrine", () => {
  const headless = {
    baseRef: "0123456789abcdef0123456789abcdef01234567",
    runBranch: "phax/my-run",
    gitCommands: ["git log", "git diff"],
  };
  const input = {
    ...baseInput,
    instructions: { contract: realContract, doctrine: projectDoctrine },
  };
  const named = [
    ...headingsOf(realDoctrineSkill),
    "Use it before you read it",
    "outside-in",
    "In the session",
    "records explain",
  ].map((name) => name.toLowerCase());

  it("has a project doctrine that names none of them", () => {
    const doctrine = projectDoctrine.text.toLowerCase();
    expect(named.filter((name) => doctrine.includes(name))).toEqual([]);
  });

  for (const [mode, build] of [
    ["interactive", () => buildCodeReviewPrompt(input)],
    ["headless", () => buildHeadlessCodeReviewPrompt({ ...input, ...headless })],
  ] as const) {
    it(`leaves none of them in the ${mode} prompt outside the doctrine`, () => {
      const prompt = build();
      expect(prompt).toContain(projectDoctrine.text);
      const outside = prompt.replace(projectDoctrine.text, "").toLowerCase();
      expect(named.filter((name) => outside.includes(name))).toEqual([]);
    });

    // ac-review-base: the worktree's copy may be the reviewed agent's own.
    it(`points the ${mode} session to no doctrine file or skill`, () => {
      const outside = build()
        .replace(projectDoctrine.text, "")
        .replace("# Doctrine — project (`.phax/doctrine/review.md`)", "");
      expect(outside).not.toContain(".phax/doctrine");
      expect(outside).not.toMatch(/phax-[a-z-]+-doctrine/);
      expect(outside).toContain("no file or skill in the repository replaces it");
    });
  }
});

// ac-no-layout: the headless review receives the contract less its layout.
describe("the headless review prompt carries no layout block", () => {
  const prompt = buildHeadlessCodeReviewPrompt({
    ...baseInput,
    instructions: { contract: realContract, doctrine: defaultDoctrine },
    baseRef: null,
    runBranch: "phax/my-run",
    gitCommands: [],
  });
  const layoutBlocks = [
    ...realContractSkill.matchAll(/<!-- BEGIN layout -->\n([\s\S]*?)\n<!-- END layout -->/g),
  ].map((match) => match[1] ?? "");

  it("drops every layout block of the review contract, markers included", () => {
    expect(layoutBlocks.length).toBeGreaterThan(0);
    expect(prompt).not.toContain("<!-- BEGIN layout -->");
    expect(prompt).not.toContain("<!-- END layout -->");
    for (const block of layoutBlocks) {
      for (const line of block.split("\n").filter((l) => l.trim() !== "")) {
        expect(prompt).not.toContain(line);
      }
    }
  });

  it("keeps the contract's rules", () => {
    expect(prompt).toContain(realContract.headless);
  });

  it("keeps the layout in the interactive prompt", () => {
    const interactive = buildCodeReviewPrompt({
      ...baseInput,
      instructions: { contract: realContract, doctrine: defaultDoctrine },
    });
    for (const block of layoutBlocks) expect(interactive).toContain(block);
  });
});

describe("buildCodeReviewPositionalPrompt", () => {
  it("returns a non-empty string", () => {
    const result = buildCodeReviewPositionalPrompt("/some/path/code-review-prompt.md");
    expect(result.length).toBeGreaterThan(0);
  });

  it("includes the supplied file path", () => {
    const filePath =
      "/home/user/.phax/worktrees/my-run/phase-03/.phax-context/code-review-prompt.md";
    const result = buildCodeReviewPositionalPrompt(filePath);
    expect(result).toContain(filePath);
  });

  it("instructs the agent to read the file before starting", () => {
    const result = buildCodeReviewPositionalPrompt("/some/path.md");
    const lower = result.toLowerCase();
    expect(lower).toMatch(/read/);
  });
});

describe("CODE_REVIEW_PROMPT_FILENAME", () => {
  it("is code-review-prompt.md", () => {
    expect(CODE_REVIEW_PROMPT_FILENAME).toBe("code-review-prompt.md");
  });
});

describe("buildHeadlessCodeReviewPrompt", () => {
  const headless = {
    baseRef: "0123456789abcdef0123456789abcdef01234567",
    runBranch: "phax/my-run",
    gitCommands: ["git log", "git diff"],
  };
  const compliance = {
    attentionPoints: ["watch the retry"],
    pointers: ["check the docs"],
    deviationFindings: [
      { phaseId: "phase-01", dimension: "scope", severity: "minor", message: "extra file" },
    ],
  };

  it("asks for the answer as the final message, with the shape and every key", () => {
    const prompt = buildHeadlessCodeReviewPrompt({ ...baseInput, ...headless });
    expect(prompt).toContain("# Headless code review");
    expect(prompt).toContain("Your final message is your answer");
    for (const key of [
      "severity",
      "file",
      "line",
      "message",
      "lens",
      "escape",
      "criterion",
      "suggestion",
    ]) {
      expect(prompt).toContain(`"${key}"`);
    }
    const stamp = schemaUrl("code-review-answer", CURRENT_STAMPS["code-review-answer"]);
    expect(prompt).toContain(`{"$schema":"${stamp}","findings":[]}`);
    expect(prompt).not.toContain('"version"');
  });

  it("states the answer's JSON Schema, with its $schema const", () => {
    const prompt = buildHeadlessCodeReviewPrompt({ ...baseInput, ...headless });
    const stamp = schemaUrl("code-review-answer", CURRENT_STAMPS["code-review-answer"]);
    expect(prompt).toContain(JSON.stringify(answerJsonSchema("code-review-answer"), null, 2));
    expect(prompt).toContain(`"const": "${stamp}"`);
  });

  it("lists the closed ids of the contract", () => {
    const prompt = buildHeadlessCodeReviewPrompt({ ...baseInput, ...headless });
    for (const id of [...CODE_REVIEW_SEVERITIES, ...CODE_REVIEW_LENSES, ...CODE_REVIEW_ESCAPES]) {
      expect(prompt).toContain(`\`${id}\``);
    }
  });

  it("carries the flagged files, the compliance findings and the doctrine", () => {
    const prompt = buildHeadlessCodeReviewPrompt({ ...baseInput, compliance, ...headless });
    expect(prompt).toContain("src/foo.ts");
    expect(prompt).toContain("watch the retry");
    expect(prompt).toContain("extra file");
    expect(prompt).toContain("# Doctrine — default (`phax-review-doctrine`)");
    expect(prompt).toContain(defaultDoctrine.text);
  });

  it("opens with the headless contract, the contract-wins line and the doctrine", () => {
    const prompt = buildHeadlessCodeReviewPrompt({ ...baseInput, ...headless });
    expect(prompt.startsWith(`# Contract\n\n${contract.headless}\n`)).toBe(true);
    expect(prompt).not.toContain("With the developer.");
    expect(prompt.indexOf("# Doctrine — default")).toBeLessThan(
      prompt.indexOf("# Headless code review"),
    );
  });

  it("scopes no-fix and nobody-answers to this pass, and lets a resumed session fix", () => {
    const prompt = buildHeadlessCodeReviewPrompt({ ...baseInput, ...headless });
    expect(prompt).toContain(
      "In this pass you review a phax run's change alone: nobody answers you",
    );
    expect(prompt).toContain("A developer may later resume this session to ask you for fixes");
    expect(prompt).toContain("Nobody answers you in this pass: ask no question.");
    expect(prompt).toContain("help text");
  });

  it("names the read-only git, the base ref and what the pass cannot reach", () => {
    const prompt = buildHeadlessCodeReviewPrompt({ ...baseInput, ...headless });
    expect(prompt).toContain("`git log`, `git diff`");
    expect(prompt).toContain(`git diff ${headless.baseRef}..HEAD`);
    expect(prompt).toContain("You cannot run the change in this pass");
    expect(prompt).toContain("judge from the history in git alone");
  });

  it("says so when no base commit was noted", () => {
    const prompt = buildHeadlessCodeReviewPrompt({ ...baseInput, ...headless, baseRef: null });
    expect(prompt).toContain("no base commit was noted");
  });

  it("leaves out the compliance heading when the compliance review found nothing", () => {
    const prompt = buildHeadlessCodeReviewPrompt({
      ...baseInput,
      ...headless,
      compliance: { attentionPoints: [], pointers: [], deviationFindings: [] },
    });
    expect(prompt).not.toContain("## Compliance findings");
  });

  it("says plainly that compliance findings are missing, without the interactive tip", () => {
    const prompt = buildHeadlessCodeReviewPrompt({
      ...baseInput,
      complianceMissing: true,
      ...headless,
    });
    expect(prompt).toContain("No compliance findings are available");
    expect(prompt).not.toContain("review-compliance");
  });

  it("names a project doctrine by its path", () => {
    const prompt = buildHeadlessCodeReviewPrompt({
      ...baseInput,
      instructions: { contract, doctrine: projectDoctrine },
      ...headless,
    });
    expect(prompt).toContain("# Doctrine — project (`.phax/doctrine/review.md`)");
    expect(prompt).toContain(projectDoctrine.text);
  });
});

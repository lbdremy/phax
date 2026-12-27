import { Result } from "effect";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { headlessContract, interactiveContract } from "../../../src/domain/doctrine/contract.js";
import { sessionInstructions } from "../../../src/domain/doctrine/instructions.js";
import { doctrineSourcesOf } from "../../../src/domain/doctrine/sources.js";

const BEGIN = "<!-- BEGIN layout -->";
const END = "<!-- END layout -->";
const CONTRACT_WINS_LINE =
  "Where the doctrine or the session doctrine file contradicts the contract, the contract applies.";
const DOCTRINE_SENT_LINE =
  "The doctrine in force is the text below. It replaces any doctrine sent earlier in this session, and no file or skill in the repository replaces it.";
const BEGIN_POINTER = "<!-- BEGIN pointer -->";
const END_POINTER = "<!-- END pointer -->";

function contractOf(text: string): string {
  const result = headlessContract(text);
  if (Result.isFailure(result)) throw new Error(result.failure);
  return result.success;
}

function refusalOf(text: string): string {
  const result = headlessContract(text);
  if (Result.isSuccess(result)) throw new Error(`accepted: ${result.success}`);
  return result.failure;
}

describe("headlessContract", () => {
  it("drops the frontmatter and every layout block, keeping every other line in order", () => {
    const skill = [
      "---",
      "name: phax-example",
      "description: An example.",
      "---",
      "",
      "# Example contract",
      "",
      "Rule one.",
      "",
      BEGIN,
      "## Layout",
      "",
      "```markdown",
      "## 1. Context",
      "```",
      END,
      "",
      "Rule two.",
      BEGIN,
      "Worked example.",
      END,
      "Rule three.",
      "",
    ].join("\n");
    expect(contractOf(skill)).toBe(
      ["# Example contract", "", "Rule one.", "", "Rule two.", "Rule three.", ""].join("\n"),
    );
  });

  it("keeps a text without frontmatter or layout block as it is", () => {
    const text = "# Contract only\n\n- A rule.\n";
    expect(contractOf(text)).toBe(text);
  });

  it("counts a marker only as a whole line", () => {
    const text = `Write \`${BEGIN}\` before the layout.\n  ${END}\n`;
    expect(contractOf(text)).toBe(text);
  });

  it("refuses an end marker without a begin, naming its line", () => {
    expect(refusalOf(["---", "name: x", "---", "Rule.", END].join("\n"))).toBe(
      `line 5: ${END} without a ${BEGIN} before it`,
    );
  });

  it("refuses a begin marker inside an open block, naming both lines", () => {
    expect(refusalOf(["Rule.", BEGIN, "Layout.", BEGIN, END].join("\n"))).toBe(
      `line 4: ${BEGIN} inside the layout block opened on line 2`,
    );
  });

  it("refuses a block left open, naming the line it opened on", () => {
    expect(refusalOf(["Rule.", "", BEGIN, "Layout.", "Rule two."].join("\n"))).toBe(
      `line 3: ${BEGIN} is never closed by ${END}`,
    );
  });
});

describe("interactiveContract", () => {
  const skill = [
    "---",
    "name: phax-example",
    "---",
    "",
    "# Example contract",
    "",
    BEGIN_POINTER,
    "The project doctrine is elsewhere.",
    END_POINTER,
    "",
    "Rule one.",
    "",
    BEGIN,
    "Layout.",
    END,
    "",
  ].join("\n");

  it("drops the frontmatter and the pointer, and keeps the layout with its markers", () => {
    const contract = interactiveContract(skill);
    if (Result.isFailure(contract)) throw new Error(contract.failure);
    expect(contract.success).toBe(
      ["# Example contract", "", "Rule one.", "", BEGIN, "Layout.", END, ""].join("\n"),
    );
  });

  it("leaves neither block in the headless contract", () => {
    expect(contractOf(skill)).toBe(["# Example contract", "", "Rule one.", ""].join("\n"));
  });

  it.each([
    [
      "a pointer inside a layout block",
      [BEGIN, BEGIN_POINTER, END_POINTER, END],
      `line 2: ${BEGIN_POINTER} inside the layout block opened on line 1`,
    ],
    [
      "a layout block closed by the pointer's marker",
      [BEGIN, "Layout.", END_POINTER],
      `line 3: ${END_POINTER} without a ${BEGIN_POINTER} before it`,
    ],
    [
      "a pointer left open",
      ["Rule.", BEGIN_POINTER, "Elsewhere."],
      `line 2: ${BEGIN_POINTER} is never closed by ${END_POINTER}`,
    ],
  ])("refuses %s, for both sorts of session", (_name, lines, message) => {
    const text = lines.join("\n");
    expect(refusalOf(text)).toBe(message);
    const interactive = interactiveContract(text);
    if (Result.isSuccess(interactive)) throw new Error(`accepted: ${interactive.success}`);
    expect(interactive.failure).toBe(message);
  });
});

describe("sessionInstructions", () => {
  const text = sessionInstructions({
    contract: "# phax spec contract\n\nCONTRACT-MARKER\n",
    doctrine: { kind: "default", name: "phax-spec-doctrine", text: "DOCTRINE-MARKER\n" },
  });

  it("sends the contract, the contract-wins sentence, then the default doctrine", () => {
    expect(text).toBe(
      [
        "# Contract",
        "",
        "# phax spec contract",
        "",
        "CONTRACT-MARKER",
        "",
        CONTRACT_WINS_LINE,
        "",
        DOCTRINE_SENT_LINE,
        "",
        "# Doctrine — default (`phax-spec-doctrine`)",
        "",
        "DOCTRINE-MARKER\n",
      ].join("\n"),
    );
  });

  it("sends the doctrine text verbatim", () => {
    const doctrine = "  leading spaces\n\n\ntrailing lines\n\n";
    const sent = sessionInstructions({
      contract: "C",
      doctrine: { kind: "default", name: "d", text: doctrine },
    });
    expect(sent.endsWith(`\n\n${doctrine}`)).toBe(true);
  });

  it("names a project doctrine by its path, in place of the default", () => {
    const sent = sessionInstructions({
      contract: "C",
      doctrine: { kind: "project", path: ".phax/doctrine/plan.md", text: "PROJECT-MARKER\n" },
    });
    expect(sent).toBe(
      [
        "# Contract",
        "",
        "C",
        "",
        CONTRACT_WINS_LINE,
        "",
        DOCTRINE_SENT_LINE,
        "",
        "# Doctrine — project (`.phax/doctrine/plan.md`)",
        "",
        "PROJECT-MARKER\n",
      ].join("\n"),
    );
  });

  it("places the session doctrine file last, under a heading naming its path, verbatim", () => {
    const file = "  FILE-MARKER\n\n";
    const sent = sessionInstructions({
      contract: "C",
      doctrine: { kind: "project", path: ".phax/doctrine/spec.md", text: "PROJECT-MARKER\n" },
      sessionFile: { path: "notes/x.md", text: file },
    });
    expect(sent).toBe(
      [
        "# Contract",
        "",
        "C",
        "",
        CONTRACT_WINS_LINE,
        "",
        DOCTRINE_SENT_LINE,
        "",
        "# Doctrine — project (`.phax/doctrine/spec.md`)",
        "",
        "PROJECT-MARKER\n",
        "",
        "## Session doctrine (notes/x.md)",
        "",
        file,
      ].join("\n"),
    );
  });

  it("sends nothing after the doctrine in force when the session file is null", () => {
    const input = {
      contract: "C",
      doctrine: { kind: "default", name: "d", text: "D\n" },
    } as const;
    expect(sessionInstructions({ ...input, sessionFile: null })).toBe(sessionInstructions(input));
  });
});

describe("doctrineSourcesOf", () => {
  const sha = (text: string): string => createHash("sha256").update(text).digest("hex");

  it("names the default doctrine skill by name, with the sha256 of its text", () => {
    expect(
      doctrineSourcesOf({ contract: "C", doctrine: { kind: "default", name: "d", text: "D\n" } }),
    ).toEqual([{ kind: "default", name: "d", sha256: sha("D\n") }]);
  });

  it("names the project doctrine, then the session file, in the order sent", () => {
    const input = {
      contract: "C",
      doctrine: { kind: "project", path: ".phax/doctrine/plan.md", text: "P\n" },
      sessionFile: { path: "notes/x.md", text: "F\n" },
    } as const;
    expect(doctrineSourcesOf(input)).toEqual([
      { kind: "project", path: ".phax/doctrine/plan.md", sha256: sha("P\n") },
      { kind: "file", path: "notes/x.md", sha256: sha("F\n") },
    ]);
    const text = sessionInstructions(input);
    expect(text.indexOf("P\n")).toBeGreaterThan(text.indexOf("# Doctrine — project"));
    expect(text.indexOf("P\n")).toBeLessThan(text.indexOf("## Session doctrine (notes/x.md)"));
    expect(text.indexOf("F\n")).toBeGreaterThan(text.indexOf("## Session doctrine (notes/x.md)"));
  });

  it("follows the default doctrine with the session file", () => {
    expect(
      doctrineSourcesOf({
        contract: "C",
        doctrine: { kind: "default", name: "d", text: "D\n" },
        sessionFile: { path: "notes/x.md", text: "F\n" },
      }).map((source) => source.kind),
    ).toEqual(["default", "file"]);
  });
});

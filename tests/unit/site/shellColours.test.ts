import { describe, expect, it } from "vitest";
import { colourShellLine, isShell, type ShellNode } from "../../../site/build/shellColours.js";

function span(value: string, token: string): ShellNode {
  return {
    type: "element",
    properties: { style: `color:var(--shiki-${token})` },
    children: [{ type: "text", value }],
  };
}

/** Each span of the recoloured line, as `text|token`. */
function coloured(...spans: Array<ShellNode>): ReadonlyArray<string> {
  const line: ShellNode = { type: "element", children: spans };
  colourShellLine(line);
  return (line.children ?? []).map((child) => {
    const style = String(child.properties?.["style"]);
    return `${child.children?.[0]?.value}|${style.slice("color:var(--shiki-".length, -1)}`;
  });
}

describe("a shell line's colours", () => {
  it("tells an option and a bare word from a path and a quoted string", () => {
    expect(
      coloured(
        span("phax", "token-function"),
        span(" run", "token-string"),
        span(" --plan", "token-string"),
        span(" docs/plans/a-plan.md", "token-string"),
        span(" 'two words'", "token-string"),
      ),
    ).toEqual([
      "phax|token-function",
      " run|foreground",
      " --plan|token-constant",
      " docs/plans/a-plan.md|token-string",
      " 'two words'|token-string",
    ]);
  });

  it("puts a placeholder the grammar cut in pieces back in one colour", () => {
    expect(
      coloured(
        span(" <", "token-keyword"),
        span("pla", "token-string"),
        span("n", "foreground"),
        span(">", "token-keyword"),
      ),
    ).toEqual([
      " <|token-parameter",
      "pla|token-parameter",
      "n|token-parameter",
      ">|token-parameter",
    ]);
  });

  it("leaves a redirection alone", () => {
    expect(coloured(span(" <", "token-keyword"), span(" task.json", "token-string"))).toEqual([
      " <|token-keyword",
      " task.json|token-string",
    ]);
  });

  it("knows a shell's code blocks", () => {
    expect(isShell("bash")).toBe(true);
    expect(isShell("json")).toBe(false);
  });
});

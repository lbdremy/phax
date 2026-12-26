import { describe, expect, it } from "vitest";
import {
  namesKnownProgram,
  readInstructionCommandSpans,
} from "../../../src/domain/plan/instructionCommands.js";

function phase(id: string, instructions: readonly string[] | null): string {
  return [
    `## ${id} — Step {#${id}-step}`,
    "",
    "**Recommended model:** claude-sonnet-5-6",
    "**Recommended effort:** medium",
    "",
    ...(instructions === null ? [] : ["### Detailed instructions", "", ...instructions, ""]),
    "### Planned files to create",
    "",
    "- Mention `git add -A` here, which is another section.",
    "",
  ].join("\n");
}

// The command-span rule (at least two words, the first matching ^[a-z0-9._-]+$) as one span of
// inline code under a phase's Detailed instructions reads it.
const spansOf = (code: string): readonly string[] =>
  readInstructionCommandSpans(
    ["# Plan", "", phase("phase-01", [`- Use \`${code}\`.`])].join("\n"),
  ).flatMap((each) => each.spans);

describe("a command span", () => {
  it.each([
    ["git rm -r", "git rm -r"],
    ["git mv", "git mv"],
    ["pnpm exec tsx scripts/a.ts", "pnpm exec tsx scripts/a.ts"],
    ["node --check x.js", "node --check x.js"],
    ["npx tsc.exe --noEmit", "npx tsc.exe --noEmit"],
    ["docker_run -it x", "docker_run -it x"],
    ["git   rm  -r", "git rm -r"],
  ])("accepts %j", (code, span) => {
    expect(spansOf(code)).toEqual([span]);
  });

  it.each([
    ["a path", "src/a.ts"],
    ["a file name", "phax.json"],
    ["a single word", "pnpm"],
    ["a call", "Effect.gen(function* () {})"],
    ["a call with a space", "foo(a, b)"],
    ["an assignment", "FOO=1 pnpm test"],
    ["a variable", "$HOME x"],
    ["a path as first word", "./run.sh --fast"],
    ["a scheme", "node:fs readFile"],
    ["an uppercase first word", "Effect gen"],
  ])("rejects %s", (_name, code) => {
    expect(spansOf(code)).toEqual([]);
  });
});

describe("readInstructionCommandSpans", () => {
  it("reads the inline command spans under each phase's Detailed instructions, deduplicated, in order", () => {
    const plan = [
      "# Plan",
      "",
      "## Gate profile",
      "",
      "`standard`",
      "",
      phase("phase-01", [
        "- Run `pnpm exec tsx a.ts`, then `git rm -r`, then `pnpm  exec tsx a.ts` again.",
        "- Read `src/a.ts`.",
      ]),
      phase("phase-02", ["- Only prose."]),
      phase("phase-03", null),
    ].join("\n");

    expect(readInstructionCommandSpans(plan)).toEqual([
      { phase: "phase-01", spans: ["pnpm exec tsx a.ts", "git rm -r"] },
      { phase: "phase-02", spans: [] },
      { phase: "phase-03", spans: [] },
    ]);
  });

  it("ignores fenced code and every other section", () => {
    const plan = [
      "# Plan",
      "",
      phase("phase-01", [
        "- Run `git mv a b`.",
        "",
        "```sh",
        "git rm -r src",
        "```",
        "",
        "    git clean -fd",
        "",
        "```ts",
        "const x = `pnpm install`;",
        "```",
      ]),
    ].join("\n");

    expect(readInstructionCommandSpans(plan)).toEqual([
      { phase: "phase-01", spans: ["git mv a b"] },
    ]);
  });

  it("reads a span nested in a list item, emphasis or a link", () => {
    const plan = [
      "# Plan",
      "",
      phase("phase-01", ["1. Then **run `git rm -r`** or [`git mv a b`](x)."]),
    ].join("\n");

    expect(readInstructionCommandSpans(plan)).toEqual([
      { phase: "phase-01", spans: ["git rm -r", "git mv a b"] },
    ]);
  });
});

describe("namesKnownProgram", () => {
  it.each([
    ["git rm -r old/", [], true],
    ["foo run x", ["foo run"], true],
    ["phax plans lint", ["phax plans"], false],
    ["your rights", [], false],
    ["Git rm", [], false],
  ] as const)("%s with %j is %s", (span, allowances, expected) => {
    expect(namesKnownProgram(span, allowances)).toBe(expected);
  });
});

import { describe, expect, it } from "vitest";
import {
  commandWords,
  findDuplicateCommand,
  stepCommandKey,
} from "../../src/domain/gate/commandWords.js";
import type { StepCommand } from "../../src/domain/gate/stepCommand.js";

describe("commandWords", () => {
  it("splits on runs of whitespace and ignores the ends", () => {
    expect(commandWords("  pnpm   test\t--run ")).toEqual(["pnpm", "test", "--run"]);
    expect(commandWords("   ")).toEqual([]);
  });
});

/** Whether two step commands are the same command (`stepCommandKey`). */
const sameCommand = (a: StepCommand, b: StepCommand): boolean =>
  stepCommandKey(a) === stepCommandKey(b);

describe("the same command", () => {
  it("holds for commands that split into the same words", () => {
    expect(sameCommand("pnpm  test", "pnpm test")).toBe(true);
    expect(sameCommand(" pnpm test ", "pnpm test")).toBe(true);
  });

  it("fails for commands with other words", () => {
    expect(sameCommand("pnpm run test", "pnpm test")).toBe(false);
    expect(sameCommand("pnpm test", "pnpm test --run")).toBe(false);
    expect(sameCommand("node scripts/b.mjs", "node scripts/c.mjs")).toBe(false);
  });
});

function steps(...commands: StepCommand[]) {
  return commands.map((command) => ({ command }));
}

describe("findDuplicateCommand", () => {
  it("names the first pair of steps with the same command, 1-based", () => {
    expect(
      findDuplicateCommand(steps("pnpm test", "node scripts/audit.mjs", "pnpm  test")),
    ).toEqual({ command: "pnpm test", first: 1, second: 3 });
  });

  it("finds nothing when every command is distinct", () => {
    expect(findDuplicateCommand(steps("pnpm test", "node scripts/audit.mjs"))).toBeUndefined();
    expect(findDuplicateCommand(steps("pnpm run test", "pnpm test"))).toBeUndefined();
    expect(findDuplicateCommand([])).toBeUndefined();
  });
});

describe("step command keys", () => {
  const last = { pipe: ["oxlint -f json .", "holdline oxlint check"], exit: "last" } as const;
  const firstFailure = {
    pipe: [" oxlint  -f json .", "holdline oxlint check "],
    exit: "first-failure",
  } as const;

  it("makes two pipes with the same words the same command, whatever their exit rule", () => {
    expect(stepCommandKey(last)).toBe(stepCommandKey(firstFailure));
    expect(sameCommand(last, firstFailure)).toBe(true);
    expect(findDuplicateCommand(steps("pnpm test", last, firstFailure))).toEqual({
      command: "oxlint -f json . | holdline oxlint check",
      first: 2,
      second: 3,
    });
  });

  it("never makes a string holding | the same command as a pipe", () => {
    const joined = "oxlint -f json . | holdline oxlint check";
    expect(sameCommand(joined, last)).toBe(false);
    expect(findDuplicateCommand(steps(joined, last))).toBeUndefined();
  });

  it("tells pipes apart by either command's words", () => {
    const otherConsumer = {
      pipe: ["oxlint -f json .", "holdline oxlint prune"],
      exit: "last",
    } as const;
    const swapped = { pipe: ["holdline oxlint check", "oxlint -f json ."], exit: "last" } as const;
    expect(findDuplicateCommand(steps(last, otherConsumer, swapped))).toBeUndefined();
  });
});

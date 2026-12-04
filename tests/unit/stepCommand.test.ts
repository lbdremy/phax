import { describe, expect, it } from "vitest";
import { displayStepCommand, stepCommandStrings } from "../../src/domain/gate/stepCommand.js";

const pipe = {
  pipe: ["pnpm exec vitest run --reporter=json", "node tools/judge.mjs"],
  exit: "first-failure",
} as const;

describe("displayStepCommand", () => {
  it("prints a string as written", () => {
    expect(displayStepCommand("pnpm  test")).toBe("pnpm  test");
  });

  it("prints a string holding | as written, never as a pipe", () => {
    expect(displayStepCommand("a | b")).toBe("a | b");
  });

  it("prints a pipe as <producer> | <consumer>, whatever its exit rule", () => {
    expect(displayStepCommand(pipe)).toBe(
      "pnpm exec vitest run --reporter=json | node tools/judge.mjs",
    );
    expect(displayStepCommand({ ...pipe, exit: "last" })).toBe(displayStepCommand(pipe));
  });

  it("prints a list as its elements joined by ; , a pipe among strings", () => {
    expect(displayStepCommand(["pnpm format", pipe, "pnpm lint"])).toBe(
      "pnpm format; pnpm exec vitest run --reporter=json | node tools/judge.mjs; pnpm lint",
    );
  });

  it("prints a list of one as its element", () => {
    expect(displayStepCommand(["pnpm format"])).toBe("pnpm format");
  });
});

describe("stepCommandStrings", () => {
  it("gives a string itself, a pipe its producer then its consumer, a list its elements' strings", () => {
    expect(stepCommandStrings("pnpm test")).toEqual(["pnpm test"]);
    expect(stepCommandStrings(pipe)).toEqual(pipe.pipe);
    expect(stepCommandStrings(["pnpm format", pipe])).toEqual(["pnpm format", ...pipe.pipe]);
  });
});

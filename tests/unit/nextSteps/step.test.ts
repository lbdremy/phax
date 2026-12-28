import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { phaxStep } from "../../../src/domain/nextSteps/step.js";
import { NextStep } from "../../../src/schemas/nextStep.js";

describe("phaxStep", () => {
  it("puts phax first and keeps each word as one unquoted element", () => {
    const step = phaxStep(["resume", "a run", "it's", ""], "Resume the run.", "operator");

    expect(step).toEqual({
      argv: ["phax", "resume", "a run", "it's", ""],
      why: "Resume the run.",
      approval: "operator",
    });
  });

  it("builds a value the schema decodes", () => {
    const step = phaxStep(["ls"], "List the runs.", "none");

    const decoded = Schema.decodeUnknownResult(NextStep, { onExcessProperty: "error" })(step);
    expect(decoded).toEqual(Result.succeed(step));
  });
});

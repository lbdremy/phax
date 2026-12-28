import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { forCaller } from "../../../src/domain/nextSteps/caller.js";
import { phaxStep } from "../../../src/domain/nextSteps/step.js";
import { PHASE_GUARD_CLASSIFICATION } from "../../../src/domain/security/phaseGuard.js";
import { NextStep } from "../../../src/schemas/nextStep.js";

describe("forCaller", () => {
  it("leaves every step as it is outside a phase worktree", () => {
    const steps = [phaxStep(["resume", "my-run", "--yes"], "Resume the run.", "operator")];

    expect(forCaller(steps, false)).toEqual(steps);
  });

  it.each(Object.entries(PHASE_GUARD_CLASSIFICATION))(
    "inside a phase worktree, a step for phax %s, which the guard has %s there",
    (command, guard) => {
      const step = phaxStep([...command.split(" "), "a run"], "Go on.", "none");

      expect(forCaller([step], true)).toEqual([
        guard === "allowed"
          ? step
          : {
              argv: null,
              why: `Go on. Run it from the main checkout: \`phax ${command} 'a run'\`.`,
              approval: "none",
            },
      ]);
    },
  );

  it("refuses there an allowed command whose option acts on an artifact, and only with it", () => {
    const apply = phaxStep(["plans", "status", "--apply"], "Flip the stale plans.", "operator");
    const read = phaxStep(["plans", "status"], "See the plans.", "none");
    const word = phaxStep(["plans", "status", "--", "--apply"], "See the plans.", "none");

    expect(forCaller([apply, read, word], true)).toEqual([
      {
        argv: null,
        why: "Flip the stale plans. Run it from the main checkout: `phax plans status --apply`.",
        approval: "operator",
      },
      read,
      word,
    ]);
  });

  it("refuses there a command nobody classified, as the guard does", () => {
    const [step] = forCaller([phaxStep(["frobnicate"], "Try it.", "none")], true);

    expect(step?.argv).toBeNull();
  });

  it("keeps a step with no command, and answers steps the schema decodes", () => {
    const bare: NextStep = { argv: null, why: "Put the file back.", approval: "none" };
    const steps = forCaller([bare, phaxStep(["resume", "r"], "Resume.", "none")], true);

    expect(steps[0]).toEqual(bare);
    expect(Schema.decodeUnknownResult(Schema.Array(NextStep))(steps)).toEqual(
      Result.succeed(steps),
    );
  });
});

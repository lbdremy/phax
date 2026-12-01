// definePreflight runs its check once and brands the check's result on success; on refusal it
// fails with the check's own error and brands nothing.
import { Cause, Data, Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";
import { definePreflight, type Proof } from "../../src/app/proof.js";

type TestProof = Proof<{ readonly n: number }, "TestProof">;

class Refused extends Data.TaggedError("Refused")<{ readonly n: number }> {}

function recordingPreflight() {
  const calls: number[] = [];
  const refusal = new Refused({ n: -1 });
  const preflight = definePreflight<{ readonly n: number }, "TestProof">()((n: number) => {
    calls.push(n);
    return n >= 0 ? Effect.succeed({ n }) : Effect.fail(refusal);
  });
  return { calls, refusal, preflight };
}

describe("definePreflight", () => {
  it("runs the check once and answers its value as the proof", async () => {
    const { calls, preflight } = recordingPreflight();
    const proof: TestProof = await Effect.runPromise(preflight(3));
    expect(calls).toEqual([3]);
    expect(proof).toEqual({ n: 3 });
  });

  it("fails with the check's own error and yields no value", async () => {
    const { calls, refusal, preflight } = recordingPreflight();
    const exit = await Effect.runPromiseExit(preflight(-1));
    expect(calls).toEqual([-1]);
    expect(Exit.isSuccess(exit)).toBe(false);
    // The failure is the check's own error, and only it: no defect, no other reason.
    expect(await Effect.runPromise(Effect.flip(preflight(-1)))).toBe(refusal);
    expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(false);
  });
});

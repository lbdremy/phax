import { describe, expect, it } from "vitest";
import { Effect, Layer, Result } from "effect";
import { run } from "../../src/app/effectRunner.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { makeFakeSystemTelemetry } from "../../src/infra/fakes/systemTelemetry.js";

const RUN_PATH = "/state/runs/garden.fix";

describe("ParkReviewStop without a phase folder", () => {
  // The refusal reads problem first, then the review stop's path on an `at:` line.
  it("refuses, naming the review stop and its path", async () => {
    const layer = Layer.mergeAll(
      makeFakeFileSystem().layer,
      makeFakeGit().layer,
      makeFakeShell().layer,
      makeFakeSystemTelemetry().layer,
    );
    const result = await Effect.runPromise(
      Effect.result(
        run({ type: "ParkReviewStop" }, { runPath: RUN_PATH, shortName: "fix" }).pipe(
          Effect.provide(layer),
        ),
      ),
    );
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.message).toBe(
        [
          "`review-stop.json` cannot be parked, because there is no phase folder to park it in",
          `  at: ${RUN_PATH}/review-stop.json`,
        ].join("\n"),
      );
    }
  });
});

/**
 * The steps of a run of another project (spec next-steps-as-data §5.2): each argv runs as is from
 * the directory of the call, so it names the run by its qualified name. The project that makes the
 * call has a run of the same short name, which a bare name would act on instead.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { helpWith } from "../../src/domain/errors.js";
import { resetFailed } from "../../src/cli/definitions/resetPhaseErrors.js";
import { phaxStep } from "../../src/domain/nextSteps/step.js";
import { NextStep } from "../../src/schemas/nextStep.js";
import { withSchemaUrl } from "../../src/schemas/persisted.js";
import { phaxCall } from "../helpers/runnerCall.js";
import {
  type ConfirmRepo,
  createConfirmRepo,
  seedFailedPhaseRun,
  seedInReviewRun,
  type SeededRun,
} from "./helpers/confirmRunFixture.js";

vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

const WithNext = Schema.Struct({ next: Schema.Array(NextStep) });
const Answer = Schema.fromJsonString(Schema.Struct({ outcome: WithNext }));
const ErrorLine = Schema.fromJsonString(
  Schema.Struct({ fields: Schema.Struct({ message: Schema.String }), ...WithNext.fields }),
);

let fixture: ConfirmRepo;

beforeEach(() => {
  fixture = createConfirmRepo();
  vi.spyOn(process, "cwd").mockReturnValue(fixture.repo);
});

afterEach(() => {
  vi.restoreAllMocks();
  fixture.cleanup();
});

/** Makes the calls that follow come from the project `orchard`, with `run` in the registry. */
function callFromAnotherProject(run: SeededRun, state: string): void {
  const config = join(fixture.repo, "phax.json");
  writeFileSync(
    config,
    readFileSync(config, "utf8").replace(`"name": "${fixture.namespace}"`, '"name": "orchard"'),
  );
  writeFileSync(
    join(fixture.stateRoot, "registry.json"),
    JSON.stringify(
      withSchemaUrl("registry", {
        runs: [
          {
            namespace: fixture.namespace,
            shortName: run.shortName,
            runId: `${run.shortName}-1793610000000`,
            state,
            branch: `phax/${run.shortName}`,
            projectName: fixture.namespace,
            phasesCount: 4,
            createdAt: "2026-11-02T09:00:00.000Z",
            updatedAt: "2026-11-02T09:00:00.000Z",
          },
        ],
      }),
    ),
  );
}

const argvs = (steps: readonly NextStep[]) => steps.flatMap(({ argv }) => (argv ? [argv] : []));

describe("a run of another project", () => {
  it("in review: every step names it as the call did", async () => {
    const run = seedInReviewRun(fixture);
    callFromAnotherProject(run, "review_open");

    const call = await phaxCall(["resume", run.runKey, "--json"]);

    expect(call.code, call.err).toBe(0);
    expect(argvs(Schema.decodeUnknownSync(Answer)(call.out).outcome.next)).toEqual([
      ["phax", "publish-pr", run.runKey],
      ["phax", "open", run.runKey],
      ["phax", "shell", run.runKey],
      ["phax", "enter", run.runKey],
      ["phax", "archive", run.runKey],
    ]);
  });

  it("failed: the refused resume names it in its steps and in its sentence", async () => {
    const run = seedFailedPhaseRun(fixture);
    callFromAnotherProject(run, "failed");

    const call = await phaxCall(["resume", run.runKey, "--yes", "--json"]);

    expect(call.code).toBe(1);
    const { fields, next } = Schema.decodeUnknownSync(ErrorLine)(call.errLines.at(-1));
    expect(argvs(next)[0]).toEqual(["phax", "reset-phase", run.runKey, "--yes"]);
    expect(fields.message).toContain(`phax reset-phase ${run.runKey} --yes`);
  });

  it("a refused reset names it in the step to take first", () => {
    const step = phaxStep(
      ["reset-phase", "garden-sync", "phase-02", "--yes"],
      "Reset that phase first.",
      "operator",
    );
    const refused = Object.assign(new Error(helpWith("reset it first with ", step)), {
      steps: [step],
    });

    const { message, next } = resetFailed(
      refused,
      { qualifiedName: "example.garden-sync", crossProject: true },
      "example.garden-sync",
    );

    expect(argvs(next)).toEqual([
      ["phax", "reset-phase", "example.garden-sync", "phase-02", "--yes"],
    ]);
    expect(message).toContain("`phax reset-phase example.garden-sync phase-02 --yes`");
  });
});

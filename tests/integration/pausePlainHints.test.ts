/**
 * Pause outcomes, retry hints and resume-instructions.md name the plain `phax resume <run> --yes`,
 * without `--provider-priority`: the run records its priority and every resume keeps it (spec
 * run-state-truth §5.17, ac-plain-hints).
 *
 * The run is a current run made by `phax run --provider-priority claude-code`
 * (tests/helpers/recordedRunFixture.ts), paused on a rate limit. A second `phax run --json` of the
 * same repository, paused on a rate limit before its phase-01, gives the `paused` outcome `phax
 * run` answers; a resume of the first run that pauses again gives the one `phax resume` answers.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as Schema from "effect/Schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type PausedOutcome, RunAnswer } from "../../src/cli/definitions/runOutcome.js";
import { createRecordedRun, type RecordedRun } from "../helpers/recordedRunFixture.js";

// HOME goes to a temporary folder, so nothing reaches the developer's dotfiles.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});
// No provider CLI is reachable: every session is played by the fixture's fake provider.
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const { Layer } = await import("effect");
  const { Backend } = await import("../../src/ports/backend.js");
  const { recordedRunBackend } = await import("../helpers/recordedRunFixture.js");
  return {
    ...actual,
    makeNodeBackendLayer: vi.fn(() => Layer.succeed(Backend, recordedRunBackend())),
  };
});

let run: RecordedRun | undefined;

afterEach(() => {
  run?.cleanup();
  run = undefined;
});

type PausedAnswer = RunAnswer & { readonly outcome: PausedOutcome };

/** The answer `--json` wrote, decoded by the run and resume answer schema: a pause. */
function pausedAnswer(out: string): PausedAnswer {
  const answer = Schema.decodeUnknownSync(RunAnswer)(JSON.parse(out));
  const { outcome } = answer;
  if (outcome.kind !== "paused") throw new Error(`not a pause: ${out}`);
  return { ...answer, outcome };
}

const priorityRun = () =>
  createRecordedRun({
    profile: "secure",
    homePriority: ["claude-code", "codex-cli"],
    runFlags: ["--provider-priority", "claude-code"],
  });

/** The short name of a qualified one (`<namespace>.<short-name>`). */
const shortNameOf = (qualifiedName: string): string =>
  qualifiedName.slice(qualifiedName.lastIndexOf(".") + 1);

/** The paused answer's steps, and the commands of the resume-instructions.md it names: the plain
 *  resume first, then the phase the limit paused. */
function expectPlainHints(answer: PausedAnswer, phase: string): void {
  const shortName = shortNameOf(answer.qualifiedName);
  const plain = `phax resume ${shortName} --yes`;
  expect(answer.outcome).toMatchObject({ kind: "paused", reason: "limit", phase });
  expect(answer.outcome.next.map((step) => step.argv)).toEqual([
    ["phax", "resume", shortName, "--yes"],
    ["phax", "enter-phase", shortName, phase],
  ]);
  expect(answer.outcome.lines.join("\n")).not.toContain("--provider-priority");
  expect(answer.outcome.resumeInstructions).not.toBeNull();
  const instructions = readFileSync(answer.outcome.resumeInstructions ?? "", "utf8");
  expect(instructions).toContain(`\`\`\`bash\n${plain}\n\`\`\``);
  expect(instructions).toContain(`phax enter-phase ${shortName} ${phase}\n`);
  expect(instructions).not.toContain("--provider-priority");
}

describe("pause hints name the plain resume", { timeout: 120_000 }, () => {
  // ac-plain-hints
  it("phax run --json answers a rate-limited pause with the plain resume command", async () => {
    run = await priorityRun();
    run.pauseBefore("phase-01");

    const paused = await run.call([
      "run",
      "--plan",
      "plan.md",
      "--provider-priority",
      "claude-code",
      "--json",
    ]);

    expect(paused.code, paused.err).not.toBe(0);
    const answer = pausedAnswer(paused.out);
    expect(answer.qualifiedName).not.toBe(run.runRef);
    expectPlainHints(answer, "phase-01");
    expect(answer.outcome.resumeInstructions).toBe(
      join(run.stateRoot, "runs", answer.qualifiedName, "resume-instructions.md"),
    );
  });

  // ac-plain-hints
  it("phax resume --json that pauses again answers with the plain resume command", async () => {
    run = await priorityRun();
    run.pauseBefore("phase-03");

    const paused = await run.call(["resume", run.runRef, "--yes", "--json"]);

    expect(paused.code, paused.err).not.toBe(0);
    const answer = pausedAnswer(paused.out);
    expect(answer.qualifiedName).toBe(run.runRef);
    expectPlainHints(answer, "phase-03");
  });
});

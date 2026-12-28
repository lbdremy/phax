import { describe, expect, it } from "vitest";
import { exitCodeForError } from "../../src/cli/commands/runLayers.js";
import { plannedNoChangeFailure, runExits } from "../../src/cli/definitions/runOutcome.js";
import { PhaseHadNoChangesError, PhaseMadeNoPlannedChangesError } from "../../src/domain/errors.js";

const ctx = {
  qualifiedName: "test-project.remove-tooling",
  shortName: "remove-tooling",
  runFolder: "/state/runs/test-project.remove-tooling",
};

function failure(plannedFiles: readonly string[]): PhaseMadeNoPlannedChangesError {
  return new PhaseMadeNoPlannedChangesError({
    message:
      "phase `phase-02` planned file changes and made none, because the worktree is clean after the agent finished",
    phaseId: "phase-02",
    plannedFiles,
    worktreePath: "/state/worktrees/test-project.remove-tooling/phase-02",
    runPath: ctx.runFolder,
  });
}

/** Warnings that ride on a failure and hold no step. */
function riding(followUps: readonly string[]) {
  return { followUps, problems: followUps, next: [] };
}

/** The text run and resume print for the failure, its warnings after it. */
function textOf(plannedFiles: readonly string[], followUps: readonly string[] = []): string {
  const answered = plannedNoChangeFailure(failure(plannedFiles), ctx, riding(followUps));
  if (answered === null) throw new Error("expected the failure to be rendered");
  return answered.message;
}

const RECOVERY = [
  "",
  "The agent may have stopped on a command it was not granted; its transcript is in the phase folder.",
  "",
  "Next steps:",
  "  • Inspect the phase.",
  "    phax enter-phase remove-tooling phase-02",
  "  • Restart the phase. A person must agree first.",
  "    phax reset-phase remove-tooling phase-02 --yes",
  "  • Then resume.",
  "    phax resume remove-tooling --yes",
];

describe("a run failed because a phase planned file changes and made none", () => {
  // ac-planned-no-change-message (the CLI rendering)
  it("names the run and the phase, the first two planned files with a count of the rest, then the recovery", () => {
    expect(
      textOf(["scripts/migrate-effect4.ts", "scripts/codemods/", "scripts/a.ts", "scripts/b.ts"]),
    ).toBe(
      [
        "run `test-project.remove-tooling` failed, because phase `phase-02` planned file changes and made none",
        "  planned: scripts/migrate-effect4.ts, scripts/codemods/ (2 more)",
        ...RECOVERY,
        "See /state/runs/test-project.remove-tooling/resume-instructions.md for details.",
      ].join("\n"),
    );
  });

  it("counts no more when every planned file is shown", () => {
    expect(textOf(["src/a.ts"]).split("\n")[1]).toBe("  planned: src/a.ts");
    expect(textOf(["src/b.ts", "src/a.ts"]).split("\n")[1]).toBe("  planned: src/b.ts, src/a.ts");
  });

  it("never offers to continue with the next phase", () => {
    expect(textOf(["src/a.ts"])).not.toContain("Continue with the next phase");
  });

  it("exits 1, the generic failure, never the no-changes pause's 9, with its warnings last", () => {
    expect(exitCodeForError(failure(["src/a.ts"]))).toBe(1);
    expect(runExits.RunFailedError).toBe(1);
    expect(plannedNoChangeFailure(failure(["src/a.ts"]), ctx, riding([]))).toMatchObject({
      _tag: "RunFailedError",
    });
    expect(textOf(["src/a.ts"], ["warning: the record was refused"])).toBe(
      `${textOf(["src/a.ts"])}\nwarning: the record was refused`,
    );
  });

  it("leaves every other failure to the pause or the generic failure lines", () => {
    const pause = new PhaseHadNoChangesError({
      message: "phase `phase-02` produced no changes",
      phaseId: "phase-02",
      worktreePath: "/wt",
      runPath: ctx.runFolder,
    });
    expect(plannedNoChangeFailure(pause, ctx, riding([]))).toBeNull();
    expect(plannedNoChangeFailure(new Error("boom"), ctx, riding([]))).toBeNull();
    expect(exitCodeForError(pause)).toBe(9);
  });
});

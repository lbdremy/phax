import { describe, expect, it } from "vitest";
import { fullName } from "../../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../../src/cli/definitions/program.js";
import {
  PHASE_GUARD_CLASSIFICATION,
  isPhaseWorktree,
  phaseGuardRefusal,
} from "../../../src/domain/security/phaseGuard.js";

describe("phase guard — classification", () => {
  it("classifies every command of phaxProgram, and nothing else", () => {
    const registered = phaxProgram.commands.map((command) => fullName(command).join(" "));
    expect(Object.keys(PHASE_GUARD_CLASSIFICATION).toSorted()).toEqual(registered.toSorted());
  });

  it("allows phax brief and the read-only commands", () => {
    for (const path of [
      "brief",
      "plans lint",
      "plans overview",
      "plans status",
      "artifact status",
      "artifact schema",
      "records explain",
      "records status",
      "ls",
      "path",
    ]) {
      expect(phaseGuardRefusal(path), path).toBeUndefined();
    }
  });

  it("allows the four phax handoff commands, which write nothing but the draft (ac-guard)", () => {
    for (const path of ["handoff justify", "handoff add", "handoff check", "handoff deviations"]) {
      expect(PHASE_GUARD_CLASSIFICATION[path], path).toBe("allowed");
      expect(phaseGuardRefusal(path), path).toBeUndefined();
    }
  });

  it("names phax handoff in the refusal sentence", () => {
    expect(phaseGuardRefusal("run")).toContain(
      "(inside, only phax brief, phax architecture, phax handoff and read-only commands run)",
    );
  });

  it("refuses the commands that act on phax state or an artifact's lifecycle", () => {
    for (const path of ["run", "resume", "archive", "unlock", "artifact approve", "records sync"]) {
      expect(phaseGuardRefusal(path), path).toBe(
        `✗ phax ${path} is not available inside a phase worktree; run it from the main checkout (inside, only phax brief, phax architecture, phax handoff and read-only commands run)`,
      );
    }
  });

  it("refuses phax do as it refuses phax run, since it names a run and makes its worktree (ac-phase-guard)", () => {
    expect(PHASE_GUARD_CLASSIFICATION["do"]).toBe("refused");
    expect(PHASE_GUARD_CLASSIFICATION["do"]).toBe(PHASE_GUARD_CLASSIFICATION["run"]);
    expect(phaseGuardRefusal("do", { task: true, by: true })).toBe(
      "✗ phax do is not available inside a phase worktree; run it from the main checkout (inside, only phax brief, phax architecture, phax handoff and read-only commands run)",
    );
  });

  it("refuses schema upgrade, which rewrites phax.json, phax.local.json and the operator's home config", () => {
    expect(PHASE_GUARD_CLASSIFICATION["schema upgrade"]).toBe("refused");
    expect(phaseGuardRefusal("schema upgrade")).toBe(
      "✗ phax schema upgrade is not available inside a phase worktree; run it from the main checkout (inside, only phax brief, phax architecture, phax handoff and read-only commands run)",
    );
  });

  it("refuses artifact migrate-documents, which rewrites and commits live sidecars", () => {
    expect(PHASE_GUARD_CLASSIFICATION["artifact migrate-documents"]).toBe("refused");
    expect(phaseGuardRefusal("artifact migrate-documents")).toBe(
      "✗ phax artifact migrate-documents is not available inside a phase worktree; run it from the main checkout (inside, only phax brief, phax architecture, phax handoff and read-only commands run)",
    );
  });

  it("refuses artifact decide, which spawns a session and commits the artifact (§5.9)", () => {
    expect(PHASE_GUARD_CLASSIFICATION["artifact decide"]).toBe("refused");
    expect(phaseGuardRefusal("artifact decide")).toBe(
      "✗ phax artifact decide is not available inside a phase worktree; run it from the main checkout (inside, only phax brief, phax architecture, phax handoff and read-only commands run)",
    );
  });

  it("refuses plans estimate, which spends a model request and reads machine-wide history", () => {
    expect(PHASE_GUARD_CLASSIFICATION["plans estimate"]).toBe("refused");
    expect(phaseGuardRefusal("plans estimate", { probe: false })).toBe(
      "✗ phax plans estimate is not available inside a phase worktree; run it from the main checkout (inside, only phax brief, phax architecture, phax handoff and read-only commands run)",
    );
  });

  it("refuses plans status --apply, which flips and commits plan statuses", () => {
    expect(phaseGuardRefusal("plans status", { apply: true })).toBeDefined();
    expect(phaseGuardRefusal("plans status", { json: true })).toBeUndefined();
  });

  it("refuses an unclassified command", () => {
    expect(phaseGuardRefusal("some-new-command")).toBeDefined();
  });
});

describe("phase guard — detection", () => {
  it("is a phase worktree only when linked and holding .phax-context/", () => {
    expect(isPhaseWorktree({ isLinkedWorktree: true, hasPhaxContext: true })).toBe(true);
    expect(isPhaseWorktree({ isLinkedWorktree: true, hasPhaxContext: false })).toBe(false);
    expect(isPhaseWorktree({ isLinkedWorktree: false, hasPhaxContext: true })).toBe(false);
    expect(isPhaseWorktree({ isLinkedWorktree: false, hasPhaxContext: false })).toBe(false);
  });
});

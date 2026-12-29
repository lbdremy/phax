import { describe, expect, it } from "vitest";
import {
  buildResumeInstructions,
  type ResumeInstructionsInput,
} from "../../src/app/resumeInstructions.js";
import { stopPhaxCommands } from "../../src/domain/interactive/reviewStop.js";
import { commandLine } from "../../src/domain/nextSteps/render.js";
import { buildWhatsNext } from "../../src/domain/whatsNext.js";

type WhatsNextScenario = Parameters<typeof buildWhatsNext>[0];

/** The phax commands of the document's bash blocks, in order. */
const phaxCommandsIn = (md: string): ReadonlyArray<string> =>
  [...md.matchAll(/```bash\n([\s\S]*?)```/g)]
    .flatMap((block) => (block[1] ?? "").split("\n"))
    .filter((line) => line.startsWith("phax "));

const NOW = new Date("2026-06-19T12:00:00.000Z");
const FUTURE_RESET = "2026-06-19T13:00:00.000Z";

const BASE: ResumeInstructionsInput = {
  runPath: "/runs/my-run",
  shortName: "my-run",
  reason: "Rate limit",
  now: NOW,
  platform: "darwin",
};

describe("buildResumeInstructions — limit variant", () => {
  it("contains caffeinate command for darwin when resetAt is in the future", () => {
    const md = buildResumeInstructions({ ...BASE, resetAt: FUTURE_RESET });
    expect(md).toContain("caffeinate -i sh -c 'sleep 3660; phax resume my-run --yes'");
    expect(md).toContain("```bash\nphax resume my-run --yes\n```");
  });

  it("contains systemd-inhibit command for linux", () => {
    const md = buildResumeInstructions({
      ...BASE,
      platform: "linux",
      resetAt: FUTURE_RESET,
    });
    expect(md).toContain("systemd-inhibit --what=idle:sleep");
    expect(md).toContain("sh -c 'sleep 3660; phax resume my-run --yes'");
  });

  it("falls back to plain resume command when resetAt is absent", () => {
    const md = buildResumeInstructions({ ...BASE, resetAt: undefined });
    expect(md).toContain("```bash\nphax resume my-run --yes\n```");
    expect(md).not.toContain("caffeinate");
  });

  it("includes enter-phase step when phaseId is present", () => {
    const md = buildResumeInstructions({ ...BASE, phaseId: "phase-02" });
    expect(md).toContain("phax enter-phase my-run phase-02");
  });

  it("preserves the Why it stopped section", () => {
    const md = buildResumeInstructions({ ...BASE, resetAt: FUTURE_RESET });
    expect(md).toContain("## Why it stopped");
    expect(md).toContain("Rate limit");
  });

  it("appends the raw message when present", () => {
    const md = buildResumeInstructions({ ...BASE, rawMessage: "quota exceeded" });
    expect(md).toContain("quota exceeded");
  });
});

describe("buildResumeInstructions — gates_exhausted variant", () => {
  const gateBase: ResumeInstructionsInput = {
    ...BASE,
    kind: "gates_exhausted",
    reason: "Gate attempts exhausted",
    phaseId: "phase-03",
  };

  it("contains enter-phase command", () => {
    const md = buildResumeInstructions(gateBase);
    expect(md).toContain("phax enter-phase my-run phase-03");
  });

  it("contains resume command", () => {
    const md = buildResumeInstructions(gateBase);
    expect(md).toContain("phax resume my-run --yes");
  });

  it("contains reset-phase command", () => {
    const md = buildResumeInstructions(gateBase);
    expect(md).toContain("phax reset-phase my-run phase-03");
  });

  it("preserves the Why it stopped section", () => {
    const md = buildResumeInstructions(gateBase);
    expect(md).toContain("## Why it stopped");
  });

  it("names the phase as the missing value, in no bash block, when phaseId is absent", () => {
    const md = buildResumeInstructions({ ...gateBase, phaseId: undefined });
    expect(md).toContain(
      "## Fix the gate in the phase worktree with `phax enter-phase my-run <phase>`: the phase.",
    );
    expect(phaxCommandsIn(md)).toEqual(["phax resume my-run --yes"]);
  });
});

describe("buildResumeInstructions — oracle step stops", () => {
  const exhausted: ResumeInstructionsInput = {
    ...BASE,
    shortName: "refunds",
    kind: "gates_exhausted",
    reason: "Gate checks failed",
    phaseId: "phase-03",
  };
  const refused: ResumeInstructionsInput = {
    ...exhausted,
    kind: "gate_refused",
    reason: "Gate step refused",
    refusal: { command: "node tools/oracle.mjs", reason: "r", remedy: "m" },
  };

  it("an acceptance exhaustion names --skip-acceptance and the configured gate", () => {
    const md = buildResumeInstructions({ ...exhausted, failedStep: "acceptance" });
    expect(md).toContain(
      "This run paused because the acceptance step failed after exhausting all fix attempts.",
    );
    expect(md).toContain("resume with --skip-acceptance: the phase's configured gate still runs");
    expect(md).toContain("phax resume refunds --yes --skip-acceptance");
    expect(md).not.toContain("reset-phase");
  });

  it("an acceptance refusal names --skip-acceptance and the configured gate", () => {
    const md = buildResumeInstructions({ ...refused, failedStep: "acceptance" });
    expect(md).toContain("refused to run");
    expect(md).toContain("resume with --skip-acceptance: the phase's configured gate still runs");
    // One paragraph names both ways on; the resume advice is not repeated.
    expect(md).not.toContain("Either resume as is");
    expect(md.split("No fix attempt was made.")).toHaveLength(2);
    expect(md).toContain("phax resume refunds --yes --skip-acceptance");
  });

  it("a configured step names no --skip-acceptance", () => {
    for (const input of [exhausted, refused]) {
      expect(buildResumeInstructions({ ...input, failedStep: "configured" })).not.toContain(
        "--skip-acceptance",
      );
      expect(buildResumeInstructions(input)).not.toContain("--skip-acceptance");
    }
  });
});

describe("buildResumeInstructions — protected paths", () => {
  const baseline = {
    path: "packages/a/steme.baseline.json",
    kind: "edited",
    entry: "protectedPaths[0]",
    glob: "**/steme.baseline.json",
  } as const;
  const exhausted: ResumeInstructionsInput = {
    ...BASE,
    kind: "gates_exhausted",
    reason: "Gate checks failed",
    phaseId: "phase-02",
    failedStep: "protected-paths",
    protectedChanges: [baseline],
    lastFixTranscript: "/runs/my-run/phase-02/fix-attempt-03.jsonl",
  };

  it("names each path with its kind, says no phase may change it and points to the last fix transcript", () => {
    const md = buildResumeInstructions(exhausted);
    expect(md).toContain(
      "- packages/a/steme.baseline.json — edited (protectedPaths[0] **/steme.baseline.json)",
    );
    expect(md).toContain("No phase of this run may change these paths");
    expect(md).toContain("/runs/my-run/phase-02/fix-attempt-03.jsonl");
  });

  it("gives the two ways on and never offers a phase reset", () => {
    const md = buildResumeInstructions(exhausted);
    expect(md).toContain("phax resume my-run --yes");
    expect(md).toContain("make it on the base branch and start a new run");
    expect(md).not.toContain("reset-phase");
  });

  it("says when no fix attempt was made", () => {
    const md = buildResumeInstructions({ ...exhausted, lastFixTranscript: null });
    expect(md).toContain("No fix attempt was made.");
  });

  it("lists the paths of a failed step too, keeping the step's own opening", () => {
    const md = buildResumeInstructions({ ...exhausted, failedStep: "configured" });
    expect(md).toContain("its gate checks failed after exhausting all fix attempts");
    expect(md).toContain("## Protected paths changed");
  });

  it("lists both the refused step and the protected paths for a refusal", () => {
    const md = buildResumeInstructions({
      ...BASE,
      shortName: "my-run",
      kind: "gate_refused",
      reason: "Gate step refused",
      phaseId: "phase-02",
      failedStep: "configured",
      refusal: {
        command: "node ./audit.mjs",
        reason: "needs hw-rules 2",
        remedy: "pnpm add hw-rules@2",
      },
      protectedChanges: [baseline],
    });
    expect(md).toContain("the gate step `node ./audit.mjs` refused to run");
    expect(md).toContain("packages/a/steme.baseline.json — edited");
    expect(md).toContain("No phase of this run may change these paths");
    expect(md).not.toContain("reset-phase");
  });

  it("names the phase base by its hash and gives the command putting each path back", () => {
    const commit = "0123456789abcdef0123456789abcdef01234567";
    const md = buildResumeInstructions({
      ...exhausted,
      protectedChanges: [
        baseline,
        { ...baseline, path: "packages/b/it's.json", kind: "created" },
        { ...baseline, path: "packages/c/steme.baseline.json", kind: "deleted" },
        { ...baseline, path: "packages/d/steme.baseline.json", kind: "renamed" },
      ],
      protectedRestore: { commit, name: "phase base" },
    });
    expect(md).toContain(`Compared with the phase base, commit ${commit}:`);
    expect(md).toContain(
      [
        "To put each path back to its content at the phase base, run in the phase worktree:",
        "",
        "```bash",
        `git --literal-pathspecs checkout ${commit} -- 'packages/a/steme.baseline.json'`,
        `rm -- 'packages/b/it'\\''s.json'`,
        `git --literal-pathspecs checkout ${commit} -- 'packages/c/steme.baseline.json'`,
        `if git cat-file -e '${commit}:packages/d/steme.baseline.json' 2>/dev/null; then git --literal-pathspecs checkout ${commit} -- 'packages/d/steme.baseline.json'; else rm -- 'packages/d/steme.baseline.json'; fi`,
        "```",
      ].join("\n"),
    );
  });

  it("removes a symbolic link or a nested repository and checks out what the base held there", () => {
    const commit = "0123456789abcdef0123456789abcdef01234567";
    const md = buildResumeInstructions({
      ...exhausted,
      protectedChanges: [
        { ...baseline, path: "packages/e", kind: "symlink" },
        { ...baseline, path: "vendor/n", kind: "nested-repository" },
      ],
      protectedRestore: { commit, name: "phase base" },
    });
    expect(md).toContain(
      `rm -rf -- 'packages/e'; if git cat-file -e '${commit}:packages/e' 2>/dev/null; then git --literal-pathspecs checkout ${commit} -- 'packages/e'; fi`,
    );
    expect(md).toContain(
      "- vendor/n — nested-repository (protectedPaths[0] **/steme.baseline.json)",
    );
  });

  it("names the phase commit after a handoff pause", () => {
    const commit = "89abcdef0123456789abcdef0123456789abcdef";
    const md = buildResumeInstructions({
      ...BASE,
      kind: "protected_paths_changed",
      reason: "Protected paths changed after the commit",
      phaseId: "phase-02",
      protectedChanges: [baseline],
      protectedRestore: { commit, name: "phase commit" },
    });
    expect(md).toContain(`Compared with the phase commit, commit ${commit}:`);
    expect(md).toContain(
      `git --literal-pathspecs checkout ${commit} -- 'packages/a/steme.baseline.json'`,
    );
  });

  it("is today's instructions with no change", () => {
    const md = buildResumeInstructions({
      ...BASE,
      kind: "gates_exhausted",
      phaseId: "phase-02",
      failedStep: "configured",
      protectedChanges: [],
      lastFixTranscript: null,
    });
    expect(md).not.toContain("Protected paths");
    expect(md).toContain("phax reset-phase my-run phase-02");
  });
});

// ac-instructions-same
describe("buildResumeInstructions — its phax commands are the state's steps", () => {
  const phase = { shortName: "my-run", phaseId: "phase-02" } as const;
  const exhausted = {
    ...phase,
    kind: "gates_exhausted",
    protectedChanges: [],
    lastFixTranscript: null,
  } as const;
  const refusal = { command: "node ./audit.mjs", reason: "r", remedy: "m" };
  const refused = { ...phase, ...refusal, kind: "gate_refused", protectedChanges: [] } as const;

  const cases: ReadonlyArray<
    readonly [string, Partial<ResumeInstructionsInput>, WhatsNextScenario]
  > = [
    [
      "a limit",
      { resetAt: FUTURE_RESET },
      { ...phase, kind: "limit", resetAt: FUTURE_RESET, platform: "darwin" },
    ],
    ["a lost network", { kind: "network_failure" }, { ...phase, kind: "network" }],
    [
      "an exhausted gate",
      { kind: "gates_exhausted", failedStep: "configured" },
      { ...exhausted, failedStep: "configured" },
    ],
    [
      "an exhausted acceptance step",
      { kind: "gates_exhausted", failedStep: "acceptance" },
      { ...exhausted, failedStep: "acceptance" },
    ],
    [
      "a refused gate step",
      { kind: "gate_refused", failedStep: "configured", refusal },
      { ...refused, failedStep: "configured" },
    ],
    [
      "a refused before-gate step",
      { kind: "gate_refused", failedStep: "before-gate", refusal },
      { ...refused, failedStep: "before-gate" },
    ],
    [
      "protected paths changed after the commit",
      { kind: "protected_paths_changed" },
      { ...phase, kind: "protected_paths_changed", protectedChanges: [] },
    ],
    [
      "planned changes not made",
      { kind: "planned_no_changes", plannedFiles: ["a.ts"] },
      { ...phase, kind: "phase_planned_no_changes", plannedFiles: ["a.ts"] },
    ],
    [
      "a failed commit",
      { kind: "commit_failed" },
      { ...phase, kind: "interrupted", owed: "commit" },
    ],
    [
      "a failed cleanup",
      { kind: "cleanup_failed" },
      { ...phase, kind: "interrupted", owed: "cleanup" },
    ],
    [
      "a dirty worktree",
      {
        kind: "cleanup_failed",
        worktreePath: "/wt",
        dirtyPaths: [{ kind: "modified", path: "a.ts" }],
      },
      { ...phase, kind: "interrupted", owed: "dirty-worktree" },
    ],
    [
      "a failed artifact completion",
      { kind: "artifact_completion_failed" },
      { ...phase, kind: "interrupted", owed: "artifact-completion" },
    ],
    [
      "a hold point that failed",
      { kind: "hold_point_failed" },
      { ...phase, kind: "interrupted", owed: "stop" },
    ],
    [
      "a refused stop record",
      { kind: "stop_record_refused" },
      { ...phase, kind: "interrupted", owed: "record" },
    ],
    [
      "a stop",
      { kind: "awaiting_review" },
      { kind: "stopped", commands: stopPhaxCommands("my-run", "phase-02") },
    ],
  ];

  it.each(cases)("%s", (_name, input, scenario) => {
    const md = buildResumeInstructions({ ...BASE, phaseId: "phase-02", ...input });
    const { steps } = buildWhatsNext(scenario, NOW);
    expect(phaxCommandsIn(md)).toEqual(
      steps.flatMap((step) => (step.argv === null ? [] : [commandLine(step.argv)])),
    );
    // Each step is a section: its why, its command, then the operator's mark.
    for (const { argv, why, approval } of steps) {
      const section = [
        `## ${why}`,
        "",
        ...(argv === null ? [] : ["```bash", commandLine(argv), "```", ""]),
        ...(approval === "operator" ? ["A person must agree first.", ""] : []),
      ];
      expect(md).toContain(section.join("\n"));
    }
    expect(md.split("A person must agree first.")).toHaveLength(
      steps.filter((step) => step.approval === "operator").length + 1,
    );
  });
});

describe("buildResumeInstructions — gate_refused variant", () => {
  const refusedBase: ResumeInstructionsInput = {
    ...BASE,
    shortName: "hello-world.greet",
    kind: "gate_refused",
    reason: "Gate step refused",
    phaseId: "phase-01",
    worktreePath: "/worktrees/hello-world.greet/phase-01",
    refusal: {
      command: "node ./audit.mjs",
      reason: "the checks need hw-rules 2, and 1 is installed",
      remedy: "pnpm add -D hw-rules@2",
    },
  };

  it("says the step refused, with its reason and its remedy", () => {
    const md = buildResumeInstructions(refusedBase);
    expect(md).toContain("the gate step `node ./audit.mjs` refused to run");
    expect(md).toContain("the checks need hw-rules 2, and 1 is installed");
    expect(md).toContain("pnpm add -D hw-rules@2");
  });

  it("says no fix attempt was made", () => {
    expect(buildResumeInstructions(refusedBase)).toContain("No fix attempt was made.");
  });

  it("names --reload-config for a phax.json fix after a refused before-gate writer", () => {
    const md = buildResumeInstructions({
      ...refusedBase,
      failedStep: "before-gate",
      refusal: {
        command: "prune-debt",
        reason: "it changed .ruleset.json, a protected path outside its protectedWrites",
        remedy: 'make the before-gate step "prune-debt" write only its protectedWrites',
      },
    });
    expect(phaxCommandsIn(md)).toEqual(["phax resume hello-world.greet --yes --reload-config"]);
    expect(md).toContain("A plain resume reads the run's configuration snapshot");
    expect(md).toContain("must reach the run's base, or be followed by a reset of the phase");
  });

  it("resumes, or enters the phase to apply the remedy, and offers no reset", () => {
    const md = buildResumeInstructions(refusedBase);
    expect(phaxCommandsIn(md)).toEqual([
      "phax resume hello-world.greet --yes",
      "phax enter-phase hello-world.greet phase-01",
    ]);
    expect(md).not.toContain("reset-phase");
  });
});

describe("buildResumeInstructions — planned_no_changes variant", () => {
  const md = buildResumeInstructions({
    ...BASE,
    reason: "Planned changes not made",
    kind: "planned_no_changes",
    phaseId: "phase-02",
    worktreePath: "/wt/phase-02",
    sessionId: "sess-02",
    plannedFiles: ["src/b.ts", "src/a.ts", "docs/c.md"],
  });

  it("says the phase planned file changes and made none, lists every planned file, and resets before it resumes", () => {
    expect(md).toBe(
      [
        "# Resume Instructions: my-run",
        "",
        "This run failed, because phase `phase-02` planned file changes and made none:",
        "its worktree was clean after the agent finished. The phase is not skipped.",
        "The agent may have stopped on a command it was not granted; its transcript is in the phase folder.",
        "",
        "## Why it stopped",
        "",
        "- **Reason:** Planned changes not made",
        "- **Current phase:** phase-02",
        "- **Worktree:** /wt/phase-02",
        "- **Claude session:** sess-02",
        "",
        "## Planned file changes",
        "",
        "- `src/b.ts`",
        "- `src/a.ts`",
        "- `docs/c.md`",
        "",
        "## Inspect the phase.",
        "",
        "```bash",
        "phax enter-phase my-run phase-02",
        "```",
        "",
        "## Restart the phase.",
        "",
        "```bash",
        "phax reset-phase my-run phase-02 --yes",
        "```",
        "",
        "A person must agree first.",
        "",
        "## Then resume.",
        "",
        "```bash",
        "phax resume my-run --yes",
        "```",
        "",
      ].join("\n"),
    );
  });

  it("never offers to continue with the next phase", () => {
    expect(md).not.toContain("Continue with the next phase");
    expect(md).not.toContain("--verbose");
  });
});

describe("buildResumeInstructions — cleanup_failed variant", () => {
  const CLEANUP: ResumeInstructionsInput = {
    ...BASE,
    reason: "Cleanup failed",
    kind: "cleanup_failed",
    phaseId: "phase-01",
    worktreePath: "/wt/phase-01",
  };

  it("lists each dirty path under Dirty paths, then the restore commands and the resume", () => {
    const md = buildResumeInstructions({
      ...CLEANUP,
      dirtyPaths: [
        { kind: "deleted", path: "src/app/codeReview.ts-E" },
        { kind: "untracked", path: "notes.txt" },
      ],
    });
    expect(md).toContain(
      [
        "## Dirty paths",
        "",
        "- deleted: src/app/codeReview.ts-E",
        "- untracked: notes.txt",
        "",
      ].join("\n"),
    );
    expect(md).toContain(
      [
        "```bash",
        "git -C '/wt/phase-01' reset --hard HEAD",
        "git -C '/wt/phase-01' clean -fd",
        "```",
        "",
        "## Resume once the worktree is back to the phase commit.",
        "",
        "```bash",
        "phax resume my-run --yes",
        "```",
      ].join("\n"),
    );
    expect(md).not.toContain("stash");
    expect(md).not.toContain("commit or");
  });

  it("renders no gate-exhaustion step when a dirty path is given", () => {
    const md = buildResumeInstructions({
      ...CLEANUP,
      dirtyPaths: [{ kind: "modified", path: "a.ts" }],
    });
    expect(md).not.toContain("Continue with the next phase");
  });

  it("keeps today's text with no dirty path", () => {
    const md = buildResumeInstructions({ ...CLEANUP, dirtyPaths: [] });
    expect(md).toContain(
      "This run paused because the cleanup step failed after the commit landed.",
    );
    expect(md).not.toContain("## Dirty paths");
    expect(buildResumeInstructions(CLEANUP)).toBe(md);
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { stopPhaxCommands } from "../../src/domain/interactive/reviewStop.js";
import { commandLine } from "../../src/domain/nextSteps/render.js";
import { phaxStep } from "../../src/domain/nextSteps/step.js";
import {
  RESUME_BUFFER_SECONDS,
  buildWhatsNext,
  renderWhatsNext,
  resumeWhenClearCommand,
  secondsUntil,
  toKeepAwakePlatform,
  type WhatsNext,
} from "../../src/domain/whatsNext.js";

type WhatsNextScenario = Parameters<typeof buildWhatsNext>[0];

const NOW = new Date("2026-06-19T12:00:00.000Z");
const FUTURE = "2026-06-19T13:00:00.000Z"; // 3600s ahead
const PAST = "2026-06-19T11:00:00.000Z";
const GARBAGE = "not-a-date";

const RUN = "proj";
const PHASE = "phase-03";
const PLAN = "docs/plans/2609091413-prune-plan.md";
const PR = "https://github.com/org/repo/pull/1";

const CHANGE = {
  path: "packages/a/steme.baseline.json",
  kind: "edited",
  entry: "protectedPaths[0]",
  glob: "**/steme.baseline.json",
} as const;

const EXHAUSTED = {
  kind: "gates_exhausted",
  shortName: RUN,
  phaseId: PHASE,
  failedStep: "configured",
  protectedChanges: [],
  lastFixTranscript: null,
} as const;

const REFUSED = {
  kind: "gate_refused",
  shortName: RUN,
  phaseId: PHASE,
  failedStep: "configured",
  command: "node ./audit.mjs",
  reason: "the checks need hw-rules 2, and 1 is installed",
  remedy: "pnpm add -D hw-rules@2",
  protectedChanges: [],
} as const;

const build = (scenario: WhatsNextScenario): WhatsNext => buildWhatsNext(scenario, NOW);

/** Each step's command as a shell writes it, or null. */
const commandsOf = (wn: WhatsNext): ReadonlyArray<string | null> =>
  wn.steps.map((step) => (step.argv === null ? null : commandLine(step.argv)));

const RESUME = `phax resume ${RUN} --yes`;
const ENTER_PHASE = `phax enter-phase ${RUN} ${PHASE}`;
const SKIP_ACCEPTANCE = `${RESUME} --skip-acceptance`;

describe("secondsUntil", () => {
  it("returns positive ceil for a future ISO string", () => {
    const result = secondsUntil(FUTURE, NOW);
    expect(result).toBe(3600);
  });

  it("returns undefined for a past ISO string", () => {
    expect(secondsUntil(PAST, NOW)).toBeUndefined();
  });

  it("returns undefined for now (diff = 0)", () => {
    expect(secondsUntil(NOW.toISOString(), NOW)).toBeUndefined();
  });

  it("returns undefined for unparseable strings", () => {
    expect(secondsUntil(GARBAGE, NOW)).toBeUndefined();
  });

  it("ceils fractional seconds", () => {
    const slightly = new Date(NOW.getTime() + 500); // 0.5s ahead of NOW
    // future is exactly 500ms ahead: diff=500ms, ceil(0.5)=1
    expect(secondsUntil(slightly.toISOString(), NOW)).toBe(1);
  });
});

describe("toKeepAwakePlatform", () => {
  it("maps darwin and linux through unchanged", () => {
    expect(toKeepAwakePlatform("darwin")).toBe("darwin");
    expect(toKeepAwakePlatform("linux")).toBe("linux");
  });

  it("maps any other platform to 'other'", () => {
    expect(toKeepAwakePlatform("win32")).toBe("other");
    expect(toKeepAwakePlatform("freebsd")).toBe("other");
    expect(toKeepAwakePlatform("")).toBe("other");
  });
});

describe("resumeWhenClearCommand", () => {
  const resume = phaxStep(["resume", "my-run", "--yes"], "Resume.", "none");
  const PAYLOAD = `sh -c 'sleep ${3600 + RESUME_BUFFER_SECONDS}; phax resume my-run --yes'`;

  it("returns undefined when resetAt is undefined or in the past", () => {
    expect(resumeWhenClearCommand(resume, undefined, NOW, "darwin")).toBeUndefined();
    expect(resumeWhenClearCommand(resume, PAST, NOW, "darwin")).toBeUndefined();
  });

  it.each([
    ["darwin", `caffeinate -i ${PAYLOAD}`],
    ["linux", `systemd-inhibit --what=idle:sleep --why="phax: waiting for limit reset" ${PAYLOAD}`],
    ["other", PAYLOAD],
  ] as const)("wraps the resume step's command for %s", (platform, expected) => {
    expect(resumeWhenClearCommand(resume, FUTURE, NOW, platform)).toBe(expected);
  });
});

// ── The coverage file ──────────────────────────────────────────────────────

const FileStep = Schema.Struct({
  argv: Schema.NullOr(Schema.Array(Schema.String)),
  missing: Schema.Array(Schema.String),
  approval: Schema.String,
  runsFrom: Schema.optionalKey(Schema.String),
  why: Schema.String,
});

const CoverageFile = Schema.Struct({
  commands: Schema.Array(
    Schema.Struct({
      command: Schema.Array(Schema.String),
      answers: Schema.Array(
        Schema.Struct({ id: Schema.String, next: Schema.optionalKey(Schema.Array(FileStep)) }),
      ),
    }),
  ),
});

const coverage = Schema.decodeUnknownSync(CoverageFile)(
  JSON.parse(
    readFileSync(join(import.meta.dirname, "../fixtures/nextSteps/coverage.json"), "utf8"),
  ),
);

const runAnswers =
  coverage.commands.find(({ command }) => command.join(" ") === "run")?.answers ?? [];

const SLOTS: Readonly<Record<string, string>> = { "{run}": RUN, "{phase}": PHASE, "{plan}": PLAN };
const PROCESS = "/home/ada/billing";

/** The coverage file's steps of a state of `phax run`, their values filled in. */
function fileSteps(id: string) {
  const steps = runAnswers.find((answer) => answer.id === id)?.next;
  if (steps === undefined) throw new Error(`the coverage file has no steps for run#${id}`);
  return steps.map((step) => ({
    ...step,
    argv: step.argv?.map((word) => SLOTS[word] ?? word) ?? null,
  }));
}

const review = { kind: "review_open", shortName: RUN, phaseCount: 2 } as const;

const STATES: ReadonlyArray<readonly [string, WhatsNextScenario]> = [
  [
    "paused:limit",
    { kind: "limit", shortName: RUN, phaseId: PHASE, resetAt: FUTURE, platform: "darwin" },
  ],
  ["paused:network", { kind: "network", shortName: RUN, phaseId: PHASE }],
  ["paused:handoff-turn", { kind: "handoff_turn", shortName: RUN, phaseId: PHASE }],
  ["paused:handoff-refused", { kind: "handoff_refused", shortName: RUN, phaseId: PHASE }],
  ["paused:gates-exhausted/configured", EXHAUSTED],
  ["paused:gates-exhausted/acceptance", { ...EXHAUSTED, failedStep: "acceptance" }],
  [
    "paused:gates-exhausted/protected-paths",
    { ...EXHAUSTED, failedStep: "protected-paths", protectedChanges: [CHANGE] },
  ],
  ["paused:gate-refused/configured", REFUSED],
  ["paused:gate-refused/before-gate", { ...REFUSED, failedStep: "before-gate" }],
  ["paused:no-changes", { kind: "phase_no_changes", shortName: RUN, phaseId: PHASE }],
  ["paused:close-refused", { kind: "close_refused", shortName: RUN, phaseId: PHASE }],
  ["stopped", { kind: "stopped", commands: stopPhaxCommands(RUN, PHASE) }],
  ["review_open/no-pull-request", review],
  ["review_open/pull-request", { ...review, prUrl: PR }],
];

describe("each state's steps are the coverage file's", () => {
  it.each(STATES)("run#%s", (id, scenario) => {
    const expected = fileSteps(id);
    expect(expected.every((step) => step.missing.length === 0)).toBe(true);
    expect(build(scenario).steps).toEqual(
      expected.map(({ argv, why, approval }) => ({ argv, why, approval })),
    );
  });

  it("run#review_open/process-plan, after the steps of the run in review", () => {
    const [complete, ...none] = fileSteps("review_open/process-plan");
    expect(none).toEqual([]);
    const { steps } = build({ ...review, processPlan: { root: PROCESS, path: PLAN } });
    expect(steps.slice(0, -1)).toEqual(build(review).steps);
    // The step runs from another directory: it has no argv, and its why gives the command.
    expect(steps.at(-1)).toMatchObject({ argv: null, approval: complete?.approval });
    expect(complete?.runsFrom).toBe("{process}");
    expect(steps.at(-1)?.why).toContain(commandLine(complete?.argv ?? []));
    expect(steps.at(-1)?.why).toContain(PROCESS);
  });

  it("covers every pause, stop and review of the file but the findings of the end review", () => {
    const states = runAnswers
      .map(({ id }) => id)
      .filter((id) => /^(?:paused|stopped|review_open)/.test(id));
    expect(states.toSorted()).toEqual(
      [...STATES.map(([id]) => id), "review_open/process-plan", "review_open/findings"].toSorted(),
    );
  });
});

// ac-no-placeholder
describe("no argv holds a placeholder", () => {
  const phaseId = fc.option(fc.constantFrom("phase-01", "phase-12"), { nil: undefined });
  const changes = fc.constantFrom([], [CHANGE]);
  const run = fc.record({ shortName: fc.constantFrom("proj", "acme.proj"), phaseId });
  const scenario: fc.Arbitrary<WhatsNextScenario> = fc.oneof(
    fc
      .tuple(run, fc.constantFrom(undefined, PAST, FUTURE), fc.constantFrom("darwin", "linux"))
      .map(([r, resetAt, platform]) => ({ ...r, kind: "limit" as const, resetAt, platform })),
    fc
      .tuple(
        run,
        fc.constantFrom(
          "network" as const,
          "handoff_turn" as const,
          "handoff_refused" as const,
          "phase_no_changes" as const,
          "close_refused" as const,
        ),
      )
      .map(([r, kind]) => ({ ...r, kind })),
    run.map((r) => ({ ...r, kind: "phase_planned_no_changes" as const, plannedFiles: ["a.ts"] })),
    fc.tuple(run, changes).map(([r, protectedChanges]) => ({
      ...r,
      kind: "protected_paths_changed" as const,
      protectedChanges,
    })),
    fc
      .tuple(run, changes, fc.constantFrom("configured", "acceptance", "protected-paths"))
      .map(([r, protectedChanges, failedStep]) => ({
        ...EXHAUSTED,
        ...r,
        protectedChanges,
        failedStep,
      })),
    fc
      .tuple(run, changes, fc.constantFrom("configured", "acceptance", "before-gate"))
      .map(([r, protectedChanges, failedStep]) => ({
        ...REFUSED,
        ...r,
        protectedChanges,
        failedStep,
      })),
    fc
      .tuple(
        run,
        fc.constantFrom(
          "commit",
          "cleanup",
          "dirty-worktree",
          "artifact-completion",
          "stop",
          "record",
        ),
      )
      .map(([r, owed]) => ({ ...r, kind: "interrupted" as const, owed })),
  );

  it("names a phase it does not know as the missing value of a step without a command", () => {
    fc.assert(
      fc.property(scenario, (generated) => {
        const { steps } = build(generated);
        expect(steps.length).toBeGreaterThan(0);
        for (const step of steps) {
          for (const word of step.argv ?? []) expect(word).not.toMatch(/[<>]|unknown|undefined/);
          if (step.why.includes("<")) {
            expect("phaseId" in generated ? generated.phaseId : undefined).toBeUndefined();
            expect(step.argv).toBeNull();
            expect(step.why).toMatch(/<phase>(?: --yes)?`: the phase\.$/);
          }
        }
      }),
      { seed: 20261228, numRuns: 400 },
    );
  });

  it("gives the enter and reset steps of an exhausted gate with no phase id", () => {
    expect(build({ ...EXHAUSTED, phaseId: undefined }).steps.slice(1)).toEqual([
      {
        argv: null,
        why: "Fix the gate in the phase worktree with `phax enter-phase proj <phase>`: the phase.",
        approval: "none",
      },
      {
        argv: null,
        why: "Or start the phase over when its session is lost with `phax reset-phase proj <phase> --yes`: the phase.",
        approval: "operator",
      },
    ]);
  });
});

// ── What the steps leave to the text ───────────────────────────────────────

describe("buildWhatsNext", () => {
  describe("limit", () => {
    const limit = { kind: "limit", shortName: RUN, phaseId: PHASE, platform: "darwin" } as const;

    it("keeps the wait out of the steps, around the resume step's command", () => {
      const wn = build({ ...limit, resetAt: FUTURE });
      expect(wn.headline).toContain("provider limit");
      expect(wn.notes).toEqual([`Limit resets at ${FUTURE}.`]);
      expect(wn.wait).toBe(`caffeinate -i sh -c 'sleep 3660; ${RESUME}'`);
      expect(commandsOf(wn)).toEqual([RESUME, ENTER_PHASE]);
    });

    it("has no wait without a reset time to come", () => {
      expect(build(limit)).toMatchObject({
        wait: null,
        notes: ["Reset time was not reported — retry later."],
      });
      expect(build({ ...limit, resetAt: PAST })).toMatchObject({
        wait: null,
        notes: [`Limit resets at ${PAST}.`],
      });
    });
  });

  describe("protected changes beside a failed step", () => {
    const exhausted = {
      ...EXHAUSTED,
      failedStep: "protected-paths",
      protectedChanges: [CHANGE],
      lastFixTranscript: "/runs/proj/phase-03/fix-attempt-02.jsonl",
    } as const;
    const PROTECTED = fileSteps("paused:gates-exhausted/protected-paths").map(
      ({ argv, why, approval }) => ({ argv, why, approval }),
    );

    it("names each path, says no phase may change it, and points to the last fix transcript", () => {
      const { headline } = build(exhausted);
      expect(headline).toContain("protected paths changed");
      expect(headline).toContain(
        "packages/a/steme.baseline.json — edited (protectedPaths[0] **/steme.baseline.json)",
      );
      expect(headline).toContain("No phase of this run may change these paths");
      expect(headline).toContain("/runs/proj/phase-03/fix-attempt-02.jsonl");
      expect(build({ ...exhausted, lastFixTranscript: null }).headline).toContain(
        "No fix attempt was made.",
      );
    });

    it.each([
      ["an exhausted configured step", { ...exhausted, failedStep: "configured" }, []],
      [
        "an exhausted acceptance step",
        { ...exhausted, failedStep: "acceptance" },
        [SKIP_ACCEPTANCE],
      ],
      ["a refused configured step", { ...REFUSED, protectedChanges: [CHANGE] }, []],
      [
        "a refused acceptance step",
        { ...REFUSED, failedStep: "acceptance", protectedChanges: [CHANGE] },
        [SKIP_ACCEPTANCE],
      ],
    ] as const)(
      "%s: the protected steps, then its own not already there, never a reset",
      (_name, scenario, own) => {
        const wn = build(scenario);
        expect(wn.headline).toContain("packages/a/steme.baseline.json — edited");
        expect(wn.steps.slice(0, PROTECTED.length)).toEqual(PROTECTED);
        expect(commandsOf(wn).slice(PROTECTED.length)).toEqual(own);
        expect(wn.notes.length).toBeGreaterThan(0);
        expect(renderWhatsNext(wn)).not.toContain("reset-phase");
      },
    );

    it("says the protected-path check still runs without the acceptance step", () => {
      expect(build({ ...exhausted, failedStep: "acceptance" }).notes.join("\n")).toContain(
        "The protected-path check still runs",
      );
    });

    it("gives the same ways on after the phase committed", () => {
      const wn = build({
        kind: "protected_paths_changed",
        shortName: RUN,
        phaseId: PHASE,
        protectedChanges: [CHANGE],
      });
      expect(commandsOf(wn)).toEqual([RESUME, ENTER_PHASE, null]);
    });
  });

  describe("acceptance step", () => {
    it("names the step and says the configured gate still runs without it", () => {
      const wn = build({ ...EXHAUSTED, failedStep: "acceptance" });
      expect(wn.headline).toBe("The acceptance step failed after all fix attempts.");
      expect(wn.notes.join("\n")).toContain("still runs the configured gate");
    });

    it("adds the skip to the steps of a refusal", () => {
      const configured = build(REFUSED);
      const wn = build({ ...REFUSED, failedStep: "acceptance" });
      expect(wn.headline).toBe(configured.headline);
      expect(commandsOf(wn)).toEqual([...commandsOf(configured), SKIP_ACCEPTANCE]);
      expect(wn.steps.at(-1)?.approval).toBe("operator");
    });
  });

  describe("gate_refused", () => {
    it("names the step, the reason and the remedy, and says no fix attempt was made", () => {
      expect(build(REFUSED).headline).toBe(
        [
          "phase-03 gate: `node ./audit.mjs` refused to run: the checks need hw-rules 2, and 1 is installed",
          "  remedy: pnpm add -D hw-rules@2",
          "  No fix attempt was made. A resume runs the gate first, with the full fix budget.",
        ].join("\n"),
      );
    });

    it("says why a refused before-gate step needs --reload-config", () => {
      const remedy = 'make the before-gate step "prune-debt" write only its protectedWrites';
      const wn = build({ ...REFUSED, failedStep: "before-gate", command: "prune-debt", remedy });
      expect(wn.headline).toContain('before-gate step "prune-debt" refused');
      expect(wn.headline).toContain(remedy);
      expect(wn.notes.join("\n")).toContain("takes effect only with --reload-config");
      expect(wn.notes.join("\n")).toContain("must reach the run's base");
    });
  });

  it("phase_planned_no_changes inspects, resets, then resumes: never the next phase", () => {
    const wn = build({
      kind: "phase_planned_no_changes",
      shortName: RUN,
      phaseId: PHASE,
      plannedFiles: ["src/a.ts"],
    });
    expect(wn.headline).toBe(
      "The agent may have stopped on a command it was not granted; its transcript is in the phase folder.",
    );
    expect(commandsOf(wn)).toEqual([ENTER_PHASE, `phax reset-phase ${RUN} ${PHASE} --yes`, RESUME]);
    expect(renderWhatsNext(wn)).not.toContain("Continue with the next phase");
  });

  it("review_open counts the phases and gives the pull request as text, not as a step", () => {
    const wn = build({ ...review, prUrl: PR });
    expect(wn.headline).toBe("The run reached review — 2 phase(s) complete.");
    expect(wn.notes).toEqual([`Pull request: ${PR}`]);
    expect(JSON.stringify(wn.steps)).not.toContain(PR);
  });
});

describe("renderWhatsNext", () => {
  it("writes the headline, the notes and the wait, then each step: its why, its mark, its command", () => {
    const wn: WhatsNext = {
      headline: "The run is paused.",
      notes: ["Nothing is lost."],
      wait: "sh -c 'sleep 1; phax resume proj --yes'",
      steps: [
        phaxStep(["resume", "my run", "--yes"], "Resume it.", "none"),
        phaxStep(["reset-phase", RUN, PHASE, "--yes"], "Or start over.", "operator"),
        { argv: null, why: "Or start a new run.", approval: "none" },
      ],
    };
    expect(renderWhatsNext(wn)).toBe(
      [
        "",
        "The run is paused.",
        "  Nothing is lost.",
        "  To wait for the limit to clear and then resume:",
        "    sh -c 'sleep 1; phax resume proj --yes'",
        "",
        "Next steps:",
        "  • Resume it.",
        "    phax resume 'my run' --yes",
        "  • Or start over. A person must agree first.",
        "    phax reset-phase proj phase-03 --yes",
        "  • Or start a new run.",
      ].join("\n"),
    );
  });

  it("writes no note and no wait when there is none", () => {
    expect(renderWhatsNext(build(review))).toMatch(
      /^\nThe run reached review — 2 phase\(s\) complete\.\n\nNext steps:\n {2}• Publish/,
    );
  });
});

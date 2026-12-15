import { Result } from "effect";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../src/app/loadConfig.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import {
  beforeGateRefusals,
  placeSteps,
  runOrder,
  runOrderRefusals,
  stepRefusals,
  type StepList,
} from "../../src/domain/gate/beforeGate.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import { checkedHome } from "../helpers/testHome.js";

// The before-gate configuration rules (spec gate-tolerances §5.5, §5.8, §5.10–§5.12) over
// made-up declarations: the run order, valid orders that pass, each refusal's wording, and a
// positive control that loads the spec's §6 phax.json through loadConfig.

const fmt = { id: "fmt", command: "npm run fmt" };
const fmtAgain = { id: "fmt-again", command: "npm run fmt" };
const pruneDebt = {
  id: "prune-debt",
  command: "node tools/prune-debt.mjs",
  protectedWrites: ["debt-baseline.json"],
  runsFrom: ["tools/prune-debt.mjs", "tools/debt/**"],
};
const pruneOther = {
  id: "prune-other",
  command: ["other-tool prune", "oxfmt other-baseline.json"],
  protectedWrites: ["other-baseline.json"],
  runsFrom: ["tools/other-tool.config.json"],
};

const global = (steps: readonly unknown[]): StepList<unknown> => ({ path: "beforeGate", steps });
const profile = (steps: readonly unknown[], id = "standard"): StepList<unknown> => ({
  path: `gateProfiles.${id}.beforeGate`,
  steps,
});

const refusals = (globalSteps: readonly unknown[], ...profiles: StepList<unknown>[]) =>
  beforeGateRefusals({ global: global(globalSteps), profiles, configPath: "phax.json" });

describe("runOrder", () => {
  it("places the global steps first, then the profile's", () => {
    const order = runOrder<{ readonly id: string }>(
      { path: "beforeGate", steps: [fmt] },
      { path: "gateProfiles.standard.beforeGate", steps: [pruneDebt, pruneOther] },
    );
    expect(order.map(({ place, step }) => [place, step.id])).toEqual([
      ["beforeGate[0]", "fmt"],
      ["gateProfiles.standard.beforeGate[0]", "prune-debt"],
      ["gateProfiles.standard.beforeGate[1]", "prune-other"],
    ]);
  });

  it("names the file a list comes from when an overlay holds it", () => {
    const placed = placeSteps({
      path: "gateProfiles.standard.beforeGate",
      steps: [fmt],
      file: "x/phax.local.json",
    });
    expect(placed.map(({ place }) => place)).toEqual([
      "gateProfiles.standard.beforeGate[0] in x/phax.local.json",
    ]);
  });
});

describe("valid run orders", () => {
  it.each([
    ["no step at all", [], []],
    ["plain steps then writers in the profile", [], [fmt, fmtAgain, pruneDebt, pruneOther]],
    ["a global plain step, then the profile's writers", [fmt], [pruneDebt, pruneOther]],
    ["a global writer, then the profile's writer", [pruneDebt], [pruneOther]],
    ["plain and writer steps in the global list alone", [fmt, pruneDebt], []],
  ] as const)("accepts %s", (_name, globalSteps, profileSteps) => {
    expect(refusals(globalSteps, profile(profileSteps))).toEqual([]);
  });

  it("accepts one id, and one written file, in two different profiles", () => {
    expect(refusals([fmt], profile([pruneDebt], "standard"), profile([pruneDebt], "fast"))).toEqual(
      [],
    );
  });

  it("accepts a command list with at least one command", () => {
    expect(stepRefusals({ place: "beforeGate[0]", step: pruneOther })).toEqual([]);
  });
});

describe("refusals, each naming the entry at fault", () => {
  it("refuses writer keys out of pairs (§5.5)", () => {
    const { runsFrom: _r, ...writesOnly } = pruneDebt;
    const { protectedWrites: _w, ...runsOnly } = pruneDebt;
    expect(refusals([], profile([writesOnly, { ...runsOnly, id: "other" }]))).toEqual([
      "gateProfiles.standard.beforeGate[0].protectedWrites: declared without runsFrom",
      "gateProfiles.standard.beforeGate[1].runsFrom: declared without protectedWrites",
    ]);
  });

  it("refuses an empty command list, naming the step (§5.8)", () => {
    expect(refusals([], profile([fmt, { ...pruneOther, command: [] }]))).toEqual([
      'gateProfiles.standard.beforeGate[1] "prune-other": command is an empty list; give at least one command',
    ]);
  });

  it("refuses a doubled id across the global list and a profile's, naming both places (§5.10)", () => {
    expect(refusals([fmt], profile([fmtAgain, fmt]))).toEqual([
      'beforeGate id "fmt" is declared twice: beforeGate[0] and gateProfiles.standard.beforeGate[1]',
    ]);
  });

  it("refuses a glob, a doubly owned path, a path in the code and phax.json (§5.11)", () => {
    const writers = [
      { ...pruneDebt, protectedWrites: ["baselines/*.json"] },
      { ...pruneOther, protectedWrites: ["debt-baseline.json"] },
      { ...pruneOther, id: "prune-tools", protectedWrites: ["tools/debt/x.json"] },
      { ...pruneOther, id: "prune-config", protectedWrites: ["PHAX.json"] },
    ];
    expect(refusals([pruneDebt], profile(writers))).toEqual([
      'gateProfiles.standard.beforeGate[0].protectedWrites[0]: "baselines/*.json" is a glob; name each file',
      'beforeGate id "prune-debt" is declared twice: beforeGate[0] and gateProfiles.standard.beforeGate[0]',
      'gateProfiles.standard.beforeGate[1].protectedWrites[0]: "debt-baseline.json" is also written by beforeGate[0] "prune-debt"; give each file one writer',
      'gateProfiles.standard.beforeGate[2].protectedWrites[0]: "tools/debt/x.json" is matched by beforeGate[0].runsFrom[1] "tools/debt/**"; a writer never writes the code a writer runs from',
      'gateProfiles.standard.beforeGate[3].protectedWrites[0]: "PHAX.json" is the loaded phax.json; no step writes the configuration',
    ]);
  });

  it("refuses a plain step after a writer, naming both (§5.12)", () => {
    expect(refusals([pruneDebt], profile([fmtAgain]))).toEqual([
      'gateProfiles.standard.beforeGate[0] "fmt-again" runs after the protected writer "prune-debt"; move it before every protected writer',
    ]);
  });

  it("checks each run order apart and reports a global refusal once", () => {
    expect(refusals([fmt, fmt], profile([]), profile([], "fast"))).toEqual([
      'beforeGate id "fmt" is declared twice: beforeGate[0] and beforeGate[1]',
    ]);
  });

  it("names an overlay's step by its file", () => {
    const order = runOrder(global([pruneDebt]), {
      path: "gateProfiles.standard.beforeGate",
      steps: [fmtAgain],
      file: "/repo/phax.local.json",
    });
    expect(runOrderRefusals(order, "phax.json")).toEqual([
      'gateProfiles.standard.beforeGate[0] in /repo/phax.local.json "fmt-again" runs after the protected writer "prune-debt"; move it before every protected writer',
    ]);
  });
});

describe("loadConfig over the before-gate rules", () => {
  let repoDir: string;
  let homeDir: string;
  let restoreGit: () => void;

  beforeEach(() => {
    restoreGit = isolateGit();
    repoDir = mkdtempSync(join(tmpdir(), "phax-before-gate-rules-repo-"));
    homeDir = mkdtempSync(join(tmpdir(), "phax-before-gate-rules-home-"));
    mkdirSync(join(homeDir, ".phax"), { recursive: true });
    boundedOutput("git", ["init"], { boundMs: GIT_BOUND_MS, cwd: repoDir });
    disableGitAutoMaintenance(repoDir);
    for (const file of ["tools/prune-debt.mjs", "tools/debt/rules.mjs"]) {
      mkdirSync(dirname(join(repoDir, file)), { recursive: true });
      writeFileSync(join(repoDir, file), "export {};\n");
    }
  });

  afterEach(() => {
    restoreGit();
    removeTempDir(repoDir);
    removeTempDir(homeDir);
  });

  const load = (config: unknown) => {
    writeFileSync(join(repoDir, "phax.json"), JSON.stringify(config));
    return loadConfig(repoDir, checkedHome(phaxHomeOf({}, homeDir)));
  };

  // The spec's §6 phax.json, after.
  const specExample = (standard: readonly unknown[]) => ({
    $schema: currentSchemaUrl("phax-config"),
    name: "shop",
    protectedPaths: [".ruleset.json"],
    beforeGate: [fmt],
    gateProfiles: {
      standard: {
        protectedPaths: [],
        beforeGate: standard,
        steps: [
          { command: "npm run fmt:check", surface: "local", firing: "every-phase" },
          { command: "npm run lint", surface: "local", firing: "every-phase" },
        ],
      },
    },
  });

  it("loads the spec's example, plain steps then writers, with its run order decoded", () => {
    const result = load(specExample([pruneDebt, pruneOther]));
    if (Result.isFailure(result)) throw new Error(result.failure.message);
    const config = result.success;
    const order = runOrder(
      { path: "beforeGate", steps: config.beforeGate ?? [] },
      {
        path: "gateProfiles.standard.beforeGate",
        steps: config.raw.gateProfiles["standard"]?.beforeGate ?? [],
      },
    );
    expect(order.map(({ step }) => step.id)).toEqual(["fmt", "prune-debt", "prune-other"]);
    expect(order[2]?.step.command).toEqual(["other-tool prune", "oxfmt other-baseline.json"]);
  });

  it("answers every refusal in one message, one per line", () => {
    const result = load(
      specExample([
        { ...pruneDebt, protectedWrites: ["baselines/*.json"] },
        fmtAgain,
        { ...pruneOther, command: [] },
        fmt,
      ]),
    );
    if (Result.isSuccess(result)) throw new Error("expected a refusal");
    expect(result.failure.message).toBe(
      [
        `\`${join(repoDir, "phax.json")}\` has entries that phax does not accept:`,
        '  gateProfiles.standard.beforeGate[0].protectedWrites[0]: "baselines/*.json" is a glob; name each file',
        '  gateProfiles.standard.beforeGate[2] "prune-other": command is an empty list; give at least one command',
        '  beforeGate id "fmt" is declared twice: beforeGate[0] and gateProfiles.standard.beforeGate[3]',
        '  gateProfiles.standard.beforeGate[1] "fmt-again" runs after the protected writer "prune-debt"; move it before every protected writer',
        '  gateProfiles.standard.beforeGate[3] "fmt" runs after the protected writer "prune-debt"; move it before every protected writer',
      ].join("\n"),
    );
  });

  it("refuses a writer path naming a directory and a runsFrom glob outside the dialect", () => {
    const result = load(
      specExample([{ ...pruneDebt, protectedWrites: ["tools/debt"], runsFrom: ["../x.mjs"] }]),
    );
    if (Result.isSuccess(result)) throw new Error("expected a refusal");
    expect(result.failure.message).toContain(
      'gateProfiles.standard.beforeGate[0].runsFrom[0]: "../x.mjs" has a .. segment',
    );
    expect(result.failure.message).toContain(
      'gateProfiles.standard.beforeGate[0].protectedWrites[0]: "tools/debt" is a directory; name each file the step writes',
    );
  });

  it("refuses an overlay step that comes after a global writer, naming the overlay", () => {
    writeFileSync(
      join(repoDir, "phax.local.json"),
      JSON.stringify({
        $schema: currentSchemaUrl("phax-user-overlay"),
        gateProfiles: {
          standard: {
            protectedPaths: [],
            beforeGate: [fmtAgain],
            steps: [{ command: "npm run lint", surface: "local", firing: "every-phase" }],
          },
        },
      }),
    );
    const result = load({ ...specExample([]), beforeGate: [fmt, pruneDebt] });
    if (Result.isSuccess(result)) throw new Error("expected a refusal");
    expect(result.failure.message).toContain(
      `gateProfiles.standard.beforeGate[0] in ${join(repoDir, "phax.local.json")} "fmt-again" runs after the protected writer "prune-debt"`,
    );
  });
});

/**
 * Acceptance tests for the before-gate configuration rules (spec gate-tolerances §5.5, §5.8,
 * §5.10–§5.13). Each case writes a made-up project into a temporary git repository, loads it
 * through `loadConfig` (the entry `phax validate`, `phax run` and `phax resume` share) and
 * expects a `ConfigValidationError` (exit 2) whose message names the entry at fault. Only the
 * parts the spec names are asserted; the wording is the rules' own.
 *
 * Every test carries `it.fails` until the rules land (passed by phase-03).
 */
import { Result } from "effect";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../src/app/loadConfig.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { ConfigValidationError } from "../../src/domain/errors.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import { checkedHome } from "../helpers/testHome.js";

const GATE_STEP = { command: "pnpm test", surface: "local", firing: "every-phase" };

/** The files every writer below runs from, committed so no `runsFrom` glob names nothing. */
const CODE_FILES = ["scripts/debt.ts", "scripts/other.ts"] as const;

const fmt = { id: "fmt", command: "pnpm format" };
const fmtAgain = { id: "fmt-again", command: "pnpm format" };
const pruneDebt = {
  id: "prune-debt",
  command: "tsx scripts/debt.ts --prune",
  protectedWrites: ["debt-baseline.json"],
  runsFrom: ["scripts/debt.ts"],
};
const pruneOther = {
  id: "prune-other",
  command: "tsx scripts/other.ts --prune",
  protectedWrites: ["other-baseline.json"],
  runsFrom: ["scripts/other.ts"],
};

interface Layers {
  readonly beforeGate?: readonly unknown[];
  readonly standard?: {
    readonly protectedPaths?: readonly string[];
    readonly beforeGate?: readonly unknown[];
  };
}

/** A phax.json in the object shape: a global `beforeGate` and a `standard` profile. */
function project({ beforeGate = [], standard = {} }: Layers = {}) {
  return {
    $schema: currentSchemaUrl("phax-config"),
    name: "demo",
    beforeGate,
    gateProfiles: {
      standard: {
        protectedPaths: standard.protectedPaths ?? [],
        beforeGate: standard.beforeGate ?? [],
        steps: [GATE_STEP],
      },
    },
  };
}

/** A user overlay replacing the `standard` profile. */
function overlayProfile(profile: {
  protectedPaths?: readonly string[];
  beforeGate?: readonly unknown[];
}) {
  return {
    gateProfiles: {
      standard: {
        protectedPaths: profile.protectedPaths ?? [],
        beforeGate: profile.beforeGate ?? [],
        steps: [GATE_STEP],
      },
    },
  };
}

let repoDir: string;
let homeDir: string;
let restoreGit: () => void;

function git(...args: string[]): void {
  boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: repoDir });
}

beforeEach(() => {
  restoreGit = isolateGit();
  repoDir = mkdtempSync(join(tmpdir(), "phax-before-gate-config-repo-"));
  git("init");
  disableGitAutoMaintenance(repoDir);
  for (const file of CODE_FILES) {
    mkdirSync(dirname(join(repoDir, file)), { recursive: true });
    writeFileSync(join(repoDir, file), "export {};\n");
  }
  git("add", ...CODE_FILES);
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "code");
  homeDir = mkdtempSync(join(tmpdir(), "phax-before-gate-config-home-"));
  mkdirSync(join(homeDir, ".phax"), { recursive: true });
});

afterEach(() => {
  restoreGit();
  removeTempDir(repoDir);
  removeTempDir(homeDir);
});

interface Overlays {
  readonly local?: Readonly<Record<string, unknown>>;
  readonly global?: Readonly<Record<string, unknown>>;
}

/** An overlay's text, stamped at phax-user-overlay's current stamp. */
const overlayText = (overlay: Readonly<Record<string, unknown>>): string =>
  JSON.stringify({ $schema: currentSchemaUrl("phax-user-overlay"), ...overlay });

/** Loads `config` (with its overlays) and answers the refusal's message; a load that
 *  succeeds, or fails with another error, fails the test here. */
function refusal(config: unknown, overlays: Overlays = {}): string {
  writeFileSync(join(repoDir, "phax.json"), JSON.stringify(config));
  if (overlays.local !== undefined) {
    writeFileSync(join(repoDir, "phax.local.json"), overlayText(overlays.local));
  }
  if (overlays.global !== undefined) {
    writeFileSync(join(homeDir, ".phax", "config.json"), overlayText(overlays.global));
  }
  const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, homeDir)));
  expect(Result.isFailure(result)).toBe(true);
  if (!Result.isFailure(result)) return "";
  expect(result.failure).toBeInstanceOf(ConfigValidationError);
  return result.failure.message;
}

/** `beforeGate[<i>]` as the global list's own place, not as the tail of a profile's path. */
const globalPlace = (index: number) => new RegExp(`(^|[^.\\w])beforeGate\\[${index}\\]`);

// ac-missing-key-refused
describe("a protected writer declares protectedWrites and runsFrom together (§5.5)", () => {
  it("refuses a step with protectedWrites and no runsFrom, naming both keys", () => {
    const { runsFrom: _runsFrom, ...withoutRunsFrom } = pruneDebt;
    const message = refusal(project({ standard: { beforeGate: [withoutRunsFrom] } }));
    expect(message).toContain("protectedWrites");
    expect(message).toContain("runsFrom");
  });

  it("refuses a step with runsFrom and no protectedWrites, naming both keys", () => {
    const { protectedWrites: _protectedWrites, ...withoutWrites } = pruneDebt;
    const message = refusal(project({ standard: { beforeGate: [withoutWrites] } }));
    expect(message).toContain("protectedWrites");
    expect(message).toContain("runsFrom");
  });
});

// ac-command-list-empty
describe("an empty command list is refused (§5.8)", () => {
  it("refuses the step prune-other whose command is [], naming the step", () => {
    const message = refusal(
      project({ standard: { beforeGate: [{ ...pruneOther, command: [] }] } }),
    );
    expect(message).toContain("prune-other");
  });
});

// ac-duplicate-id
describe("no step shadows another (§5.10)", () => {
  it("refuses fmt in the global list and in the profile's, naming the id and both places", () => {
    const message = refusal(project({ beforeGate: [fmt], standard: { beforeGate: [fmt] } }));
    expect(message).toContain("fmt");
    expect(message).toMatch(globalPlace(0));
    expect(message).toContain("gateProfiles.standard.beforeGate[0]");
  });

  it("refuses fmt twice in one list, naming the id and both places", () => {
    const message = refusal(project({ beforeGate: [fmt, fmt] }));
    expect(message).toContain("fmt");
    expect(message).toMatch(globalPlace(0));
    expect(message).toMatch(globalPlace(1));
  });
});

// ac-writer-shape
describe("writer paths are literal, single-owned and apart from the code (§5.11)", () => {
  it("refuses a protectedWrites entry that is a glob, naming the entry", () => {
    const writer = { ...pruneDebt, protectedWrites: ["baselines/*.json"] };
    expect(refusal(project({ standard: { beforeGate: [writer] } }))).toContain("baselines/*.json");
  });

  it("refuses a path two writers name, naming the path", () => {
    const second = { ...pruneOther, protectedWrites: ["debt-baseline.json"] };
    const message = refusal(
      project({ beforeGate: [pruneDebt], standard: { beforeGate: [second] } }),
    );
    expect(message).toContain("debt-baseline.json");
  });

  it("refuses a protectedWrites path a runsFrom glob matches, naming the entry", () => {
    const writer = {
      ...pruneDebt,
      protectedWrites: ["scripts/debt-baseline.json"],
      runsFrom: ["scripts/**"],
    };
    const message = refusal(project({ standard: { beforeGate: [writer] } }));
    expect(message).toContain("scripts/debt-baseline.json");
  });

  it("refuses phax.json in protectedWrites, naming phax.json", () => {
    const writer = { ...pruneDebt, protectedWrites: ["phax.json"] };
    expect(refusal(project({ standard: { beforeGate: [writer] } }))).toContain("phax.json");
  });
});

// ac-writer-last
describe("protected writers run after every plain step (§5.12)", () => {
  it("refuses a profile listing the writer prune-debt then the plain step fmt-again", () => {
    const message = refusal(project({ standard: { beforeGate: [pruneDebt, fmtAgain] } }));
    expect(message).toContain("fmt-again");
    expect(message).toContain("prune-debt");
  });

  it("refuses a global writer followed by a plain step in the profile", () => {
    const message = refusal(
      project({ beforeGate: [pruneDebt], standard: { beforeGate: [fmtAgain] } }),
    );
    expect(message).toContain("fmt-again");
    expect(message).toContain("prune-debt");
  });
});

// ac-overlay-refused
describe("an overlay cannot declare protection (§5.13)", () => {
  it("refuses a phax.local.json profile step with protectedWrites, naming the overlay and the key", () => {
    const message = refusal(project(), { local: overlayProfile({ beforeGate: [pruneDebt] }) });
    expect(message).toContain("phax.local.json");
    expect(message).toContain("protectedWrites");
  });

  it("refuses a phax.local.json profile with protectedPaths, naming the overlay and the key", () => {
    const message = refusal(project(), {
      local: overlayProfile({ protectedPaths: ["scripts/debt.ts"] }),
    });
    expect(message).toContain("phax.local.json");
    expect(message).toContain("protectedPaths");
  });

  // An overlay's top-level `beforeGate` is already refused by the overlay decode (phase-01),
  // naming the overlay and the key, so it cannot carry the expected-failure marker here.

  it("refuses the same from ~/.phax/config.json, naming the overlay and the key", () => {
    const message = refusal(project(), { global: overlayProfile({ beforeGate: [pruneDebt] }) });
    expect(message).toContain(join(".phax", "config.json"));
    expect(message).toContain("protectedWrites");
  });
});

/** `config` with one `ui` workspace whose `standard` profile declares `profile`. */
function withWorkspaceProfile(
  config: Record<string, unknown>,
  profile: { protectedPaths?: readonly string[]; beforeGate?: readonly unknown[] },
) {
  return {
    ...config,
    workspaces: [
      {
        id: "ui",
        name: "UI",
        path: ".",
        gateProfiles: {
          standard: {
            protectedPaths: profile.protectedPaths ?? [],
            beforeGate: profile.beforeGate ?? [],
            steps: [GATE_STEP],
          },
        },
      },
    ],
  };
}

// A workspace entry's profile would neither run nor protect anything: no command selects a
// workspace, and the protected list is read off the top-level profiles alone.
describe("a workspace gate profile declares no protection and no before-gate step", () => {
  it("refuses a protected writer in a phax.json workspace profile, naming the entry", () => {
    const message = refusal(withWorkspaceProfile(project(), { beforeGate: [pruneDebt] }));
    expect(message).toContain("workspaces[ui].gateProfiles.standard.beforeGate");
    expect(message).toContain("accepted only in a top-level gate profile");
  });

  it("refuses protectedPaths in a phax.json workspace profile, naming the entry", () => {
    const message = refusal(
      withWorkspaceProfile(project(), { protectedPaths: ["scripts/debt.ts"] }),
    );
    expect(message).toContain("workspaces[ui].gateProfiles.standard.protectedPaths");
    expect(message).toContain("accepted only in a top-level gate profile");
  });

  it("refuses a plain before-gate step in a phax.local.json workspace profile, naming the overlay", () => {
    const message = refusal(project(), {
      local: withWorkspaceProfile({}, { beforeGate: [fmt] }),
    });
    expect(message).toContain("phax.local.json");
    expect(message).toContain("workspaces[ui].gateProfiles.standard.beforeGate");
  });

  it("accepts a workspace profile with gate steps only", () => {
    writeFileSync(join(repoDir, "phax.json"), JSON.stringify(withWorkspaceProfile(project(), {})));
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, homeDir)));
    expect(Result.isSuccess(result)).toBe(true);
  });
});

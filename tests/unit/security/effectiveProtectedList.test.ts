import { Result } from "effect";
import * as fc from "fast-check";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../../../src/app/loadConfig.js";
import { phaxHomeOf } from "../../../src/app/phaxHome.js";
import {
  effectiveProtectedList,
  type ProtectedList,
  type Protection,
} from "../../../src/domain/security/protectedPaths.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";
import { GIT_BOUND_MS, boundedOutput } from "../../helpers/boundedSpawn.js";
import { isolateGit } from "../../helpers/isolateGit.js";
import { checkProperty, propertyTimeout } from "../../helpers/property/harness.js";
import { disableGitAutoMaintenance, removeTempDir } from "../../helpers/tempGit.js";
import { checkedHome } from "../../helpers/testHome.js";

// The effective protected list (spec gate-tolerances §5.14, §5.15): the union of what phax.json
// declares for a run's profile, in order, each entry with its origin.

const fmt = { id: "fmt" };
const pruneGlobal = {
  id: "prune-lint",
  runsFrom: ["scripts/lint-baseline.ts"],
  protectedWrites: ["lint-baseline.json"],
};
const pruneDebt = {
  id: "prune-debt",
  runsFrom: ["tools/prune-debt.mjs", "tools/debt/**"],
  protectedWrites: ["debt-baseline.json"],
};

const declared = (overrides: Partial<Protection> = {}): Protection => ({
  configPath: "phax.json",
  global: null,
  beforeGate: [],
  profiles: {},
  ...overrides,
});

describe("effectiveProtectedList", () => {
  it("lists global, profile, global steps', profile steps' and config entries, in order", () => {
    const protection = declared({
      global: [".ruleset.json"],
      beforeGate: [fmt, pruneGlobal],
      profiles: {
        standard: { protectedPaths: ["docs/rules.md"], beforeGate: [pruneDebt] },
        fast: { protectedPaths: ["fast-only.json"], beforeGate: [] },
      },
    });
    expect(effectiveProtectedList(protection, "standard")).toEqual([
      { glob: ".ruleset.json", entry: "protectedPaths[0]", origin: "global" },
      {
        glob: "docs/rules.md",
        entry: "gateProfiles.standard.protectedPaths[0]",
        origin: "profile",
      },
      {
        glob: "scripts/lint-baseline.ts",
        entry: "beforeGate[1].runsFrom[0]",
        origin: "beforeGate:prune-lint",
      },
      {
        glob: "lint-baseline.json",
        entry: "beforeGate[1].protectedWrites[0]",
        origin: "beforeGate:prune-lint",
      },
      {
        glob: "tools/prune-debt.mjs",
        entry: "gateProfiles.standard.beforeGate[0].runsFrom[0]",
        origin: "beforeGate:prune-debt",
      },
      {
        glob: "tools/debt/**",
        entry: "gateProfiles.standard.beforeGate[0].runsFrom[1]",
        origin: "beforeGate:prune-debt",
      },
      {
        glob: "debt-baseline.json",
        entry: "gateProfiles.standard.beforeGate[0].protectedWrites[0]",
        origin: "beforeGate:prune-debt",
      },
      { glob: "phax.json", entry: "phax.json", origin: "config" },
    ]);
  });

  it.each<[string, Protection, string, ProtectedList | null]>([
    ["nothing declared", declared(), "standard", null],
    [
      "only plain steps and empty profile lists",
      declared({
        beforeGate: [fmt],
        profiles: { standard: { protectedPaths: [], beforeGate: [fmt] } },
      }),
      "standard",
      null,
    ],
    [
      "a declaration in another profile only: phax.json alone",
      declared({ profiles: { fast: { protectedPaths: ["fast-only.json"], beforeGate: [] } } }),
      "standard",
      [{ glob: "phax.json", entry: "phax.json", origin: "config" }],
    ],
    [
      "a nested phax.json, named by its repo-relative path",
      declared({ configPath: "pkg/phax.json", global: ["a.json"] }),
      "standard",
      [
        { glob: "a.json", entry: "protectedPaths[0]", origin: "global" },
        { glob: "pkg/phax.json", entry: "pkg/phax.json", origin: "config" },
      ],
    ],
  ])("answers %s", (_name, protection, profileId, expected) => {
    expect(effectiveProtectedList(protection, profileId)).toEqual(expected);
  });

  it("lists a glob declared at two origins once, at its first", () => {
    const protection = declared({
      global: ["debt-baseline.json", "phax.json"],
      profiles: {
        standard: { protectedPaths: ["tools/prune-debt.mjs"], beforeGate: [pruneDebt] },
      },
    });
    expect(effectiveProtectedList(protection, "standard")).toEqual([
      { glob: "debt-baseline.json", entry: "protectedPaths[0]", origin: "global" },
      { glob: "phax.json", entry: "protectedPaths[1]", origin: "global" },
      {
        glob: "tools/prune-debt.mjs",
        entry: "gateProfiles.standard.protectedPaths[0]",
        origin: "profile",
      },
      {
        glob: "tools/debt/**",
        entry: "gateProfiles.standard.beforeGate[0].runsFrom[1]",
        origin: "beforeGate:prune-debt",
      },
    ]);
  });
});

// The union is phax.json's alone: an overlay that replaces a profile never shrinks it (§5.13,
// §5.14). Each generated overlay replaces some of the profiles with plain steps only, the one
// thing an overlay may bring; the list loaded with and without it is the same for every profile.
describe("an overlay replacing a profile", () => {
  const PROFILES = ["standard", "fast", "extra"] as const;
  const GATE_STEP = { command: "pnpm test", surface: "local", firing: "every-phase" };
  let repoDir: string;
  let homeDir: string;
  let restoreGit: () => void;

  beforeAll(() => {
    restoreGit = isolateGit();
    repoDir = mkdtempSync(join(tmpdir(), "phax-effective-list-repo-"));
    homeDir = mkdtempSync(join(tmpdir(), "phax-effective-list-home-"));
    mkdirSync(join(homeDir, ".phax"), { recursive: true });
    boundedOutput("git", ["init"], { boundMs: GIT_BOUND_MS, cwd: repoDir });
    disableGitAutoMaintenance(repoDir);
    writeFileSync(
      join(repoDir, "phax.json"),
      JSON.stringify({
        $schema: currentSchemaUrl("phax-config"),
        name: "demo",
        protectedPaths: [".ruleset.json"],
        beforeGate: [{ id: "fmt", command: "pnpm format" }],
        gateProfiles: {
          standard: {
            protectedPaths: [],
            beforeGate: [{ ...pruneDebt, command: "node tools/prune-debt.mjs" }],
            steps: [GATE_STEP],
          },
          fast: { protectedPaths: ["docs/rules.md"], beforeGate: [], steps: [GATE_STEP] },
          extra: { protectedPaths: [], beforeGate: [], steps: [GATE_STEP] },
        },
      }),
    );
  });

  afterAll(() => {
    restoreGit();
    removeTempDir(repoDir);
    removeTempDir(homeDir);
  });

  const lists = () => {
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, homeDir)));
    if (Result.isFailure(result)) return undefined;
    const { protection } = result.success;
    return PROFILES.map((id) =>
      protection === undefined ? undefined : effectiveProtectedList(protection, id),
    );
  };

  const plainStep = fc.record({
    id: fc.constantFrom("lint", "check", "gen", "sort"),
    command: fc.oneof(
      fc.constantFrom("pnpm lint", "pnpm gen"),
      fc.constant(["pnpm gen", "pnpm format"]),
    ),
  });
  const overlayProfile = fc.record({
    protectedPaths: fc.constant([]),
    beforeGate: fc.uniqueArray(plainStep, { maxLength: 3, selector: (step) => step.id }),
    steps: fc.constant([GATE_STEP]),
  });
  const overlay = fc.record(
    { standard: overlayProfile, fast: overlayProfile, extra: overlayProfile },
    { requiredKeys: [] },
  );

  it(
    "keeps the list of every profile unchanged (fixed seed)",
    () => {
      rmSync(join(repoDir, "phax.local.json"), { force: true });
      const without = lists();
      expect(without).toBeDefined();
      checkProperty(
        overlay,
        (gateProfiles) => {
          writeFileSync(
            join(repoDir, "phax.local.json"),
            JSON.stringify({ $schema: currentSchemaUrl("phax-user-overlay"), gateProfiles }),
          );
          const withOverlay = lists();
          return (
            withOverlay !== undefined && JSON.stringify(withOverlay) === JSON.stringify(without)
          );
        },
        process.env,
        { defaultRuns: 25 },
      );
    },
    propertyTimeout(),
  );
});

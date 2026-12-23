/**
 * `phax plans lint` warns about a planned path that the run's protected-path rule protects, the
 * loaded phax.json included (spec run-robustness §5.9). A warning never fails the lint: exit 0.
 *
 * The run's list is `effectiveProtectedList`: phax.json's top-level `protectedPaths` plus the
 * gate profile's. A phax.json that declares neither protects nothing, itself included.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Result } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { decodePlanLintFile, type PlanLintDocument } from "../../src/schemas/planLint.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { phaxCall } from "../helpers/runnerCall.js";
import {
  createPreflightRepo,
  type PreflightRepo,
  removePreflightRepo,
} from "./helpers/preflightRepo.js";

vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
// The routing loaders read ~/.phax; serve the built-in defaults instead.
vi.mock("../../src/app/loadRouting.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadRouting.js")>();
  const effect = await import("effect");
  const defaults = await import("../../src/domain/routing/defaults.js");
  return {
    ...actual,
    loadModelRouting: vi.fn(() => effect.Effect.succeed(defaults.DEFAULT_MODEL_ROUTING)),
    loadProviderConfig: vi.fn(() => effect.Effect.succeed(defaults.DEFAULT_PROVIDER_CONFIG)),
  };
});

type LintFinding = PlanLintDocument["findings"][number];
type Section = "Planned files to edit" | "Optional files that may be edited";
interface Protection {
  /** The top-level `protectedPaths`; omitted from phax.json when absent (it may not be empty). */
  readonly top?: readonly string[];
  /** The gate profile's own `protectedPaths`. */
  readonly profile: readonly string[];
}

let phaxHome: ReturnType<typeof isolatePhaxHome>;
let roots: PreflightRepo | undefined;
let origCwd: string;

beforeEach(() => {
  phaxHome = isolatePhaxHome();
  origCwd = process.cwd();
});

afterEach(() => {
  process.chdir(origCwd);
  removePreflightRepo(roots);
  roots = undefined;
  phaxHome.restore();
});

function phaxJson(r: PreflightRepo, protection: Protection): string {
  return (
    JSON.stringify(
      {
        $schema: currentSchemaUrl("phax-config"),
        name: r.namespace,
        state: { root: r.stateRoot },
        beforeGate: [],
        gateProfiles: {
          standard: {
            protectedPaths: protection.profile,
            beforeGate: [],
            steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
          },
        },
        ...(protection.top === undefined ? {} : { protectedPaths: protection.top }),
        publish: { auto: false },
        review: { compliance: { enabled: false } },
      },
      null,
      2,
    ) + "\n"
  );
}

function planMd(section: Section, path: string): string {
  const list = (title: Section): string[] => [
    `### ${title}`,
    "",
    title === section ? `- \`${path}\`` : "- (none)",
    "",
  ];
  return [
    "---",
    "status: Approved",
    "source-spec: null",
    "---",
    "# Foo",
    "",
    "## Gate profile",
    "",
    "`standard`",
    "",
    "## Required commands",
    "",
    "- (none)",
    "",
    "## phase-01 — Step 01 {#phase-01-step}",
    "",
    "**Recommended model:** claude-sonnet-5-6",
    "**Recommended effort:** medium",
    "",
    "### Planned files to create",
    "",
    "- (none)",
    "",
    ...list("Planned files to edit"),
    ...list("Optional files that may be edited"),
    "### Commit subject",
    "",
    "feat: step 01",
    "",
    "### Commit body",
    "",
    "Does step 01.",
    "",
  ].join("\n");
}

function project(protection: Protection, section: Section, path: string): PreflightRepo {
  const r = createPreflightRepo({ files: { "knip.json": "{}\n" } });
  roots = r;
  writeFileSync(join(r.repo, "phax.json"), phaxJson(r, protection));
  writeFileSync(join(r.repo, "plan.md"), planMd(section, path));
  process.chdir(r.repo);
  return r;
}

describe("phax plans lint warns about a planned path the run protects", { timeout: 60_000 }, () => {
  // ac-lint-protected-planned
  it.fails("reports a planned edit of a protectedPaths file as a files warning, and exits 0", async () => {
    project({ top: ["knip.json"], profile: [] }, "Planned files to edit", "knip.json");

    const result = await phaxCall(["plans", "lint", "plan.md"]);

    expect(result.code).toBe(0);
    expect(result.out).toMatch(
      /warning\s+files\s+phase-01\s+`knip.json` is planned but protected by `knip.json` in protectedPaths/,
    );
  });

  // ac-lint-protected-phax-json
  it.fails("names a planned optional edit of phax.json as the loaded phax.json", async () => {
    // The top-level list is absent; the profile's own entry makes the run's list exist, and the
    // run adds the loaded phax.json to it.
    project({ profile: ["scripts/guard.sh"] }, "Optional files that may be edited", "phax.json");

    const result = await phaxCall(["plans", "lint", "plan.md", "--json"]);

    expect(result.code).toBe(0);
    const document = Result.getOrThrow(decodePlanLintFile(JSON.parse(result.out)));
    expect(document.findings.some((f: LintFinding) => f.severity === "error")).toBe(false);
    expect(document.findings).toContainEqual(
      expect.objectContaining({
        severity: "warning",
        check: "files",
        phase: "phase-01",
        message: expect.stringMatching(/`phax.json`.*loaded phax.json/),
      }),
    );
  });
});

/**
 * ac-lint-blind: `phax plans lint` checks a plan against the contract only. On the same plan in
 * the same temporary repository, it prints the same findings and exits with the same code
 * without and then with a `.phax/doctrine/plan.md` that forbids what the plan does.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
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

/** A project doctrine forbidding what the plan does: editing knip.json, in a phase with no zebra. */
const FORBIDDING_DOCTRINE = [
  "# Our planning doctrine",
  "",
  "- No phase edits `knip.json`.",
  "- Every phase title names a zebra.",
  "- Every plan has at least three phases.",
  "",
].join("\n");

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

function phaxJson(r: PreflightRepo): string {
  return `${JSON.stringify(
    {
      $schema: currentSchemaUrl("phax-config"),
      name: r.namespace,
      state: { root: r.stateRoot },
      beforeGate: [],
      gateProfiles: {
        standard: {
          protectedPaths: [],
          beforeGate: [],
          steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
        },
      },
      protectedPaths: ["knip.json"],
      publish: { auto: false },
      review: { compliance: { enabled: false } },
    },
    null,
    2,
  )}\n`;
}

/** One phase that edits knip.json, which the run protects: lint warns about it. */
const PLAN_MD = [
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
  "### Planned files to edit",
  "",
  "- `knip.json`",
  "",
  "### Optional files that may be edited",
  "",
  "- (none)",
  "",
  "### Commit subject",
  "",
  "feat: step 01",
  "",
  "### Commit body",
  "",
  "Does step 01.",
  "",
].join("\n");

function project(): PreflightRepo {
  const r = createPreflightRepo({ files: { "knip.json": "{}\n" } });
  roots = r;
  writeFileSync(join(r.repo, "phax.json"), phaxJson(r));
  writeFileSync(join(r.repo, "plan.md"), PLAN_MD);
  process.chdir(r.repo);
  return r;
}

describe("phax plans lint is blind to the project doctrine", { timeout: 60_000 }, () => {
  it.each([[[]], [["--json"]]])(
    "prints the same findings and exits with the same code with and without a plan doctrine (%j)",
    async (flags: readonly string[]) => {
      const r = project();
      const without = await phaxCall(["plans", "lint", "plan.md", ...flags]);
      // The plan has a finding to compare: the protected knip.json it edits.
      expect(without.out).toContain("knip.json");

      mkdirSync(join(r.repo, ".phax", "doctrine"), { recursive: true });
      writeFileSync(join(r.repo, ".phax", "doctrine", "plan.md"), FORBIDDING_DOCTRINE);
      const withDoctrine = await phaxCall(["plans", "lint", "plan.md", ...flags]);

      expect(withDoctrine.code).toBe(without.code);
      expect(withDoctrine.out).toBe(without.out);
      expect(withDoctrine.err).toBe(without.err);
    },
  );
});

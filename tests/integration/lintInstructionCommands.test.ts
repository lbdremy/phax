/**
 * `phax plans lint` warns about a command span in a phase's Detailed instructions that no
 * Required command, `security.agentCommands` entry or gate step allows (spec run-robustness §5.8).
 * A warning never fails the lint: exit 0, in text and in JSON.
 *
 * The plan is made up and lints with no error: every model is the policy default and the one
 * Required command is granted by `security.agentCommands`.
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
  return (
    JSON.stringify(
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
        // The Required command below is a narrow entry: it has to be granted for the plan to lint
        // with no error. The spans of phase-02 and phase-03 stay allowed by nothing.
        security: { agentCommands: ["pnpm exec tsx"] },
        publish: { auto: false },
        review: { compliance: { enabled: false } },
      },
      null,
      2,
    ) + "\n"
  );
}

function phaseMd(n: number, instructions: string): string {
  const id = `phase-0${n}`;
  return [
    `## ${id} — Step ${n} {#${id}-step}`,
    "",
    "**Recommended model:** claude-sonnet-5-6",
    "**Recommended effort:** medium",
    "",
    "### Detailed instructions",
    "",
    instructions,
    "",
    "### Planned files to create",
    "",
    "- (none)",
    "",
    "### Planned files to edit",
    "",
    "- (none)",
    "",
    "### Optional files that may be edited",
    "",
    "- (none)",
    "",
    "### Commit subject",
    "",
    `feat: step ${n}`,
    "",
    "### Commit body",
    "",
    `Does step ${n}.`,
    "",
  ].join("\n");
}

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
  "- `pnpm exec tsx`",
  "",
  phaseMd(1, "- Run `pnpm exec tsx scripts/a.ts` once."),
  phaseMd(2, "- Remove the stale file with `git rm -r` and read `src/a.ts`."),
  phaseMd(3, "- Move it with `git mv`."),
].join("\n");

function project(): PreflightRepo {
  const r = createPreflightRepo();
  roots = r;
  writeFileSync(join(r.repo, "phax.json"), phaxJson(r));
  writeFileSync(join(r.repo, "plan.md"), PLAN_MD);
  process.chdir(r.repo);
  return r;
}

describe(
  "phax plans lint warns about an instruction command nothing allows",
  { timeout: 60_000 },
  () => {
    // ac-lint-instruction-command
    it.fails("reports the span as a commands warning on its phase, and exits 0", async () => {
      project();

      const result = await phaxCall(["plans", "lint", "plan.md"]);

      expect(result.code).toBe(0);
      expect(result.out).toMatch(
        /warning\s+commands\s+phase-02\s+the instructions name `git rm -r`, which neither Required commands, `security.agentCommands` nor the gate profile allows/,
      );
    });

    // ac-lint-instruction-command-json
    it.fails("carries the same warning in the JSON report, a current plan-lint document", async () => {
      project();

      const result = await phaxCall(["plans", "lint", "plan.md", "--json"]);

      expect(result.code).toBe(0);
      const document = Result.getOrThrow(decodePlanLintFile(JSON.parse(result.out)));
      expect(document.findings.some((f: LintFinding) => f.severity === "error")).toBe(false);
      expect(document.findings).toContainEqual(
        expect.objectContaining({
          severity: "warning",
          check: "commands",
          phase: "phase-02",
          message: expect.stringContaining("`git rm -r`"),
        }),
      );
    });
  },
);

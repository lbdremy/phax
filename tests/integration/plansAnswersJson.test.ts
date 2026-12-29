import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Result } from "effect";
import { lintedDraftPlanSteps, readDraftPlanSteps } from "../../src/domain/nextSteps/planSteps.js";
import type { NextStep } from "../../src/schemas/nextStep.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { decodePlanLintFile } from "../../src/schemas/planLint.js";
import { decodePlanOverviewFile } from "../../src/schemas/planOverview.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import {
  BAD_PLAN_REL,
  LS_REGISTRY,
  PLANS_LINT_CLEAN_JSON_BEFORE,
  PLANS_LINT_CLEAN_TEXT_BEFORE,
  PLANS_LINT_JSON_BEFORE,
  PLANS_LINT_TEXT_BEFORE,
  PLANS_OVERVIEW_JSON_BEFORE,
  WIDGET_PLAN_REL,
  widgetPlanMd,
} from "../fixtures/commandAnswers/before.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { phaxHomeEnv } from "../helpers/isolatePhaxHome.js";
import { expectTextNamesSteps } from "../helpers/nextStepsText.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import {
  type BoundedExit,
  CLI_BOUND_MS,
  CLI_LAUNCHER,
  GIT_BOUND_MS,
  boundedOutput,
  boundedSpawn,
  cliArgs,
} from "../helpers/boundedSpawn.js";

// Acceptance tests of spec command-contracts, frozen until the phase that moves
// `phax plans overview`, `phax plans lint` (and `ls` and `artifact status`) onto
// the command runner: every test carries `.fails`, because the commands are
// still Commander commands. Each spawns `tsx src/cli/main.ts` in a temporary
// repository with a temporary HOME and git configuration, so no real ~/.phax,
// ~/.claude, ~/.codex, ~/.vibe or global git config is read.
//   ac-overview, ac-lint-verdict, ac-json-schema-command, ac-catalogue and
//   ac-json-every-command.

const SPEC_REL = "docs/specs/2611011202-simple-spec.md";
const SPEC_MD =
  "---\nstatus: Draft\ndate: 2026-11-01\naudience: test\nscope: test\n---\n# Simple spec\n\n## Overview\n\nBody text.\n";

const MESSAGE_KINDS = ["note", "written", "error", "refused", "defect"];

let base: string;
let repo: string;
let restoreGit: () => void;

function runCli(args: readonly string[]): BoundedExit {
  return boundedSpawn(CLI_LAUNCHER, cliArgs(...args), {
    boundMs: CLI_BOUND_MS,
    cwd: repo,
    env: phaxHomeEnv(),
  });
}

function write(rel: string, content: string): void {
  mkdirSync(dirname(join(repo, rel)), { recursive: true });
  writeFileSync(join(repo, rel), content);
}

interface CatalogueEntry {
  readonly name: string[];
  readonly input: unknown;
  readonly stdin: unknown;
  readonly output: unknown;
  readonly errors: unknown;
}

function catalogue(): { commands: CatalogueEntry[] } {
  const result = runCli(["--json-schema"]);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as { commands: CatalogueEntry[] };
}

beforeAll(() => {
  restoreGit = isolateGit();
  base = realpathSync(mkdtempSync(join(tmpdir(), "phax-plans-answers-")));
  repo = join(base, "repo");
  const state = join(base, "state");
  mkdirSync(repo);
  mkdirSync(state);
  boundedOutput("git", ["init", "-q", "-b", "main"], { boundMs: GIT_BOUND_MS, cwd: repo });
  disableGitAutoMaintenance(repo);
  write(
    "phax.json",
    JSON.stringify({
      $schema: currentSchemaUrl("phax-config"),
      name: "made-up",
      state: { root: state },
      // The profile the widget plan declares, so its lint finds no gate-profile error.
      beforeGate: [],
      gateProfiles: {
        standard: {
          protectedPaths: [],
          beforeGate: [],
          steps: [{ command: "true", surface: "local", firing: "every-phase" }],
        },
      },
    }),
  );
  writeFileSync(join(state, "registry.json"), JSON.stringify(LS_REGISTRY));
  write(WIDGET_PLAN_REL, widgetPlanMd());
  write(BAD_PLAN_REL, widgetPlanMd(""));
  write(SPEC_REL, SPEC_MD);
});

afterAll(() => {
  restoreGit();
  removeTempDir(base);
});

/** A captured document as phax prints it now: its `$schema` first and `next` last. */
function published(url: string, before: string, next: readonly NextStep[]): string {
  const document = JSON.parse(before) as Record<string, unknown>;
  return `${JSON.stringify({ $schema: url, ...document, next }, null, 2)}\n`;
}

describe("phax plans overview --json", () => {
  // ac-overview
  it("is the captured output with the plan-overview 0.53.0 $schema first and next last", () => {
    const result = runCli(["plans", "overview", WIDGET_PLAN_REL, "--json"]);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe(
      published(
        schemaUrl("plan-overview", "0.53.0"),
        PLANS_OVERVIEW_JSON_BEFORE,
        readDraftPlanSteps(WIDGET_PLAN_REL),
      ),
    );
    expect(Result.isSuccess(decodePlanOverviewFile(JSON.parse(result.stdout)))).toBe(true);
  });
});

describe("phax plans lint", () => {
  // ac-lint-verdict
  it("answers a plan-lint document with --json and today's text without, exiting 1", () => {
    const json = runCli(["plans", "lint", BAD_PLAN_REL, "--json"]);
    const text = runCli(["plans", "lint", BAD_PLAN_REL]);

    expect(json.status, json.stderr).toBe(1);
    expect(text.status, text.stderr).toBe(1);
    expect(text.stdout).toBe(PLANS_LINT_TEXT_BEFORE);
    expect(Result.isSuccess(decodePlanLintFile(JSON.parse(json.stdout)))).toBe(true);
    expect(json.stdout).toBe(
      published(schemaUrl("plan-lint", "0.53.0"), PLANS_LINT_JSON_BEFORE, []),
    );
  });

  // ac-lint-verdict
  it("exits 0 on a clean plan, with today's text then its steps, and a stamped document", () => {
    const json = runCli(["plans", "lint", WIDGET_PLAN_REL, "--json"]);
    const text = runCli(["plans", "lint", WIDGET_PLAN_REL]);

    expect(json.status, json.stderr).toBe(0);
    expect(text.status, text.stderr).toBe(0);
    const next = lintedDraftPlanSteps(WIDGET_PLAN_REL);
    expect(text.stdout.startsWith(`${PLANS_LINT_CLEAN_TEXT_BEFORE}\n`)).toBe(true);
    expectTextNamesSteps(text.stdout, next);
    expect(json.stdout).toBe(
      published(schemaUrl("plan-lint", "0.53.0"), PLANS_LINT_CLEAN_JSON_BEFORE, next),
    );
  });

  // ac-json-schema-command
  it("prints its entry with --json-schema, runs no lint and equals the catalogue's", () => {
    // A plan the lint would refuse is not read: the entry is printed alone.
    const result = runCli(["plans", "lint", "--json-schema"]);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toBe("");
    const entry = JSON.parse(result.stdout) as CatalogueEntry;
    expect(entry.name).toEqual(["plans", "lint"]);
    expect(entry.input).toBeTypeOf("object");
    expect(entry.stdin).toBeNull();
    expect(entry.output).toEqual({ $ref: schemaUrl("plan-lint", "0.53.0") });
    expect(Array.isArray(entry.errors)).toBe(true);
    const inCatalogue = catalogue().commands.find(({ name }) => name.join(" ") === "plans lint");
    expect(entry).toEqual(inCatalogue);
  });
});

describe("the contracts catalogue", () => {
  // ac-catalogue
  it("holds an entry for artifact status, plans overview, plans lint and ls", () => {
    const names = catalogue().commands.map(({ name }) => name.join(" "));

    for (const expected of ["artifact status", "plans overview", "plans lint", "ls"]) {
      expect(names, expected).toContain(expected);
    }
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("the four commands under --json", () => {
  const CALLS: ReadonlyArray<readonly string[]> = [
    ["artifact", "status", SPEC_REL, "--json"],
    ["plans", "overview", WIDGET_PLAN_REL, "--json"],
    ["plans", "lint", WIDGET_PLAN_REL, "--json"],
    ["ls", "--json"],
  ];

  // ac-json-every-command
  it("writes one indented value on stdout, $schema first, and only message lines on stderr", () => {
    for (const args of CALLS) {
      const result = runCli(args);
      const call = args.join(" ");

      expect(result.status, `${call}: ${result.stderr}`).toBe(0);
      const value = JSON.parse(result.stdout) as Record<string, unknown>;
      expect(result.stdout, call).toBe(`${JSON.stringify(value, null, 2)}\n`);
      expect(Object.keys(value)[0], call).toBe("$schema");
      for (const line of result.stderr.split("\n").filter((each) => each !== "")) {
        const message = JSON.parse(line) as { kind: string };
        expect(MESSAGE_KINDS, `${call}: ${line}`).toContain(message.kind);
      }
    }
  });
});

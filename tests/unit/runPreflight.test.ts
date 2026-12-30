import { Effect, Result } from "effect";
import { describe, expect, it } from "vitest";
import { phaxHomeFile } from "../../src/domain/phaxHome.js";
import { testHome } from "../helpers/testHome.js";
import {
  freshRunPreflight,
  RUN_PREFLIGHT_CHECKS,
  runPreflights,
  type FreshRunPreflightInput,
  type RunPreflightCheck,
  type RunPreflightInput,
} from "../../src/app/runPreflight.js";
import { checkCleanWorkingTree } from "../../src/app/worktree.js";
import {
  AssignmentPreflightError,
  ConfigValidationError,
  GateProfileUndefinedError,
  InteractivePreflightError,
  ModelPreflightError,
  AcceptancePreflightError,
  PlanSectionsPreflightError,
  RecordsSyncRequiredError,
  SecurityPreflightError,
  SkillEditConsentError,
  UnsafeGitStateError,
} from "../../src/domain/errors.js";
import { NO_FINISH } from "../helpers/clearPlan.js";
import { planMdFor } from "../helpers/planMarkdown.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import { preflightPhaseModels } from "../../src/domain/routing/preflight.js";
import {
  checkSkillEditConsent,
  formatSkillEditConsentRefusal,
} from "../../src/domain/security/skillEditGrants.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import type { Assignments } from "../../src/schemas/assignments.js";
import { CURRENT_STAMPS } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import type { PhaxPlan } from "../../src/schemas/phaxPlan.js";

const STATE_ROOT = "/state";
const REPO_ROOT = "/repo";
const NAMESPACE = "test-project";
const GOOD_MODEL = "claude-opus-5-5";
const RECORDS_REMOTE = "https://example.com/records.git";

type Phase = PhaxPlan["phases"][number];

function makePhase(id: string, overrides: Partial<Phase> = {}): Phase {
  return {
    id,
    title: `Phase ${id}`,
    model: GOOD_MODEL,
    effort: "medium",
    planMarkdownAnchor: `#${id}`,
    plannedFilesToCreate: [],
    plannedFilesToEdit: [],
    optionalFilesToEdit: [],
    commit: { subject: "feat: do thing", body: "Does the thing." },
    ...overrides,
  } as Phase;
}

function makePlan(
  phases: readonly Phase[] = [makePhase("phase-01")],
  requiredCommands: readonly string[] = [],
): PhaxPlan {
  return {
    version: 1,
    run: {
      shortName: "foo",
      title: "Foo",
      branch: "phax/foo",
      requiredCommands,
      gateProfile: "standard",
    },
    phases,
  } as unknown as PhaxPlan;
}

function makeConfig(overrides: Partial<ResolvedConfig> = {}): ResolvedConfig {
  return {
    raw: {
      name: NAMESPACE,
      state: { root: STATE_ROOT },
      beforeGate: [],
      gateProfiles: {
        standard: {
          protectedPaths: [],
          beforeGate: [],
          steps: [{ command: "true", surface: "local", firing: "every-phase", output: "log" }],
        },
      },
    },
    stateRoot: STATE_ROOT,
    namespace: NAMESPACE,
    repoRoot: REPO_ROOT,
    maxFixAttempts: 1,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low",
    fileReconciliationMode: "report_only",
    publish: resolvePublishConfig(undefined),
    complianceReview: resolveComplianceReviewConfig(undefined),
    codeReview: resolveCodeReviewConfig(undefined),
    authoring: resolveAuthoringConfig(undefined),
    security: {
      profile: "unsafe",
      filesystem: { allowRead: [], allowWrite: [] },
      network: { profile: "provider-only" },
      mcp: { mode: "disabled", allow: [] },
      agentCommands: [],
    },
    records: {
      enabled: false,
      transcript: false,
      destination: { kind: "in-repo" },
      autoPush: false,
    },
    ...overrides,
  };
}

const PLAN_PATH = "docs/plans/foo.md";

/** The phax home the routing table is read from: a path only the fake filesystem knows. */
const HOME = testHome("/fake-home/.phax");

function makeInput(overrides: Partial<RunPreflightInput> = {}): RunPreflightInput {
  const plan = overrides.plan ?? makePlan();
  return {
    plan,
    planMd: planMdFor(plan),
    planPath: PLAN_PATH,
    config: makeConfig(),
    gateProfileId: "standard",
    finish: NO_FINISH,
    namespace: NAMESPACE,
    allowSkillEdits: false,
    startIndex: 0,
    home: HOME,
    ...overrides,
  };
}

async function run(input: RunPreflightInput, fs = makeFakeFileSystem(), shell = makeFakeShell()) {
  return Effect.runPromise(
    Effect.result(runPreflights(input).pipe(Effect.provide(fs.layer), Effect.provide(shell.layer))),
  );
}

// Made-up bounds for an acme-billing repository: one globs bound, which needs
// no provider, and one part bound, which does.
const DECIDE_GLOBS: Assignments[number] = {
  kind: "globs",
  globs: ["src/core/decide/**"],
  model: "claude-sonnet-5-5",
  effort: { min: "medium", max: "high" },
};
const DOCS_PART: Assignments[number] = {
  kind: "part",
  part: "docs",
  model: "claude-haiku-5-5",
  effort: { min: "low", max: "medium" },
};
const ARCHITECTURE = "acme-guard architecture";
const refundPhase = makePhase("phase-01", { plannedFilesToCreate: ["src/core/decide/refund.ts"] });
const boundsConfig = (assignments: Assignments, provider = false) =>
  makeConfig({
    assignments,
    ...(provider ? { architecture: { command: ARCHITECTURE } } : {}),
  } as Partial<ResolvedConfig>);

const SKILL_FILE = ".claude/skills/foo/SKILL.md";
const skillPhase = makePhase("phase-01", { plannedFilesToCreate: [SKILL_FILE] });
const badModelPhase = makePhase("phase-01", { model: "completely-unknown-model-xyz" });
const twoPhasePlan = makePlan([makePhase("phase-01"), makePhase("phase-02")]);
const oraclePlan = makePlan([
  makePhase("phase-01", { plannedFilesToCreate: ["a.ts"] }),
  makePhase("phase-02"),
]);
const recordsRepoConfig = makeConfig({
  records: {
    enabled: true,
    transcript: false,
    destination: { kind: "repo", remote: RECORDS_REMOTE },
    autoPush: false,
  },
} as Partial<ResolvedConfig>);

function expectedModelMessage(plan: PhaxPlan): string {
  const { failures } = preflightPhaseModels(
    plan.phases,
    DEFAULT_MODEL_ROUTING,
    DEFAULT_PROVIDER_CONFIG,
    "/phax-home/providers.json",
  );
  const lines = [
    `Model preflight failed: ${failures.length} phase(s) have a model configuration that phax cannot run`,
  ];
  for (const f of failures) {
    lines.push(`\n  ${f.phaseId} (${f.model}/${f.effort}):`);
    for (const r of f.reasons) lines.push(`    - ${r}`);
    if (f.alternatives.length > 0) {
      lines.push(`    Alternatives:`);
      for (const a of f.alternatives) {
        lines.push(`      ${a.id} (${a.family}): ${a.efforts.join(", ")}`);
      }
    }
  }
  const help = failures.find((f) => f.help !== undefined)?.help;
  if (help !== undefined) lines.push("", help);
  return lines.join("\n");
}

/** A one-phase plan.md whose header paragraph carries `headerLines`. */
function planMdWithHeader(headerLines: readonly string[]): string {
  return [
    "# Foo",
    "",
    "## Required commands",
    "",
    "- (none)",
    "",
    "## phase-01 — Phase phase-01 {#phase-01}",
    "",
    `**Recommended model:** ${GOOD_MODEL}`,
    "**Recommended effort:** medium",
    ...headerLines,
    "",
    "Carry out phase-01's made-up instructions.",
    "",
  ].join("\n");
}

/** A plan.md whose interactive phases (mode `interactive`) carry `**Mode:** interactive`. */
function modePlanMd(plan: PhaxPlan): string {
  const lines = ["# Foo", "", "## Required commands", "", "- (none)", ""];
  for (const phase of plan.phases) {
    lines.push(
      `## ${phase.id} — ${phase.title} {#${phase.id}}`,
      "",
      `**Recommended model:** ${GOOD_MODEL}`,
      "**Recommended effort:** medium",
      ...(phase.mode === "interactive" ? ["**Mode:** interactive"] : []),
      "",
      `Carry out ${phase.id}'s made-up instructions.`,
      "",
    );
  }
  return lines.join("\n");
}

const lastInteractivePlan = makePlan([
  makePhase("phase-01", { mode: "headless" }),
  makePhase("phase-02", { mode: "headless" }),
  makePhase("phase-03", { mode: "interactive" }),
]);

const LINT_HINT = `help: fix the plan, then check it with \`phax plans lint ${PLAN_PATH}\``;

interface RefusalCase {
  readonly input: RunPreflightInput;
  /** Files the fake filesystem holds for the case, by path. */
  readonly files?: Readonly<Record<string, string>>;
  readonly errorClass: new (...args: never[]) => Error;
  readonly message: string;
}

/** A model only codex-cli serves, at an effort its catalog entry lists. */
const CODEX_PHASE = makePhase("phase-01", { model: "gpt-6.2-sol", effort: "high" });
/** The built-in providers.json with codex-cli enabled. */
const CODEX_PROVIDERS = JSON.stringify({
  ...DEFAULT_PROVIDER_CONFIG,
  providers: {
    ...DEFAULT_PROVIDER_CONFIG.providers,
    "codex-cli": { ...DEFAULT_PROVIDER_CONFIG.providers["codex-cli"], enabled: true },
  },
});
const allowlistConfig = (allow: readonly string[]): ResolvedConfig =>
  makeConfig({
    security: { ...makeConfig().security, mcp: { mode: "allowlist", allow: [...allow] } },
  });
const REMOTE_ALLOW = "/mcp/remote.json";
const REMOTE_FILE = JSON.stringify({
  mcpServers: { remote: { type: "http", url: "https://mcp.example/" } },
});

const REFUSALS = {
  "gate-profile": {
    input: makeInput({ gateProfileId: "nope" }),
    errorClass: GateProfileUndefinedError,
    message: 'gate profile "nope" is not defined in phax.json (defined: standard)',
  },
  "required-commands": {
    input: makeInput({ plan: makePlan(undefined, ["pnpm lint"]) }),
    errorClass: SecurityPreflightError,
    message: [
      "Security preflight failed: the plan requires 1 command(s) that the frozen set does not cover",
      '  missing: "pnpm lint"',
      "help: add the missing commands to `security.agentCommands` in `phax.json` before running",
    ].join("\n"),
  },
  "skill-edit-consent": {
    input: makeInput({ plan: makePlan([skillPhase]) }),
    errorClass: SkillEditConsentError,
    message: formatSkillEditConsentRefusal(
      checkSkillEditConsent({ phases: [skillPhase], allowSkillEdits: false }),
    ),
  },
  "mcp-allow": {
    input: makeInput({
      config: makeConfig({
        security: {
          ...makeConfig().security,
          mcp: { mode: "allowlist", allow: ["/missing/mcp.json"] },
        },
      }),
    }),
    errorClass: SecurityPreflightError,
    message: [
      "Security preflight failed: 1 `mcp.allow` entry does not resolve to a readable file",
      '  missing: "/missing/mcp.json"',
      "help: give each `mcp.allow` entry as the path to an MCP server config file, not as a server name",
    ].join("\n"),
  },
  "codex-mcp-allow": {
    input: makeInput({ plan: makePlan([CODEX_PHASE]), config: allowlistConfig([REMOTE_ALLOW]) }),
    files: { [phaxHomeFile(HOME, "providers.json")]: CODEX_PROVIDERS, [REMOTE_ALLOW]: REMOTE_FILE },
    errorClass: SecurityPreflightError,
    message: [
      'Security preflight failed: `phase-01` routes to `codex-cli` under `mcp.mode` "allowlist"',
      `  server \`remote\` of \`${REMOTE_ALLOW}\` is not a local command that Codex can be given, because only \`command\`, \`args\` and \`env\` are passed to Codex`,
    ].join("\n"),
  },
  "records-destination": {
    input: makeInput({ config: recordsRepoConfig }),
    errorClass: RecordsSyncRequiredError,
    message: [
      `records destination \`${RECORDS_REMOTE}\` has no local clone`,
      `  at: /state/records/${NAMESPACE}`,
      "help: run `phax records sync` before starting this run",
    ].join("\n"),
  },
  "phase-models": {
    input: makeInput({ plan: makePlan([badModelPhase]) }),
    errorClass: ModelPreflightError,
    message: expectedModelMessage(makePlan([badModelPhase])),
  },
  "phase-sections": {
    input: makeInput({ plan: twoPhasePlan, planMd: planMdFor(makePlan([makePhase("phase-01")])) }),
    errorClass: PlanSectionsPreflightError,
    message: [
      "Plan preflight failed: phase-02 has no section in plan.md",
      '  a "## phase-02 — …" heading is expected',
      `help: fix the plan, then check it with \`phax plans lint ${PLAN_PATH}\``,
    ].join("\n"),
  },
  "assignment-bounds": {
    input: makeInput({ plan: makePlan([refundPhase]), config: boundsConfig([DECIDE_GLOBS]) }),
    errorClass: AssignmentPreflightError,
    message: [
      "Assignment preflight failed: the assignment bounds report 1 error(s)",
      "",
      `  phase-01 (${GOOD_MODEL}/medium):`,
      "    - outside assignments[0] (globs src/core/decide/**: claude-sonnet-5-5, medium–high) with no **Assignment reason:** line",
      "",
      `help: check the plan with \`phax plans lint ${PLAN_PATH}\``,
    ].join("\n"),
  },
  "interactive-phases": {
    input: makeInput({ plan: lastInteractivePlan, planMd: modePlanMd(lastInteractivePlan) }),
    errorClass: InteractivePreflightError,
    message: [
      "Interactive preflight failed: the plan has 1 error(s)",
      "  phase-03  an interactive phase cannot be the last phase (the final phase is already kept open)",
      LINT_HINT,
    ].join("\n"),
  },
  "acceptance-phases": {
    input: makeInput({
      plan: oraclePlan,
      planMd: `${planMdWithHeader(["**Acceptance phase:** yes", "**Acceptance test files:** `a.ts`"])}\n## phase-02 — Phase phase-02 {#phase-02}\n\n**Recommended model:** ${GOOD_MODEL}\n**Recommended effort:** medium\n`,
    }),
    errorClass: AcceptancePreflightError,
    message: [
      "Acceptance preflight failed: the plan has 1 error(s)",
      '  phase-01  acceptance phase declared, but no "acceptance" provider is configured (phax.json, phax.local.json or ~/.phax/config.json)',
      LINT_HINT,
    ].join("\n"),
  },
} satisfies Record<RunPreflightCheck, RefusalCase>;

describe("runPreflights", () => {
  it("runs the checks in executePlan's historical order", () => {
    expect(RUN_PREFLIGHT_CHECKS).toEqual([
      "gate-profile",
      "required-commands",
      "skill-edit-consent",
      "mcp-allow",
      "codex-mcp-allow",
      "records-destination",
      "phase-models",
      "phase-sections",
      "assignment-bounds",
      "acceptance-phases",
      "interactive-phases",
    ]);
  });

  it("an ordinary plan with header lines of no new kind passes every check", async () => {
    const ordinary = planMdWithHeader(["**Assignment reason:** Small, mechanical change."]);
    expect(Result.isSuccess(await run(makeInput({ planMd: ordinary })))).toBe(true);
  });

  it("a Model reason line is refused by phase-models with lint's text", async () => {
    const result = await run(
      makeInput({ planMd: planMdWithHeader(["**Model reason:** old label"]) }),
    );
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(ModelPreflightError);
      expect(result.failure.message).toBe(
        [
          "Model preflight failed: 1 phase(s) have a model configuration that phax cannot run",
          `\n  phase-01 (${GOOD_MODEL}/medium):`,
          "    - `**Model reason:**` is no longer read, so write `**Assignment reason:**` instead",
        ].join("\n"),
      );
      if (result.failure instanceof ModelPreflightError) {
        expect(result.failure.failures[0]?.alternatives).toEqual([]);
      }
    }
  });

  it("a Model reason line joins the catalog failure of the same phase", async () => {
    const plan = makePlan([badModelPhase]);
    const result = await run(
      makeInput({ plan, planMd: planMdWithHeader(["**Model reason:** old label"]) }),
    );
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result) && result.failure instanceof ModelPreflightError) {
      expect(result.failure.failures).toHaveLength(1);
      expect(result.failure.failures[0]!.reasons.at(-1)).toBe(
        "`**Model reason:**` is no longer read, so write `**Assignment reason:**` instead",
      );
    }
  });

  it("a malformed Mode line is refused by interactive-phases", async () => {
    const result = await run(makeInput({ planMd: planMdWithHeader(["**Mode:** review"]) }));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) expect(result.failure).toBeInstanceOf(InteractivePreflightError);
  });

  it("interactive-phases passes an interactive phase between two headless phases", async () => {
    const plan = makePlan([
      makePhase("phase-01", { mode: "headless" }),
      makePhase("phase-02", { mode: "interactive", optionalFilesToEdit: ["src/a.ts"] }),
      makePhase("phase-03", { mode: "headless" }),
    ]);
    expect(Result.isSuccess(await run(makeInput({ plan, planMd: modePlanMd(plan) })))).toBe(true);
  });

  it("interactive-phases refuses each planned file of an interactive phase", async () => {
    const plan = makePlan([
      makePhase("phase-01", { mode: "headless" }),
      makePhase("phase-02", { mode: "interactive", plannedFilesToEdit: ["src/export/csv.ts"] }),
      makePhase("phase-03", { mode: "headless" }),
    ]);
    const result = await run(makeInput({ plan, planMd: modePlanMd(plan) }));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(InteractivePreflightError);
      expect(result.failure.message).toBe(
        [
          "Interactive preflight failed: the plan has 1 error(s)",
          "  phase-02  plans src/export/csv.ts to edit; an interactive phase plans no work",
          LINT_HINT,
        ].join("\n"),
      );
    }
  });

  it("acceptance-phases passes a well-formed pair once a provider is configured", async () => {
    const input = REFUSALS["acceptance-phases"].input;
    const result = await run({
      ...input,
      config: makeConfig({ acceptance: { command: "./fake-oracles" } } as Partial<ResolvedConfig>),
    });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("acceptance-phases refuses a plan whose oracle phase repeats an oracle file", async () => {
    const result = await run({
      ...REFUSALS["acceptance-phases"].input,
      config: makeConfig({ acceptance: { command: "./fake-oracles" } } as Partial<ResolvedConfig>),
      planMd: `${planMdWithHeader(["**Acceptance phase:** yes", "**Acceptance test files:** `a.ts`, `a.ts`"])}\n## phase-02 — Phase phase-02 {#phase-02}\n\n**Recommended model:** ${GOOD_MODEL}\n**Recommended effort:** medium\n`,
    });
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(AcceptancePreflightError);
      expect(result.failure.message).toContain(
        "phase-01  acceptance test file a.ts is listed more than once on **Acceptance test files:**: list each acceptance test file once",
      );
    }
  });

  it("acceptance-phases refuses a plan with an interactive phase before interactive-phases does", async () => {
    const planMd = [
      planMdWithHeader(["**Acceptance phase:** yes", "**Acceptance test files:** `a.ts`"]),
      "## phase-02 — Phase phase-02 {#phase-02}\n\n**Recommended model:** m\n**Recommended effort:** medium\n**Mode:** interactive\n",
    ].join("\n");
    const result = await run(makeInput({ plan: oraclePlan, planMd }));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(AcceptancePreflightError);
      expect(result.failure.message).toContain(
        "phase-02  an interactive phase takes no acceptance role: it passes phase-01",
      );
    }
  });

  it.each(Object.entries(REFUSALS))(
    "%s refuses with the unchanged error and message",
    async (_id, c: RefusalCase) => {
      const fs = makeFakeFileSystem();
      for (const [path, text] of Object.entries(c.files ?? {})) fs.impl.setFile(path, text);
      const result = await run(c.input, fs);
      expect(Result.isFailure(result)).toBe(true);
      if (Result.isFailure(result)) {
        expect(result.failure).toBeInstanceOf(c.errorClass);
        expect(result.failure.message).toBe(c.message);
      }
    },
  );

  it("model refusal keeps its failure payload", async () => {
    const result = await run(REFUSALS["phase-models"].input);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result) && result.failure instanceof ModelPreflightError) {
      expect(result.failure.failures.map((f) => f.phaseId)).toEqual(["phase-01"]);
      expect(result.failure.failures[0]?.model).toBe("completely-unknown-model-xyz");
    }
  });

  it("phase-sections refusal names every unlocatable phase and the plan path", async () => {
    const plan = makePlan([
      makePhase("phase-01"),
      makePhase("phase-02"),
      makePhase("phase-03"),
      makePhase("phase-04"),
    ]);
    const planMd = planMdFor(makePlan([makePhase("phase-01"), makePhase("phase-03")]));
    const result = await run(makeInput({ plan, planMd }));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(PlanSectionsPreflightError);
      if (result.failure instanceof PlanSectionsPreflightError) {
        expect(result.failure.phases).toEqual(["phase-02", "phase-04"]);
        expect(result.failure.planPath).toBe(PLAN_PATH);
      }
      expect(result.failure.message.split("\n")[0]).toMatch(
        /^Plan preflight failed: phase-02, phase-04 have no section in plan\.md$/,
      );
      expect(result.failure.message).toContain(`phax plans lint ${PLAN_PATH}`);
    }
  });

  it("phase-sections checks every phase, not only those still to run", async () => {
    const planMd = planMdFor(makePlan([makePhase("phase-02")]));
    const result = await run(makeInput({ plan: twoPhasePlan, planMd, startIndex: 1 }));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) expect(result.failure).toBeInstanceOf(PlanSectionsPreflightError);
  });

  it("an environment refusal is reported before the plan defect", async () => {
    const result = await run(
      makeInput({
        plan: makePlan([badModelPhase, makePhase("phase-02")]),
        planMd: planMdFor(makePlan([badModelPhase])),
      }),
    );
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) expect(result.failure).toBeInstanceOf(ModelPreflightError);
  });

  it("first failure wins: required commands before models", async () => {
    const result = await run(makeInput({ plan: makePlan([badModelPhase], ["pnpm lint"]) }));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) expect(result.failure).toBeInstanceOf(SecurityPreflightError);
  });

  it("skill edit consent covers only phases from startIndex", async () => {
    const plan = makePlan([skillPhase, makePhase("phase-02")]);
    expect(Result.isFailure(await run(makeInput({ plan, startIndex: 0 })))).toBe(true);
    expect(Result.isSuccess(await run(makeInput({ plan, startIndex: 1 })))).toBe(true);
  });

  describe("codex-mcp-allow", () => {
    const LOCAL_ALLOW = "/mcp/local.json";
    const LOCAL_FILE = JSON.stringify({
      mcpServers: {
        zed: { command: "zed-mcp" },
        nx: { command: "npx", args: ["-y", "nx-mcp"], env: { NX_DAEMON: "false" }, type: "stdio" },
      },
    });
    const codexFs = (files: Readonly<Record<string, string>>) => {
      const fs = makeFakeFileSystem();
      fs.impl.setFile(phaxHomeFile(HOME, "providers.json"), CODEX_PROVIDERS);
      for (const [path, text] of Object.entries(files)) fs.impl.setFile(path, text);
      return fs;
    };

    it("clears a Codex phase with the allowlisted local servers, the files in order and each file's servers by name", async () => {
      const other = "/mcp/other.json";
      const result = await run(
        makeInput({
          plan: makePlan([CODEX_PHASE]),
          config: allowlistConfig([LOCAL_ALLOW, other]),
        }),
        codexFs({
          [LOCAL_ALLOW]: LOCAL_FILE,
          [other]: JSON.stringify({ mcpServers: { alpha: { command: "alpha" } } }),
        }),
      );
      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.success.mcpServers).toEqual([
          { name: "nx", command: "npx", args: ["-y", "nx-mcp"], env: { NX_DAEMON: "false" } },
          { name: "zed", command: "zed-mcp", args: [], env: {} },
          { name: "alpha", command: "alpha", args: [], env: {} },
        ]);
      }
    });

    // Claude Code first, so a Claude model stays on it and only a Codex-only model routes to Codex.
    const claudeFirst = { priorityOverride: ["claude-code", "codex-cli"] } as const;

    it("reads no allow file when no phase still to run routes to codex-cli", async () => {
      const codexFirst = makePlan([CODEX_PHASE, makePhase("phase-02")]);
      const config = allowlistConfig([REMOTE_ALLOW]);
      for (const input of [
        makeInput({ ...claudeFirst, config }),
        makeInput({ ...claudeFirst, plan: codexFirst, startIndex: 1, config }),
      ]) {
        const result = await run(input, codexFs({ [REMOTE_ALLOW]: REMOTE_FILE }));
        expect(Result.isSuccess(result)).toBe(true);
        if (Result.isSuccess(result)) expect(result.success.mcpServers).toEqual([]);
      }
    });

    it("reads no allow file outside mcp.mode allowlist", async () => {
      const result = await run(makeInput({ plan: makePlan([CODEX_PHASE]) }), codexFs({}));
      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) expect(result.success.mcpServers).toEqual([]);
    });

    it("names the first Codex phase still to run", async () => {
      const plan = makePlan([
        makePhase("phase-01"),
        { ...CODEX_PHASE, id: "phase-02" },
        { ...CODEX_PHASE, id: "phase-03" },
      ]);
      const result = await run(
        makeInput({ ...claudeFirst, plan, config: allowlistConfig([REMOTE_ALLOW]) }),
        codexFs({ [REMOTE_ALLOW]: REMOTE_FILE }),
      );
      expect(Result.isFailure(result) && result.failure.message).toMatch(
        /^Security preflight failed: `phase-02` routes to `codex-cli` under `mcp\.mode` "allowlist"/,
      );
    });

    it.each([
      [
        "a server with another option",
        { mcpServers: { nx: { command: "npx", cwd: "/tmp" } } },
        "nx",
      ],
      [
        "a server name Codex cannot key",
        { mcpServers: { "my.server": { command: "x" } } },
        "my.server",
      ],
      ["a stdio server with no command", { mcpServers: { bare: { type: "stdio" } } }, "bare"],
    ])("refuses %s, naming the file and the server", async (_case, file, server) => {
      const result = await run(
        makeInput({ plan: makePlan([CODEX_PHASE]), config: allowlistConfig([LOCAL_ALLOW]) }),
        codexFs({ [LOCAL_ALLOW]: JSON.stringify(file) }),
      );
      expect(Result.isFailure(result)).toBe(true);
      if (Result.isFailure(result)) {
        expect(result.failure).toBeInstanceOf(SecurityPreflightError);
        expect(result.failure.message).toBe(
          [
            'Security preflight failed: `phase-01` routes to `codex-cli` under `mcp.mode` "allowlist"',
            `  server \`${server}\` of \`${LOCAL_ALLOW}\` is not a local command that Codex can be given, because only \`command\`, \`args\` and \`env\` are passed to Codex`,
          ].join("\n"),
        );
      }
    });

    it("refuses a server name two allow files declare, naming the name and both files", async () => {
      const other = "/mcp/other.json";
      const result = await run(
        makeInput({ plan: makePlan([CODEX_PHASE]), config: allowlistConfig([LOCAL_ALLOW, other]) }),
        codexFs({
          [LOCAL_ALLOW]: LOCAL_FILE,
          [other]: JSON.stringify({
            mcpServers: { alpha: { command: "a" }, nx: { command: "nx" } },
          }),
        }),
      );
      expect(Result.isFailure(result)).toBe(true);
      if (Result.isFailure(result)) {
        expect(result.failure).toBeInstanceOf(SecurityPreflightError);
        expect(result.failure.message).toBe(
          [
            'Security preflight failed: `phase-01` routes to `codex-cli` under `mcp.mode` "allowlist"',
            `  server \`nx\` of \`${other}\` is also declared by \`${LOCAL_ALLOW}\`, and Codex is given one server per name`,
          ].join("\n"),
        );
      }
    });

    it("refuses an allow file that holds no MCP server config, naming it", async () => {
      const result = await run(
        makeInput({ plan: makePlan([CODEX_PHASE]), config: allowlistConfig([LOCAL_ALLOW]) }),
        codexFs({ [LOCAL_ALLOW]: "not json" }),
      );
      expect(Result.isFailure(result)).toBe(true);
      if (Result.isFailure(result)) {
        expect(result.failure).toBeInstanceOf(SecurityPreflightError);
        expect(result.failure.message).toMatch(
          /^Security preflight failed: `phase-01` routes to `codex-cli` under `mcp\.mode` "allowlist"\n {2}`\/mcp\/local\.json` is not an MCP server config file that Codex can be given: /,
        );
      }
    });
  });

  it("records destination passes once the clone exists", async () => {
    const fs = makeFakeFileSystem();
    fs.impl.addDir(`/state/records/${NAMESPACE}`);
    expect(Result.isSuccess(await run(makeInput({ config: recordsRepoConfig }), fs))).toBe(true);
  });

  it("returns the resolved profile's gate steps on success", async () => {
    const result = await run(makeInput());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.gateSteps).toEqual(makeConfig().raw.gateProfiles["standard"]?.steps);
    }
  });

  it("answers the cleared plan: the plan from its first phase still to run, the gate steps, the sections, and the routing and catalog loaded from the home", async () => {
    const fs = makeFakeFileSystem();
    const routing = { ...DEFAULT_MODEL_ROUTING, providerPriority: ["mistral-vibe", "claude-code"] };
    fs.impl.setFile(phaxHomeFile(HOME, "model-routing.json"), JSON.stringify(routing));
    const input = makeInput({ plan: twoPhasePlan, startIndex: 1 });
    const result = await run(input, fs);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      const cleared = result.success;
      expect(cleared.plan).toBe(twoPhasePlan);
      expect(cleared.planMd).toBe(input.planMd);
      expect(cleared.planPath).toBe(PLAN_PATH);
      expect(cleared.startIndex).toBe(1);
      expect(cleared.gateProfileId).toBe("standard");
      // The finish the caller resolved, carried through unchanged.
      expect(cleared.finish).toBe(input.finish);
      expect(cleared.workspaceId).toBeUndefined();
      expect(cleared.gateSteps).toEqual(makeConfig().raw.gateProfiles["standard"]?.steps);
      expect([...cleared.planSections.sections.keys()]).toEqual(["phase-01", "phase-02"]);
      expect(cleared.routing).toEqual(routing);
      expect(cleared.providerConfig).toEqual(DEFAULT_PROVIDER_CONFIG);
    }
  });

  it("applies the provider priority override to the routing it loaded", async () => {
    const result = await run(makeInput({ priorityOverride: ["codex-cli"] }));
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.routing).toEqual({
        ...DEFAULT_MODEL_ROUTING,
        providerPriority: ["codex-cli"],
      });
    }
  });

  it.each([
    ["an undecodable model-routing.json", "model-routing.json"],
    ["an undecodable providers.json", "providers.json"],
  ] as const)(
    "refuses %s under the home with the loader's error, before any check",
    async (_name, file) => {
      const fs = makeFakeFileSystem();
      fs.impl.setFile(phaxHomeFile(HOME, file), "[]");
      const shell = makeFakeShell();
      // Every check would refuse this input: the gate profile is undefined, a command is
      // missing, and a part bound would run the architecture provider.
      const result = await run(
        makeInput({
          plan: makePlan([refundPhase], ["pnpm lint"]),
          gateProfileId: "nope",
          config: boundsConfig([DOCS_PART], true),
        }),
        fs,
        shell,
      );
      expect(Result.isFailure(result)).toBe(true);
      if (Result.isFailure(result)) {
        expect(result.failure).toBeInstanceOf(ConfigValidationError);
        expect(result.failure.message).toContain(phaxHomeFile(HOME, file));
      }
      expect(shell.impl.calls).toEqual([]);
    },
  );

  it("returns the located plan sections on success", async () => {
    const result = await run(makeInput({ plan: twoPhasePlan }));
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      const { preamble, sections } = result.success.planSections;
      expect(preamble).toBe(
        "# Foo\n\n## Gate profile\n\n`standard`\n\n## Required commands\n\n- (none)",
      );
      expect([...sections.keys()]).toEqual(["phase-01", "phase-02"]);
      expect(sections.get("phase-02")).toBe(
        "## phase-02 — Phase phase-02 {#phase-02}\n\nCarry out phase-02's made-up instructions.",
      );
    }
  });
});

describe("runPreflights: assignment-bounds", () => {
  const refundPlan = makePlan([refundPhase]);

  it("refuses an unresolved part bound, naming it, with no phase compared", async () => {
    const result = await run(
      makeInput({ plan: refundPlan, config: boundsConfig([DECIDE_GLOBS, DOCS_PART]) }),
    );
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(AssignmentPreflightError);
      expect(result.failure.message).toBe(
        [
          "Assignment preflight failed: the assignment bounds report 1 error(s)",
          "",
          "  assignments[1] (part docs): unresolved: no architecture provider is configured; no phase was compared with the bounds",
          "",
          `help: check the plan with \`phax plans lint ${PLAN_PATH}\``,
        ].join("\n"),
      );
      if (result.failure instanceof AssignmentPreflightError) {
        expect(result.failure.findings.map((f) => f.phase)).toEqual([null]);
        expect(result.failure.planPath).toBe(PLAN_PATH);
      }
    }
  });

  it("refuses an invalid bound, naming it, with no phase compared", async () => {
    const result = await run(
      makeInput({
        plan: refundPlan,
        config: boundsConfig([{ ...DECIDE_GLOBS, model: "claude-opus-9" }]),
      }),
    );
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(AssignmentPreflightError);
      expect(result.failure.message).toContain(
        "\n  assignments[0].model: claude-opus-9 is not in the catalog\n",
      );
    }
  });

  it("runs the provider once, for the whole repository, for a part bound", async () => {
    const shell = makeFakeShell();
    shell.impl.setResponse(ARCHITECTURE, {
      exitCode: 0,
      stdout: JSON.stringify({
        $schema: schemaUrl("architecture-report", CURRENT_STAMPS["architecture-report"]),
        body: "# Architecture — acme-billing",
        parts: [{ id: "docs", name: "docs", description: "Pages.", globs: ["docs/**"] }],
      }),
      stderr: "",
    });
    const result = await run(
      makeInput({ plan: refundPlan, config: boundsConfig([DOCS_PART, DECIDE_GLOBS], true) }),
      undefined,
      shell,
    );
    expect(Result.isFailure(result) && result.failure).toBeInstanceOf(AssignmentPreflightError);
    expect(shell.impl.calls).toHaveLength(1);
    expect(JSON.parse(shell.impl.calls[0]!.stdin!)).toMatchObject({ files: null });
  });

  it("reads the reason from plan.md: the same plan passes with the line", async () => {
    const without = await run(
      makeInput({
        plan: refundPlan,
        planMd: planMdWithHeader([]),
        config: boundsConfig([DECIDE_GLOBS]),
      }),
    );
    expect(Result.isFailure(without) && without.failure).toBeInstanceOf(AssignmentPreflightError);
    const stated = await run(
      makeInput({
        plan: refundPlan,
        planMd: planMdWithHeader(["**Assignment reason:** Moves one constant."]),
        config: boundsConfig([DECIDE_GLOBS]),
      }),
    );
    expect(Result.isSuccess(stated)).toBe(true);
  });

  it("passes warnings, and a repository without bounds, with no provider call", async () => {
    const shell = makeFakeShell();
    // Off the policy default with no reason: a lint warning, never a refusal.
    const offDefault = makePlan([
      makePhase("phase-01", { model: "claude-opus-5-5", effort: "high" }),
    ]);
    expect(
      Result.isSuccess(
        await run(
          makeInput({
            plan: offDefault,
            config: makeConfig({
              architecture: { command: ARCHITECTURE },
            } as Partial<ResolvedConfig>),
          }),
          undefined,
          shell,
        ),
      ),
    ).toBe(true);
    expect(shell.impl.calls).toEqual([]);
  });
});

describe("checkCleanWorkingTree", () => {
  it("refuses a dirty tree with the unchanged message and only asks workingTreeStatus", async () => {
    const git = makeFakeGit();
    git.impl.setRepoIsClean(false);
    const result = await Effect.runPromise(
      Effect.result(checkCleanWorkingTree(REPO_ROOT, false, null).pipe(Effect.provide(git.layer))),
    );
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(UnsafeGitStateError);
      expect(result.failure.message).toBe(
        "the working tree is not clean\nhelp: commit or stash the changes, or pass `--allow-dirty`",
      );
    }
    expect(git.impl.calls).toEqual([{ method: "workingTreeStatus", repo: REPO_ROOT }]);
  });

  it("passes a clean tree", async () => {
    const git = makeFakeGit();
    await Effect.runPromise(
      checkCleanWorkingTree(REPO_ROOT, false, null).pipe(Effect.provide(git.layer)),
    );
    expect(git.impl.calls).toEqual([{ method: "workingTreeStatus", repo: REPO_ROOT }]);
  });

  it("makes no git call with allowDirty", async () => {
    const git = makeFakeGit();
    git.impl.setRepoIsClean(false);
    await Effect.runPromise(
      checkCleanWorkingTree(REPO_ROOT, true, null).pipe(Effect.provide(git.layer)),
    );
    expect(git.impl.calls).toEqual([]);
  });
});

function makeFreshInput(overrides: Partial<FreshRunPreflightInput> = {}): FreshRunPreflightInput {
  const plan = overrides.plan ?? makePlan();
  return {
    plan,
    planMd: planMdFor(plan),
    planPath: PLAN_PATH,
    config: makeConfig(),
    // A loose plan: no staleness read.
    planLink: { kind: "loose" },
    planRepoRelPath: "plan.md",
    shortNameArg: undefined,
    stalenessFileSystem: makeFakeFileSystem().layer,
    namespace: NAMESPACE,
    allowSkillEdits: false,
    allowDirty: false,
    untrackedInput: null,
    hold: { kind: "none" },
    home: HOME,
    finish: NO_FINISH,
    ...overrides,
  };
}

async function runFresh(
  input: FreshRunPreflightInput,
  fs = makeFakeFileSystem(),
  git = makeFakeGit(),
) {
  return Effect.runPromise(
    Effect.result(
      freshRunPreflight(input).pipe(
        Effect.provide(fs.layer),
        Effect.provide(git.layer),
        Effect.provide(makeFakeShell().layer),
      ),
    ),
  );
}

function fsWithBrokenRouting() {
  const fs = makeFakeFileSystem();
  fs.impl.setFile(phaxHomeFile(HOME, "model-routing.json"), "{ not json");
  return fs;
}

describe("freshRunPreflight", () => {
  it("skill edit consent beats a routing load failure", async () => {
    const result = await runFresh(
      makeFreshInput({ plan: makePlan([skillPhase]) }),
      fsWithBrokenRouting(),
    );
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) expect(result.failure).toBeInstanceOf(SkillEditConsentError);
  });

  // The declared gate profile is a plan check, before the routing load: see freshRunPreflight.test.ts.
  it("a routing load failure beats a required commands failure", async () => {
    const result = await runFresh(
      makeFreshInput({ plan: makePlan(undefined, ["pnpm lint"]) }),
      fsWithBrokenRouting(),
    );
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) expect(result.failure).toBeInstanceOf(ConfigValidationError);
  });

  it("required commands beats a models failure and a dirty tree", async () => {
    const git = makeFakeGit();
    git.impl.setRepoIsClean(false);
    const result = await runFresh(
      makeFreshInput({ plan: makePlan([badModelPhase], ["pnpm lint"]) }),
      undefined,
      git,
    );
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(SecurityPreflightError);
      expect(result.failure.message).toBe(REFUSALS["required-commands"].message);
    }
    expect(git.impl.calls).toEqual([]);
  });

  it("refuses a dirty tree last, asking git only workingTreeStatus", async () => {
    const git = makeFakeGit();
    git.impl.setRepoIsClean(false);
    const result = await runFresh(makeFreshInput(), undefined, git);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(UnsafeGitStateError);
      expect(result.failure.message).toBe(
        "the working tree is not clean\nhelp: commit or stash the changes, or pass `--allow-dirty`",
      );
    }
    expect(git.impl.calls).toEqual([{ method: "workingTreeStatus", repo: REPO_ROOT }]);
  });

  it("skips the clean-tree check with allowDirty", async () => {
    const git = makeFakeGit();
    git.impl.setRepoIsClean(false);
    const result = await runFresh(makeFreshInput({ allowDirty: true }), undefined, git);
    expect(Result.isSuccess(result)).toBe(true);
    expect(git.impl.calls).toEqual([]);
  });

  it("returns the plan cleared from phase 0, with the loaded routing and provider config", async () => {
    const input = makeFreshInput();
    const result = await runFresh(input);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      const { cleared, hold } = result.success;
      expect(cleared.plan).toBe(input.plan);
      expect(cleared.startIndex).toBe(0);
      expect(cleared.routing).toEqual(DEFAULT_MODEL_ROUTING);
      expect(cleared.providerConfig).toEqual(DEFAULT_PROVIDER_CONFIG);
      expect(hold).toEqual({ selection: "none" });
    }
  });

  it("applies the provider priority override to the cleared plan's routing", async () => {
    const result = await runFresh(makeFreshInput({ priorityOverride: ["codex-cli"] }));
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.cleared.routing.providerPriority).toEqual(["codex-cli"]);
    }
  });
});

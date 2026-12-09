// The handoff turn on Claude Code, Codex and Mistral Vibe (ac-prompt,
// ac-provider): one headless phase per provider, run end to end through
// executePlan with the real backend against fake `claude`, `codex` and `vibe`
// binaries, real git and a passing gate. Each phase writes src/notes.ts in
// place of its planned src/phase-01.ts (two deviations), and each handoff turn
// writes the same covering draft. No handoff turn is handed an answer schema,
// each prompt names the draft, the deviations, the schema and the four
// commands and no provider, and the three phase-handoff.json files are
// byte-identical.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Layer, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeShortName } from "../../src/domain/branded.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { NodeShellLayer } from "../../src/infra/shell.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import type { PhaxPlan, PhaxPlanPhase } from "../../src/schemas/phaxPlan.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import { makeFakeProviderCli } from "../helpers/fakeProviderCli.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { processOutput } from "../helpers/processOutput.js";
import { storelessNodeBackendLayer } from "../helpers/providerStoreRoots.js";
import { recordedHandoffIn } from "../helpers/recordedHandoff.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import { testHome } from "../helpers/testHome.js";
import {
  VIBE3_EXPORT_SHORT,
  vibe3Assistant,
  vibe3ExportText,
  vibe3StreamText,
  vibe3Text,
  writeFakeVibe,
} from "../helpers/vibe3Fixtures.js";

const NAMESPACE = "example";
const SHORT = "invoice-export";
const SESSION = "3f2b9c1e-6a4d-4e8f-9b21-7c5d0e8a1f42";

const NOTES = "src/notes.ts";
const PLANNED = "src/phase-01.ts";

const DEVIATIONS = [
  { kind: "unplanned-created", path: NOTES },
  { kind: "missing-create", path: PLANNED },
];

/** The covering draft every provider's handoff turn writes. */
const COVERING_DRAFT = `${JSON.stringify(
  {
    $schema: currentSchemaUrl("phase-handoff"),
    delivered: ["src/notes.ts: the invoice export notes"],
    decisions: [{ decision: "Notes before the step file", why: "the format is still open" }],
    locations: [{ path: NOTES, names: ["notes"] }],
    mustKnow: ["src/phase-01.ts is left to the next phase"],
    deviations: DEVIATIONS,
    deviationJustifications: [
      { paths: [NOTES, PLANNED], why: "the notes replace the planned step file for now" },
    ],
  },
  null,
  2,
)}\n`;

const DRAFT_PATH = ".phax-context/handoff.json";
const NOTES_CONTENT = "export const notes = ['invoice_no'];\n";

type ProviderName = "claude-code" | "codex-cli" | "mistral-vibe";

let root: string;
let restoreGit: () => void;

beforeEach(() => {
  restoreGit = isolateGit();
  root = realpathSync(mkdtempSync(join(tmpdir(), "phax-handoff-turn-providers-")));
});

afterEach(() => {
  vi.unstubAllEnvs();
  restoreGit();
  removeTempDir(root);
});

/** A repository whose gate always passes, under `dir`. */
function repoIn(dir: string): { repoRoot: string; stateRoot: string } {
  const repoRoot = join(dir, "repo");
  const stateRoot = join(dir, "state");
  mkdirSync(join(repoRoot, "scripts"), { recursive: true });
  mkdirSync(stateRoot, { recursive: true });
  const git = (...args: string[]) =>
    boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: repoRoot });
  git("init", "--initial-branch=main");
  disableGitAutoMaintenance(repoRoot);
  git("config", "--local", "user.email", "ada@example.test");
  git("config", "--local", "user.name", "Ada Example");
  writeFileSync(join(repoRoot, ".gitignore"), ".phax-context/\n");
  writeFileSync(join(repoRoot, "scripts", "gate.mjs"), 'console.log("gate: pass");\n');
  git("add", "-A");
  git("commit", "-m", "chore: start");
  return { repoRoot, stateRoot };
}

function planOf(model: string, effort: "medium" | "high"): { plan: PhaxPlan; planMd: string } {
  const phase: PhaxPlanPhase = {
    id: "phase-01",
    title: "Export step",
    model,
    effort,
    planMarkdownAnchor: "#phase-01",
    plannedFilesToCreate: [PLANNED],
    plannedFilesToEdit: [],
    optionalFilesToEdit: [],
    mode: "headless",
    acceptance: null,
    testLines: [],
    commit: { subject: "feat(export): step one", body: "Made-up body." },
  };
  const plan = {
    run: {
      shortName: SHORT,
      title: "Invoice export",
      branch: `phax/${SHORT}`,
      requiredCommands: [],
      gateProfile: "standard",
    },
    phases: [phase],
  } satisfies PhaxPlan;
  const planMd = [
    "# Invoice export",
    "",
    "## Required commands",
    "",
    "- (none)",
    "",
    `## ${phase.id} — ${phase.title} {#${phase.id}}`,
    "",
    `**Recommended model:** ${model}`,
    `**Recommended effort:** ${effort}`,
    "",
    "### Detailed instructions",
    "",
    "Write src/phase-01.ts.",
    "",
  ].join("\n");
  return { plan, planMd };
}

function configOf(repoRoot: string, stateRoot: string): ResolvedConfig {
  return {
    protection: { configPath: "phax.json", global: null, beforeGate: [], profiles: {} },
    raw: {
      version: 1,
      name: NAMESPACE,
      state: { root: stateRoot },
      beforeGate: [],
      gateProfiles: {
        standard: {
          protectedPaths: [],
          beforeGate: [],
          steps: [
            {
              command: "node scripts/gate.mjs",
              surface: "local",
              firing: "every-phase",
              output: "log",
            },
          ],
        },
      },
    },
    stateRoot,
    namespace: NAMESPACE,
    repoRoot,
    maxFixAttempts: 1,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low",
    fileReconciliationMode: "report_only",
    records: {
      enabled: false,
      transcript: false,
      destination: { kind: "in-repo" },
      autoPush: false,
    },
    security: {
      profile: "secure",
      filesystem: { allowRead: [], allowWrite: [] },
      network: { profile: "provider-only" },
      mcp: { mode: "disabled", allow: [] },
      agentCommands: [],
    },
    publish: resolvePublishConfig(undefined),
    complianceReview: resolveComplianceReviewConfig(undefined),
    codeReview: resolveCodeReviewConfig(undefined),
    authoring: resolveAuthoringConfig(undefined),
  };
}

// Only the provider under test is enabled, so routing has one place to send the phase.
function providerConfigOf(
  provider: ProviderName,
  codexPath: string,
  vibePath: string,
): ProviderConfig {
  const base = (id: ProviderName) => {
    const entry = DEFAULT_PROVIDER_CONFIG.providers[id];
    if (entry === undefined) throw new Error(`no built-in ${id} entry`);
    return entry;
  };
  return {
    providers: {
      "claude-code": { ...base("claude-code"), enabled: provider === "claude-code" },
      "codex-cli": {
        ...base("codex-cli"),
        enabled: provider === "codex-cli",
        executable: codexPath,
      },
      "mistral-vibe": {
        ...base("mistral-vibe"),
        enabled: provider === "mistral-vibe",
        executable: vibePath,
        families: {
          "mistral-medium": {
            models: [{ id: "mistral-medium-3.5", efforts: ["off", "high"], status: "active" }],
          },
        },
      },
    },
  };
}

/** One provider's handoff turn, as its fake binary recorded it, and the document phax kept. */
interface HandoffTurn {
  /** The handoff turn's argv (the resume after the phase turn). */
  readonly argv: readonly string[];
  /** The prompt the handoff turn was given. */
  readonly prompt: string;
  /** How many sessions the binary ran: the phase turn and the handoff turn. */
  readonly turns: number;
  /** phase-handoff.json's bytes. */
  readonly document: Buffer;
  readonly phaseFolder: string;
}

async function handoffTurnOn(provider: ProviderName): Promise<HandoffTurn> {
  const dir = join(root, provider);
  mkdirSync(dir);
  const { repoRoot, stateRoot } = repoIn(dir);
  const cli = makeFakeProviderCli(dir);
  for (const [name, value] of Object.entries(cli.env)) vi.stubEnv(name, value);
  cli.setScripts([
    { sessionId: SESSION, finalText: "done", writeFile: { path: NOTES, content: NOTES_CONTENT } },
    {
      sessionId: SESSION,
      finalText: "handoff filled",
      writeFile: { path: DRAFT_PATH, content: COVERING_DRAFT },
    },
  ]);
  const vibe = writeFakeVibe(join(dir, "vibe-bin"), {
    stream: vibe3StreamText([vibe3Assistant([vibe3Text("done")])]),
    exportText: vibe3ExportText(VIBE3_EXPORT_SHORT),
    turnWrites: [
      [{ path: NOTES, content: NOTES_CONTENT }],
      [{ path: DRAFT_PATH, content: COVERING_DRAFT }],
    ],
  });

  const [model, effort] =
    provider === "mistral-vibe"
      ? (["claude-sonnet-4-6", "high"] as const)
      : (["claude-sonnet-5-5", "medium"] as const);
  const { plan, planMd } = planOf(model, effort);
  const shortName = Result.getOrThrow(decodeShortName(SHORT));
  const config = configOf(repoRoot, stateRoot);
  const { runPath, runId } = await Effect.runPromise(
    createRunFolder(shortName, planMd, plan, config, RECORDED_RUN).pipe(
      Effect.provide(NodeFileSystemLayer),
    ),
  );
  const providerConfig = providerConfigOf(provider, cli.codexPath, vibe.executable);
  const result = await Effect.runPromise(
    Effect.result(
      executePlan({
        phaxVersion: "0.0.0-test",
        output: processOutput,
        cleared: await clearedPlan({
          plan,
          planMd,
          config,
          namespace: NAMESPACE,
          gateProfileId: "standard",
          routing: { ...DEFAULT_MODEL_ROUTING, providerPriority: [provider] },
          providerConfig,
        }),
        shortName,
        branch: plan.run.branch,
        namespace: NAMESPACE,
        config,
        home: testHome(config.stateRoot),
        runPath,
        runId,
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            storelessNodeBackendLayer(providerConfig),
            NodeFileSystemLayer,
            NodeGitLayer,
            NodeShellLayer,
            NoopSystemTelemetryLayer,
            makeFakeGitHub().layer,
          ),
        ),
      ),
    ),
  );
  if (Result.isFailure(result)) throw result.failure as Error;

  const phaseFolder = join(runPath, "phase-01");
  const document = readFileSync(join(phaseFolder, "phase-handoff.json"));
  if (provider === "mistral-vibe") {
    const turns = vibe.traces();
    const handoff = turns[1];
    if (handoff === undefined) throw new Error("no Vibe handoff turn");
    return {
      argv: handoff.argv,
      prompt: handoff.argv[handoff.argv.indexOf("-p") + 1] ?? "",
      turns: turns.length,
      document,
      phaseFolder,
    };
  }
  const invocations = cli.invocations();
  const handoff = invocations[1];
  const trace = cli.traces()[1];
  if (handoff === undefined || trace === undefined) throw new Error(`no ${provider} handoff turn`);
  return {
    argv: handoff.argv,
    prompt: trace.stdin,
    turns: invocations.length,
    document,
    phaseFolder,
  };
}

describe("the handoff turn on each provider", () => {
  it(
    "hands no answer schema, prompts with the draft, the deviations, the schema and the four commands, and records byte-identical documents",
    { timeout: 120_000 },
    async () => {
      const documents: Buffer[] = [];
      for (const provider of ["claude-code", "codex-cli", "mistral-vibe"] as const) {
        const turn = await handoffTurnOn(provider);

        // The phase turn and the handoff turn, which resumes it: no corrective resume.
        expect(turn.turns, provider).toBe(2);
        expect(
          turn.argv.some((arg) => arg === "--resume" || arg === "resume"),
          provider,
        ).toBe(true);
        // ac-provider: no structured answer is asked of the handoff turn.
        expect(turn.argv, provider).not.toContain("--json-schema");
        expect(turn.argv, provider).not.toContain("--output-schema");
        // ac-prompt
        for (const named of [
          "`.phax-context/handoff.json`",
          "This phase has 2 deviations",
          `- unplanned-created ${NOTES}`,
          `- missing-create ${PLANNED}`,
          "## phase-handoff JSON Schema",
          '"title": "phax phase handoff"',
          "phax handoff justify",
          "phax handoff add",
          "phax handoff check",
          "phax handoff deviations",
        ]) {
          expect(turn.prompt, `${provider}: ${named}`).toContain(named);
        }
        expect(turn.prompt, provider).not.toMatch(/claude|codex|vibe|mistral|openai|anthropic/i);

        expect(recordedHandoffIn(turn.phaseFolder).deviations, provider).toEqual(DEVIATIONS);
        documents.push(turn.document);
      }

      const [first, ...rest] = documents;
      for (const document of rest) expect(document.equals(first ?? Buffer.alloc(0))).toBe(true);
    },
  );
});

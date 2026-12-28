// phax's program for the command runner (src/cli/commandLibrary/): every command, its two exit
// codes, its usage flag and header, the options every command takes, the phase guard, the format of
// its message lines, how the steps that follow from an error are given, and its variable PHAX_HOME
// with the preflight that checks it and the notice that names a moved home.
// main.ts hands every call but `--usage` to the runner over this program. A file under
// src/cli/definitions/ never imports `commander`.
import { Effect, type Layer } from "effect";
import * as Schema from "effect/Schema";
import { isInPhaseWorktree } from "../../app/loadConfig.js";
import {
  checkPhaxHome,
  PHAX_HOME_DEFAULT_NOTE,
  phaxHomeOf,
  type UsableHome,
} from "../../app/phaxHome.js";
import { forCaller } from "../../domain/nextSteps/caller.js";
import { helpLines } from "../../domain/nextSteps/render.js";
import { invalidPhaxHomeMessage, phaxHomeNotice } from "../../domain/phaxHome.js";
import { phaseGuardRefusal } from "../../domain/security/phaseGuard.js";
import type { FileSystem } from "../../ports/fs.js";
import { currentSchemaUrl } from "../../schemas/persisted.js";
import { PhaxHomeVariables } from "../../schemas/phaxHome.js";
import { PHAX_RELEASE } from "../../schemas/release.js";
import { makePhaxHomeFileSystemLayer } from "../commands/runLayers.js";
import {
  defineGroup,
  defineProgram,
  PreflightRefused,
  reject,
  strip,
  type GuardedCall,
  type GuardRefusal,
} from "../commandLibrary/contract/index.js";
import { agentGroup } from "./agent.js";
import { architectureCommand } from "./architecture.js";
import { artifactGroup } from "./artifact.js";
import { briefCommand } from "./brief.js";
import { completionsCommand } from "./completions.js";
import { costGroup } from "./cost.js";
import { findingGroup } from "./finding.js";
import { handoffGroup } from "./handoff.js";
import { lsCommand } from "./ls.js";
import { pathCommand } from "./path.js";
import { plansEstimateCommand } from "./plansEstimate.js";
import { plansLintCommand } from "./plansLint.js";
import { plansOverlapCommand } from "./plansOverlap.js";
import { plansOverviewCommand } from "./plansOverview.js";
import { plansStatusCommand } from "./plansStatus.js";
import { recordsGroup } from "./records.js";
import { reportCommand } from "./report.js";
import { schemaGroup } from "./schema.js";
import { securityGroup } from "./security.js";
import { sessionInfoCommand } from "./sessionInfo.js";
import { skillsGroup } from "./skills.js";
import { validateCommand } from "./validate.js";
import { archiveCommand } from "./archive.js";
import { initCommand } from "./init.js";
import { publishPrCommand } from "./publishPr.js";
import { pruneCommand } from "./prune.js";
import { resetPhaseCommand } from "./resetPhase.js";
import { resumeRunCommand } from "./resume.js";
import { runCommand } from "./run.js";
import { makeDoCommand } from "./do.js";
import { reviewCodeCommand, reviewComplianceCommand, reviewHandoffCommand } from "./review.js";
import { adjustPlanCommand } from "./adjustPlan.js";
import { enterCommand, enterPhaseCommand, openCommand, shellCommand } from "./sessions.js";
import { unlockCommand } from "./unlock.js";

/** The options every phax command takes, wherever they stand in the call, with today's help. */
const phaxProgramOptions = reject(
  Schema.Struct({
    verbose: Schema.optionalKey(
      Schema.Boolean.annotate({
        description: "Print human-readable progress and system events",
      }),
    ),
    trace: Schema.optionalKey(
      Schema.Boolean.annotate({
        description: "Write structured JSONL trace events to the run folder",
      }),
    ),
  }),
);

/** One short label per exit code, as the README's exit-code table names them: a command's help
 *  lists the codes it declares with these. The docs keep the two in step. */
const PHAX_EXIT_LABELS: Readonly<Record<number, string>> = {
  0: "success",
  1: "generic failure",
  2: "plan or config validation",
  3: "unsafe git state",
  4: "gate failure",
  5: "agent invocation error",
  6: "archive blocked by a dirty worktree",
  7: "lock conflict",
  8: "rate or usage limit hit (resumable)",
  9: "phase produced no changes (resumable)",
  10: "registry corruption",
  11: "security or preflight refusal",
  12: "artifact lifecycle refusal",
  13: "awaiting review (resumable)",
  14: "provider unreachable (resumable)",
  15: "confirmation required",
  64: "refused call",
  70: "defect",
  130: "interrupted",
};

/** The licence the usage spec declares: package.json's, which a test keeps it equal to. */
export const PHAX_LICENSE = "Apache-2.0";

/** What a refusal of PHAX_HOME says was expected, at the decode and in the preflight. */
const PHAX_HOME_EXPECTED = "an absolute path to a directory";

/** The program's variables: PHAX_HOME, decoded once by the runner for every command but
 *  `completions`. An empty or relative value is refused at the decode with exit 2 (config
 *  validation) and the home's sentence. A test's program declares the same ones by reading
 *  `phaxProgram.env`. */
const phaxProgramEnv = {
  source: strip(PhaxHomeVariables),
  variables: { PHAX_HOME: { prop: "home", defaultNote: PHAX_HOME_DEFAULT_NOTE } },
  refusal: (_variable: string, value: string | undefined) => ({
    text: invalidPhaxHomeMessage(value ?? ""),
    exit: 2,
    expected: PHAX_HOME_EXPECTED,
  }),
};

/** The commands that decode no program variable and run no preflight: a shell sourcing
 *  completions starts cleanly whatever PHAX_HOME holds. */
const PHAX_ENV_FREE: ReadonlyArray<ReadonlyArray<string>> = [["completions"]];

/** The phase guard: inside a phase worktree, a command that acts on phax state or an artifact's
 *  lifecycle is refused with exit 1 before anything is decoded. */
function phaseGuard(call: GuardedCall): GuardRefusal | undefined {
  if (!isInPhaseWorktree(process.cwd())) return undefined;
  const refusal = phaseGuardRefusal(call.words.join(" "), call.options);
  return refusal === undefined
    ? undefined
    : { text: refusal, exit: 1, expected: "a command allowed inside a phase worktree" };
}

/** phax's program. `fileSystemLayer` is the filesystem the preflight checks the home through; a
 *  test injects one, the binary uses the identity Node layer. */
export function makePhaxProgram(deps: { readonly fileSystemLayer?: Layer.Layer<FileSystem> } = {}) {
  const fileSystemLayer = deps.fileSystemLayer ?? makePhaxHomeFileSystemLayer();
  return defineProgram({
    name: "phax",
    version: PHAX_RELEASE,
    // Literal, not imported from site/: the binary must never import `site/`. The
    // repository test compares this against AGENT_PITCH in site/build/positioning.ts.
    summary:
      "phax is verified delegation for AI coding agents: delegate a change to another coding agent and get results you can verify.",
    license: PHAX_LICENSE,
    versionAlias: "V",
    helpCommand: true,
    guard: phaseGuard,
    env: phaxProgramEnv,
    envFree: PHAX_ENV_FREE,
    // A PHAX_HOME that names an existing non-directory is refused once the command's input is
    // decoded, with the same sentence and exit as the decode's refusal. It succeeds with the home it
    // checked, the UsableHome every command's run reads as its `preflight`. The call is typed by
    // hand so that the program's preflight value is inferred from what it answers.
    preflight: (call: {
      readonly env: (typeof PhaxHomeVariables)["Type"];
    }): Effect.Effect<UsableHome, PreflightRefused> =>
      checkPhaxHome(phaxHomeOf(call.env)).pipe(
        Effect.provide(fileSystemLayer),
        Effect.mapError(
          (error) =>
            new PreflightRefused({
              source: "env",
              path: ["PHAX_HOME"],
              expected: PHAX_HOME_EXPECTED,
              text: error.message,
              exit: 2,
            }),
        ),
      ),
    // The moved home, once on stderr, once the preflight holds.
    notice: (call) => phaxHomeNotice(phaxHomeOf(call.env)),
    exits: { refused: 64, defect: 70 },
    exitLabels: PHAX_EXIT_LABELS,
    usage: {
      flag: "usage",
      format: "usage-format",
      jsonSchema: "program",
      help: "Print the phax.usage.kdl CLI spec and exit",
      formatHelp:
        "Print --usage as kdl, which needs nothing else, or as json, which needs the usage CLI",
      formatDefault: "kdl",
      minUsageVersion: "1.0.0",
      // main.ts answers `--usage` anywhere in the call, ahead of the runner.
      global: true,
    },
    options: phaxProgramOptions,
    // Written after each refusal, as phax always has.
    refusalHint: "Run `phax --help` for usage.",
    // The `$schema` of every message line under `--json`.
    messageFormat: currentSchemaUrl("message-line"),
    // Inside a phase worktree, a step the guard refuses there names the main checkout instead.
    nextFor: (steps) => forCaller(steps, isInPhaseWorktree(process.cwd())),
    renderNext: helpLines,
    // In today's root order, which root help and the usage spec keep.
    commands: [
      validateCommand,
      unlockCommand,
      enterCommand,
      enterPhaseCommand,
      sessionInfoCommand,
      shellCommand,
      pathCommand,
      openCommand,
      lsCommand,
      archiveCommand,
      pruneCommand,
      costGroup,
      runCommand,
      makeDoCommand(),
      reviewHandoffCommand,
      publishPrCommand,
      reviewComplianceCommand,
      reviewCodeCommand,
      findingGroup,
      adjustPlanCommand,
      briefCommand,
      architectureCommand,
      handoffGroup,
      initCommand,
      reportCommand,
      completionsCommand,
      resumeRunCommand,
      resetPhaseCommand,
      agentGroup,
      securityGroup,
      skillsGroup,
      schemaGroup,
      artifactGroup,
      defineGroup({
        name: "plans",
        summary:
          "Lint, estimate and lay out a plan, and report plan staleness and cross-plan overlap",
        help: "phax plans groups the commands that report on plans. lint reports the mechanical defects of a single plan, and overview lays a plan out phase by phase, with its planned files by architecture part, its test lines and the coverage of its source spec's criteria. estimate gives a plan's API-list cost and its fit in the subscription windows, status reports the staleness of Approved plans against their recorded approval, and overlap reports the file overlap between plans.",
        examples: [
          "phax plans lint docs/plans/2609101200-foo-plan.md",
          "phax plans overview docs/plans/2609101200-foo-plan.md",
          "phax plans status",
          "phax plans overlap docs/plans/2609101031-a-plan.md docs/plans/2609101032-b-plan.md",
        ],
        commands: [
          plansStatusCommand,
          plansOverlapCommand,
          plansLintCommand,
          plansOverviewCommand,
          plansEstimateCommand,
        ],
      }),
      recordsGroup,
    ],
  });
}

export const phaxProgram = makePhaxProgram();

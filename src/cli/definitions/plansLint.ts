// `phax plans lint <plan>` as the runner reads it: the plan-lint document, today's report as its
// text, and verdict 1 when a finding is an error. Its run reads the filesystem and the shell
// only, no Backend, so the lint cannot reach a model.
import { configErrorSteps, configProblemText } from "../commands/reportConfigError.js";
import { Effect, Layer } from "effect";
import * as Schema from "effect/Schema";
import { lintPlanWithState } from "../../app/lintPlanWithState.js";
import {
  lintedApprovedPlanSteps,
  lintedDraftPlanSteps,
  lintStatesOf,
  refusedHandPlanSteps,
  refusedHeadlessPlanSteps,
  refusedSettledPlanSteps,
} from "../../domain/nextSteps/planSteps.js";
import { textWithSteps } from "../../domain/nextSteps/render.js";
import { hasLintErrors } from "../../domain/plan/lint.js";
import { renderLintReport } from "../../domain/plan/lintRender.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { NodeShellLayer } from "../../infra/shell.js";
import { withSchemaUrl } from "../../schemas/persisted.js";
import { PlanLintFileSchema } from "../../schemas/planLint.js";
import { noSteps, reject, withSteps } from "../commandLibrary/contract/index.js";
import { makeRepoRootedFileSystemLayer } from "../commands/runLayers.js";
import {
  configured,
  exposeMessage,
  MessageFields,
  usableHomeOf,
  publishedFormat,
  repoPaths,
  defineHomeCommand,
} from "./shared.js";

/** The plan argument of `plans lint` and `plans overview`, named `plan`. */
export const PlanArgs = reject(
  Schema.Tuple([
    Schema.String.annotate({ identifier: "plan", description: "Path to the plan.md" }),
  ]),
);

/** The states a lint finds a plan in, each with the function that builds its steps. */
const plansLintAnswers = withSteps([
  ["clean/draft", lintedDraftPlanSteps],
  ["clean/approved", lintedApprovedPlanSteps],
  ["errors/headless", refusedHeadlessPlanSteps],
  ["errors/headless-settled", refusedSettledPlanSteps],
  ["errors/hand-authored", refusedHandPlanSteps],
]);

export const plansLintCommand = defineHomeCommand({
  name: "lint",
  summary: "Report a plan's mechanical defects without running it",
  help: "phax plans lint reports every mechanical defect of a plan.md that phax can establish before a run. Each defect is a finding with a severity of error or warning, a check and the phase it concerns.\n\nphax itself changes nothing. When a plan auditor is registered, phax spawns it once, capped at 30s, with a plan-audit-request on stdin, and reads its answer only as a plan-audit-report. An answer that is not a plan-audit-report becomes a single warning.",
  topics: [
    {
      name: "checks",
      text: "Nine checks run: structure — every field the deterministic extraction requires, reported in full rather than stopping at the first, a missing or doubled ## Gate profile section included; files — the planned create/edit lists walked in phase order against the working tree, so an edit of a file no earlier phase creates, a create of a file that already exists or was already created, and a phase that both creates and edits a path are errors (a path listed both to create and as optional is a warning; optional files are never checked against the working tree); commands — the plan's required commands against security.agentCommands and the steps of the gate profile the plan declares; gate-profile — a declared gate profile that phax.json (with its workspace layer) does not define is an error naming every defined profile, and the commands comparison is then skipped; models — each phase's model and effort against the routing catalog, with alternatives when one is refused, each assignment bound of phax.json against the catalog, and each phase against the first bound that matches a file it plans to touch (or the policy default when none does): a departure without an **Assignment reason:** line is an error against a bound and a warning against the default, and a **Model reason:** line is an error (the label is now **Assignment reason:**); when a bound names an architecture part, the architecture provider runs once to resolve it; interactive and acceptance — a malformed **Mode:** or **Acceptance phase:** line is an error; so are the interactive-phase rules: an interactive phase that is the first or the last phase, one that directly follows another interactive phase, and one that plans a file to create or edit (its optional files name what the person may touch); and so are the acceptance-phase rules: an **Acceptance phase:** line without **Acceptance test files:** (or the reverse), a passing phase that is not later in the plan or does not exist, a phase that is both an acceptance phase and a passing phase or passes more than one acceptance phase, an acceptance test file listed more than once on the **Acceptance test files:** line, an acceptance test file that is not a planned file of the acceptance phase or that a phase in between plans, an interactive phase in a role (one between the pair is allowed), and an acceptance phase when no acceptance provider is configured (the provider is never spawned by lint); tests — a test line off the format is an error, one per phase naming its first departing line, and the other checks run on the plan without the departing lines; so are an acceptance-loop line on a phase that is not an acceptance phase, an acceptance phase with no acceptance-loop line (a phase with no test line at all included), and a criterion id the source spec's sidecar lacks; a criterion no line names is a warning, and so is a source spec whose criterion ids cannot be read (no sidecar, not found, a sidecar that does not read, or a source-spec that is not a spec path under docs/specs/, which is never read), in which case no criterion id is checked. The source spec's JSON sidecar is read in any shape, from docs/specs/archive/ when the spec has moved there; a plan with no source spec checks no criterion, and a loose plan.md whose frontmatter does not decode gets one warning naming the problem and checks no criterion. A phase with nothing to test is not flagged; advisory — when phax.json registers a planAuditor, phax writes a plan-audit-request to that command's stdin, which holds its $schema and the plan projection, that is the ordered phases, each with its planned create/edit files, and nothing else. phax reads the answer only as a plan-audit-report that carries $schema, and reports every finding in it as a warning naming the phases it concerns. An answer without $schema, of another format, newer than this phax or older than the format's current stamp is a single warning that names the URL phax reads. A failing auditor is also a single warning, and so is one that outruns the 30s cap phax spawns it under. With no auditor, or a plan the parser cannot read, there are no advisory findings. Advisory findings never affect the exit code.\n\nThe files check also warns about a path that a run would protect. For each path that a phase plans to create, edit or optionally edit, phax applies the rule that a run applies, over the protectedPaths of phax.json, those of the plan's gate profile, and the files that a before-gate step writes or runs from. The loaded phax.json is protected too, but only when phax.json declares some protection, as it is at run time. A path that matches gets a warning that names the path, the glob that protects it and where phax.json declares the glob, because the phase fails its gate unless the change is made on the base branch first.\n\nThe commands check also warns about a command in a phase's instructions. phax reads the inline code under each phase's Detailed instructions. A span of two or more words counts as a command when its first word is a program phax knows: the first word of a Required command, of security.agentCommands or of a gate profile step, or a common program such as git, pnpm, node or rm. Examples are `git rm -r` and `pnpm exec tsx scripts/a.ts`. A span that starts with phax never counts, and a program in neither list is not reported. Fenced code and the other sections are not read. When none of the Required commands, security.agentCommands and the steps of the gate profile allows the command, the check warns, because the agent would be refused that command during the run. An entry of several words, such as `pnpm exec tsx`, allows every command that starts with those words.\n\nBoth of these are warnings, so neither changes the exit code, and the lint grants no command and changes no protection. A warning is a prompt to add the command to the plan's Required commands and to security.agentCommands, or to make the protected change on the base branch before the run.",
    },
    {
      name: "artifact-validation",
      text: "A plan under docs/plans/ is first validated like any artifact (a name off <YYMMDDHHMM>-<slug>-plan.md, an invalid frontmatter block or a status/location disagreement refuses with exit code 12), and a slug that differs from its source spec's slug is a structure error; a loose plan.md outside docs/plans/ is exempt from both.",
    },
    {
      name: "exit-codes",
      text: "The file-plan ground is the working tree as it is now, not any commit; in a project that declares a code link, the files check walks planned paths against the code root's working tree, and a failing link refuses the lint with exit 2. Read-only and model-free: it never writes, never reads the extraction cache and never falls back to the extraction model, so a plan the deterministic parser cannot read reports its structural errors and stops. Exits 1 when at least one finding is an error, 0 otherwise (warnings alone do not fail). An invalid config, a malformed bound or a user overlay that carries assignments included, exits 2.",
    },
  ],
  examples: [
    "phax plans lint docs/plans/2609101200-foo-plan.md",
    "phax plans lint docs/plans/2609101200-foo-plan.md --json",
  ],
  input: { args: PlanArgs },
  output: reject(PlanLintFileSchema.annotate(publishedFormat("plan-lint"))),
  answers: plansLintAnswers,
  run: ({ input, nextFor, preflight }) =>
    Effect.gen(function* () {
      const home = yield* usableHomeOf(preflight, "plans lint");
      const config = yield* configured(home);
      const [plan] = input.args;
      const { absolute, repoRelPath } = repoPaths(plan, config.repoRoot);
      const { report, linted } = yield* lintPlanWithState({
        planMdPath: absolute,
        reportPath: plan,
        repoRelPath,
        config,
        home,
      }).pipe(
        Effect.provide(
          Layer.mergeAll(makeRepoRootedFileSystemLayer(config), NodeShellLayer, makeNodeGitLayer()),
        ),
      );
      const states = lintStatesOf({
        path: plan,
        ...linted,
        errors: hasLintErrors(report.findings),
      });
      return withSchemaUrl("plan-lint", {
        ...report,
        next: plansLintAnswers.steps(states, nextFor),
      });
    }).pipe(Effect.mapError(exposeMessage)),
  // An invalid config exits 2, as everywhere: exit 1 means the plan has an error.
  exits: { ConfigValidationError: 2, FsError: 1, GitError: 1, ArtifactValidationError: 12 },
  errors: {
    ConfigValidationError: MessageFields,
    FsError: MessageFields,
    GitError: MessageFields,
    ArtifactValidationError: MessageFields,
  },
  next: {
    ConfigValidationError: configErrorSteps,
    FsError: noSteps,
    GitError: noSteps,
    ArtifactValidationError: noSteps,
  },
  texts: {
    ConfigValidationError: configProblemText,
    FsError: (error) => error.message,
    GitError: (error) => error.message,
    ArtifactValidationError: (error) => error.message,
  },
  verdicts: { 1: (report) => hasLintErrors(report.findings) },
  render: (report) => textWithSteps(renderLintReport(report), report.next),
});

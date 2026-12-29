// `phax plans overview <plan>` as the runner reads it: the plan-overview document, today's
// overview as its text, and the architecture provider's failure as a note. Its run reads the
// filesystem and the shell only, no Backend, so the overview cannot reach a model.
import { configErrorSteps, configProblemText } from "../commands/reportConfigError.js";
import { Effect, Layer } from "effect";
import * as Schema from "effect/Schema";
import { planOverview } from "../../app/planOverview.js";
import { classifyArtifactPath } from "../../domain/artifact/document.js";
import { parsePlanStatus } from "../../domain/artifact/status.js";
import { planLintStep, staledPlanSteps } from "../../domain/nextSteps/artifactSteps.js";
import {
  overviewStatesOf,
  readApprovedPlanSteps,
  readDraftPlanSteps,
  readOtherPlanSteps,
} from "../../domain/nextSteps/planSteps.js";
import { textWithSteps } from "../../domain/nextSteps/render.js";
import { renderOverview } from "../../domain/plan/overviewRender.js";
import { NodeShellLayer } from "../../infra/shell.js";
import { withSchemaUrl } from "../../schemas/persisted.js";
import { PlanOverviewFileSchema } from "../../schemas/planOverview.js";
import { reject, withSteps } from "../commandLibrary/contract/index.js";
import { makeRepoRootedFileSystemLayer } from "../commands/runLayers.js";
import { PlanArgs } from "./plansLint.js";
import { overviewFailed, overviewText } from "./setupErrors.js";
import {
  configured,
  exposeMessage,
  MessageFields,
  usableHomeOf,
  publishedFormat,
  repoPaths,
  defineHomeCommand,
} from "./shared.js";

/** The states an overview finds a plan in, each with the function that builds its steps. */
const plansOverviewAnswers = withSteps([
  ["draft", readDraftPlanSteps],
  ["approved", readApprovedPlanSteps],
  ["stale", staledPlanSteps],
  ["other", readOtherPlanSteps],
]);

export const plansOverviewCommand = defineHomeCommand({
  name: "overview",
  summary: "Lay a plan out phase by phase, with its planned files by part and its test lines",
  help: "phax plans overview lays a plan out before it runs. For each phase in plan order, it shows the model, effort and mode, and the acceptance role, which is an acceptance phase, the phase that passes one, or none. It then shows the planned files to create and edit, grouped by architecture part, and the test lines. After the phases comes the coverage of the source spec's acceptance criteria. Each criterion comes with the phases and loops whose test lines name it, as `phase-02 in-phase ×2` when two lines of one phase and loop name it, and then come the criteria that no line names. The overview ends with the next steps, if any. Cost is not shown, because `phax plans estimate` keeps it.\n\nThe plan is read by the deterministic parser that `phax plans lint` uses, so no model reads it and no model session starts. The command runs in any plan status. It reads the plan and the source spec's JSON sidecar, from docs/specs/archive/ when the spec has moved there, and writes nothing. A plan under docs/plans/ is first validated like any artifact.\n\nThe command changes nothing of its own, but it spawns the architecture provider once when one is configured.",
  topics: [
    {
      name: "parts",
      text: "Parts: when phax.json registers an architecture provider, it runs once with the plan's planned files to create and edit (the whole repository when there are none). Each file is shown under every part whose globs match it, in the report's order, and the files no part holds are shown under (no part). Without a provider the planned files are shown as they are, and the header says so. A provider that fails or is refused is not an error: the overview degrades to the planned files, prints one line on stderr, `Warning: architecture provider failed: <message>`, and exits 0.",
    },
    {
      name: "coverage",
      text: "Coverage: a plan without a source spec prints no criterion coverage. A source spec with no JSON sidecar, one that is not found, a sidecar that does not read, or a source-spec that is not a spec path under docs/specs/ (never read) prints the one line `phax plans lint` reports for it, and no coverage. A loose plan.md whose frontmatter does not decode says so in its header and in that one line, and reads no source spec.",
    },
    {
      name: "errors",
      text: "A plan the deterministic parser cannot read, including one with a test line off the format, prints one line on stderr naming the plan and `phax plans lint <plan>`, and exits 1: lint says what is wrong. A plan that fails artifact validation prints the plan and that validation error on one line and exits 1; a plan file that cannot be read prints the read failure and exits 1.",
    },
    {
      name: "json",
      text: "--json prints the overview as one versioned plan-overview document on stdout, its $schema first; a warning reaches stderr as a note line. It carries the same content as the text: frontmatter.kind is decoded (with status), none or undecodable (with problem); architecture.kind is parts, none or failed; each phase has its acceptanceRole (acceptance with passedBy, passing with acceptancePhase, or none), its placement (a list of { part, files } ending with the { part: null } entry of the unplaced files) and its testLines; coverage.kind is criteria (one entry per naming line), no-source-spec, frontmatter-undecodable or no-criterion-ids (with a reason).",
    },
    {
      name: "exit-codes",
      text: "Exit codes: 0 for an overview, a degraded architecture included; 1 for a plan that cannot be read, does not parse or fails artifact validation; 2 for an invalid phax.json.",
    },
  ],
  examples: [
    "phax plans overview docs/plans/2609101200-foo-plan.md",
    "phax plans overview docs/plans/2609101200-foo-plan.md --json",
  ],
  input: { args: PlanArgs },
  output: reject(PlanOverviewFileSchema.annotate(publishedFormat("plan-overview"))),
  answers: plansOverviewAnswers,
  run: ({ input, nextFor, preflight }) =>
    Effect.gen(function* () {
      const config = yield* configured(yield* usableHomeOf(preflight, "plans overview"));
      const [plan] = input.args;
      const { absolute, repoRelPath } = repoPaths(plan, config.repoRoot);
      const overview = yield* planOverview({
        planMdPath: absolute,
        reportPath: plan,
        repoRelPath,
        config,
      }).pipe(
        Effect.mapError(overviewFailed),
        Effect.provide(Layer.mergeAll(makeRepoRootedFileSystemLayer(config), NodeShellLayer)),
      );
      const { frontmatter } = overview;
      const states = overviewStatesOf({
        path: plan,
        status: frontmatter.kind === "decoded" ? parsePlanStatus(frontmatter.status) : null,
        tracked: classifyArtifactPath(repoRelPath) !== null,
      });
      return withSchemaUrl("plan-overview", {
        ...overview,
        next: plansOverviewAnswers.steps(states, nextFor),
      });
    }).pipe(Effect.mapError(exposeMessage)),
  // An invalid config exits 2, as everywhere: exit 1 means the plan could not be shown.
  exits: { ConfigValidationError: 2, PlanOverviewFailedError: 1 },
  errors: {
    ConfigValidationError: MessageFields,
    PlanOverviewFailedError: Schema.Struct({
      kind: Schema.Literals(["unreadable", "unparsable", "invalid-artifact"]),
      line: Schema.String,
    }),
  },
  next: {
    ConfigValidationError: configErrorSteps,
    // Only a plan that does not parse has something for lint to say.
    PlanOverviewFailedError: (error, { args }) =>
      error.kind === "unparsable" ? [planLintStep(args[0], "Read every finding of the plan.")] : [],
  },
  texts: {
    ConfigValidationError: configProblemText,
    PlanOverviewFailedError: overviewText,
  },
  render: (overview) => textWithSteps(renderOverview(overview), overview.next),
  notes: (overview) =>
    overview.architecture.kind === "failed"
      ? `Warning: architecture provider failed: ${overview.architecture.message}`
      : "",
});

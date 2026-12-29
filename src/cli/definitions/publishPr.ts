// `phax publish-pr <short-name>` as the runner reads it: push the final branch of a review_open run
// and create (or reuse) its pull request. The answer names the run and the pull request's URL, null
// when the branch was pushed without opening one, and the steps that follow. It reports no written file: publication.json is
// phax's own state. Its failures are declared errors with exit 1, the `Target:` line of another
// project's run first on stdout, as it was printed before the publication began.
import { Effect, Result, Layer } from "effect";
import * as Schema from "effect/Schema";
import { publishRun } from "../../app/publishRun.js";
import { readOpenFindings } from "../../app/reviewWaits.js";
import { recordsClonePath } from "../../app/recordsSync.js";
import {
  publishAgainStep,
  publishedSettledSteps,
  publishedWithOpenFindingsSteps,
} from "../../domain/nextSteps/findingSteps.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { stepRef } from "../../domain/nextSteps/runRef.js";
import { runKey } from "../../domain/runRef.js";
import { NodeGitLayer } from "../../infra/git.js";
import { NodeGitHubLayer } from "../../infra/github.js";
import type { Git } from "../../ports/git.js";
import type { GitHub } from "../../ports/github.js";
import { NoopSystemTelemetryLayer } from "../../ports/systemTelemetry.js";
import { NextStep } from "../../schemas/nextStep.js";
import { reject, withSteps } from "../commandLibrary/contract/index.js";
import { makeRepoRootedFileSystemLayer } from "../commands/runLayers.js";
import { readPackageVersion } from "../commands/usage.js";
import {
  notOpenSentence,
  ReviewNotOpenError,
  reviewBaseErrors,
  reviewBaseExits,
  reviewBaseNext,
  reviewBaseTexts,
  reviewConfigured,
  reviewResolved,
} from "./review.js";
import { reviewFailed } from "./reviewErrors.js";
import { outputPortOf } from "./runOutcome.js";
import { exposeMessage, usableHomeOf, ShortNameArg, defineHomeCommand } from "./shared.js";

/** Layers a test swaps for fakes; each defaults to the real adapter. */
export interface PublishPrDeps {
  readonly gitLayer?: Layer.Layer<Git>;
  readonly githubLayer?: Layer.Layer<GitHub>;
}

const PublishPrOutput = Schema.Struct({
  qualifiedName: Schema.String,
  crossProject: Schema.Boolean,
  pullRequest: Schema.NullOr(Schema.String),
  next: Schema.Array(NextStep),
});

/** The states a publication ends in, each with the function that builds its steps. */
const publishPrAnswers = withSteps([
  ["findings-open", publishedWithOpenFindingsSteps],
  ["no-open-finding", publishedSettledSteps],
]);

const PUBLISH_PR_HELP =
  "phax publish-pr pushes the final worktree branch to the GitHub remote and creates a pull request, or reuses an existing pull request for the same branch. It needs a GitHub remote and an authenticated gh CLI.\n\nIt runs git push to the remote, and calls the GitHub API to create or update the pull request.";

export function makePublishPrCommand(deps: PublishPrDeps = {}) {
  return defineHomeCommand({
    name: "publish-pr",
    summary: "Push the final branch of a review_open run and create or reuse its GitHub PR",
    help: PUBLISH_PR_HELP,
    examples: ["phax publish-pr usage-cli"],
    input: { args: reject(Schema.Tuple([ShortNameArg])) },
    output: reject(PublishPrOutput),
    answers: publishPrAnswers,
    run: ({ input, program, say, progress, preflight, nextFor }) =>
      Effect.gen(function* () {
        const home = yield* usableHomeOf(preflight, "publish-pr");
        const config = yield* reviewConfigured(home);
        const { namespace, shortName, info, crossProject } = yield* reviewResolved(
          input.args[0],
          config,
          config.stateRoot,
        );
        const qualifiedName = runKey(namespace, shortName);
        if (info.runState !== "review_open") {
          return yield* Effect.fail(
            new ReviewNotOpenError({
              message: notOpenSentence(qualifiedName, "publish-pr", info),
              qualifiedName,
              crossProject,
            }),
          );
        }
        const target = { qualifiedName, crossProject };
        const verbose = program["verbose"];
        const published = yield* Effect.result(
          publishRun(info, config.publish, {
            repoRoot: config.repoRoot,
            config,
            home,
            phaxVersion: readPackageVersion(),
            output: outputPortOf({ say, progress }),
            records: config.records,
            ...(config.records.destination.kind === "repo"
              ? { recordsClonePath: recordsClonePath(config.stateRoot, namespace) }
              : {}),
            ...(typeof verbose === "boolean" ? { verbose } : {}),
          }).pipe(
            Effect.provide(
              Layer.mergeAll(
                makeRepoRootedFileSystemLayer(config),
                deps.gitLayer ?? NodeGitLayer,
                deps.githubLayer ?? NodeGitHubLayer,
                NoopSystemTelemetryLayer,
              ),
            ),
          ),
        );
        if (Result.isFailure(published)) {
          return yield* Effect.fail(
            reviewFailed(
              target,
              `the publication failed with an unexpected error: ${published.failure.message}`,
            ),
          );
        }
        const publication = published.success;
        // A publication.json stamped by a newer phax: the bridge's message alone, nothing written.
        if (publication.kind === "refused") {
          return yield* Effect.fail(
            reviewFailed(
              target,
              publication.failureReason ?? "`publication.json` was written by a newer phax",
            ),
          );
        }
        if (publication.kind === "failed") {
          return yield* Effect.fail(
            reviewFailed(
              target,
              `the publication failed: ${publication.failureReason ?? "unknown error"}`,
              publishAgainStep(qualifiedName),
            ),
          );
        }
        // Read after the publication. Findings that cannot be read are a warning, and no step is
        // claimed to follow.
        let unread = false;
        const findings = yield* readOpenFindings(
          { ref: input.args[0], runPath: info.runPath, config, home },
          (text) => {
            unread = true;
            return progress(text);
          },
        ).pipe(
          Effect.provide(
            Layer.mergeAll(makeRepoRootedFileSystemLayer(config), deps.gitLayer ?? NodeGitLayer),
          ),
        );
        const run = stepRef({ shortName, qualifiedName, crossProject });
        const state =
          findings === undefined ? { "no-open-finding": run } : { "findings-open": run };
        return {
          qualifiedName,
          crossProject,
          pullRequest: publication.prUrl ?? null,
          next: publishPrAnswers.steps(unread ? {} : state, nextFor),
        };
      }).pipe(Effect.mapError(exposeMessage)),
    exits: reviewBaseExits,
    errors: reviewBaseErrors,
    texts: reviewBaseTexts,
    next: reviewBaseNext,
    render: (value) =>
      [
        ...(value.crossProject ? [`Target: ${value.qualifiedName}`] : []),
        value.pullRequest === null
          ? `Run "${value.qualifiedName}" published (branch pushed, no PR created).`
          : `Pull request: ${value.pullRequest}`,
        ...(value.next.length === 0 ? [] : [stepList(value.next)]),
      ].join("\n"),
  });
}

/** The command as the program declares it: real adapters. */
export const publishPrCommand = makePublishPrCommand();

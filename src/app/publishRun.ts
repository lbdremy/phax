import { Effect, Result } from "effect";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { UsableHome } from "./phaxHome.js";
import type { RunReviewInfo } from "../domain/runReviewInfo.js";
import { runKey } from "../domain/runRef.js";
import { isPhaseTerminal } from "../domain/state.js";
import { COMPLIANCE_REVIEW_JSON_FILENAME } from "../domain/review/compliancePrompt.js";
import type { ResolvedConfig, ResolvedPublishConfig } from "../schemas/phaxConfig.js";
import type { ResolvedRecordsConfig } from "../schemas/recordsConfig.js";
import {
  readAgentBindingFile,
  readComplianceReviewFile,
  readPublicationFile,
  readRunStatusFile,
  runStatusView,
  withSchemaUrl,
} from "../schemas/persisted.js";
import { adoptablePullRequest } from "../domain/publish/adoption.js";
import { selectPrTitle } from "../domain/publish/title.js";
import { buildShortPrBody, type ShortPrBodyInput } from "../domain/publish/prBody.js";
import type { PrFindings } from "../domain/publish/prFindings.js";
import {
  groupAgents,
  locateAtHead,
  permalink,
  type PrAgentGroup,
  type PrPlanRef,
  type PrSpecRef,
} from "../domain/publish/prFooter.js";
import { archivePathFor, classifyArtifactPath } from "../domain/artifact/document.js";
import { readSourceSpec } from "../domain/artifact/lineage.js";
import type { PublicationRecord, PrStatus, PushStatus } from "../domain/publish/types.js";
import { encodePublicationFile } from "../schemas/publication.js";
import type { RunId } from "../domain/branded.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import { Git, type GitError } from "../ports/git.js";
import { GitHub, type GitHubError } from "../ports/github.js";
import type { OutputPort } from "../ports/output.js";
import { SystemTelemetry } from "../ports/systemTelemetry.js";
import { describeRecordsPushFailure } from "./recordsBranch.js";
import { pushRecordsBranch } from "./recordsSync.js";
import {
  makeAdapterCallStartedTelemetryEvent,
  makeAdapterCallSucceededTelemetryEvent,
  makeAdapterCallFailedTelemetryEvent,
  makeStepStartedTelemetryEvent,
  makeStepCompletedTelemetryEvent,
  makeArtifactGeneratedTelemetryEvent,
} from "../domain/telemetry/events.js";
import { resolvePlanLink } from "./planLink.js";
import { reviewHasResult } from "./reviewResult.js";
import { newerRunFileMessage } from "./newerRunFile.js";
import { writeFinalReport } from "./finalReport.js";
import { aggregateVerifiedSurfaces } from "./gateAttribution.js";
import { listRunFindings } from "./findingList.js";
import { loadReviewedPhases, loadReviewHandoffInputs } from "./loadReviewHandoffInputs.js";

/**
 * `refused`: publication.json was stamped by a newer phax; nothing was written, pushed or opened,
 * and `failureReason` is the bridge's message.
 */
export type PublicationResultKind = "published" | "failed" | "refused";

export interface PublicationResult {
  readonly kind: PublicationResultKind;
  readonly record?: PublicationRecord;
  readonly prUrl?: string;
  readonly failureReason?: string;
}

export interface PublishRunOpts {
  readonly repoRoot: string;
  /** The resolved config, for reading the run's findings. */
  readonly config: ResolvedConfig;
  /** The command's phax home, for reading the findings of another project's run. */
  readonly home: UsableHome;
  readonly verbose?: boolean;
  readonly now?: () => string;
  /** Absent means records are not in play for this call — no push is attempted. */
  readonly records?: ResolvedRecordsConfig | undefined;
  /** The local records clone's path; required only when `records.destination.kind === "repo"`. */
  readonly recordsClonePath?: string | undefined;
  /** The home directory the PR body writes as `~`; defaults to `homedir()`, so tests can pin the rewrite. */
  readonly homeDir?: string;
  /** The phax version the pull request footer names; the CLI reads it from package.json. */
  readonly phaxVersion: string;
  /** Where `--verbose` lines and the refused-records-push warning go: the CLI
   *  hands its own port, so under `--json` they are note lines. */
  readonly output: Pick<OutputPort, "log" | "warn">;
}

const REVIEW_HANDOFF_FILENAME = "review-handoff.md";
const RUN_STATUS_FILENAME = "run-status.json";
const PUBLICATION_FILENAME = "publication.json";
const PR_BODY_FILENAME = "pr-body.md";
const PLAN_COPY_FILENAME = "plan.md";
const AGENT_BINDING_FILENAME = "agent-binding.json";

// The plan path run-status.json records, or null for a loose plan.
function loadRecordedPlanPath(
  runPath: string,
): Effect.Effect<string | null, { readonly message: string }, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const path = join(runPath, RUN_STATUS_FILENAME);
    const raw = yield* fs.readText(path);
    const parsed = yield* Effect.try(() => JSON.parse(raw) as unknown);
    const status = runStatusView(yield* Effect.fromResult(readRunStatusFile(path, parsed)));
    return status.planRepoRelPath ?? null;
  });
}

// What the footer links against: the final phase branch's head commit, the
// paths of its tree and the repository's web URL. Each is null when its
// lookup fails, so a footer lookup never fails a publish. The web URL is also
// null when this publish did not push the branch (`publish.pushBranch: false`):
// the host may not hold that commit, so a permalink to it could be dead.
interface HeadFacts {
  readonly sha: string | null;
  readonly headPaths: ReadonlySet<string> | null;
  readonly webUrl: string | null;
}

function loadHeadFacts(
  info: RunReviewInfo,
  repoRoot: string,
  pushStatus: PushStatus,
): Effect.Effect<HeadFacts, never, Git | GitHub> {
  return Effect.gen(function* () {
    const git = yield* Git;
    const github = yield* GitHub;
    // The full ref name, so a tag named like the branch is never picked.
    const sha = yield* git
      .resolveRef(repoRoot, `refs/heads/${info.finalPhaseBranch}`)
      .pipe(Effect.orElseSucceed(() => null));
    const headPaths =
      sha === null
        ? null
        : yield* git.readTree(repoRoot, sha).pipe(
            Effect.map((entries): ReadonlySet<string> => new Set(entries.map((e) => e.path))),
            Effect.orElseSucceed(() => null),
          );
    const webUrl =
      pushStatus === "pushed"
        ? yield* github.repoWebUrl(repoRoot).pipe(Effect.orElseSucceed(() => null))
        : null;
    return { sha, headPaths, webUrl };
  });
}

// A path located at the head commit, linked when the sha and web URL are known.
function locatedRef(
  path: string,
  head: HeadFacts,
):
  | { readonly kind: "permalink"; readonly path: string; readonly url: string }
  | { readonly kind: "path"; readonly path: string } {
  return head.sha !== null && head.webUrl !== null
    ? { kind: "permalink", path, url: permalink(head.webUrl, head.sha, path) }
    : { kind: "path", path };
}

// The plan where it lives at the head commit. Run completion moves a
// lifecycle plan to archive/ before review opens, so a plan found nowhere
// (or an unreadable head) is named at its archive counterpart.
function planRefAtHead(recorded: string | null, head: HeadFacts): PrPlanRef {
  if (recorded === null) return { kind: "unrecorded" };
  if (classifyArtifactPath(recorded) === null) return { kind: "path", path: recorded };
  const located = head.headPaths === null ? null : locateAtHead(recorded, head.headPaths);
  return located === null
    ? { kind: "path", path: archivePathFor(recorded) }
    : locatedRef(located, head);
}

// The source spec the run's plan.md copy declares, where it lives at the
// head commit; none when the copy is unreadable, declares none, or the spec
// is in neither place.
function loadSpecRef(
  runPath: string,
  head: HeadFacts,
): Effect.Effect<PrSpecRef, never, FileSystem> {
  const none: PrSpecRef = { kind: "none" };
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const md = yield* fs.readText(join(runPath, PLAN_COPY_FILENAME));
    const declared = readSourceSpec(md);
    if (declared === null || declared.kind === "none" || head.headPaths === null) return none;
    const located = locateAtHead(declared.path, head.headPaths);
    return located === null ? none : locatedRef(located, head);
  }).pipe(Effect.orElseSucceed(() => none));
}

// Whether the recorded plan belongs to a linked process repository, so the
// pull request must not name it. Only a path leaving the repository calls the
// resolver. A link that cannot be read fails closed (withheld); a loose answer
// keeps today's behaviour.
function isLinkedPlan(
  repoRoot: string,
  recorded: string | null,
): Effect.Effect<boolean, never, FileSystem | Git> {
  if (recorded === null || !recorded.startsWith("../")) return Effect.succeed(false);
  return resolvePlanLink({ runRepoRoot: repoRoot, planAbsolute: resolve(repoRoot, recorded) }).pipe(
    Effect.map((link) => link.kind === "linked"),
    Effect.orElseSucceed(() => true),
  );
}

// The agent each passed phase ran with, in plan order, grouped. A phase
// without a decodable agent-binding.json (an interactive one) is left out. A
// binding stamped by a newer phax is refused: the failure is the reader's
// message, naming the file and saying to upgrade phax.
function loadAgentGroups(
  runPath: string,
  phaseIds: readonly string[],
): Effect.Effect<Result.Result<PrAgentGroup[], string>, never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const bindings: Array<{ provider: string; model: string; effort: string }> = [];
    for (const phaseId of phaseIds) {
      const file = join(runPath, phaseId, AGENT_BINDING_FILENAME);
      const read = yield* fs.readText(file).pipe(
        Effect.flatMap((raw) => Effect.try(() => JSON.parse(raw) as unknown)),
        Effect.map((parsed) => readAgentBindingFile(file, parsed)),
        Effect.orElseSucceed(() => null),
      );
      if (read === null) continue;
      if (Result.isSuccess(read)) {
        const binding = read.success.value;
        bindings.push({ provider: binding.provider, model: binding.model, effort: binding.effort });
      } else if (read.failure.reason === "newer-release") {
        return Result.fail(read.failure.message);
      }
    }
    return Result.succeed(groupAgents(bindings));
  });
}

// The run's compliance review; an absent or undecodable file reads as not
// reviewed, so a review artifact never fails a publish.
function loadCompliance(
  runPath: string,
): Effect.Effect<ShortPrBodyInput["compliance"], never, FileSystem> {
  const notReviewed: ShortPrBodyInput["compliance"] = { kind: "not-reviewed" };
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const path = join(runPath, COMPLIANCE_REVIEW_JSON_FILENAME);
    if (!(yield* fs.exists(path))) return notReviewed;
    const raw = yield* fs.readText(path);
    const parsed = yield* Effect.try(() => JSON.parse(raw) as unknown);
    // Only the fields every shape carries: the ledgers are not read here.
    const { review } = yield* Effect.fromResult(readComplianceReviewFile(path, parsed));
    return { kind: "reviewed", review } as const;
  }).pipe(Effect.orElseSucceed(() => notReviewed));
}

// The run's findings as `phax finding list` reads them; any failure reads as
// unreadable, so a finding read never fails a publish.
function loadPrFindings(
  info: RunReviewInfo,
  config: ResolvedConfig,
  home: UsableHome,
): Effect.Effect<PrFindings, never, FileSystem | Git> {
  // A run of this project is named by its short name, as the run's folder resolves it; only a
  // run of another project needs its qualified name, which the registry resolves.
  const ref =
    info.namespace === config.namespace ? info.shortName : runKey(info.namespace, info.shortName);
  return listRunFindings({ ref, config, home }).pipe(
    Effect.map(({ document }): PrFindings => ({
      kind: "read",
      records: document.records,
      findings: document.findings,
    })),
    Effect.catch((error: { readonly message: string }) =>
      Effect.succeed<PrFindings>({ kind: "unreadable", reason: error.message }),
    ),
  );
}

function logVerbose(
  output: Pick<OutputPort, "log">,
  verbose: boolean,
  line: string,
): Effect.Effect<void, never, never> {
  if (!verbose) return Effect.void;
  return Effect.sync(() => output.log(line));
}

export function publishRun(
  info: RunReviewInfo,
  publish: ResolvedPublishConfig,
  opts: PublishRunOpts,
): Effect.Effect<PublicationResult, FsError, FileSystem | Git | GitHub | SystemTelemetry> {
  return Effect.gen(function* () {
    const verbose = opts.verbose ?? false;
    const now = opts.now ?? (() => new Date().toISOString());

    const fs = yield* FileSystem;
    const git = yield* Git;
    const github = yield* GitHub;
    const telemetry = yield* SystemTelemetry;

    const runId = info.runId as RunId;

    yield* telemetry.recordEvent(
      makeStepStartedTelemetryEvent({ runId, operationId: info.shortName, step: "publish.run" }),
    );

    // Read first: a publication.json stamped by a newer phax is refused before anything is
    // written, pushed or opened.
    const newer = yield* newerRunFileMessage(
      join(info.runPath, PUBLICATION_FILENAME),
      readPublicationFile,
    );
    if (newer !== null) {
      yield* telemetry.recordEvent(
        makeStepCompletedTelemetryEvent({
          runId,
          operationId: info.shortName,
          step: "publish.run",
          result: "failure",
        }),
      );
      return { kind: "refused", failureReason: newer } satisfies PublicationResult;
    }

    yield* logVerbose(opts.output, verbose, `Publishing branch to ${publish.remote}…`);

    const branchString = info.finalPhaseBranch as unknown as string;

    const writeRecordAndReport = (
      record: PublicationRecord,
    ): Effect.Effect<void, FsError, FileSystem> =>
      Effect.gen(function* () {
        yield* fs.writeAtomic(
          join(info.runPath, PUBLICATION_FILENAME),
          JSON.stringify(encodePublicationFile(withSchemaUrl("publication", record)), null, 2) +
            "\n",
        );
        yield* writeFinalReport(info, record);
        yield* telemetry.recordEvent(
          makeArtifactGeneratedTelemetryEvent({
            runId,
            operationId: info.shortName,
            artifact: "publication.json",
            path: join(info.runPath, PUBLICATION_FILENAME),
          }),
        );
      });

    const baseRecord = {
      enabled: true,
      provider: publish.provider,
      remote: publish.remote,
      branch: branchString,
      createdAt: now(),
    } as const;

    // Records mirror the work rather than lead it (spec §5.8): the record is
    // already committed locally when its phase commits, so publish adds
    // sharing only. A no-op when records opts weren't supplied, and never
    // fails — a rejected or unreachable push just leaves the records pending
    // (`phax records status`), it must never fail an otherwise-successful
    // publish.
    const pushRecordsIfConfigured = (): Effect.Effect<void, never, Git> =>
      Effect.gen(function* () {
        if (opts.records === undefined) return;
        const result = yield* pushRecordsBranch({
          records: opts.records,
          repoRoot: opts.repoRoot,
          publishRemote: publish.remote,
          ...(opts.recordsClonePath !== undefined
            ? { recordsClonePath: opts.recordsClonePath }
            : {}),
        });
        if (result.kind === "pushed") {
          yield* logVerbose(opts.output, verbose, `Records pushed to ${result.remote}.`);
        } else if (result.kind === "failed") {
          // Always shown: the sentence names the branch state and the command
          // that fixes it, which the operator needs whatever --verbose says.
          const sentence = describeRecordsPushFailure(result, "Records");
          yield* Effect.sync(() => opts.output.warn(sentence));
        }
      });

    const fail = (
      reason: string,
      pushStatus: PushStatus,
      prStatus: PrStatus,
      extras: { baseBranch?: string; pullRequestUrl?: string } = {},
    ): Effect.Effect<PublicationResult, FsError, FileSystem> =>
      Effect.gen(function* () {
        const record: PublicationRecord = {
          ...baseRecord,
          pushStatus,
          prStatus,
          ...(extras.baseBranch !== undefined ? { baseBranch: extras.baseBranch } : {}),
          ...(extras.pullRequestUrl !== undefined ? { pullRequestUrl: extras.pullRequestUrl } : {}),
          failureReason: reason,
        };
        yield* writeRecordAndReport(record);
        yield* logVerbose(opts.output, verbose, `Publication failed: ${reason}`);
        yield* telemetry.recordEvent(
          makeStepCompletedTelemetryEvent({
            runId,
            operationId: info.shortName,
            step: "publish.run",
            result: "failure",
          }),
        );
        return {
          kind: "failed",
          record,
          failureReason: reason,
          ...(extras.pullRequestUrl !== undefined ? { prUrl: extras.pullRequestUrl } : {}),
        } satisfies PublicationResult;
      });

    // Preconditions

    const handoffPath = join(info.runPath, REVIEW_HANDOFF_FILENAME);
    const handoffExists = yield* fs.exists(handoffPath);
    if (!handoffExists) {
      return yield* fail(
        `Missing review handoff at "${handoffPath}"`,
        "not_attempted",
        "not_attempted",
      );
    }

    // The agents the pull request body names, read before anything is pushed:
    // a binding stamped by a newer phax stops the publish here.
    const orderedPhases = info.phaseStatuses.toSorted((a, b) => a.phaseIndex - b.phaseIndex);
    const passedPhaseIds = orderedPhases
      .filter((p) => p.state !== "skipped" && isPhaseTerminal(p.state))
      .map((p) => p.phaseId);
    const agentsRead = yield* loadAgentGroups(info.runPath, passedPhaseIds);
    if (Result.isFailure(agentsRead)) {
      return yield* fail(agentsRead.failure, "not_attempted", "not_attempted");
    }

    const branchExistsResult = yield* Effect.result(
      git.branchExists(info.finalPhaseBranch, opts.repoRoot),
    );
    if (Result.isFailure(branchExistsResult)) {
      return yield* fail(
        `Cannot inspect branch ${branchString}: ${branchExistsResult.failure.message}`,
        "not_attempted",
        "not_attempted",
      );
    }
    if (!branchExistsResult.success) {
      return yield* fail(
        `Final phase branch ${branchString} does not exist`,
        "not_attempted",
        "not_attempted",
      );
    }

    const remoteExistsResult = yield* Effect.result(
      git.remoteExists(publish.remote, opts.repoRoot),
    );
    if (Result.isFailure(remoteExistsResult)) {
      return yield* fail(
        `Cannot inspect remote ${publish.remote}: ${remoteExistsResult.failure.message}`,
        "not_attempted",
        "not_attempted",
      );
    }
    if (!remoteExistsResult.success) {
      return yield* fail(
        `Remote "${publish.remote}" is not configured`,
        "not_attempted",
        "not_attempted",
      );
    }

    const ghAvailableResult = yield* Effect.result(github.isAvailable());
    if (Result.isFailure(ghAvailableResult)) {
      return yield* fail(
        `gh availability check failed: ${ghAvailableResult.failure.message}`,
        "not_attempted",
        "not_attempted",
      );
    }
    if (!ghAvailableResult.success) {
      return yield* fail(
        "GitHub CLI (gh) is not available on PATH",
        "not_attempted",
        "not_attempted",
      );
    }

    const ghAuthedResult = yield* Effect.result(github.isAuthenticated(opts.repoRoot));
    if (Result.isFailure(ghAuthedResult)) {
      return yield* fail(
        `gh authentication check failed: ${ghAuthedResult.failure.message}`,
        "not_attempted",
        "not_attempted",
      );
    }
    if (!ghAuthedResult.success) {
      return yield* fail(
        "GitHub CLI (gh) is not authenticated. Run `gh auth login`.",
        "not_attempted",
        "not_attempted",
      );
    }

    const ghRepoResult = yield* Effect.result(github.repoRecognized(opts.repoRoot));
    if (Result.isFailure(ghRepoResult)) {
      return yield* fail(
        `gh repo check failed: ${ghRepoResult.failure.message}`,
        "not_attempted",
        "not_attempted",
      );
    }
    if (!ghRepoResult.success) {
      return yield* fail(
        `GitHub CLI does not recognize the repository at "${opts.repoRoot}"`,
        "not_attempted",
        "not_attempted",
      );
    }

    // Push

    let pushStatus: PushStatus = "not_attempted";
    if (publish.pushBranch) {
      yield* telemetry.recordEvent(
        makeAdapterCallStartedTelemetryEvent({
          runId,
          operationId: info.shortName,
          adapter: "git",
          operation: "pushBranch",
        }),
      );
      const pushResult = yield* Effect.result(
        git.pushBranch(info.finalPhaseBranch, publish.remote, opts.repoRoot),
      );
      if (Result.isFailure(pushResult)) {
        yield* telemetry.recordEvent(
          makeAdapterCallFailedTelemetryEvent({
            runId,
            operationId: info.shortName,
            adapter: "git",
            operation: "pushBranch",
            exitCode: pushResult.failure.exitCode ?? -1,
            stderrExcerpt: pushResult.failure.stderrExcerpt ?? pushResult.failure.stderr ?? "",
          }),
        );
        return yield* fail(
          `git push failed: ${pushResult.failure.stderr ?? pushResult.failure.message}`,
          "failed",
          "not_attempted",
        );
      }
      pushStatus = "pushed";
      yield* telemetry.recordEvent(
        makeAdapterCallSucceededTelemetryEvent({
          runId,
          operationId: info.shortName,
          adapter: "git",
          operation: "pushBranch",
        }),
      );
      yield* logVerbose(opts.output, verbose, `Branch pushed: ${publish.remote}/${branchString}`);
    }

    if (!publish.createPullRequest) {
      const record: PublicationRecord = {
        ...baseRecord,
        pushStatus,
        prStatus: "not_attempted",
      };
      yield* writeRecordAndReport(record);
      yield* pushRecordsIfConfigured();
      yield* telemetry.recordEvent(
        makeStepCompletedTelemetryEvent({
          runId,
          operationId: info.shortName,
          step: "publish.run",
          result: "success",
        }),
      );
      return { kind: "published", record } satisfies PublicationResult;
    }

    // Resolve base branch

    let baseBranch = publish.baseBranch;
    if (baseBranch === undefined) {
      const baseResult = yield* Effect.result(github.defaultBaseBranch(opts.repoRoot));
      if (Result.isFailure(baseResult)) {
        return yield* fail(
          `Could not resolve default base branch: ${baseResult.failure.message}`,
          pushStatus,
          "not_attempted",
        );
      }
      baseBranch = baseResult.success;
    }

    // Reuse-or-create PR

    yield* logVerbose(opts.output, verbose, "Creating GitHub pull request…");

    const existingResult = yield* Effect.result(
      github.findPullRequestForBranch(info.finalPhaseBranch, opts.repoRoot),
    );
    if (Result.isFailure(existingResult)) {
      return yield* fail(
        `Could not query existing pull request: ${existingResult.failure.message}`,
        pushStatus,
        "failed",
        { baseBranch },
      );
    }

    // The pushed commit is the final branch's head, read back after the push. A head that cannot
    // be read adopts nothing: publish opens its own pull request.
    const pushedCommit = yield* Effect.result(git.resolveRef(opts.repoRoot, info.finalPhaseBranch));
    const adopted =
      Result.isSuccess(pushedCommit) && pushedCommit.success !== null
        ? adoptablePullRequest(existingResult.success, pushedCommit.success)
        : null;
    const existingUrl = adopted === null ? null : adopted.url;
    if (existingUrl !== null) {
      const record: PublicationRecord = {
        ...baseRecord,
        baseBranch,
        pushStatus,
        prStatus: "exists",
        pullRequestUrl: existingUrl,
      };
      yield* writeRecordAndReport(record);
      yield* pushRecordsIfConfigured();
      yield* logVerbose(opts.output, verbose, `Pull request already exists: ${existingUrl}`);
      yield* telemetry.recordEvent(
        makeStepCompletedTelemetryEvent({
          runId,
          operationId: info.shortName,
          step: "publish.run",
          result: "success",
        }),
      );
      return { kind: "published", record, prUrl: existingUrl } satisfies PublicationResult;
    }

    const loadResult = yield* Effect.result(loadReviewHandoffInputs(info));
    if (Result.isFailure(loadResult)) {
      return yield* fail(
        `Could not load review handoff inputs: ${loadResult.failure.message}`,
        pushStatus,
        "failed",
        { baseBranch },
      );
    }
    const { phaseHandoffs, sourceSpecOutcomeMd, reviewNoteGroups } = loadResult.success;

    const planResult = yield* Effect.result(loadRecordedPlanPath(info.runPath));
    if (Result.isFailure(planResult)) {
      return yield* fail(
        `Could not load run status: ${planResult.failure.message}`,
        pushStatus,
        "failed",
        { baseBranch },
      );
    }

    const title = selectPrTitle({
      ...(publish.title !== undefined ? { configuredTitle: publish.title } : {}),
      ...(info.runTitle !== undefined ? { runTitle: info.runTitle } : {}),
      phaseTitle: info.finalPhaseTitle,
      shortName: info.shortName,
    });

    const reviewedPhases = yield* loadReviewedPhases(info);
    const phases = orderedPhases.map((p) => ({
      phaseId: p.phaseId,
      title: info.planPhases.find((pp) => pp.id === p.phaseId)?.title ?? p.phaseId,
      status:
        p.state === "skipped"
          ? ("skipped" as const)
          : isPhaseTerminal(p.state)
            ? ("passed" as const)
            : ("unfinished" as const),
      stop: reviewedPhases.find((r) => r.reviewed.phaseId === p.phaseId)?.reviewed ?? null,
    }));
    const verifiedSurfaces = yield* aggregateVerifiedSurfaces(
      info.runPath,
      orderedPhases.map((p) => p.phaseId),
    );
    const compliance = yield* loadCompliance(info.runPath);
    const findings = yield* loadPrFindings(info, opts.config, opts.home);

    // The footer's facts, gathered only for a new pull request: a reused one
    // keeps its body, so it needs no lookup.
    const qualifiedName = runKey(info.namespace, info.shortName);
    const head = yield* loadHeadFacts(info, opts.repoRoot, pushStatus);
    const withheld = yield* isLinkedPlan(opts.repoRoot, planResult.success);
    const footer = {
      version: opts.phaxVersion,
      plan: withheld ? ({ kind: "withheld" } as const) : planRefAtHead(planResult.success, head),
      spec: withheld ? ({ kind: "none" } as const) : yield* loadSpecRef(info.runPath, head),
      agents: agentsRead.success,
      qualifiedName,
    };

    const built = buildShortPrBody({
      qualifiedName,
      shortName: info.shortName,
      footer,
      sourceSpecOutcome: sourceSpecOutcomeMd,
      gateProfileId: info.gateProfileId,
      // The finish run-status.json recorded: `phax publish-pr` by hand writes the same note.
      finish: info.finish,
      phases,
      verifiedSurfaces,
      compliance,
      codeReviewed: yield* reviewHasResult(info.runPath, "code-review"),
      findings,
      phaseHandoffs,
      reviewNoteGroups,
      runFolder: { path: info.runPath, homeDir: opts.homeDir ?? homedir() },
      records: opts.records?.enabled === true ? "configured" : "not-configured",
    });

    const bodyFile = join(info.runPath, PR_BODY_FILENAME);
    yield* fs.writeAtomic(bodyFile, built.body);

    yield* telemetry.recordEvent(
      makeAdapterCallStartedTelemetryEvent({
        runId,
        operationId: info.shortName,
        adapter: "github",
        operation: "createPullRequest",
      }),
    );

    const createResult = yield* Effect.result(
      github.createPullRequest({
        branch: info.finalPhaseBranch,
        base: baseBranch,
        title,
        bodyFile,
        repo: opts.repoRoot,
      }),
    );

    if (Result.isFailure(createResult)) {
      yield* telemetry.recordEvent(
        makeAdapterCallFailedTelemetryEvent({
          runId,
          operationId: info.shortName,
          adapter: "github",
          operation: "createPullRequest",
          exitCode: createResult.failure.exitCode ?? -1,
          stderrExcerpt: createResult.failure.stderr ?? "",
        }),
      );
      return yield* fail(
        `gh pr create failed: ${createResult.failure.stderr ?? createResult.failure.message}`,
        pushStatus,
        "failed",
        { baseBranch },
      );
    }

    yield* telemetry.recordEvent(
      makeAdapterCallSucceededTelemetryEvent({
        runId,
        operationId: info.shortName,
        adapter: "github",
        operation: "createPullRequest",
      }),
    );

    const prUrl = createResult.success;
    const record: PublicationRecord = {
      ...baseRecord,
      baseBranch,
      pushStatus,
      prStatus: "created",
      pullRequestUrl: prUrl,
    };
    yield* writeRecordAndReport(record);
    yield* pushRecordsIfConfigured();
    yield* logVerbose(opts.output, verbose, `Pull request created: ${prUrl}`);
    yield* telemetry.recordEvent(
      makeStepCompletedTelemetryEvent({
        runId,
        operationId: info.shortName,
        step: "publish.run",
        result: "success",
      }),
    );

    return { kind: "published", record, prUrl } satisfies PublicationResult;
  });
}

// Re-export the GitError/GitHubError types so importers can attribute root causes.
export type { GitError, GitHubError };

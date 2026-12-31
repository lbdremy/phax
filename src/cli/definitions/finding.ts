// The `finding` group as the runner reads it: `finding list <run>`, a run's findings with their
// ids and fates (spec finding-ids-and-fates §5.8). Under `--json` it answers the versioned
// `finding-list` document; without, a header and one row per finding rendered from the document
// alone. The notes (records off or unreadable, an archive folder that is gone) go to stderr as
// message lines. It reads the records branch and the run folder and builds no GitHub layer.
import { Effect, Layer } from "effect";
import * as Schema from "effect/Schema";
import { fixFindings } from "../../app/findingFix.js";
import { followSubject } from "../../domain/findings/landed.js";
import { postFindings } from "../../app/findingPost.js";
import { deferFindings, dismissFindings } from "../../app/findingSettle.js";
import { listRunFindings } from "../../app/findingList.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { NodeGitHubLayer } from "../../infra/github.js";
import { NodeTerminalLayer } from "../../infra/terminal.js";
import {
  CodeReviewFindingEntrySchema,
  ComplianceFindingEntrySchema,
  FINDING_FATES,
  FindingListFileSchema,
  type FindingLanded,
  type FindingListFile,
} from "../../schemas/findingList.js";
import { PATH_CLASSES, PathClassSchema } from "../../schemas/pathClass.js";
import { withSchemaUrl } from "../../schemas/persisted.js";
import { RunStateSchema } from "../../schemas/status.js";
import {
  type FateFollowUps,
  type FateStates,
  fateStatesOf,
  findingListStatesOf,
  findingsOpenSteps,
  lostFixSteps,
  noFindingWaitsSteps,
  openAfterReviewSteps,
  openCodeReviewSteps,
  openFixRunSteps,
  openComplianceSteps,
  settledNoLongerInReviewSteps,
  settledPublishedSteps,
  settledUnpublishedSteps,
  trailersMissingSteps,
} from "../../domain/nextSteps/findingSteps.js";
import { helpLines, textWithSteps } from "../../domain/nextSteps/render.js";
import { stepRef } from "../../domain/nextSteps/runRef.js";
import { runKey } from "../../domain/runRef.js";
import { NextStep } from "../../schemas/nextStep.js";
import {
  AliasAnnotationId,
  defineGroup,
  noSteps,
  reject,
  withoutSteps,
  withSteps,
} from "../commandLibrary/contract/index.js";
import { configErrorSteps, configProblemText } from "../commands/reportConfigError.js";
import { makeRepoRootedFileSystemLayer } from "../commands/runLayers.js";
import {
  configured,
  exposeMessage,
  MessageFields,
  ownNext,
  problemText,
  usableHomeOf,
  publishedFormat,
  ShortNameArg,
  defineHomeCommand,
} from "./shared.js";

const SEPARATOR = "  ";

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Where a finding is: a code-review finding's `<file>:<line>`, a compliance finding's
 *  `<phaseId> <dimension>`. */
function locationOf(finding: FindingListFile["findings"][number]): string {
  return finding.source === "code-review"
    ? `${finding.file}:${finding.line}`
    : `${finding.phaseId} ${finding.dimension}`;
}

const LANDED_BY_TEXT = { recorded: "by recorded sha", key: "by key", "patch-id": "by patch id" };

/** Where the latest fix landed, after its line; nothing when its recorded commit is on the base
 *  branch. */
function landedSuffix(landed: FindingLanded | null, baseBranch: string): string {
  if (landed === null) return "";
  if (landed.status === "found") {
    return landed.by === "recorded" && landed.branch === baseBranch
      ? ""
      : ` → ${landed.commit.slice(0, 7)} on ${landed.branch}, ${LANDED_BY_TEXT[landed.by]}`;
  }
  if (landed.status === "ambiguous") {
    return ` → ambiguous on ${landed.branch}: ${landed.commits.map((sha) => sha.slice(0, 7)).join(", ")}`;
  }
  return ` → not found on ${landed.branches.join(" or ")}`;
}

/** The detail lines under a finding's row: a fixed finding's commits, the latest followed by
 *  where it landed; a dismissed finding's reason, a deferred finding's pointer; none for open and
 *  unrecorded. */
function fateDetails(
  finding: FindingListFile["findings"][number],
  baseBranch: string,
): readonly string[] {
  const latest = finding.history.at(-1);
  if (finding.fate === "fixed") {
    const last = finding.history.findLastIndex((entry) => entry.fate === "fixed");
    return finding.history.flatMap((entry, index) =>
      entry.fate === "fixed"
        ? [
            `${entry.commit.slice(0, 7)} (${entry.pathClasses.join(", ")})` +
              (index === last ? landedSuffix(finding.landed, baseBranch) : ""),
          ]
        : [],
    );
  }
  if (finding.fate === "dismissed" && latest?.fate === "dismissed") {
    return [`${latest.verdict.by.name}: ${oneLine(latest.verdict.why)}`];
  }
  if (finding.fate === "deferred" && latest?.fate === "deferred") return [`→ ${latest.to}`];
  return [];
}

/**
 * The list as text, without its next steps, from the document alone: a header with the run's state
 * and its non-zero fate counts, an empty line, then one row per finding — id, severity, fate,
 * location, message — each column padded to its widest value and separated by two spaces. A fixed,
 * dismissed or deferred finding's row is followed by detail lines indented to the fate column.
 */
export function renderFindingList(file: FindingListFile): string {
  const { shortName, state } = file.run;
  const total = file.findings.length;
  if (total === 0) return `${shortName} (${state}) — no findings`;

  const counts = FINDING_FATES.flatMap((fate) => {
    const n = file.findings.filter((finding) => finding.fate === fate).length;
    return n === 0 ? [] : [`${n} ${fate}`];
  });
  const rows = file.findings.map((finding) => [
    finding.id,
    finding.severity,
    finding.fate,
    locationOf(finding),
    oneLine(finding.message),
  ]);
  const widths = [0, 1, 2, 3].map((column) =>
    Math.max(...rows.map((row) => (row[column] ?? "").length)),
  );
  const indent = " ".repeat((widths[0] ?? 0) + (widths[1] ?? 0) + SEPARATOR.length * 2);
  const lines = rows.flatMap((row, index) => {
    const line = row
      .map((cell, column) => (column < 4 ? cell.padEnd(widths[column] ?? 0) : cell))
      .join(SEPARATOR);
    const finding = file.findings[index];
    return [
      line,
      ...(finding === undefined
        ? []
        : fateDetails(finding, file.run.baseBranch).map((d) => indent + d)),
    ];
  });
  const header = `${shortName} (${state}) — ${total} ${total === 1 ? "finding" : "findings"}`;
  return [`${header}: ${counts.join(", ")}`, "", ...lines].join("\n");
}

/** The steps of the errors every finding command fails with: only a configuration has some. */
const readNext = {
  FindingRunRefError: noSteps,
  FindingReviewUnreadableError: noSteps,
  FindingFateRecordUnreadableError: noSteps,
  FsError: noSteps,
  GitError: noSteps,
  RegistryCorruptionError: noSteps,
  ConfigValidationError: configErrorSteps,
} as const;

/** The steps of the errors every command that records a fate fails with. */
const fateNext = {
  ...readNext,
  FindingRecordsOffError: noSteps,
  FindingRecordsUnavailableError: ownNext,
  FindingFateNotRecordedError: ownNext,
  FindingPullRequestNotUpdatedError: ownNext,
} as const;

/** The states a list finds the run's findings in, each with the function that builds its steps. */
const listAnswers = withSteps([
  ["open/code-review", openCodeReviewSteps],
  ["open/code-review-no-longer-in-review", openAfterReviewSteps],
  ["open/code-review-fix-run", openFixRunSteps],
  ["open/compliance", openComplianceSteps],
  ["fix-lost", lostFixSteps],
  ["all-settled", noFindingWaitsSteps],
]);

const listCommand = defineHomeCommand({
  name: "list",
  summary: "List a run's findings with their ids and fates",
  help: "phax finding list prints every finding of a run's code and compliance reviews with its id, severity, location, message and fate. An id is F<n> for a code-review finding and C<n> for a compliance finding, numbered across the run's reviews. A fate is open when the finding has no fate record, or else fixed, dismissed, deferred or unrecorded. Unrecorded means that the review was persisted before finding ids existed, so its ids were given by position.\n\nIt reads local files and git only, so it never calls GitHub, and it writes and fetches nothing. It exits 1 when the run cannot be resolved, when a review document or fate record cannot be read, on a file failure, or on a git failure while it looks for a fix. It exits 2 for an invalid configuration.",
  topics: [
    {
      name: "records-source",
      text: "Earlier reviews are read from the run's records on the phax/records/v1 branch, then the unrecorded reviews kept in the run folder (<kind>.unrecorded-<NN>.json, kept when a review whose record write failed is replaced), then the run folder's own file when it differs from the newest record (its record write failed, or records were off), so a re-review drops no finding; with records off only the run folder is read, and a note on stderr says so. A fate other than open or unrecorded comes from the finding's latest fate record on phax/records/v1; the text shows a fixed finding's commits, a dismissed finding's reason and a deferred finding's pointer.",
    },
    {
      name: "fix-location",
      text: "A fixed finding's latest fix is looked for on the base branch (publish.baseBranch, else main; the remote-tracking branch when there is no local one), then on the run's branch: by its recorded commit, then by its Finding-Run and Finding trailers, then by its patch id, among commits made since the run started. The text shows where it landed after the latest fix's commit when it is not the recorded commit on the base branch (→ <sha> on <branch>, by key, by patch id or by recorded sha; → ambiguous on <branch>; → not found on <branches>), and --json shows it as the finding's landed (null unless fixed). When git cannot read the records branch, the run folder alone is read, the answer says records unavailable, and a note on stderr says why. An archived run is read from its archive folder; a note on stderr says when that folder is gone.",
    },
    {
      name: "json",
      text: "With --json it prints the finding-list document: a $schema, the run with the base branch it searched, whether its records were read, the findings, F before C, each by number, and in next the steps that the text ends with.",
    },
  ],
  examples: ["phax finding list gate-retry", "phax finding list gate-retry --json"],
  input: { args: reject(Schema.Tuple([ShortNameArg])) },
  output: reject(FindingListFileSchema.annotate(publishedFormat("finding-list"))),
  answers: listAnswers,
  run: ({ input, nextFor, say, preflight }) =>
    Effect.gen(function* () {
      const home = yield* usableHomeOf(preflight, "finding list");
      const config = yield* configured(home);
      const answer = yield* listRunFindings({ ref: input.args[0], config, home }).pipe(
        Effect.provide(
          Layer.mergeAll(
            makeRepoRootedFileSystemLayer(config),
            makeNodeGitLayer({ repoRoot: config.repoRoot }),
          ),
        ),
      );
      for (const note of answer.notes) yield* say(note);
      const { run, findings } = answer.document;
      const runRef = stepRef({
        shortName: run.shortName,
        qualifiedName: runKey(run.namespace, run.shortName),
        crossProject: run.namespace !== config.namespace,
      });
      return withSchemaUrl("finding-list", {
        ...answer.document,
        next: listAnswers.steps(
          findingListStatesOf(
            runRef,
            findings,
            run.state === "review_open",
            answer.completedFixRun,
          ),
          nextFor,
        ),
      });
    }).pipe(Effect.mapError(exposeMessage)),
  exits: {
    FindingRunRefError: 1,
    FindingReviewUnreadableError: 1,
    FindingFateRecordUnreadableError: 1,
    FsError: 1,
    GitError: 1,
    RegistryCorruptionError: 1,
    ConfigValidationError: 2,
  },
  errors: {
    FindingRunRefError: MessageFields,
    FindingReviewUnreadableError: MessageFields,
    FindingFateRecordUnreadableError: MessageFields,
    FsError: MessageFields,
    GitError: MessageFields,
    RegistryCorruptionError: MessageFields,
    ConfigValidationError: MessageFields,
  },
  texts: {
    FindingRunRefError: (error) => error.message,
    FindingReviewUnreadableError: (error) => error.message,
    FindingFateRecordUnreadableError: (error) => error.message,
    FsError: (error) => error.message,
    GitError: (error) => error.message,
    RegistryCorruptionError: (error) => error.message,
    ConfigValidationError: configProblemText,
  },
  next: readNext,
  render: (file) => textWithSteps(renderFindingList(file), file.next),
});

const PullRequestPostedOutput = Schema.Struct({
  url: Schema.String,
  pushed: Schema.NullOr(
    Schema.Struct({ remote: Schema.String, branch: Schema.String, sha: Schema.String }),
  ),
  comments: Schema.Array(Schema.Struct({ finding: Schema.String, url: Schema.String })),
});

/** What a fate command did to the run's pull request: nothing (and why), or what it posted. */
const PullRequestOutcomeOutput = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("not-posted"),
    reason: Schema.Literals([
      "publish-auto-off",
      "no-pull-request",
      "push-branch-off",
      "pull-request-merged",
      "pull-request-closed",
    ]),
  }),
  Schema.Struct({ kind: Schema.Literal("posted"), ...PullRequestPostedOutput.fields }),
]);

/** The error of a push or a comment that failed after the fates were recorded. */
const PullRequestNotUpdatedFields = Schema.Struct({
  message: Schema.String,
  pullRequest: Schema.String,
  commit: Schema.NullOr(Schema.String),
  recorded: Schema.Array(Schema.String),
  pushed: Schema.Boolean,
  posted: Schema.Array(Schema.Struct({ finding: Schema.String, url: Schema.String })),
  unposted: Schema.Array(Schema.String),
  retry: Schema.String,
});

const FixOperand = Schema.String.annotate({
  identifier: "operand",
  description: "Name the finding ids, such as F2 or C1, then the paths to commit after --",
});

const FixArgs = reject(Schema.TupleWithRest(Schema.Tuple([ShortNameArg]), [FixOperand]));

const SettleOperand = Schema.String.annotate({
  identifier: "id",
  description: "Name the finding ids, such as F2 or C1",
});

/** `dismiss` and `defer` take finding ids only: no paths. */
const SettleArgs = reject(Schema.TupleWithRest(Schema.Tuple([ShortNameArg]), [SettleOperand]));

const FixFlags = reject(
  Schema.Struct({
    by: Schema.optionalKey(
      Schema.String.annotate({
        identifier: "arbiter",
        description: "Name the arbiter as operator or machine:<grant>, required without a terminal",
      }),
    ),
    commit: Schema.optionalKey(
      Schema.String.annotate({
        identifier: "sha",
        description: "Record this existing commit instead of making one",
      }),
    ),
    message: Schema.optionalKey(
      Schema.String.check(Schema.isNonEmpty()).annotate({
        identifier: "subject",
        description: "Use this subject for the commit instead of the default",
      }),
    ).annotateKey({ [AliasAnnotationId]: "m" }),
    body: Schema.optionalKey(
      Schema.String.check(Schema.isNonEmpty()).annotate({
        identifier: "text",
        description: "Add this body paragraph to the commit, before phax's trailers",
      }),
    ),
  }),
);

/**
 * A fix's answer (shared by dismiss and defer): the commit, the records written, the named
 * findings read again, what reached the run's pull request, and the steps that follow.
 */
export const FindingFixOutput = Schema.Struct({
  run: Schema.Struct({
    namespace: Schema.String,
    shortName: Schema.String,
    runId: Schema.String,
    state: RunStateSchema,
  }),
  commit: Schema.NullOr(
    Schema.Struct({
      sha: Schema.String,
      made: Schema.Boolean,
      subject: Schema.NullOr(Schema.String),
      paths: Schema.Array(Schema.Struct({ path: Schema.String, pathClass: PathClassSchema })),
      followed: Schema.NullOr(
        Schema.Struct({
          named: Schema.String,
          notOn: Schema.NullOr(Schema.Array(Schema.String)),
          matches: Schema.Array(
            Schema.Struct({ finding: Schema.String, by: Schema.Literals(["key", "patch-id"]) }),
          ),
          branch: Schema.String,
        }),
      ),
    }),
  ),
  recorded: Schema.Array(
    Schema.Struct({ finding: Schema.String, key: Schema.String, recordCommit: Schema.String }),
  ),
  findings: Schema.Array(
    Schema.Union([CodeReviewFindingEntrySchema, ComplianceFindingEntrySchema]),
  ),
  pullRequest: PullRequestOutcomeOutput,
  next: Schema.Array(NextStep),
});
export type FindingFixOutput = typeof FindingFixOutput.Type;

/** The states every fate command leaves the run in, each with the function that builds its steps. */
const fateStates = [
  ["findings-open", findingsOpenSteps],
  ["all-settled/no-pull-request", settledUnpublishedSteps],
  ["all-settled/pull-request", settledPublishedSteps],
  ["all-settled/no-longer-in-review", settledNoLongerInReviewSteps],
] as const;

/** A dismissal's and a deferral's: they record no commit, so none can be lost by a rebase. */
const settleAnswers = withSteps(fateStates);
const fixAnswers = withSteps([["trailers-missing", trailersMissingSteps], ...fateStates]);

/** A fate command's answer: the use case's, with the steps that follow it on the run `ref`, built
 *  through the command's own `answers`. */
const withFollowUps = <A extends { readonly followUps: FateFollowUps }>(
  ref: string,
  { followUps, ...answer }: A,
  steps: (states: FateStates) => ReadonlyArray<NextStep>,
) => ({ ...answer, next: steps(fateStatesOf(ref, followUps)) });

/** The warning on a recorded commit that a rebase could make phax lose. */
const untraileredWarning = (sha: string, ids: readonly string[]): string =>
  `! commit ${sha.slice(0, 7)} lacks the Finding-Run and Finding trailers of ${ids.join(", ")}, ` +
  "so phax will lose it when a rebase changes its diff";

/**
 * The lines for what reached the pull request: the push, one per comment. Not posted, one line
 * when the pull request is merged or closed, none otherwise.
 */
function pullRequestLines(outcome: FindingFixOutput["pullRequest"]): readonly string[] {
  if (outcome.kind === "not-posted") {
    if (outcome.reason === "pull-request-merged") {
      return ["○ the pull request is merged: nothing pushed or commented"];
    }
    if (outcome.reason === "pull-request-closed") {
      return ["○ the pull request is closed: nothing pushed or commented"];
    }
    return [];
  }
  return [
    ...(outcome.pushed === null
      ? []
      : [`✓ pushed ${outcome.pushed.branch} to ${outcome.pushed.remote}`]),
    ...outcome.comments.map(({ finding }) => `✓ commented ${finding} on ${outcome.url}`),
  ];
}

/** A fate command's text: what it recorded, what reached the pull request, then its steps. */
const fateText = (recorded: readonly string[], answer: FindingFixOutput): string =>
  [
    ...recorded,
    ...pullRequestLines(answer.pullRequest),
    ...(answer.next.length === 0 ? [] : [helpLines(answer.next)]),
  ].join("\n");

/** The lines of a fix's answer, from the answer alone. */
export function renderFindingFix(answer: FindingFixOutput): string {
  const { commit } = answer;
  if (commit === null) return "";
  const short = commit.sha.slice(0, 7);
  const classes = PATH_CLASSES.filter((pathClass) =>
    commit.paths.some((path) => path.pathClass === pathClass),
  );
  const lines =
    commit.made && commit.subject !== null
      ? [
          `✓ committed ${short} ${commit.subject}`,
          `  paths: ${commit.paths.map((path) => `${path.path} (${path.pathClass})`).join(", ")}`,
        ]
      : [];
  const { followed } = commit;
  if (followed !== null) {
    const subject = followSubject(followed.named, followed.notOn);
    // Each finding is claimed only as it was found: a key the rewrite carries, or the named
    // commit's patch id.
    const byKey = followed.matches.filter((m) => m.by === "key").map((m) => m.finding);
    const byPatch = followed.matches.filter((m) => m.by === "patch-id").map((m) => m.finding);
    const rewrite = `✓ ${subject}; its rewrite ${short} on ${followed.branch}`;
    lines.push(
      byPatch.length === 0
        ? `${rewrite} carries ${answer.run.runId} ${byKey.join(", ")} (by key)`
        : byKey.length === 0
          ? `${rewrite} has its patch id (by patch id)`
          : `${rewrite} carries ${answer.run.runId} ${byKey.join(", ")} (by key) and has its patch id for ${byPatch.join(", ")} (by patch id)`,
    );
  }
  for (const { finding } of answer.recorded) {
    lines.push(
      commit.made
        ? `✓ recorded ${finding} fixed on phax/records/v1`
        : `✓ recorded ${finding} fixed by ${short} (${classes.join(", ")}) on phax/records/v1`,
    );
  }
  return fateText(lines, answer);
}

const fixCommand = defineHomeCommand({
  name: "fix",
  summary: "Commit a fix for findings and record them fixed",
  help: "phax finding fix commits exactly the paths named after -- in the run's final worktree, while the run is open for review in state review_open. It also records each named finding as fixed on the phax/records/v1 branch. Other staged or unstaged changes stay where they are.",
  topics: [
    {
      name: "commit-message",
      text: "The commit's subject is fix(review): <ids> of <short-name>, or -m; --body adds a paragraph. Its last paragraph holds phax's trailers: Short-Name: <short-name>, then Finding-Run: <run id>, then one Finding: <id> per id, in the order named, and never a Run-Id.",
    },
    {
      name: "records",
      text: "Each record holds the commit, its path classes (code, docs, gate-config or tests, from the paths the commit changed) and who fixed it: --by operator, or no --by from a terminal, names the operator as git commits; --by machine:<grant> declares a machine. Without a terminal and without --by the call is refused.",
    },
    {
      name: "operands",
      text: "The ids come first (F2 F5), every operand from the first one not spelled like an id is a path, relative to the current directory when it is inside the worktree and to the worktree's root otherwise; a path spelled like an id must follow another path or be written ./F2. A named directory commits every change under it.\n\n--commit <sha> records an existing commit and makes none: it takes no path, -m or --body.",
    },
    {
      name: "commit-flag",
      text: "A commit on the run's final-phase branch or on the base branch (publish.baseBranch, else main) is recorded as named. A commit on neither branch, or one the repository no longer holds (named by 4 to 40 hex characters), is followed on the base branch, over its commits since the run started: first by the named findings' Finding-Run and Finding trailers, then by the named commit's patch id. It is recorded when one commit carries them all, and the output names both the named commit and the recorded one; otherwise, when no commit, several commits, or a different commit per finding are found, the call is refused, naming the candidates. A rewrite only on the run's branch is not followed. It works on a run that is no longer open for review and on an archived run, and is the retry when a record failed after the commit landed.\n\nWhen a rebase changes the diff of a commit, its sha and its patch id change too, so phax can only find the commit again by its trailers. That is why phax warns on stderr when it records a commit that is not on the base branch and that lacks the trailers of a named finding. The finding is still recorded as fixed, and the next step says how to record the new commit after such a rebase.",
    },
    {
      name: "refusals",
      text: "Every refusal comes before anything is written: no id, no path, an unchanged path, a path outside the worktree, an id the run does not have, a run not open for review, records off, a records clone that is missing, an unknown commit, and a commit followed to none, several or different commits. A record that fails after the commit landed keeps the commit, exits 1, names the ids not recorded and the --commit retry, and pushes and posts nothing.",
    },
    {
      name: "pull-request",
      text: "When publication.json in the run folder names a pull request (the one phax publish-pr opened, or found on the run branch and recorded) and publish.auto is on, the command then pushes the run's branch to publish.remote (never forced; not with publish.pushBranch off, and not for an archived run) and posts one comment per finding on the pull request, naming the commit. Before that it asks GitHub the pull request's state: a merged or closed pull request gets no push and no comment, since the commit is not in its base branch; the commit and the fates stay, a line says so, and the command exits 0. With publish.auto off, or no pull request yet, nothing leaves the machine. A state query, a push or a comment that fails keeps the commit and the fates, exits 1 and names the phax finding post retry; a refused push also says to bring the remote's commits in with git pull --no-rebase. The records branch is never pushed.",
    },
    {
      name: "json",
      text: "With --json it prints { run, commit, recorded, findings, pullRequest, next }. findings holds the named findings as phax finding list reads them after the write. pullRequest is { kind: posted, url, pushed, comments } when phax posted on the pull request, and { kind: not-posted, reason } when it did not.\n\ncommit.followed is null unless --commit was followed to another commit. Then it is { named, notOn, matches, branch }, where notOn is null when the repository does not hold the named commit, and matches says for each named finding whether it was found by key or by patch id.\n\nnext holds the steps that follow, which the text prints too. The first one says how to record the new commit after a rebase, when phax warned that it could lose this one. Then comes phax finding list while a code-review finding is still open, or phax publish-pr when none is open and the run is in review with no pull request.\n\nThe command exits 1 for a refusal, a git or file failure, a fate that is not recorded and a pull request that is not updated. It exits 2 for an invalid configuration.",
    },
  ],
  examples: [
    "phax finding fix gate-retry F2 -- tests/gate.test.ts",
    'phax finding fix gate-retry F2 F5 -m "fix(gate): keep the exit code" -- src/app/gate.ts',
    "phax finding fix gate-retry F3 --commit 9f8e7d6 --by operator",
  ],
  input: { args: FixArgs, flags: FixFlags },
  output: reject(FindingFixOutput),
  // Without `--by` a terminal stands for the operator: a person's gesture, not a program's.
  prompts: (input) => input.flags.by === undefined,
  unprompted: "pass --by",
  answers: fixAnswers,
  run: ({ input, nextFor, progress, preflight }) =>
    Effect.gen(function* () {
      const home = yield* usableHomeOf(preflight, "finding fix");
      const config = yield* configured(home);
      const [ref, ...operands] = input.args;
      const answer = yield* fixFindings({
        ref,
        operands,
        commit: input.flags.commit,
        subject: input.flags.message,
        body: input.flags.body,
        by: input.flags.by,
        cwd: process.cwd(),
        nowIso: new Date().toISOString(),
        config,
        home,
        onUntrailered: (sha, ids) => progress(untraileredWarning(sha, ids)),
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            makeRepoRootedFileSystemLayer(config),
            // Rooted: the fix commit is made in the run's worktree.
            makeNodeGitLayer({ repoRoot: config.repoRoot }),
            NodeGitHubLayer,
            NodeTerminalLayer,
          ),
        ),
      );
      return withFollowUps(ref, answer, (states) => fixAnswers.steps(states, nextFor));
    }).pipe(Effect.mapError(exposeMessage)),
  exits: {
    FindingFixRefusedError: 1,
    FindingRecordsOffError: 1,
    FindingRecordsUnavailableError: 1,
    FindingFateNotRecordedError: 1,
    FindingPullRequestNotUpdatedError: 1,
    FindingRunRefError: 1,
    FindingReviewUnreadableError: 1,
    FindingFateRecordUnreadableError: 1,
    GitError: 1,
    FsError: 1,
    RegistryCorruptionError: 1,
    ConfigValidationError: 2,
  },
  errors: {
    FindingFixRefusedError: MessageFields,
    FindingRecordsOffError: MessageFields,
    FindingRecordsUnavailableError: MessageFields,
    FindingFateNotRecordedError: Schema.Struct({
      message: Schema.String,
      commit: Schema.NullOr(Schema.String),
      recorded: Schema.Array(Schema.String),
      unrecorded: Schema.Array(Schema.String),
      retry: Schema.String,
    }),
    FindingPullRequestNotUpdatedError: PullRequestNotUpdatedFields,
    FindingRunRefError: MessageFields,
    FindingReviewUnreadableError: MessageFields,
    FindingFateRecordUnreadableError: MessageFields,
    GitError: MessageFields,
    FsError: MessageFields,
    RegistryCorruptionError: MessageFields,
    ConfigValidationError: MessageFields,
  },
  texts: {
    FindingFixRefusedError: (error) => `✗ fix refused: ${problemText(error)}`,
    FindingRecordsOffError: (error) => `✗ fix refused: ${error.message}`,
    FindingRecordsUnavailableError: (error) => `✗ fix refused: ${problemText(error)}`,
    FindingFateNotRecordedError: problemText,
    FindingPullRequestNotUpdatedError: problemText,
    FindingRunRefError: (error) => `✗ fix refused: ${error.message}`,
    FindingReviewUnreadableError: (error) => `✗ fix refused: ${error.message}`,
    FindingFateRecordUnreadableError: (error) => `✗ fix refused: ${error.message}`,
    GitError: (error) => `✗ fix refused: ${error.message}`,
    FsError: (error) => `✗ fix refused: ${error.message}`,
    RegistryCorruptionError: (error) => `✗ fix refused: ${error.message}`,
    ConfigValidationError: configProblemText,
  },
  next: { ...fateNext, FindingFixRefusedError: ownNext },
  render: renderFindingFix,
});

const SettleReason = Schema.String.check(Schema.isNonEmpty()).annotate({
  identifier: "reason",
  description: "Give the reason the finding is settled this way",
});

const SettleBy = Schema.optionalKey(
  Schema.String.annotate({
    identifier: "arbiter",
    description: "Name the arbiter as operator, required without a terminal",
  }),
);

const DismissFlags = reject(Schema.Struct({ why: SettleReason, by: SettleBy }));
const DeferFlags = reject(
  Schema.Struct({
    to: Schema.String.check(Schema.isNonEmpty()).annotate({
      identifier: "path",
      description: "Name the tracked file that takes the finding over",
    }),
    why: SettleReason,
    by: SettleBy,
  }),
);

/** The lines of a dismissal's answer, from the answer alone. */
export function renderFindingDismiss(answer: FindingFixOutput): string {
  const recorded = answer.findings.map((finding) => {
    const last = finding.history[finding.history.length - 1];
    const name =
      last?.fate === "dismissed" && last.verdict.by.kind === "operator"
        ? last.verdict.by.name
        : "operator";
    return `✓ recorded ${finding.id} dismissed on phax/records/v1 (by ${name})`;
  });
  return fateText(recorded, answer);
}

/** The lines of a deferral's answer, from the answer alone. */
export function renderFindingDefer(answer: FindingFixOutput): string {
  const recorded = answer.findings.map((finding) => {
    const last = finding.history[finding.history.length - 1];
    const to = last?.fate === "deferred" ? last.to : "";
    return `✓ recorded ${finding.id} deferred → ${to} on phax/records/v1`;
  });
  return fateText(recorded, answer);
}

const settleExits = {
  FindingSettleRefusedError: 1,
  FindingRecordsOffError: 1,
  FindingRecordsUnavailableError: 1,
  FindingFateNotRecordedError: 1,
  FindingPullRequestNotUpdatedError: 1,
  FindingRunRefError: 1,
  FindingReviewUnreadableError: 1,
  FindingFateRecordUnreadableError: 1,
  GitError: 1,
  FsError: 1,
  RegistryCorruptionError: 1,
  ConfigValidationError: 2,
} as const;

const settleErrors = {
  FindingSettleRefusedError: MessageFields,
  FindingRecordsOffError: MessageFields,
  FindingRecordsUnavailableError: MessageFields,
  FindingFateNotRecordedError: Schema.Struct({
    message: Schema.String,
    commit: Schema.NullOr(Schema.String),
    recorded: Schema.Array(Schema.String),
    unrecorded: Schema.Array(Schema.String),
    retry: Schema.String,
  }),
  FindingPullRequestNotUpdatedError: PullRequestNotUpdatedFields,
  FindingRunRefError: MessageFields,
  FindingReviewUnreadableError: MessageFields,
  FindingFateRecordUnreadableError: MessageFields,
  GitError: MessageFields,
  FsError: MessageFields,
  RegistryCorruptionError: MessageFields,
  ConfigValidationError: MessageFields,
};

const settleNext = { ...fateNext, FindingSettleRefusedError: ownNext } as const;

const settleTexts = (verb: string) => {
  const refused = (error: { readonly message: string }) =>
    `✗ ${verb} refused: ${problemText(error)}`;
  return {
    FindingSettleRefusedError: refused,
    FindingRecordsOffError: refused,
    FindingRecordsUnavailableError: refused,
    FindingFateNotRecordedError: problemText,
    FindingPullRequestNotUpdatedError: problemText,
    FindingRunRefError: refused,
    FindingReviewUnreadableError: refused,
    FindingFateRecordUnreadableError: refused,
    GitError: refused,
    FsError: refused,
    RegistryCorruptionError: refused,
    ConfigValidationError: configProblemText,
  };
};

const settleLayer = (config: Parameters<typeof makeRepoRootedFileSystemLayer>[0]) =>
  Layer.mergeAll(
    makeRepoRootedFileSystemLayer(config),
    // Rooted: the settle reads the tree of the cwd, which may be a phase worktree.
    makeNodeGitLayer({ repoRoot: config.repoRoot }),
    NodeGitHubLayer,
    NodeTerminalLayer,
  );

const SETTLE_TOPICS = [
  {
    name: "authorization",
    text: "Only an operator may do this: --by operator, or no --by from a terminal, names the operator as git commits; --by machine:<grant> is refused, and without a terminal and without --by the call is refused. It runs on any run whose records exist, an archived run and an unrecorded finding included. A later fate record supersedes it.",
  },
  {
    name: "refusals",
    text: "Every refusal comes before anything is written. When a record fails, the error names the ids that are not recorded, and its next step is the same command for those ids.",
  },
  {
    name: "pull-request",
    text: "When publication.json in the run folder names a pull request (the one phax publish-pr opened, or found on the run branch and recorded) and publish.auto is on, it then posts one comment per finding on the pull request, with the reason or the pointer; it pushes nothing. With publish.auto off, or no pull request yet, nothing leaves the machine. A comment that fails keeps the fates, exits 1 and names the phax finding post retry. The records branch is never pushed.",
  },
  {
    name: "json",
    text: "With --json it prints { run, commit, recorded, findings, pullRequest, next }, where commit is always null because the command makes none. pullRequest is { kind: posted, url, pushed, comments } when phax posted on the pull request, and { kind: not-posted, reason } when it did not. next holds the step that follows, which the text prints too. It is phax finding list while a code-review finding is still open, or phax publish-pr when none is open and the run is in review with no pull request.\n\nThe command exits 1 for a refusal, a git or file failure, a fate that is not recorded and a pull request that is not updated. It exits 2 for an invalid configuration.",
  },
];

const dismissCommand = defineHomeCommand({
  name: "dismiss",
  summary: "Record findings as dismissed",
  help: "phax finding dismiss records each named finding as dismissed on the phax/records/v1 branch, with --why as the reason. Each record is a decided verdict that chooses dismiss and abandons fix and defer. Its case for fixing is the finding's suggestion for a code-review finding, and its message for a compliance finding. It writes one record per id, in the order named.",
  topics: SETTLE_TOPICS,
  examples: ['phax finding dismiss gate-retry F3 --why "the second check guards --resume"'],
  input: { args: SettleArgs, flags: DismissFlags },
  output: reject(FindingFixOutput),
  prompts: (input) => input.flags.by === undefined,
  unprompted: "pass --by",
  answers: settleAnswers,
  run: ({ input, nextFor, preflight }) =>
    Effect.gen(function* () {
      const home = yield* usableHomeOf(preflight, "finding dismiss");
      const config = yield* configured(home);
      const [ref, ...operands] = input.args;
      const answer = yield* dismissFindings({
        ref,
        operands,
        why: input.flags.why,
        by: input.flags.by,
        nowIso: new Date().toISOString(),
        config,
        home,
      }).pipe(Effect.provide(settleLayer(config)));
      return withFollowUps(ref, answer, (states) => settleAnswers.steps(states, nextFor));
    }).pipe(Effect.mapError(exposeMessage)),
  exits: settleExits,
  errors: settleErrors,
  texts: settleTexts("dismiss"),
  next: settleNext,
  render: renderFindingDismiss,
});

const deferCommand = defineHomeCommand({
  name: "defer",
  summary: "Record findings as deferred to a file",
  help: "phax finding defer records each named finding as deferred on the phax/records/v1 branch, with --why as the reason. The finding goes to the tracked file that --to names, such as a brief, a spec or NEXT_STEPS.md. phax reads that path relative to the current directory within its checkout and records it relative to the repository root, and the path must be a file tracked at HEAD. It writes one record per id, in the order named.",
  topics: SETTLE_TOPICS,
  examples: [
    'phax finding defer gate-retry F5 --to docs/briefs/gate-retry-docs.md --why "docs pass after the gate rework"',
  ],
  input: { args: SettleArgs, flags: DeferFlags },
  output: reject(FindingFixOutput),
  prompts: (input) => input.flags.by === undefined,
  unprompted: "pass --by",
  answers: settleAnswers,
  run: ({ input, nextFor, preflight }) =>
    Effect.gen(function* () {
      const home = yield* usableHomeOf(preflight, "finding defer");
      const config = yield* configured(home);
      const [ref, ...operands] = input.args;
      const answer = yield* deferFindings({
        ref,
        operands,
        to: input.flags.to,
        why: input.flags.why,
        by: input.flags.by,
        cwd: process.cwd(),
        nowIso: new Date().toISOString(),
        config,
        home,
      }).pipe(Effect.provide(settleLayer(config)));
      return withFollowUps(ref, answer, (states) => settleAnswers.steps(states, nextFor));
    }).pipe(Effect.mapError(exposeMessage)),
  exits: settleExits,
  errors: settleErrors,
  texts: settleTexts("defer"),
  next: settleNext,
  render: renderFindingDefer,
});

/** A post's answer: the run, what reached its pull request, and the named findings. */
export const FindingPostOutput = Schema.Struct({
  run: Schema.Struct({
    namespace: Schema.String,
    shortName: Schema.String,
    runId: Schema.String,
    state: RunStateSchema,
  }),
  pullRequest: PullRequestPostedOutput,
  pullRequestState: Schema.NullOr(Schema.Literals(["open", "merged"])),
  findings: Schema.Array(
    Schema.Union([CodeReviewFindingEntrySchema, ComplianceFindingEntrySchema]),
  ),
});
export type FindingPostOutput = typeof FindingPostOutput.Type;

const FOUND_BY_TEXT = { recorded: "by recorded sha", key: "by key", "patch-id": "by patch id" };

/**
 * The lines of a post's answer, from the answer alone. On a merged pull request, first where
 * each fixed finding's fix was found, then each comment, saying nothing was pushed.
 */
export function renderFindingPost(answer: FindingPostOutput): string {
  const { pushed, comments, url } = answer.pullRequest;
  if (answer.pullRequestState === "merged") {
    return [
      ...answer.findings.flatMap(({ id, fate, landed }) =>
        fate === "fixed" && landed !== null && landed.status === "found"
          ? [
              `✓ ${id}: ${landed.commit.slice(0, 7)} on ${landed.branch} (${FOUND_BY_TEXT[landed.by]})`,
            ]
          : [],
      ),
      ...comments.map(
        ({ finding }) =>
          `✓ commented ${finding} on ${url} (nothing pushed: the pull request is merged)`,
      ),
    ].join("\n");
  }
  return [
    ...(pushed === null ? [] : [`✓ pushed ${pushed.branch} to ${pushed.remote}`]),
    ...comments.map(({ finding }) => `✓ commented ${finding} on ${url}`),
  ].join("\n");
}

const postCommand = defineHomeCommand({
  name: "post",
  summary: "Post the comments of settled findings on the run's pull request",
  help: "phax finding post posts one comment on the run's pull request for each named finding whose fate is already settled, in the order named. Each comment gives the finding's id, fate, location and message. After them it gives the commit that fixed the finding with its fate key, which is the run id and the finding id, and the branch the finding was found on, when that was found. In place of the commit it gives the reason the finding was dismissed, or the file that takes it over.\n\nWhen the call names a fixed finding, phax first asks GitHub for the pull request's state. When the pull request is closed, the call is refused, so phax pushes and posts nothing. A run whose publication.json names no pull request has nothing to post.",
  topics: [
    {
      name: "pull-request-state",
      text: "Open, phax first pushes the run's branch to publish.remote from the run's final worktree, so the commit the comment names is visible on the pull request; with publish.pushBranch off it pushes nothing. Merged, phax pushes nothing and posts when every named fixed finding's fix is found on the base branch (publish.baseBranch, else main), and otherwise refuses, naming each such finding, where its fix was looked for, and the phax finding fix <run> <id> --commit <sha> retry that records the commit carrying the fix. Name only the dismissed and deferred findings to post theirs, which reach a merged or closed pull request too.",
    },
    {
      name: "non-posting",
      text: "It writes no record, so it never records a fate twice, and it ignores publish.auto: it is an explicit request to post. It is the retry that phax finding fix, dismiss and defer name when they could not update the pull request. The pull request is the one publication.json in the run folder names: the one phax publish-pr opened, or found on the run branch and recorded, a pull request opened by hand included.",
    },
    {
      name: "refusals",
      text: "Every refusal comes before any push or comment: an id the run does not have, a finding that is open or unrecorded (it has no fate to post), a run without a pull request, a fixed finding on a closed pull request, and a fixed finding whose fix is not found on the base branch of a merged pull request. A state query, a push or a comment that fails exits 1, names the ids left and the phax finding post retry; a refused push also says to bring the remote's commits in with git pull --no-rebase.",
    },
    {
      name: "json",
      text: "With --json it prints { run, pullRequest, pullRequestState, findings }, pullRequest being { url, pushed, comments } and pullRequestState open, merged, or null when no fixed finding was named. Exits 1 for a refusal, a git, gh or file failure and a pull request not updated, and 2 for an invalid configuration.",
    },
  ],
  examples: ["phax finding post gate-retry F2", "phax finding post gate-retry F3 F5"],
  input: { args: SettleArgs },
  output: reject(FindingPostOutput),
  answers: withoutSteps("The comments are posted."),
  run: ({ input, preflight }) =>
    Effect.gen(function* () {
      const home = yield* usableHomeOf(preflight, "finding post");
      const config = yield* configured(home);
      const [ref, ...operands] = input.args;
      return yield* postFindings({ ref, operands, config, home }).pipe(
        Effect.provide(
          Layer.mergeAll(
            makeRepoRootedFileSystemLayer(config),
            makeNodeGitLayer({ repoRoot: config.repoRoot }),
            NodeGitHubLayer,
          ),
        ),
      );
    }).pipe(Effect.mapError(exposeMessage)),
  exits: {
    FindingPostRefusedError: 1,
    FindingPullRequestNotUpdatedError: 1,
    FindingRunRefError: 1,
    FindingReviewUnreadableError: 1,
    FindingFateRecordUnreadableError: 1,
    GitError: 1,
    FsError: 1,
    RegistryCorruptionError: 1,
    ConfigValidationError: 2,
  },
  errors: {
    FindingPostRefusedError: MessageFields,
    FindingPullRequestNotUpdatedError: PullRequestNotUpdatedFields,
    FindingRunRefError: MessageFields,
    FindingReviewUnreadableError: MessageFields,
    FindingFateRecordUnreadableError: MessageFields,
    GitError: MessageFields,
    FsError: MessageFields,
    RegistryCorruptionError: MessageFields,
    ConfigValidationError: MessageFields,
  },
  texts: {
    FindingPostRefusedError: (error) => `✗ post refused: ${problemText(error)}`,
    FindingPullRequestNotUpdatedError: problemText,
    FindingRunRefError: (error) => `✗ post refused: ${error.message}`,
    FindingReviewUnreadableError: (error) => `✗ post refused: ${error.message}`,
    FindingFateRecordUnreadableError: (error) => `✗ post refused: ${error.message}`,
    GitError: (error) => `✗ post refused: ${error.message}`,
    FsError: (error) => `✗ post refused: ${error.message}`,
    RegistryCorruptionError: (error) => `✗ post refused: ${error.message}`,
    ConfigValidationError: configProblemText,
  },
  next: {
    ...readNext,
    FindingPostRefusedError: ownNext,
    FindingPullRequestNotUpdatedError: ownNext,
  },
  render: renderFindingPost,
});

export const findingGroup = defineGroup({
  name: "finding",
  summary: "Read the findings of a run's reviews and their fates",
  commands: [listCommand, fixCommand, dismissCommand, deferCommand, postCommand],
});

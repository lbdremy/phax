// `phax artifact new spec|plan <slug>` as the runner reads them. Without `--headless` each writes
// a Draft skeleton and answers its path, kind and lineage; with it, a recorded agent session
// authors the artifact from the `--brief` document, which the runner reads from the file named or
// from stdin (`-`) before anything runs, and the command answers the artifact, its sidecar, its
// commit and its authoring record. The `authoring …` line is said on stdout as the session starts,
// the session's retry warning is a progress line, and the record's and push's warnings are notes.
// A failed session is a declared error with today's lines and code; a failed commit lists the
// artifact and its sidecar it left written.
import { Effect, Result, Layer } from "effect";
import * as Schema from "effect/Schema";
import { authorArtifact, recordPushWarning, recordWarning } from "../../app/authorArtifact.js";
import { type CompletionFlags, createArtifact } from "../../app/createArtifact.js";
import { loadConfig } from "../../app/loadConfig.js";
import { loadModelRouting, loadProviderConfig } from "../../app/loadRouting.js";
import { effectiveStateRoot } from "../../app/projectContext.js";
import { recordsClonePath } from "../../app/recordsSync.js";
import type { ArtifactKind } from "../../domain/artifact/status.js";
import { definedGateProfiles } from "../../domain/gate/gateProfile.js";
import { DoctrineRefusedError, routingRefusedError } from "../../domain/errors.js";
import {
  blankPlanSteps,
  blankSpecSteps,
  decideSteps,
  rerunStep,
  type SessionRerun,
  settledPlanSteps,
  settledSpecSteps,
} from "../../domain/nextSteps/artifactSteps.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { NextStep } from "../../schemas/nextStep.js";
import type { TemplateWord } from "../../domain/nextSteps/step.js";
import { phaxHomeFile } from "../../domain/phaxHome.js";
import { securityFilterFor } from "../../domain/security/capabilities.js";
import { resolveReviewSecurityPolicy } from "../../domain/security/resolveReviewPolicy.js";
import { resolveModel } from "../../domain/routing/resolve.js";
import { makeRootedNodeFileSystemLayer } from "../../infra/fs.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { NodeGitHubLayer } from "../../infra/github.js";
import { NodeTerminalLayer } from "../../infra/terminal.js";
import type { Backend } from "../../ports/backend.js";
import type { GitHub } from "../../ports/github.js";
import { type Effort, resolveAuthoringSelection } from "../../schemas/phaxConfig.js";
import { ProviderVariables, type ProviderVariablesValue } from "../../schemas/providerVariables.js";
import {
  type NextFor,
  noSteps,
  reject,
  type StdinDocument,
  strip,
  withSteps,
  Written,
} from "../commandLibrary/contract/index.js";
import { readAuthoringInstructions } from "../commands/bundledInstructions.js";
import { makeProviderBackendLayer, makeRepoRootedFileSystemLayer } from "../commands/runLayers.js";
import { sessionCauseReport } from "../commands/sessionFailureOutput.js";
import {
  callerPath,
  exposeMessage,
  findGitRoot,
  MessageFields,
  usableHomeOf,
  RecordOutcome,
  recordNotes,
  recordOutcome,
  repoPaths,
  sessionCommandErrors,
  sessionCommandExits,
  sessionCommandNext,
  sessionCommandRefusal,
  sessionCommandTexts,
  sessionConfigRefusal,
  sessionFailure,
  sessionRoutingRefusal,
  writtenRecords,
  defineHomeCommand,
} from "./shared.js";
import type { UsableHome } from "../../app/phaxHome.js";

/** Layers a test swaps for fakes; each defaults to the real adapter. */
export interface ArtifactNewDeps {
  readonly backendLayer?: Layer.Layer<Backend>;
  /** Repo visibility for the records destination policy (transcripts in-repo only). */
  readonly githubLayer?: Layer.Layer<GitHub>;
}

const VALID_EFFORT_VALUES = ["low", "medium", "high"] as const;

function isValidEffort(value: string): value is Effort {
  return (VALID_EFFORT_VALUES as readonly string[]).includes(value);
}

// `artifact new spec` offers neither `--last` nor `--not-last`.
const NO_COMPLETION_FLAGS: CompletionFlags = { last: false, notLast: false };

const SlugArg = reject(
  Schema.Tuple([
    Schema.String.annotate({
      identifier: "slug",
      description: "Slug matching `[a-z0-9]+(-[a-z0-9]+)*`",
    }),
  ]),
);

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(schema);

const headlessFields = {
  headless: optional(
    Schema.Boolean.annotate({
      description:
        "Author from a brief in a recorded agent session instead of a blank skeleton, experimental",
    }),
  ),
  model: optional(
    Schema.String.annotate({
      identifier: "model",
      description: "Override the authoring model, which comes from the config, else the catalog",
    }),
  ),
  effort: optional(
    Schema.String.annotate({
      identifier: "effort",
      description: "Override the authoring effort: low, medium or high",
    }),
  ),
  doctrine: optional(
    Schema.String.annotate({
      identifier: "path",
      description: "Append this doctrine file after the doctrine in force",
    }),
  ),
};

const SpecFlags = reject(Schema.Struct(headlessFields));

const PlanFlags = reject(
  Schema.Struct({
    spec: optional(
      Schema.String.annotate({
        identifier: "path",
        description: "Bind this spec as the plan's source-spec",
      }),
    ),
    last: optional(
      Schema.Boolean.annotate({
        description: "Mark the plan as its spec's last, so that its run completes the spec",
      }),
    ),
    notLast: optional(
      Schema.Boolean.annotate({
        description:
          "Mark that more plans of the spec follow, so that its run leaves the spec live",
      }),
    ),
    ...headlessFields,
  }),
);

/** `--brief <file|->`: the brief's text, read by the runner from the file named or from stdin. */
const BriefStdin = reject(
  Schema.String.annotate({
    identifier: "brief",
    description: "Read the brief from this file, or from stdin with -",
  }),
  { flag: "brief", text: true, valueRequired: true },
);

const BlankOutput = Schema.Struct({
  path: Schema.String,
  kind: Schema.Literals(["spec", "plan"]),
  sourceSpec: Schema.NullOr(Schema.String),
  completesSpec: Schema.NullOr(Schema.Boolean),
  written: Schema.Array(Written),
  next: Schema.Array(NextStep),
});

const HeadlessOutput = Schema.Struct({
  path: Schema.String,
  sidecarPath: Schema.String,
  commit: Schema.Struct({ hash: Schema.String, subject: Schema.String }),
  record: RecordOutcome,
  written: Schema.Array(Written),
  next: Schema.Array(NextStep),
});

/** The states of a new spec, each with the function that builds its steps. */
const newSpecAnswers = withSteps([
  ["skeleton", blankSpecSteps],
  ["open-questions", decideSteps],
  ["no-open-question", settledSpecSteps],
]);

/** The states of a new plan, each with the function that builds its steps. */
const newPlanAnswers = withSteps([
  ["skeleton", blankPlanSteps],
  ["open-questions", decideSteps],
  ["no-open-question", settledPlanSteps],
]);

/** What `artifact new` answers: a blank skeleton, or (with `--headless`) an authored artifact. */
const NewOutput = Schema.Union([BlankOutput, HeadlessOutput]);

type NewOutput = typeof NewOutput.Type;

/** The flags of either kind, as the run reads them. */
interface NewFlags {
  readonly spec?: string;
  readonly last?: boolean;
  readonly notLast?: boolean;
  readonly headless?: boolean;
  readonly model?: string;
  readonly effort?: string;
  readonly doctrine?: string;
}

interface NewContext {
  readonly kind: ArtifactKind;
  readonly slug: string;
  readonly flags: NewFlags;
  readonly brief: StdinDocument | undefined;
  readonly say: (text: string) => Effect.Effect<void>;
  readonly progress: (text: string) => Effect.Effect<void>;
  readonly backendLayer: Layer.Layer<Backend> | undefined;
  readonly githubLayer: Layer.Layer<GitHub> | undefined;
  /** The call's phax home, as the program preflight checked it. */
  readonly home: UsableHome;
  /** The provider variables the command decoded, for the backend's store roots. */
  readonly providerVariables: ProviderVariablesValue;
  /** The steps as the caller can run them. */
  readonly nextFor: NextFor;
}

/** What follows an artifact written by `artifact new <kind>` at `path`, repo-relative: deciding
 *  its open questions, or the kind's steps when it has none. */
function writtenSteps(
  { kind, nextFor }: NewContext,
  path: string,
  written: { readonly kind: "skeleton" } | { readonly open: readonly string[] },
): readonly NextStep[] {
  const step = callerPath(path);
  const state = "kind" in written ? "skeleton" : written.open.length > 0 ? "open" : "settled";
  if (kind === "spec") {
    const calls = {
      skeleton: { skeleton: step },
      open: { "open-questions": step },
      settled: { "no-open-question": { path: step, by: null } },
    } as const;
    return newSpecAnswers.steps(calls[state], nextFor);
  }
  const calls = {
    skeleton: { skeleton: step },
    open: { "open-questions": step },
    settled: { "no-open-question": { path: step, by: null } },
  } as const;
  return newPlanAnswers.steps(calls[state], nextFor);
}

/** The completion flags a plan passes raw: the pairing rule lives in the use case. */
const completionOf = (kind: ArtifactKind, flags: NewFlags): CompletionFlags =>
  kind === "spec"
    ? NO_COMPLETION_FLAGS
    : { last: flags.last === true, notLast: flags.notLast === true };

/** A Draft skeleton, as today: no commit, the file written. */
function createBlank(context: NewContext) {
  return Effect.gen(function* () {
    const { kind, slug, flags } = context;
    const repoRoot = findGitRoot(process.cwd());
    const sourceSpec =
      flags.spec === undefined ? null : repoPaths(flags.spec, repoRoot).repoRelPath;
    const result = yield* createArtifact({
      kind,
      slug,
      sourceSpec,
      completion: completionOf(kind, flags),
      nowIso: new Date().toISOString(),
      repoRoot,
    }).pipe(Effect.provide(makeRootedNodeFileSystemLayer(repoRoot)));
    const output: NewOutput = {
      path: result.path,
      kind,
      sourceSpec: result.sourceSpec,
      completesSpec: result.completesSpec,
      written: yield* writtenRecords([result.path], repoRoot),
      next: writtenSteps(context, result.path, { kind: "skeleton" }),
    };
    return output;
  });
}

/** The call as an authoring session's, to run it again: a brief read from stdin, or not given, is
 *  a missing part. */
function authoringCall({ kind, slug, flags, brief }: NewContext): SessionRerun {
  const completion = completionOf(kind, flags);
  const source: TemplateWord =
    brief?.origin.kind === "file" ? brief.origin.path : [{ missing: "brief" }];
  return {
    command: "new",
    words: () => [
      "artifact",
      "new",
      kind,
      slug,
      ...(flags.spec === undefined ? [] : ["--spec", flags.spec]),
      ...(completion.last ? ["--last"] : []),
      ...(completion.notLast ? ["--not-last"] : []),
      "--headless",
      "--brief",
      source,
      ...(flags.model === undefined ? [] : ["--model", flags.model]),
      ...(flags.effort === undefined ? [] : ["--effort", flags.effort]),
      ...(flags.doctrine === undefined ? [] : ["--doctrine", flags.doctrine]),
    ],
  };
}

/** An artifact authored by a recorded agent session from the brief. */
function author(context: NewContext) {
  return Effect.gen(function* () {
    const { kind, slug, flags, brief } = context;
    const call = authoringCall(context);
    const reportOf = (cause: unknown) => sessionCauseReport(cause, call, "authoring failed: ");
    if (brief === undefined) {
      return yield* Effect.fail(
        sessionCommandRefusal(12, "--brief <file|-> is required with --headless", [
          rerunStep(call, "Author it from a brief"),
        ]),
      );
    }
    if (flags.effort !== undefined && !isValidEffort(flags.effort)) {
      return yield* Effect.fail(
        sessionCommandRefusal(
          1,
          `Invalid --effort value "${flags.effort}". Allowed values: ${VALID_EFFORT_VALUES.join(" | ")}`,
        ),
      );
    }
    const flagEffort = flags.effort;

    const { home } = context;
    const configResult = loadConfig(process.cwd(), home);
    if (Result.isFailure(configResult)) {
      return yield* Effect.fail(sessionConfigRefusal(configResult.failure));
    }
    const config = configResult.success;
    const repoRoot = config.repoRoot;
    const briefPath =
      brief.origin.kind === "file" ? repoPaths(brief.origin.path, repoRoot).repoRelPath : null;
    const sourceSpec =
      flags.spec === undefined ? null : repoPaths(flags.spec, repoRoot).repoRelPath;

    const selection = resolveAuthoringSelection({
      ...(flags.model !== undefined ? { flagModel: flags.model } : {}),
      ...(flagEffort !== undefined ? { flagEffort } : {}),
      configured: kind === "spec" ? config.authoring.spec : config.authoring.plan,
    });

    yield* context.say(`authoring ${kind} ${slug} — ${selection.model} / ${selection.effort}`);

    const fsGitLayer = Layer.mergeAll(
      makeRepoRootedFileSystemLayer(config),
      makeNodeGitLayer(),
      NodeTerminalLayer,
    );
    const routed = yield* Effect.result(
      Effect.all({
        routing: loadModelRouting(home),
        providerConfig: loadProviderConfig(home),
      }).pipe(Effect.provide(fsGitLayer)),
    );
    if (Result.isFailure(routed)) {
      return yield* Effect.fail(sessionRoutingRefusal(routed.failure));
    }
    const { routing, providerConfig } = routed.success;
    const outcome = resolveModel(
      { model: selection.model, effort: selection.effort },
      routing,
      providerConfig,
      securityFilterFor(
        resolveReviewSecurityPolicy({
          mode: config.security.profile,
          worktreePath: repoRoot,
          config: config.security,
        }),
      ),
    );
    // Refused before any session: nothing enabled serves the authoring model.
    if (outcome.kind === "refused") {
      const refused = routingRefusedError(outcome.refusal, phaxHomeFile(home, "providers.json"));
      return yield* Effect.fail(sessionCommandRefusal(1, refused.message));
    }
    const resolution = outcome.resolution;

    const layer = Layer.mergeAll(
      fsGitLayer,
      context.backendLayer ?? makeProviderBackendLayer(providerConfig, context.providerVariables),
      context.githubLayer ?? NodeGitHubLayer,
    );
    const warn = (text: string): void => Effect.runSync(context.progress(text));
    const read = yield* Effect.result(
      readAuthoringInstructions(kind).pipe(Effect.provide(fsGitLayer)),
    );
    if (Result.isFailure(read)) {
      return yield* Effect.fail(yield* sessionFailure(read.failure, reportOf, repoRoot));
    }
    if (Result.isFailure(read.success)) {
      return yield* Effect.fail(
        sessionCommandRefusal(12, `✗ authoring refused: ${read.success.failure}`),
      );
    }
    const instructions = read.success.success;
    const authored = yield* Effect.result(
      authorArtifact({
        kind,
        slug,
        brief: { text: brief.text, path: briefPath },
        sourceSpec,
        completion: completionOf(kind, flags),
        model: selection.model,
        effort: selection.effort,
        resolution,
        instructions,
        doctrinePath:
          flags.doctrine === undefined ? null : repoPaths(flags.doctrine, repoRoot).repoRelPath,
        security: config.security,
        repoRoot,
        stateRoot: effectiveStateRoot(config, home),
        extractPlanModel: config.extractPlanModel,
        extractPlanEffort: config.extractPlanEffort,
        nowIso: new Date().toISOString(),
        records: config.records,
        publishRemote: config.publish.remote,
        architectureProvider: config.architecture !== undefined,
        acceptanceProvider: config.acceptance !== undefined,
        assignmentBounds: config.assignments !== undefined,
        gateProfiles: definedGateProfiles(config.raw, undefined),
        output: { warn },
        ...(config.records.destination.kind === "repo"
          ? { recordsClonePath: recordsClonePath(config.stateRoot, config.namespace) }
          : {}),
      }).pipe(Effect.provide(layer)),
    );
    if (Result.isFailure(authored)) {
      // A refused doctrine is refused input, like a malformed contract: before any session.
      if (authored.failure instanceof DoctrineRefusedError) {
        return yield* Effect.fail(
          sessionCommandRefusal(12, `✗ authoring refused: ${authored.failure.message}`),
        );
      }
      return yield* Effect.fail(yield* sessionFailure(authored.failure, reportOf, repoRoot));
    }
    const { path, sidecarPath, commit, openQuestions, record, recordPush } = authored.success;
    const output: NewOutput = {
      path,
      sidecarPath,
      commit: { hash: commit.hash, subject: commit.subject },
      record: recordOutcome(record, recordPush, {
        warningOf: recordWarning,
        pushWarningOf: recordPushWarning,
        fallback: "authoring record not written",
      }),
      written: yield* writtenRecords([path, sidecarPath], repoRoot),
      next: writtenSteps(context, path, { open: openQuestions }),
    };
    return output;
  });
}

/** The answer's lines, then its steps. */
const renderNew = (value: NewOutput): string =>
  [createdLines(value), stepList(value.next)].join("\n");

/** Today's lines, from the answer alone. */
function createdLines(value: NewOutput): string {
  if ("sidecarPath" in value) {
    const lines = [
      `created ${value.path} (Draft, headless)`,
      `sidecar ${value.sidecarPath}`,
      `commit ${value.commit.hash.slice(0, 7)} — ${value.commit.subject}`,
    ];
    if (value.record.kind === "written") lines.push(`record ${value.record.key}`);
    else if (value.record.kind === "off") lines.push("record off");
    return lines.join("\n");
  }
  if (value.kind === "spec") return `created ${value.path} (Draft)`;
  if (value.sourceSpec === null || value.completesSpec === null) {
    return `created ${value.path} (Draft, source-spec null)`;
  }
  return `created ${value.path} (Draft, source-spec ${value.sourceSpec}, completes-spec ${String(value.completesSpec)})`;
}

const notesOf = (value: NewOutput): string =>
  "sidecarPath" in value ? recordNotes(value.record) : "";

const sentence = (error: { readonly message: string }): string => error.message;

/** The paragraph of the `headless` topic on the doctrine a kind's authoring session follows. */
function doctrineParagraph(kind: ArtifactKind): string {
  const contract = kind === "spec" ? "phax-spec" : "phax-planning";
  const defaultDoctrine = kind === "spec" ? "phax-spec-doctrine" : "phax-planning-doctrine";
  return `With --headless, the session follows phax's ${kind} contract (the ${contract} skill), then one doctrine. The doctrine is the project's .phax/doctrine/${kind}.md when the working tree holds one, and it replaces phax's default ${kind} doctrine (the ${defaultDoctrine} skill) whole. Pass --doctrine <path> to append a doctrine file of the repository after it, under its own heading. Without --headless no session runs, so --doctrine is refused with exit 12. Where a doctrine contradicts the contract, the contract applies. Before any session, phax refuses with exit 12 a doctrine that is empty, that is not a regular file or has a symbolic link on its path, or that cannot be read, and a --doctrine file outside the repository. The authoring record names each doctrine the session followed, with the sha256 of its text.`;
}

// A blank skeleton's refusals are the use case's (exit 12, a read failure 1); an authoring
// session's are the session command's.
const exits = { ArtifactCreationError: 12, FsError: 1, ...sessionCommandExits } as const;
const errors = {
  ArtifactCreationError: MessageFields,
  FsError: MessageFields,
  ...sessionCommandErrors,
} as const;
const texts = {
  ArtifactCreationError: sentence,
  FsError: sentence,
  ...sessionCommandTexts,
} as const;
const next = { ArtifactCreationError: noSteps, FsError: noSteps, ...sessionCommandNext } as const;

/** One call of `artifact new <kind>`: a skeleton, or an authored artifact with `--headless`. */
function runNew(context: NewContext) {
  return Effect.gen(function* () {
    if (context.flags.headless === true) return yield* author(context);
    if (context.flags.doctrine !== undefined) {
      const problem = "--doctrine needs --headless: without a session, no one reads the doctrine";
      return yield* Effect.fail(
        sessionCommandRefusal(
          12,
          `${problem}\nhelp: add \`--headless --brief <file|->\`, or leave out \`--doctrine\``,
          [rerunStep(authoringCall(context), "Author it in a session, from a brief")],
          problem,
        ),
      );
    }
    return yield* createBlank(context);
  }).pipe(Effect.mapError(exposeMessage));
}

export function makeArtifactNewSpecCommand(deps: ArtifactNewDeps = {}) {
  return defineHomeCommand({
    name: "spec",
    summary: "Create a Draft spec at docs/specs/<YYMMDDHHMM>-<slug>.md",
    help: "phax artifact new spec creates a Draft spec at docs/specs/<YYMMDDHHMM>-<slug>.md. The spec is a skeleton with only a frontmatter, which holds status, date, audience and scope. The slug must match `[a-z0-9]+(-[a-z0-9]+)*`.\n\nThe command writes the new spec file and does not commit it. Transition commands such as phax artifact approve commit, but creation does not.",
    topics: [
      {
        name: "headless",
        text:
          "Pass --headless --brief <file|-> (experimental) to author the spec itself instead of writing a blank skeleton: phax spawns a recorded agent session with the phax-spec skill and the spec document JSON Schema, accepts a schema-valid document as the session's only output, renders it to the canonical Markdown, and writes the rendered spec plus its JSON sidecar. --model and --effort override the resolved authoring model/effort (flag, then phax.json's authoring.spec, then the catalog default). Side effects: spawns a provider session; on success, writes and commits the spec and its sidecar in one commit; nothing lands on a refusal or an invalid session result. When records are configured, every session that ran — committed or failed — writes one authoring record (key authoring/<YYMMDDHHMM>-<slug>) on phax/records/v1, and `phax records explain <commit>` resolves it through the artifact commit's Authoring-Id trailer.\n\n" +
          doctrineParagraph("spec"),
      },
    ],
    examples: [
      "phax artifact new spec plan-prune",
      "phax artifact new spec plan-prune --headless --brief brief.md",
    ],
    input: { args: SlugArg, flags: SpecFlags, stdin: BriefStdin, env: strip(ProviderVariables) },
    output: reject(NewOutput),
    answers: newSpecAnswers,
    run: ({ input, document, nextFor, say, progress, preflight }) =>
      Effect.flatMap(usableHomeOf(preflight, "artifact new spec"), (home) =>
        runNew({
          nextFor,
          kind: "spec",
          slug: input.args[0],
          flags: input.flags,
          brief: input.stdin === undefined ? undefined : document,
          say,
          progress,
          backendLayer: deps.backendLayer,
          githubLayer: deps.githubLayer,
          home,
          providerVariables: input.env,
        }),
      ),
    exits,
    errors,
    texts,
    next,
    render: renderNew,
    notes: notesOf,
  });
}

export function makeArtifactNewPlanCommand(deps: ArtifactNewDeps = {}) {
  return defineHomeCommand({
    name: "plan",
    summary: "Create a Draft plan at docs/plans/<YYMMDDHHMM>-<slug>-plan.md",
    help: "phax artifact new plan creates a Draft plan at docs/plans/<YYMMDDHHMM>-<slug>-plan.md. The plan is a skeleton with only a frontmatter, which holds status and source-spec, and completes-spec when a spec is bound. The slug must match `[a-z0-9]+(-[a-z0-9]+)*`.\n\nThe command writes the new plan file and does not commit it. Transition commands such as phax artifact approve commit, but creation does not.",
    topics: [
      {
        name: "source-spec",
        text: "Pass --spec <path> to bind an existing spec as the plan's source-spec; the path must classify as a spec (live or archived), exist, and pass artifact validation. With --spec, pass exactly one of --last or --not-last: --last writes completes-spec: true (this plan is the spec's last, and its run completes the spec), --not-last writes completes-spec: false (more plans of the spec follow, and its run leaves the spec live). Every plan of a spec except the last says --not-last; no default is ever inferred. Without --spec, source-spec is written as null with no completes-spec, and both flags are refused.",
      },
      {
        name: "headless",
        text:
          "Pass --headless --brief <file|-> (experimental) to author the plan itself instead of writing a blank skeleton: phax spawns a recorded agent session with the phax-planning skill and the plan document JSON Schema (the extracted-plan shape plus informational content), accepts a schema-valid document as the session's only output, renders it to the phax-planning Markdown shape, writes the rendered plan plus its JSON sidecar, and seeds the extraction cache so phax run never re-extracts it. --model and --effort override the resolved authoring model/effort (flag, then phax.json's authoring.plan, then the catalog default). Side effects: spawns a provider session; on success, writes and commits the plan and its sidecar in one commit and seeds the extraction cache; nothing lands on a refusal or an invalid session result. When records are configured, every session that ran — committed or failed — writes one authoring record (key authoring/<YYMMDDHHMM>-<slug>) on phax/records/v1, and `phax records explain <commit>` resolves it through the artifact commit's Authoring-Id trailer.\n\n" +
          doctrineParagraph("plan"),
      },
    ],
    examples: [
      "phax artifact new plan plan-prune-store --spec docs/specs/2609091412-plan-prune.md --not-last",
      "phax artifact new plan plan-prune-cli --spec docs/specs/2609091412-plan-prune.md --last",
      "phax artifact new plan catalog-refresh",
      "phax artifact new plan plan-prune --headless --brief brief.md --spec docs/specs/2609091412-plan-prune.md --last",
    ],
    input: { args: SlugArg, flags: PlanFlags, stdin: BriefStdin, env: strip(ProviderVariables) },
    output: reject(NewOutput),
    answers: newPlanAnswers,
    run: ({ input, document, nextFor, say, progress, preflight }) =>
      Effect.flatMap(usableHomeOf(preflight, "artifact new plan"), (home) =>
        runNew({
          nextFor,
          kind: "plan",
          slug: input.args[0],
          flags: input.flags,
          brief: input.stdin === undefined ? undefined : document,
          say,
          progress,
          backendLayer: deps.backendLayer,
          githubLayer: deps.githubLayer,
          home,
          providerVariables: input.env,
        }),
      ),
    exits,
    errors,
    texts,
    next,
    render: renderNew,
    notes: notesOf,
  });
}

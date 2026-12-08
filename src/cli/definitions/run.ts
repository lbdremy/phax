// `phax run [short-name] --plan <path>` as the runner reads it: extract the plan (or read its
// cached extraction), check it, then run every phase, or with --dry-run print what the run would
// do. Its progress is written as it happens: `using cached extraction` and `Run: <q>` said
// (stdout at once, note lines under --json), extract warnings, the unsafe-mode box and the
// renamed-run warning as progress (stderr at once, note lines under --json), and the telemetry's
// lines through the same OutputPort. It answers the outcome runOutcome.ts describes: a dry run, a
// run in review, a stop (13) or a pause, whose code a verdict reads from it. A refusal before the
// run starts, or a failure outside a pause, is a declared error with today's code and sentence.
// `--hold [selection]` keeps its optional value; `--verbose` and `--trace` are the program's
// options.
//
// The definition reads plan.md and the registry directly, as runRun did: its entry in the
// architectural guard's direct-I/O allowlist says so.
import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { Effect, Result, type Layer } from "effect";
import * as Schema from "effect/Schema";
import { checkPlanRunnable } from "../../app/artifactStatus.js";
import { buildDryRunReport } from "../../app/dryRun.js";
import { executePlan } from "../../app/executePlan.js";
import { loadConfigFromMainCheckout } from "../../app/loadConfig.js";
import { loadOrExtractPlan } from "../../app/loadOrExtractPlan.js";
import { loadTelemetryConfig } from "../../app/loadTelemetryConfig.js";
import type { UsableHome } from "../../app/phaxHome.js";
import { withRunLock } from "../../app/lock.js";
import { type PlanLink, resolvePlanLink } from "../../app/planLink.js";
import { createRunFolder, type RunRecording } from "../../app/runFolder.js";
import {
  type FreshRunClearance,
  freshRunPreflight,
  runnablePlanChecks,
} from "../../app/runPreflight.js";
import type { RunId, ShortName } from "../../domain/branded.js";
import {
  AwaitingReviewStopError,
  ConfigValidationError,
  GateProfileUndefinedError,
  InvalidShortNameError,
  PlanStaleError,
  PlanStalenessReadError,
  RateLimitError,
  RunsFromMissingError,
  ShortNameMismatchError,
  SkillEditConsentError,
  SkillEditProtectedError,
  UsageLimitError,
} from "../../domain/errors.js";
import { type HoldRequest, parseHoldValue } from "../../domain/hold.js";
import { DEFAULT_PROVIDER_CONFIG } from "../../domain/routing/defaults.js";
import {
  type NonEmptyArray,
  parseProviderPriority,
} from "../../domain/routing/priorityOverride.js";
import type { ProviderId } from "../../domain/routing/types.js";
import { nextAvailableShortName, runKey } from "../../domain/runRef.js";
import type { SecurityMode } from "../../domain/security/types.js";
import { makeRootedNodeFileSystemLayer } from "../../infra/fs.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { NodeShellLayer } from "../../infra/shell.js";
import type { Backend } from "../../ports/backend.js";
import type { GitHub } from "../../ports/github.js";
import type { OutputPort } from "../../ports/output.js";
import type { Shell } from "../../ports/shell.js";
import { NoopSystemTelemetryLayer } from "../../ports/systemTelemetry.js";
import type { PhaxPlan } from "../../schemas/phaxPlan.js";
import { readRegistryFile } from "../../schemas/persisted.js";
import { ProviderVariables, type ProviderVariablesValue } from "../../schemas/providerVariables.js";
import { OptionalValueAnnotationId, reject, strip } from "../commandLibrary/contract/index.js";
import { readBundledReviewSkillForRun } from "../commands/bundledReviewSkill.js";
import { configErrorText } from "../commands/reportConfigError.js";
import {
  buildSystemTelemetryLayer,
  exitCodeForError,
  makeRepoRootedFileSystemLayer,
  provideRunLayers,
} from "../commands/runLayers.js";
import {
  isSessionFailureError,
  renderSessionFailure,
  retryCommandLine,
  splitFollowUps,
} from "../commands/sessionFailureOutput.js";
import { readPackageVersion } from "../commands/usage.js";
import { clearRunInterruptContext, setRunInterruptContext } from "../interruptHandler.js";
import {
  completionsValue,
  dryRunReportValue,
  failureLines,
  outcomeNotes,
  outputPortOf,
  pauseOf,
  renderOutcome,
  RunAnswer,
  type RunCommandError,
  runError,
  runErrorOf,
  runErrors,
  runExits,
  runTexts,
  runVerdicts,
  stoppedOutcome,
} from "./runOutcome.js";
import { usableHomeOf, ShortNameArg, defineHomeCommand } from "./shared.js";

/** Layers a test swaps for fakes; each defaults to the real adapter. */
export interface RunDeps {
  readonly backendLayer?: Layer.Layer<Backend>;
  readonly githubLayer?: Layer.Layer<GitHub>;
  readonly shellLayer?: Layer.Layer<Shell>;
}

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(schema);

const RunFlags = reject(
  Schema.Struct({
    plan: Schema.String.annotate({
      identifier: "path",
      description: "Path to the plan.md file to extract from",
    }),
    allowDirty: optional(
      Schema.Boolean.annotate({ description: "Allow starting when the working tree is dirty" }),
    ),
    providerPriority: optional(
      Schema.String.annotate({
        identifier: "list",
        description: "Comma-separated provider priority override (e.g. mistral-vibe,claude-code)",
      }),
    ),
    dryRun: optional(
      Schema.Boolean.annotate({
        description: "Preview only — extracts the plan but performs no run actions",
      }),
    ),
    security: optional(
      Schema.String.annotate({
        identifier: "mode",
        description: "Security mode override (secure|unsafe|isolated, overrides config default)",
      }),
    ),
    refresh: optional(
      Schema.Boolean.annotate({
        description: "Re-extract the plan even if a cached extraction exists",
      }),
    ),
    allowSkillEdits: optional(
      Schema.Boolean.annotate({
        description: "Allow phases to edit the .claude/skills files the plan declares",
      }),
    ),
    hold: Schema.optionalKey(Schema.Union([Schema.Literal(true), Schema.String])).annotateKey({
      identifier: "selection",
      description:
        "Stop for review once these headless phases commit: no value for every phase but the final one, acceptance, or phase ids such as phase-02,phase-04",
      [OptionalValueAnnotationId]: true,
    }),
  }),
);

type RunFlagValues = typeof RunFlags.contract.Type;

/** The `phax run` command line these flags were parsed from, for a retry hint. */
function runRetryCommand(shortName: string | undefined, flags: RunFlagValues): string {
  return retryCommandLine([
    "run",
    ...(shortName === undefined ? [] : [shortName]),
    "--plan",
    flags.plan,
    ...(flags.allowDirty === true ? ["--allow-dirty"] : []),
    ...(flags.providerPriority === undefined
      ? []
      : ["--provider-priority", flags.providerPriority]),
    ...(flags.dryRun === true ? ["--dry-run"] : []),
    ...(flags.security === undefined ? [] : ["--security", flags.security]),
    ...(flags.refresh === true ? ["--refresh"] : []),
    ...(flags.allowSkillEdits === true ? ["--allow-skill-edits"] : []),
    ...(flags.hold === undefined ? [] : flags.hold === true ? ["--hold"] : ["--hold", flags.hold]),
  ]);
}

function readRegistrySync(stateRoot: string) {
  try {
    const path = join(stateRoot, "registry.json");
    const raw = JSON.parse(readFileSync(path, "utf8")) as unknown;
    const decoded = readRegistryFile(path, raw);
    return Result.isSuccess(decoded) ? decoded.success : { runs: [] };
  } catch {
    return { runs: [] };
  }
}

// Collision detection is scoped to the namespace via the registry (covering
// archived runs) and additionally guards against any existing bare folder.
function ensureUniqueShortName(stateRoot: string, namespace: string, base: ShortName): ShortName {
  const registry = readRegistrySync(stateRoot);
  const runsDir = join(stateRoot, "runs");
  const isUsed = (name: string): boolean =>
    registry.runs.some((r) => r.namespace === namespace && r.shortName === name) ||
    existsSync(join(runsDir, name));
  return nextAvailableShortName(base, isUsed);
}

const VALID_SECURITY_MODES: SecurityMode[] = ["secure", "unsafe", "isolated"];

function resolveSecurityMode(
  flagMode: string | undefined,
  configMode: SecurityMode,
): SecurityMode | null {
  if (flagMode !== undefined) {
    // Validate the flag value
    if (VALID_SECURITY_MODES.includes(flagMode as SecurityMode)) {
      return flagMode as SecurityMode;
    }
    return null;
  }
  return configMode;
}

const UNSAFE_WARNING = [
  "",
  "┌─────────────────────────────────────────────────────────────┐",
  "│  ⚠️  UNSAFE MODE — HOST UNRESTRICTED                               │",
  "│                                                                 │",
  "│  Running in unsafe mode grants the agent full host access:     │",
  "│    • Full filesystem read/write (including ~/.ssh, /etc)       │",
  "│    • Unrestricted network access                               │",
  "│    • MCP servers can connect to any endpoint                  │",
  "│    • Shell commands run with full user permissions             │",
  "│                                                                 │",
  "│  THIS IS NOT RECOMMENDED for untrusted prompts or code.        │",
  "│  Use --security secure (the default) for provider-native      │",
  "│  sandboxing, or wait for the future external-sandbox mode.     │",
  "│                                                                 │",
  "│  Set security.profile in phax.json to change the default.       │",
  "└─────────────────────────────────────────────────────────────┘",
  "",
].join("\n");

interface RunCall {
  readonly shortNameArg: string | undefined;
  readonly flags: RunFlagValues;
  readonly verbose: boolean;
  readonly trace: boolean;
  readonly say: (text: string) => Effect.Effect<void>;
  readonly progress: (text: string) => Effect.Effect<void>;
  /** The call's phax home, as the program preflight checked it. */
  readonly home: UsableHome;
  /** The provider variables the command decoded, for the backend's store roots. */
  readonly providerVariables: ProviderVariablesValue;
}

/** A refusal before the run starts: its code and its lines. */
const refuse = (code: number, lines: string | ReadonlyArray<string>) =>
  Effect.fail(runError(code, lines));

type PlanCheckRefusal =
  | PlanStaleError
  | PlanStalenessReadError
  | ShortNameMismatchError
  | InvalidShortNameError
  | GateProfileUndefinedError;

const isPlanCheckRefusal = (err: Error): err is PlanCheckRefusal =>
  err instanceof PlanStaleError ||
  err instanceof PlanStalenessReadError ||
  err instanceof ShortNameMismatchError ||
  err instanceof InvalidShortNameError ||
  err instanceof GateProfileUndefinedError;

/** A plan check's refusal, as `phax run` and its dry run print it. */
function planCheckRefusal(err: PlanCheckRefusal): RunCommandError {
  if (err instanceof PlanStalenessReadError) {
    return runError(exitCodeForError(err), `phax run refused: ${err.message}`);
  }
  // On a fresh run the shared set resolves the same declared profile the plan checks did, so
  // an undefined one is always the plan's declaration.
  if (err instanceof GateProfileUndefinedError) {
    return runError(exitCodeForError(err), [
      err.message,
      "  the plan declares it under ## Gate profile; no worktree was created",
    ]);
  }
  return runError(exitCodeForError(err), err.message);
}

/** A fresh run's clearance refused: its code and its lines. */
function freshRunRefusal(err: Error): RunCommandError {
  if (isPlanCheckRefusal(err)) return planCheckRefusal(err);
  if (
    err instanceof SkillEditConsentError ||
    err instanceof SkillEditProtectedError ||
    err instanceof RunsFromMissingError
  ) {
    return runError(exitCodeForError(err), err.message);
  }
  if (err instanceof ConfigValidationError) {
    return runError(2, `Failed to load routing config: ${err.message}`);
  }
  return runError(exitCodeForError(err), `phax run failed: ${err.message}`);
}

function runRunCommand(call: RunCall, deps: RunDeps): Effect.Effect<RunAnswer, RunCommandError> {
  return Effect.gen(function* () {
    const { flags } = call;
    const out: OutputPort = outputPortOf(call);
    const telemetryOptions = { verbose: call.verbose, trace: call.trace };
    // The hold's value is read before the config or the plan is, so a malformed
    // one is refused with nothing else done.
    let holdRequest: HoldRequest = { kind: "none" };
    if (flags.hold !== undefined) {
      const parsedHold = parseHoldValue(flags.hold);
      if (Result.isFailure(parsedHold)) return yield* refuse(1, parsedHold.failure);
      holdRequest = parsedHold.success;
    }

    const cwd = process.cwd();
    const planMdPath = resolve(cwd, flags.plan);

    const { home } = call;
    // The main checkout's phax.json and phax.local.json, wherever the run is invoked: the run
    // folder keeps them as the run's configuration snapshot.
    const configResult = loadConfigFromMainCheckout(cwd, home);
    if (Result.isFailure(configResult))
      return yield* refuse(2, configErrorText(configResult.failure));
    const loaded = configResult.success;
    const { config } = loaded;

    const telemetryConfigResult = loadTelemetryConfig(home);
    if (Result.isFailure(telemetryConfigResult)) {
      return yield* refuse(2, configErrorText(telemetryConfigResult.failure));
    }
    const telemetryEnabled = telemetryConfigResult.success.enabled;

    // Resolve effective security mode: CLI flag overrides config
    const effectiveSecurityMode = resolveSecurityMode(flags.security, config.security.profile);
    if (effectiveSecurityMode === null) {
      return yield* refuse(
        2,
        `Invalid security mode "${flags.security}". Must be one of: secure, unsafe, isolated`,
      );
    }
    // Handle isolated mode (stub - not yet available)
    if (effectiveSecurityMode === "isolated") {
      return yield* refuse(
        2,
        "External sandbox mode is planned but not available yet. Use 'secure' for provider-native restrictions or 'unsafe' for host-unrestricted execution.",
      );
    }
    if (effectiveSecurityMode === "unsafe") {
      yield* call.progress(UNSAFE_WARNING);
    }

    let priorityOverride: NonEmptyArray<ProviderId> | undefined;
    if (flags.providerPriority !== undefined) {
      const parsed = parseProviderPriority(flags.providerPriority);
      if (!parsed.ok) return yield* refuse(2, parsed.error);
      priorityOverride = parsed.value;
    }

    // A plan outside this repository may be the artifact of a process repository that links
    // this one: it is then gated as that repository's plan. Anything else stays loose.
    const planLinkResult = yield* Effect.result(
      resolvePlanLink({ runRepoRoot: config.repoRoot, planAbsolute: planMdPath }).pipe(
        Effect.provide(makeRepoRootedFileSystemLayer(config)),
        Effect.provide(makeNodeGitLayer()),
      ),
    );
    if (Result.isFailure(planLinkResult)) {
      const err = planLinkResult.failure;
      return yield* refuse(
        err instanceof ConfigValidationError ? 2 : exitCodeForError(err),
        `phax run refused: ${err.message}`,
      );
    }
    const planLink: PlanLink = planLinkResult.success;

    // Gate on the plan's lifecycle status before wiring extraction. If the file
    // itself is unreadable, skip the gate and let loadOrExtractPlan's existing
    // error path report it — this gate must not invent a new missing-file error.
    let planMdForGate: string | undefined;
    try {
      planMdForGate = readFileSync(planMdPath, "utf8");
    } catch {
      // Unreadable plan file — defer to loadOrExtractPlan's error handling below.
    }
    if (planMdForGate !== undefined) {
      // checkPlanRunnable's location check matches repo-relative POSIX prefixes
      // (docs/plans/...), so normalize the absolute plan path against the repo
      // root before handing it over — otherwise the location guard never fires.
      const planRepoRel = relative(config.repoRoot, planMdPath).split(sep).join("/");
      const runnable = checkPlanRunnable(
        planMdForGate,
        planLink.kind === "linked" ? planLink.planPath : planRepoRel,
      );
      if (Result.isFailure(runnable)) {
        return yield* refuse(exitCodeForError(runnable.failure), runnable.failure.message);
      }
    }

    // Extract plan.md → PhaxPlan via Claude (or return from cache). The result
    // is never persisted in the user's repo — `createRunFolder` snapshots it
    // under ~/.phax/runs/.
    const extractEffect = loadOrExtractPlan({
      planMdPath,
      model: config.extractPlanModel,
      effort: config.extractPlanEffort,
      stateRoot: config.stateRoot,
      nowIso: new Date().toISOString(),
      refresh: flags.refresh,
    });
    // We don't yet know the shortName (it comes out of extraction), so use a
    // placeholder telemetry layer for the extract step, then rebuild under the
    // real run folder for execute.
    const extractTelemetryLayer = telemetryEnabled
      ? buildSystemTelemetryLayer(
          telemetryOptions,
          join(config.stateRoot, "extract-semantic.jsonl"),
          out,
          "extract-plan" as unknown as RunId,
        )
      : NoopSystemTelemetryLayer;
    const extracted = yield* Effect.result(
      provideRunLayers(
        extractEffect,
        config,
        extractTelemetryLayer,
        DEFAULT_PROVIDER_CONFIG,
        call.providerVariables,
        deps,
      ),
    );
    if (Result.isFailure(extracted)) {
      const err = extracted.failure;
      if (err instanceof RateLimitError || err instanceof UsageLimitError) {
        return yield* refuse(exitCodeForError(err), [
          `Plan extraction paused: ${err.message}`,
          ...renderSessionFailure(err, null).slice(1),
        ]);
      }
      if (isSessionFailureError(err)) {
        return yield* refuse(
          exitCodeForError(err),
          renderSessionFailure(err, runRetryCommand(call.shortNameArg, flags)),
        );
      }
      return yield* refuse(
        exitCodeForError(err),
        `Plan extraction failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    const { plan, warnings, fromCache } = extracted.success;
    if (fromCache) yield* call.say("using cached extraction");
    for (const w of warnings) yield* call.progress(`extract warning: ${w}`);
    const planMd = readFileSync(planMdPath, "utf8");

    // The plan checks (staleness, short name, declared gate profile) are the app's: the dry run
    // runs them alone, the run as the first steps of its clearance. A linked plan's staleness is
    // read in its process repository, any other's in this one.
    const planRepoRel = relative(config.repoRoot, planMdPath).split(sep).join("/");
    const planChecks = {
      plan,
      planMd,
      config,
      planLink,
      planRepoRelPath: planRepoRel,
      shortNameArg: call.shortNameArg,
      stalenessFileSystem:
        planLink.kind === "linked"
          ? makeRootedNodeFileSystemLayer(planLink.processRoot)
          : makeRepoRootedFileSystemLayer(config),
    };

    if (flags.dryRun === true) {
      const checked = yield* Effect.result(
        runnablePlanChecks(planChecks).pipe(Effect.provide(makeNodeGitLayer())),
      );
      if (Result.isFailure(checked)) return yield* Effect.fail(planCheckRefusal(checked.failure));
      const report = buildDryRunReport(
        plan,
        config,
        plan.run.gateProfile,
        priorityOverride !== undefined ? [...priorityOverride] : undefined,
        effectiveSecurityMode,
        flags.allowSkillEdits ?? false,
        holdRequest,
      );
      const answer: RunAnswer = {
        qualifiedName: report.qualifiedName,
        crossProject: false,
        outcome: { kind: "dry-run", report: dryRunReportValue(report) },
      };
      return answer;
    }

    const namespace = config.namespace;

    // Run every run-independent preflight before the run is named or any state is
    // written: a refused run must not leave a run folder, registry entry, branch
    // or telemetry file holding the slug.
    const preflightResult = yield* Effect.result(
      freshRunPreflight({
        ...planChecks,
        planPath: flags.plan,
        namespace,
        allowSkillEdits: flags.allowSkillEdits ?? false,
        allowDirty: flags.allowDirty ?? false,
        hold: holdRequest,
        priorityOverride,
        home,
        securityMode: effectiveSecurityMode,
      }).pipe(
        Effect.provide(makeRepoRootedFileSystemLayer(config)),
        Effect.provide(makeNodeGitLayer()),
        Effect.provide(deps.shellLayer ?? NodeShellLayer),
      ),
    );
    if (Result.isFailure(preflightResult)) {
      return yield* Effect.fail(freshRunRefusal(preflightResult.failure));
    }
    const clearance: FreshRunClearance = preflightResult.success;
    const { cleared, hold } = clearance;

    // The slug may already name an existing run (in this namespace); bump it so
    // we never clobber a prior run. Uniqueness is scoped to the namespace via the
    // registry (covering archived runs), plus a bare-folder check for the interim.
    const shortName = ensureUniqueShortName(config.stateRoot, namespace, clearance.shortName);
    const runPlan: PhaxPlan =
      shortName === clearance.shortName
        ? plan
        : { ...plan, run: { ...plan.run, shortName, branch: `phax/${shortName}` } };
    if (shortName !== clearance.shortName) {
      yield* call.progress(
        `Run "${runKey(namespace, clearance.shortName)}" already exists; using "${runKey(namespace, shortName)}" instead.`,
      );
    }
    const qualifiedName = runKey(namespace, shortName);
    yield* call.say(`Run: ${qualifiedName}`);

    const runFolder = join(config.stateRoot, "runs", qualifiedName);
    const telemetryLayer = telemetryEnabled
      ? buildSystemTelemetryLayer(
          telemetryOptions,
          join(runFolder, "semantic.jsonl"),
          out,
          shortName as unknown as RunId,
        )
      : NoopSystemTelemetryLayer;

    // What the run records about how it starts: the effective security mode and provider
    // priority, each from its flag or else from the configuration and the home's routing table
    // (cleared.routing carries the flag's priority when one was given).
    const recording: RunRecording = {
      security: {
        mode: effectiveSecurityMode,
        source: flags.security === undefined ? "config" : "flag",
      },
      providerPriority:
        priorityOverride === undefined
          ? { providers: cleared.routing.providerPriority, source: "model-routing" }
          : { providers: priorityOverride, source: "flag" },
    };

    setRunInterruptContext(shortName, namespace, config.stateRoot, (text) => out.warn(text));
    const program = withRunLock(
      qualifiedName,
      createRunFolder(
        shortName,
        planMd,
        runPlan,
        config,
        recording,
        planRepoRel,
        flags.allowSkillEdits ?? false,
        hold,
        loaded,
      ).pipe(
        Effect.flatMap(({ runPath, runId }) =>
          Effect.flatMap(readBundledReviewSkillForRun(config, out), (bundledReviewSkill) =>
            executePlan({
              bundledReviewSkill,
              cleared,
              shortName,
              // The run's identity, bumped with its short name: the plan was cleared before.
              branch: runPlan.run.branch,
              namespace,
              config,
              home,
              runPath,
              runId,
              phaxVersion: readPackageVersion(),
              output: out,
              securityMode: effectiveSecurityMode,
              allowSkillEdits: flags.allowSkillEdits ?? false,
              verbose: call.verbose,
              planRepoRelPath: planRepoRel,
            }),
          ),
        ),
      ),
    );
    const result = yield* Effect.result(
      provideRunLayers(
        program,
        config,
        telemetryLayer,
        cleared.providerConfig,
        call.providerVariables,
        deps,
      ),
    ).pipe(Effect.ensuring(Effect.sync(clearRunInterruptContext)));

    if (Result.isFailure(result)) {
      const { cause: err, followUps } = splitFollowUps(result.failure);
      if (err instanceof AwaitingReviewStopError) {
        const answer: RunAnswer = {
          qualifiedName,
          crossProject: false,
          outcome: stoppedOutcome(err),
        };
        return answer;
      }
      const pause = pauseOf(err, {
        qualifiedName,
        shortName,
        runFolder,
        providerPriority: flags.providerPriority ?? null,
        limitVerb: "paused",
      });
      if (pause !== null) {
        const answer: RunAnswer = { qualifiedName, crossProject: false, outcome: pause };
        return answer;
      }
      // A failure outside a pause (a stop's close, for one) keeps the
      // invoked command as its retry hint.
      return yield* Effect.fail(
        runErrorOf(
          err,
          failureLines(
            err,
            followUps,
            "phax run failed",
            runRetryCommand(call.shortNameArg, flags),
          ),
          shortName,
        ),
      );
    }

    const execResult = result.success;
    const answer: RunAnswer = {
      qualifiedName,
      crossProject: false,
      outcome: {
        kind: "review_open",
        phaseCount: execResult.completedPhaseCount,
        pullRequest: execResult.prUrl ?? null,
        completions: completionsValue(execResult.artifactCompletions),
        finalReport: join(runFolder, "final-report.md"),
        ...(planLink.kind === "linked" ? { processPlanPath: planLink.planPath } : {}),
      },
    };
    return answer;
  });
}

const RUN_HELP =
  "Extracts a plan from the plan.md given by --plan, creates a run entry in the registry, and executes each phase sequentially in its own Git worktree using the configured AI agent.\n\nSide effects: creates worktrees, commits files, writes to ~/.phax/runs/.";

const RUN_TOPICS = [
  {
    name: "gates",
    text: "Each phase runs its gate profile's every-phase steps after execution; the final phase also runs the profile's terminal steps. Each step's surface (local, structural, or product) is recorded per phase and the run's verified surfaces are reported at run end.\n\nA gate step with \"output\": \"gate-report\" is judged from the gate report it prints on stdout, saved as checks-attempt-NN.report-SS.json beside the attempt's log: a checked report with any finding fails the step whatever the exit code, and one with no finding passes it on exit 0; the fix prompt lists each finding with its rule, location, message, related locations and guide. A refused report stops the phase without a fix attempt and exits 4, naming the step, the reason and the remedy; the phase pauses as on gates_exhausted and phax resume runs the gate again with the full fix budget. Anything else is a broken step that gets the raw-log fix prompt. Review notes in a checked report fail nothing and go to the review handoff's Review notes section, never to the agent.",
  },
  {
    name: "acceptance",
    text: 'Acceptance step: at the gate of an acceptance phase and of the phase that passes it, after every configured step passed, phax runs the acceptance provider (phax.json "acceptance": { "command" }). The command is split on whitespace and run without a shell, in the phase worktree before the commit, under a 120 s limit. It reads one acceptance-request on stdin, {$schema, verdict, phase, acceptancePhase, base, files}, where verdict is "authored" for the acceptance phase and "passed" for the passing phase, which also carries acceptanceCommit; phax saves it as checks-attempt-NN.acceptance-request.json beside the attempt\'s log. The provider prints a gate report on stdout, judged as a report step and saved as report-SS: findings go to the fix loop, a refused report stops the phase and exits 4, and a provider that cannot be spawned, times out or prints nothing usable fails the step. The step is recorded under the acceptance surface. A passing phase whose acceptance phase was skipped (it produced no changes, so it noted no commit) is refused before its agent runs, with exit 11, and the run fails. A committed acceptance phase is not reset. An acceptance step that exhausts the fix loop or refuses pauses the run with exit 4, and the next steps name both phax resume <run> and the --skip-acceptance correction for a wrong acceptance test.\n\nThe preflight also checks the plan\'s acceptance phases: a malformed declaration, a broken pair, or an acceptance phase with no "acceptance" provider configured refuses before the run is named, with exit 11 and "Acceptance preflight failed". The provider is never spawned by the preflight.',
  },
  {
    name: "extraction",
    text: "Extraction results are cached by content hash under ~/.phax/cache/plans/; a repeated run of the same plan.md reuses the cached extraction without calling the LLM again. Use --refresh to force a fresh extraction.",
  },
  {
    name: "assignment",
    text: 'The start preflight also holds every phase to the owner\'s assignment bounds (phax.json "assignments"): a bound that names an unknown model or effort, or a phase that departs from its governing bound without an **Assignment reason:** line, refuses before the run is named, with exit 11 and "Assignment preflight failed". A part bound makes the preflight run the architecture provider.',
  },
  {
    name: "interactive",
    text: "A phase the plan declares interactive (`**Mode:** interactive`) stops the run. phax sets the phase up like any phase, writes the seed into .phax-context/ and runs one read-only first turn, then leaves the run in awaiting_review, writes review-stop.json in the run folder and exits 13 without waiting for input. The output names the worktree, the command that continues the agent session (or starts a fresh one) and phax resume. The person works in the worktree with any editor or agent; phax resume closes the stop.",
  },
  {
    name: "hold",
    text: '--hold [selection] stops the run for review at headless phases too: no value holds every headless phase but the final one, `--hold acceptance` the plan\'s acceptance phases, and `--hold phase-02,phase-04` the phases listed (exactly `phase-NN`, no repeats). A malformed value exits 1 before the run is named, and a selection the plan cannot honour (an unknown, interactive or final phase) exits 11 with "Hold preflight failed". A held phase does its work, passes its gate, commits and validates its handoff, then stops in awaiting_review before its record and its cleanup, with no agent turn, and exits 13. The hold is recorded with the run: phax resume takes no --hold and holds exactly those phases. A bare --hold takes the next word as its value, so put the run name before it or write --hold=<selection>. With --dry-run, the hold is resolved and printed as one line, `Hold: none` or `Hold: listed — phase-02, phase-04`, with any hold preflight errors under it; the dry run still exits 0 and names no run. A hold may stop inside an acceptance pair: see phax resume. Transcripts are not part of this release.',
  },
  {
    name: "protected-paths",
    text: 'A gate attempt fails when the phase changed a path listed in phax.json "protectedPaths", or the phax.json phax loaded: the fix loop is told which paths to put back, and a phase that does not pauses as on gates_exhausted. The same check runs before a commit-only resume commits, after the handoff turn, and when a held phase is re-entered; a stop\'s close is not checked. A skill edit grant (--allow-skill-edits) on a protected path is refused before the run is named, with exit 11.',
  },
  {
    name: "linked-plans",
    text: 'A plan under docs/plans/ of a process repository whose phax.json "code.root" names this repository is gated as that repository\'s artifact: it must be Approved, recorded and fresh against this code, with the refusals a plan living with its code gets, and the run reaches review as any other. At review the run leaves the plan and spec alone and prints the phax artifact complete command to run in the process repository instead of completing anything. The process repository\'s phax.json is the nearest one walking up from the plan\'s directory, and phax reads only its "code" key. A plan runs loose, as before, when it sits anywhere else outside this repository, or when that phax.json is absent, has no "code" key, or has a code.root that resolves to another repository, whatever else the file holds. The run refuses with exit 2 when phax cannot tell whether a plan under that repository\'s docs/plans/ is linked (its phax.json is not a JSON object, or "code" has no "root" string), and when the link names this repository but is unusable: its "code" key does not decode, or code.root is not written canonically, is not exactly this repository\'s top level, or is not ignored or still tracked by the process repository.',
  },
  {
    name: "configuration",
    text: "The run reads phax.json and phax.local.json from the repository's main checkout, wherever it is invoked (in a linked worktree, from the same directory relative to the main checkout), and saves them with the global overlay in the run folder as config-snapshot.json before the first phase starts. Only where the configuration is read moves: the run acts on the working tree it is invoked in, whose HEAD is the run's base and whose plan it runs. phax resume reads the run's configuration from that snapshot; phax resume --reload-config replaces it.",
  },
];

export function makeRunCommand(deps: RunDeps = {}) {
  return defineHomeCommand({
    name: "run",
    summary: "Extract a plan from plan.md and run all phases, or preview with --dry-run",
    help: RUN_HELP,
    topics: RUN_TOPICS,
    examples: [
      "phax run --plan plan.md",
      "phax run my-feature --plan plan.md",
      "phax run --plan plan.md --dry-run",
      "phax run --plan plan.md --refresh",
    ],
    input: {
      args: reject(Schema.Tuple([Schema.optionalKey(ShortNameArg)])),
      flags: RunFlags,
      env: strip(ProviderVariables),
    },
    output: reject(RunAnswer),
    run: ({ input, program, say, progress, preflight }) =>
      Effect.flatMap(usableHomeOf(preflight, "run"), (home) =>
        runRunCommand(
          {
            shortNameArg: input.args[0],
            flags: input.flags,
            verbose: program["verbose"] === true,
            trace: program["trace"] === true,
            say,
            progress,
            home,
            providerVariables: input.env,
          },
          deps,
        ),
      ),
    exits: runExits,
    errors: runErrors,
    texts: runTexts,
    verdicts: runVerdicts,
    render: renderOutcome(true),
    notes: outcomeNotes,
  });
}

export const runCommand = makeRunCommand();

/**
 * What `phax do` does before a run is named: it reads the task (a do-task document from `--task`,
 * or the shorthand's values), checks it in the order the spec states, projects it into a
 * one-phase plan and clears that plan through the same fresh-run preflight as `phax run`. It
 * answers a PreparedTask, which a dry run reports and a run names, creates and runs; or the first
 * refusal, typed. It reads through the Git, Terminal and FileSystem ports, runs the architecture
 * provider through the Shell port only when a part bound asks it, and writes nothing.
 */
import { join } from "node:path";
import { Data, Effect, Layer, Result, Schema } from "effect";
import { parseArbiterDeclaration, resolveArbiter } from "../domain/artifact/arbiter.js";
import { decodeShortName, type ShortName } from "../domain/branded.js";
import type { FinishUndefinedError } from "../domain/errors.js";
import type { AppliedFinish } from "../domain/finish/resolveFinish.js";
import {
  boundRefusal,
  WRITE_PLAN_STEP,
  protectedRefusal,
  type TaskBound,
  taskBound,
  taskFiles,
} from "../domain/doTask/footprint.js";
import {
  deriveShortName,
  projectDoTask,
  resolveTaskAssignment,
  type TaskAssignment,
} from "../domain/doTask/project.js";
import {
  buildDoTaskFromShorthand,
  encodeBuiltTask,
  readEffortFlag,
  readFilesFlag,
  readModelFlag,
} from "../domain/doTask/shorthand.js";
import { resolveGateProfileById, undefinedGateProfileMessage } from "../domain/gate/gateProfile.js";
import { displayStepCommand } from "../domain/gate/stepCommand.js";
import { type NonEmptyArray, parseProviderPriority } from "../domain/routing/priorityOverride.js";
import type { ProviderId } from "../domain/routing/types.js";
import { nextAvailableShortName, runKey } from "../domain/runRef.js";
import { effectiveProtectedList } from "../domain/security/protectedPaths.js";
import type { SecurityMode } from "../domain/security/types.js";
import { repositoryPath } from "../domain/workingTree.js";
import { FileSystem } from "../ports/fs.js";
import { Git, type GitError } from "../ports/git.js";
import type { Shell } from "../ports/shell.js";
import { Terminal, type StdinReadError } from "../ports/terminal.js";
import type { DoRequestFile } from "../schemas/doRequest.js";
import type { DoTaskFile } from "../schemas/doTask.js";
import type { NextStep } from "../schemas/nextStep.js";
import { readRegistryFile } from "../schemas/persisted.js";
import type { PhaxPlan } from "../schemas/phaxPlan.js";
import type { LoadConfigError, LoadedConfig } from "./loadConfig.js";
import type { UsableHome } from "./phaxHome.js";
import type { RunRecording } from "./runFolder.js";
import { type FreshRunClearance, freshRunPreflight, resolveCallFinish } from "./runPreflight.js";

/** How the task came in. */
type DoInput = DoRequestFile["input"];

/** A do-task document the runner read and decoded from `--task`, with its text as read. */
interface TaskFromFlag {
  readonly document: DoTaskFile;
  readonly text: string;
  readonly input: Exclude<DoInput, "arguments">;
  /** The absolute path of the file `--task` named, or null when the task came on stdin. */
  readonly file: string | null;
}

/** The flags of a `phax do` call, as the runner decoded them. */
interface DoFlags {
  readonly files?: string | undefined;
  readonly gate?: string | undefined;
  readonly model?: string | undefined;
  readonly effort?: string | undefined;
  readonly name?: string | undefined;
  readonly by?: string | undefined;
  readonly security?: string | undefined;
  readonly providerPriority?: string | undefined;
  readonly allowDirty?: boolean | undefined;
  readonly dryRun?: boolean | undefined;
  readonly finish?: string | undefined;
}

/** A `phax do` call: its task (from `--task`, or the shorthand's intent), its flags, the
 *  configuration as loadConfigFromMainCheckout gave it and the call's phax home. */
interface DoCall {
  readonly task: TaskFromFlag | undefined;
  /** The shorthand's positional intent; `-` reads it on stdin through the Terminal port. */
  readonly intent: string | undefined;
  readonly flags: DoFlags;
  readonly config: Result.Result<LoadedConfig, LoadConfigError>;
  readonly home: UsableHome;
  /** Said once the effective security mode is known to be `unsafe`, before any later check. */
  readonly announceUnsafe: Effect.Effect<void>;
}

/** Who asks for the task: the do-request requester, or unresolved for a dry run with no terminal
 *  and no `--by`. */
type DoRequester = DoRequestFile["requester"] | { readonly kind: "unresolved" };

/** What `phax do --dry-run` reports. */
interface DoDryRun {
  readonly qualifiedName: string;
  readonly input: DoInput;
  readonly title: string;
  readonly gateProfile: {
    readonly id: string;
    readonly steps: ReadonlyArray<{
      readonly command: string;
      readonly firing: "every-phase" | "terminal";
    }>;
  };
  readonly files: {
    readonly create: ReadonlyArray<string>;
    readonly edit: ReadonlyArray<string>;
    readonly optional: ReadonlyArray<string>;
  };
  readonly bound: { readonly count: number } & TaskBound;
  readonly model: string;
  readonly effort: TaskAssignment["effort"];
  readonly modelSource: TaskAssignment["modelSource"];
  readonly effortSource: TaskAssignment["effortSource"];
  readonly security: RunRecording["security"];
  readonly providerPriority: RunRecording["providerPriority"];
  readonly requester: DoRequester;
  /** The settings the call applies after the gate, each with its source. */
  readonly finish: AppliedFinish;
}

/**
 * A task checked and cleared to be named: everything the run records (the do-task.json text and
 * its document, how it came in, who asked, the assignment and its source, the security and
 * priority recordings) and the cleared one-phase plan with its plan.md. Built only once every
 * check passed; building it wrote nothing.
 */
export interface PreparedTask {
  readonly document: DoTaskFile;
  /** The text kept as do-task.json: the document as read, or the built one encoded. */
  readonly taskText: string;
  readonly input: DoInput;
  readonly requester: DoRequester;
  readonly assignment: TaskAssignment;
  /** The run's short name, bumped past the names its namespace already holds. */
  readonly shortName: ShortName;
  readonly plan: PhaxPlan;
  readonly planMd: string;
  readonly securityMode: SecurityMode;
  readonly recording: RunRecording;
  readonly priorityOverride: NonEmptyArray<ProviderId> | undefined;
  /** The call's finish over the project's settings: the review instructions are read on its code
   *  review, and the cleared plan carries it to the end of the run. */
  readonly finish: AppliedFinish;
  readonly clearance: FreshRunClearance;
  readonly loaded: LoadedConfig;
  readonly dryRun: DoDryRun;
}

/** A refusal before the run is named: its exit code and the lines a person reads. */
export class DoTaskRefusedError extends Data.TaggedError("DoTaskRefusedError")<{
  readonly code: 2 | 11 | 64;
  readonly lines: ReadonlyArray<string>;
  /** Set when a line names a phax command: the lines without it, and its step. */
  readonly problem?: ReadonlyArray<string> | undefined;
  readonly steps?: ReadonlyArray<NextStep> | undefined;
}> {}

/** The configuration did not load (exit 2). */
export class DoConfigRefusedError extends Data.TaggedError("DoConfigRefusedError")<{
  readonly cause: LoadConfigError;
}> {}

type FreshRunFailure = Effect.Error<ReturnType<typeof freshRunPreflight>>;

/** The shared fresh-run preflight refused the projected plan; `cause` is its refusal. */
export class DoPreflightRefusedError extends Data.TaggedError("DoPreflightRefusedError")<{
  readonly cause: FreshRunFailure;
}> {}

export type DoPrepareError =
  | DoTaskRefusedError
  | DoConfigRefusedError
  | FinishUndefinedError
  | DoPreflightRefusedError
  | GitError
  | StdinReadError;

const refuse = (code: 2 | 11 | 64, lines: string | ReadonlyArray<string>) =>
  Effect.fail(new DoTaskRefusedError({ code, lines: typeof lines === "string" ? [lines] : lines }));

/** A security mode `--security` or phax.json may name. */
const isSecurityMode = Schema.is(Schema.Literals(["secure", "unsafe", "isolated"]));

/** The shorthand options `--task` excludes, by their flag. */
const SHORTHAND_FLAGS = ["files", "gate", "model", "effort"] as const;

/** The first input given beside `--task`, or undefined when `--task` comes alone. */
function beside(call: DoCall): string | undefined {
  if (call.intent !== undefined) return "an intent";
  const flag = SHORTHAND_FLAGS.find((name) => call.flags[name] !== undefined);
  return flag === undefined ? undefined : `--${flag}`;
}

/** The shorthand read into a do-task document, before the start commit splits its files. */
interface ShorthandRead {
  readonly intent: string;
  readonly files: ReadonlyArray<string>;
  readonly gateProfile: string;
  readonly model: string | null;
  readonly effort: TaskAssignment["effort"] | null;
}

/** The shorthand's checks: `--gate` present, `--files` well formed, the intent not blank, and
 *  `--model` and `--effort` well formed; each refusal exits 64. */
function readShorthand(
  intentArg: string,
  flags: DoFlags,
  defined: ReadonlyArray<string>,
): Effect.Effect<ShorthandRead, DoTaskRefusedError | StdinReadError, Terminal> {
  return Effect.gen(function* () {
    if (flags.gate === undefined) {
      return yield* refuse(64, [
        "phax do refused: the shorthand needs --gate <profile>",
        `  defined profiles: ${defined.length === 0 ? "none" : defined.join(", ")}`,
      ]);
    }
    if (flags.files === undefined) {
      return yield* refuse(
        64,
        "phax do refused: the shorthand needs --files <paths>, the comma-separated files the task plans",
      );
    }
    const files = readFilesFlag(flags.files);
    if (Result.isFailure(files)) return yield* refuse(64, `phax do refused: ${files.failure}`);

    let intent = intentArg;
    if (intentArg === "-") {
      const terminal = yield* Terminal;
      if (yield* terminal.stdinIsTerminal) {
        return yield* refuse(
          64,
          "phax do refused: the intent is - but stdin is a terminal: pipe the intent in",
        );
      }
      intent = yield* terminal.readStdin;
    }
    if (intent.trim() === "") {
      return yield* refuse(64, "phax do refused: the intent is blank: say what the task must do");
    }

    let model: string | null = null;
    if (flags.model !== undefined) {
      const read = readModelFlag(flags.model);
      if (Result.isFailure(read)) return yield* refuse(64, `phax do refused: ${read.failure}`);
      model = read.success;
    }
    let effort: TaskAssignment["effort"] | null = null;
    if (flags.effort !== undefined) {
      const read = readEffortFlag(flags.effort);
      if (Result.isFailure(read)) return yield* refuse(64, `phax do refused: ${read.failure}`);
      effort = read.success;
    }
    return { intent, files: files.success, gateProfile: flags.gate, model, effort };
  });
}

/** Who asks, as `--by` and the terminal say; a dry run leaves it unresolved without either. */
function resolveRequester(
  by: string | undefined,
  repoRoot: string,
  dryRun: boolean,
): Effect.Effect<DoRequester, DoTaskRefusedError | GitError, Terminal | Git> {
  return Effect.gen(function* () {
    const declared = by === undefined ? Result.succeed(null) : parseArbiterDeclaration(by);
    if (Result.isFailure(declared)) {
      return yield* refuse(64, `phax do refused: ${declared.failure}`);
    }
    const stdinIsTerminal = yield* (yield* Terminal).stdinIsTerminal;
    if (declared.success === null && !stdinIsTerminal && dryRun) {
      return { kind: "unresolved" } as const;
    }
    const identity =
      declared.success?.kind === "machine" ? null : yield* (yield* Git).authorIdentity(repoRoot);
    const resolved = resolveArbiter({
      declared: declared.success,
      stdinIsTerminal,
      committerName: identity?.name ?? null,
    });
    if (Result.isFailure(resolved)) {
      return yield* refuse(64, `phax do refused: ${resolved.failure}`);
    }
    const arbiter = resolved.success;
    if (arbiter.kind === "machine") return { kind: "machine", grant: arbiter.grant } as const;
    // An operator is resolved only from an identity that names them.
    return { kind: "operator", name: arbiter.name, email: identity?.email ?? "" } as const;
  });
}

/** The short name `base` bumped past the names the namespace holds: the registry's entries and
 *  the run folders under the state root. */
export function availableShortName(
  stateRoot: string,
  namespace: string,
  base: ShortName,
): Effect.Effect<ShortName, never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const registryPath = join(stateRoot, "registry.json");
    const text = yield* fs.readText(registryPath).pipe(Effect.orElseSucceed(() => null));
    let taken: ReadonlyArray<string> = [];
    if (text !== null) {
      const raw = yield* Effect.try((): unknown => JSON.parse(text)).pipe(
        Effect.orElseSucceed(() => null),
      );
      const read = readRegistryFile(registryPath, raw);
      if (Result.isSuccess(read)) {
        taken = read.success.runs.filter((r) => r.namespace === namespace).map((r) => r.shortName);
      }
    }
    const runsDir = join(stateRoot, "runs");
    const folders: ReadonlyArray<string> = yield* fs
      .list(runsDir)
      .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []));
    return nextAvailableShortName(
      base,
      (name) =>
        taken.includes(name) || folders.includes(name) || folders.includes(runKey(namespace, name)),
    );
  });
}

/** The lines of a refusal from the shared preflight that tell a plan's author to lint it: a task
 *  has no plan.md, so they name the task's model and effort instead. */
export function doPreflightHelp(message: string): ReadonlyArray<string> {
  const lines = message.split("\n").filter((line) => !/^help: .*phax plans lint/.test(line));
  return message.includes("phax plans lint")
    ? [
        ...lines,
        "help: name a model and effort the bounds allow, in the task or with --model and --effort",
      ]
    : lines;
}

/**
 * Check a `phax do` call in the spec's order and clear its task, or fail with the first refusal:
 * one input (64), a task given (64), the configuration (2), the shorthand's --gate, --files,
 * intent, --model and --effort (64), the requester (64), --name (64), the security mode and the
 * provider priority (2), the gate profile defined (2), the `--finish` defined (2,
 * FinishUndefinedError), the shorthand's create/edit split at the
 * main checkout's HEAD (one git process), the bound (11), protected files (11), then the
 * assignment, the projection and the shared fresh-run preflight. Writes nothing.
 */
export function prepareDoTask(
  call: DoCall,
): Effect.Effect<PreparedTask, DoPrepareError, FileSystem | Git | Shell | Terminal> {
  return Effect.gen(function* () {
    const { flags } = call;
    const dryRun = flags.dryRun === true;

    if (call.task !== undefined) {
      const other = beside(call);
      if (other !== undefined) {
        return yield* refuse(
          64,
          `phax do refused: --task and ${other} are two inputs: give the task as a document with --task, or as an intent with --files and --gate`,
        );
      }
    } else if (call.intent === undefined) {
      return yield* refuse(64, [
        "phax do refused: no task: give a document with --task <file|->, or an intent with --files and --gate",
      ]);
    }

    if (Result.isFailure(call.config)) {
      return yield* Effect.fail(new DoConfigRefusedError({ cause: call.config.failure }));
    }
    const loaded = call.config.success;
    const { config } = loaded;
    const defined = Object.keys(config.raw.gateProfiles ?? {});

    const given:
      | { readonly kind: "task"; readonly task: TaskFromFlag }
      | { readonly kind: "shorthand"; readonly read: ShorthandRead } =
      call.task === undefined
        ? { kind: "shorthand", read: yield* readShorthand(call.intent ?? "", flags, defined) }
        : { kind: "task", task: call.task };

    const requester = yield* resolveRequester(flags.by, config.repoRoot, dryRun);

    let nameArg: ShortName | undefined;
    if (flags.name !== undefined) {
      const decoded = decodeShortName(flags.name);
      if (Result.isFailure(decoded)) {
        return yield* refuse(
          64,
          `phax do refused: --name ${JSON.stringify(flags.name)} is not a short name: it must match ^[a-z][a-z0-9-]*$ and be 1–64 characters`,
        );
      }
      nameArg = decoded.success;
    }

    const securityMode = flags.security ?? config.security.profile;
    if (!isSecurityMode(securityMode)) {
      return yield* refuse(
        2,
        `Invalid security mode "${flags.security}". Must be one of: secure, unsafe, isolated`,
      );
    }
    if (securityMode === "isolated") {
      return yield* refuse(
        2,
        "External sandbox mode is planned but not available yet. Use 'secure' for provider-native restrictions or 'unsafe' for host-unrestricted execution.",
      );
    }
    const mode: "secure" | "unsafe" = securityMode === "unsafe" ? "unsafe" : "secure";
    if (mode === "unsafe") yield* call.announceUnsafe;

    let priorityOverride: NonEmptyArray<ProviderId> | undefined;
    if (flags.providerPriority !== undefined) {
      const parsed = parseProviderPriority(flags.providerPriority);
      if (!parsed.ok) return yield* refuse(2, parsed.error);
      priorityOverride = parsed.value;
    }

    const gateProfile =
      given.kind === "task" ? given.task.document.gateProfile : given.read.gateProfile;
    const gate = resolveGateProfileById(config.raw, gateProfile, undefined);
    if (Result.isFailure(gate)) {
      return yield* refuse(2, `phax do refused: ${undefinedGateProfileMessage(gate.failure)}`);
    }

    // The call's finish, defined in phax.json or refused, before anything is created.
    const finish = resolveCallFinish(config, flags.finish);
    if (Result.isFailure(finish)) return yield* Effect.fail(finish.failure);

    let document: DoTaskFile;
    let taskText: string;
    let input: DoInput;
    if (given.kind === "task") {
      ({ document, text: taskText, input } = given.task);
    } else {
      const { read } = given;
      // One git process: the blobs HEAD's tree holds at the shorthand's paths.
      const present = yield* (yield* Git).blobIds(config.repoRoot, "HEAD", read.files);
      document = buildDoTaskFromShorthand({
        ...read,
        presentAtStart: new Set(Object.keys(present)),
      });
      taskText = encodeBuiltTask(document);
      input = "arguments";
    }

    const bound = taskBound(config.raw);
    const tooWide = boundRefusal(document, bound);
    if (tooWide !== undefined) {
      return yield* Effect.fail(
        new DoTaskRefusedError({
          code: 11,
          lines: tooWide,
          problem: tooWide.slice(0, 1),
          steps: [WRITE_PLAN_STEP],
        }),
      );
    }

    const protectedList =
      config.protection === undefined
        ? null
        : effectiveProtectedList(config.protection, document.gateProfile);
    const touchesProtected = protectedRefusal(document, protectedList);
    if (touchesProtected !== undefined) return yield* refuse(11, touchesProtected);

    const assignment = resolveTaskAssignment(document);
    const shortName = yield* availableShortName(
      config.stateRoot,
      config.namespace,
      nameArg ?? deriveShortName(document.title),
    );
    const { plan, planMd } = projectDoTask(document, assignment, shortName);

    const fs = yield* FileSystem;
    const clearance = yield* freshRunPreflight({
      plan,
      planMd,
      config,
      // A task's plan lives nowhere: it is loose, so no staleness is read.
      planLink: { kind: "loose" },
      planRepoRelPath: "",
      shortNameArg: undefined,
      stalenessFileSystem: Layer.succeed(FileSystem, fs),
      planPath: "",
      namespace: config.namespace,
      allowSkillEdits: false,
      allowDirty: flags.allowDirty ?? false,
      // The task file is the caller's input: untracked in the repository, it leaves the tree clean.
      untrackedInput:
        given.kind === "task" && given.task.file !== null
          ? repositoryPath(config.repoRoot, given.task.file)
          : null,
      hold: { kind: "none" },
      priorityOverride,
      home: call.home,
      securityMode: mode,
      finish: finish.success,
    }).pipe(Effect.mapError((cause) => new DoPreflightRefusedError({ cause })));

    const recording: RunRecording = {
      security: { mode, source: flags.security === undefined ? "config" : "flag" },
      providerPriority:
        priorityOverride === undefined
          ? { providers: clearance.cleared.routing.providerPriority, source: "model-routing" }
          : { providers: priorityOverride, source: "flag" },
      finish: finish.success,
    };

    return {
      document,
      taskText,
      input,
      requester,
      assignment,
      shortName,
      plan,
      planMd,
      securityMode: mode,
      recording,
      priorityOverride,
      finish: finish.success,
      clearance,
      loaded,
      dryRun: {
        qualifiedName: runKey(config.namespace, shortName),
        input,
        title: document.title,
        gateProfile: {
          id: document.gateProfile,
          steps: clearance.cleared.gateSteps.map((step) => ({
            command: displayStepCommand(step.command),
            firing: step.firing,
          })),
        },
        files: {
          create: document.plannedFilesToCreate,
          edit: document.plannedFilesToEdit,
          optional: document.optionalFilesToEdit,
        },
        bound: { count: taskFiles(document).length, ...bound },
        model: assignment.model,
        effort: assignment.effort,
        modelSource: assignment.modelSource,
        effortSource: assignment.effortSource,
        security: recording.security,
        providerPriority: recording.providerPriority,
        requester,
        finish: finish.success,
      },
    };
  });
}

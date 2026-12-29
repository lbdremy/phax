// `phax enter`, `enter-phase`, `shell` and `open` as the runner reads them: the commands that hand
// the terminal to an agent session, a shell or an editor. Each prompts, so `--json` refuses it with
// 64 before anything is read or started, naming the command that answers instead. Without `--json`
// each writes today's lines before it hands over: the `Target:` line of another project's run, then
// its announce, on stdout as they happen. The answer of a session is the process's own exit, which
// the runner exits after the render: empty, but for the next steps of `enter-phase`, which reads
// the run again once its session ended. A failure before the hand-over is a declared error
// with exit 1 (7 for a held run lock), its `Target:` line first on stdout as it was printed before
// the work began; a failure of the hand-over itself comes after the `Target:` line was said.
import { join } from "node:path";
import { Data, Effect, Result, Layer } from "effect";
import * as Schema from "effect/Schema";
import { readAgentBinding } from "../../app/agentBinding.js";
import { enterPhase } from "../../app/enterPhase.js";
import { loadConfig } from "../../app/loadConfig.js";
import { loadProviderConfig } from "../../app/loadRouting.js";
import { effectiveStateRoot } from "../../app/projectContext.js";
import { resolveRunRef } from "../../app/resolveRunRef.js";
import type { RunReviewInfo } from "../../app/resolveRunInfo.js";
import { readStopInfo } from "../../app/stopInfo.js";
import { runKey } from "../../domain/runRef.js";
import { getSessionAdapter } from "../../domain/session/index.js";
import { makeNodeEditorLayer } from "../../infra/editor.js";
import { NodeGitLayer, makeNodeGitLayer } from "../../infra/git.js";
import { makeNodeLockLayer } from "../../infra/lock.js";
import { makeNodeSessionLayer } from "../../infra/session.js";
import type { Backend } from "../../ports/backend.js";
import { Editor } from "../../ports/editor.js";
import type { FileSystem } from "../../ports/fs.js";
import type { Git } from "../../ports/git.js";
import type { Lock } from "../../ports/lock.js";
import { Session } from "../../ports/session.js";
import { NoopSystemTelemetryLayer } from "../../ports/systemTelemetry.js";
import type { ResolvedConfig } from "../../schemas/phaxConfig.js";
import { DEFAULT_SHELL, shellToOpen } from "../../domain/session/shell.js";
import { ProviderVariables } from "../../schemas/providerVariables.js";
import { NextStep } from "../../schemas/nextStep.js";
import { phaseLeftStatesOf, phaseLeftSteps, stoppedSteps } from "../../domain/whatsNext.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { stepRef } from "../../domain/nextSteps/runRef.js";
import {
  noSteps,
  reject,
  strip,
  withoutSteps,
  withSteps,
} from "../commandLibrary/contract/index.js";
import {
  exitCodeForError,
  makeProviderBackendLayer,
  makeRepoRootedFileSystemLayer,
  makeStateRootedFileSystemLayer,
} from "../commands/runLayers.js";
import type { UsableHome } from "../../app/phaxHome.js";
import {
  closeInProgressRefused,
  failedFor,
  HandoverFailedError,
  HandoverRefusedError,
  providersUnread,
} from "./lifecycleErrors.js";
import { outputPortOf } from "./runOutcome.js";
import {
  exposeMessage,
  ownNext,
  problemText,
  usableHomeOf,
  ShortNameArg,
  defineHomeCommand,
} from "./shared.js";

// ── What the commands that hand over the terminal share ─────────────────────────

/** The run lock is held by another process. */
export class HandoverLockError extends Data.TaggedError("HandoverLockError")<{
  readonly message: string;
  readonly qualifiedName: string;
  readonly crossProject: boolean;
}> {}

/** The session, shell or editor could not be started; the `Target:` line was already said. */
export class HandoverLaunchError extends Data.TaggedError("HandoverLaunchError")<{
  readonly message: string;
}> {}

const MessageOnly = Schema.Struct({ message: Schema.String });

const TargetedFields = Schema.Struct({
  message: Schema.String,
  qualifiedName: Schema.String,
  crossProject: Schema.Boolean,
});

/** An error's text: its sentence, after the `Target:` line of another project's run. */
function targeted(
  error: { readonly qualifiedName: string; readonly crossProject: boolean },
  sentence: string,
) {
  return error.crossProject ? { out: `Target: ${error.qualifiedName}`, err: sentence } : sentence;
}

/** The exits, fields and sentences of the errors every one of these commands declares. */
export const handoverExits = {
  HandoverRefusedError: 1,
  HandoverFailedError: 1,
  HandoverLockError: 7,
  HandoverLaunchError: 1,
} as const;

export const handoverErrors = {
  HandoverRefusedError: MessageOnly,
  HandoverFailedError: TargetedFields,
  HandoverLockError: TargetedFields,
  HandoverLaunchError: MessageOnly,
} as const;

/** No step: the run reference, the lock and the launch name no phax command. */
export const handoverNext = {
  HandoverRefusedError: noSteps,
  HandoverFailedError: noSteps,
  HandoverLockError: noSteps,
  HandoverLaunchError: noSteps,
} as const;

export const handoverTexts = {
  HandoverRefusedError: problemText,
  HandoverFailedError: (error: HandoverFailedError) => targeted(error, problemText(error)),
  HandoverLockError: (error: HandoverLockError) => targeted(error, error.message),
  HandoverLaunchError: (error: HandoverLaunchError) => error.message,
} as const;

/** The process a handed-over session ran: what was started, where, and how it ended. */
export const HandedOver = Schema.Struct({
  qualifiedName: Schema.String,
  crossProject: Schema.Boolean,
  executable: Schema.String,
  cwd: Schema.String,
  exit: Schema.Number,
});

/** A run reference resolved against the invocation directory's project, when it has one. */
interface ResolvedTarget {
  readonly config: ResolvedConfig | undefined;
  readonly stateRoot: string;
  readonly namespace: string;
  readonly shortName: string;
  readonly info: RunReviewInfo;
  readonly qualifiedName: string;
  readonly crossProject: boolean;
}

/** The run `ref` names, in the project of the invocation directory or, with a qualified name,
 *  in another; or `HandoverRefusedError` with the resolver's sentence. Without a project, the
 *  runs are looked for in `home`. */
export function resolveTarget(ref: string, home: UsableHome, config?: ResolvedConfig | undefined) {
  return Effect.suspend(() => {
    const loaded = config === undefined ? loadConfig(process.cwd(), home) : undefined;
    const project =
      loaded === undefined ? config : Result.isSuccess(loaded) ? loaded.success : undefined;
    const stateRoot = effectiveStateRoot(project, home);
    const resolved = resolveRunRef(ref, project, stateRoot);
    if (Result.isFailure(resolved)) {
      return Effect.fail(new HandoverRefusedError({ message: resolved.failure.message, next: [] }));
    }
    const { namespace, shortName, info, crossProject } = resolved.success;
    const target: ResolvedTarget = {
      config: project,
      stateRoot,
      namespace,
      shortName,
      info,
      qualifiedName: runKey(namespace, shortName),
      crossProject,
    };
    return Effect.succeed(target);
  });
}

/** The run of `target` as a step names it. Outside a project, a short name finds no run. */
const targetStepRef = (target: ResolvedTarget): string =>
  stepRef({ ...target, crossProject: target.crossProject || target.config === undefined });

/** Hands the terminal to `invocation` through the Session port and answers its exit; a process
 *  that cannot start is `HandoverLaunchError`, `<label> could not be launched: <message>`. */
export function handOver(
  layer: Layer.Layer<Session> | undefined,
  invocation: {
    readonly executable: string;
    readonly args: readonly string[];
    readonly cwd: string;
    readonly env: Readonly<Record<string, string>>;
  },
  label: string,
) {
  return Effect.gen(function* () {
    const session = yield* Session;
    return yield* session.resume(invocation);
  }).pipe(
    // The Node adapter is built when the session starts, not when the command is declared.
    Effect.provide(layer ?? makeNodeSessionLayer()),
    Effect.mapError(
      (error) =>
        new HandoverLaunchError({ message: `${label} could not be launched: ${error.message}` }),
    ),
  );
}

const sayTarget = (
  target: ResolvedTarget,
  say: (text: string) => Effect.Effect<void>,
): Effect.Effect<void> =>
  target.crossProject ? say(`Target: ${target.qualifiedName}`) : Effect.void;

// ── enter ───────────────────────────────────────────────────────────────────────

/** Layers a test swaps for fakes; each defaults to the real adapter. */
export interface EnterDeps {
  readonly sessionLayer?: Layer.Layer<Session>;
}

const ENTER_HELP =
  "phax enter attaches you to the agent session that phax kept open in the final worktree. There you can review the agent's work, ask follow-up questions or apply manual fixes interactively.";

export function makeEnterCommand(deps: EnterDeps = {}) {
  return defineHomeCommand({
    name: "enter",
    summary: "Resume the final phase's agent session interactively",
    help: ENTER_HELP,
    examples: ["phax enter usage-cli"],
    input: { args: reject(Schema.Tuple([ShortNameArg])) },
    output: reject(HandedOver),
    answers: withoutSteps("phax does not know what was done in the session."),
    // The session is a person's terminal.
    prompts: () => true,
    unprompted: "phax session-info <run> --json names the session",
    run: ({ input, say, preflight }) =>
      Effect.gen(function* () {
        const target = yield* resolveTarget(input.args[0], yield* usableHomeOf(preflight, "enter"));
        const { info, qualifiedName, crossProject } = target;
        const binding = yield* Effect.promise(() =>
          readAgentBinding(join(info.runPath, info.finalPhaseId)),
        );
        if (Result.isFailure(binding)) {
          return yield* Effect.fail(
            failedFor(
              target,
              // A binding stamped by a newer phax is there: refused by its own message.
              binding.failure.reason === "newer-release"
                ? binding.failure.message
                : `run \`${qualifiedName}\` has no agent binding: ${binding.failure.message}`,
            ),
          );
        }
        const invocation = getSessionAdapter(binding.success.provider).buildResumeInvocation(
          binding.success,
        );
        if ("unsupported" in invocation) {
          return yield* Effect.fail(failedFor(target, invocation.unsupported));
        }
        yield* sayTarget(target, say);
        yield* say(`Entering ${invocation.executable} session in ${invocation.cwd}`);
        const exit = yield* handOver(
          deps.sessionLayer,
          { ...invocation, env: {} },
          invocation.executable,
        );
        return {
          qualifiedName,
          crossProject,
          executable: invocation.executable,
          cwd: invocation.cwd,
          exit,
        };
      }).pipe(Effect.mapError(exposeMessage)),
    exits: handoverExits,
    errors: handoverErrors,
    next: handoverNext,
    texts: handoverTexts,
    // Its lines are said as the session begins.
    render: () => "",
    // The session's exit is the command's.
    handsOver: (value) => value.exit,
  });
}

// ── enter-phase ─────────────────────────────────────────────────────────────────

/** Layers a test swaps for fakes; each defaults to the real adapter. */
export interface EnterPhaseDeps {
  readonly sessionLayer?: Layer.Layer<Session>;
  readonly backendLayer?: Layer.Layer<Backend>;
  readonly lockLayer?: Layer.Layer<Lock>;
  readonly gitLayer?: Layer.Layer<Git>;
}

const ENTER_PHASE_HELP =
  "phax enter-phase continues a phase's agent session interactively in the phase's worktree. It resumes claude-code with `claude --resume` and codex with `codex resume`, but mistral-vibe has no verified interactive resume. The session carries the phase's own filesystem, network and MCP posture, which phax rebuilds from the phase's security.json. When that security.json cannot be read, the phase is refused rather than opened unconfined.\n\nUse it to inspect intermediate state, or to debug a phase that has not yet been committed to main.";

const ENTER_PHASE_TOPICS = [
  {
    name: "stopped-phase",
    text: "At the stopped phase of a run in awaiting_review, it continues the stop's current session, or starts a fresh session with the stop's fresh-start command when no session is current or the provider's resume is unverified. --new-session first runs a new read-only first turn there under the run lock, makes its session current (keeping the earlier ones in interactive-session.json) and refreshes review-stop.json; a held lock refuses it with exit 7. A turn that fails or is refused leaves the previous session current. Once the run's close has started, enter-phase refuses the stopped phase until the close ends. At a held stop the current session is the builder's own, continued by default; --new-session starts a read-only look in a fresh session and refreshes only the session and the continue command of review-stop.json. --new-session on a phase that is not stopped is refused with exit 1.",
  },
];

/** The handed-over session, then what follows it. */
const EnterPhaseOutput = Schema.Struct({ ...HandedOver.fields, next: Schema.Array(NextStep) });

/** The states of the run once the session ended, each with the function that builds its steps. */
const enterPhaseAnswers = withSteps([
  ["stopped", stoppedSteps],
  ["paused", phaseLeftSteps],
]);

/** Where the run `ref` of `target` stands once a session on it ended, read again: the session may
 *  have been long, and the run closed, resumed or reset meanwhile. A run that no longer reads has
 *  no steps. */
function statesAfterSession(ref: string, target: ResolvedTarget, fsLayer: Layer.Layer<FileSystem>) {
  return Effect.gen(function* () {
    const again = resolveRunRef(ref, target.config, target.stateRoot);
    if (Result.isFailure(again)) return {};
    const { info } = again.success;
    const stop = yield* readStopInfo(info).pipe(
      Effect.provide(fsLayer),
      Effect.orElseSucceed(() => null),
    );
    return phaseLeftStatesOf({
      runRef: targetStepRef(target),
      state: info.runState,
      stop: stop?.reviewStop ?? null,
    });
  });
}

export function makeEnterPhaseCommand(deps: EnterPhaseDeps = {}) {
  return defineHomeCommand({
    name: "enter-phase",
    summary: "Resume a specific phase's agent session interactively",
    help: ENTER_PHASE_HELP,
    topics: ENTER_PHASE_TOPICS,
    examples: [
      "phax enter-phase usage-cli phase-02",
      "phax enter-phase usage-cli phase-03 --new-session",
    ],
    input: {
      args: reject(
        Schema.Tuple([
          ShortNameArg,
          Schema.String.annotate({
            identifier: "phase-id",
            description: "Phase identifier, such as phase-02",
          }),
        ]),
      ),
      flags: reject(
        Schema.Struct({
          newSession: Schema.optionalKey(
            Schema.Boolean.annotate({
              description:
                "Run a new read-only first turn at a stopped phase and continue its session",
            }),
          ),
        }),
      ),
      env: strip(ProviderVariables),
    },
    output: reject(EnterPhaseOutput),
    answers: enterPhaseAnswers,
    prompts: () => true,
    unprompted: "phax session-info <run> --json names the session",
    run: ({ input, nextFor, say, progress, preflight }) =>
      Effect.gen(function* () {
        const phaseId = input.args[1];
        const home = yield* usableHomeOf(preflight, "enter-phase");
        const target = yield* resolveTarget(input.args[0], home);
        const { config, info, qualifiedName, crossProject, namespace, shortName, stateRoot } =
          target;
        if (!info.phaseStatuses.some((phase) => phase.phaseId === phaseId)) {
          return yield* Effect.fail(
            failedFor(target, `phase \`${phaseId}\` is not found in run \`${qualifiedName}\``),
          );
        }
        // Every path the use case reads is absolute, so a run of another project needs no
        // project config: the file system is then rooted at the cwd, private under the run's
        // state root.
        const fsLayer =
          config !== undefined
            ? makeRepoRootedFileSystemLayer(config)
            : makeStateRootedFileSystemLayer(process.cwd(), stateRoot);
        const providerConfig = yield* loadProviderConfig(home).pipe(
          Effect.provide(fsLayer),
          Effect.mapError((error) => providersUnread(target, error)),
        );
        const planned = yield* enterPhase({
          namespace,
          shortName,
          info,
          phaseId,
          newSession: input.flags.newSession === true,
          stateRoot,
          providerConfig,
          output: outputPortOf({ say, progress }),
        }).pipe(
          Effect.provide(
            Layer.mergeAll(
              fsLayer,
              // Rooted at the project's main checkout when there is one; another
              // project's run has no known root here.
              deps.gitLayer ??
                (config !== undefined
                  ? makeNodeGitLayer({ repoRoot: config.repoRoot })
                  : NodeGitLayer),
              deps.backendLayer ?? makeProviderBackendLayer(providerConfig, input.env),
              deps.lockLayer ?? makeNodeLockLayer(stateRoot),
              NoopSystemTelemetryLayer,
            ),
          ),
          Effect.mapError((error) =>
            exitCodeForError(error) === 7
              ? new HandoverLockError({ message: error.message, qualifiedName, crossProject })
              : failedFor(target, error.message),
          ),
        );
        if (planned.kind === "refused") {
          const { message, closing } = planned;
          return yield* Effect.fail(
            closing === undefined
              ? failedFor(target, message)
              : closeInProgressRefused(target, input.args[0], message, closing),
          );
        }
        const { command } = planned;
        yield* sayTarget(target, say);
        yield* say(planned.announce);
        for (const notice of planned.notices) {
          yield* notice.kind === "warning" ? progress(notice.text) : say(notice.text);
        }
        const exit = yield* handOver(
          deps.sessionLayer,
          {
            executable: command.executable,
            args: command.args,
            cwd: command.cwd,
            env: command.env,
          },
          command.executable,
        );
        return {
          qualifiedName,
          crossProject,
          executable: command.executable,
          cwd: command.cwd,
          exit,
          next: enterPhaseAnswers.steps(
            yield* statesAfterSession(input.args[0], target, fsLayer),
            nextFor,
          ),
        };
      }).pipe(Effect.mapError(exposeMessage)),
    exits: handoverExits,
    errors: handoverErrors,
    next: { ...handoverNext, HandoverFailedError: ownNext },
    texts: handoverTexts,
    render: (value) => stepList(value.next),
    handsOver: (value) => value.exit,
  });
}

// ── shell ───────────────────────────────────────────────────────────────────────

const SHELL_HELP =
  "phax shell opens an interactive shell in the final worktree, or in the stopped phase's worktree for a run in awaiting_review. Use it to inspect files by hand, run tests or execute commands outside the agent session.";

/** `--shell <path>`, backed by SHELL: the runner hands the flag's non-empty value, else SHELL's. */
const ShellFlag = Schema.optionalKey(Schema.String).annotateKey({
  identifier: "path",
  description: "Open this shell",
  env: "SHELL",
  defaultNote: DEFAULT_SHELL,
});

export function makeShellCommand(deps: EnterDeps = {}) {
  return defineHomeCommand({
    name: "shell",
    summary: "Open a shell in the final worktree",
    help: SHELL_HELP,
    examples: ["phax shell usage-cli"],
    input: {
      args: reject(Schema.Tuple([ShortNameArg])),
      flags: reject(Schema.Struct({ shell: ShellFlag })),
      env: strip(Schema.Struct({ SHELL: Schema.optionalKey(Schema.String) })),
    },
    output: reject(HandedOver),
    answers: withoutSteps("phax does not know what was done in the shell."),
    prompts: () => true,
    unprompted: "phax path <run> --json names the worktree",
    run: ({ input, say, preflight }) =>
      Effect.gen(function* () {
        const target = yield* resolveTarget(input.args[0], yield* usableHomeOf(preflight, "shell"));
        const { info, qualifiedName, crossProject } = target;
        if (!info.worktreePath) {
          return yield* Effect.fail(
            failedFor(target, `run \`${qualifiedName}\` has no worktree path`),
          );
        }
        const executable = shellToOpen(input.flags.shell);
        yield* sayTarget(target, say);
        yield* say(`Opening shell in ${info.worktreePath}`);
        const exit = yield* handOver(
          deps.sessionLayer,
          { executable, args: [], cwd: info.worktreePath, env: {} },
          "shell",
        );
        return { qualifiedName, crossProject, executable, cwd: info.worktreePath, exit };
      }).pipe(Effect.mapError(exposeMessage)),
    exits: handoverExits,
    errors: handoverErrors,
    next: handoverNext,
    texts: handoverTexts,
    render: () => "",
    handsOver: (value) => value.exit,
  });
}

// ── open ────────────────────────────────────────────────────────────────────────

/** Layers a test swaps for fakes; each defaults to the real adapter. */
export interface OpenDeps {
  readonly editorLayer?: Layer.Layer<Editor>;
}

const OpenOutput = Schema.Struct({
  qualifiedName: Schema.String,
  crossProject: Schema.Boolean,
  opened: Schema.String,
});

const OPEN_HELP =
  "phax open opens the final worktree with the system's default opener, as if you ran that opener on the worktree path. The opener is `open` on macOS and `xdg-open` elsewhere. For a run in awaiting_review, it opens the stopped phase's worktree.\n\nTo open the worktree in an editor of your choice, run that editor on the path that `phax path <run>` prints.";

export function makeOpenCommand(deps: OpenDeps = {}) {
  return defineHomeCommand({
    name: "open",
    summary: "Open the final worktree with the system's default opener",
    help: OPEN_HELP,
    examples: ["phax open usage-cli"],
    input: { args: reject(Schema.Tuple([ShortNameArg])) },
    output: reject(OpenOutput),
    answers: withoutSteps("It opens an editor."),
    // Refused under `--json` as a hand-over, and `terminal` in the catalogue as one, though the
    // opener runs detached: what it opens is for the person at the screen.
    terminal: true,
    prompts: () => true,
    unprompted: "phax path <run> --json names the worktree",
    run: ({ input, preflight }) =>
      Effect.gen(function* () {
        const target = yield* resolveTarget(input.args[0], yield* usableHomeOf(preflight, "open"));
        const { info, qualifiedName, crossProject } = target;
        if (!info.worktreePath) {
          return yield* Effect.fail(
            failedFor(target, `run \`${qualifiedName}\` has no worktree path`),
          );
        }
        const path = info.worktreePath;
        yield* Effect.gen(function* () {
          const editor = yield* Editor;
          yield* editor.open(path);
        }).pipe(
          Effect.provide(deps.editorLayer ?? makeNodeEditorLayer()),
          Effect.mapError((error) =>
            failedFor(target, `the worktree could not be opened: ${error.message}`),
          ),
        );
        return { qualifiedName, crossProject, opened: path };
      }).pipe(Effect.mapError(exposeMessage)),
    exits: handoverExits,
    errors: handoverErrors,
    next: handoverNext,
    texts: handoverTexts,
    render: (value) =>
      [
        ...(value.crossProject ? [`Target: ${value.qualifiedName}`] : []),
        `Opened ${value.opened}`,
      ].join("\n"),
  });
}

/** The commands as the program declares them: real adapters. */
export const enterCommand = makeEnterCommand();
export const enterPhaseCommand = makeEnterPhaseCommand();
export const shellCommand = makeShellCommand();
export const openCommand = makeOpenCommand();

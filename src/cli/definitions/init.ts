// `phax init` as the runner reads it: create phax.json, stamped with its published format, in the
// invocation directory, through the init wizard on a terminal or with detected defaults with
// `--yes`. Under `--json` it answers phax.json as a written-file record, or that the wizard was
// cancelled, and the steps that follow. Without `--yes` the wizard may ask a person something, whether or not stdin is a
// terminal (the predicate reads only the call), so `--json` is refused without `--yes`.
import { Data, Effect, Layer } from "effect";
import * as Schema from "effect/Schema";
import { runInitWizard } from "../../app/initWizard.js";
import { configCreatedSteps, initAbortedSteps } from "../../domain/nextSteps/configSteps.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { NodeFileSystemLayer } from "../../infra/fs.js";
import { NodeGitLayer } from "../../infra/git.js";
import { NodeGitHubLayer } from "../../infra/github.js";
import { makeClackPromptLayer } from "../../infra/prompt.js";
import type { FileSystem } from "../../ports/fs.js";
import type { Git } from "../../ports/git.js";
import type { GitHub } from "../../ports/github.js";
import { PromptCancelled, type Prompt } from "../../ports/prompt.js";
import { NextStep } from "../../schemas/nextStep.js";
import { noSteps, reject, withSteps, Written } from "../commandLibrary/contract/index.js";
import {
  exposeMessage,
  gitRoot,
  MessageFields,
  usableHomeOf,
  recordedPath,
  writtenRecords,
  defineHomeCommand,
} from "./shared.js";

/** The layers a test swaps: the program instance gets the real ones. */
export interface InitLayers {
  readonly all: Layer.Layer<Prompt | FileSystem | Git | GitHub>;
}

/** The real adapters, built when the command runs (a test mocks the prompt module). */
const REAL_INIT_LAYERS: InitLayers = {
  all: Layer.suspend(() =>
    Layer.mergeAll(makeClackPromptLayer(), NodeFileSystemLayer, NodeGitLayer, NodeGitHubLayer),
  ),
};

/** phax.json already exists and was not reconfigured. */
class AlreadyInitializedError extends Data.TaggedError("AlreadyInitializedError")<{
  readonly message: string;
  readonly configPath: string;
}> {}

/** The wizard failed: its error's sentence. */
class InitFailedError extends Data.TaggedError("InitFailedError")<{ readonly message: string }> {}

const InitOutput = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("created"),
    configPath: Schema.String,
    schemaReference: Schema.String,
    interactive: Schema.Boolean,
    packageManager: Schema.Struct({
      name: Schema.Literals(["npm", "pnpm", "yarn", "bun"]),
      from: Schema.Literals(["field", "lock-file", "assumed"]),
      lockFiles: Schema.Array(Schema.String),
      note: Schema.NullOr(Schema.String),
    }),
    written: Schema.Array(Written),
    next: Schema.Array(NextStep),
  }),
  Schema.Struct({ kind: Schema.Literal("aborted"), next: Schema.Array(NextStep) }),
]);

/** The states `init` ends in, each with the function that builds its steps. */
const initAnswers = withSteps([
  ["created", configCreatedSteps],
  ["aborted", initAbortedSteps],
]);

/** Whether stdin is a terminal: Node sets `isTTY` only on one, whatever its type says. */
const stdinIsTerminal = (stream: { readonly isTTY?: boolean }): boolean => stream.isTTY === true;

function makeInitCommand(layers: InitLayers) {
  return defineHomeCommand({
    name: "init",
    summary: "Create phax.json in the current directory",
    help: "phax init creates phax.json in the current directory, and its $schema names the published phax-config format. Use --force to overwrite an existing phax.json.\n\nIt does not connect to any network or external service.",
    examples: ["phax init", "phax init --force"],
    input: {
      flags: reject(
        Schema.Struct({
          force: Schema.optionalKey(
            Schema.Boolean.annotate({
              description: "Overwrite and reconfigure an existing phax.json",
            }),
          ),
          yes: Schema.optionalKey(
            Schema.Boolean.annotate({
              description: "Accept detected defaults without prompting",
            }),
          ),
        }),
      ),
    },
    output: reject(InitOutput),
    answers: initAnswers,
    // Without --yes the wizard may ask a person, a terminal or not.
    prompts: (input) => input.flags.yes !== true,
    unprompted: "pass --yes",
    run: ({ input, preflight, nextFor }) =>
      Effect.gen(function* () {
        const cwd = process.cwd();
        const interactive = stdinIsTerminal(process.stdin) && input.flags.yes !== true;
        const outcome = yield* runInitWizard({
          cwd,
          ...(input.flags.force === true ? { force: true } : {}),
          interactive,
          home: yield* usableHomeOf(preflight, "init"),
        }).pipe(
          Effect.provide(layers.all),
          Effect.map((result) => ({ cancelled: false as const, result })),
          Effect.catchIf(
            (error) => error instanceof PromptCancelled,
            () => Effect.succeed({ cancelled: true as const }),
          ),
          Effect.catch((error) => Effect.fail(new InitFailedError({ message: error.message }))),
        );
        if (outcome.cancelled) {
          return { kind: "aborted" as const, next: initAnswers.steps({ aborted: true }, nextFor) };
        }
        const result = outcome.result;
        if (result.kind === "already_initialized") {
          return yield* Effect.fail(
            new AlreadyInitializedError({
              message: `phax is already initialized\n  at: ${result.configPath}\nhelp: pass \`--force\` to reconfigure`,
              configPath: result.configPath,
            }),
          );
        }
        const root = gitRoot(cwd) ?? cwd;
        return {
          kind: "created" as const,
          configPath: result.configPath,
          schemaReference: result.schemaReference,
          interactive,
          packageManager: result.packageManager,
          written: yield* writtenRecords([recordedPath(result.configPath, root)], root),
          next: initAnswers.steps({ created: true }, nextFor),
        };
      }).pipe(Effect.mapError(exposeMessage)),
    // Reconfiguring overwrites, so the flag that does it stays in the sentence.
    next: { AlreadyInitializedError: noSteps, InitFailedError: noSteps },
    exits: { AlreadyInitializedError: 1, InitFailedError: 1 },
    errors: {
      AlreadyInitializedError: Schema.Struct({ message: Schema.String, configPath: Schema.String }),
      InitFailedError: MessageFields,
    },
    texts: {
      AlreadyInitializedError: (error) => error.message,
      InitFailedError: (error) => error.message,
    },
    // The wizard shows the note on a terminal; without it the note goes to stderr.
    notes: (value) =>
      value.kind === "created" && !value.interactive && value.packageManager.note !== null
        ? value.packageManager.note
        : "",
    render: (value) => {
      if (value.kind === "aborted") return "phax init aborted — no changes written.";
      const lines = [
        `Created PHAX config: ${value.configPath}`,
        `Schema: ${value.schemaReference}`,
      ];
      return [...lines, stepList(value.next)].join("\n");
    },
  });
}

export const initCommand = makeInitCommand(REAL_INIT_LAYERS);

// What phax's command definitions share: the configuration read as a run's first step, the
// repository and a path argument made repo-relative, the fields an error line carries, the
// refusal of a confirming command called with neither --yes nor --dry-run, and the errors of a
// command that runs an agent session.
import { execSync } from "node:child_process";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { Data, Effect, Result } from "effect";
import * as Schema from "effect/Schema";
import { loadConfig } from "../../app/loadConfig.js";
import type { UsableHome } from "../../app/phaxHome.js";
import {
  CONFIRMATION_REQUIRED_EXIT,
  confirmationRequiredMessage,
} from "../../domain/confirmation.js";
import {
  ArtifactCommitFailedError,
  type ConfigValidationError,
  type LegacyRunRefusedError,
  ObsoleteProviderFileError,
  OlderConfigLayersError,
  problemTextOf,
} from "../../domain/errors.js";
import { SETUP_PROVIDERS_STEP, UPGRADE_CONFIG_STEP } from "../../domain/nextSteps/configSteps.js";
import { makeRootedNodeFileSystemLayer } from "../../infra/fs.js";
import { FileSystem } from "../../ports/fs.js";
import type { NextStep } from "../../schemas/nextStep.js";
import type { ResolvedConfig } from "../../schemas/phaxConfig.js";
import type { FormatId } from "../../schemas/schemaUrl.js";
import { currentSchemaUrl } from "../../schemas/persisted.js";
import {
  CompleterAnnotationId,
  defineCommand,
  noSteps,
  Written,
  written,
} from "../commandLibrary/contract/index.js";
import {
  configErrorSteps,
  configErrorText,
  configProblemText,
} from "../commands/reportConfigError.js";
import { exitCodeForAuthoringError } from "../commands/runLayers.js";
import { type CauseReport, splitFollowUps } from "../commands/sessionFailureOutput.js";

/** The fields of an error these commands declare, as the catalogue lists them: its message. */
export const MessageFields = Schema.Struct({ message: Schema.String });

/** An error as the runner reads its fields: a `Data.TaggedError` keeps its `message` off its
 *  enumerable own fields, so the `error` line under `--json` would carry none. The error stays
 *  the instance it was, so that `texts` and `next` read what its class computes, and its message
 *  becomes the last of its fields when there is one. */
export function exposeMessage<E extends { readonly _tag: string; readonly message: string }>(
  error: E,
): E {
  const { message } = error;
  if (message === "") return error;
  Reflect.deleteProperty(error, "message");
  Object.defineProperty(error, "message", { value: message, enumerable: true, configurable: true });
  return error;
}

/** An error's sentence before its steps: the text of a refusal whose command declares `next`. */
export const problemText = (error: { readonly message: string }): string => problemTextOf(error);

/** The step that follows a routing file phax does not read: rewriting a providers.json that
 *  holds what phax no longer reads. Any other problem is corrected by hand. */
export const routingFileSteps = (error: ConfigValidationError): ReadonlyArray<NextStep> =>
  error instanceof ObsoleteProviderFileError ? [SETUP_PROVIDERS_STEP] : [];

/** A path phax found itself, given from the repository root, as a command run from the
 *  invocation directory names it. */
export function callerPath(repoRelPath: string): string {
  const cwd = process.cwd();
  return relative(cwd, resolve(findGitRoot(cwd), repoRelPath));
}

// ── A confirming command's refusal ──────────────────────────────────────────────

/** A call that would act with neither `--yes` nor `--dry-run`: the sentence of
 *  confirmationRequiredMessage, which names the command, its action and both flags. */
export class ConfirmationRequiredError extends Data.TaggedError("ConfirmationRequiredError")<{
  readonly message: string;
}> {}

/** The refusal of a call that would act unconfirmed, its message among its fields so the `error`
 *  line under `--json` carries it. */
export function confirmationRequired(command: string, action: string): ConfirmationRequiredError {
  return exposeMessage(
    new ConfirmationRequiredError({ message: confirmationRequiredMessage(command, action) }),
  );
}

/** What a confirming command spreads into its contract's `exits`, `errors` and `texts`: exit 15,
 *  the message as its field, and `✗ <message>` on stderr. */
export const confirmationExits = {
  ConfirmationRequiredError: CONFIRMATION_REQUIRED_EXIT,
} as const;

export const confirmationErrors = { ConfirmationRequiredError: MessageFields } as const;

/** The refusal names two flags and no command: the caller chooses which to give. */
export const confirmationNext = { ConfirmationRequiredError: noSteps } as const;

export const confirmationTexts = {
  ConfirmationRequiredError: (error: ConfirmationRequiredError): string => `✗ ${error.message}`,
} as const;

// ── A configuration in the 0.47 shape ───────────────────────────────────────────

/** The older-shape refusal (`OlderConfigLayersError`) in a command whose other configuration
 *  refusals exit 1: its own tag, so it exits 2 as in every other configuration-loading command,
 *  with the configuration error's fields. */
class OlderConfigRefusedError extends Data.TaggedError("OlderConfigRefusedError")<{
  readonly message: string;
  readonly path?: string | undefined;
}> {
  readonly #problem: string;

  constructor(refused: OlderConfigLayersError) {
    super({ message: refused.message, path: refused.path });
    this.#problem = refused.problemText;
  }

  get problemText(): string {
    return this.#problem;
  }
}

/** What such a command spreads into its contract's `exits`, `errors` and `texts`: exit 2, the
 *  message as its field, and the message under an `error: ` label on stderr. */
export const olderConfigExits = { OlderConfigRefusedError: 2 } as const;

export const olderConfigErrors = { OlderConfigRefusedError: MessageFields } as const;

export const olderConfigTexts = {
  OlderConfigRefusedError: (error: OlderConfigRefusedError): string => `error: ${error.message}`,
} as const;

/** What such a command spreads into its `next` and, in place of `olderConfigTexts`, its `texts`:
 *  the upgrade as a step, and the message without the help line that names it. */
export const olderConfigNext = {
  OlderConfigRefusedError: (): ReadonlyArray<NextStep> => [UPGRADE_CONFIG_STEP],
} as const;

export const olderConfigProblemTexts = {
  OlderConfigRefusedError: (error: OlderConfigRefusedError): string =>
    `error: ${error.problemText}`,
} as const;

/** `exposeMessage` for such a command: an `OlderConfigLayersError` becomes its
 *  `OlderConfigRefusedError`, every other error is kept. */
export function exposeOlderConfig<E extends { readonly _tag: string; readonly message: string }>(
  error: E,
): E | OlderConfigRefusedError {
  return error instanceof OlderConfigLayersError
    ? exposeMessage(new OlderConfigRefusedError(error))
    : exposeMessage(error);
}

// ── A run an earlier phax started ───────────────────────────────────────────────

/** The fields of the legacy refusal's `error` line: its sentence, the run, the shape its
 *  run-status.json reads in and the running release. */
const LegacyRunFields = Schema.Struct({
  message: Schema.String,
  run: Schema.String,
  stamp: Schema.String,
  release: Schema.String,
});

/** What a command that writes a named run's status spreads into its contract's `exits`, `errors`
 *  and `texts` for a run an earlier phax started: exit 2, its fields, and its sentence on stderr.
 *  The command fails with the use case's LegacyRunRefusedError through `exposeMessage`. */
export const legacyRunExits = { LegacyRunRefusedError: 2 } as const;

export const legacyRunErrors = { LegacyRunRefusedError: LegacyRunFields } as const;

/** The remedy is a release of phax that is not this one, so no command of this one. */
export const legacyRunNext = { LegacyRunRefusedError: noSteps } as const;

export const legacyRunTexts = {
  LegacyRunRefusedError: (error: LegacyRunRefusedError): string => error.message,
} as const;

/** How a phax command is defined: its run reads the home the program preflight checked, as its
 *  context's `preflight`. */
export const defineHomeCommand = defineCommand.expecting<UsableHome>();

/** The phax home of this call: `preflight`, its run context's, the home the program preflight
 *  checked, never recomputed. Its absence is a defect naming `command`: only a free command
 *  (`completions`) runs without the preflight, and it reads no home. */
export function usableHomeOf(
  preflight: UsableHome | undefined,
  command: string,
): Effect.Effect<UsableHome> {
  return preflight === undefined
    ? Effect.die(
        new Error(`phax ${command} was handed no checked home: the program preflight did not run`),
      )
    : Effect.succeed(preflight);
}

/** The configuration of the invocation directory's repository, its overlay read from `home`, or
 *  the error that refused it. */
export function configured(home: UsableHome): Effect.Effect<ResolvedConfig, ConfigValidationError> {
  return Effect.suspend(() => {
    const config = loadConfig(process.cwd(), home);
    return Result.isFailure(config) ? Effect.fail(config.failure) : Effect.succeed(config.success);
  });
}

/** The root of the working tree holding `startDir`, or undefined outside any. */
export function gitRoot(startDir: string): string | undefined {
  try {
    const root = execSync("git rev-parse --show-toplevel", {
      cwd: startDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return root.length > 0 ? root : undefined;
  } catch {
    return undefined;
  }
}

/** The root of the working tree holding `startDir`, or `startDir` outside any. */
export function findGitRoot(startDir: string): string {
  return gitRoot(startDir) ?? startDir;
}

/** `path` absolutized against the invocation directory, and made repo-relative and POSIX:
 *  classifyArtifactPath matches on repo-relative paths, and a path outside the repository yields
 *  `../…`, which never classifies as an artifact. */
export function repoPaths(
  path: string,
  repoRoot: string,
): { readonly absolute: string; readonly repoRelPath: string } {
  const absolute = resolve(process.cwd(), path);
  return { absolute, repoRelPath: relative(repoRoot, absolute).split(sep).join("/") };
}

/** A run's short name, as every definition that takes a run declares it: with the completer that
 *  lists the runs (`phax ls --complete`), written once in the usage spec for the identifier. */
export const ShortNameArg = Schema.String.annotate({
  identifier: "short-name",
  description: "Run short name, e.g. usage-cli",
  [CompleterAnnotationId]: { run: "phax ls --complete", descriptions: true },
});

/** A written file's path as its record names it: from the repository root when the file is inside
 *  the repository holding `root`, else absolute (~/.phax and ~/.claude have no repository root,
 *  nor has a file written outside any repository, whose `root` is undefined). */
export function recordedPath(path: string, root: string | undefined): string {
  if (root === undefined) return path;
  const relation = relative(root, path);
  return relation === "" || relation.startsWith("..") || isAbsolute(relation)
    ? path
    : relation.split(sep).join("/");
}

/** The annotation that names a published format as an output's JSON Schema: a reference to the
 *  format's current shape, which the catalogue writes in place of the generated schema. */
export function publishedFormat(formatId: FormatId): {
  readonly jsonSchema: { readonly $ref: string };
} {
  return { jsonSchema: { $ref: currentSchemaUrl(formatId) } };
}

/** The records of the repo-relative files that exist now, each read back from the disk: a path
 *  deleted or never written is left out. A file unreadable after it was found is a defect. */
export function writtenRecords(
  paths: ReadonlyArray<string>,
  repoRoot: string,
): Effect.Effect<ReadonlyArray<Written>> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const records: Written[] = [];
    for (const path of paths) {
      if (!(yield* fs.exists(path))) continue;
      records.push(yield* written(path, yield* fs.readBytes(path)));
    }
    return records;
  }).pipe(Effect.provide(makeRootedNodeFileSystemLayer(repoRoot)), Effect.orDie);
}

/** A failed commit after the files were written: the sentence of the use case's error, and the
 *  files the failed command left in the working tree, which the runner lifts into the `error`
 *  line's `written`. */
export class CommitFailedError extends Data.TaggedError("ArtifactCommitFailedError")<{
  readonly message: string;
  readonly written: ReadonlyArray<Written>;
}> {}

/** The fields of a failed commit's error, as the catalogue lists them. */
export const CommitFailedFields = Schema.Struct({
  message: Schema.String,
  written: Schema.Array(Written),
});

// ── A session command's record ──────────────────────────────────────────────────

/** What became of a session's record (a decision or an authoring record): written with its key,
 *  the note of a record kept on a diverged or unrelated records branch (or null) and the warning
 *  of a push that failed (or null); off; or not written with its warning. */
export const RecordOutcome = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("written"),
    key: Schema.String,
    branchNote: Schema.NullOr(Schema.String),
    pushWarning: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({ kind: Schema.Literal("off") }),
  Schema.Struct({ kind: Schema.Literal("not-written"), warning: Schema.String }),
]);

export type RecordOutcome = typeof RecordOutcome.Type;

/** A record's outcome from the use case's record and push, with the sentences of their
 *  warnings (`warningOf`, `pushWarningOf`) and the fallback when a refusal has none. */
export function recordOutcome<R extends { readonly kind: string }, P>(
  record: R,
  push: P,
  sentences: {
    readonly warningOf: (record: R) => string | undefined;
    readonly pushWarningOf: (push: P) => string | undefined;
    readonly fallback: string;
  },
): RecordOutcome {
  if (record.kind === "written") {
    // A written record can still owe a note (kept on a diverged records branch),
    // its own field beside the push's warning: pushWarning stays a failed push.
    return {
      kind: "written",
      key: String(Reflect.get(record, "key")),
      branchNote: sentences.warningOf(record) ?? null,
      pushWarning: sentences.pushWarningOf(push) ?? null,
    };
  }
  if (record.kind === "records-off") return { kind: "off" };
  return { kind: "not-written", warning: sentences.warningOf(record) ?? sentences.fallback };
}

/** The notes of a record's outcome: its warning, or its push's, on stderr after the answer. */
export function recordNotes(record: RecordOutcome): string {
  if (record.kind === "not-written") return record.warning;
  if (record.kind === "written") {
    return [record.branchNote, record.pushWarning].filter((note) => note !== null).join("\n");
  }
  return "";
}

// ── A session command's failure ─────────────────────────────────────────────────

/** What a command running an agent session (`artifact decide`, `artifact new --headless`) fails
 *  with, whatever the use case's error: its first line's sentence (`message`), the lines a person
 *  reads on stderr (`lines`: the failure, the session, the files to read, the retry), the warnings
 *  that ride on it (`followUps`: the record's and its push's), and the files left written in the
 *  working tree (`written`: the artifact and its sidecar when only the commit failed, else none).
 *  `next` holds the cause's steps, then each follow-up's; the runner owns it, as it does
 *  `written`. */
interface SessionCommandFields {
  readonly message: string;
  readonly lines: ReadonlyArray<string>;
  readonly followUps: ReadonlyArray<string>;
  readonly written: ReadonlyArray<Written>;
  readonly next: ReadonlyArray<NextStep>;
}

/** The fields of a session command's error, as the catalogue lists them. */
const SessionCommandFailureFields = Schema.Struct({
  message: Schema.String,
  lines: Schema.Array(Schema.String),
  followUps: Schema.Array(Schema.String),
  written: Schema.Array(Written),
});

/** Exit 1: a read, git or prompt failure, a config the command could not load. */
class CommandFailedError extends Data.TaggedError("CommandFailedError")<SessionCommandFields> {}

/** Exit 2: an invalid routing configuration. */
class ConfigInvalidError extends Data.TaggedError("ConfigInvalidError")<SessionCommandFields> {}

/** Exit 5: a failed agent session, or an answer refused after the one corrective resume. */
class SessionFailedError extends Data.TaggedError("SessionFailedError")<SessionCommandFields> {}

/** Exit 8: a provider rate or usage limit. */
class ProviderLimitError extends Data.TaggedError("ProviderLimitError")<SessionCommandFields> {}

/** Exit 11: the security policy refused the session. */
class SecurityRefusedError extends Data.TaggedError("SecurityRefusedError")<SessionCommandFields> {}

/** Exit 12: an artifact refusal, or a failed commit that left the files written. */
class ArtifactRefusedError extends Data.TaggedError("ArtifactRefusedError")<SessionCommandFields> {}

/** Exit 14: the provider was unreachable (a network failure). */
class ProviderUnreachableError extends Data.TaggedError(
  "ProviderUnreachableError",
)<SessionCommandFields> {}

export type SessionCommandError =
  | CommandFailedError
  | ConfigInvalidError
  | SessionFailedError
  | ProviderLimitError
  | SecurityRefusedError
  | ArtifactRefusedError
  | ProviderUnreachableError;

/** The session command error for an exit code (exitCodeForAuthoringError's), with the text it
 *  prints before its steps: its lines, then its follow-ups, both without the commands the steps
 *  hold. That text is the error's `problemText`, as on every error whose steps replace a help
 *  line, and is not enumerable, so it is not one of the error's fields. */
function sessionCommandError(
  code: number,
  fields: SessionCommandFields,
  problem: ReadonlyArray<string>,
): SessionCommandError {
  return Object.defineProperty(errorForCode(code, fields), "problemText", {
    value: problem.join("\n"),
  });
}

/** One tag per exit code. */
function errorForCode(code: number, fields: SessionCommandFields): SessionCommandError {
  switch (code) {
    case 2:
      return new ConfigInvalidError(fields);
    case 5:
      return new SessionFailedError(fields);
    case 8:
      return new ProviderLimitError(fields);
    case 11:
      return new SecurityRefusedError(fields);
    case 12:
      return new ArtifactRefusedError(fields);
    case 14:
      return new ProviderUnreachableError(fields);
    default:
      return new CommandFailedError(fields);
  }
}

/** A session command's refusal or failure before anything ran, as one sentence and its code, with
 *  the steps that correct it and, when the sentence names their commands, the sentence without
 *  them. */
export function sessionCommandRefusal(
  code: number,
  line: string,
  next: ReadonlyArray<NextStep> = [],
  problem: string = line,
): SessionCommandError {
  const fields = { message: line, lines: [line], followUps: [], written: [], next };
  return sessionCommandError(code, fields, [problem]);
}

/** A session command's refusal of a configuration it could not load. */
export function sessionConfigRefusal(error: ConfigValidationError): SessionCommandError {
  return sessionCommandRefusal(
    1,
    configErrorText(error),
    configErrorSteps(error),
    configProblemText(error),
  );
}

/** A session command's refusal of a routing file it could not load. */
export function sessionRoutingRefusal(error: ConfigValidationError): SessionCommandError {
  const failed = "Failed to load routing config: ";
  return sessionCommandRefusal(
    1,
    `${failed}${error.message}`,
    routingFileSteps(error),
    failed + problemTextOf(error),
  );
}

/** What a session command declares of its errors: the codes, the fields and today's text — its
 *  lines, then each follow-up warning. */
export const sessionCommandExits = {
  CommandFailedError: 1,
  ConfigInvalidError: 2,
  SessionFailedError: 5,
  ProviderLimitError: 8,
  SecurityRefusedError: 11,
  ArtifactRefusedError: 12,
  ProviderUnreachableError: 14,
} as const;

export const sessionCommandErrors = {
  CommandFailedError: SessionCommandFailureFields,
  ConfigInvalidError: SessionCommandFailureFields,
  SessionFailedError: SessionCommandFailureFields,
  ProviderLimitError: SessionCommandFailureFields,
  SecurityRefusedError: SessionCommandFailureFields,
  ArtifactRefusedError: SessionCommandFailureFields,
  ProviderUnreachableError: SessionCommandFailureFields,
} as const;

/** A session command's use-case failure as the error the command declares: the code
 *  exitCodeForAuthoringError gives it, the cause's lines and steps (`reportOf`), the follow-up
 *  warnings that ride on it with their steps, and, when only the commit failed, the files it left
 *  written in the repository, each read back from the disk. */
export function sessionFailure(
  failure: unknown,
  reportOf: (cause: unknown) => CauseReport,
  repoRoot: string,
): Effect.Effect<SessionCommandError> {
  return Effect.gen(function* () {
    const { cause, followUps, problems, next } = splitFollowUps(failure);
    const report = reportOf(cause);
    const leftWritten =
      cause instanceof ArtifactCommitFailedError
        ? yield* writtenRecords(cause.paths, repoRoot)
        : [];
    const fields = {
      message: report.lines[0] ?? "",
      lines: report.lines,
      followUps,
      written: leftWritten,
      next: [...report.next, ...next],
    };
    const problem = [...report.problem, ...problems];
    return sessionCommandError(exitCodeForAuthoringError(failure), fields, problem);
  });
}

/** The steps an error was built with: for a session command's, its cause's then its follow-ups'. */
export const ownNext = (error: {
  readonly next: ReadonlyArray<NextStep>;
}): ReadonlyArray<NextStep> => error.next;

/** What a session command declares of its errors' steps. An invalid routing configuration is
 *  refused before any session, by a sentence that names no command. */
export const sessionCommandNext = {
  CommandFailedError: ownNext,
  ConfigInvalidError: noSteps,
  SessionFailedError: ownNext,
  ProviderLimitError: ownNext,
  SecurityRefusedError: ownNext,
  ArtifactRefusedError: ownNext,
  ProviderUnreachableError: ownNext,
} as const;

export const sessionCommandTexts = {
  CommandFailedError: problemText,
  ConfigInvalidError: problemText,
  SessionFailedError: problemText,
  ProviderLimitError: problemText,
  SecurityRefusedError: problemText,
  ArtifactRefusedError: problemText,
  ProviderUnreachableError: problemText,
} as const;

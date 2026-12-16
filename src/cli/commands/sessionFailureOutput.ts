import { basename, dirname } from "node:path";
import {
  AgentSessionFailedError,
  FailureWithFollowUpsError,
  HandoffPausedError,
  HandoffRefusedError,
  RateLimitError,
  UsageLimitError,
} from "../../domain/errors.js";
import { MAX_HANDOFF_CORRECTIONS } from "../../domain/handoff/prompt.js";
import { NOT_AUTHENTICATED_REMEDY_LINES } from "../../domain/session/claudeAuthentication.js";
import { sessionFailureLine } from "../../domain/session/failureError.js";
import type { SessionFailure } from "../../domain/session/outcome.js";
import { buildWhatsNext, renderWhatsNext } from "../../domain/whatsNext.js";

/** What a command renders: a failed session's error, or a limit built from one. */
export type SessionFailureError = AgentSessionFailedError | RateLimitError | UsageLimitError;

export function isSessionFailureError(err: unknown): err is SessionFailureError {
  return (
    err instanceof AgentSessionFailedError ||
    err instanceof RateLimitError ||
    err instanceof UsageLimitError
  );
}

/**
 * A failure split into its cause and the follow-up warnings that ride on it:
 * a command prints the cause's lines first, then each follow-up.
 */
export function splitFollowUps(err: unknown): {
  readonly cause: unknown;
  readonly followUps: readonly string[];
} {
  return err instanceof FailureWithFollowUpsError
    ? { cause: err.cause, followUps: err.followUps }
    : { cause: err, followUps: [] };
}

const SAFE_WORD = /^[A-Za-z0-9_@%+=:,./-]+$/;

function quoteWord(word: string): string {
  if (word !== "" && SAFE_WORD.test(word)) return word;
  return `'${word.replaceAll("'", "'\\''")}'`;
}

/** `phax` plus the words, each quoted only where a shell needs it. */
export function retryCommandLine(words: readonly string[]): string {
  return ["phax", ...words.map(quoteWord)].join(" ");
}

function pointerLine(agentErrorLog: string | null, transcript: string | null): string | null {
  const inLogFolder =
    agentErrorLog !== null && transcript !== null && dirname(agentErrorLog) === dirname(transcript);
  const names = [
    agentErrorLog,
    transcript === null ? null : inLogFolder ? basename(transcript) : transcript,
  ].filter((name): name is string => name !== null);
  return names.length === 0 ? null : `more: ${names.join(" and ")}`;
}

/**
 * The lines a command prints for a failed agent session: the failure line, the
 * session id when the provider reported one, for a network failure given a retry
 * command the command to run again, then the files to read.
 */
export function renderSessionFailure(
  err: SessionFailureError,
  retry: string | null,
): readonly string[] {
  const failure: SessionFailure | null =
    err instanceof AgentSessionFailedError ? err.failure : null;
  const lines = [`✗ ${failure === null ? err.message : sessionFailureLine(failure)}`];
  if (failure?.kind === "not-authenticated") {
    lines.push(...NOT_AUTHENTICATED_REMEDY_LINES.map((line) => `  ${line}`));
  }
  if (failure?.sessionId != null) lines.push(`  session: ${failure.sessionId}`);
  if (failure?.kind === "network" && retry !== null) {
    lines.push(`help: retry once the network is back: \`${retry}\``);
  }
  const pointers = pointerLine(err.agentErrorLog ?? null, err.transcript ?? null);
  if (pointers !== null) lines.push(pointers);
  return lines;
}

/**
 * The failure of a run that paused on a lost network, or null for any other
 * error: only a pause names its phase, so a network failure raised elsewhere
 * (a stop's close, plan extraction) keeps the retry of the command that ran.
 */
export function pausedNetworkFailure(err: unknown): AgentSessionFailedError | null {
  return err instanceof AgentSessionFailedError &&
    err.failure.kind === "network" &&
    err.phaseId !== undefined
    ? err
    : null;
}

/** The failed session of a paused handoff turn, or null for a handoff that came back incomplete. */
export function pausedHandoffFailure(err: unknown): AgentSessionFailedError | null {
  return err instanceof HandoffPausedError && err.cause instanceof AgentSessionFailedError
    ? err.cause
    : null;
}

/** A phase whose handoff draft still did not decode after its corrective resumes. */
interface HandoffRefusal {
  readonly phaseId: string;
  /** The rendered decoder findings, in the judgment's order. */
  readonly findings: readonly string[];
}

/** The refused handoff a run paused on, or null for any other error. */
export function pausedHandoffRefusal(err: unknown): HandoffRefusal | null {
  return err instanceof HandoffPausedError && err.cause instanceof HandoffRefusedError
    ? { phaseId: err.phaseId, findings: err.cause.findings }
    : null;
}

/**
 * What a run whose handoff was refused prints: the phase and its refusal, then,
 * indented, each finding and the resume that runs the handoff turn again.
 */
export function renderHandoffRefusedPause(
  refusal: HandoffRefusal,
  shortName: string,
): readonly string[] {
  return [
    `⏸ ${refusal.phaseId}: handoff refused after ${MAX_HANDOFF_CORRECTIONS} corrective resumes`,
    ...refusal.findings.map((finding) => `  ${finding}`),
    `help: \`${resumeRetryCommand(shortName)}\` runs the handoff turn again`,
  ];
}

/**
 * The `phax resume` that retries a paused run: the plain `phax resume <run> --yes`, since the run
 * records its provider priority and every resume keeps it.
 */
export function resumeRetryCommand(shortName: string): string {
  return retryCommandLine(["resume", shortName, "--yes"]);
}

/**
 * What a run that paused on a network failure prints: the failure, the run's
 * pause with the one command to run once the network is back, and where the
 * resume instructions are.
 */
export function renderNetworkPause(
  err: AgentSessionFailedError,
  shortName: string,
  resumeInstructionsPath: string,
): readonly string[] {
  const next = buildWhatsNext({ kind: "network", shortName, phaseId: err.phaseId }, new Date());
  return [
    ...renderSessionFailure(err, null),
    renderWhatsNext(next),
    `See ${resumeInstructionsPath} for details.`,
  ];
}

/**
 * What a run whose handoff turn failed prints: the failure, then the resume
 * that re-runs only the handoff (for a network failure, the retry line).
 */
export function renderHandoffTurnPause(
  err: AgentSessionFailedError,
  shortName: string,
): readonly string[] {
  const resume = resumeRetryCommand(shortName);
  const lines = renderSessionFailure(err, resume);
  if (err.failure.kind === "network") return lines;
  // The remedy goes before the files to read, as in every failure.
  const more = lines.findIndex((line) => line.startsWith("more: "));
  const at = more === -1 ? lines.length : more;
  return [
    ...lines.slice(0, at),
    `help: \`${resume}\` re-runs only the handoff`,
    ...lines.slice(at),
  ];
}

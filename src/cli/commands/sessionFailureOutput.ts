import { basename, dirname } from "node:path";
import {
  AgentInvocationError,
  AgentSessionFailedError,
  DecideRefusedError,
  DocumentMigrationRequiredError,
  FailureWithFollowUpsError,
  HandoffPausedError,
  HandoffRefusedError,
  RateLimitError,
  ReviseRefusedError,
  UsageLimitError,
} from "../../domain/errors.js";
import { MAX_HANDOFF_CORRECTIONS } from "../../domain/handoff/prompt.js";
import {
  MIGRATE_DOCUMENTS_STEP,
  rerunCommand,
  rerunStep,
  type SessionCall,
  sessionRemedySteps,
  type SessionRerun,
} from "../../domain/nextSteps/artifactSteps.js";
import { phaxStep, type RunnableStep } from "../../domain/nextSteps/step.js";
import { NOT_AUTHENTICATED_REMEDY_LINES } from "../../domain/session/claudeAuthentication.js";
import { sessionFailureLine } from "../../domain/session/failureError.js";
import type { SessionFailure } from "../../domain/session/outcome.js";
import { buildWhatsNext, renderWhatsNext } from "../../domain/whatsNext.js";
import type { NextStep } from "../../schemas/nextStep.js";
import { renderAgentInvocationError } from "./runLayers.js";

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
 * a command prints the cause's lines first, then each follow-up. `followUps`
 * are the sentences, `problems` the same sentences without the commands that
 * `next` holds as steps.
 */
export function splitFollowUps(err: unknown): {
  readonly cause: unknown;
  readonly followUps: readonly string[];
  readonly problems: readonly string[];
  readonly next: readonly NextStep[];
} {
  if (!(err instanceof FailureWithFollowUpsError)) {
    return { cause: err, followUps: [], problems: [], next: [] };
  }
  return {
    cause: err.cause,
    followUps: err.followUps.map((followUp) => followUp.text),
    problems: err.followUps.map((followUp) => followUp.problem ?? followUp.text),
    next: err.followUps.flatMap((followUp) => followUp.next),
  };
}

/** The step that runs a command again after a lost network: `phax` plus the words. */
export function retryStep(
  words: readonly string[],
  approval: NextStep["approval"] = "none",
): RunnableStep {
  return phaxStep(words, "Once the network is back, run the command again.", approval);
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

/** A session command's failure, as the command's error carries it. */
export interface CauseReport {
  /** The lines of the sentence, with the commands it names. */
  readonly lines: readonly string[];
  /** The same lines without the commands that `next` holds as steps. */
  readonly problem: readonly string[];
  readonly next: readonly NextStep[];
}

/** A report whose sentence names no command. */
const bareReport = (lines: readonly string[]): CauseReport => ({ lines, problem: lines, next: [] });

/** The steps that correct a refused artifact command, or null for a cause that has none. */
function refusalSteps(
  cause: unknown,
  call: SessionCall | SessionRerun,
): { readonly problem: string; readonly next: readonly NextStep[] } | null {
  if (cause instanceof DocumentMigrationRequiredError) {
    return { problem: cause.problemText, next: [MIGRATE_DOCUMENTS_STEP] };
  }
  const refused = cause instanceof DecideRefusedError || cause instanceof ReviseRefusedError;
  if (!refused || cause.remedied === undefined || !("path" in call)) return null;
  const { problem, remedy } = cause.remedied;
  return { problem, next: sessionRemedySteps(remedy, call) };
}

/**
 * The report of a session command's failure: a failed session's, with the call
 * to run again after a network failure; an agent that could not start, with its
 * stderr; else the cause's sentence after `label`, with the steps of a refusal.
 */
export function sessionCauseReport(
  cause: unknown,
  call: SessionCall | SessionRerun,
  label = "",
): CauseReport {
  if (isSessionFailureError(cause)) {
    const problem = renderSessionFailure(cause, null);
    const offline = cause instanceof AgentSessionFailedError && cause.failure.kind === "network";
    if (!offline) return bareReport(problem);
    return {
      lines: renderSessionFailure(cause, rerunCommand(call)),
      problem,
      next: [rerunStep(call, "Once the network is back, run the command again")],
    };
  }
  if (cause instanceof AgentInvocationError && label === "") {
    const { message, logHint } = renderAgentInvocationError(cause);
    return bareReport(logHint === undefined ? [`✗ ${message}`] : [`✗ ${message}`, `  ${logHint}`]);
  }
  const line = `✗ ${label}${cause instanceof Error ? cause.message : String(cause)}`;
  const steps = refusalSteps(cause, call);
  return steps === null
    ? bareReport([line])
    : { lines: [line], problem: [`✗ ${label}${steps.problem}`], next: steps.next };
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

/** A pause as a run reports it: its steps, and the lines a person reads, which render them. */
interface PauseReport {
  readonly next: readonly NextStep[];
  readonly lines: readonly string[];
}

/**
 * The pause of a run whose handoff was refused: the phase and its refusal, then,
 * indented, each finding, then the steps.
 */
export function handoffRefusedPause(refusal: HandoffRefusal, shortName: string): PauseReport {
  const whatsNext = buildWhatsNext(
    { kind: "handoff_refused", shortName, phaseId: refusal.phaseId },
    new Date(),
  );
  return {
    next: whatsNext.steps,
    lines: [
      `⏸ ${refusal.phaseId}: handoff refused after ${MAX_HANDOFF_CORRECTIONS} corrective resumes`,
      ...refusal.findings.map((finding) => `  ${finding}`),
      renderWhatsNext(whatsNext),
    ],
  };
}

/**
 * The pause of a run that lost the network: the failure, the steps, and where
 * the resume instructions are.
 */
export function networkPause(
  err: AgentSessionFailedError,
  shortName: string,
  resumeInstructionsPath: string,
): PauseReport {
  const whatsNext = buildWhatsNext(
    { kind: "network", shortName, phaseId: err.phaseId },
    new Date(),
  );
  return {
    next: whatsNext.steps,
    lines: [
      ...renderSessionFailure(err, null),
      renderWhatsNext(whatsNext),
      `See ${resumeInstructionsPath} for details.`,
    ],
  };
}

/** The pause of a run whose handoff turn failed: the failure, then the steps. */
export function handoffTurnPause(err: AgentSessionFailedError, shortName: string): PauseReport {
  const whatsNext = buildWhatsNext(
    { kind: "handoff_turn", shortName, phaseId: err.phaseId },
    new Date(),
  );
  return {
    next: whatsNext.steps,
    lines: [...renderSessionFailure(err, null), renderWhatsNext(whatsNext)],
  };
}

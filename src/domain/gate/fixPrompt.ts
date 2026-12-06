import type { GateFinding } from "../../schemas/gateReport.js";
import { renderReportLocation as renderLocation } from "../reportLocation.js";
import { GATE_ONLY_READS } from "./beforeGate.js";
import type { PipeSide } from "./pipeOutcome.js";
import { onOneLine } from "../reportText.js";
import {
  describeProtectedChange,
  type NonEmptyProtectedChanges,
  type ProtectedChange,
} from "../security/protectedPaths.js";

/** A configured or acceptance step failed; the attempt may also have changed protected paths. */
interface StepFailurePromptInput {
  readonly command: string;
  readonly exitCode: number;
  readonly attempt: number;
  readonly logContent: string;
  readonly logPath: string;
  /** The findings of the checked gate report that failed the step, or null:
   *  a log step or a broken step gets the raw-log prompt. */
  readonly reportFindings: {
    readonly step: number;
    readonly findings: readonly GateFinding[];
  } | null;
  /** The ids the same step's checked report listed in the phase's previous
   *  gate attempt: each finding with one of them is marked `still failing`. */
  readonly stillFailing: ReadonlySet<string>;
  /** Which step failed: a configured gate step, which the agent may run, or
   *  the acceptance step, which only phax runs, at the gate. */
  readonly failedStep: "configured" | "acceptance";
  /** The protected paths the same attempt found changed, possibly none. */
  readonly protectedChanges: readonly ProtectedChange[];
  /** The phase base commit the protected paths are checked against, or null
   *  when the project declares none. */
  readonly protectedBase: string | null;
  /** When the failed step is a pipe whose exit is not 0, the command of the
   *  pipe that gave it (`command` being the pipe as printed); null (or
   *  absent) otherwise. */
  readonly failedPipeCommand?: { readonly side: PipeSide; readonly command: string } | null;
}

/** The line naming a failing pipe's command that gave the step its exit, or nothing. */
function failedPipeLine(failed: StepFailurePromptInput["failedPipeCommand"]): string[] {
  return failed === undefined || failed === null
    ? []
    : [`**Command that gave the exit:** the ${failed.side}, \`${failed.command}\``];
}

/**
 * How much of a step's log a fix prompt quotes: the first
 * `LOG_EXCERPT_HEAD_CHARS` and the last `LOG_EXCERPT_TAIL_CHARS` characters,
 * each cut at a line break where one falls in range (32 KiB of text at most,
 * a few thousand tokens). A pipe's log holds a copy of the producer's report,
 * which can be megabytes; the log file keeps all of it, and the prompt names
 * it in the line that replaces what it leaves out.
 */
const LOG_EXCERPT_HEAD_CHARS = 8 * 1024;
const LOG_EXCERPT_TAIL_CHARS = 24 * 1024;

/** `content` when it fits the excerpt's bounds, else its head and tail around a line naming the full log. */
function logExcerpt(content: string, logPath: string): string {
  if (content.length <= LOG_EXCERPT_HEAD_CHARS + LOG_EXCERPT_TAIL_CHARS) return content;
  const headBreak = content.lastIndexOf("\n", LOG_EXCERPT_HEAD_CHARS - 1);
  const headEnd = headBreak > 0 ? headBreak + 1 : LOG_EXCERPT_HEAD_CHARS;
  const tailFrom = content.length - LOG_EXCERPT_TAIL_CHARS;
  const tailBreak = content.indexOf("\n", tailFrom - 1);
  const tailStart = tailBreak >= 0 && tailBreak < content.length - 1 ? tailBreak + 1 : tailFrom;
  const head = content.slice(0, headEnd);
  return [
    head.endsWith("\n") ? head.slice(0, -1) : head,
    `[phax: ${tailStart - headEnd} characters of this log left out here; the full log is ${logPath}]`,
    content.slice(tailStart),
  ].join("\n");
}

/** The attempt changed protected paths: the agent's turn, a gate step, or a plain before-gate step. */
interface ProtectedOnlyPromptInput {
  readonly attempt: number;
  readonly failedStep: "protected-paths";
  readonly protectedChanges: NonEmptyProtectedChanges;
  /** The phase base commit the protected paths are checked against. */
  readonly protectedBase: string;
  /** The plain before-gate step whose own changes they are, with its log's
   *  name, or null (or absent) when they were found against the phase base. */
  readonly beforeGateStep?: { readonly id: string; readonly log: string } | null;
}

/** A before-gate step exited non-zero: no later before-gate or gate step ran. */
interface BeforeGateFailurePromptInput {
  readonly attempt: number;
  readonly failedStep: "before-gate";
  readonly id: string;
  /** The step's command that exited non-zero, a pipe as printed (`<producer> | <consumer>`). */
  readonly command: string;
  readonly exitCode: number;
  /** When that command is a pipe, its command that gave the exit; null otherwise. */
  readonly failedPipeCommand: { readonly side: PipeSide; readonly command: string } | null;
  /** The step's own log, and what it holds. */
  readonly logPath: string;
  readonly logContent: string;
}

/** A gate step changed the worktree, in a run whose order holds a protected writer. */
interface GateWritePromptInput {
  readonly attempt: number;
  readonly failedStep: "gate-write";
  readonly command: string;
  readonly changed: readonly string[];
  readonly logPath: string;
}

export type BuildFixPromptInput =
  | StepFailurePromptInput
  | ProtectedOnlyPromptInput
  | BeforeGateFailurePromptInput
  | GateWritePromptInput;

/**
 * What the agent does about protected paths: they are the operator's decision,
 * so each goes back to its content at the phase base, named by its commit,
 * and the hole it was meant to plug is fixed in code or the gate is left
 * failing. Worded for an agent that may have no shell: it restores content,
 * whatever tool it uses.
 */
function putBack(base: string): string[] {
  return [
    "The paths under **Protected paths changed** are the operator's decision: no phase of this run may change them.",
    `Put each one back: restore an edited or deleted path to its content at base commit ${base}, remove a created one, undo a rename.`,
    "Then fix the hole in the code, or leave the gate failing. If your tools cannot put a path back, say so.",
  ];
}

function requiredActionTail(failedStep: "configured" | "acceptance"): string[] {
  return [
    "Make the minimum changes required to pass the gate.",
    "Do not change unrelated code or introduce new features.",
    "",
    failedStep === "acceptance"
      ? "The acceptance provider runs only at the gate; it will judge again after your changes. Do not run it yourself."
      : "Make sure to run the failed command after your changes to verify the gate now passes.",
    "The gate run will be re-attempted automatically after your changes.",
  ];
}

/** The `## Protected paths changed` section, naming the phase base commit
 *  and one line per change, or nothing. */
function protectedSection(changes: readonly ProtectedChange[], base: string | null): string[] {
  if (changes.length === 0 || base === null) return [];
  return [
    "## Protected paths changed",
    "",
    `Compared with the phase base, commit ${base}:`,
    "",
    ...changes.map((change) => `- ${describeProtectedChange(change)}`),
    "",
  ];
}

/** The put-back sentences closing a step failure's required action, or nothing. */
function putBackTail(changes: readonly ProtectedChange[], base: string | null): string[] {
  return changes.length === 0 || base === null ? [] : ["", ...putBack(base)];
}

/**
 * One finding: its location, marked `still failing` when the previous attempt
 * listed its id, then its rule, what was found, each related location with
 * its why, and its guide. Never its id: the id is the provider's, compared by
 * phax and never shown.
 */
function renderFinding(printed: GateFinding, stillFailing: ReadonlySet<string>): string {
  const finding = onOneLine(printed);
  const mark = stillFailing.has(finding.id) ? " · still failing" : "";
  return [
    `- ${renderLocation(finding.location)}${mark}`,
    `  rule: ${finding.rule}`,
    `  found: ${finding.message}`,
    ...finding.related.map(
      (related) => `  also involves ${renderLocation(related)} — ${related.why}`,
    ),
    ...(finding.guide === null
      ? []
      : [`  guide: ${finding.guide.summary}. Read ${finding.guide.read} and follow it.`]),
  ].join("\n");
}

export function buildFixPrompt(input: BuildFixPromptInput): string {
  if (input.failedStep === "protected-paths") {
    const step = input.beforeGateStep ?? null;
    return [
      "# Gate checks failed — fix required",
      "",
      `Gate run (attempt ${input.attempt}) failed.`,
      "",
      step === null
        ? "**Failed step:** protected paths"
        : `**Failed step:** protected paths, changed by the before-gate step \`${step.id}\` (its log: ${step.log})`,
      "",
      ...protectedSection(input.protectedChanges, input.protectedBase),
      "## Required action",
      "",
      ...(step === null
        ? []
        : [
            `phax runs the before-gate step \`${step.id}\` after each of your turns, before the gate. It declares no protectedWrites, so it may not change a protected path: what made it change these is part of the hole to fix.`,
          ]),
      ...putBack(input.protectedBase),
      "The gate run will be re-attempted automatically after your changes.",
    ].join("\n");
  }

  if (input.failedStep === "before-gate") {
    return [
      "# Gate checks failed — fix required",
      "",
      `Gate run (attempt ${input.attempt}) failed.`,
      "",
      `**Failed before-gate step:** \`${input.id}\``,
      `**Failed command:** \`${input.command}\``,
      ...failedPipeLine(input.failedPipeCommand),
      `**Exit code:** ${input.exitCode}`,
      "",
      "## Step output",
      "",
      "```",
      logExcerpt(input.logContent, input.logPath),
      "```",
      "",
      `Full output: ${input.logPath}`,
      "",
      "## Required action",
      "",
      `phax runs the before-gate step \`${input.id}\` after each of your turns, before the gate; no later before-gate or gate step ran in this attempt.`,
      "Fix all issues revealed by the step's output above.",
      "Make the minimum changes required to pass the gate.",
      "Do not change unrelated code or introduce new features.",
      "",
      "The gate run, before-gate steps first, will be re-attempted automatically after your changes.",
    ].join("\n");
  }

  if (input.failedStep === "gate-write") {
    return [
      "# Gate checks failed — fix required",
      "",
      `Gate run (attempt ${input.attempt}) failed.`,
      "",
      `**Failed step:** \`${input.command}\` changed the worktree`,
      "",
      "## Paths it changed",
      "",
      ...input.changed.map((path) => `- ${path}`),
      "",
      GATE_ONLY_READS,
      "",
      `Full output: ${input.logPath}`,
      "",
      "## Required action",
      "",
      "This run's before-gate steps hold a protected writer, so its gate only reads. Moving the step to beforeGate is a change to phax.json, the operator's, not yours.",
      `Leave \`${input.command}\` nothing to change: bring the paths above to what it writes, or, if it cannot leave them unchanged, leave the gate failing and say so.`,
      "phax put the worktree back as it was before the run's first protected writer.",
      "The gate run will be re-attempted automatically after your changes.",
    ].join("\n");
  }

  const {
    command,
    exitCode,
    attempt,
    logContent,
    logPath,
    reportFindings,
    stillFailing,
    protectedChanges,
    protectedBase,
    failedPipeCommand,
  } = input;
  const tail = [
    ...requiredActionTail(input.failedStep),
    ...putBackTail(protectedChanges, protectedBase),
  ];

  if (reportFindings !== null) {
    const { findings } = reportFindings;
    const count = findings.length === 1 ? "1 finding" : `${findings.length} findings`;
    return [
      "# Gate checks failed — fix required",
      "",
      `Gate run (attempt ${attempt}) failed.`,
      "",
      `**Failed step:** \`${command}\` (${count})`,
      ...failedPipeLine(failedPipeCommand),
      "",
      "## Findings",
      "",
      findings.map((finding) => renderFinding(finding, stillFailing)).join("\n"),
      "",
      `Full output: ${logPath}`,
      "",
      ...protectedSection(protectedChanges, protectedBase),
      "## Required action",
      "",
      "Read the file each guide names before changing code, then fix every finding under **Findings**.",
      ...tail,
    ].join("\n");
  }

  return [
    "# Gate checks failed — fix required",
    "",
    `Gate run (attempt ${attempt}) failed.`,
    "",
    `**Failed command:** \`${command}\``,
    ...failedPipeLine(failedPipeCommand),
    `**Exit code:** ${exitCode}`,
    "",
    "## Gate output",
    "",
    "```",
    logExcerpt(logContent, logPath),
    "```",
    "",
    ...protectedSection(protectedChanges, protectedBase),
    "## Required action",
    "",
    "Fix all issues revealed by the gate output above.",
    ...tail,
  ].join("\n");
}

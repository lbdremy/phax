import type { ArtifactKind } from "../artifact/status.js";
import { PROVIDER_SECURITY_CAPABILITIES } from "./capabilities.js";
import type { CommandEnforcement } from "./capabilities.js";
import type { ProviderId } from "../routing/types.js";
import { stepCommandStrings, type StepCommand } from "../gate/stepCommand.js";

export interface AgentCommandRecord {
  readonly command: string;
  readonly source: "config" | "gate" | "before-gate" | "partial" | "brief" | "handoff";
  readonly explicit: boolean;
  readonly requiredByPlan: boolean;
  readonly enforcement: CommandEnforcement;
  readonly degraded: boolean;
}

function normalise(raw: string): string {
  return raw.trim().split(/\s+/).filter(Boolean).join(" ");
}

function isNarrow(command: string): boolean {
  return command.includes(" ");
}

function canEnforcePrefix(enforcement: CommandEnforcement): boolean {
  return enforcement === "exact" || enforcement === "prefix";
}

/**
 * The git a headless code review may run: history, diffs and the index, read
 * only. Granted as prefixes, so a writing git command (`git commit`,
 * `git checkout`) stays denied.
 */
export const CODE_REVIEW_AGENT_COMMANDS: readonly string[] = [
  "git log",
  "git diff",
  "git show",
  "git status",
  "git ls-files",
  "git blame",
];

/**
 * The commands the handoff turn of a headless phase, and only it (its corrective resumes
 * included), is granted: how its agent fills and checks `.phax-context/handoff.json`. Granted
 * narrowly, so no other `phax` command is.
 */
export const HANDOFF_AGENT_COMMANDS: readonly string[] = [
  "phax handoff justify",
  "phax handoff add",
  "phax handoff check",
  "phax handoff deviations",
];

/** The one command a headless plan authoring session is granted when a provider or assignment bounds are configured. */
export const ARCHITECTURE_AGENT_COMMAND = "phax architecture";

export function authoringAgentCommands(input: {
  readonly kind: ArtifactKind;
  readonly architectureProvider: boolean;
  readonly assignmentBounds: boolean;
}): readonly string[] {
  return input.kind === "plan" && (input.architectureProvider || input.assignmentBounds)
    ? [ARCHITECTURE_AGENT_COMMAND]
    : [];
}

/** A before-gate step as the agent's grant reads it. */
interface GrantedBeforeGateStep {
  readonly command: StepCommand | readonly StepCommand[];
  readonly protectedWrites?: readonly string[] | undefined;
  readonly runsFrom?: readonly string[] | undefined;
}

/**
 * The commands of the plain before-gate steps of a run order, in order, each
 * command string of a list or a pipe on its own (`stepCommandStrings`). A protected writer (a step declaring
 * `protectedWrites` or `runsFrom`) gives none: phax runs it alone and never
 * grants its command to the agent. A configured allowance that happens to
 * cover a writer's command is left as configured: a protected file the agent
 * changes is caught by the check on the agent's changes.
 */
export function plainBeforeGateCommands(
  steps: readonly GrantedBeforeGateStep[],
): readonly string[] {
  return steps.flatMap((step) => {
    const writer = (step.protectedWrites?.length ?? 0) > 0 || (step.runsFrom?.length ?? 0) > 0;
    if (writer) return [];
    return stepCommandStrings(step.command);
  });
}

export function computeFrozenAgentCommands(input: {
  readonly configCommands: readonly string[];
  readonly gateCommands: readonly string[];
  /** The run order's plain before-gate commands (`plainBeforeGateCommands`), after gate
   *  entries. Absent: the run order has none. */
  readonly beforeGateCommands?: readonly string[];
  /** Segment prefixes of the partial commands of the resolved gate profile, after gate entries. */
  readonly partialCommands: readonly string[];
  /** Granted by a configured brief provider (`phax brief`), after config and gate entries. */
  readonly briefCommands: readonly string[];
  /** Granted to the handoff turn alone (`HANDOFF_AGENT_COMMANDS`), after brief entries.
   *  Absent: the session is not a handoff turn. */
  readonly handoffCommands?: readonly string[];
  readonly requiredCommands: readonly string[];
  readonly provider: ProviderId;
}): { readonly records: readonly AgentCommandRecord[]; readonly degraded: boolean } {
  const enforcement = PROVIDER_SECURITY_CAPABILITIES[input.provider].commandEnforcement;
  const normalisedRequired = new Set(input.requiredCommands.map(normalise).filter(Boolean));

  // Build ordered, deduplicated map: config entries take precedence over gate
  // entries, then before-gate entries, then partial entries, then brief entries, then
  // handoff entries.
  const seen = new Map<string, { source: AgentCommandRecord["source"]; explicit: boolean }>();

  for (const raw of input.configCommands) {
    const cmd = normalise(raw);
    if (cmd && !seen.has(cmd)) {
      seen.set(cmd, { source: "config", explicit: true });
    }
  }

  for (const raw of input.gateCommands) {
    const cmd = normalise(raw);
    if (cmd && !seen.has(cmd)) {
      seen.set(cmd, { source: "gate", explicit: false });
    }
  }

  for (const raw of input.beforeGateCommands ?? []) {
    const cmd = normalise(raw);
    if (cmd && !seen.has(cmd)) {
      seen.set(cmd, { source: "before-gate", explicit: false });
    }
  }

  for (const raw of input.partialCommands) {
    const cmd = normalise(raw);
    if (cmd && !seen.has(cmd)) {
      seen.set(cmd, { source: "partial", explicit: false });
    }
  }

  for (const raw of input.briefCommands) {
    const cmd = normalise(raw);
    if (cmd && !seen.has(cmd)) {
      seen.set(cmd, { source: "brief", explicit: false });
    }
  }

  for (const raw of input.handoffCommands ?? []) {
    const cmd = normalise(raw);
    if (cmd && !seen.has(cmd)) {
      seen.set(cmd, { source: "handoff", explicit: false });
    }
  }

  const records: AgentCommandRecord[] = [];
  let anyDegraded = false;

  for (const [cmd, meta] of seen) {
    const narrow = isNarrow(cmd);
    const degraded = narrow && !canEnforcePrefix(enforcement);
    if (degraded) anyDegraded = true;
    records.push({
      command: cmd,
      source: meta.source,
      explicit: meta.explicit,
      requiredByPlan: normalisedRequired.has(cmd),
      enforcement,
      degraded,
    });
  }

  return { records, degraded: anyDegraded };
}

// The run preflight's coverage rule: an allowance covers a command it equals, and a broad (one
// word) allowance covers every command that starts with it and a space.
function coveredByPreflightRule(allowed: string, command: string): boolean {
  if (allowed === command) return true;
  return !isNarrow(allowed) && command.startsWith(allowed + " ");
}

export function checkRequiredCommands(input: {
  readonly requiredCommands: readonly string[];
  readonly configCommands: readonly string[];
  readonly gateCommands: readonly string[];
}): { readonly missing: readonly string[] } {
  const normalisedRequired = input.requiredCommands.map(normalise).filter(Boolean);

  const allowedTokens = [
    ...input.configCommands.map(normalise).filter(Boolean),
    ...input.gateCommands.map(normalise).filter(Boolean),
  ];

  const missing = normalisedRequired.filter(
    (required) => !allowedTokens.some((allowed) => coveredByPreflightRule(allowed, required)),
  );

  return { missing };
}

/**
 * The invocations, normalised and in order, that no allowance covers. An allowance covers what
 * the run preflight's rule accepts (`checkRequiredCommands`), and also an invocation that a
 * narrow allowance is a token prefix of: the providers grant a narrow entry as a prefix at run
 * time, so `pnpm exec tsx` covers `pnpm exec tsx scripts/a.ts`. Everything `checkRequiredCommands`
 * accepts is accepted here too.
 */
export function uncoveredInvocations(input: {
  readonly invocations: readonly string[];
  readonly allowances: readonly string[];
}): readonly string[] {
  const allowed = input.allowances.map(normalise).filter(Boolean);
  return input.invocations
    .map(normalise)
    .filter(Boolean)
    .filter(
      (invocation) =>
        !allowed.some(
          (allowance) =>
            coveredByPreflightRule(allowance, invocation) ||
            (isNarrow(allowance) && invocation.startsWith(allowance + " ")),
        ),
    );
}

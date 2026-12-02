import { SecurityEnforcementError } from "../errors.js";
import type { PhaseAgentBinding } from "../../schemas/phaseAgentBinding.js";
import { buildCodexSecurityFlags, codexEffortOf } from "./codexFlags.js";
import type {
  ContinueCommandOpts,
  FreshStartCommandOpts,
  PrePromptedInvocationOpts,
  ResumeInvocation,
  SessionAdapter,
  StopCommandResult,
  StopPosture,
} from "./types.js";

// The posture flags of a stop command (q-continue-approvals, provider-prompts):
// the phase's sandbox, writable roots and network flags with `on-request`
// approvals, so a step outside the sandbox needs the person's yes. An unsafe
// phase keeps its unsafe flag. A policy codex cannot enforce is `unsupported`.
function postureFlags(posture: StopPosture): readonly string[] | { readonly unsupported: string } {
  if (posture === "none") return [];
  try {
    return buildCodexSecurityFlags(posture.policy, "on-request");
  } catch (err) {
    if (err instanceof SecurityEnforcementError) return { unsupported: err.message };
    throw err;
  }
}

// The routed effort goes to codex unchanged; an effort codex has no
// counterpart for (none, off, ultracode) is `unsupported`.
function modelFlags(
  model: string,
  effort: string,
): readonly string[] | { readonly unsupported: string } {
  const level = codexEffortOf(effort);
  if (level === null) {
    return { unsupported: `codex refused: ${model} has no codex effort for "${effort}"` };
  }
  return ["-m", model, "-c", `model_reasoning_effort="${level}"`];
}

// codex-cli: `codex resume <id>` is the verified interactive resume. The
// automated path uses `codex exec resume <id>` (non-interactive); `phax enter`
// still uses the unsupported answers below, and `phax enter-phase` moves to
// the continue command.
export const codexSessionAdapter: SessionAdapter = {
  interactiveResume: "verified",

  buildContinueCommand(opts: ContinueCommandOpts): StopCommandResult {
    const flags = postureFlags(opts.posture);
    if ("unsupported" in flags) return flags;
    const model = modelFlags(opts.model, opts.effort);
    if ("unsupported" in model) return model;
    return {
      executable: "codex",
      args: ["resume", opts.sessionId, ...model, ...flags],
      cwd: opts.cwd,
      env: {},
    };
  },

  freshStartNote(): string | null {
    return null;
  },

  buildFreshStartCommand(opts: FreshStartCommandOpts): StopCommandResult {
    const flags = postureFlags(opts.posture);
    if ("unsupported" in flags) return flags;
    const model = modelFlags(opts.model, opts.effort);
    if ("unsupported" in model) return model;
    return {
      executable: "codex",
      args: [...model, ...flags, opts.prompt],
      cwd: opts.cwd,
      env: {},
    };
  },

  buildResumeInvocation(binding: PhaseAgentBinding): ResumeInvocation {
    return {
      unsupported:
        "codex-cli does not support interactive resume via phax. " +
        `To resume manually, run: codex exec resume ${binding.sessionId ?? "<session-id>"} from ${binding.worktreePath}.`,
    };
  },

  buildPrePromptedInvocation(opts: PrePromptedInvocationOpts): ResumeInvocation {
    if (opts.initialPrompt !== null) {
      return {
        unsupported:
          "codex-cli does not support a pre-prompted session yet; run `phax enter <short-name>` instead.",
      };
    }
    return {
      unsupported:
        "codex-cli does not support interactive resume via phax. " +
        `To resume manually, run: codex exec resume ${opts.sessionId} from ${opts.cwd}.`,
    };
  },

  describe(binding: PhaseAgentBinding): string {
    return `codex-cli session ${binding.sessionId ?? "(no session)"} in ${binding.worktreePath} (interactive resume unsupported)`;
  },
};

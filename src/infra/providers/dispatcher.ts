import { Effect, Layer, absurd } from "effect";
import { Backend, type BackendOps } from "../../ports/backend.js";
import type { ProviderStoreRootsValue } from "../../domain/session/storeRoots.js";
import { AgentInvocationError } from "../../domain/errors.js";
import { ProviderStoreRoots } from "../../ports/providerStores.js";
import {
  STRUCTURED_CALLS,
  type StructuredCallsTable,
} from "../../domain/session/structuredCalls.js";
import type { ProviderConfig } from "../../schemas/providerConfig.js";
import {
  captureClaudeTranscript,
  claudeConfinementRefusal,
  runClaudeAgent,
  runClaudeCompletion,
  runClaudeProbe,
} from "./claudeCode.js";
import {
  captureCodexTranscript,
  codexConfinementRefusal,
  runCodexAgent,
  runCodexCompletion,
} from "./codexCli.js";
import {
  captureVibeTranscript,
  runVibeAgent,
  runVibeCompletion,
  vibeConfinementRefusal,
} from "./mistralVibe.js";
import { archivePreviousFailure } from "./agentErrorLog.js";
import type { AgentRunOptions } from "../../ports/backend.js";

/**
 * An agent session, after archiving the failure an earlier session left in
 * its folder (see `archivePreviousFailure`): one place for every provider.
 */
function afterArchivingPreviousFailure<A, E>(
  options: AgentRunOptions,
  session: () => Effect.Effect<A, E>,
): Effect.Effect<A, E> {
  return Effect.suspend(() => {
    archivePreviousFailure(options.phaseFolderPath, options.outputJsonlPath);
    return session();
  });
}

/**
 * The backend that runs the provider CLIs. Its adapters read the provider
 * store roots in context when the layer is built: the CLI provides
 * `makeProviderStoreRootsLayer(variables)`, and the layer requires it.
 * `options.structuredCalls` says, per structured call, whether Claude Code is
 * handed the answer schema natively; it defaults to `STRUCTURED_CALLS`, and
 * tests inject a flipped table. `options.progress` receives one line per API retry of a Claude
 * Code session or completion (the other providers never call it); it must not throw.
 */
export function makeNodeBackendLayer(
  providerConfig: ProviderConfig,
  options?: {
    readonly structuredCalls?: StructuredCallsTable;
    readonly progress?: (line: string) => void;
  },
): Layer.Layer<Backend, never, ProviderStoreRoots> {
  const table = options?.structuredCalls ?? STRUCTURED_CALLS;
  return Layer.effect(
    Backend,
    Effect.map(ProviderStoreRoots, (roots) =>
      nodeBackend(providerConfig, roots, table, options?.progress),
    ),
  );
}

/** The failure for a provider the dispatcher has no branch for. */
function notWired(
  provider: string,
  providerConfig: ProviderConfig,
): Effect.Effect<never, AgentInvocationError> {
  return Effect.fail(
    new AgentInvocationError({
      message: [
        `provider \`${provider}\` is not wired in the dispatcher yet`,
        `  the provider config names ${JSON.stringify(Object.keys(providerConfig.providers))}`,
      ].join("\n"),
    }),
  );
}

/** The refusal of a provider the provider config has no entry for. */
function notConfiguredMessage(provider: "codex-cli" | "mistral-vibe"): string {
  return [
    `\`${provider}\` is not in the provider config`,
    `help: add \`${provider}\` to the provider config`,
  ].join("\n");
}

function nodeBackend(
  providerConfig: ProviderConfig,
  roots: ProviderStoreRootsValue,
  table: StructuredCallsTable,
  progress: ((line: string) => void) | undefined,
): BackendOps {
  return {
    runAgent: (prompt, options) =>
      afterArchivingPreviousFailure(options, () => {
        if (options.provider === "claude-code") {
          return runClaudeAgent(prompt, options, undefined, table, progress);
        }
        if (options.provider === "mistral-vibe") {
          const entry = providerConfig.providers["mistral-vibe"];
          if (!entry) {
            return Effect.fail(
              new AgentInvocationError({ message: notConfiguredMessage("mistral-vibe") }),
            );
          }
          return runVibeAgent(prompt, options, entry, {
            acceptEditsOverride: roots.vibeAcceptEditsOverride,
            vibeConfig: roots.vibeConfig,
          });
        }
        if (options.provider === "codex-cli") {
          const entry = providerConfig.providers["codex-cli"];
          if (!entry) {
            return Effect.fail(
              new AgentInvocationError({ message: notConfiguredMessage("codex-cli") }),
            );
          }
          return runCodexAgent(prompt, options, entry);
        }
        return notWired(options.provider, providerConfig);
      }),

    // What each adapter refuses before it spawns, asked of the same builders and checks.
    confinementRefusal: (options) => {
      switch (options.provider) {
        case "claude-code":
          return Effect.sync(() => claudeConfinementRefusal(options, table));
        case "codex-cli":
          return Effect.sync(() => codexConfinementRefusal(options));
        case "mistral-vibe":
          return vibeConfinementRefusal(
            options,
            providerConfig.providers["mistral-vibe"],
            roots.vibeAcceptEditsOverride,
            roots.vibeConfig,
          );
        default:
          return absurd(options.provider);
      }
    },

    complete: (prompt, options) => {
      if (options.provider === "claude-code") {
        return runClaudeCompletion(prompt, options, table, progress);
      }
      if (options.provider === "codex-cli") {
        const entry = providerConfig.providers["codex-cli"];
        if (!entry) {
          return Effect.fail(
            new AgentInvocationError({ message: notConfiguredMessage("codex-cli") }),
          );
        }
        return runCodexCompletion(prompt, options, entry);
      }
      if (options.provider === "mistral-vibe") {
        const entry = providerConfig.providers["mistral-vibe"];
        if (!entry) {
          return Effect.fail(
            new AgentInvocationError({ message: notConfiguredMessage("mistral-vibe") }),
          );
        }
        return runVibeCompletion(prompt, options, entry);
      }
      return notWired(options.provider, providerConfig);
    },

    probe: (prompt, options) => runClaudeProbe(prompt, options),

    resumeAgentSession: (sessionId, prompt, options) =>
      afterArchivingPreviousFailure(options, () => {
        if (options.provider === "claude-code") {
          return runClaudeAgent(prompt, options, sessionId, table, progress);
        }
        if (options.provider === "mistral-vibe") {
          const entry = providerConfig.providers["mistral-vibe"];
          if (!entry) {
            return Effect.fail(
              new AgentInvocationError({ message: notConfiguredMessage("mistral-vibe") }),
            );
          }
          return runVibeAgent(
            prompt,
            options,
            entry,
            { acceptEditsOverride: roots.vibeAcceptEditsOverride, vibeConfig: roots.vibeConfig },
            sessionId,
          );
        }
        if (options.provider === "codex-cli") {
          const entry = providerConfig.providers["codex-cli"];
          if (!entry) {
            return Effect.fail(
              new AgentInvocationError({ message: notConfiguredMessage("codex-cli") }),
            );
          }
          return runCodexAgent(prompt, options, entry, sessionId);
        }
        return notWired(options.provider, providerConfig);
      }),

    captureTranscript: (request) => {
      switch (request.provider) {
        case "claude-code":
          return captureClaudeTranscript(roots.claude, request);
        case "codex-cli":
          return captureCodexTranscript(roots.codex, request);
        case "mistral-vibe":
          return captureVibeTranscript(request);
        default:
          return absurd(request.provider);
      }
    },
  };
}

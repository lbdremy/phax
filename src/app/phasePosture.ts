/**
 * The security posture a phase session is given, as its phase's security.json records it. One
 * builder serves a phase entered fresh (which writes the file with no stop) and every resumed
 * session of a re-entered phase (which rewrites it with what that session is given, keeping the
 * stop section and the routing skips the file already holds).
 */
import { Array as Arr, Effect } from "effect";
import { join } from "node:path";
import type { ProviderId } from "../domain/routing/types.js";
import type { AgentCommandRecord } from "../domain/security/agentCommands.js";
import { type ProtectedList, protectedEnforcement } from "../domain/security/protectedPaths.js";
import type { SecurityPolicy } from "../domain/security/types.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import type { SecurityPosture } from "../schemas/securityPosture.js";
import { readSecurityFile } from "./interactiveFiles.js";

/** A mark security.json may carry. */
type PostureMark = SecurityPosture["marks"][number];

/** The frozen agent commands a session is given (`computeFrozenAgentCommands`). */
export interface FrozenAgentCommands {
  readonly records: readonly AgentCommandRecord[];
  readonly degraded: boolean;
}

export interface PhasePostureInput {
  /** The resolved policy the session runs under. */
  readonly policy: SecurityPolicy;
  /** The session's provider: the routed one, or the one a re-entered phase's binding locked. */
  readonly provider: ProviderId;
  /** Whether the provider's evaluation of the policy downgraded it. */
  readonly downgraded: boolean;
  /**
   * The marks the provider's evaluation of the policy gives, in order (`evaluateProviderSecurity`).
   * `command-precision` is not among them: it follows when `frozen` is degraded.
   */
  readonly marks: ReadonlyArray<PostureMark>;
  readonly frozen: FrozenAgentCommands;
  /** Repo-relative `.claude/skills/**` files the phase may edit (--allow-skill-edits). */
  readonly skillEditGrants: readonly string[];
  /** The run's protected list, or undefined when phax.json declares none. */
  readonly protectedList: ProtectedList | undefined;
  /** The providers the routing skipped for security when the phase was entered. */
  readonly providerSkippedForSecurity: SecurityPosture["providerSkippedForSecurity"];
  /** The stop section: null on a fresh entry, as the file held it on a rewrite. */
  readonly stop: SecurityPosture["stop"];
}

/** The posture of one phase session, as security.json records it (version 5). */
export function phasePosture(input: PhasePostureInput): SecurityPosture {
  const { policy, provider, protectedList } = input;
  return {
    version: 5,
    mode: policy.mode,
    provider,
    sandboxEnabled: policy.mode === "secure",
    filesystem: {
      allowRead: policy.filesystem.allowRead,
      allowWrite: policy.filesystem.allowWrite,
    },
    network: {
      profile: policy.network.profile,
    },
    mcp: {
      mode: policy.mcp.mode,
      allow: policy.mcp.allow,
    },
    downgraded: input.downgraded,
    marks: [...input.marks, ...(input.frozen.degraded ? ["command-precision" as const] : [])],
    agentCommands: input.frozen.records,
    skillEditGrants: [...input.skillEditGrants],
    // A declared list always holds the loaded phax.json, so it is never empty.
    protectedPaths:
      protectedList !== undefined && Arr.isReadonlyArrayNonEmpty(protectedList)
        ? {
            globs: Arr.map(protectedList, ({ glob, origin }) => ({ glob, origin })),
            enforcement: protectedEnforcement(protectedList, provider, policy.mode),
          }
        : null,
    providerSkippedForSecurity: input.providerSkippedForSecurity,
    stop: input.stop,
  };
}

/** What a resumed session's rewrite keeps of its phase's security.json. */
export interface KeptPosture {
  readonly stop: SecurityPosture["stop"];
  readonly providerSkippedForSecurity: SecurityPosture["providerSkippedForSecurity"];
}

/**
 * What a rewrite of the phase's security.json keeps, read through `readSecurityPosture`: its stop
 * section exactly, and the routing skips of the phase's entry. Null when the phase has no
 * security.json; an unreadable one is an FsError naming it.
 */
export function readKeptPosture(
  phaseFolderPath: string,
): Effect.Effect<KeptPosture | null, FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    if (!(yield* fs.exists(join(phaseFolderPath, "security.json")))) return null;
    const posture = yield* readSecurityFile(phaseFolderPath);
    return { stop: posture.stop, providerSkippedForSecurity: posture.providerSkippedForSecurity };
  });
}

import { Result } from "effect";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import { parseRunRef, runKey } from "../domain/runRef.js";
import { resolveRun } from "./resolveRunInfo.js";
import { readRegistryFile } from "../schemas/persisted.js";
import type { Registry } from "../schemas/registry.js";
import type { RunReviewInfo } from "../domain/runReviewInfo.js";
import type { ShortName } from "../domain/branded.js";

export type ResolveRunRefVariant =
  | "ambiguous-outside-project"
  | "not-found"
  | "unresolvable-qualified";

export interface ResolveRunRefRefusal {
  readonly variant: ResolveRunRefVariant;
  readonly message: string;
  readonly candidates?: readonly string[];
}

export interface ResolveRunRefResult {
  readonly namespace: string;
  readonly shortName: string;
  readonly info: RunReviewInfo;
  /** True when the resolved namespace differs from the current project's namespace. */
  readonly crossProject: boolean;
}

function readRegistrySync(stateRoot: string): Registry | undefined {
  const path = join(stateRoot, "registry.json");
  if (!existsSync(path)) return undefined;
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as unknown;
    const decoded = readRegistryFile(path, raw);
    return Result.isSuccess(decoded) ? decoded.success : undefined;
  } catch {
    return undefined;
  }
}

function findRegistryEntry(
  stateRoot: string,
  namespace: string,
  shortName: string,
): Registry["runs"][number] | undefined {
  const registry = readRegistrySync(stateRoot);
  return (registry?.runs ?? []).find((r) => r.namespace === namespace && r.shortName === shortName);
}

function unresolvableRefusal(
  namespace: string,
  shortName: string,
  reason: string,
): ResolveRunRefRefusal {
  return {
    variant: "unresolvable-qualified",
    message: [
      `run \`${runKey(namespace, shortName)}\` is in the registry, but its files cannot be read`,
      `  reason: ${reason}`,
      "  the run may have been cleared",
      "help: run the command from the repository that owns the run",
    ].join("\n"),
  };
}

/**
 * Resolve a raw user run-reference argument to a located run.
 *
 * Rules:
 * - Unqualified + inside a project: resolve against the current namespace, reject if the
 *   found run belongs to a different namespace.
 * - Unqualified + outside a project: refuse with matching qualified candidates from the registry.
 * - Qualified: resolve the exact (namespace, shortName) via the registry, then load from disk.
 *
 * On both in-project paths, a run whose registry entry exists but whose files cannot be
 * loaded is refused with `unresolvable-qualified` (carrying the load failure reason) rather
 * than `not-found`, so an undecodable run folder is never reported as deleted.
 */
export function resolveRunRef(
  rawArg: string,
  config: ResolvedConfig | undefined,
  stateRoot: string,
): Result.Result<ResolveRunRefResult, ResolveRunRefRefusal> {
  const parseResult = parseRunRef(rawArg);
  if (Result.isFailure(parseResult)) {
    return Result.fail({ variant: "not-found", message: parseResult.failure });
  }

  const ref = parseResult.success;

  if (ref.namespace === undefined) {
    // Unqualified short name
    if (config === undefined) {
      // Outside a project: list candidates from registry
      const registry = readRegistrySync(stateRoot);
      const candidates = (registry?.runs ?? [])
        .filter((r) => r.shortName === ref.shortName)
        .map((r) => runKey(r.namespace, r.shortName));
      const message =
        candidates.length > 0
          ? [
              `run \`${ref.shortName}\` is ambiguous outside a project`,
              `  matching runs: ${candidates.join(", ")}`,
              "help: use the qualified name",
            ].join("\n")
          : [
              `run \`${ref.shortName}\` is not found, and no phax project is active`,
              `help: use a qualified name such as \`<namespace>.${ref.shortName}\``,
            ].join("\n");
      return Result.fail({ variant: "ambiguous-outside-project", message, candidates });
    }

    // Inside a project: resolve against current namespace
    const namespace = config.namespace;
    const infoResult = resolveRun(namespace, ref.shortName as ShortName, stateRoot);
    if (Result.isFailure(infoResult)) {
      const entry = findRegistryEntry(stateRoot, namespace, ref.shortName);
      return Result.fail(
        entry === undefined
          ? {
              variant: "not-found",
              message: `run \`${runKey(namespace, ref.shortName)}\` is not found`,
            }
          : unresolvableRefusal(namespace, ref.shortName, infoResult.failure),
      );
    }

    const info = infoResult.success;
    if (info.namespace !== namespace) {
      return Result.fail({
        variant: "not-found",
        message: `run \`${ref.shortName}\` is not found in namespace \`${namespace}\``,
      });
    }

    return Result.succeed({ namespace, shortName: ref.shortName, info, crossProject: false });
  }

  // Qualified: resolve exact (namespace, shortName)
  const namespace = ref.namespace;
  const shortName = ref.shortName;

  const entry = findRegistryEntry(stateRoot, namespace, shortName);

  if (entry === undefined) {
    return Result.fail({
      variant: "not-found",
      message: `run \`${runKey(namespace, shortName)}\` is not found`,
    });
  }

  const infoResult = resolveRun(namespace, shortName as ShortName, stateRoot);
  if (Result.isFailure(infoResult)) {
    return Result.fail(unresolvableRefusal(namespace, shortName, infoResult.failure));
  }

  const crossProject = config !== undefined && config.namespace !== namespace;
  return Result.succeed({ namespace, shortName, info: infoResult.success, crossProject });
}

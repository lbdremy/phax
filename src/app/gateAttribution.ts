import { Array as Arr, Effect, Result } from "effect";
import { join } from "node:path";
import type { ProtectedChange } from "../domain/security/protectedPaths.js";
import { FileSystem, FsError } from "../ports/fs.js";
import {
  encodeGateAttributionFile,
  type GateAttribution,
  type MeasuredTime,
  type ProtectedPathsResult,
} from "../schemas/gateAttribution.js";
import { readGateAttributionFile, withSchemaUrl } from "../schemas/persisted.js";
import type { RecordedSurface } from "../schemas/surface.js";
import { runVerifiedSurfaces } from "../domain/gate/verifiedSurfaces.js";

/** The record of the phase's last gate attempt, or undefined when it is missing or unreadable. */
export function readPhaseAttribution(
  runPath: string,
  phaseId: string,
): Effect.Effect<GateAttribution | undefined, never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const path = join(runPath, phaseId, "gate-attribution.json");
    const raw = yield* fs.readText(path).pipe(Effect.catch(() => Effect.succeed(undefined)));
    if (raw === undefined) return undefined;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return undefined;
    }

    const decoded = readGateAttributionFile(path, parsed);
    return Result.isSuccess(decoded) ? decoded.success : undefined;
  });
}

/**
 * The run's verified surfaces (`runVerifiedSurfaces`) across every phase's
 * gate-attribution.json. A phase whose gate never ran, or whose record is
 * missing/undecodable, is skipped rather than treated as an error (a phase may
 * have been reset).
 */
export function aggregateVerifiedSurfaces(
  runPath: string,
  phaseIds: readonly string[],
): Effect.Effect<readonly RecordedSurface[], never, FileSystem> {
  return Effect.gen(function* () {
    const perPhase = yield* Effect.forEach(phaseIds, (phaseId) =>
      readPhaseAttribution(runPath, phaseId),
    );
    return runVerifiedSurfaces(perPhase.filter((record) => record !== undefined));
  });
}

/**
 * The record's form of a check's result, with the check's time: a pass with no
 * change, else a fail naming each.
 */
export function protectedPathsResult(
  changes: readonly ProtectedChange[],
  time: MeasuredTime,
): ProtectedPathsResult {
  const recorded = changes.map(({ path, kind, entry }) => ({ path, kind, entry }));
  return Arr.isReadonlyArrayNonEmpty(recorded)
    ? { result: "fail", changes: recorded, time }
    : { result: "pass", changes: [], time };
}

/**
 * Rewrites an attempt's step record and the phase's gate-attribution.json with
 * the protected-paths check's result and time, the attempt's time, its
 * before-gate steps, the steps `runGates` recorded and its gate-write check
 * unchanged. Both files are the same document, so the step record is read and
 * written to both. A step record that cannot be read as a gate attribution is
 * a fault.
 */
export function recordProtectedPaths(input: {
  readonly stepRecordPath: string;
  readonly attributionPath: string;
  readonly changes: readonly ProtectedChange[];
  /** The protected-paths check's time, around `checkProtectedPaths`. */
  readonly time: MeasuredTime;
}): Effect.Effect<void, FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const raw = yield* fs.readText(input.stepRecordPath);
    const parsed = yield* Effect.try({
      try: () => JSON.parse(raw) as unknown,
      catch: (cause) =>
        new FsError({
          message: `\`${input.stepRecordPath}\` is not JSON: ${String(cause)}`,
          cause,
        }),
    });
    const record = readGateAttributionFile(input.stepRecordPath, parsed);
    if (Result.isFailure(record)) {
      return yield* Effect.fail(
        new FsError({ message: `\`${input.stepRecordPath}\` is not a gate attribution` }),
      );
    }
    const attribution: GateAttribution = {
      ...record.success,
      protectedPaths: protectedPathsResult(input.changes, input.time),
    };
    const document = JSON.stringify(
      encodeGateAttributionFile(withSchemaUrl("gate-attribution", attribution)),
      null,
      2,
    );
    yield* fs.writeAtomic(input.stepRecordPath, document);
    yield* fs.writeAtomic(input.attributionPath, document);
    return undefined;
  });
}

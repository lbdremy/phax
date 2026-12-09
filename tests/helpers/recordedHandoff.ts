import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Result } from "effect";
import { expect } from "vitest";
import { renderHandoffMarkdown } from "../../src/domain/handoff/render.js";
import { decodePhaseHandoffFile, type PhaseHandoff } from "../../src/schemas/phaseHandoff.js";

// A phase's recorded handoff, as the handoff turn writes it into the phase's
// run folder: phase-handoff.json (the accepted document) and phase-handoff.md
// (its rendering).

/** The accepted handoff document recorded in `phaseFolder`, decoded (without `$schema`). */
export function recordedHandoffIn(phaseFolder: string): PhaseHandoff {
  const decoded = decodePhaseHandoffFile(
    JSON.parse(readFileSync(join(phaseFolder, "phase-handoff.json"), "utf8")) as unknown,
  );
  if (Result.isFailure(decoded)) throw new Error(String(decoded.failure));
  const { $schema: _schema, ...document } = decoded.success;
  return document;
}

/**
 * Expects `phaseFolder` to record a handoff whose one delivered entry is
 * `delivered`, and a phase-handoff.md that is exactly its rendering.
 */
export function expectRecordedHandoff(phaseFolder: string, delivered: string): PhaseHandoff {
  const document = recordedHandoffIn(phaseFolder);
  expect(document.delivered).toEqual([delivered]);
  expect(readFileSync(join(phaseFolder, "phase-handoff.md"), "utf8")).toBe(
    renderHandoffMarkdown(document),
  );
  return document;
}

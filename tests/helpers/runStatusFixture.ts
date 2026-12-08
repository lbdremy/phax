import type { RunRecording } from "../../src/app/runFolder.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import type { RunStatus } from "../../src/schemas/status.js";

/**
 * What a test's run records about how it started, unless the test says otherwise: the secure
 * mode from the configuration, and Claude Code alone from the home's model-routing.json. The
 * argument a test gives `createRunFolder`.
 */
export const RECORDED_RUN: RunRecording = {
  security: { mode: "secure", source: "config" },
  providerPriority: { providers: ["claude-code"], source: "model-routing" },
};

/**
 * The facts a test gives a run status: every required field but `hold`, which defaults to none,
 * and `security` and `providerPriority`, which default to `RECORDED_RUN`'s.
 */
export type RunStatusFields = Omit<RunStatus, "hold" | "security" | "providerPriority"> &
  Partial<Pick<RunStatus, "hold" | "security" | "providerPriority">>;

/** A run status in memory: `hold: { selection: "none" }` and `RECORDED_RUN` unless given. */
export function runStatus(fields: RunStatusFields): RunStatus {
  return { hold: { selection: "none" }, ...RECORDED_RUN, ...fields };
}

/**
 * A run's `run-status.json` as phax writes it: `$schema` at the format's
 * current stamp first, then the status.
 */
export function runStatusFile(fields: RunStatusFields) {
  return { $schema: currentSchemaUrl("run-status"), ...runStatus(fields) };
}

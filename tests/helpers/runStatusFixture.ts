import type { RunRecording } from "../../src/app/runFolder.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import type { RunStatus } from "../../src/schemas/status.js";

/**
 * What a test's run records about how it started, unless the test says otherwise: the secure
 * mode from the configuration, Claude Code alone from the home's model-routing.json, and no
 * finish (every setting off, from the project, nothing left out). The argument a test gives
 * `createRunFolder`.
 */
export const RECORDED_RUN: RunRecording = {
  security: { mode: "secure", source: "config" },
  providerPriority: { providers: ["claude-code"], source: "model-routing" },
  finish: {
    id: null,
    complianceReview: { value: false, source: "project" },
    codeReview: { value: false, source: "project" },
    publish: { value: "none", source: "project" },
    leftOut: [],
  },
};

/**
 * The facts a test gives a run status: every required field but `hold`, which defaults to none,
 * `security`, `providerPriority` and `finish`, which default to `RECORDED_RUN`'s, and `fix`,
 * which defaults to null (not a fix run).
 */
export type RunStatusFields = Omit<
  RunStatus,
  "hold" | "security" | "providerPriority" | "finish" | "fix"
> &
  Partial<Pick<RunStatus, "hold" | "security" | "providerPriority" | "finish" | "fix">>;

/** A run status in memory: `hold: { selection: "none" }`, `RECORDED_RUN` and `fix: null` unless given. */
export function runStatus(fields: RunStatusFields): RunStatus {
  return { hold: { selection: "none" }, ...RECORDED_RUN, fix: null, ...fields };
}

/**
 * A run's `run-status.json` as phax writes it: `$schema` at the format's
 * current stamp first, then the status.
 */
export function runStatusFile(fields: RunStatusFields) {
  return { $schema: currentSchemaUrl("run-status"), ...runStatus(fields) };
}

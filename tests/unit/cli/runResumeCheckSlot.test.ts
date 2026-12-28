/**
 * `phax run` and `phax resume` hold no check on the world in their command check slot: their
 * checks are the app's preflights (freshRunPreflight, resumePreflight), which the desktop app
 * calls as the CLI does. ac-check-slot.
 */
import { describe, expect, it } from "vitest";
import { resumeRunCommand } from "../../../src/cli/definitions/resume.js";
import { runCommand } from "../../../src/cli/definitions/run.js";

describe("the run and resume definitions' check slot", () => {
  it.each([
    ["run", runCommand],
    ["resume", resumeRunCommand],
  ] as const)("phax %s declares no check", (_name, command) => {
    expect(command.check).toBeUndefined();
  });
});

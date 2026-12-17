import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { type TracedGitProcess, traceGitProcesses } from "../helpers/gitProcessTrace.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { removeTempDir } from "../helpers/tempGit.js";

// traceGitProcesses against the real git binary: the processes a callback starts are traced, the
// trace file is gone afterwards and GIT_TRACE2_EVENT is put back as it was.

let dir: string;
let restoreGit: () => void;

beforeEach(() => {
  restoreGit = isolateGit();
  dir = mkdtempSync(join(tmpdir(), "phax-git-trace-test-"));
});

afterEach(() => {
  removeTempDir(dir);
  restoreGit();
});

const git = (...args: string[]): string =>
  boundedOutput("git", ["-C", dir, ...args], { boundMs: GIT_BOUND_MS });

describe("traceGitProcesses", () => {
  it("traces each git process the callback starts, in order, and restores GIT_TRACE2_EVENT", async () => {
    const before = process.env["GIT_TRACE2_EVENT"];

    const trace = await traceGitProcesses(async () => {
      git("init", "-q");
      return git("rev-parse", "--git-dir").trim();
    });

    const signatures = trace.processes.map((p: TracedGitProcess) => p.signature);
    expect(signatures).toEqual(["init -q", "rev-parse --git-dir"]);
    expect(trace.result).toBe(".git");
    expect(process.env["GIT_TRACE2_EVENT"]).toBe(before);
  });
});

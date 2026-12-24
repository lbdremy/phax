import { chmodSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readRunStatusForWrite } from "../../src/app/runStatusStore.js";
import { makeStateRootedFileSystemLayer } from "../../src/cli/commands/runLayers.js";
import { vibeExportDirOf } from "../../src/domain/records/usage.js";
import { makeRootedNodeFileSystemLayer } from "../../src/infra/fs.js";
import { writeAgentErrorLog } from "../../src/infra/providers/agentErrorLog.js";
import { FileSystem } from "../../src/ports/fs.js";
import { modeOf, privateModeOffenders } from "../helpers/privateModes.js";

// Acceptance tests of the private state root: what phax writes under the state root is 0700
// (directories) and 0600 (files) under umask 022, and opening an existing run tightens it.

let previousUmask = 0;
let stateRoot = "";

beforeEach(() => {
  previousUmask = process.umask(0o022);
  stateRoot = join(realpathSync(mkdtempSync(join(tmpdir(), "phax-state-modes-"))), "state");
});

afterEach(() => {
  process.umask(previousUmask);
});

function octal(mode: number): string {
  return `0o${mode.toString(8)}`;
}

describe("private state root", () => {
  it("ac-modes: writes under the state root are 0700/0600 under umask 022", async () => {
    const layer = makeRootedNodeFileSystemLayer(stateRoot, { privateRoot: stateRoot });
    const phase = join(stateRoot, "runs", "ns", "r1", "phase-01");
    await Effect.runPromise(
      Effect.gen(function* () {
        const fs = yield* FileSystem;
        yield* fs.mkdirp(phase);
        yield* fs.writeAtomic(join(phase, "prompt.md"), "prompt");
        yield* fs.appendLine(join(phase, "gate.log"), "line");
        yield* fs.createExclusive(join(phase, "transcript.jsonl"), "{}");
        yield* fs.writeAtomicBytes(join(phase, "x.bin"), new Uint8Array([1, 2, 3]));
        yield* fs.mkdirp(vibeExportDirOf(join(phase, "output.jsonl")));
      }).pipe(Effect.provide(layer)),
    );
    writeAgentErrorLog(phase, { argv: ["vibe"], stderr: "boom" });

    expect(privateModeOffenders(stateRoot)).toEqual([]);
  });

  it("ac-modes: a command on a run of another project writes its state root private", async () => {
    // Rooted at a cwd outside the state root, as `phax enter-phase` and `phax session-info` are
    // when the run belongs to another project and no project config is loaded.
    const cwd = realpathSync(tmpdir());
    const layer = makeStateRootedFileSystemLayer(cwd, stateRoot);
    const phase = join(stateRoot, "runs", "other", "r1", "phase-01");
    await Effect.runPromise(
      Effect.gen(function* () {
        const fs = yield* FileSystem;
        yield* fs.writeAtomic(join(phase, "review-stop.json"), "{}");
        yield* fs.appendLine(join(phase, "interactive-session.jsonl"), "{}");
      }).pipe(Effect.provide(layer)),
    );

    expect(privateModeOffenders(stateRoot)).toEqual([]);
  });

  it("ac-modes-upgrade: opening an existing run tightens its folder", async () => {
    const run = join(stateRoot, "runs", "ns", "r1");
    const phase = join(run, "phase-01");
    mkdirSync(phase, { recursive: true });
    writeFileSync(join(run, "gate.log"), "line\n");
    writeFileSync(join(phase, "transcript.jsonl"), "{}\n");
    writeFileSync(join(run, "run-status.json"), "{}");
    chmodSync(run, 0o755);
    chmodSync(phase, 0o755);
    chmodSync(join(run, "gate.log"), 0o644);
    chmodSync(join(phase, "transcript.jsonl"), 0o644);
    chmodSync(join(run, "run-status.json"), 0o644);

    const layer = makeRootedNodeFileSystemLayer(stateRoot, { privateRoot: stateRoot });
    await Effect.runPromise(readRunStatusForWrite(run).pipe(Effect.ignore, Effect.provide(layer)));

    const modes = {
      run: octal(modeOf(run)),
      phase: octal(modeOf(phase)),
      gateLog: octal(modeOf(join(run, "gate.log"))),
      transcript: octal(modeOf(join(phase, "transcript.jsonl"))),
      status: octal(modeOf(join(run, "run-status.json"))),
    };
    expect(modes).toEqual({
      run: "0o700",
      phase: "0o700",
      gateLog: "0o600",
      transcript: "0o600",
      status: "0o600",
    });
  });
});

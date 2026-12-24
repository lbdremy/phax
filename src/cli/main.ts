import { Effect } from "effect";
import { setupInterruptHandlers } from "./interruptHandler.js";
import { runUsageFlagAndExit } from "./commands/usage.js";
import { processIo, runner } from "./commandLibrary/commander/index.js";
import { exitAfterFlush, writeDefect } from "./commandLibrary/commander/processIo.js";
import { phaxProgram } from "./definitions/program.js";

setupInterruptHandlers();

// Check for --usage before the runner reads argv: it prints the committed phax.usage.kdl, or
// its JSON through the `usage` CLI.
const rawArgs = process.argv.slice(2);
if (rawArgs.includes("--usage")) {
  const fmtIdx = rawArgs.indexOf("--usage-format");
  const format = fmtIdx !== -1 && fmtIdx + 1 < rawArgs.length ? rawArgs[fmtIdx + 1] : "kdl";
  void runUsageFlagAndExit(format ?? "kdl");
} else {
  // The runner answers every other call: a refusal exits 64, a crash 70 with `defect: …`.
  Effect.runPromise(runner.run(phaxProgram, processIo(process))).then(
    (code) => exitAfterFlush(process, code),
    (error) => {
      writeDefect(process, error);
      exitAfterFlush(process, phaxProgram.exits.defect);
    },
  );
}

// The operating-system answers the run lock needs about a process: whether it exists, and when it
// started. Every failure is an answer, never an Effect failure: a probe that cannot read says so
// with `denied` or null, and the lock adapter treats both as "still active".
import { Effect, Predicate } from "effect";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import type { PidSignal, ProcessProbe } from "../ports/lock.js";

const PS_TIMEOUT_MS = 2000;
const PS_PATH = "/bin/ps";

function signalOf(pid: number): PidSignal {
  try {
    process.kill(pid, 0);
    return "running";
  } catch (err) {
    const code = Predicate.hasProperty(err, "code") ? err.code : undefined;
    return code === "ESRCH" ? "absent" : "denied";
  }
}

/** Field 22 (starttime) of a `/proc/<pid>/stat` line; the command field may hold spaces and parentheses. */
function linuxStartTime(stat: string): string | null {
  const afterCommand = stat.slice(stat.lastIndexOf(")") + 1).trim();
  // The text after the command starts at field 3 (state), so field 22 is the 20th entry.
  const ticks = afterCommand.split(" ")[19];
  return ticks === undefined || ticks === "" ? null : `linux:${ticks}`;
}

function readLinux(pid: number): Promise<string | null> {
  return readFile(`/proc/${pid}/stat`, "utf8").then(linuxStartTime, () => null);
}

function readPs(pid: number): Promise<string | null> {
  return new Promise((resolve) => {
    // An absolute path and an environment of its own: a `ps` planted on PATH is never run.
    execFile(
      PS_PATH,
      ["-o", "lstart=", "-p", String(pid)],
      { env: { LC_ALL: "C" }, timeout: PS_TIMEOUT_MS },
      (error, stdout) => {
        const text = error === null ? stdout.trim() : "";
        resolve(text === "" ? null : `ps:${text}`);
      },
    );
  });
}

export const nodeProcessProbe: ProcessProbe = {
  signal: (pid) => Effect.sync(() => signalOf(pid)),
  startedAt: (pid) =>
    Effect.promise(() => (process.platform === "linux" ? readLinux(pid) : readPs(pid))),
};

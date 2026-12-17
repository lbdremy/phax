import { describe, expect, it } from "vitest";
import { parseTraceEvents, signatureOf } from "../helpers/gitProcessTrace.js";

describe("signatureOf", () => {
  const HARDENING = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false"];
  it.each([
    [
      ["rev-parse", "--verify", "--quiet", "--end-of-options", "main"],
      "rev-parse --verify --quiet",
    ],
    [["rev-parse", "--git-common-dir"], "rev-parse --git-common-dir"],
    [["rev-parse", "HEAD"], "rev-parse"],
    [["diff", "--name-status", "abc^", "abc"], "diff --name-status"],
    [
      ["diff", "--no-ext-diff", "--no-textconv", "abc^", "abc", "--"],
      "diff --no-ext-diff --no-textconv",
    ],
    [["hash-object", "-w", "--stdin"], "hash-object -w --stdin"],
    [[...HARDENING, "worktree", "add", "-b", "x", "/p"], "worktree add -b"],
    [[...HARDENING, "commit-tree", "abc", "-p", "def", "-m", "msg"], "commit-tree"],
    [["-C", "/some/dir", "status", "--porcelain"], "status --porcelain"],
    [["-c", "a=b", "-C", "/d", "update-ref", "--stdin"], "update-ref --stdin"],
    [[], "(none)"],
  ] as const)("%j is %s", (argv, expected) => {
    expect(signatureOf(argv)).toBe(expected);
  });
});

describe("parseTraceEvents", () => {
  const start = (sid: string, time: string, ...argv: string[]): string =>
    JSON.stringify({ event: "start", sid, time, argv: ["git", ...argv] });

  it("keeps a top-level sid as phax's own and a sid with a slash as nested", () => {
    const text = [
      start("20260101T000000.000002Z-H1-P1", "2026-01-01T00:00:00.000002Z", "write-tree"),
      JSON.stringify({ event: "exit", sid: "20260101T000000.000002Z-H1-P1", code: 0 }),
      start(
        "20260101T000000.000001Z-H1-P0",
        "2026-01-01T00:00:00.000001Z",
        "-c",
        "core.fsmonitor=false",
        "commit",
        "-m",
        "x",
      ),
      start(
        "20260101T000000.000001Z-H1-P0/20260101T000000.000003Z-H1-P2",
        "2026-01-01T00:00:00.000003Z",
        "hook",
      ),
      "not json",
      "",
    ].join("\n");

    const trace = parseTraceEvents(text);

    expect(trace.processes.map((p) => p.signature)).toEqual(["commit -m", "write-tree"]);
    expect(trace.processes[0]?.argv).toEqual(["-c", "core.fsmonitor=false", "commit", "-m", "x"]);
    expect(trace.nested.map((p) => p.signature)).toEqual(["hook"]);
  });
});

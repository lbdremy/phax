import { Effect, Result } from "effect";
import fc from "fast-check";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COST_LEDGER_FILE, withInvocationCost } from "../../../src/app/costLedger.js";
import { writeDefect } from "../../../src/cli/commandLibrary/commander/processIo.js";
import { decodeRunId } from "../../../src/domain/branded.js";
import { stripControlCharacters } from "../../../src/domain/text/controlCharacters.js";
import { NodeFileSystemLayer } from "../../../src/infra/fs.js";
import type { OutputPort } from "../../../src/ports/output.js";
import { NoopSystemTelemetryLayer } from "../../../src/ports/systemTelemetry.js";
import { call } from "../commandLibrary/commander/support/memoryIo.js";
import { makeTodos } from "../commandLibrary/commander/support/todos.js";

/** The set text output drops, as a reference over code points. */
const isForbidden = (code: number): boolean =>
  (code <= 0x1f && code !== 0x0a && code !== 0x09) ||
  (code >= 0x7f && code <= 0x9f) ||
  code === 0x061c ||
  code === 0x200e ||
  code === 0x200f ||
  (code >= 0x202a && code <= 0x202e) ||
  (code >= 0x2066 && code <= 0x2069);

/** Strings rich in the set's characters and its boundaries. */
const interesting = fc.oneof(
  fc.string({ unit: "binary" }),
  fc
    .array(
      fc.constantFrom(
        "a",
        "\n",
        "\t",
        "\u001b",
        "\u007f",
        "\u0080",
        "\u009f",
        "\u00a0",
        "\u202e",
        "\u2066",
        "\u2069",
        "\u206a",
        "\u061c",
        "\u200e",
        "😀",
      ),
    )
    .map((parts) => parts.join("")),
);

describe("stripControlCharacters", () => {
  it("removes exactly the control set and keeps every other character in order", () => {
    fc.assert(
      fc.property(interesting, (text) => {
        const expected = Array.from(text)
          .filter((c) => !isForbidden(c.codePointAt(0) ?? 0))
          .join("");
        const stripped = stripControlCharacters(text);
        expect(stripped).toBe(expected);
        expect(Array.from(stripped).some((c) => isForbidden(c.codePointAt(0) ?? 0))).toBe(false);
      }),
      { seed: 20261224, numRuns: 500 },
    );
  });
});

describe("--json output", () => {
  it("is byte-faithful: the answer parses back to the message, ESC included", async () => {
    const message = "F2 \u001b[1Ahigh\u0007 end";
    const todos = makeTodos({ render: () => "unused" });
    const result = await call(todos.program, {
      argv: ["rename-todo", "t1", "--to", message, "--json"],
      env: { TODOS_DB: "db" },
    });
    const text = result.out.join("");
    expect(text).toContain("\\u001b");
    expect(JSON.parse(text)).toEqual({ id: "t1", name: message });
  });
});

describe("the cost ledger warning", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "phax-ledger-warn-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("goes through the OutputPort and writes nothing to the process", async () => {
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      const streamPath = join(dir, "output.jsonl");
      await writeFile(streamPath, "{}\n");
      // A ledger phax cannot read makes the write fail.
      await writeFile(join(dir, COST_LEDGER_FILE), "not json");
      const warnings: string[] = [];
      const output: OutputPort = {
        log: () => {},
        warn: (message) => {
          warnings.push(message);
        },
        error: () => {},
      };
      await Effect.runPromise(
        withInvocationCost(Effect.void, {
          role: "phase",
          phase: "phase-01",
          runId: Result.getOrThrow(decodeRunId("run-1")),
          runPath: dir,
          provider: "claude-code",
          streamPath,
          output,
        }).pipe(Effect.provide(NodeFileSystemLayer), Effect.provide(NoopSystemTelemetryLayer)),
      );
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("failed to record its cost ledger entry");
      expect(stderr).not.toHaveBeenCalled();
      expect(stdout).not.toHaveBeenCalled();
    } finally {
      stderr.mockRestore();
      stdout.mockRestore();
    }
  });
});

describe("writeDefect", () => {
  it("writes the defect line to stderr without control characters", () => {
    const written: string[] = [];
    const fake = {
      stderr: {
        write: (text: string) => {
          written.push(text);
          return true;
        },
      },
    };
    writeDefect(fake, new Error("boom \u001b[2J now"));
    expect(written.join("")).toBe("defect: boom [2J now\n");
  });
});

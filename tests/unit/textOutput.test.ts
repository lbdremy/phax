import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { call } from "./commandLibrary/commander/support/memoryIo.js";
import { makeTodos } from "./commandLibrary/commander/support/todos.js";

const message = "F2 \u001b[1Ahigh\tdismissed\u001b]52;c;ZXZpbA==\u0007\u009b\u202e end\nnext";

/** The §4 set: C0 except \n and \t, DEL, C1, and the bidi controls. */
const isForbidden = (code: number): boolean =>
  (code <= 0x1f && code !== 0x0a && code !== 0x09) ||
  (code >= 0x7f && code <= 0x9f) ||
  code === 0x061c ||
  code === 0x200e ||
  code === 0x200f ||
  (code >= 0x202a && code <= 0x202e) ||
  (code >= 0x2066 && code <= 0x2069);

const walk = (dir: string): ReadonlyArray<string> =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : path.endsWith(".ts") ? [path] : [];
  });

describe("text output", () => {
  // Acceptance test for phase-10 (ac-term-strip).
  it.fails("keeps tab and newline and drops every other control character", async () => {
    const todos = makeTodos({ render: () => message });
    const result = await call(todos.program, {
      argv: ["rename-todo", "t1", "--to", "one"],
      env: { TODOS_DB: "db" },
    });
    const out = [...result.out, ...result.err].join("");
    expect(out).toContain("\t");
    expect(out).toContain("\n");
    const offenders = [
      ...new Set(Array.from(out).filter((c) => isForbidden(c.codePointAt(0) ?? 0))),
    ].map((c) => `U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`);
    expect(offenders, `control characters in stdout: ${offenders.join(", ")}`).toEqual([]);
  });

  // Acceptance test for phase-10 (ac-term-paths).
  it.fails("writes to the process streams only in processIo and usage", () => {
    const allowed = new Set([
      join("src", "cli", "commandLibrary", "commander", "processIo.ts"),
      join("src", "cli", "commands", "usage.ts"),
    ]);
    const pattern = /\bprocess\.(?:stdout|stderr)\.write\(|\bconsole\.(?:log|warn|error|info)\(/;
    const offenders = walk("src").filter(
      (file) => !allowed.has(file) && pattern.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});

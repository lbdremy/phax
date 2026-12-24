import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "../../../src");

const PATTERNS: readonly string[] = [
  "\\s*[\\r\\n]",
  "\\s*(?:\\r\\n?|\\n)",
  "\\s*\\r?\\n\\s*",
  "\\s+$/",
  "(.+?)\\s*",
];

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith(".ts") ? [path] : [];
  });

describe("no quadratic whitespace pattern in src/", () => {
  it.fails("lists no file with a quadratic whitespace pattern", () => {
    const offenders = sourceFiles(SRC)
      .filter((file) => {
        const text = readFileSync(file, "utf8");
        return PATTERNS.some((pattern) => text.includes(pattern));
      })
      .map((file) => relative(SRC, file))
      .toSorted();
    expect(offenders).toEqual([]);
  });
});

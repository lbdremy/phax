import { describe, expect, it } from "vitest";
import { BoundedSpawnError, SCRIPT_BOUND_MS, boundedSpawn } from "../helpers/boundedSpawn.js";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(fileURLToPath(import.meta.url), "../../..");
const specPath = join(repoRoot, "phax.usage.kdl");

/** The `usage` version mise.toml pins in its [tools] table. */
function pinnedUsageVersion(): string {
  const pinned = /^usage\s*=\s*"([^"]+)"/m.exec(readFileSync(join(repoRoot, "mise.toml"), "utf8"));
  if (pinned?.[1] === undefined) throw new Error("mise.toml pins no usage version");
  return pinned[1];
}

/** A version's major, minor and patch, from the first `x.y.z` in a text. */
function versionParts(text: string): ReadonlyArray<number> | undefined {
  const found = /(\d+)\.(\d+)\.(\d+)/.exec(text);
  return found === null ? undefined : found.slice(1, 4).map(Number);
}

/** Whether version `a` is at least version `b`, part by part. */
function atLeast(a: ReadonlyArray<number>, b: ReadonlyArray<number>): boolean {
  for (let index = 0; index < b.length; index += 1) {
    const left = a[index] ?? 0;
    const right = b[index] ?? 0;
    if (left !== right) return left > right;
  }
  return true;
}

describe("phax.usage.kdl", () => {
  // The usage tests rely on what the pinned version reads and writes (a command's `env` nodes, the
  // `envs` of `usage generate json`); an older `usage` earlier on PATH fails them obscurely.
  it("the usage CLI on PATH is at least the version mise.toml pins", () => {
    const pinned = pinnedUsageVersion();
    let result: ReturnType<typeof boundedSpawn>;
    try {
      result = boundedSpawn("usage", ["--version"], {
        boundMs: SCRIPT_BOUND_MS,
        env: { ...process.env },
      });
    } catch (error) {
      if (error instanceof BoundedSpawnError && error.message.includes("ENOENT")) {
        throw new Error(
          "The `usage` CLI is required but was not found on PATH.\n" +
            `Install usage ${pinned}, the version mise.toml pins, with: mise install`,
          { cause: error },
        );
      }
      throw error;
    }
    const output = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
    expect(result.status, `usage --version failed (exit ${result.status}):\n${output}`).toBe(0);
    const found = versionParts(output);
    const wanted = versionParts(pinned);
    expect(wanted, `mise.toml pins usage ${pinned}, not an x.y.z version`).toBeDefined();
    expect(
      found !== undefined && wanted !== undefined && atLeast(found, wanted),
      `The \`usage\` on PATH reports "${output}", older than ${pinned}, the version mise.toml pins.\n` +
        "Run `mise install`, then run the tests through mise (mise exec -- pnpm …) or with mise activated.",
    ).toBe(true);
  });

  it("spec file exists at the repo root", () => {
    expect(existsSync(specPath), `phax.usage.kdl not found at ${specPath}`).toBe(true);
  });

  it("lints clean with the usage CLI (warnings and infos treated as errors)", () => {
    let result: ReturnType<typeof boundedSpawn>;
    try {
      result = boundedSpawn("usage", ["lint", "-W", specPath], {
        boundMs: SCRIPT_BOUND_MS,
        env: { ...process.env },
      });
    } catch (error) {
      if (error instanceof BoundedSpawnError && error.message.includes("ENOENT")) {
        throw new Error(
          "The `usage` CLI is required but was not found on PATH.\n" +
            "Install the version mise.toml pins with: mise install",
          { cause: error },
        );
      }
      throw error;
    }

    const output = [result.stdout, result.stderr].filter(Boolean).join("\n");

    expect(result.status, `usage lint failed (exit ${result.status}):\n${output}`).toBe(0);

    // Belt-and-suspenders: also check for warning/info lines in the text output.
    // -W already makes the exit code non-zero on warnings, but this gives a
    // clearer failure message if a future usage CLI version changes that behaviour.
    // Infos are treated as errors here because every command and argument must
    // carry help text; a missing-*-help info means metadata was omitted. usage
    // 7 no longer reports the root's `about` as a missing `help`, so no info is
    // exempt.
    const hasWarnLines = /^warn\b/m.test(output);
    expect(hasWarnLines, `usage lint reported warnings (treated as errors):\n${output}`).toBe(
      false,
    );
    const infoLines = output.match(/^info\b.*/gm) ?? [];
    expect(
      infoLines,
      `usage lint reported infos (treated as errors):\n${infoLines.join("\n")}`,
    ).toEqual([]);
  });
});

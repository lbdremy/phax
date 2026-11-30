import { describe, expect, it } from "vitest";
import { BoundedSpawnError, SCRIPT_BOUND_MS, boundedSpawn } from "../helpers/boundedSpawn.js";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(fileURLToPath(import.meta.url), "../../..");
const specPath = join(repoRoot, "phax.usage.kdl");

describe("phax.usage.kdl", () => {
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
            "Install the version mise.toml pins with: mise install usage",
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

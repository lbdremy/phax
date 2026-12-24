import { describe, expect, it } from "vitest";
import { skippedSubmodules } from "../../../src/domain/security/protectedPaths.js";

// ac-validate-submodule: each glob skips exactly the submodules it could reach below.

const VENDOR = "vendor/lint-rules";
const OTHER = "other/tools";

const rows: ReadonlyArray<readonly [string, readonly string[], readonly string[]]> = [
  ["**/x", [VENDOR], [VENDOR]],
  ["**/x", [VENDOR, OTHER], [VENDOR, OTHER]],
  ["**/x", [], []],
  ["vendor/**/x", [VENDOR, OTHER], [VENDOR]],
  ["other/**/x", [VENDOR], []],
  ["other/**/x", [OTHER, VENDOR], [OTHER]],
  ["vendor/lint-rules/x", [VENDOR], []],
  ["*.json", [VENDOR, OTHER], []],
];

describe("skippedSubmodules", () => {
  for (const [glob, submodules, expected] of rows) {
    it(`${glob} over [${submodules.join(", ")}] skips [${expected.join(", ")}]`, () => {
      expect(skippedSubmodules(glob, submodules)).toEqual(expected);
    });
  }
});

// The npm launcher's version order (SemVer 2.0.0 precedence) and its update hint, driven through
// the exported `isNewer`, `compareVersions` and `updateHint`.
import { describe, expect, it } from "vitest";
import { loadLauncher } from "../helpers/launcherFixture.js";

const launcher = loadLauncher();

describe("npm launcher: isNewer", () => {
  // The spec's pairs, running → cached.
  it.each([
    ["0.47.0-rc.1", "0.47.0", true],
    ["0.47.0-rc.2", "0.47.0-rc.10", true],
    ["0.47.0-alpha", "0.47.0-alpha.1", true],
    ["0.47.0-1", "0.47.0-alpha", true],
    ["0.47.0", "0.47.1-rc.1", true],
    ["0.9.0", "0.10.0", true],
    ["0.47.0", "0.47.0-rc.1", false],
  ] as const)("%s → %s is newer: %s", (running, latest, expected) => {
    expect(launcher.isNewer(running, latest)).toBe(expected);
  });

  it.each([
    ["equal versions", "0.47.0", "0.47.0"],
    ["an older release", "0.47.0", "0.46.0"],
    ["an unparseable cached version", "0.47.0", "not-a-version"],
    ["an unparseable running version", "not-a-version", "0.48.0"],
    ["a leading v", "0.47.0", "v0.48.0"],
    ["a leading zero", "0.47.0", "0.047.0"],
    ["a leading zero in a numeric prerelease", "0.47.0-rc.1", "0.47.0-rc.01"],
    ["build metadata only (equal)", "0.47.0+build.1", "0.47.0"],
    ["an empty string", "0.47.0", ""],
    ["a missing patch", "0.47.0", "0.48"],
  ] as const)("is not newer for %s (%s → %s)", (_label, running, latest) => {
    expect(launcher.isNewer(running, latest)).toBe(false);
  });

  it("orders major, minor and patch numerically", () => {
    expect(launcher.isNewer("1.9.9", "2.0.0")).toBe(true);
    expect(launcher.isNewer("0.47.9", "0.47.10")).toBe(true);
    expect(launcher.isNewer("1.0.0", "0.99.99")).toBe(false);
  });
});

describe("npm launcher: compareVersions", () => {
  it("returns null when either side does not parse", () => {
    expect(launcher.compareVersions("0.47.0", "not-a-version")).toBeNull();
    expect(launcher.compareVersions("", "0.47.0")).toBeNull();
  });

  it("ignores build metadata", () => {
    expect(launcher.compareVersions("0.47.0+build.1", "0.47.0+build.2")).toBe(0);
    expect(launcher.compareVersions("0.47.0-rc.1+a", "0.47.0-rc.1")).toBe(0);
  });

  it("orders the SemVer 2.0.0 example chain", () => {
    const chain = [
      "1.0.0-alpha",
      "1.0.0-alpha.1",
      "1.0.0-alpha.beta",
      "1.0.0-beta",
      "1.0.0-beta.2",
      "1.0.0-beta.11",
      "1.0.0-rc.1",
      "1.0.0",
    ];
    for (let i = 0; i + 1 < chain.length; i++) {
      expect(launcher.compareVersions(chain[i] ?? "", chain[i + 1] ?? "")).toBe(-1);
      expect(launcher.compareVersions(chain[i + 1] ?? "", chain[i] ?? "")).toBe(1);
    }
  });
});

describe("npm launcher: updateHint", () => {
  it("names mise for a launcher under a mise npm-backend install", () => {
    expect(
      launcher.updateHint(
        "/Users/someone/.local/share/mise/installs/npm-lbdremy-phax/0.47.0/node_modules/.bin/phax",
      ),
    ).toBe("mise upgrade npm:@lbdremy/phax");
  });

  it("names mise with backslash separators", () => {
    expect(
      launcher.updateHint(
        "C:\\Users\\someone\\AppData\\Local\\mise\\installs\\npm-lbdremy-phax\\0.47.0\\phax",
      ),
    ).toBe("mise upgrade npm:@lbdremy/phax");
  });

  it("names npm for a launcher under a global npm prefix", () => {
    expect(launcher.updateHint("/usr/local/lib/node_modules/@lbdremy/phax/bin/phax")).toBe(
      "npm update -g @lbdremy/phax",
    );
  });

  it("names npm when the directory only resembles the mise one", () => {
    expect(launcher.updateHint("/opt/myinstalls/npm-lbdremy-phax/0.47.0/phax")).toBe(
      "npm update -g @lbdremy/phax",
    );
  });
});

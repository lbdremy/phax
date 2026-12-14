import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { buildPhaxConfig, type WizardAnswers } from "../../src/domain/init/buildConfig.js";
import { readPhaxConfigFile } from "../../src/schemas/persisted.js";
import { stampedPhaxJson } from "../helpers/configLayers.js";

const baseAnswers: WizardAnswers = {
  name: "my-project",
  gateCommands: ["pnpm typecheck", "pnpm test:unit"],
  complianceEnabled: false,
  publishAuto: false,
  publishPushBranch: true,
  publishCreatePr: true,
};

describe("buildPhaxConfig", () => {
  it("builds the name at top level, with neither $schema nor version: the writer stamps it", () => {
    const config = buildPhaxConfig(baseAnswers);
    expect(config).not.toHaveProperty("version");
    expect(config).not.toHaveProperty("$schema");
    expect(config.name).toBe("my-project");
  });

  it("does not include a state block", () => {
    const config = buildPhaxConfig(baseAnswers);
    expect(config.state).toBeUndefined();
  });

  it("does not include project or type keys", () => {
    const config = buildPhaxConfig(baseAnswers) as Record<string, unknown>;
    expect(config["project"]).toBeUndefined();
    expect(config["type"]).toBeUndefined();
  });

  it("places gate commands in the fast profile's steps, with no before-gate step", () => {
    const config = buildPhaxConfig(baseAnswers);
    expect(config.beforeGate).toEqual([]);
    expect(config.gateProfiles["fast"]).toEqual({
      protectedPaths: [],
      beforeGate: [],
      steps: [
        { command: "pnpm typecheck", surface: "local", firing: "every-phase", output: "log" },
        { command: "pnpm test:unit", surface: "local", firing: "every-phase", output: "log" },
      ],
    });
  });

  it("falls back to placeholder when gateCommands is empty", () => {
    const config = buildPhaxConfig({ ...baseAnswers, gateCommands: [] });
    expect(config.gateProfiles["fast"]?.steps).toEqual([
      {
        command: "echo 'replace with your gate commands in phax.json'",
        surface: "local",
        firing: "every-phase",
        output: "log",
      },
    ]);
  });

  it("omits review when compliance is disabled", () => {
    const config = buildPhaxConfig({ ...baseAnswers, complianceEnabled: false });
    expect(config.review).toBeUndefined();
  });

  it("includes review.compliance.enabled when compliance is enabled", () => {
    const config = buildPhaxConfig({ ...baseAnswers, complianceEnabled: true });
    expect(config.review?.compliance?.enabled).toBe(true);
  });

  it("omits publish when publishAuto is false", () => {
    const config = buildPhaxConfig({ ...baseAnswers, publishAuto: false });
    expect(config.publish).toBeUndefined();
  });

  it("includes publish with correct toggles when publishAuto is true", () => {
    const config = buildPhaxConfig({
      ...baseAnswers,
      publishAuto: true,
      publishPushBranch: true,
      publishCreatePr: false,
    });
    expect(config.publish?.auto).toBe(true);
    expect(config.publish?.pushBranch).toBe(true);
    expect(config.publish?.createPullRequest).toBe(false);
  });

  it("output, stamped, reads through the bridge as the current shape", () => {
    const config = buildPhaxConfig(baseAnswers);
    const decoded = readPhaxConfigFile("phax.json", stampedPhaxJson(config));
    expect(Result.getOrThrow(decoded).shape).toBe("current");
  });

  it("output with all toggles on also decodes cleanly", () => {
    const config = buildPhaxConfig({
      ...baseAnswers,
      complianceEnabled: true,
      publishAuto: true,
      publishPushBranch: true,
      publishCreatePr: true,
    });
    const decoded = readPhaxConfigFile("phax.json", stampedPhaxJson(config));
    expect(Result.getOrThrow(decoded).shape).toBe("current");
  });

  it("output with empty commands also decodes cleanly", () => {
    const config = buildPhaxConfig({ ...baseAnswers, gateCommands: [] });
    const decoded = readPhaxConfigFile("phax.json", stampedPhaxJson(config));
    expect(Result.getOrThrow(decoded).shape).toBe("current");
  });
});

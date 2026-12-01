import { describe, expect, it } from "vitest";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { effectiveStateRoot } from "../../src/app/projectContext.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { resolveRecordsConfig } from "../../src/schemas/recordsConfig.js";
import { testHome } from "../helpers/testHome.js";
import { checkedHome } from "../helpers/testHome.js";

const minimalConfig = {
  raw: {} as ResolvedConfig["raw"],
  namespace: "myproject",
  repoRoot: "/repo",
  maxFixAttempts: 1,
  extractPlanModel: "claude-haiku-4-5-20251001",
  extractPlanEffort: "low" as const,
  fileReconciliationMode: "report_only" as const,
  security: {} as ResolvedConfig["security"],
  publish: {} as ResolvedConfig["publish"],
  complianceReview: {} as ResolvedConfig["complianceReview"],
  codeReview: resolveCodeReviewConfig(undefined),
  authoring: resolveAuthoringConfig(undefined),
  records: resolveRecordsConfig(undefined),
};

describe("effectiveStateRoot", () => {
  it("returns the config stateRoot when a config is provided", () => {
    const config: ResolvedConfig = { ...minimalConfig, stateRoot: "/custom/state" };
    expect(effectiveStateRoot(config, checkedHome(phaxHomeOf({}, "/home/dev")))).toBe(
      "/custom/state",
    );
  });

  it("returns the default home's path when config is undefined and PHAX_HOME is unset", () => {
    expect(effectiveStateRoot(undefined, checkedHome(phaxHomeOf({}, "/home/dev")))).toBe(
      "/home/dev/.phax",
    );
  });

  it("returns the PHAX_HOME-chosen home when config is undefined", () => {
    expect(effectiveStateRoot(undefined, testHome("/srv/phax"))).toBe("/srv/phax");
  });

  it("returns the config stateRoot over a PHAX_HOME-chosen home", () => {
    const config: ResolvedConfig = { ...minimalConfig, stateRoot: "/custom/state" };
    expect(effectiveStateRoot(config, testHome("/somewhere/else"))).toBe("/custom/state");
  });
});

// The usage spec's environment (env-at-the-boundary, ac-usage-spec): phax's program variable
// PHAX_HOME is a root `config` prop, read only from the environment, with its help and the note
// of its default. The spec read is the generated one, which the drift test keeps equal to
// `phax --usage` and to the committed phax.usage.kdl.
import { describe, expect, it } from "vitest";
import { generateUsageSpec } from "../../scripts/generate-usage-spec.js";
import { usageConfig } from "../helpers/usageKdl.js";

describe("the usage spec's environment", () => {
  const config = usageConfig(generateUsageSpec());

  it("ac-usage-spec: declares PHAX_HOME as the root config prop home, read from the environment", () => {
    expect(config.get("home")).toEqual({
      scope: "env",
      env: "PHAX_HOME",
      help: "The directory phax uses as its home",
      default_note: "~/.phax",
    });
  });

  it("declares no other config prop", () => {
    expect([...config.keys()]).toEqual(["home"]);
  });
});

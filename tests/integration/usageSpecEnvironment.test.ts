// The usage spec's environment (env-at-the-boundary, ac-usage-spec): phax's program variable
// PHAX_HOME is a root `config` prop, read only from the environment, with its help and the note
// of its default. The spec read is the generated one, which the drift test keeps equal to
// `phax --usage` and to the committed phax.usage.kdl.
import { describe, expect, it } from "vitest";
import { generateUsageSpec } from "../../scripts/generate-usage-spec.js";
import { usageConfig, usageDeclarations } from "../helpers/usageKdl.js";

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

  it("ac-usage-command-vars: shell carries a --shell <path> flag with env SHELL", () => {
    const flags = (usageDeclarations(generateUsageSpec()).get("shell") ?? []).filter((each) =>
      each.startsWith("flag --shell "),
    );
    expect(flags.map((each) => JSON.parse(each.slice("flag --shell ".length)))).toEqual([
      { arg: "<path>", env: "SHELL", help: "The shell to open (default: bash)" },
    ]);
  });

  it("ac-usage-command-vars: run's help notes CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME", () => {
    const notes = (usageDeclarations(generateUsageSpec()).get("run") ?? []).filter((each) =>
      each.startsWith("after_long_help "),
    );
    expect(notes).toEqual([
      `after_long_help ${JSON.stringify("Environment: CLAUDE_CONFIG_DIR, CODEX_HOME, VIBE_HOME")}`,
    ]);
  });
});

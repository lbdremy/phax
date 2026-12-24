import { describe, expect, it } from "vitest";
import { resolveProviderStoreRoots } from "../../../src/domain/session/storeRoots.js";
import type { ProviderVariablesValue } from "../../../src/schemas/providerVariables.js";

const HOME = "/home/ada";
const OVERRIDE_UNDER_HOME = "/home/ada/.vibe/agents/accept-edits.toml";

describe("resolveProviderStoreRoots", () => {
  it.each<{
    readonly name: string;
    readonly variables: ProviderVariablesValue;
    readonly expected: ReturnType<typeof resolveProviderStoreRoots>;
  }>([
    {
      name: "no variable set: every root under home",
      variables: {},
      expected: {
        claude: "/home/ada/.claude",
        codex: "/home/ada/.codex",
        vibeAcceptEditsOverride: OVERRIDE_UNDER_HOME,
        vibeConfig: "/home/ada/.vibe/config.toml",
      },
    },
    {
      name: "each variable set: each root is its variable",
      variables: {
        CLAUDE_CONFIG_DIR: "/stores/claude",
        CODEX_HOME: "/stores/codex",
        VIBE_HOME: "/stores/vibe",
      },
      expected: {
        claude: "/stores/claude",
        codex: "/stores/codex",
        vibeAcceptEditsOverride: "/stores/vibe/agents/accept-edits.toml",
        vibeConfig: "/stores/vibe/config.toml",
      },
    },
    {
      name: "an empty variable counts as unset",
      variables: { CLAUDE_CONFIG_DIR: "", CODEX_HOME: "", VIBE_HOME: "" },
      expected: {
        claude: "/home/ada/.claude",
        codex: "/home/ada/.codex",
        vibeAcceptEditsOverride: OVERRIDE_UNDER_HOME,
        vibeConfig: "/home/ada/.vibe/config.toml",
      },
    },
    {
      name: "one variable set, the others default",
      variables: { CODEX_HOME: "/stores/codex" },
      expected: {
        claude: "/home/ada/.claude",
        codex: "/stores/codex",
        vibeAcceptEditsOverride: OVERRIDE_UNDER_HOME,
        vibeConfig: "/home/ada/.vibe/config.toml",
      },
    },
  ])("$name", ({ variables, expected }) => {
    expect(resolveProviderStoreRoots(variables, HOME)).toEqual(expected);
  });

  it("an empty home gives no default, while a set variable still counts", () => {
    expect(resolveProviderStoreRoots({ CODEX_HOME: "/c" }, "")).toEqual({
      claude: null,
      codex: "/c",
      vibeAcceptEditsOverride: null,
      vibeConfig: null,
    });
    expect(resolveProviderStoreRoots({ VIBE_HOME: "/v" }, "")).toEqual({
      claude: null,
      codex: null,
      vibeAcceptEditsOverride: "/v/agents/accept-edits.toml",
      vibeConfig: "/v/config.toml",
    });
  });

  it("names no store root for vibe, only its accept-edits override", () => {
    expect(Object.keys(resolveProviderStoreRoots({ VIBE_HOME: "/v" }, HOME)).toSorted()).toEqual([
      "claude",
      "codex",
      "vibeAcceptEditsOverride",
      "vibeConfig",
    ]);
  });
});

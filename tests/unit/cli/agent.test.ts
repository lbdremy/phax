import { describe, expect, it, vi, beforeEach } from "vitest";
import { Effect } from "effect";
import { phaxCall } from "../../helpers/runnerCall.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../../src/domain/routing/defaults.js";
import type { ModelRouting } from "../../../src/schemas/modelRouting.js";

// Mock loadRouting so tests don't touch the filesystem
vi.mock("../../../src/app/loadRouting.js", () => ({
  loadModelRouting: vi.fn(() => Effect.succeed(DEFAULT_MODEL_ROUTING)),
  loadProviderConfig: vi.fn(() => Effect.succeed(DEFAULT_PROVIDER_CONFIG)),
}));

// Every spawn fails as a missing executable would, so the probe never depends
// on which provider CLIs happen to be installed on the host.
vi.mock("../../../src/infra/shell.js", async () => {
  const { Layer } = await import("effect");
  const { Shell, ShellError } = await import("../../../src/ports/shell.js");
  const { unexpectedRunPipe } = await import("../../../src/infra/fakes/shell.js");
  return {
    NodeShellLayer: Layer.succeed(Shell, {
      run: ({ command }) => Effect.fail(new ShellError({ message: `spawn ${command[0]} ENOENT` })),
      runPipe: unexpectedRunPipe,
    }),
  };
});

// Mock providerSetup for the setup providers tests
vi.mock("../../../src/app/providerSetup.js", () => ({
  providerSetup: vi.fn(),
}));

describe("phax agent Models", () => {
  it("prints provider priority and the catalog, exits 0", async () => {
    const { code, outLines: lines } = await phaxCall(["agent", "models"]);
    expect(code).toBe(0);
    const text = lines.join("\n");
    expect(text).toContain("Provider priority:");
    expect(text).toContain("claude-code");
    expect(text).toContain("Catalog:");
    expect(text).toContain("claude-sonnet-4-6");
    expect(text).toContain("efforts:");
    // The tier scale is gone.
    expect(text).not.toContain("Tiers:");
    expect(text).not.toContain("standard:");
    // The equivalence table is surfaced.
    expect(text).toContain("Equivalence (spoke → Claude hub):");
    expect(text).toContain("gpt-5.5");
  });

  it("marks disabled providers", async () => {
    const { loadModelRouting } = vi.mocked(await import("../../../src/app/loadRouting.js"));
    const routing: ModelRouting = {
      ...DEFAULT_MODEL_ROUTING,
      providerPriority: ["mistral-vibe", "claude-code"],
    };
    loadModelRouting.mockReturnValue(Effect.succeed(routing));

    const { outLines: lines } = await phaxCall(["agent", "models"]);
    const text = lines.join("\n");
    expect(text).toContain("(disabled)");

    // Reset to default
    loadModelRouting.mockReturnValue(Effect.succeed(DEFAULT_MODEL_ROUTING));
  });

  it("marks by-name and deprecated entries beside their id", async () => {
    const { loadProviderConfig } = vi.mocked(await import("../../../src/app/loadRouting.js"));
    loadProviderConfig.mockReturnValue(
      Effect.succeed({
        providers: {
          "mistral-vibe": {
            enabled: true,
            executable: "vibe",
            families: {
              "mistral-large": {
                models: [{ id: "mistral-large-4-0", efforts: ["off", "high"], status: "by-name" }],
              },
              "mistral-medium": {
                models: [
                  { id: "mistral-medium-3.6", efforts: ["high"], status: "active" },
                  { id: "mistral-medium-3.5", efforts: ["off", "high"], status: "deprecated" },
                ],
              },
            },
          },
        },
      }),
    );

    const { code, outLines: lines } = await phaxCall(["agent", "models"]);
    expect(code).toBe(0);
    expect(lines).toContain("      mistral-large-4-0 (by-name)  efforts: off, high");
    expect(lines).toContain("      mistral-medium-3.6  efforts: high");
    expect(lines).toContain("      mistral-medium-3.5 (deprecated)  efforts: off, high");

    loadProviderConfig.mockReturnValue(Effect.succeed(DEFAULT_PROVIDER_CONFIG));
  });
});

describe("phax agent Resolve", () => {
  beforeEach(async () => {
    const { loadModelRouting, loadProviderConfig } = vi.mocked(
      await import("../../../src/app/loadRouting.js"),
    );
    loadModelRouting.mockReturnValue(Effect.succeed(DEFAULT_MODEL_ROUTING));
    loadProviderConfig.mockReturnValue(Effect.succeed(DEFAULT_PROVIDER_CONFIG));
  });

  it("resolves claude-sonnet-4-6/medium and prints human output, exits 0", async () => {
    const { code, outLines: lines } = await phaxCall([
      "agent",
      "resolve",
      "--model",
      "claude-sonnet-4-6",
      "--effort",
      "medium",
    ]);
    expect(code).toBe(0);
    const text = lines.join("\n");
    expect(text).toContain("claude-sonnet-4-6");
    expect(text).toContain("claude-code");
    expect(text).toContain("Relationship:");
    // The tier line is removed.
    expect(text).not.toContain("Normalized tier:");
  });

  it("outputs valid JSON when --json is set", async () => {
    const { code, out: stdout } = await phaxCall([
      "agent",
      "resolve",
      "--model",
      "claude-sonnet-4-6",
      "--effort",
      "medium",
      "--json",
    ]);
    expect(code).toBe(0);
    const parsed = JSON.parse(stdout);
    expect(parsed).toHaveProperty("requested");
    expect(parsed).toHaveProperty("selected");
    expect(parsed).toHaveProperty("relationship");
    expect(parsed).toHaveProperty("reason");
  });

  it("returns exit code 2 for an invalid effort level", async () => {
    const { code, errLines: errors } = await phaxCall([
      "agent",
      "resolve",
      "--model",
      "claude-sonnet-4-6",
      "--effort",
      "bogus",
    ]);
    expect(code).toBe(2);
    expect(errors.join("")).toContain("Invalid effort level");
  });

  it("resolves with mistral-vibe priority and shows mistral-vibe as provider", async () => {
    const { loadModelRouting, loadProviderConfig } = vi.mocked(
      await import("../../../src/app/loadRouting.js"),
    );
    const routing: ModelRouting = {
      ...DEFAULT_MODEL_ROUTING,
      providerPriority: ["mistral-vibe", "claude-code"],
    };
    loadModelRouting.mockReturnValue(Effect.succeed(routing));
    loadProviderConfig.mockReturnValue(
      Effect.succeed({
        providers: {
          ...DEFAULT_PROVIDER_CONFIG.providers,
          "mistral-vibe": { ...DEFAULT_PROVIDER_CONFIG.providers["mistral-vibe"]!, enabled: true },
        },
      }),
    );

    const { code, outLines: lines } = await phaxCall([
      "agent",
      "resolve",
      "--model",
      "mistral-large-4-0",
      "--effort",
      "high",
    ]);
    expect(code).toBe(0);
    expect(lines.join("\n")).toContain("mistral-vibe");
  });
});

describe("phax agent Probe", () => {
  beforeEach(async () => {
    const { loadModelRouting, loadProviderConfig } = vi.mocked(
      await import("../../../src/app/loadRouting.js"),
    );
    loadModelRouting.mockReturnValue(Effect.succeed(DEFAULT_MODEL_ROUTING));
    loadProviderConfig.mockReturnValue(Effect.succeed(DEFAULT_PROVIDER_CONFIG));
  });

  it("reports a status for each provider and exits 0 even when none are available", async () => {
    // The mocked NodeShellLayer finds none of claude/vibe/codex, so all will be
    // "unavailable". This validates the no-throw guarantee.
    const { code, outLines: lines } = await phaxCall(["agent", "probe"]);
    expect(code).toBe(0);
    const text = lines.join("\n");
    // All three providers must appear in output
    expect(text).toContain("claude-code");
    expect(text).toContain("mistral-vibe");
    expect(text).toContain("codex-cli");
  });
});

describe("phax agent SetupProviders", () => {
  const PROVIDER_CONFIG_PATH = "/home/user/.phax/providers.json";
  const MODEL_ROUTING_PATH = "/home/user/.phax/model-routing.json";

  beforeEach(async () => {
    vi.clearAllMocks();
  });

  it("dry-run prints plan and writes nothing", async () => {
    const { providerSetup } = vi.mocked(await import("../../../src/app/providerSetup.js"));
    vi.mocked(providerSetup).mockReturnValue(
      Effect.succeed({
        plan: {
          config: { providers: {} },
          enabled: ["mistral-vibe"],
          disabled: [],
          unchanged: ["claude-code", "codex-cli"],
          retiredRemoved: [],
          retiredReplaced: [],
          fieldsDropped: [],
          catalogAdded: [],
        },
        written: false,
        backupPath: undefined,
        routingScaffolded: false,
        providerConfigPath: PROVIDER_CONFIG_PATH,
        modelRoutingPath: MODEL_ROUTING_PATH,
      }),
    );

    const { code, outLines: lines } = await phaxCall(["agent", "setup", "providers"]);
    expect(code).toBe(0);
    const text = lines.join("\n");
    expect(text).toContain("Dry run");
    expect(text).toContain("mistral-vibe");
  });

  it("--write names the retired models it drops", async () => {
    const { providerSetup } = vi.mocked(await import("../../../src/app/providerSetup.js"));
    vi.mocked(providerSetup).mockReturnValue(
      Effect.succeed({
        plan: {
          config: { providers: {} },
          enabled: [],
          disabled: [],
          unchanged: ["claude-code", "mistral-vibe"],
          retiredRemoved: ["phax-mistral-medium-3.5-low", "phax-mistral-medium-3.5-max"],
          retiredReplaced: ["mistral-medium-3.5"],
          fieldsDropped: ["providers.mistral-vibe.modelEnvVar"],
          catalogAdded: [],
        },
        written: true,
        backupPath: undefined,
        routingScaffolded: false,
        providerConfigPath: PROVIDER_CONFIG_PATH,
        modelRoutingPath: MODEL_ROUTING_PATH,
      }),
    );

    const { code, outLines: lines } = await phaxCall(["agent", "setup", "providers", "--write"]);
    expect(code).toBe(0);
    const text = lines.join("\n");
    expect(text).toContain(
      "Dropped models phax no longer routes to (2): phax-mistral-medium-3.5-low, phax-mistral-medium-3.5-max",
    );
    expect(text).toContain("Listed in their place: mistral-medium-3.5");
    expect(text).toContain(
      "Dropped fields phax no longer reads (1): providers.mistral-vibe.modelEnvVar",
    );
  });

  it("a dry run says what it would list and drop", async () => {
    const { providerSetup } = vi.mocked(await import("../../../src/app/providerSetup.js"));
    vi.mocked(providerSetup).mockReturnValue(
      Effect.succeed({
        plan: {
          config: { providers: {} },
          enabled: [],
          disabled: [],
          unchanged: ["claude-code", "mistral-vibe"],
          retiredRemoved: ["phax-mistral-medium-3.5-off"],
          retiredReplaced: ["mistral-medium-3.5"],
          fieldsDropped: ["providers.mistral-vibe.modelEnvVar"],
          catalogAdded: [],
        },
        written: false,
        backupPath: undefined,
        routingScaffolded: false,
        providerConfigPath: PROVIDER_CONFIG_PATH,
        modelRoutingPath: MODEL_ROUTING_PATH,
      }),
    );

    const { code, outLines: lines } = await phaxCall(["agent", "setup", "providers"]);
    expect(code).toBe(0);
    const text = lines.join("\n");
    expect(text).toContain("Would list in their place: mistral-medium-3.5");
    expect(text).toContain(
      "Would drop fields phax no longer reads (1): providers.mistral-vibe.modelEnvVar",
    );
  });

  it("--json answers retiredReplaced and fieldsDropped", async () => {
    const { providerSetup } = vi.mocked(await import("../../../src/app/providerSetup.js"));
    vi.mocked(providerSetup).mockReturnValue(
      Effect.succeed({
        plan: {
          config: { providers: {} },
          enabled: [],
          disabled: [],
          unchanged: ["claude-code"],
          retiredRemoved: ["phax-mistral-medium-3.5-off"],
          retiredReplaced: ["mistral-medium-3.5"],
          fieldsDropped: ["providers.mistral-vibe.modelEnvVar"],
          catalogAdded: [],
        },
        written: false,
        backupPath: undefined,
        routingScaffolded: false,
        providerConfigPath: PROVIDER_CONFIG_PATH,
        modelRoutingPath: MODEL_ROUTING_PATH,
      }),
    );

    const { code, out } = await phaxCall(["agent", "setup", "providers", "--json"]);
    expect(code).toBe(0);
    const answer = JSON.parse(out) as Record<string, unknown>;
    expect(answer["retiredReplaced"]).toEqual(["mistral-medium-3.5"]);
    expect(answer["fieldsDropped"]).toEqual(["providers.mistral-vibe.modelEnvVar"]);
  });

  it("--write says which ids it added from phax's catalog, and --json answers catalogAdded", async () => {
    const { providerSetup } = vi.mocked(await import("../../../src/app/providerSetup.js"));
    vi.mocked(providerSetup).mockReturnValue(
      Effect.succeed({
        plan: {
          config: { providers: {} },
          enabled: [],
          disabled: [],
          unchanged: ["claude-code", "mistral-vibe", "codex-cli"],
          retiredRemoved: [],
          retiredReplaced: [],
          fieldsDropped: [],
          catalogAdded: ["claude-fable-5-2", "mistral-large-4-0"],
        },
        written: true,
        backupPath: undefined,
        routingScaffolded: false,
        providerConfigPath: PROVIDER_CONFIG_PATH,
        modelRoutingPath: MODEL_ROUTING_PATH,
      }),
    );

    const text = await phaxCall(["agent", "setup", "providers", "--write"]);
    expect(text.code).toBe(0);
    expect(text.outLines).toContain(
      "  added from phax's catalog: claude-fable-5-2, mistral-large-4-0",
    );

    const json = await phaxCall(["agent", "setup", "providers", "--write", "--json"]);
    expect(json.code).toBe(0);
    expect(JSON.parse(json.out)).toMatchObject({
      catalogAdded: ["claude-fable-5-2", "mistral-large-4-0"],
    });
  });

  it("a dry run says which ids it would add from phax's catalog", async () => {
    const { providerSetup } = vi.mocked(await import("../../../src/app/providerSetup.js"));
    vi.mocked(providerSetup).mockReturnValue(
      Effect.succeed({
        plan: {
          config: { providers: {} },
          enabled: [],
          disabled: [],
          unchanged: ["claude-code", "mistral-vibe", "codex-cli"],
          retiredRemoved: [],
          retiredReplaced: [],
          fieldsDropped: [],
          catalogAdded: ["claude-fable-5-2", "mistral-large-4-0"],
        },
        written: false,
        backupPath: undefined,
        routingScaffolded: false,
        providerConfigPath: PROVIDER_CONFIG_PATH,
        modelRoutingPath: MODEL_ROUTING_PATH,
      }),
    );

    const { code, outLines } = await phaxCall(["agent", "setup", "providers"]);
    expect(code).toBe(0);
    expect(outLines).toContain(
      "  would add from phax's catalog: claude-fable-5-2, mistral-large-4-0",
    );
  });

  it("prints no catalog line when setup added no id", async () => {
    const { providerSetup } = vi.mocked(await import("../../../src/app/providerSetup.js"));
    vi.mocked(providerSetup).mockReturnValue(
      Effect.succeed({
        plan: {
          config: { providers: {} },
          enabled: [],
          disabled: [],
          unchanged: ["claude-code"],
          retiredRemoved: [],
          retiredReplaced: [],
          fieldsDropped: [],
          catalogAdded: [],
        },
        written: true,
        backupPath: undefined,
        routingScaffolded: false,
        providerConfigPath: PROVIDER_CONFIG_PATH,
        modelRoutingPath: MODEL_ROUTING_PATH,
      }),
    );

    const { code, out } = await phaxCall(["agent", "setup", "providers", "--write"]);
    expect(code).toBe(0);
    expect(out).not.toContain("added from phax's catalog");
  });

  it("--write prints enabled providers and config path", async () => {
    const { providerSetup } = vi.mocked(await import("../../../src/app/providerSetup.js"));
    vi.mocked(providerSetup).mockReturnValue(
      Effect.succeed({
        plan: {
          config: { providers: {} },
          enabled: ["mistral-vibe"],
          disabled: [],
          unchanged: ["claude-code", "codex-cli"],
          retiredRemoved: [],
          retiredReplaced: [],
          fieldsDropped: [],
          catalogAdded: [],
        },
        written: true,
        backupPath: undefined,
        routingScaffolded: false,
        providerConfigPath: PROVIDER_CONFIG_PATH,
        modelRoutingPath: MODEL_ROUTING_PATH,
      }),
    );

    const { code, outLines: lines } = await phaxCall(["agent", "setup", "providers", "--write"]);
    expect(code).toBe(0);
    const text = lines.join("\n");
    expect(text).toContain("mistral-vibe");
    expect(text).toContain(PROVIDER_CONFIG_PATH);
  });

  it("--write with backup shows backup path", async () => {
    const backupPath = `${PROVIDER_CONFIG_PATH}.phax-backup-123`;
    const { providerSetup } = vi.mocked(await import("../../../src/app/providerSetup.js"));
    vi.mocked(providerSetup).mockReturnValue(
      Effect.succeed({
        plan: {
          config: { providers: {} },
          enabled: [],
          disabled: [],
          unchanged: ["claude-code"],
          retiredRemoved: [],
          retiredReplaced: [],
          fieldsDropped: [],
          catalogAdded: [],
        },
        written: true,
        backupPath,
        routingScaffolded: false,
        providerConfigPath: PROVIDER_CONFIG_PATH,
        modelRoutingPath: MODEL_ROUTING_PATH,
      }),
    );

    const { code, outLines: lines } = await phaxCall(["agent", "setup", "providers", "--write"]);
    expect(code).toBe(0);
    expect(lines.join("\n")).toContain("phax-backup-123");
  });
});

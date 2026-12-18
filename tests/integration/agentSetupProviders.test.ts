import { Effect, Result, Layer } from "effect";
import { describe, expect, it } from "vitest";
import type { UsableHome } from "../../src/app/phaxHome.js";
import { applyProviderSetup, planProviderSetup } from "../../src/app/providerSetup.js";
import { phaxHomeFile } from "../../src/domain/phaxHome.js";
import { DEFAULT_PROVIDER_CONFIG } from "../../src/domain/routing/defaults.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { decodeProviderConfig, type ProviderConfig } from "../../src/schemas/providerConfig.js";
import { testHome } from "../helpers/testHome.js";

// The phax home handed to the use case, on the fake file system, and its files.
const HOME = testHome("/phax-home");
const providersPath = (): string => phaxHomeFile(HOME, "providers.json");
const routingPath = (): string => phaxHomeFile(HOME, "model-routing.json");

/** What `agent setup providers` does: with `write` (--yes) it plans then applies; without, it
 *  plans only and writes nothing. */
function providerSetup(options: {
  readonly write: boolean;
  readonly prune: boolean;
  readonly withRouting: boolean;
  readonly home: UsableHome;
}) {
  return Effect.gen(function* () {
    const planned = yield* planProviderSetup(options);
    if (!options.write) {
      return { ...planned, written: false, backupPath: undefined, routingScaffolded: false };
    }
    return { ...planned, ...(yield* applyProviderSetup(planned)), written: true };
  });
}

function makeLayer(
  fakeFs: ReturnType<typeof makeFakeFileSystem>,
  fakeShell: ReturnType<typeof makeFakeShell>,
) {
  return Layer.mergeAll(fakeFs.layer, fakeShell.layer);
}

function setupProbes(
  shell: ReturnType<typeof makeFakeShell>["impl"],
  probes: Record<string, boolean>,
) {
  for (const [executable, available] of Object.entries(probes)) {
    shell.setResponse(`${executable} --version`, {
      exitCode: available ? 0 : 1,
      stdout: available ? `${executable} 1.0.0` : "",
      stderr: "",
    });
  }
}

/** Every catalog id of `config`, in config order. */
const idsOf = (config: ProviderConfig): string[] =>
  Object.values(config.providers).flatMap((entry) =>
    Object.values(entry.families ?? {}).flatMap((family) => family.models.map((m) => m.id)),
  );

/** The built-in catalog with the given providers' enabled flags. */
const withFlags = (flags: Record<string, boolean>): ProviderConfig => ({
  providers: Object.fromEntries(
    Object.entries(DEFAULT_PROVIDER_CONFIG.providers).map(([key, entry]) => [
      key,
      { ...entry, enabled: flags[key] ?? entry.enabled },
    ]),
  ),
});

/** The models `config` lists for `provider` in `family`, in order; none when it lists no such family. */
const modelsOf = (config: ProviderConfig, provider: string, family: string) =>
  config.providers[provider]?.families?.[family]?.models ?? [];

const BUILT_IN_CLAUDE = DEFAULT_PROVIDER_CONFIG.providers["claude-code"] ?? {
  enabled: true,
  executable: "claude",
};
const UP_TO_ULTRA = ["low", "medium", "high", "xhigh", "max", "ultra"] as const;
const UP_TO_MAX = ["low", "medium", "high", "xhigh", "max"] as const;

// A providers.json written before the 2026-12-01 refresh: no claude-fable-5-2, no mistral-large
// family, mistral-medium-3.5 active, the old Codex list; mistral-vibe on, claude-code off.
const PRE_REFRESH: ProviderConfig = {
  providers: {
    "claude-code": {
      ...BUILT_IN_CLAUDE,
      enabled: false,
      families: {
        ...BUILT_IN_CLAUDE.families,
        "claude-fable": {
          models: [
            { id: "claude-fable-5-1", efforts: ["low", "medium", "high"], status: "active" },
            { id: "claude-fable-5", efforts: ["low", "medium", "high"], status: "active" },
          ],
        },
      },
    },
    "mistral-vibe": {
      enabled: true,
      executable: "vibe",
      defaultAgent: "auto-approve",
      families: {
        "mistral-medium": {
          models: [{ id: "mistral-medium-3.5", efforts: ["off", "high"], status: "active" }],
        },
      },
    },
    "codex-cli": {
      enabled: false,
      executable: "codex",
      families: {
        "openai-gpt": {
          models: [
            { id: "gpt-6-sol", efforts: [...UP_TO_ULTRA], status: "active" },
            { id: "gpt-6-luna", efforts: [...UP_TO_MAX], status: "active" },
            { id: "gpt-6-astra", efforts: [...UP_TO_ULTRA], status: "active" },
            { id: "gpt-5.6-luna", efforts: [...UP_TO_MAX], status: "deprecated" },
            { id: "gpt-5.6-terra", efforts: [...UP_TO_ULTRA], status: "deprecated" },
            { id: "gpt-5.6-sol", efforts: [...UP_TO_ULTRA], status: "deprecated" },
            { id: "gpt-5.5", efforts: ["low", "medium", "high", "xhigh"], status: "active" },
          ],
        },
      },
    },
  },
};

describe("providerSetup integration", () => {
  it("dry-run reports plan but writes nothing", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    setupProbes(fakeShell.impl, { claude: true, vibe: true, codex: false });

    const result = await Effect.runPromise(
      Effect.result(
        providerSetup({ write: false, prune: false, withRouting: false, home: HOME }),
      ).pipe(Effect.provide(makeLayer(fakeFs, fakeShell))),
    );

    expect(Result.isSuccess(result)).toBe(true);
    const { plan, written, backupPath } = Result.getOrThrow(result);

    expect(plan.enabled).toContain("mistral-vibe");
    expect(written).toBe(false);
    expect(backupPath).toBeUndefined();
    expect(fakeFs.impl.getFile(providersPath())).toBeUndefined();
  });

  it("--write produces providers.json with expected enabled flags", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    setupProbes(fakeShell.impl, { claude: true, vibe: true, codex: false });

    const result = await Effect.runPromise(
      Effect.result(
        providerSetup({ write: true, prune: false, withRouting: false, home: HOME }),
      ).pipe(Effect.provide(makeLayer(fakeFs, fakeShell))),
    );

    expect(Result.isSuccess(result)).toBe(true);

    const rawFile = fakeFs.impl.getFile(providersPath());
    expect(rawFile).toBeDefined();
    const parsed = JSON.parse(rawFile!) as {
      providers: Record<string, { enabled: boolean }>;
    };
    expect(parsed.providers["claude-code"]!.enabled).toBe(true);
    expect(parsed.providers["mistral-vibe"]!.enabled).toBe(true);
    expect(parsed.providers["codex-cli"]!.enabled).toBe(false);
  });

  it("--write over a providers.json that disables codex-cli keeps it disabled while codex is installed", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    setupProbes(fakeShell.impl, { claude: true, vibe: false, codex: true });

    const existing: ProviderConfig = {
      providers: Object.fromEntries(
        Object.entries(DEFAULT_PROVIDER_CONFIG.providers).map(([key, entry]) => [
          key,
          key === "codex-cli" ? { ...entry, enabled: false } : entry,
        ]),
      ),
    };
    fakeFs.impl.setFile(providersPath(), JSON.stringify(existing, null, 2));

    const result = await Effect.runPromise(
      Effect.result(
        providerSetup({ write: true, prune: false, withRouting: false, home: HOME }),
      ).pipe(Effect.provide(makeLayer(fakeFs, fakeShell))),
    );

    expect(Result.isSuccess(result)).toBe(true);
    const { plan } = Result.getOrThrow(result);
    expect(plan.enabled).toEqual([]);
    expect(plan.disabled).toEqual([]);
    expect(plan.unchanged).toContain("codex-cli");

    const written: unknown = JSON.parse(fakeFs.impl.getFile(providersPath()) ?? "null");
    expect(written).toMatchObject({ providers: { "codex-cli": { enabled: false } } });
    expect(written).toEqual(existing);
  });

  it("--write over a providers.json listing a subset of models writes back exactly that subset, retired ids replaced", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    setupProbes(fakeShell.impl, { claude: true, vibe: true, codex: true });

    const opus = { id: "claude-opus-5-5", efforts: ["low", "high"], status: "active" } as const;
    const gpt = { id: "gpt-5.5", efforts: ["low", "medium"], status: "active" } as const;
    const existing: ProviderConfig = {
      providers: {
        "claude-code": {
          enabled: true,
          executable: "claude",
          families: { "claude-opus": { models: [opus] } },
        },
        "mistral-vibe": {
          enabled: true,
          executable: "vibe",
          defaultAgent: "auto-approve",
          families: {
            "mistral-medium": {
              models: [
                { id: "phax-mistral-medium-3.5-off", efforts: ["none"], status: "active" },
                { id: "phax-mistral-medium-3.5-high", efforts: ["high"], status: "active" },
              ],
            },
          },
        },
        "codex-cli": {
          enabled: false,
          executable: "codex",
          families: { "openai-gpt": { models: [gpt] } },
        },
      },
    };
    fakeFs.impl.setFile(providersPath(), JSON.stringify(existing, null, 2));

    const result = await Effect.runPromise(
      Effect.result(
        providerSetup({ write: true, prune: false, withRouting: false, home: HOME }),
      ).pipe(Effect.provide(makeLayer(fakeFs, fakeShell))),
    );

    expect(Result.isSuccess(result)).toBe(true);
    const { plan } = Result.getOrThrow(result);
    expect(plan.retiredRemoved).toEqual([
      "phax-mistral-medium-3.5-off",
      "phax-mistral-medium-3.5-high",
    ]);
    expect(plan.retiredReplaced).toEqual(["mistral-medium-3.5"]);

    // Every built-in entry is written with its built-in efforts and status (the successor of the
    // retired aliases included), and each provider keeps the file's enabled flag.
    const written: unknown = JSON.parse(fakeFs.impl.getFile(providersPath()) ?? "null");
    expect(written).toEqual(withFlags({ "claude-code": true, "mistral-vibe": true }));
  });

  it("--write over a pre-refresh providers.json adds the catalog's new entries, keeps both flags and names every added id", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    setupProbes(fakeShell.impl, { claude: true, vibe: true, codex: true });
    fakeFs.impl.setFile(providersPath(), JSON.stringify(PRE_REFRESH, null, 2));

    const result = await Effect.runPromise(
      Effect.result(
        providerSetup({ write: true, prune: false, withRouting: false, home: HOME }),
      ).pipe(Effect.provide(makeLayer(fakeFs, fakeShell))),
    );

    expect(Result.isSuccess(result)).toBe(true);
    const { plan } = Result.getOrThrow(result);
    expect(plan.enabled).toEqual([]);
    expect(plan.disabled).toEqual([]);

    const written = decodeProviderConfig(
      JSON.parse(fakeFs.impl.getFile(providersPath()) ?? "null"),
    );
    expect(Result.isSuccess(written)).toBe(true);
    const config = Result.getOrThrow(written);
    expect(config).toEqual(withFlags({ "claude-code": false, "mistral-vibe": true }));
    expect(modelsOf(config, "claude-code", "claude-fable").map((m) => m.id)).toEqual([
      "claude-fable-5-2",
      "claude-fable-5-1",
      "claude-fable-5",
    ]);
    expect(modelsOf(config, "mistral-vibe", "mistral-large").map((m) => m.id)).toEqual([
      "mistral-large-4-0",
    ]);
    expect(modelsOf(config, "mistral-vibe", "mistral-medium")).toEqual([
      { id: "mistral-medium-3.5", efforts: ["off", "high"], status: "deprecated" },
    ]);

    const preIds = new Set(idsOf(PRE_REFRESH));
    expect(plan.catalogAdded).toEqual(idsOf(config).filter((id) => !preIds.has(id)));
    expect(plan.catalogAdded.slice(0, 4)).toEqual([
      "claude-fable-5-2",
      "mistral-5-0-flash",
      "mistral-5-0-nano",
      "mistral-large-4-0",
    ]);
    expect(plan.catalogAdded).toContain("gpt-6.2-sol");

    // A second write changes nothing and adds no id.
    const again = await Effect.runPromise(
      providerSetup({ write: true, prune: false, withRouting: false, home: HOME }).pipe(
        Effect.provide(makeLayer(fakeFs, fakeShell)),
      ),
    );
    expect(again.plan.catalogAdded).toEqual([]);
    expect(again.plan.config).toEqual(config);
  });

  it("--prune disables an enabled provider whose probe is unavailable", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    setupProbes(fakeShell.impl, { claude: false, vibe: false, codex: false });

    const result = await Effect.runPromise(
      Effect.result(
        providerSetup({ write: true, prune: true, withRouting: false, home: HOME }),
      ).pipe(Effect.provide(makeLayer(fakeFs, fakeShell))),
    );

    expect(Result.isSuccess(result)).toBe(true);
    const { plan } = Result.getOrThrow(result);

    expect(plan.disabled).toContain("claude-code");

    const rawFile = fakeFs.impl.getFile(providersPath());
    expect(rawFile).toBeDefined();
    const parsed = JSON.parse(rawFile!) as {
      providers: Record<string, { enabled: boolean }>;
    };
    expect(parsed.providers["claude-code"]!.enabled).toBe(false);
  });

  it("--with-routing writes model-routing.json when absent", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    fakeShell.impl.setDefaultResponse({ exitCode: 0, stdout: "1.0", stderr: "" });

    const result = await Effect.runPromise(
      Effect.result(
        providerSetup({ write: true, prune: false, withRouting: true, home: HOME }),
      ).pipe(Effect.provide(makeLayer(fakeFs, fakeShell))),
    );

    expect(Result.isSuccess(result)).toBe(true);
    const { routingScaffolded } = Result.getOrThrow(result);
    expect(routingScaffolded).toBe(true);
    expect(fakeFs.impl.getFile(routingPath())).toBeDefined();
  });

  it("--with-routing does not overwrite an existing model-routing.json", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    fakeShell.impl.setDefaultResponse({ exitCode: 0, stdout: "1.0", stderr: "" });

    const existingRouting = JSON.stringify({ version: 1, custom: true });
    fakeFs.impl.setFile(routingPath(), existingRouting);

    const result = await Effect.runPromise(
      Effect.result(
        providerSetup({ write: true, prune: false, withRouting: true, home: HOME }),
      ).pipe(Effect.provide(makeLayer(fakeFs, fakeShell))),
    );

    expect(Result.isSuccess(result)).toBe(true);
    const { routingScaffolded } = Result.getOrThrow(result);
    expect(routingScaffolded).toBe(false);
    expect(fakeFs.impl.getFile(routingPath())).toBe(existingRouting);
  });

  it("planning with --with-routing scaffolds no model-routing.json and owes a write", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    fakeShell.impl.setDefaultResponse({ exitCode: 0, stdout: "1.0", stderr: "" });

    const planned = await Effect.runPromise(
      planProviderSetup({ prune: false, withRouting: true, home: HOME }).pipe(
        Effect.provide(makeLayer(fakeFs, fakeShell)),
      ),
    );

    expect(planned.wouldWrite).toBe(true);
    expect(planned.currentText).toBeNull();
    expect(planned.routingExists).toBe(false);
    expect(fakeFs.impl.getFile(providersPath())).toBeUndefined();
    expect(fakeFs.impl.getFile(routingPath())).toBeUndefined();
  });

  it("after a write, planning again owes nothing, unless a routing scaffold is owed", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    setupProbes(fakeShell.impl, { claude: true, vibe: true, codex: false });
    const layer = makeLayer(fakeFs, fakeShell);

    await Effect.runPromise(
      providerSetup({ write: true, prune: false, withRouting: false, home: HOME }).pipe(
        Effect.provide(layer),
      ),
    );
    const plan = (withRouting: boolean) =>
      Effect.runPromise(
        planProviderSetup({ prune: false, withRouting, home: HOME }).pipe(Effect.provide(layer)),
      );

    const again = await plan(false);
    expect(again.currentText).toBe(again.plannedText);
    expect(again.wouldWrite).toBe(false);
    expect((await plan(true)).wouldWrite).toBe(true);
  });

  it("backup is written when overwriting an existing providers.json", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();
    fakeShell.impl.setDefaultResponse({ exitCode: 0, stdout: "1.0", stderr: "" });

    const existingContent = JSON.stringify(DEFAULT_PROVIDER_CONFIG, null, 2);
    fakeFs.impl.setFile(providersPath(), existingContent);

    const result = await Effect.runPromise(
      Effect.result(
        providerSetup({ write: true, prune: false, withRouting: false, home: HOME }),
      ).pipe(Effect.provide(makeLayer(fakeFs, fakeShell))),
    );

    expect(Result.isSuccess(result)).toBe(true);
    const { backupPath } = Result.getOrThrow(result);
    expect(backupPath).toBeDefined();
    expect(backupPath!.startsWith(`${providersPath()}.phax-backup-`)).toBe(true);
    expect(fakeFs.impl.getFile(backupPath!)).toBe(existingContent);
  });
});

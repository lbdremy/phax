import { Effect, Result } from "effect";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCodexAgent } from "../../../src/infra/providers/codexCli.js";
import { makeFakeProviderCli, type FakeProviderCli } from "../../helpers/fakeProviderCli.js";
import type { AgentRunOptions } from "../../../src/ports/backend.js";
import type { SecurityPolicy } from "../../../src/domain/security/types.js";

/**
 * Acceptance tests for the Codex adapter (spec catalog-refresh): codex starts
 * at exactly the routed effort, an effort the entry does not list (or codex has
 * no counterpart for) is refused before codex starts, and Codex's refusal of a
 * model the account does not serve becomes a phax refusal naming the served
 * models read from ~/.codex/models_cache.json.
 */

const SESSION = "019a2f6e-0000-4000-8000-0000000000cc";

const SOL_EFFORTS = ["low", "medium", "high", "xhigh", "max", "ultra"] as const;
const LUNA_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

const unsafePolicy: SecurityPolicy = {
  mode: "unsafe",
  filesystem: { allowRead: [], allowWrite: [] },
  network: { profile: "open" },
  mcp: { mode: "provider-default", allow: [] },
  agentCommands: [],
  failClosed: false,
};

const UNSERVED_STDERR =
  "ERROR: The 'gpt-6-sol' model is not supported when using Codex with a ChatGPT account.";

const SENTINEL_TOKEN = "sk-phax-sentinel-token-do-not-leak";

const MODELS_CACHE = {
  models: [
    { slug: "gpt-6-luna", visibility: "list" },
    { slug: "gpt-5.6-terra", visibility: "list" },
    { slug: "gpt-5.6-luna", visibility: "list" },
    { slug: "gpt-reserve", visibility: "hide" },
  ],
};

describe("codex routed effort and refusals (acceptance)", () => {
  let root: string;
  let home: string;
  let cli: FakeProviderCli;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "phax-codex-routed-")));
    cli = makeFakeProviderCli(join(root, "cli"));
    home = cli.env["HOME"] ?? "";
    vi.stubEnv("PHAX_FAKE_CLI_LOG", cli.env["PHAX_FAKE_CLI_LOG"] ?? "");
    vi.stubEnv("PHAX_FAKE_CLI_SCRIPT", cli.env["PHAX_FAKE_CLI_SCRIPT"] ?? "");
    vi.stubEnv("HOME", home);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  const entry = () =>
    ({
      enabled: true,
      executable: cli.codexPath,
      families: {
        "openai-gpt": {
          models: [
            { id: "gpt-6-sol", efforts: SOL_EFFORTS, status: "active" },
            { id: "gpt-6-luna", efforts: LUNA_EFFORTS, status: "active" },
          ],
        },
      },
    }) as const;

  const options = (model: string, effort: string): AgentRunOptions => ({
    provider: "codex-cli",
    model,
    effort,
    cwd: root,
    security: unsafePolicy,
  });

  /** The failure's message; the test fails on this assertion when the run succeeds. */
  const failureMessage = async (model: string, effort: string): Promise<string> => {
    const outcome = await Effect.runPromise(
      Effect.result(runCodexAgent("ask", options(model, effort), entry())),
    );
    expect(Result.isFailure(outcome)).toBe(true);
    const error: unknown = Result.isFailure(outcome) ? outcome.failure : undefined;
    return typeof error === "object" && error !== null && "message" in error
      ? String(error.message)
      : String(error);
  };

  const effortArgs = (index: number): readonly string[] =>
    (cli.invocations()[index]?.argv ?? []).filter((arg) =>
      arg.startsWith("model_reasoning_effort="),
    );

  const codexDir = (): string => {
    const dir = join(home, ".codex");
    mkdirSync(dir, { recursive: true });
    return dir;
  };

  const writeAuthSentinel = (): void => {
    writeFileSync(
      join(codexDir(), "auth.json"),
      JSON.stringify({ OPENAI_API_KEY: SENTINEL_TOKEN, tokens: { access_token: SENTINEL_TOKEN } }),
    );
  };

  describe("ac-codex-effort-across: the routed effort is passed to codex unchanged", () => {
    for (const effort of ["xhigh", "max", "ultra"] as const) {
      it.fails(`starts gpt-6-sol with model_reasoning_effort="${effort}"`, async () => {
        cli.setScript({ sessionId: SESSION, finalText: "done" });
        await Effect.runPromise(runCodexAgent("ask", options("gpt-6-sol", effort), entry()));
        expect(cli.invocations()).toHaveLength(1);
        expect(effortArgs(0)).toEqual([`model_reasoning_effort="${effort}"`]);
      });
    }
  });

  describe("ac-codex-effort-refuse: an effort the entry does not list is refused before codex starts", () => {
    const cases = [
      { model: "gpt-6-luna", effort: "off", listed: LUNA_EFFORTS },
      { model: "gpt-6-luna", effort: "ultra", listed: LUNA_EFFORTS },
      { model: "gpt-6-luna", effort: "ultracode", listed: LUNA_EFFORTS },
      { model: "gpt-6-sol", effort: "none", listed: SOL_EFFORTS },
    ] as const;
    for (const { model, effort, listed } of cases) {
      it.fails(`refuses ${model} at ${effort} without starting codex`, async () => {
        cli.setScript({ sessionId: SESSION, finalText: "done" });
        const message = await failureMessage(model, effort);
        expect(cli.invocations()).toEqual([]);
        expect(message).toContain(model);
        expect(message).toContain(`"${effort}"`);
        expect(message).toContain(listed.join(", "));
      });
    }
  });

  describe("ac-codex-unserved: Codex's unserved-model refusal names the served models", () => {
    it.fails("names the visible served slugs from the model cache and nothing from auth.json", async () => {
      cli.setScript({ sessionId: SESSION, finalText: "", exitCode: 1, stderr: UNSERVED_STDERR });
      writeFileSync(join(codexDir(), "models_cache.json"), JSON.stringify(MODELS_CACHE));
      writeAuthSentinel();

      const message = await failureMessage("gpt-6-sol", "high");
      expect(message).toContain("codex refused gpt-6-sol: your Codex account does not serve it");
      expect(message).toContain("served: gpt-6-luna, gpt-5.6-terra, gpt-5.6-luna");
      expect(message).not.toContain("gpt-reserve");
      expect(message).not.toContain(SENTINEL_TOKEN);
    });
  });

  describe("ac-codex-unserved-no-cache: without a readable model cache the refusal says so", () => {
    it.fails("says the served models could not be read when the cache is absent", async () => {
      cli.setScript({ sessionId: SESSION, finalText: "", exitCode: 1, stderr: UNSERVED_STDERR });
      writeAuthSentinel();

      const message = await failureMessage("gpt-6-sol", "high");
      expect(message).toContain("codex refused gpt-6-sol: your Codex account does not serve it");
      expect(message).toContain("could not be read");
      expect(message).toContain(join(home, ".codex", "models_cache.json"));
      expect(message).not.toContain(SENTINEL_TOKEN);
    });

    it.fails("says the served models could not be read when the cache is not JSON", async () => {
      cli.setScript({ sessionId: SESSION, finalText: "", exitCode: 1, stderr: UNSERVED_STDERR });
      writeFileSync(join(codexDir(), "models_cache.json"), "{ not json");
      writeAuthSentinel();

      const message = await failureMessage("gpt-6-sol", "high");
      expect(message).toContain("codex refused gpt-6-sol: your Codex account does not serve it");
      expect(message).toContain("could not be read");
      expect(message).toContain(join(home, ".codex", "models_cache.json"));
      expect(message).not.toContain(SENTINEL_TOKEN);
    });
  });
});

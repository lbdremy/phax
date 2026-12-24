import { Effect, Result } from "effect";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildCodexArgs,
  buildCodexCompletionArgs,
  codexConfinementRefusal,
  runCodexAgent,
  runCodexCompletion,
} from "../../../src/infra/providers/codexCli.js";
import type { CodexMcpServer } from "../../../src/domain/session/codexMcp.js";
import { makeFakeProviderCli, type FakeProviderCli } from "../../helpers/fakeProviderCli.js";
import {
  AgentInvocationError,
  AgentSessionFailedError,
  SecurityEnforcementError,
} from "../../../src/domain/errors.js";
import type { AgentRunOptions, CompletionOptions } from "../../../src/ports/backend.js";
import type { McpMode, SecurityPolicy } from "../../../src/domain/security/types.js";
import { readCodexOutcome } from "../../../src/domain/session/outcome.js";

const baseEntry = {
  enabled: true,
  executable: "codex",
  families: {
    "openai-gpt": {
      models: [{ id: "gpt-5.5", efforts: ["low", "medium", "high", "xhigh"], status: "active" }],
    },
  },
} as const;

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const sampleLines = readFileSync(join(fixtureDir, "codex-exec-sample.jsonl"), "utf8")
  .split("\n")
  .filter((l) => l.trim().length > 0);

const unsafePolicy: SecurityPolicy = {
  mode: "unsafe",
  filesystem: { allowRead: [], allowWrite: [] },
  network: { profile: "open" },
  mcp: { mode: "provider-default", allow: [] },
  agentCommands: [],
  failClosed: false,
};

const securePolicy: SecurityPolicy = {
  mode: "secure",
  filesystem: {
    allowRead: ["/tmp/work", "/home/me/.phax"],
    allowWrite: ["/tmp/work", "/home/me/.phax"],
  },
  network: { profile: "provider-only" },
  mcp: { mode: "disabled", allow: [] },
  agentCommands: [],
  failClosed: true,
};

const baseOptions = (security: SecurityPolicy, effort = "medium"): AgentRunOptions => ({
  provider: "codex-cli",
  model: "gpt-5.5",
  effort,
  cwd: "/tmp/work",
  security,
});

describe("buildCodexArgs — unsafe mode", () => {
  it("emits the host-unrestricted danger-full-access vector", () => {
    const args = buildCodexArgs(baseOptions(unsafePolicy));
    expect(args).toEqual([
      "exec",
      "-C",
      "/tmp/work",
      "--json",
      "--skip-git-repo-check",
      "--dangerously-bypass-approvals-and-sandbox",
      "-m",
      "gpt-5.5",
      "-c",
      'model_reasoning_effort="medium"',
    ]);
  });

  it("emits `codex exec resume <id>` for resume invocations (no -C) preserving the unsafe vector", () => {
    const args = buildCodexArgs(baseOptions(unsafePolicy), "session-abc-123");
    expect(args.slice(0, 3)).toEqual(["exec", "resume", "session-abc-123"]);
    expect(args).not.toContain("-C");
    expect(args).toContain("--json");
    expect(args).toContain("--dangerously-bypass-approvals-and-sandbox");
    expect(args).toContain('model_reasoning_effort="medium"');
  });

  it("passes the routed effort to codex unchanged, on exec, resume and completion", () => {
    for (const effort of ["low", "medium", "high", "xhigh", "max", "ultra"]) {
      const expected = `model_reasoning_effort="${effort}"`;
      const exec = buildCodexArgs(baseOptions(unsafePolicy, effort));
      const resume = buildCodexArgs(baseOptions(unsafePolicy, effort), "session-abc-123");
      const completion = buildCodexCompletionArgs(completionOptions(effort));
      for (const args of [exec, resume, completion]) {
        expect(args.filter((arg) => arg.startsWith("model_reasoning_effort="))).toEqual([expected]);
      }
    }
  });
});

describe("buildCodexArgs — secure mode", () => {
  it('drops danger-full-access in favor of sandbox_mode="workspace-write"', () => {
    const args = buildCodexArgs(baseOptions(securePolicy));
    expect(args).not.toContain("--dangerously-bypass-approvals-and-sandbox");
    // The `-s/--sandbox` flag is rejected by `codex exec resume`; use the
    // config-override form which both `exec` and `exec resume` accept.
    expect(args).not.toContain("--sandbox");
    expect(args).toContain(`sandbox_mode="workspace-write"`);
  });

  it('sets approval_policy="never" so sandbox denials do not silently escape', () => {
    // `codex exec` has no -a/--ask-for-approval flag (verified live in runbook
    // 04b against 0.136.0); the config-key form is the exec-compatible analog.
    const args = buildCodexArgs(baseOptions(securePolicy));
    expect(args).not.toContain("-a");
    expect(args).toContain(`approval_policy="never"`);
  });

  it("sets writable_roots from security.filesystem.allowWrite as a JSON array", () => {
    const args = buildCodexArgs(baseOptions(securePolicy));
    const rootsEntry = args.find((a) => a.startsWith("sandbox_workspace_write.writable_roots="));
    expect(rootsEntry).toBeDefined();
    const json = rootsEntry!.slice("sandbox_workspace_write.writable_roots=".length);
    expect(JSON.parse(json)).toEqual(["/tmp/work", "/home/me/.phax"]);
  });

  it("disables sandbox network when the network profile is provider-only", () => {
    const args = buildCodexArgs(baseOptions(securePolicy));
    expect(args).toContain("sandbox_workspace_write.network_access=false");
  });

  it("enables sandbox network when the network profile is not provider-only", () => {
    const policy: SecurityPolicy = {
      ...securePolicy,
      network: { profile: "dev-allowlist" },
    };
    const args = buildCodexArgs(baseOptions(policy));
    expect(args).toContain("sandbox_workspace_write.network_access=true");
  });

  it("preserves the model and reasoning-effort config", () => {
    const args = buildCodexArgs(baseOptions(securePolicy, "high"));
    expect(args).toContain("-m");
    expect(args[args.indexOf("-m") + 1]).toBe("gpt-5.5");
    expect(args).toContain('model_reasoning_effort="high"');
  });

  it("emits `codex exec resume <id>` for resume invocations while keeping the secure vector", () => {
    const args = buildCodexArgs(baseOptions(securePolicy), "session-xyz");
    expect(args.slice(0, 3)).toEqual(["exec", "resume", "session-xyz"]);
    expect(args).not.toContain("-C");
    expect(args).not.toContain("--dangerously-bypass-approvals-and-sandbox");
    // `codex exec resume` rejects `--sandbox`; the sandbox must be set via the
    // config-override form or the resume exits with code 2.
    expect(args).not.toContain("--sandbox");
    expect(args).toContain(`sandbox_mode="workspace-write"`);
    expect(args).toContain("sandbox_workspace_write.network_access=false");
  });

  it("isolated mode follows the secure branch for type totality (CLI gates it earlier)", () => {
    const args = buildCodexArgs(baseOptions({ ...securePolicy, mode: "isolated" }));
    expect(args).not.toContain("--dangerously-bypass-approvals-and-sandbox");
    expect(args).toContain(`sandbox_mode="workspace-write"`);
  });
});

describe("buildCodexArgs — MCP", () => {
  const NX: CodexMcpServer = {
    name: "nx",
    command: "npx",
    args: ["-y", "nx-mcp"],
    env: { NX_DAEMON: "false" },
  };
  const NX_VALUE = 'mcp_servers.nx={command="npx",args=["-y","nx-mcp"],env={"NX_DAEMON"="false"}}';
  const under = (policy: SecurityPolicy, mode: McpMode): AgentRunOptions => ({
    ...baseOptions({
      ...policy,
      mcp: { mode, allow: mode === "allowlist" ? ["/mcp/nx.json"] : [] },
    }),
    mcpServers: [NX],
  });
  /** Every way phax builds a codex session's argv for `options`: exec, exec resume, read-only. */
  const everyArgv = (options: AgentRunOptions): readonly string[][] => [
    buildCodexArgs(options),
    buildCodexArgs(options, "session-xyz"),
    buildCodexArgs({ ...options, readOnly: true }),
    buildCodexArgs({ ...options, readOnly: true }, "session-xyz"),
  ];

  it.each(["disabled", "local-only"] as const)(
    "tells every session under %s --ignore-user-config and no MCP server, secure or unsafe",
    (mode) => {
      for (const policy of [securePolicy, unsafePolicy]) {
        for (const args of everyArgv(under(policy, mode))) {
          expect(args).toContain("--ignore-user-config");
          expect(args.filter((arg) => arg.includes("mcp_servers"))).toEqual([]);
        }
      }
    },
  );

  it("tells every session under allowlist --ignore-user-config then exactly the allowlisted servers", () => {
    for (const policy of [securePolicy, unsafePolicy]) {
      for (const args of everyArgv(under(policy, "allowlist"))) {
        const at = args.indexOf("--ignore-user-config");
        expect(at).toBeGreaterThan(0);
        expect(args.slice(at, at + 3)).toEqual(["--ignore-user-config", "-c", NX_VALUE]);
        expect(args.filter((arg) => arg.includes("mcp_servers"))).toEqual([NX_VALUE]);
      }
    }
  });

  it("tells a session under allowlist with no server given --ignore-user-config alone", () => {
    const { mcpServers: _none, ...options } = under(securePolicy, "allowlist");
    for (const args of everyArgv(options)) {
      expect(args).toContain("--ignore-user-config");
      expect(args.filter((arg) => arg.includes("mcp_servers"))).toEqual([]);
    }
  });

  it("tells a session under provider-default nothing about MCP: Codex loads the user's config", () => {
    for (const policy of [securePolicy, unsafePolicy]) {
      for (const args of everyArgv(under(policy, "provider-default"))) {
        expect(args).not.toContain("--ignore-user-config");
        expect(args.filter((arg) => arg.includes("mcp_servers"))).toEqual([]);
      }
    }
  });

  it("never tells a session mcp_servers={}", () => {
    for (const mode of ["disabled", "local-only", "allowlist", "provider-default"] as const) {
      for (const policy of [securePolicy, unsafePolicy]) {
        for (const args of everyArgv(under(policy, mode))) {
          expect(args.some((arg) => arg.startsWith("mcp_servers="))).toBe(false);
        }
      }
    }
  });

  it("refuses a server whose name Codex cannot key, before any process starts", () => {
    const options = { ...under(securePolicy, "allowlist"), mcpServers: [{ ...NX, name: "n.x" }] };
    expect(() => buildCodexArgs(options)).toThrow(SecurityEnforcementError);
    expect(codexConfinementRefusal(options)).toMatch(
      /^MCP server name "n\.x" is not a TOML bare key/,
    );
  });

  it("seals a completion: it ignores the user config, whatever the session policy", () => {
    expect(buildCodexCompletionArgs(completionOptions())).toContain("--ignore-user-config");
  });
});

describe("buildCodexArgs — secure mode fail-closed", () => {
  it("throws SecurityEnforcementError when secure policy has no writable paths", () => {
    const impossiblePolicy: SecurityPolicy = {
      ...securePolicy,
      filesystem: { allowRead: [], allowWrite: [] },
    };
    try {
      buildCodexArgs(baseOptions(impossiblePolicy));
      throw new Error("expected buildCodexArgs to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(SecurityEnforcementError);
      const e = err as SecurityEnforcementError;
      expect(e.provider).toBe("codex-cli");
      expect(e.mode).toBe("secure");
      expect(e.message).toMatch(/danger-full-access/i);
    }
  });
});

const exited0 = { kind: "exited", code: 0 } as const;

describe("readCodexOutcome on the captured codex --json sample", () => {
  it("answers with the thread id and the agent message", () => {
    expect(readCodexOutcome({ lines: sampleLines, stderr: "", end: exited0 })).toEqual({
      kind: "answer",
      provider: "codex-cli",
      text: "ok",
      structured: null,
      sessionId: "019e8fb5-be1b-7040-b45a-150db63ddff2",
    });
  });

  it("answers with the last agent message when several are emitted", () => {
    const lines = [
      JSON.stringify({ type: "thread.started", thread_id: "tid-1" }),
      JSON.stringify({
        type: "item.completed",
        item: { id: "item_0", type: "agent_message", text: "first" },
      }),
      JSON.stringify({
        type: "item.completed",
        item: { id: "item_1", type: "agent_message", text: "last" },
      }),
      JSON.stringify({ type: "turn.completed" }),
    ];
    const outcome = readCodexOutcome({ lines, stderr: "", end: exited0 });
    expect(outcome.kind === "answer" ? outcome.text : outcome).toBe("last");
  });

  it("fails a completed turn whose only completed item is not an agent message", () => {
    const lines = [
      JSON.stringify({ type: "thread.started", thread_id: "tid-x" }),
      JSON.stringify({
        type: "item.completed",
        item: { id: "i", type: "reasoning", text: "should-be-ignored" },
      }),
      JSON.stringify({ type: "turn.completed" }),
    ];
    const outcome = readCodexOutcome({ lines, stderr: "", end: exited0 });
    expect(outcome.kind === "failure" ? outcome.failure.kind : outcome).toBe("provider-error");
  });
});

const completionOptions = (effort = "medium"): CompletionOptions => ({
  provider: "codex-cli",
  model: "gpt-5.5",
  effort,
  cwd: "/tmp/phax-extract-abc123",
});

describe("buildCodexCompletionArgs — sealed completion", () => {
  it('sets sandbox_mode="read-only" (no filesystem writes allowed)', () => {
    const args = buildCodexCompletionArgs(completionOptions());
    expect(args).toContain(`sandbox_mode="read-only"`);
  });

  it('sets approval_policy="never"', () => {
    const args = buildCodexCompletionArgs(completionOptions());
    expect(args).toContain(`approval_policy="never"`);
  });

  it("seals network via read-only mode without an inert workspace-write override", () => {
    // read-only denies subprocess network outright; the
    // `sandbox_workspace_write.*` table only applies in workspace-write mode, so
    // emitting `network_access=false` here would be a misleading no-op.
    const args = buildCodexCompletionArgs(completionOptions());
    expect(args).toContain(`sandbox_mode="read-only"`);
    expect(args.some((a) => a.startsWith("sandbox_workspace_write.network_access"))).toBe(false);
  });

  it("does not emit --dangerously-bypass-approvals-and-sandbox", () => {
    const args = buildCodexCompletionArgs(completionOptions());
    expect(args).not.toContain("--dangerously-bypass-approvals-and-sandbox");
  });

  it("does not emit writable_roots", () => {
    const args = buildCodexCompletionArgs(completionOptions());
    expect(args.some((a) => a.startsWith("sandbox_workspace_write.writable_roots="))).toBe(false);
  });

  it("uses exec -C <cwd> (not resume)", () => {
    const args = buildCodexCompletionArgs(completionOptions());
    expect(args.slice(0, 3)).toEqual(["exec", "-C", "/tmp/phax-extract-abc123"]);
  });

  it("includes --json and --skip-git-repo-check", () => {
    const args = buildCodexCompletionArgs(completionOptions());
    expect(args).toContain("--json");
    expect(args).toContain("--skip-git-repo-check");
  });

  it("runs the routed model", () => {
    const args = buildCodexCompletionArgs(completionOptions());
    expect(args).toContain("-m");
    expect(args[args.indexOf("-m") + 1]).toBe("gpt-5.5");
  });

  it("maps effort to model_reasoning_effort", () => {
    const args = buildCodexCompletionArgs(completionOptions("high"));
    expect(args).toContain(`model_reasoning_effort="high"`);
  });
});

describe("the answer schema flag", () => {
  const schemaPath = "/tmp/phax-answer-schema-abc/answer.schema.json";

  it("sits after --json on exec", () => {
    const args = buildCodexArgs(baseOptions(unsafePolicy), undefined, schemaPath);
    expect(args.slice(0, 6)).toEqual([
      "exec",
      "-C",
      "/tmp/work",
      "--json",
      "--output-schema",
      schemaPath,
    ]);
  });

  it("sits after --json on exec resume", () => {
    const args = buildCodexArgs(baseOptions(unsafePolicy), "thread-1", schemaPath);
    expect(args.slice(0, 5)).toEqual(["exec", "resume", "thread-1", "--json", "--output-schema"]);
    expect(args[5]).toBe(schemaPath);
  });

  it("sits after --json on a completion", () => {
    const args = buildCodexCompletionArgs(completionOptions(), schemaPath);
    expect(args.slice(3, 6)).toEqual(["--json", "--output-schema", schemaPath]);
  });

  it("is absent without a schema", () => {
    expect(buildCodexArgs(baseOptions(unsafePolicy))).not.toContain("--output-schema");
    expect(buildCodexArgs(baseOptions(unsafePolicy), "thread-1")).not.toContain("--output-schema");
    expect(buildCodexCompletionArgs(completionOptions())).not.toContain("--output-schema");
  });
});

describe("the answer schema file", () => {
  let root: string;
  let cli: FakeProviderCli;
  const SESSION = "019a2f6e-0000-4000-8000-0000000000bb";
  const schema = { type: "object", properties: { answer: { type: "string" } } };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "phax-codex-schema-")));
    cli = makeFakeProviderCli(join(root, "cli"));
    vi.stubEnv("PHAX_FAKE_CLI_LOG", cli.env["PHAX_FAKE_CLI_LOG"] ?? "");
    vi.stubEnv("PHAX_FAKE_CLI_SCRIPT", cli.env["PHAX_FAKE_CLI_SCRIPT"] ?? "");
    vi.stubEnv("HOME", cli.env["HOME"] ?? "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  const entry = () => ({ ...baseEntry, executable: cli.codexPath });
  const options = (): AgentRunOptions => ({
    ...baseOptions(unsafePolicy),
    cwd: root,
    answerSchema: { call: "decide-verdicts", schema },
  });
  const schemaPathOf = (index: number): string => {
    const argv = cli.invocations()[index]?.argv ?? [];
    return argv[argv.indexOf("--output-schema") + 1] ?? "";
  };

  it("holds the schema while codex runs and is gone after a success", async () => {
    cli.setScript({ sessionId: SESSION, finalText: "{}" });
    await Effect.runPromise(runCodexAgent("ask", options(), entry()));

    const path = schemaPathOf(0);
    expect(basename(path)).toBe("answer.schema.json");
    expect(basename(dirname(path))).toMatch(/^phax-answer-schema-/);
    expect(JSON.parse(cli.invocations()[0]?.outputSchema ?? "null")).toEqual(schema);
    expect(existsSync(dirname(path))).toBe(false);
  });

  it("spawns the routed model, not the first model providers.json lists", async () => {
    cli.setScripts([
      { sessionId: SESSION, finalText: "{}" },
      { sessionId: SESSION, finalText: "{}" },
    ]);
    const listsAnother = {
      ...entry(),
      families: {
        "openai-gpt": {
          models: [
            { id: "gpt-6-sol", efforts: ["medium"], status: "active" },
            { id: "gpt-6-luna", efforts: ["medium"], status: "active" },
          ],
        },
      },
    } as const;
    await Effect.runPromise(
      runCodexAgent("ask", { ...options(), model: "gpt-6-luna" }, listsAnother),
    );
    await Effect.runPromise(
      runCodexCompletion(
        "ask",
        { provider: "codex-cli", model: "gpt-6-luna", effort: "medium", cwd: root },
        listsAnother,
      ),
    );
    for (const index of [0, 1]) {
      const argv = cli.invocations()[index]?.argv ?? [];
      expect(argv[argv.indexOf("-m") + 1]).toBe("gpt-6-luna");
    }
  });

  it("is gone after a resume, a completion and a session that failed", async () => {
    cli.setScripts([
      { sessionId: SESSION, finalText: "{}" },
      { sessionId: SESSION, finalText: "{}" },
      { sessionId: SESSION, finalText: "", exitCode: 1, stderr: "boom" },
    ]);
    await Effect.runPromise(runCodexAgent("ask", options(), entry(), SESSION));
    await Effect.runPromise(
      runCodexCompletion(
        "ask",
        {
          provider: "codex-cli",
          model: "gpt-5.5",
          effort: "medium",
          cwd: root,
          answerSchema: { call: "plan-extraction", schema },
        },
        entry(),
      ),
    );
    const failed = await Effect.runPromise(Effect.result(runCodexAgent("ask", options(), entry())));
    expect(Result.isFailure(failed)).toBe(true);

    const invocations = cli.invocations();
    expect(invocations[0]?.argv.slice(0, 3)).toEqual(["exec", "resume", SESSION]);
    for (const [index, invocation] of invocations.entries()) {
      expect(JSON.parse(invocation.outputSchema ?? "null")).toEqual(schema);
      expect(existsSync(dirname(schemaPathOf(index)))).toBe(false);
    }
  });

  it("is never written for a call without an answerSchema", async () => {
    cli.setScript({ sessionId: SESSION, finalText: "{}" });
    await Effect.runPromise(
      runCodexAgent("ask", { ...options(), answerSchema: undefined }, entry()),
    );
    expect(cli.invocations()[0]?.argv).not.toContain("--output-schema");
    expect(cli.invocations()[0]?.outputSchema).toBeUndefined();
  });
});

describe("the network watchdog", () => {
  let root: string;
  let cli: FakeProviderCli;
  const SESSION = "019a2f6e-0000-4000-8000-0000000000cc";
  const LAST = "Reconnecting... waiting for network (Connection failed: dns error)";
  const networkErrors = (n: number): unknown[] =>
    Array.from({ length: n }, (_, i) => ({
      type: "error",
      message: i < 5 ? `Reconnecting... ${i + 1}/5 (stream disconnected before completion)` : LAST,
    }));
  const hangingStream = {
    sessionId: SESSION,
    finalText: "",
    stream: [
      { type: "thread.started", thread_id: SESSION },
      { type: "turn.started" },
      ...networkErrors(8),
    ],
    keepAlive: true,
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "phax-codex-watchdog-")));
    cli = makeFakeProviderCli(join(root, "cli"));
    vi.stubEnv("PHAX_FAKE_CLI_LOG", cli.env["PHAX_FAKE_CLI_LOG"] ?? "");
    vi.stubEnv("PHAX_FAKE_CLI_SCRIPT", cli.env["PHAX_FAKE_CLI_SCRIPT"] ?? "");
    vi.stubEnv("HOME", cli.env["HOME"] ?? "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  const entry = () => ({ ...baseEntry, executable: cli.codexPath });
  const expectNetworkFailure = (failed: Result.Result<unknown, unknown>): void => {
    expect(Result.isFailure(failed)).toBe(true);
    const error = Result.isFailure(failed) ? failed.failure : undefined;
    expect(error).toBeInstanceOf(AgentSessionFailedError);
    expect(error instanceof AgentSessionFailedError ? error.failure : error).toEqual({
      provider: "codex-cli",
      kind: "network",
      message: LAST,
      sessionId: SESSION,
      resetAt: null,
    });
  };

  it("ends an agent run that only reconnects as a network failure", async () => {
    cli.setScript(hangingStream);
    const phaseFolderPath = join(root, "phase");
    const outputJsonlPath = join(phaseFolderPath, "session.jsonl");
    const failed = await Effect.runPromise(
      Effect.result(
        runCodexAgent(
          "ask",
          { ...baseOptions(unsafePolicy), cwd: root, phaseFolderPath, outputJsonlPath },
          entry(),
        ),
      ),
    );
    expectNetworkFailure(failed);
    expect(readFileSync(join(phaseFolderPath, "agent-error.log"), "utf8")).toContain(
      "failure: network",
    );
    expect(readFileSync(outputJsonlPath, "utf8")).toContain(LAST);
  });

  it("ends a completion that only reconnects as a network failure", async () => {
    cli.setScript(hangingStream);
    const failed = await Effect.runPromise(
      Effect.result(runCodexCompletion("ask", { ...completionOptions(), cwd: root }, entry())),
    );
    expectNetworkFailure(failed);
  });

  it("kills a codex that ignores SIGTERM when phax exits, and drops that hook once it closes", async () => {
    cli.setScript({ ...hangingStream, ignoreSigterm: true });
    const before = new Set(process.listeners("exit"));
    const added = (): NodeJS.ExitListener[] =>
      process.listeners("exit").filter((listener) => !before.has(listener));
    const failed = await Effect.runPromise(
      Effect.result(runCodexCompletion("ask", { ...completionOptions(), cwd: root }, entry())),
    );
    expectNetworkFailure(failed);
    // The run paused on a network failure and phax is about to exit: the hook
    // is what ends a child still alive after SIGTERM.
    expect(added()).toHaveLength(1);
    for (const listener of added()) listener(0);
    // Killed by the hook, well before the 5 s grace timer: its close drops the hook.
    await vi.waitFor(() => expect(added()).toHaveLength(0), { timeout: 3_000 });
  });

  it("answers a session that reconnects fewer than 8 times and then completes", async () => {
    cli.setScript({
      sessionId: SESSION,
      finalText: "",
      stream: [
        { type: "thread.started", thread_id: SESSION },
        { type: "turn.started" },
        ...networkErrors(7),
        { type: "item.completed", item: { id: "item_0", type: "agent_message", text: "done" } },
        { type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } },
      ],
    });
    const answer = await Effect.runPromise(
      runCodexAgent("ask", { ...baseOptions(unsafePolicy), cwd: root }, entry()),
    );
    expect(answer.finalText).toBe("done");
    const completion = await Effect.runPromise(
      runCodexCompletion("ask", { ...completionOptions(), cwd: root }, entry()),
    );
    expect(completion.finalText).toBe("done");
  });
});

describe("readCodexOutcome on a turn.failed exiting 0", () => {
  it("fails with the turn's own message", () => {
    const lines = [
      JSON.stringify({ type: "thread.started", thread_id: "tid-err" }),
      JSON.stringify({ type: "error", message: "boom" }),
      JSON.stringify({ type: "turn.failed", error: { message: "boom" } }),
    ];
    expect(readCodexOutcome({ lines, stderr: "", end: exited0 })).toEqual({
      kind: "failure",
      failure: {
        provider: "codex-cli",
        kind: "provider-error",
        message: "boom",
        sessionId: "tid-err",
        resetAt: null,
      },
    });
  });
});

describe("the routed effort on a resume and a completion", () => {
  let root: string;
  let cli: FakeProviderCli;
  const SESSION = "019a2f6e-0000-4000-8000-0000000000dd";

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "phax-codex-effort-")));
    cli = makeFakeProviderCli(join(root, "cli"));
    vi.stubEnv("PHAX_FAKE_CLI_LOG", cli.env["PHAX_FAKE_CLI_LOG"] ?? "");
    vi.stubEnv("PHAX_FAKE_CLI_SCRIPT", cli.env["PHAX_FAKE_CLI_SCRIPT"] ?? "");
    vi.stubEnv("HOME", cli.env["HOME"] ?? "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  const entry = () => ({ ...baseEntry, executable: cli.codexPath });
  const effortArgs = (index: number): readonly string[] =>
    (cli.invocations()[index]?.argv ?? []).filter((arg) =>
      arg.startsWith("model_reasoning_effort="),
    );
  const invocationMessage = (outcome: Result.Result<unknown, unknown>): string => {
    const error = Result.isFailure(outcome) ? outcome.failure : undefined;
    expect(error).toBeInstanceOf(AgentInvocationError);
    return error instanceof AgentInvocationError ? error.message : "";
  };

  it("starts a resume and a completion at the routed xhigh", async () => {
    cli.setScripts([
      { sessionId: SESSION, finalText: "done" },
      { sessionId: SESSION, finalText: "done" },
    ]);
    await Effect.runPromise(
      runCodexAgent("ask", { ...baseOptions(unsafePolicy, "xhigh"), cwd: root }, entry(), SESSION),
    );
    await Effect.runPromise(
      runCodexCompletion("ask", { ...completionOptions("xhigh"), cwd: root }, entry()),
    );
    expect(cli.invocations()[0]?.argv.slice(0, 3)).toEqual(["exec", "resume", SESSION]);
    expect(effortArgs(0)).toEqual([`model_reasoning_effort="xhigh"`]);
    expect(effortArgs(1)).toEqual([`model_reasoning_effort="xhigh"`]);
  });

  it("refuses a resume and a completion at an unlisted effort before codex starts", async () => {
    cli.setScript({ sessionId: SESSION, finalText: "done" });
    const resumed = await Effect.runPromise(
      Effect.result(
        runCodexAgent("ask", { ...baseOptions(unsafePolicy, "max"), cwd: root }, entry(), SESSION),
      ),
    );
    const completed = await Effect.runPromise(
      Effect.result(runCodexCompletion("ask", { ...completionOptions("off"), cwd: root }, entry())),
    );
    expect(cli.invocations()).toEqual([]);
    expect(invocationMessage(resumed)).toBe(
      [
        "codex refused `gpt-5.5`, because it has no effort `max`",
        "  it takes low, medium, high, xhigh",
        "help: give it one of the efforts it takes",
      ].join("\n"),
    );
    expect(invocationMessage(completed)).toBe(
      [
        "codex refused `gpt-5.5`, because it has no effort `off`",
        "  it takes low, medium, high, xhigh",
        "help: give it one of the efforts it takes",
      ].join("\n"),
    );
  });

  it("refuses a model the entry does not list before codex starts", async () => {
    cli.setScript({ sessionId: SESSION, finalText: "done" });
    const outcome = await Effect.runPromise(
      Effect.result(
        runCodexAgent(
          "ask",
          { ...baseOptions(unsafePolicy), model: "gpt-unknown", cwd: root },
          entry(),
        ),
      ),
    );
    expect(cli.invocations()).toEqual([]);
    expect(invocationMessage(outcome)).toContain("gpt-unknown");
  });
});

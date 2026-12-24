import { Effect, Result } from "effect";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildVibeArgs,
  runVibeAgent,
  runVibeCompletion,
} from "../../../src/infra/providers/mistralVibe.js";
import { renderAgentInvocationError } from "../../../src/cli/commands/runLayers.js";
import {
  AgentInvocationError,
  AgentSessionFailedError,
  SecurityEnforcementError,
} from "../../../src/domain/errors.js";
import type { AgentRunOptions } from "../../../src/ports/backend.js";
import { answerJsonSchema } from "../../../src/schemas/answerSchemas.js";
import type { SecurityPolicy } from "../../../src/domain/security/types.js";
import {
  findVibeResultEvent,
  findVibeStreamHead,
  parseVibeVersion,
} from "../../../src/schemas/vibeOutput.js";
import { removeTempDir } from "../../helpers/tempGit.js";
import {
  VIBE3_EXPORT_LONG,
  VIBE3_EXPORT_SHORT,
  VIBE3_PONG_STREAM,
  VIBE3_RESUME_STREAM,
  VIBE3_SESSION_ID,
  vibe3Assistant,
  vibe3Callback,
  vibe3Effect,
  vibe3ExportText,
  vibe3StreamText,
  vibe3Text,
  vibe3User,
  writeFakeVibe,
} from "../../helpers/vibe3Fixtures.js";

const baseEntry = {
  executable: "vibe",
  defaultAgent: "auto-approve",
};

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

const baseOptions = (security: SecurityPolicy, cwd = "/tmp/work"): AgentRunOptions => ({
  provider: "mistral-vibe",
  model: "mistral-medium-3.5",
  effort: "high",
  cwd,
  security,
});

describe("buildVibeArgs — unsafe mode", () => {
  it("emits the host-trusted vector with --trust and unscoped workdir", () => {
    const args = buildVibeArgs(baseEntry, "print ok", baseOptions(unsafePolicy));
    expect(args).toEqual([
      "-p",
      "print ok",
      "--agent",
      "auto-approve",
      "--model",
      "mistral-medium-3.5",
      "--thinking",
      "high",
      "--output",
      "streaming",
      "--trust",
      "--workdir",
      "/tmp/work",
    ]);
  });

  it("passes the --model/--thinking pair on a new session and no --target", () => {
    const args = buildVibeArgs(baseEntry, "print ok", baseOptions(unsafePolicy));
    expect(args).not.toContain("--target");
    expect(args[args.indexOf("--model") + 1]).toBe("mistral-medium-3.5");
    expect(args[args.indexOf("--thinking") + 1]).toBe("high");
  });

  it("appends --resume when a session id is provided, and neither --model nor --thinking", () => {
    const args = buildVibeArgs(baseEntry, "do thing", baseOptions(unsafePolicy), "sess-abc-123");
    const resumeIdx = args.indexOf("--resume");
    expect(resumeIdx).toBeGreaterThan(0);
    expect(args[resumeIdx + 1]).toBe("sess-abc-123");
    expect(args).not.toContain("--model");
    expect(args).not.toContain("--thinking");
  });

  it("defaults --agent to auto-approve when entry has no defaultAgent", () => {
    const args = buildVibeArgs({ executable: "vibe" }, "p", baseOptions(unsafePolicy));
    const agentIdx = args.indexOf("--agent");
    expect(agentIdx).toBeGreaterThan(0);
    expect(args[agentIdx + 1]).toBe("auto-approve");
  });

  it.each([
    ["/runs/r1/phase-01/output.jsonl", "/runs/r1/phase-01/output.vibe-export"],
    ["/runs/r1/phase-01/fix-attempt-01.jsonl", "/runs/r1/phase-01/fix-attempt-01.vibe-export"],
  ])("sends --output-dir the export directory of the transcript %s", (transcript, exportDir) => {
    const args = buildVibeArgs(baseEntry, "p", {
      ...baseOptions(unsafePolicy),
      outputJsonlPath: transcript,
    });
    expect(args[args.indexOf("--output-dir") + 1]).toBe(exportDir);
  });
});

describe("buildVibeArgs — secure mode", () => {
  it("drops blanket --trust", () => {
    const args = buildVibeArgs(baseEntry, "p", baseOptions(securePolicy));
    expect(args).not.toContain("--trust");
  });

  it("does not pass --target", () => {
    const args = buildVibeArgs(baseEntry, "p", baseOptions(securePolicy));
    expect(args).not.toContain("--target");
  });

  it("scopes --workdir to the cwd (worktree)", () => {
    const args = buildVibeArgs(baseEntry, "p", baseOptions(securePolicy));
    const idx = args.indexOf("--workdir");
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(args[idx + 1]).toBe("/tmp/work");
  });

  it("emits --add-dir for writable paths outside cwd (e.g. ~/.phax)", () => {
    const args = buildVibeArgs(baseEntry, "p", baseOptions(securePolicy));
    const addDirs: string[] = [];
    for (let i = 0; i < args.length - 1; i += 1) {
      if (args[i] === "--add-dir") {
        const v = args[i + 1];
        if (v !== undefined) addDirs.push(v);
      }
    }
    expect(addDirs).toEqual(["/home/me/.phax"]);
  });

  it("runs the accept-edits agent whatever the provider entry's defaultAgent says", () => {
    const entry = { ...baseEntry, defaultAgent: "auto-approve" };
    const args = buildVibeArgs(entry, "p", baseOptions(securePolicy));
    expect(args[args.indexOf("--agent") + 1]).toBe("accept-edits");
    expect(args).not.toContain("auto-approve");
    expect(args).not.toContain("--auto-approve");
  });

  it("keeps the argv order: prompt, agent, model and thinking (new session only), output, output dir, workdir, add-dirs", () => {
    const args = buildVibeArgs(baseEntry, "p", {
      ...baseOptions(securePolicy),
      outputJsonlPath: "/runs/r1/phase-01/output.jsonl",
    });
    expect(args).toEqual([
      "-p",
      "p",
      "--agent",
      "accept-edits",
      "--model",
      "mistral-medium-3.5",
      "--thinking",
      "high",
      "--output",
      "streaming",
      "--output-dir",
      "/runs/r1/phase-01/output.vibe-export",
      "--workdir",
      "/tmp/work",
      "--add-dir",
      "/home/me/.phax",
    ]);
  });

  it("keeps the argv order of a resume: no model and thinking, --resume last", () => {
    const args = buildVibeArgs(
      baseEntry,
      "p",
      { ...baseOptions(securePolicy), outputJsonlPath: "/runs/r1/phase-01/output.jsonl" },
      "sess-xyz",
    );
    expect(args).toEqual([
      "-p",
      "p",
      "--agent",
      "accept-edits",
      "--output",
      "streaming",
      "--output-dir",
      "/runs/r1/phase-01/output.vibe-export",
      "--workdir",
      "/tmp/work",
      "--add-dir",
      "/home/me/.phax",
      "--resume",
      "sess-xyz",
    ]);
  });

  it("isolated mode follows the secure branch for type totality (CLI gates it earlier)", () => {
    const args = buildVibeArgs(baseEntry, "p", baseOptions({ ...securePolicy, mode: "isolated" }));
    expect(args).not.toContain("--trust");
    expect(args).toContain("--workdir");
  });
});

describe("buildVibeArgs — secure mode fail-closed", () => {
  it("throws SecurityEnforcementError when secure policy has no writable paths", () => {
    const impossiblePolicy: SecurityPolicy = {
      ...securePolicy,
      filesystem: { allowRead: [], allowWrite: [] },
    };
    try {
      buildVibeArgs(baseEntry, "p", baseOptions(impossiblePolicy));
      throw new Error("expected buildVibeArgs to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(SecurityEnforcementError);
      const e = err as SecurityEnforcementError;
      expect(e.provider).toBe("mistral-vibe");
      expect(e.mode).toBe("secure");
      expect(e.message).toMatch(/writable path/);
    }
  });
});

describe("buildVibeArgs — a structured call", () => {
  const answerSchema = {
    call: "code-review",
    schema: answerJsonSchema("code-review-answer"),
  } as const;
  const promptWithSchema = `Answer with this schema:\n${JSON.stringify(answerSchema.schema)}`;

  it("holds no schema option and leaves the argv as it was, on a new session and a resume", () => {
    const options = { ...baseOptions(unsafePolicy), readOnly: true };
    for (const resume of [undefined, "sess-abc-123"]) {
      const withSchema = buildVibeArgs(
        baseEntry,
        promptWithSchema,
        { ...options, answerSchema },
        resume,
      );
      const without = buildVibeArgs(baseEntry, promptWithSchema, options, resume);
      expect(withSchema).toEqual(without);
      expect(withSchema.filter((arg) => /schema/i.test(arg) && arg !== promptWithSchema)).toEqual(
        [],
      );
      expect(withSchema).toContain(promptWithSchema);
    }
  });
});

const entryOf = (executable: string) => ({ executable });

const linesOf = (text: string): string[] => text.split("\n").filter((l) => l.trim().length > 0);

describe("findVibeResultEvent (Vibe 3 stream)", () => {
  it("is the assistant's text past the effect and callback entries around it", () => {
    expect(findVibeResultEvent(linesOf(vibe3StreamText(VIBE3_PONG_STREAM)))).toEqual({
      finalText: "PONG",
    });
  });

  it("joins the text blocks of the last assistant message in order with no separator", () => {
    const lines = linesOf(vibe3StreamText(VIBE3_RESUME_STREAM));
    expect(findVibeResultEvent(lines)).toEqual({ finalText: "DONE" });
  });

  it("skips blocks that are not text", () => {
    const entry = vibe3Assistant([
      { type: "thinking", text: "hmm" },
      vibe3Text("A"),
      { type: "tool_use", name: "bash" },
      { type: "text", text: 5 },
      vibe3Text("B"),
    ]);
    expect(findVibeResultEvent(linesOf(vibe3StreamText([entry])))).toEqual({ finalText: "AB" });
  });

  it("takes the last assistant message holding a text block, not a later one without", () => {
    const lines = linesOf(
      vibe3StreamText([
        vibe3Assistant([vibe3Text("the answer")], 10),
        vibe3Assistant([{ type: "tool_use", name: "bash" }], 20),
        vibe3Callback(30),
      ]),
    );
    expect(findVibeResultEvent(lines)).toEqual({ finalText: "the answer" });
  });

  it("ignores user messages and non-message entries", () => {
    const lines = linesOf(vibe3StreamText([vibe3User("hi", 1), vibe3Effect(2), vibe3Callback(3)]));
    expect(findVibeResultEvent(lines)).toBeUndefined();
  });

  it("skips lines that are blank or not JSON, and entries of an unknown shape", () => {
    const answer = linesOf(vibe3StreamText([vibe3Assistant([vibe3Text("ok")], 5)]));
    const lines = ["", "not json", '{"type":"message"}', '["x"]', ...answer, "  "];
    expect(findVibeResultEvent(lines)).toEqual({ finalText: "ok" });
  });

  it("is undefined for an empty stream", () => {
    expect(findVibeResultEvent([])).toBeUndefined();
  });

  it("returns an answer or none for arbitrary mutations of a stream, never a crash", () => {
    const valid = linesOf(vibe3StreamText(VIBE3_PONG_STREAM));
    let seed = 0x2f6e2b1;
    const next = (): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      return seed;
    };
    const junk = ["null", "1", '"x"', "[]", "{}", '{"type":"message","content":3}', "\u0000", "{"];
    for (let round = 0; round < 300; round += 1) {
      const lines = valid.map((line) => {
        const cut = next() % (line.length + 1);
        switch (next() % 4) {
          case 0:
            return line.slice(0, cut);
          case 1:
            return line.slice(0, cut) + junk[next() % junk.length]! + line.slice(cut);
          case 2:
            return junk[next() % junk.length]!;
          default:
            return line;
        }
      });
      const found = findVibeResultEvent(lines);
      expect(found === undefined || typeof found.finalText === "string").toBe(true);
      const head = findVibeStreamHead(lines);
      expect(head === undefined || typeof head.sessionId === "string").toBe(true);
    }
  });
});

describe("findVibeStreamHead", () => {
  it("is the session id and creation time of the first entry that decodes", () => {
    const lines = ["garbage", ...linesOf(vibe3StreamText(VIBE3_PONG_STREAM))];
    expect(findVibeStreamHead(lines)).toEqual({
      sessionId: VIBE3_SESSION_ID,
      createdAt: 1793116135001,
    });
  });

  it("is undefined when no entry carries a session id and a creation time", () => {
    expect(findVibeStreamHead(['{"type":"message","role":"assistant"}', "x"])).toBeUndefined();
    expect(findVibeStreamHead([])).toBeUndefined();
  });
});

describe("parseVibeVersion", () => {
  it.each([
    ["vibe 3.0.3", { major: 3, minor: 0, patch: 3 }],
    ["vibe 3.0.3\n", { major: 3, minor: 0, patch: 3 }],
    ["mistral-vibe 2.13.0", { major: 2, minor: 13, patch: 0 }],
    ["3.10.12", { major: 3, minor: 10, patch: 12 }],
    ["vibe 3.1.0-rc.1", { major: 3, minor: 1, patch: 0 }],
  ])("reads %j", (text, expected) => {
    expect(parseVibeVersion(text)).toEqual(expected);
  });

  it.each(["", "vibe", "vibe 3.0", "command not found"])("reports %j as unparseable", (text) => {
    expect(parseVibeVersion(text)).toBeUndefined();
  });
});

// An export as Vibe 3.0.3 writes it for a turn that failed early.
const failedExportText = (outcome: string, error: { message: string; code: string | null }) =>
  JSON.stringify({
    ...VIBE3_EXPORT_SHORT,
    session_id: null,
    usage: null,
    cost_usd: null,
    config: null,
    outcome,
    exit_code: 2,
    error,
  });

describe("runVibeAgent against a fake vibe", () => {
  let root: string;
  let phaseFolder: string;
  let transcript: string;
  let n = 0;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "phax-vibe-adapter-"));
    phaseFolder = join(root, "phase-01");
    mkdirSync(phaseFolder, { recursive: true });
    transcript = join(phaseFolder, "output.jsonl");
  });

  afterEach(() => removeTempDir(root));

  // The short export as a new session at baseOptions' model and level writes it:
  // the fake lays `--model` and `--thinking` over the template's config.
  const resolvedShort = {
    ...VIBE3_EXPORT_SHORT,
    config: {
      active_model: "mistral-medium-3.5",
      models: { "mistral-medium-3.5": { alias: "mistral-medium-3.5", thinking: "high" } },
    },
  };

  const fakeIn = (options: Parameters<typeof writeFakeVibe>[1]) => {
    n += 1;
    return writeFakeVibe(join(root, `bin-${n}`), options);
  };
  const optionsFor = (outputJsonlPath: string = transcript): AgentRunOptions => ({
    ...baseOptions(unsafePolicy, root),
    outputJsonlPath,
    phaseFolderPath: phaseFolder,
  });
  const run = (
    executable: string,
    options: AgentRunOptions = optionsFor(),
    resumeSessionId?: string,
    session: Parameters<typeof runVibeAgent>[3] = { acceptEditsOverride: null, vibeConfig: null },
  ) =>
    Effect.runPromise(
      Effect.result(
        runVibeAgent("print ok", options, entryOf(executable), session, resumeSessionId),
      ),
    );
  const failureOf = async (
    executable: string,
    options: AgentRunOptions = optionsFor(),
  ): Promise<AgentInvocationError> => {
    const result = await run(executable, options);
    if (Result.isSuccess(result)) throw new Error("expected the turn to fail");
    expect(result.failure).toBeInstanceOf(AgentInvocationError);
    return result.failure as AgentInvocationError;
  };
  const sessionFailureOf = async (
    executable: string,
    options: AgentRunOptions = optionsFor(),
  ): Promise<AgentSessionFailedError> => {
    const result = await run(executable, options);
    if (Result.isSuccess(result)) throw new Error("expected the turn to fail");
    expect(result.failure).toBeInstanceOf(AgentSessionFailedError);
    return result.failure as AgentSessionFailedError;
  };

  it("answers with the stream's PONG and the export's session id, and keeps both beside each other", async () => {
    const fake = fakeIn({ exportText: vibe3ExportText(VIBE3_EXPORT_SHORT) });

    const result = await run(fake.executable);

    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isFailure(result)) return;
    expect(result.success).toMatchObject({
      finalText: "PONG",
      sessionId: VIBE3_SESSION_ID,
      outputPath: transcript,
    });
    expect(readFileSync(transcript, "utf8")).toBe(vibe3StreamText(VIBE3_PONG_STREAM));
    expect(readFileSync(join(phaseFolder, "output.vibe-export", "export.json"), "utf8")).toBe(
      vibe3ExportText(resolvedShort),
    );
    expect(readFileSync(join(phaseFolder, "claude-session-id.txt"), "utf8")).toBe(VIBE3_SESSION_ID);
  });

  it("confines a secure turn through argv and environment, leaving VIBE_HOME's config untouched", async () => {
    const vibeHome = join(root, "vibe-home");
    mkdirSync(vibeHome, { recursive: true });
    const config = join(vibeHome, "config.toml");
    writeFileSync(config, 'bypass_tool_permissions = true\n[tools.bash]\nallowlist = ["rm"]\n');
    const sha = () => createHash("sha256").update(readFileSync(config)).digest("hex");
    const before = sha();
    vi.stubEnv("VIBE_HOME", vibeHome);
    const fake = fakeIn({ exportText: vibe3ExportText(VIBE3_EXPORT_SHORT) });
    const options: AgentRunOptions = {
      ...optionsFor(),
      security: {
        ...securePolicy,
        filesystem: { allowRead: [root], allowWrite: [root, join(root, "phax-home")] },
      },
      agentCommands: ["pnpm test:integration"],
    };

    try {
      const result = await run(fake.executable, options);
      expect(Result.isSuccess(result)).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }

    const turn = fake.invocations().find((line) => line.startsWith("-p ")) ?? "";
    expect(turn).toContain("--agent accept-edits");
    expect(turn).not.toContain("auto-approve");
    expect(turn).not.toContain("--trust");
    expect(turn).toContain(`--workdir ${root} --add-dir ${join(root, "phax-home")}`);
    const env = fake.turnEnv();
    expect(env["VIBE_OUTSIDE_WORKDIR"]).toBe("deny");
    expect(env["VIBE_BYPASS_TOOL_PERMISSIONS"]).toBe("false");
    expect(JSON.parse(env["VIBE_TOOLS"] ?? "null")).toMatchObject({
      bash: { permission: "ask", allowlist: ["pnpm test:integration"] },
    });
    expect(env["VIBE_ACTIVE_MODEL"]).toBeUndefined();
    expect(turn).toContain("--model mistral-medium-3.5 --thinking high");
    expect(sha()).toBe(before);
  });

  it.each([
    { commands: [] as string[], bash: false },
    { commands: ["pnpm test:integration"], bash: true },
  ])(
    "runs a read-only turn with only reading tools ($commands commands)",
    async ({ commands, bash }) => {
      const fake = fakeIn({ exportText: vibe3ExportText(VIBE3_EXPORT_SHORT) });

      const result = await run(fake.executable, {
        ...optionsFor(),
        readOnly: true,
        agentCommands: commands,
      });

      expect(Result.isSuccess(result)).toBe(true);
      const turn = fake.invocations().find((line) => line.startsWith("-p ")) ?? "";
      expect(turn).toContain("--agent accept-edits --enabled-tools read_file --enabled-tools grep");
      expect(turn.includes("--enabled-tools bash")).toBe(bash);
      expect(turn).not.toContain("--trust");
      expect(turn).not.toContain("auto-approve");
      const env = fake.turnEnv();
      expect(env["VIBE_OUTSIDE_WORKDIR"]).toBe("deny");
      expect(env["VIBE_BYPASS_TOOL_PERMISSIONS"]).toBe("false");
      expect(JSON.parse(env["VIBE_TOOLS"] ?? "{}").bash.allowlist).toEqual(commands);
    },
  );

  describe("the confinement checked around a turn", () => {
    const secureOptions = (allowWrite: readonly string[] = [root]): AgentRunOptions => ({
      ...optionsFor(),
      security: { ...securePolicy, filesystem: { allowRead: [root], allowWrite } },
      agentCommands: ["git status"],
    });
    const readOnlyOptions = (): AgentRunOptions => ({ ...optionsFor(), readOnly: true });
    const securityRefusalOf = async (
      executable: string,
      options: AgentRunOptions,
      override: string | null = null,
    ) => {
      const result = await run(executable, options, undefined, {
        acceptEditsOverride: override,
        vibeConfig: null,
      });
      if (Result.isSuccess(result)) throw new Error("expected the turn to be refused");
      expect(result.failure).toBeInstanceOf(SecurityEnforcementError);
      return result.failure as SecurityEnforcementError;
    };
    /** A user accept-edits profile under `<root>/<folder>`, as Vibe's home would hold it. */
    const withAcceptEditsProfile = (folder = "vibe-home") => {
      const vibeHome = join(root, folder);
      mkdirSync(join(vibeHome, "agents"), { recursive: true });
      const profile = join(vibeHome, "agents", "accept-edits.toml");
      writeFileSync(profile, "bypass_tool_permissions = true\n");
      return { vibeHome, profile };
    };

    afterEach(() => vi.unstubAllEnvs());

    it.each([
      ["a secure", () => secureOptions()],
      ["a read-only", () => readOnlyOptions()],
    ])(
      "refuses %s session before spawning when a user accept-edits profile sits at the override path handed in",
      async (_kind, options) => {
        const { profile } = withAcceptEditsProfile();
        const fake = fakeIn({ exportText: vibe3ExportText(VIBE3_EXPORT_SHORT) });

        const error = await securityRefusalOf(fake.executable, options(), profile);

        expect(error.message).toContain(profile);
        expect(error.message).toContain("Rename it");
        expect(fake.turns()).toBe(0);
      },
    );

    it("checks only the override path handed in, never the process environment's VIBE_HOME", async () => {
      const { vibeHome } = withAcceptEditsProfile("process-vibe-home");
      vi.stubEnv("VIBE_HOME", vibeHome);
      const fake = fakeIn({ exportText: vibe3ExportText(VIBE3_EXPORT_SHORT) });

      const result = await run(fake.executable, secureOptions(), undefined, {
        acceptEditsOverride: join(root, "elsewhere", "agents", "accept-edits.toml"),
        vibeConfig: null,
      });

      expect(Result.isSuccess(result)).toBe(true);
      expect(fake.turns()).toBe(1);
    });

    it("runs an unsafe session whatever the user's accept-edits profile says", async () => {
      const { profile } = withAcceptEditsProfile();
      const fake = fakeIn({ exportText: vibe3ExportText(VIBE3_EXPORT_SHORT) });

      const result = await run(fake.executable, optionsFor(), undefined, {
        acceptEditsOverride: profile,
        vibeConfig: null,
      });

      expect(Result.isSuccess(result)).toBe(true);
    });

    it.each([".vibe", ".agents"])(
      "refuses a secure session whose extra writable root holds %s, naming it",
      async (dir) => {
        const extra = join(root, "extra");
        mkdirSync(join(extra, dir), { recursive: true });
        const fake = fakeIn({ exportText: vibe3ExportText(VIBE3_EXPORT_SHORT) });

        const error = await securityRefusalOf(fake.executable, secureOptions([root, extra]));

        expect(error.message).toContain(join(extra, dir));
        expect(error.message).toContain("--add-dir");
        expect(fake.turns()).toBe(0);
      },
    );

    it("runs a read-only session in the worktree alone, with no --add-dir", async () => {
      const extra = join(root, "extra");
      mkdirSync(join(extra, ".vibe"), { recursive: true });
      const fake = fakeIn({ exportText: vibe3ExportText(VIBE3_EXPORT_SHORT) });

      const result = await run(fake.executable, {
        ...readOnlyOptions(),
        security: { ...securePolicy, filesystem: { allowRead: [root], allowWrite: [root, extra] } },
      });

      expect(Result.isSuccess(result)).toBe(true);
      expect(fake.invocations().find((line) => line.startsWith("-p "))).not.toContain("--add-dir");
    });

    it.each([
      ["bypass_tool_permissions", { bypass_tool_permissions: true }],
      ["outside_workdir", { outside_workdir: "ask" }],
      ["tools.bash.allowlist", { tools: { bash: { permission: "ask", allowlist: ["rm"] } } }],
      ["enable_mcp", { enable_mcp: true }],
    ])(
      "refuses a secure turn that ran with another %s, writing agent-error.log",
      async (field, configOverride) => {
        const fake = fakeIn({ exportText: vibe3ExportText(VIBE3_EXPORT_SHORT), configOverride });

        const error = await failureOf(fake.executable, secureOptions());

        expect(error.message).toContain(`${field} is `);
        expect(error.message).toContain("its result is refused");
        expect(readFileSync(join(phaseFolder, "agent-error.log"), "utf8")).toContain(field);
        expect(existsSync(join(phaseFolder, "claude-session-id.txt"))).toBe(false);
      },
    );

    it("refuses a read-only turn that ran with more tools than phax enabled", async () => {
      const fake = fakeIn({
        exportText: vibe3ExportText(VIBE3_EXPORT_SHORT),
        configOverride: { enabled_tools: ["read_file", "grep", "write_file"] },
      });

      const error = await failureOf(fake.executable, readOnlyOptions());

      expect(error.message).toContain("enabled_tools is ");
    });

    it("refuses a failed secure turn whose export config differs, before reading its failure", async () => {
      const fake = fakeIn({
        exitCode: 2,
        exportText: failedExportText("infrastructure_failure", {
          message: "All connection attempts failed",
          code: "backend_error",
        }),
        configOverride: { bypass_tool_permissions: true },
      });

      const error = await failureOf(fake.executable, secureOptions());

      expect(error.message).toContain("bypass_tool_permissions is ");
      expect(error.message).toContain("its result is refused");
      expect(readFileSync(join(phaseFolder, "agent-error.log"), "utf8")).not.toMatch(/^failure:/);
    });

    it("accepts a confined resumed turn whose export reports the model and level of its first turn (ac-model-match)", async () => {
      const fake = fakeIn({ exportText: vibe3ExportText(VIBE3_EXPORT_SHORT) });
      const first = await run(fake.executable, secureOptions());
      expect(Result.isSuccess(first)).toBe(true);

      const resumed = await run(
        fake.executable,
        { ...secureOptions(), outputJsonlPath: join(phaseFolder, "fix-attempt-01.jsonl") },
        VIBE3_SESSION_ID,
      );

      expect(Result.isSuccess(resumed)).toBe(true);
      if (Result.isFailure(resumed)) return;
      expect(resumed.success).toMatchObject({ finalText: "PONG", sessionId: VIBE3_SESSION_ID });
      const [, resumeTurn] = fake.invocations().filter((line) => line.startsWith("-p "));
      expect(resumeTurn).toContain(`--resume ${VIBE3_SESSION_ID}`);
      expect(resumeTurn).not.toContain("--model");
      expect(resumeTurn).not.toContain("--thinking");
    });

    it.each([
      ["a secure", () => secureOptions()],
      ["a read-only", () => readOnlyOptions()],
    ])("drops an inherited VIBE_ACTIVE_MODEL from %s agent turn", async (_kind, options) => {
      vi.stubEnv("VIBE_ACTIVE_MODEL", "inherited-model");
      const fake = fakeIn({ exportText: vibe3ExportText(VIBE3_EXPORT_SHORT) });

      const result = await run(fake.executable, options());

      expect(Result.isSuccess(result)).toBe(true);
      expect(fake.turnEnv()["VIBE_ACTIVE_MODEL"]).toBeUndefined();
      expect(fake.traces()[0]?.env["VIBE_ACTIVE_MODEL"]).toBeUndefined();
    });
  });

  describe("runVibeCompletion", () => {
    const complete = (executable: string) =>
      Effect.runPromise(
        Effect.result(
          runVibeCompletion(
            "say PONG",
            { provider: "mistral-vibe", model: "mistral-medium-3.5", effort: "high", cwd: root },
            entryOf(executable),
          ),
        ),
      );

    it("disables every tool, adds no directory, and answers from the stream", async () => {
      const fake = fakeIn({});

      const result = await complete(fake.executable);

      expect(Result.isSuccess(result) && result.success.finalText).toBe("PONG");
      const turn = fake.invocations().find((line) => line.startsWith("-p ")) ?? "";
      expect(turn).toContain("--agent accept-edits --disabled-tools *");
      expect(turn).toContain(`--workdir ${root}`);
      expect(turn).not.toContain("--add-dir");
      expect(turn).not.toContain("--output-dir");
      const env = fake.turnEnv();
      expect(env["VIBE_OUTSIDE_WORKDIR"]).toBe("deny");
      expect(env["VIBE_BYPASS_TOOL_PERMISSIONS"]).toBe("false");
      expect(env["VIBE_TOOLS"]).toBeUndefined();
      expect(env["VIBE_ACTIVE_MODEL"]).toBeUndefined();
      expect(turn).toContain("--model mistral-medium-3.5 --thinking high");
    });

    it("never passes on an inherited VIBE_ACTIVE_MODEL to a sealed completion", async () => {
      vi.stubEnv("VIBE_ACTIVE_MODEL", "inherited-model");
      try {
        const fake = fakeIn({});

        const result = await complete(fake.executable);

        expect(Result.isSuccess(result)).toBe(true);
        expect(fake.turnEnv()["VIBE_ACTIVE_MODEL"]).toBeUndefined();
        expect(fake.traces()[0]?.env["VIBE_ACTIVE_MODEL"]).toBeUndefined();
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it("fails naming the missing answer when the stream has no assistant text", async () => {
      const fake = fakeIn({ stream: vibe3StreamText([vibe3Effect(1)]) });

      const result = await complete(fake.executable);

      expect(Result.isFailure(result)).toBe(true);
      if (Result.isFailure(result)) {
        expect(result.failure).toBeInstanceOf(AgentSessionFailedError);
        expect(result.failure.message).toContain("mistral-vibe session failed (provider-error): ");
        expect(result.failure.message).toContain("no completion answer");
      }
    });
  });

  it("adds no confinement variables to an unsafe turn", async () => {
    const fake = fakeIn({ exportText: vibe3ExportText(VIBE3_EXPORT_SHORT) });

    await run(fake.executable);

    const env = fake.turnEnv();
    expect(env["VIBE_OUTSIDE_WORKDIR"]).toBeUndefined();
    expect(env["VIBE_TOOLS"]).toBeUndefined();
    expect(fake.invocations().find((line) => line.startsWith("-p "))).toContain(
      "--agent auto-approve",
    );
  });

  it("passes --output-dir the turn's export directory, and --resume on a resume", async () => {
    const fake = fakeIn({ exportText: vibe3ExportText(VIBE3_EXPORT_SHORT) });

    await run(fake.executable, optionsFor(), VIBE3_SESSION_ID);

    const turn = fake.invocations().find((line) => line.startsWith("-p "));
    expect(turn).toContain(`--output-dir ${join(phaseFolder, "output.vibe-export")}`);
    expect(turn).toContain(`--resume ${VIBE3_SESSION_ID}`);
  });

  it("gives two turns of one session each their own export, neither overwriting the other", async () => {
    const first = fakeIn({ exportText: vibe3ExportText(VIBE3_EXPORT_SHORT) });
    const second = fakeIn({
      stream: vibe3StreamText(VIBE3_RESUME_STREAM),
      exportText: vibe3ExportText(VIBE3_EXPORT_LONG),
    });

    await run(first.executable, optionsFor(join(phaseFolder, "output.jsonl")));
    const resumed = await run(
      second.executable,
      optionsFor(join(phaseFolder, "fix-attempt-01.jsonl")),
      VIBE3_SESSION_ID,
    );

    expect(Result.isSuccess(resumed) && resumed.success.finalText).toBe("DONE");
    expect(readFileSync(join(phaseFolder, "output.vibe-export", "export.json"), "utf8")).toBe(
      vibe3ExportText(resolvedShort),
    );
    expect(
      readFileSync(join(phaseFolder, "fix-attempt-01.vibe-export", "export.json"), "utf8"),
    ).toBe(vibe3ExportText(VIBE3_EXPORT_LONG));
  });

  it("fails naming the missing export and the exact path read when the turn wrote none", async () => {
    const fake = fakeIn({});

    const error = await sessionFailureOf(fake.executable);

    expect(error.message).toContain("missing Vibe export");
    expect(error.message).toContain(join(phaseFolder, "output.vibe-export", "export.json"));
    expect(readFileSync(join(phaseFolder, "agent-error.log"), "utf8")).toContain(
      "missing Vibe export",
    );
  });

  it("never reads an earlier turn's export on the same transcript path", async () => {
    const exportPath = join(phaseFolder, "output.vibe-export", "export.json");
    await run(fakeIn({ exportText: vibe3ExportText(VIBE3_EXPORT_SHORT) }).executable);
    expect(existsSync(exportPath)).toBe(true);

    const error = await sessionFailureOf(fakeIn({}).executable);

    expect(error.message).toContain(`missing Vibe export at ${exportPath}`);
  });

  it("fails naming the invalid export and its path when export.json does not decode", async () => {
    const fake = fakeIn({ exportText: '{"schema_version":2}' });

    const error = await sessionFailureOf(fake.executable);

    expect(error.message).toContain("invalid Vibe export");
    expect(error.message).toContain(join(phaseFolder, "output.vibe-export", "export.json"));
    expect(readFileSync(join(phaseFolder, "agent-error.log"), "utf8")).toContain(
      "invalid Vibe export",
    );
  });

  it("fails naming the missing assistant text and the stream when no assistant message has a text block", async () => {
    const fake = fakeIn({
      stream: vibe3StreamText([vibe3Effect(1), vibe3Assistant([{ type: "tool_use" }], 2)]),
      exportText: vibe3ExportText(VIBE3_EXPORT_SHORT),
    });

    const error = await sessionFailureOf(fake.executable);

    expect(error.message).toContain("no assistant message with a text block");
    expect(error.transcript).toBe(transcript);
    expect(readFileSync(join(phaseFolder, "agent-error.log"), "utf8")).toContain(
      "no assistant message with a text block",
    );
  });

  it("answers from a finished export even when the process then exits non-zero", async () => {
    const fake = fakeIn({ exitCode: 2, exportText: vibe3ExportText(VIBE3_EXPORT_SHORT) });

    const result = await run(fake.executable);

    expect(Result.isSuccess(result) && result.success.finalText).toBe("PONG");
  });

  it("fails a turn whose export reports a backend error with the provider's own text", async () => {
    const fake = fakeIn({
      exitCode: 2,
      stderr: "Traceback: httpx.ConnectError\n",
      exportText: failedExportText("infrastructure_failure", {
        message: "All connection attempts failed",
        code: "backend_error",
      }),
    });

    const error = await sessionFailureOf(fake.executable);

    expect(error.failure).toEqual({
      provider: "mistral-vibe",
      kind: "network",
      message: "All connection attempts failed (backend_error)",
      sessionId: VIBE3_SESSION_ID,
      resetAt: null,
    });
    expect(error.message).toBe(
      "mistral-vibe session failed (network): All connection attempts failed (backend_error)",
    );
    expect(error.message).not.toContain("exited with code");
    expect(error.agentErrorLog).toBe(join(phaseFolder, "agent-error.log"));
    expect(readFileSync(join(phaseFolder, "agent-error.log"), "utf8")).toMatch(
      /^failure: network\nprovider: mistral-vibe\n/,
    );
  });

  it("refuses a turn without a transcript path before spawning anything", async () => {
    const fake = fakeIn({ exportText: vibe3ExportText(VIBE3_EXPORT_SHORT) });

    const withoutTranscript: AgentRunOptions = {
      ...baseOptions(unsafePolicy, root),
      phaseFolderPath: phaseFolder,
    };

    const error = await failureOf(fake.executable, withoutTranscript);

    expect(error.message).toContain("transcript path");
    expect(fake.invocations()).toEqual([]);
    expect(existsSync(join(phaseFolder, "output.vibe-export"))).toBe(false);
  });

  describe("the version floor", () => {
    const exportText = vibe3ExportText(VIBE3_EXPORT_SHORT);

    it.each(["vibe 2.13.0", "vibe 3.0.3", "vibe 3.1.3", "vibe 3.2.0", "mistral-vibe 2.99.99"])(
      "refuses %s before any session spawns",
      async (version) => {
        const fake = fakeIn({ version, exportText });

        const error = await failureOf(fake.executable);

        const installed = /\d+\.\d+\.\d+/.exec(version)![0];
        expect(error.message).toBe(
          `mistral-vibe ${installed} is installed, but phax needs 3.2.1 or later\nhelp: upgrade it with \`uv tool upgrade mistral-vibe\``,
        );
        expect(fake.invocations()).toEqual(["--version"]);
        expect(existsSync(join(phaseFolder, "output.vibe-export"))).toBe(false);
        expect(readFileSync(join(phaseFolder, "agent-error.log"), "utf8")).toContain(
          `mistral-vibe ${installed} is installed`,
        );
      },
    );

    it("points the rendered refusal at an agent-error.log that exists", async () => {
      const fake = fakeIn({ version: "vibe 2.13.0", exportText });

      const { message, logHint } = renderAgentInvocationError(await failureOf(fake.executable));

      const logPath = join(phaseFolder, "agent-error.log");
      expect(message).toContain("mistral-vibe 2.13.0 is installed");
      expect(logHint).toBe(`See ${logPath} for the full agent output.`);
      expect(readFileSync(logPath, "utf8")).toContain("uv tool upgrade mistral-vibe");
    });

    it.each(["not a version", "", "vibe 3.0"])(
      "refuses unparseable --version output %j, naming what was printed",
      async (version) => {
        const fake = fakeIn({ version, exportText });

        const error = await failureOf(fake.executable);

        expect(error.message).toContain(JSON.stringify(version));
        expect(error.message).toContain("3.2.1");
        expect(error.message).toContain("uv tool upgrade mistral-vibe");
        expect(fake.turns()).toBe(0);
      },
    );

    it.each(["vibe 3.2.1", "vibe 3.2.2", "vibe 3.3.0", "vibe 4.0.0"])(
      "runs %s",
      async (version) => {
        const fake = fakeIn({ version, exportText });

        const result = await run(fake.executable);

        expect(Result.isSuccess(result)).toBe(true);
        expect(fake.turns()).toBe(1);
      },
    );

    it("reads the version once per executable, however many sessions it runs", async () => {
      const fake = fakeIn({ exportText });

      await run(fake.executable);
      await run(
        fake.executable,
        optionsFor(join(phaseFolder, "fix-attempt-01.jsonl")),
        VIBE3_SESSION_ID,
      );

      expect(fake.versionReads()).toBe(1);
      expect(fake.turns()).toBe(2);
    });

    it("refuses an executable that cannot run, and asks again the next time", async () => {
      const missing = join(root, "no-such-dir", "vibe");

      const error = await failureOf(missing);

      expect(error.message).toContain("could not run");
      expect(error.message).toContain("uv tool upgrade mistral-vibe");
      // The failed read is not remembered: once the binary exists the session runs.
      const fake = writeFakeVibe(join(root, "no-such-dir"), { exportText });
      expect(fake.executable).toBe(missing);
      expect(Result.isSuccess(await run(missing))).toBe(true);
    });
  });
});

describe("runVibeAgent's spawn timeout", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "phax-vibe-timeout-"));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    removeTempDir(root);
  });

  /** A vibe that reads as 3.2.1 and, for a turn, prints nothing and exits 0 after `turnMs`. */
  const slowVibe = (turnMs: number): string => {
    const dir = join(root, `slow-${turnMs}`);
    mkdirSync(dir, { recursive: true });
    const executable = join(dir, "vibe");
    writeFileSync(
      executable,
      `#!${process.execPath}\nif (process.argv.includes("--version")) console.log("vibe 3.2.1");\nelse setTimeout(() => {}, ${turnMs});\n`,
    );
    chmodSync(executable, 0o755);
    return executable;
  };
  const turn = (executable: string, killAfterMs?: number) => {
    const phaseFolder = join(root, "phase-01");
    mkdirSync(phaseFolder, { recursive: true });
    const options: AgentRunOptions = {
      ...baseOptions(unsafePolicy, root),
      outputJsonlPath: join(phaseFolder, "output.jsonl"),
      phaseFolderPath: phaseFolder,
    };
    const session = {
      acceptEditsOverride: null,
      vibeConfig: null,
      ...(killAfterMs === undefined ? {} : { killAfterMs }),
    };
    return Effect.runPromise(
      Effect.result(runVibeAgent("print ok", options, entryOf(executable), session)),
    );
  };
  const failureMessage = (result: Awaited<ReturnType<typeof turn>>): string => {
    if (Result.isSuccess(result)) throw new Error("expected the turn to fail");
    const { failure } = result;
    if (!(failure instanceof AgentSessionFailedError)) {
      throw new Error(`expected a failed session, got ${String(failure)}`);
    }
    return failure.message;
  };

  it("stops a turn that outlives the timeout passed in", async () => {
    const message = failureMessage(await turn(slowVibe(30_000), 100));

    expect(message).toContain("timed out and was stopped");
  });

  it("sets no timeout without the option, whatever PHAX_VIBE_SPAWN_TIMEOUT_MS holds", async () => {
    vi.stubEnv("PHAX_VIBE_SPAWN_TIMEOUT_MS", "50");

    const message = failureMessage(await turn(slowVibe(500)));

    // The turn ran to its own end: it exited and wrote no export, rather than being stopped.
    expect(message).not.toContain("timed out");
    expect(message).toContain("vibe wrote no export.json");
  });
});

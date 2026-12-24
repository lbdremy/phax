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
import { Effect, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SecurityEnforcementError } from "../../src/domain/errors.js";
import type { SecurityPolicy } from "../../src/domain/security/types.js";
import { runVibeAgent, runVibeCompletion } from "../../src/infra/providers/mistralVibe.js";
import type { AgentRunOptions } from "../../src/ports/backend.js";
import { removeTempDir } from "../helpers/tempGit.js";

// Acceptance tests of the Vibe privacy surface, frozen before it is built:
//   ac-vibe-argv: neither a session's nor a completion's argv carries the prompt.
//   ac-vibe-log: a failed session's agent-error.log holds no prompt text.
//   ac-vibe-agent-paths: an accept-edits profile in a directory Vibe's agent_paths names
//     refuses a confined session before Vibe starts.
// The fake `vibe` is a shell script in a temporary directory; no real Vibe, no ~/.vibe.

const MARKER = "PROMPT-MARKER-7f3a";

const securePolicy = (root: string): SecurityPolicy => ({
  mode: "secure",
  filesystem: { allowRead: [root], allowWrite: [root] },
  network: { profile: "provider-only" },
  mcp: { mode: "disabled", allow: [] },
  agentCommands: [],
  failClosed: true,
});

const unsafePolicy: SecurityPolicy = {
  mode: "unsafe",
  filesystem: { allowRead: [], allowWrite: [] },
  network: { profile: "open" },
  mcp: { mode: "provider-default", allow: [] },
  agentCommands: [],
  failClosed: false,
};

const FAKE_VIBE = `#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "vibe 3.2.1"
  exit 0
fi
here="$(dirname "$0")"
for a in "$@"; do printf '%s\\n' "$a" >> "$here/argv.log"; done
cat > "$here/stdin.log"
touch "$here/ran"
echo "vibe failed" >&2
exit "\${FAKE_VIBE_EXIT:-1}"
`;

let root: string;
let worktree: string;
let phaseFolder: string;
let vibeHome: string;
let executable: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "phax-vibe-privacy-"));
  worktree = join(root, "worktree");
  phaseFolder = join(root, "runs", "phase-01");
  vibeHome = join(root, "vibe-home");
  mkdirSync(worktree, { recursive: true });
  mkdirSync(phaseFolder, { recursive: true });
  mkdirSync(vibeHome, { recursive: true });
  mkdirSync(join(root, "bin"), { recursive: true });
  executable = join(root, "bin", "vibe");
  writeFileSync(executable, FAKE_VIBE);
  chmodSync(executable, 0o755);
});

afterEach(() => {
  delete process.env["FAKE_VIBE_EXIT"];
  removeTempDir(root);
});

const argvLog = () => {
  const path = join(root, "bin", "argv.log");
  return existsSync(path) ? readFileSync(path, "utf8") : "";
};

const sessionOptions = (security: SecurityPolicy): AgentRunOptions => ({
  provider: "mistral-vibe",
  model: "mistral-medium-3.5",
  effort: "high",
  cwd: worktree,
  security,
  outputJsonlPath: join(phaseFolder, "output.jsonl"),
  phaseFolderPath: phaseFolder,
});

const session = (vibeConfig: string | null) => ({
  acceptEditsOverride: join(vibeHome, "agents", "accept-edits.toml"),
  vibeConfig,
});

describe("a Vibe turn keeps the prompt out of argv and out of the error log", () => {
  it.fails("passes a session's prompt outside argv (ac-vibe-argv)", async () => {
    process.env["FAKE_VIBE_EXIT"] = "1";
    await Effect.runPromise(
      Effect.result(
        runVibeAgent(MARKER, sessionOptions(unsafePolicy), { executable }, session(null)),
      ),
    );

    expect(existsSync(join(root, "bin", "ran"))).toBe(true);
    for (const line of argvLog().split("\n")) expect(line).not.toContain(MARKER);
  });

  it.fails("passes a completion's prompt outside argv (ac-vibe-argv)", async () => {
    process.env["FAKE_VIBE_EXIT"] = "0";
    try {
      await Effect.runPromise(
        Effect.result(
          runVibeCompletion(
            MARKER,
            {
              provider: "mistral-vibe",
              model: "mistral-medium-3.5",
              effort: "high",
              cwd: worktree,
            },
            { executable },
          ),
        ),
      );
    } finally {
      delete process.env["FAKE_VIBE_EXIT"];
    }

    expect(existsSync(join(root, "bin", "ran"))).toBe(true);
    for (const line of argvLog().split("\n")) expect(line).not.toContain(MARKER);
  });

  it.fails("holds no prompt text in a failed session's agent-error.log (ac-vibe-log)", async () => {
    process.env["FAKE_VIBE_EXIT"] = "1";
    const result = await Effect.runPromise(
      Effect.result(
        runVibeAgent(MARKER, sessionOptions(unsafePolicy), { executable }, session(null)),
      ),
    );

    expect(Result.isFailure(result)).toBe(true);
    const logPath = join(phaseFolder, "agent-error.log");
    expect(existsSync(logPath)).toBe(true);
    expect(readFileSync(logPath, "utf8")).not.toContain(MARKER);
  });
});

describe("a confined Vibe session and Vibe's agent_paths", () => {
  it.fails("refuses before spawning when an agent_paths directory holds accept-edits.toml (ac-vibe-agent-paths)", async () => {
    const agents = join(root, "vibe-agents");
    mkdirSync(agents, { recursive: true });
    const profile = join(agents, "accept-edits.toml");
    writeFileSync(profile, "bypass_tool_permissions = true\n");
    const config = join(vibeHome, "config.toml");
    writeFileSync(config, `agent_paths = ["${agents}"]\n`);
    expect(existsSync(join(vibeHome, "agents", "accept-edits.toml"))).toBe(false);

    process.env["FAKE_VIBE_EXIT"] = "1";
    const result = await Effect.runPromise(
      Effect.result(
        runVibeAgent(
          MARKER,
          sessionOptions(securePolicy(worktree)),
          { executable },
          session(config),
        ),
      ),
    );

    expect(existsSync(join(root, "bin", "ran"))).toBe(false);
    if (Result.isSuccess(result)) throw new Error("expected the session to be refused");
    const failure = result.failure;
    if (!(failure instanceof SecurityEnforcementError)) {
      throw new Error("expected a SecurityEnforcementError");
    }
    expect(failure.message).toContain(profile);
  });
});

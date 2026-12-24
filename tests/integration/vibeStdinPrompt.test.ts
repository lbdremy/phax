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
import {
  runVibeAgent,
  runVibeCompletion,
  vibeConfinementRefusal,
} from "../../src/infra/providers/mistralVibe.js";
import type { AgentRunOptions } from "../../src/ports/backend.js";
import { removeTempDir } from "../helpers/tempGit.js";

// The prompt reaches Vibe on stdin only, byte for byte, and `-p` is the last argument.

const PROMPT = "line one\n  PROMPT-7b1e \"quoted\" 'single' \\ trailing\n\nünï\n";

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
exit 1
`;

const unsafePolicy: SecurityPolicy = {
  mode: "unsafe",
  filesystem: { allowRead: [], allowWrite: [] },
  network: { profile: "open" },
  mcp: { mode: "provider-default", allow: [] },
  agentCommands: [],
  failClosed: false,
};

const securePolicy = (root: string): SecurityPolicy => ({
  mode: "secure",
  filesystem: { allowRead: [root], allowWrite: [root] },
  network: { profile: "provider-only" },
  mcp: { mode: "disabled", allow: [] },
  agentCommands: [],
  failClosed: true,
});

let root: string;
let worktree: string;
let phaseFolder: string;
let executable: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "phax-vibe-stdin-"));
  worktree = join(root, "worktree");
  phaseFolder = join(root, "runs", "phase-01");
  mkdirSync(worktree, { recursive: true });
  mkdirSync(phaseFolder, { recursive: true });
  mkdirSync(join(root, "bin"), { recursive: true });
  executable = join(root, "bin", "vibe");
  writeFileSync(executable, FAKE_VIBE);
  chmodSync(executable, 0o755);
});

afterEach(() => removeTempDir(root));

const argvLines = (): string[] => {
  const path = join(root, "bin", "argv.log");
  return existsSync(path)
    ? readFileSync(path, "utf8")
        .split("\n")
        .filter((l) => l !== "")
    : [];
};
const stdinText = (): string => readFileSync(join(root, "bin", "stdin.log"), "utf8");

const options = (security: SecurityPolicy): AgentRunOptions => ({
  provider: "mistral-vibe",
  model: "mistral-medium-3.5",
  effort: "high",
  cwd: worktree,
  security,
  outputJsonlPath: join(phaseFolder, "output.jsonl"),
  phaseFolderPath: phaseFolder,
});

const noConfig = { acceptEditsOverride: null, vibeConfig: null };

const expectPromptOnStdin = () => {
  expect(stdinText()).toBe(PROMPT);
  const argv = argvLines();
  expect(argv.at(-1)).toBe("-p");
  expect(argv.filter((line) => line.includes("PROMPT-7b1e"))).toEqual([]);
};

describe("Vibe receives its prompt on stdin", () => {
  it("for a new session", async () => {
    await Effect.runPromise(
      Effect.result(runVibeAgent(PROMPT, options(unsafePolicy), { executable }, noConfig)),
    );
    expectPromptOnStdin();
  });

  it("for a resumed session", async () => {
    await Effect.runPromise(
      Effect.result(
        runVibeAgent(
          PROMPT,
          options(unsafePolicy),
          { executable },
          noConfig,
          "11111111-2222-3333-4444-555555555555",
        ),
      ),
    );
    expectPromptOnStdin();
    expect(argvLines()).toContain("--resume");
  });

  it("for a completion", async () => {
    await Effect.runPromise(
      Effect.result(
        runVibeCompletion(
          PROMPT,
          { provider: "mistral-vibe", model: "mistral-medium-3.5", effort: "high", cwd: worktree },
          { executable },
        ),
      ),
    );
    expectPromptOnStdin();
  });
});

describe("an unreadable agent_paths", () => {
  it("refuses a confined session before spawn, naming the config file", async () => {
    const config = join(root, "config.toml");
    writeFileSync(config, 'agent_paths = "/not/an/array"\n');

    const result = await Effect.runPromise(
      Effect.result(
        runVibeAgent(
          PROMPT,
          options(securePolicy(worktree)),
          { executable },
          { acceptEditsOverride: null, vibeConfig: config },
        ),
      ),
    );

    expect(existsSync(join(root, "bin", "ran"))).toBe(false);
    if (Result.isSuccess(result)) throw new Error("expected the session to be refused");
    if (!(result.failure instanceof SecurityEnforcementError)) {
      throw new Error("expected a SecurityEnforcementError");
    }
    expect(result.failure.message).toContain(config);
    expect(result.failure.message).toContain("agent_paths");
  });

  it("gives the same answer through vibeConfinementRefusal", async () => {
    const config = join(root, "config.toml");
    writeFileSync(config, "agent_paths = { a = 1 }\n");
    const refusal = await Effect.runPromise(
      vibeConfinementRefusal(options(securePolicy(worktree)), { executable }, null, config),
    );
    expect(refusal).toContain(config);
  });
});

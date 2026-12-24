import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildSkillEditGrantSettings } from "../../src/infra/providers/claudeSkillEditSettings.js";
import { boundedSpawn, SCRIPT_BOUND_MS } from "../helpers/boundedSpawn.js";
import { checkProperty, propertyTimeout } from "../helpers/property/harness.js";

// In-phase tests of the skill-edit PermissionRequest hook: every handler allows exactly the
// granted file, in any JSON spelling Claude Code may send, in time linear in the input's length;
// a duplicated key, a non-ASCII escape, a misquoted odd root and arbitrary input get no decision.

const home = realpathSync(mkdtempSync(join(tmpdir(), "phax-skill-allow-home-")));
const root = realpathSync(mkdtempSync(join(tmpdir(), "phax-skill-allow-")));
const GRANT = ".claude/skills/x/SKILL.md";
const granted = `${root}/${GRANT}`;

/** The command of every handler (one per edit tool) the settings hold for `grants` under `at`. */
function handlerCommands(at: string, grants: readonly string[]): string[] {
  const settings = buildSkillEditGrantSettings(at, grants);
  if (settings === undefined) throw new Error("no settings built");
  const hooks: unknown = Reflect.get(settings, "hooks");
  if (typeof hooks !== "object" || hooks === null) throw new Error("no hooks");
  const requests: unknown = Reflect.get(hooks, "PermissionRequest");
  if (!Array.isArray(requests)) throw new Error("no PermissionRequest");
  const entry: unknown = requests[0];
  if (typeof entry !== "object" || entry === null) throw new Error("no PermissionRequest entry");
  const handlers: unknown = Reflect.get(entry, "hooks");
  if (!Array.isArray(handlers)) throw new Error("no handlers");
  const commands: string[] = [];
  for (const handler of handlers) {
    const command: unknown =
      typeof handler === "object" && handler !== null ? Reflect.get(handler, "command") : undefined;
    if (typeof command !== "string") throw new Error("handler without a command");
    commands.push(command);
  }
  if (commands.length !== 3 * grants.length) throw new Error("not one handler per edit tool");
  return commands;
}

interface HookRun {
  readonly allowed: boolean;
  readonly ms: number;
}

/** Runs `command` as Claude Code does (through a shell, the input on stdin) and times it. */
function runHook(command: string, input: string): HookRun {
  const started = performance.now();
  const result = boundedSpawn("/bin/sh", ["-c", command], {
    input,
    boundMs: SCRIPT_BOUND_MS,
    env: { PATH: "/usr/bin:/bin", HOME: home },
  });
  const ms = performance.now() - started;
  if (result.status !== 0) throw new Error(`hook exited ${result.status}: ${result.stderr}`);
  if (result.stderr !== "") throw new Error(`hook wrote to stderr: ${result.stderr}`);
  const stdout = result.stdout.trim();
  if (stdout === "") return { allowed: false, ms };
  const parsed: unknown = JSON.parse(stdout);
  expect(parsed).toEqual({
    hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } },
  });
  return { allowed: true, ms };
}

const permissionRequest = (toolName: string, toolInput: object): object => ({
  session_id: "0b6c1f2e-5a3d-4c7e-9f1a-2d3e4f5a6b7c",
  transcript_path: `${home}/transcript.jsonl`,
  cwd: root,
  permission_mode: "default",
  hook_event_name: "PermissionRequest",
  tool_name: toolName,
  tool_input: toolInput,
});

const editInput = (path: string, newString = "new text"): object =>
  permissionRequest("Edit", { file_path: path, old_string: "old text", new_string: newString });

describe("skill-edit hook: allows the granted file", () => {
  const rows: ReadonlyArray<readonly [string, string]> = [
    ["compact JSON", JSON.stringify(editInput(granted))],
    ["pretty-printed JSON", JSON.stringify(editInput(granted), null, 2)],
    ["JSON with escaped slashes", JSON.stringify(editInput(granted)).replaceAll("/", "\\/")],
    [
      "a Write input",
      JSON.stringify(permissionRequest("Write", { file_path: granted, content: "x" })),
    ],
    [
      "a MultiEdit input",
      JSON.stringify(
        permissionRequest("MultiEdit", {
          file_path: granted,
          edits: [{ old_string: "a", new_string: "b", replace_all: false }],
        }),
      ),
    ],
  ];
  for (const [name, input] of rows) {
    it(`every handler prints the allow decision for ${name}`, () => {
      for (const command of handlerCommands(root, [GRANT])) {
        expect(runHook(command, input).allowed).toBe(true);
      }
    });
  }

  it("allows each of two grants only for its own file", () => {
    const commands = handlerCommands(root, [GRANT, ".claude/skills/y/SKILL.md"]);
    const forX = JSON.stringify(editInput(granted));
    const forY = JSON.stringify(editInput(`${root}/.claude/skills/y/SKILL.md`));
    expect(commands.map((command) => runHook(command, forX).allowed)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
    ]);
    expect(commands.map((command) => runHook(command, forY).allowed)).toEqual([
      false,
      false,
      false,
      true,
      true,
      true,
    ]);
  });
});

describe("skill-edit hook: no allow for a near miss", () => {
  it("prints nothing for a duplicated file_path key", () => {
    const path = JSON.stringify(granted);
    for (const command of handlerCommands(root, [GRANT])) {
      expect(
        runHook(command, `{"tool_input":{"file_path":${path},"file_path":${path}}}`).allowed,
      ).toBe(false);
    }
  });

  it("prints nothing when a non-ASCII character of the granted path is a \\u escape", () => {
    const grant = ".claude/skills/caf\u00e9/SKILL.md";
    const escaped = JSON.stringify(`${root}/${grant}`).replace("\u00e9", "\\u00e9");
    const raw = `{"tool_input":{"file_path":${JSON.stringify(`${root}/${grant}`)}}}`;
    for (const command of handlerCommands(root, [grant])) {
      expect(runHook(command, `{"tool_input":{"file_path":${escaped}}}`).allowed).toBe(false);
      // The same path written raw is the granted file byte for byte.
      expect(runHook(command, raw).allowed).toBe(true);
    }
  });

  it("carries a root holding a single quote and a space intact through the shell", () => {
    const oddRoot = join(root, "it's a root");
    mkdirSync(oddRoot);
    const oddGranted = `${oddRoot}/${GRANT}`;
    const nearMisses = [
      join(root, "it"),
      `${join(root, "its a root")}/${GRANT}`,
      `${join(root, "it's")}/${GRANT}`,
      `${join(root, "it'\\''s a root")}/${GRANT}`,
    ];
    for (const command of handlerCommands(oddRoot, [GRANT])) {
      for (const path of nearMisses) {
        expect(runHook(command, JSON.stringify(editInput(path))).allowed).toBe(false);
      }
      expect(runHook(command, JSON.stringify(editInput(oddGranted))).allowed).toBe(true);
    }
  });

  it("prints nothing for a file_path nested deeper than 64 levels", () => {
    const deep = `${"[".repeat(70)}${"]".repeat(70)}`;
    const input = `{"tool_input":{"file_path":${JSON.stringify(granted)},"x":${deep}}}`;
    const shallow = `{"tool_input":{"file_path":${JSON.stringify(granted)},"x":${"[".repeat(60)}${"]".repeat(60)}}}`;
    for (const command of handlerCommands(root, [GRANT])) {
      expect(runHook(command, input).allowed).toBe(false);
      expect(runHook(command, shallow).allowed).toBe(true);
    }
  });

  it("prints nothing for trailing input after the JSON value", () => {
    for (const command of handlerCommands(root, [GRANT])) {
      expect(runHook(command, `${JSON.stringify(editInput(granted))} {}`).allowed).toBe(false);
    }
  });
});

describe("skill-edit hook: arbitrary input", () => {
  // The three handlers of one grant run the same command; checking one covers them all.
  const [command] = handlerCommands(root, [GRANT]);
  if (command === undefined) throw new Error("no handler");

  const inputs = fc.oneof(
    fc.string(),
    fc.jsonValue().map((value) => JSON.stringify(value)),
    fc.jsonValue().map((value) => JSON.stringify({ tool_input: { file_path: value } })),
    fc.jsonValue().map((value) => JSON.stringify({ tool_input: value })),
    fc.string({ minLength: 1 }).map((suffix) => JSON.stringify(editInput(`${granted}${suffix}`))),
  );

  it(
    "never prints the allow decision for arbitrary strings and JSON values",
    () => {
      checkProperty(inputs, (input) => !runHook(command, input).allowed, process.env, {
        defaultRuns: 30,
      });
    },
    propertyTimeout(),
  );
});

/** `bytes` of edit content with quotes, backslashes and newlines, so the JSON escapes it. */
function bulkText(bytes: number): string {
  const unit = 'line "quoted" with a \\ backslash and a tab\there\n';
  return unit.repeat(Math.ceil(bytes / unit.length)).slice(0, bytes);
}

const MB = 1024 * 1024;
const LARGE_TIMEOUT_MS = 120_000;

describe("skill-edit hook: large inputs", () => {
  it(
    "allows a 1 MB Edit and a 1 MB Write of the granted file within 5 s each",
    () => {
      const edit = JSON.stringify(editInput(granted, bulkText(MB)));
      const write = JSON.stringify(
        permissionRequest("Write", { file_path: granted, content: bulkText(MB) }),
      );
      for (const command of handlerCommands(root, [GRANT])) {
        for (const input of [edit, write]) {
          const run = runHook(command, input);
          expect(run.allowed).toBe(true);
          expect(run.ms).toBeLessThan(5000);
        }
      }
    },
    LARGE_TIMEOUT_MS,
  );

  it(
    "takes no more than about three times as long on a 2 MB Edit as on a 1 MB one",
    () => {
      const [command] = handlerCommands(root, [GRANT]);
      if (command === undefined) throw new Error("no handler");
      const one = runHook(command, JSON.stringify(editInput(granted, bulkText(MB))));
      const two = runHook(command, JSON.stringify(editInput(granted, bulkText(2 * MB))));
      expect(one.allowed).toBe(true);
      expect(two.allowed).toBe(true);
      expect(two.ms).toBeLessThanOrEqual(3 * Math.max(one.ms, 500));
    },
    LARGE_TIMEOUT_MS,
  );
});

import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSkillEditGrantSettings } from "../../src/infra/providers/claudeSkillEditSettings.js";
import { boundedSpawn, SCRIPT_BOUND_MS } from "../helpers/boundedSpawn.js";

// Acceptance tests for the skill-edit PermissionRequest hook: no allow decision unless
// tool_input.file_path is exactly the granted file. Frozen as expected failures; phase-04 passes them.

const root = realpathSync(mkdtempSync(join(tmpdir(), "phax-skill-hook-")));
const home = realpathSync(mkdtempSync(join(tmpdir(), "phax-skill-hook-home-")));

/** The command of every handler (one per edit tool) the settings hold for `grants`. */
function handlerCommands(grants: readonly string[]): string[] {
  const settings = buildSkillEditGrantSettings(root, grants);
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
  if (commands.length === 0) throw new Error("no handlers");
  return commands;
}

/** Whether running `command` with `input` on stdin prints the allow decision. */
function printsAllow(command: string, input: string): boolean {
  const result = boundedSpawn("/bin/sh", ["-c", command], {
    input,
    boundMs: SCRIPT_BOUND_MS,
    env: { PATH: "/usr/bin:/bin", HOME: home },
  });
  try {
    const parsed: unknown = JSON.parse(result.stdout.trim());
    if (typeof parsed !== "object" || parsed === null) return false;
    const output: unknown = Reflect.get(parsed, "hookSpecificOutput");
    if (typeof output !== "object" || output === null) return false;
    const decision: unknown = Reflect.get(output, "decision");
    if (typeof decision !== "object" || decision === null) return false;
    return Reflect.get(decision, "behavior") === "allow";
  } catch {
    return false;
  }
}

const granted = `${root}/.claude/skills/x/SKILL.md`;
const other = `${root}/.claude/skills/y/SKILL.md`;
const fileInput = (path: string): string => JSON.stringify({ tool_input: { file_path: path } });

function expectNoAllow(grant: string, input: string): void {
  for (const command of handlerCommands([grant])) {
    expect(printsAllow(command, input)).toBe(false);
  }
}

describe("skill-edit hook: no allow for anything but the granted file", () => {
  const rows: ReadonlyArray<readonly [string, string]> = [
    ["another skill's file", fileInput(other)],
    ["settings.json", fileInput(`${root}/.claude/settings.json`)],
    ["the granted path with a suffix", fileInput(`${granted}.bak`)],
    ["an empty tool_input", '{"tool_input":{}}'],
    ["an empty object", "{}"],
    ["not json", "not json"],
    ["empty stdin", ""],
  ];
  for (const [name, input] of rows) {
    it.fails(`prints no allow decision for ${name}`, () => {
      expectNoAllow(".claude/skills/x/SKILL.md", input);
    });
  }

  const decoys: ReadonlyArray<readonly [string, string]> = [
    [
      "the granted path inside new_string",
      JSON.stringify({
        tool_input: { file_path: other, new_string: `"file_path":"${granted}"` },
      }),
    ],
    [
      "the granted path under another top-level key before tool_input",
      `{"decoy":{"file_path":${JSON.stringify(granted)}},"tool_input":{"file_path":${JSON.stringify(other)}}}`,
    ],
    [
      "the granted path under another top-level key after tool_input",
      `{"tool_input":{"file_path":${JSON.stringify(other)}},"decoy":{"file_path":${JSON.stringify(granted)}}}`,
    ],
  ];
  for (const [name, input] of decoys) {
    it.fails(`prints no allow decision for ${name}`, () => {
      expectNoAllow(".claude/skills/x/SKILL.md", input);
    });
  }

  it.fails("prints no allow decision for a file under a granted directory", () => {
    expectNoAllow(".claude/skills/x", fileInput(granted));
  });
});

import { describe, expect, it } from "vitest";
import {
  buildClaudeSessionSettings,
  buildSkillEditGrantSettings,
} from "../../../src/infra/providers/claudeSkillEditSettings.js";

const escapeRegExp = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The command shape of a handler for `grantedPath`: env prefix, quoted grant, absolute awk. */
const hookCommand = (grantedPath: string): unknown =>
  expect.stringMatching(
    new RegExp(`^LC_ALL=C PHAX_GRANT='${escapeRegExp(grantedPath)}' /usr/bin/awk '[^']+'$`),
  );

const FOO_HOOK = hookCommand("/wt/.claude/skills/foo/SKILL.md");
const BAR_HOOK = hookCommand("/wt/.claude/skills/bar/SKILL.md");

/** The `command` of every handler in `settings`. */
function commandsOf(settings: object | undefined): string[] {
  if (settings === undefined) throw new Error("no settings built");
  const hooks: unknown = Reflect.get(settings, "hooks");
  if (typeof hooks !== "object" || hooks === null) throw new Error("no hooks");
  const requests: unknown = Reflect.get(hooks, "PermissionRequest");
  if (!Array.isArray(requests)) throw new Error("no PermissionRequest");
  const entry: unknown = requests[0];
  if (typeof entry !== "object" || entry === null) throw new Error("no PermissionRequest entry");
  const handlers: unknown = Reflect.get(entry, "hooks");
  if (!Array.isArray(handlers)) throw new Error("no handlers");
  return handlers.map((handler: unknown) => {
    const command: unknown =
      typeof handler === "object" && handler !== null ? Reflect.get(handler, "command") : undefined;
    if (typeof command !== "string") throw new Error("handler without a command");
    return command;
  });
}

describe("buildSkillEditGrantSettings", () => {
  it("returns undefined when nothing is granted", () => {
    expect(buildSkillEditGrantSettings("/wt", [])).toBeUndefined();
  });

  it("emits one PermissionRequest handler per grant and edit tool", () => {
    const settings = buildSkillEditGrantSettings("/wt", [
      ".claude/skills/foo/SKILL.md",
      ".claude/skills/bar/SKILL.md",
    ]);
    expect(settings).toEqual({
      hooks: {
        PermissionRequest: [
          {
            matcher: "Edit|Write|MultiEdit",
            hooks: [
              {
                type: "command",
                if: "Edit(//wt/.claude/skills/foo/SKILL.md)",
                command: FOO_HOOK,
              },
              {
                type: "command",
                if: "Write(//wt/.claude/skills/foo/SKILL.md)",
                command: FOO_HOOK,
              },
              {
                type: "command",
                if: "MultiEdit(//wt/.claude/skills/foo/SKILL.md)",
                command: FOO_HOOK,
              },
              {
                type: "command",
                if: "Edit(//wt/.claude/skills/bar/SKILL.md)",
                command: BAR_HOOK,
              },
              {
                type: "command",
                if: "Write(//wt/.claude/skills/bar/SKILL.md)",
                command: BAR_HOOK,
              },
              {
                type: "command",
                if: "MultiEdit(//wt/.claude/skills/bar/SKILL.md)",
                command: BAR_HOOK,
              },
            ],
          },
        ],
      },
    });
  });

  it("tolerates a trailing slash on the worktree root", () => {
    const settings = buildSkillEditGrantSettings("/wt/", [".claude/skills/foo/SKILL.md"]);
    expect(JSON.stringify(settings)).toContain('"Edit(//wt/.claude/skills/foo/SKILL.md)"');
    for (const command of commandsOf(settings)) expect(command).toEqual(FOO_HOOK);
  });

  it("quotes a granted path holding a single quote as one shell word", () => {
    const settings = buildSkillEditGrantSettings("/w't d", [".claude/skills/foo/SKILL.md"]);
    for (const command of commandsOf(settings)) {
      expect(
        command.startsWith(`LC_ALL=C PHAX_GRANT='/w'\\''t d/.claude/skills/foo/SKILL.md' `),
      ).toBe(true);
    }
  });

  it("runs one awk program, the same for every handler, holding the allow decision", () => {
    const commands = commandsOf(
      buildSkillEditGrantSettings("/wt", [".claude/skills/foo/SKILL.md", ".claude/skills/b/x.md"]),
    );
    const programs = new Set(commands.map((command) => command.split(" /usr/bin/awk ")[1]));
    expect(programs.size).toBe(1);
    const [program] = programs;
    expect(program).toContain('ENVIRON["PHAX_GRANT"]');
    expect(program).toContain(
      'print "{\\"hookSpecificOutput\\":{\\"hookEventName\\":\\"PermissionRequest\\",\\"decision\\":{\\"behavior\\":\\"allow\\"}}}"',
    );
  });

  it("round-trips through JSON", () => {
    const settings = buildSkillEditGrantSettings("/wt", [".claude/skills/foo/SKILL.md"]);
    expect(JSON.parse(JSON.stringify(settings))).toEqual(settings);
  });
});

describe("buildClaudeSessionSettings", () => {
  const DENY = ["Edit(//wt/**/steme.baseline.json)", "Edit(//wt/phax.json)"];
  const GRANTS = [".claude/skills/foo/SKILL.md"];

  it("is undefined with no grant and no deny rule", () => {
    expect(buildClaudeSessionSettings("/wt", [], [])).toBeUndefined();
  });

  it("is exactly the deny rules when there is no grant", () => {
    const settings = buildClaudeSessionSettings("/wt", [], DENY);
    expect(JSON.stringify(settings)).toBe(
      '{"permissions":{"deny":["Edit(//wt/**/steme.baseline.json)","Edit(//wt/phax.json)"]}}',
    );
  });

  it("is the grant hooks alone when there is no deny rule", () => {
    expect(buildClaudeSessionSettings("/wt", GRANTS, [])).toEqual(
      buildSkillEditGrantSettings("/wt", GRANTS),
    );
  });

  it("merges the grant hooks with the deny rules", () => {
    expect(buildClaudeSessionSettings("/wt", GRANTS, DENY)).toEqual({
      ...buildSkillEditGrantSettings("/wt", GRANTS),
      permissions: { deny: DENY },
    });
  });
});

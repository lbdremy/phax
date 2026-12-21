// The usage spec's environment (env-at-the-boundary, ac-usage-spec; small-fixes-0-47): phax's
// program variable PHAX_HOME is a root `config` prop, read only from the environment, with its
// help and the note of its default; the provider variables a command reads beside its flags are
// usage 7.5.0 `env` nodes of its block, each with its description. The spec read is the generated
// one, which the drift test keeps equal to `phax --usage` and to the committed phax.usage.kdl; the
// reference read is the committed one, which the docs:cli drift test keeps equal to a fresh
// `usage generate markdown`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { generateUsageSpec } from "../../scripts/generate-usage-spec.js";
import { usageCommandEnvs, usageConfig, usageDeclarations } from "../helpers/usageKdl.js";

const repoRoot = join(fileURLToPath(import.meta.url), "../../..");

/** The provider variables in declared order, each with the description src/schemas/
 *  providerVariables.ts annotates, written out here rather than read through the generator. */
const PROVIDER_ENVS: ReadonlyArray<{ name: string; help: string }> = [
  {
    name: "CLAUDE_CONFIG_DIR",
    help: "Claude Code's config directory, where phax reads its session store (default: ~/.claude)",
  },
  {
    name: "CODEX_HOME",
    help: "Codex's home, where phax reads its session store (default: ~/.codex)",
  },
  {
    name: "VIBE_HOME",
    help: "Vibe's home, where phax looks for a user accept-edits agent that would replace the built-in one (default: ~/.vibe)",
  },
];

/** The commands whose input env is ProviderVariables, by path. */
const PROVIDER_VARIABLE_COMMANDS: ReadonlyArray<string> = [
  "run",
  "do",
  "resume",
  "review-compliance",
  "review-code",
  "enter-phase",
  "artifact new spec",
  "artifact new plan",
  "artifact decide",
  "artifact revise",
  "adjust-plan",
  "plans estimate",
  "plans overlap",
  "plans status",
];

describe("the usage spec's environment", () => {
  const spec = generateUsageSpec();
  const config = usageConfig(spec);
  const declarations = usageDeclarations(spec);

  it("ac-usage-spec: declares PHAX_HOME as the root config prop home, read from the environment", () => {
    expect(config.get("home")).toEqual({
      scope: "env",
      env: "PHAX_HOME",
      help: "The directory phax uses as its home",
      default_note: "~/.phax",
    });
  });

  it("declares no other config prop", () => {
    expect([...config.keys()]).toEqual(["home"]);
  });

  it("ac-shell-unchanged: shell carries a --shell <path> flag with env SHELL, and no env node", () => {
    const shell = declarations.get("shell") ?? [];
    const flags = shell.filter((each) => each.startsWith("flag --shell "));
    expect(flags.map((each) => JSON.parse(each.slice("flag --shell ".length)))).toEqual([
      { arg: "<path>", env: "SHELL", help: "Open this shell (default: bash)" },
    ]);
    expect(shell.filter((each) => each.startsWith("env "))).toEqual([]);
    expect(usageCommandEnvs(spec, "shell")).toEqual([]);
  });

  it("ac-run-env-nodes: run declares CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME env nodes, with their descriptions", () => {
    expect(usageCommandEnvs(spec, "run")).toEqual(PROVIDER_ENVS);
    expect(
      (declarations.get("run") ?? []).filter((each) => each.startsWith("after_long_help ")),
    ).toEqual([]);
  });

  it("ac-no-note-anywhere: no command notes its variables, and every ProviderVariables command declares them", () => {
    for (const [path, each] of declarations) {
      if (path === "") continue;
      expect(
        each.filter((declaration) => declaration.startsWith('after_long_help "Environment:')),
        path,
      ).toEqual([]);
    }
    for (const path of PROVIDER_VARIABLE_COMMANDS) {
      expect(usageCommandEnvs(spec, path), path).toEqual(PROVIDER_ENVS);
    }
  });

  it("declares env nodes on exactly the ProviderVariables commands", () => {
    const withEnvs = [...declarations]
      .filter(([, each]) => each.some((declaration) => declaration.startsWith("env ")))
      .map(([path]) => path);
    expect(withEnvs.toSorted()).toEqual([...PROVIDER_VARIABLE_COMMANDS].toSorted());
  });
});

describe("the CLI reference's environment", () => {
  const reference = readFileSync(join(repoRoot, "docs/cli/reference.md"), "utf8");

  /** The text of the reference's entry for `phax <path>`, up to the next command's heading. */
  const entryOf = (path: string): string => {
    const heading = `## \`phax ${path}\``;
    const start = reference.indexOf(`\n${heading}\n`);
    if (start === -1) return "";
    const rest = reference.slice(start + heading.length + 2);
    const end = rest.search(/^## /m);
    return end === -1 ? rest : rest.slice(0, end);
  };

  it.each(["run", "enter-phase"])(
    "ac-reference-environment: phax %s lists the provider variables with their help under an Environment heading",
    (path) => {
      const items = PROVIDER_ENVS.map((each) => `- **\`${each.name}\`** — ${each.help}`);
      expect(entryOf(path)).toContain(["### Environment", "", ...items, ""].join("\n"));
    },
  );

  it("keeps no bare Environment: line", () => {
    expect(reference).not.toMatch(/^Environment: /m);
    expect(reference).not.toContain("Environment: CLAUDE_CONFIG_DIR, CODEX_HOME, VIBE_HOME");
  });
});

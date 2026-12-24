// ac-capability-docs: docs/security.md's MCP capability table, its Codex settings sentence and its
// unsafe banner say what the code does. The page is read from the repository; no home directory.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { UNSAFE_BANNER } from "../../src/cli/unsafeBanner.js";
import {
  ENFORCED_MCP_MODES,
  PROVIDER_SECURITY_CAPABILITIES,
  type McpSupport,
} from "../../src/domain/security/capabilities.js";

const page = readFileSync(join(import.meta.dirname, "../../docs/security.md"), "utf8");

const CELL: Record<McpSupport, string> = {
  enforced: "enforced",
  narrowed: "narrowed (none)",
  unsupported: "unsupported",
};

/** The rows of the table whose header names every MCP mode: provider id → cells by mode. */
const mcpTable = (): Map<string, string[]> => {
  const lines = page.split("\n");
  const header = lines.findIndex(
    (line) =>
      line.startsWith("|") && ENFORCED_MCP_MODES.every((mode) => line.includes(`MCP \`${mode}\``)),
  );
  expect(header, "the MCP capability table is on the page").toBeGreaterThanOrEqual(0);
  const rows = new Map<string, string[]>();
  for (const line of lines.slice(header + 2)) {
    if (!line.startsWith("|")) break;
    const [provider, ...cells] = line
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim());
    rows.set((provider ?? "").replaceAll("`", ""), cells);
  }
  return rows;
};

describe("docs/security.md", () => {
  it("has one column per MCP mode, in the order reports list them", () => {
    const header = page.split("\n").find((line) => line.includes("MCP `disabled`")) ?? "";
    const cells = header
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim());
    expect(cells.slice(1)).toEqual(ENFORCED_MCP_MODES.map((mode) => `MCP \`${mode}\``));
  });

  it.each(Object.entries(PROVIDER_SECURITY_CAPABILITIES))(
    "gives %s the cells of the capability record",
    (provider, capability) => {
      const cells = mcpTable().get(provider);
      expect(cells, `${provider} has a row`).toBeDefined();
      expect(cells).toEqual(ENFORCED_MCP_MODES.map((mode) => CELL[capability.mcp[mode]]));
    },
  );

  it("lists exactly the providers of the capability record", () => {
    expect([...mcpTable().keys()].toSorted()).toEqual(
      Object.keys(PROVIDER_SECURITY_CAPABILITIES).toSorted(),
    );
  });

  it("says unsafe sessions read unsupported where their flags carry no MCP restriction", () => {
    expect(page).toMatch(/Unsafe sessions read `unsupported` wherever their flags carry no MCP/);
  });

  it("says a Codex session leaves out the user's other Codex settings under every enforced mode", () => {
    for (const mode of ENFORCED_MCP_MODES) expect(page).toContain(`\`${mode}\``);
    expect(page).toMatch(
      /Under `disabled`, `local-only` and `allowlist`, every agent session starts with `--ignore-user-config`/,
    );
    expect(page).toMatch(/leaves out every other key of `\$CODEX_HOME\/config\.toml`/);
    expect(page).toMatch(/`provider-default` is the mode that keeps them/);
  });

  it("says sealed Codex completions (plan extraction) do not get --ignore-user-config yet", () => {
    expect(page).toMatch(/Sealed Codex completions do not get it yet\. Plan extraction/);
  });

  it("shows the unsafe banner the code prints", () => {
    const banner = UNSAFE_BANNER.replace(/^\n+|\n+$/g, "");
    const shown = [...page.matchAll(/^```[^\n]*\n([\s\S]*?)\n```$/gm)].map((m) => m[1]);
    expect(shown).toContain(banner);
  });
});

// ac-docs, ac-upgrading-doc: the trust statement, the narrowed checksum limit and the 0.52.0 entry.
describe("security docs: phax.json trust, private state and the checksum limit", () => {
  const root = join(import.meta.dirname, "../../");
  const securityMd = readFileSync(join(root, "SECURITY.md"), "utf8");
  const launcher = readFileSync(join(root, "npm/bin/phax"), "utf8");
  const upgrading = readFileSync(join(root, "docs/upgrading.md"), "utf8");

  it("states that phax.json commands run with the user's rights", () => {
    for (const text of [page, securityMd]) {
      expect(text).toContain("phax.json");
      expect(text).toMatch(/your rights|user's rights/);
    }
  });

  it("never claims a tampered asset can not run silently", () => {
    expect(page).not.toContain("never be executed silently");
    expect(securityMd).not.toContain("never be executed silently");
  });

  it("states that replacing both the binary and its .sha256 defeats the check", () => {
    expect(page).toMatch(/replace both the binary and its `\.sha256`/);
    expect(launcher).toMatch(/replaces both the binary and its `\.sha256`/);
  });

  it("tells the 0.52.0 reader how run state is tightened", () => {
    const start = upgrading.indexOf("### 0.52.0");
    expect(start).toBeGreaterThanOrEqual(0);
    const rest = upgrading.slice(start + 1);
    const next = rest.indexOf("\n### ");
    const section = next === -1 ? rest : rest.slice(0, next);
    expect(section).toContain("0700");
    expect(section).toContain("0600");
    // The command names the state root itself, so it works from any folder.
    expect(section).toContain("`chmod -R go-rwx ~/.phax`");
    expect(section).not.toContain("go-rwx .phax");
    expect(section).toContain("`state.root`");
  });
});

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { resolveVerdictsModel } from "../../../src/domain/decide/model.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../../src/domain/routing/defaults.js";
import {
  PROVIDER_SECURITY_CAPABILITIES,
  securityFilterFor,
} from "../../../src/domain/security/capabilities.js";
import type { ProviderId } from "../../../src/domain/routing/types.js";
import { withProviderEnabled } from "../../helpers/resolution.js";
import type { SecurityPolicy } from "../../../src/domain/security/types.js";

// ac-routing-filter: a filter that refuses providers reaches every entry that routes a model,
// and no source file routes without naming its filter.

const SECURE_POLICY: SecurityPolicy = {
  mode: "secure",
  filesystem: { allowRead: ["/repo"], allowWrite: ["/repo"] },
  network: { profile: "provider-only" },
  mcp: { mode: "disabled", allow: [] },
  agentCommands: [],
  failClosed: true,
};

// A fake capability table in which every provider has only a partial jail, so strict secure mode
// refuses each of them.
const PARTIAL = (provider: ProviderId) => ({
  ...PROVIDER_SECURITY_CAPABILITIES[provider],
  filesystemJail: "partial" as const,
});
const REFUSE_ALL_FILTER = securityFilterFor(SECURE_POLICY, {
  "claude-code": PARTIAL("claude-code"),
  "codex-cli": PARTIAL("codex-cli"),
  "mistral-vibe": PARTIAL("mistral-vibe"),
});

describe("the required routing filter", () => {
  it("makes the decide model function refuse a Claude request with a security skip", () => {
    // Claude Code is off and Codex is on, so the Claude request can only go to Codex, which the
    // filter refuses.
    const providers = withProviderEnabled(
      withProviderEnabled(DEFAULT_PROVIDER_CONFIG, "claude-code", false),
      "codex-cli",
      true,
    );
    const result = resolveVerdictsModel(
      "claude-sonnet-5-6",
      "medium",
      DEFAULT_MODEL_ROUTING,
      providers,
      REFUSE_ALL_FILTER,
    );
    if (!Result.isFailure(result)) throw new Error("expected a refusal");
    const failure = result.failure;
    if (failure.kind !== "refused") throw new Error("expected a routing refusal");
    if (failure.refusal.cause !== "disabled") throw new Error("expected a disabled refusal");
    expect(failure.refusal.skippedForSecurity.map((s) => s.provider)).toContain("codex-cli");
  });
});

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (path.endsWith(".ts")) out.push(path);
  }
  return out;
}

/** The text between the parentheses of the call opening at `open`, split on top-level commas. */
function callArguments(text: string, open: number): string[] {
  const args: string[] = [];
  let depth = 0;
  let start = open + 1;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === "`") {
      i++;
      while (text[i] !== c) {
        if (text[i] === "\\") i++;
        i++;
      }
    } else if (c === "(" || c === "[" || c === "{") {
      depth++;
    } else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) {
        const last = text.slice(start, i).trim();
        if (last !== "") args.push(last);
        return args;
      }
    } else if (c === "," && depth === 1) {
      args.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  throw new Error("unbalanced call");
}

describe("src/ routing call sites", () => {
  const files = sourceFiles("src");

  it("gives every resolveModel call four arguments", () => {
    let calls = 0;
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(/(?<![\w.])resolveModel\(/g)) {
        const open = match.index + match[0].length - 1;
        calls++;
        expect(callArguments(text, open), `${file} at ${match.index}`).toHaveLength(4);
      }
    }
    expect(calls).toBeGreaterThan(0);
  });

  it("holds no allow-all filter", () => {
    const offenders = files.filter((file) =>
      readFileSync(file, "utf8").includes("() => ({ allowed: true })"),
    );
    expect(offenders).toEqual([]);
  });
});

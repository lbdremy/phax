import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  ARCHITECTURE_AGENT_COMMAND,
  authoringAgentCommands,
  checkRequiredCommands,
  computeFrozenAgentCommands,
  HANDOFF_AGENT_COMMANDS,
  plainBeforeGateCommands,
  uncoveredInvocations,
} from "../../../src/domain/security/agentCommands.js";

describe("computeFrozenAgentCommands — enforcement and degradation", () => {
  it("broad allowance (deno) is never degraded under any provider", () => {
    for (const provider of ["claude-code", "codex-cli", "mistral-vibe"] as const) {
      const { records, degraded } = computeFrozenAgentCommands({
        configCommands: ["deno"],
        gateCommands: [],
        partialCommands: [],
        briefCommands: [],
        requiredCommands: [],
        provider,
      });
      expect(records[0]?.degraded, `${provider} broad`).toBe(false);
      expect(degraded, `${provider} top-level degraded`).toBe(false);
    }
  });

  it("narrow allowance (deno fmt) is degraded under codex-cli (none)", () => {
    const { records, degraded } = computeFrozenAgentCommands({
      configCommands: ["deno fmt"],
      gateCommands: [],
      partialCommands: [],
      briefCommands: [],
      requiredCommands: [],
      provider: "codex-cli",
    });
    expect(records[0]?.degraded).toBe(true);
    expect(degraded).toBe(true);
  });

  it("narrow allowance (deno fmt) is NOT degraded under mistral-vibe (prefix)", () => {
    const { records, degraded } = computeFrozenAgentCommands({
      configCommands: ["deno fmt", "pnpm test:integration"],
      gateCommands: [],
      partialCommands: [],
      briefCommands: [],
      requiredCommands: [],
      provider: "mistral-vibe",
    });
    expect(records.map((r) => [r.command, r.enforcement, r.degraded])).toEqual([
      ["deno fmt", "prefix", false],
      ["pnpm test:integration", "prefix", false],
    ]);
    expect(degraded).toBe(false);
  });

  it("narrow allowance (deno fmt) is NOT degraded under claude-code (prefix)", () => {
    const { records, degraded } = computeFrozenAgentCommands({
      configCommands: ["deno fmt"],
      gateCommands: [],
      partialCommands: [],
      briefCommands: [],
      requiredCommands: [],
      provider: "claude-code",
    });
    expect(records[0]?.degraded).toBe(false);
    expect(degraded).toBe(false);
  });
});

describe("computeFrozenAgentCommands — source and explicit", () => {
  it("config+gate overlap collapses to one record with source:config, explicit:true", () => {
    const { records } = computeFrozenAgentCommands({
      configCommands: ["deno fmt"],
      gateCommands: ["deno fmt"],
      partialCommands: [],
      briefCommands: [],
      requiredCommands: [],
      provider: "claude-code",
    });
    expect(records).toHaveLength(1);
    expect(records[0]?.source).toBe("config");
    expect(records[0]?.explicit).toBe(true);
  });

  it("gate-only command has source:gate, explicit:false", () => {
    const { records } = computeFrozenAgentCommands({
      configCommands: [],
      gateCommands: ["git commit"],
      partialCommands: [],
      briefCommands: [],
      requiredCommands: [],
      provider: "claude-code",
    });
    expect(records[0]?.source).toBe("gate");
    expect(records[0]?.explicit).toBe(false);
  });

  it("config-only command has source:config, explicit:true", () => {
    const { records } = computeFrozenAgentCommands({
      configCommands: ["deno"],
      gateCommands: [],
      partialCommands: [],
      briefCommands: [],
      requiredCommands: [],
      provider: "claude-code",
    });
    expect(records[0]?.source).toBe("config");
    expect(records[0]?.explicit).toBe(true);
  });
});

describe("computeFrozenAgentCommands — requiredByPlan", () => {
  it("requiredByPlan is true only for commands in requiredCommands", () => {
    const { records } = computeFrozenAgentCommands({
      configCommands: ["deno fmt", "git commit"],
      gateCommands: [],
      partialCommands: [],
      briefCommands: [],
      requiredCommands: ["deno fmt"],
      provider: "claude-code",
    });
    const denoFmt = records.find((r) => r.command === "deno fmt");
    const gitCommit = records.find((r) => r.command === "git commit");
    expect(denoFmt?.requiredByPlan).toBe(true);
    expect(gitCommit?.requiredByPlan).toBe(false);
  });

  it("requiredByPlan normalises whitespace before matching", () => {
    const { records } = computeFrozenAgentCommands({
      configCommands: ["deno  fmt"],
      gateCommands: [],
      partialCommands: [],
      briefCommands: [],
      requiredCommands: ["deno fmt"],
      provider: "claude-code",
    });
    expect(records[0]?.command).toBe("deno fmt");
    expect(records[0]?.requiredByPlan).toBe(true);
  });
});

describe("computeFrozenAgentCommands — normalisation and deduplication", () => {
  it("empty strings are dropped", () => {
    const { records } = computeFrozenAgentCommands({
      configCommands: ["", "  "],
      gateCommands: [""],
      partialCommands: [],
      briefCommands: [],
      requiredCommands: [],
      provider: "claude-code",
    });
    expect(records).toHaveLength(0);
  });

  it("order-stable: config commands appear before gate-only commands", () => {
    const { records } = computeFrozenAgentCommands({
      configCommands: ["deno"],
      gateCommands: ["git commit", "deno"],
      partialCommands: [],
      briefCommands: [],
      requiredCommands: [],
      provider: "claude-code",
    });
    expect(records).toHaveLength(2);
    expect(records[0]?.command).toBe("deno");
    expect(records[1]?.command).toBe("git commit");
  });

  it("enforcement matches the provider", () => {
    const { records: claude } = computeFrozenAgentCommands({
      configCommands: ["deno"],
      gateCommands: [],
      partialCommands: [],
      briefCommands: [],
      requiredCommands: [],
      provider: "claude-code",
    });
    expect(claude[0]?.enforcement).toBe("prefix");

    const { records: codex } = computeFrozenAgentCommands({
      configCommands: ["deno"],
      gateCommands: [],
      partialCommands: [],
      briefCommands: [],
      requiredCommands: [],
      provider: "codex-cli",
    });
    expect(codex[0]?.enforcement).toBe("none");
  });
});

describe("computeFrozenAgentCommands — brief grant", () => {
  it("a brief command is appended after config and gate entries with source brief", () => {
    const { records } = computeFrozenAgentCommands({
      configCommands: ["deno"],
      gateCommands: ["git commit"],
      partialCommands: [],
      briefCommands: ["phax brief"],
      requiredCommands: [],
      provider: "claude-code",
    });
    expect(records.map((r) => r.command)).toEqual(["deno", "git commit", "phax brief"]);
    expect(records[2]).toMatchObject({ source: "brief", explicit: false, degraded: false });
  });

  it("a config entry `phax brief` keeps source config and appears once", () => {
    const { records } = computeFrozenAgentCommands({
      configCommands: ["phax  brief"],
      gateCommands: [],
      partialCommands: [],
      briefCommands: ["phax brief"],
      requiredCommands: [],
      provider: "claude-code",
    });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ command: "phax brief", source: "config", explicit: true });
  });

  it("a gate entry `phax brief` keeps source gate", () => {
    const { records } = computeFrozenAgentCommands({
      configCommands: [],
      gateCommands: ["phax brief"],
      partialCommands: [],
      briefCommands: ["phax brief"],
      requiredCommands: [],
      provider: "claude-code",
    });
    expect(records).toHaveLength(1);
    expect(records[0]?.source).toBe("gate");
  });

  it("an empty brief list leaves the records unchanged", () => {
    const { records } = computeFrozenAgentCommands({
      configCommands: ["deno fmt"],
      gateCommands: ["git commit"],
      partialCommands: [],
      briefCommands: [],
      requiredCommands: [],
      provider: "claude-code",
    });
    expect(records.map((r) => [r.command, r.source])).toEqual([
      ["deno fmt", "config"],
      ["git commit", "gate"],
    ]);
  });

  it("`phax brief` is degraded on a provider without prefix enforcement", () => {
    const { records, degraded } = computeFrozenAgentCommands({
      configCommands: [],
      gateCommands: [],
      partialCommands: [],
      briefCommands: ["phax brief"],
      requiredCommands: [],
      provider: "codex-cli",
    });
    expect(records[0]?.degraded).toBe(true);
    expect(degraded).toBe(true);
  });
});

describe("computeFrozenAgentCommands — handoff grant", () => {
  it("HANDOFF_AGENT_COMMANDS names the four phax handoff commands", () => {
    expect(HANDOFF_AGENT_COMMANDS).toEqual([
      "phax handoff justify",
      "phax handoff add",
      "phax handoff check",
      "phax handoff deviations",
    ]);
  });

  it("handoff commands come after brief commands with source handoff, not explicit", () => {
    const { records } = computeFrozenAgentCommands({
      configCommands: ["deno"],
      gateCommands: ["git commit"],
      beforeGateCommands: ["pnpm format"],
      partialCommands: ["pnpm test"],
      briefCommands: ["phax brief"],
      handoffCommands: HANDOFF_AGENT_COMMANDS,
      requiredCommands: [],
      provider: "claude-code",
    });
    expect(records.map((r) => [r.command, r.source])).toEqual([
      ["deno", "config"],
      ["git commit", "gate"],
      ["pnpm format", "before-gate"],
      ["pnpm test", "partial"],
      ["phax brief", "brief"],
      ["phax handoff justify", "handoff"],
      ["phax handoff add", "handoff"],
      ["phax handoff check", "handoff"],
      ["phax handoff deviations", "handoff"],
    ]);
    for (const record of records.slice(5)) {
      expect(record).toMatchObject({ explicit: false, enforcement: "prefix", degraded: false });
    }
  });

  it("a handoff command named by an earlier source keeps that source and appears once", () => {
    const { records } = computeFrozenAgentCommands({
      configCommands: ["phax  handoff check"],
      gateCommands: ["phax handoff add"],
      partialCommands: ["phax handoff justify"],
      briefCommands: ["phax handoff deviations"],
      handoffCommands: [...HANDOFF_AGENT_COMMANDS, "phax handoff add"],
      requiredCommands: [],
      provider: "claude-code",
    });
    expect(records.map((r) => [r.command, r.source])).toEqual([
      ["phax handoff check", "config"],
      ["phax handoff add", "gate"],
      ["phax handoff justify", "partial"],
      ["phax handoff deviations", "brief"],
    ]);
  });

  it("an absent handoff list grants no handoff command", () => {
    const { records } = computeFrozenAgentCommands({
      configCommands: ["deno"],
      gateCommands: [],
      partialCommands: [],
      briefCommands: ["phax brief"],
      requiredCommands: [],
      provider: "claude-code",
    });
    expect(records.map((r) => r.source)).toEqual(["config", "brief"]);
  });

  it("the narrow handoff commands are degraded on codex, which enforces no command list", () => {
    const { records, degraded } = computeFrozenAgentCommands({
      configCommands: [],
      gateCommands: [],
      partialCommands: [],
      briefCommands: [],
      handoffCommands: HANDOFF_AGENT_COMMANDS,
      requiredCommands: [],
      provider: "codex-cli",
    });
    expect(records.map((r) => [r.enforcement, r.degraded])).toEqual(
      HANDOFF_AGENT_COMMANDS.map(() => ["none", true]),
    );
    expect(degraded).toBe(true);
  });
});

describe("computeFrozenAgentCommands — partial prefixes", () => {
  const cases: ReadonlyArray<{
    readonly name: string;
    readonly config: readonly string[];
    readonly gate: readonly string[];
    readonly partial: readonly string[];
    readonly brief: readonly string[];
    readonly expected: ReadonlyArray<readonly [string, string]>;
  }> = [
    {
      name: "config and partial: once, as config",
      config: ["pnpm exec oxlint"],
      gate: [],
      partial: ["pnpm exec oxlint"],
      brief: [],
      expected: [["pnpm exec oxlint", "config"]],
    },
    {
      name: "gate and partial: once, as gate",
      config: [],
      gate: ["pnpm exec oxlint"],
      partial: ["pnpm  exec oxlint"],
      brief: [],
      expected: [["pnpm exec oxlint", "gate"]],
    },
    {
      name: "partial and brief: once, as partial",
      config: [],
      gate: [],
      partial: ["phax brief"],
      brief: ["phax brief"],
      expected: [["phax brief", "partial"]],
    },
    {
      name: "order is config, gate, partial, brief",
      config: ["a"],
      gate: ["b c"],
      partial: ["d e", "xargs f"],
      brief: ["phax brief"],
      expected: [
        ["a", "config"],
        ["b c", "gate"],
        ["d e", "partial"],
        ["xargs f", "partial"],
        ["phax brief", "brief"],
      ],
    },
  ];

  for (const c of cases) {
    it(c.name, () => {
      const { records } = computeFrozenAgentCommands({
        configCommands: c.config,
        gateCommands: c.gate,
        partialCommands: c.partial,
        briefCommands: c.brief,
        requiredCommands: [],
        provider: "claude-code",
      });
      expect(records.map((r) => [r.command, r.source])).toEqual(c.expected);
      for (const r of records.filter((x) => x.source === "partial")) {
        expect(r.explicit).toBe(false);
      }
    });
  }

  it("a narrow partial prefix is degraded exactly as a gate command is, per provider", () => {
    for (const provider of ["claude-code", "mistral-vibe", "codex-cli"] as const) {
      const viaPartial = computeFrozenAgentCommands({
        configCommands: [],
        gateCommands: [],
        partialCommands: ["pnpm exec oxlint", "xargs"],
        briefCommands: [],
        requiredCommands: [],
        provider,
      });
      const viaGate = computeFrozenAgentCommands({
        configCommands: [],
        gateCommands: ["pnpm exec oxlint", "xargs"],
        partialCommands: [],
        briefCommands: [],
        requiredCommands: [],
        provider,
      });
      expect(viaPartial.records.map((r) => [r.enforcement, r.degraded])).toEqual(
        viaGate.records.map((r) => [r.enforcement, r.degraded]),
      );
      expect(viaPartial.degraded).toBe(viaGate.degraded);
    }
  });
});

describe("checkRequiredCommands", () => {
  it("exact match: required command present in config is not missing", () => {
    const { missing } = checkRequiredCommands({
      requiredCommands: ["deno fmt"],
      configCommands: ["deno fmt"],
      gateCommands: [],
    });
    expect(missing).toEqual([]);
  });

  it("exact match: required command present in gate is not missing", () => {
    const { missing } = checkRequiredCommands({
      requiredCommands: ["git commit"],
      configCommands: [],
      gateCommands: ["git commit"],
    });
    expect(missing).toEqual([]);
  });

  it("broad-covers-narrow: broad allowed 'deno' covers required 'deno fmt'", () => {
    const { missing } = checkRequiredCommands({
      requiredCommands: ["deno fmt"],
      configCommands: ["deno"],
      gateCommands: [],
    });
    expect(missing).toEqual([]);
  });

  it("broad-covers-narrow: broad allowed 'deno' covers required 'deno task build'", () => {
    const { missing } = checkRequiredCommands({
      requiredCommands: ["deno task build"],
      configCommands: ["deno"],
      gateCommands: [],
    });
    expect(missing).toEqual([]);
  });

  it("narrow allowed 'deno fmt' does NOT cover required 'deno task build'", () => {
    const { missing } = checkRequiredCommands({
      requiredCommands: ["deno task build"],
      configCommands: ["deno fmt"],
      gateCommands: [],
    });
    expect(missing).toEqual(["deno task build"]);
  });

  it("genuinely missing required command is reported in missing", () => {
    const { missing } = checkRequiredCommands({
      requiredCommands: ["cargo build"],
      configCommands: ["deno"],
      gateCommands: ["git commit"],
    });
    expect(missing).toEqual(["cargo build"]);
  });

  it("whitespace variants are normalised before comparison", () => {
    const { missing } = checkRequiredCommands({
      requiredCommands: ["  deno   fmt  "],
      configCommands: ["deno fmt"],
      gateCommands: [],
    });
    expect(missing).toEqual([]);
  });

  it("empty requiredCommands produces no missing", () => {
    const { missing } = checkRequiredCommands({
      requiredCommands: [],
      configCommands: [],
      gateCommands: [],
    });
    expect(missing).toEqual([]);
  });

  it("multiple missing commands are all reported", () => {
    const { missing } = checkRequiredCommands({
      requiredCommands: ["deno fmt", "cargo test"],
      configCommands: [],
      gateCommands: [],
    });
    expect(missing).toEqual(["deno fmt", "cargo test"]);
  });

  it("narrow allowed does NOT cover a different narrow command", () => {
    const { missing } = checkRequiredCommands({
      requiredCommands: ["deno lint"],
      configCommands: ["deno fmt"],
      gateCommands: [],
    });
    expect(missing).toEqual(["deno lint"]);
  });
});

describe("uncoveredInvocations", () => {
  it("lists, normalised and in order, the invocations no allowance covers", () => {
    expect(
      uncoveredInvocations({
        invocations: ["git  rm -r", "pnpm test", "git mv"],
        allowances: ["pnpm test"],
      }),
    ).toEqual(["git rm -r", "git mv"]);
  });

  it("is covered by a broad prefix, an exact entry and a narrow prefix", () => {
    expect(
      uncoveredInvocations({
        invocations: ["deno fmt", "git status", "pnpm exec tsx scripts/a.ts"],
        allowances: ["deno", "git status", "pnpm exec tsx"],
      }),
    ).toEqual([]);
  });

  it("does not cover a command that only shares leading characters with a narrow entry", () => {
    expect(
      uncoveredInvocations({
        invocations: ["pnpm exec tsxx a", "pnpm exec"],
        allowances: ["pnpm exec tsx"],
      }),
    ).toEqual(["pnpm exec tsxx a", "pnpm exec"]);
  });

  it("covers whatever checkRequiredCommands covers", () => {
    const word = fc.constantFrom("a", "b", "git", "pnpm", "exec", "x1");
    const command = fc.array(word, { minLength: 1, maxLength: 3 }).map((words) => words.join(" "));
    fc.assert(
      fc.property(
        fc.array(command, { maxLength: 4 }),
        fc.array(command, { maxLength: 3 }),
        fc.array(command, { maxLength: 3 }),
        (requiredCommands, configCommands, gateCommands) => {
          const { missing } = checkRequiredCommands({
            requiredCommands,
            configCommands,
            gateCommands,
          });
          const uncovered = uncoveredInvocations({
            invocations: requiredCommands,
            allowances: [...configCommands, ...gateCommands],
          });
          // Everything the preflight rule accepts is accepted here: what is uncovered here is missing there.
          for (const each of uncovered) expect(missing).toContain(each);
        },
      ),
      { seed: 20261223, numRuns: 500 },
    );
  });
});

describe("authoringAgentCommands", () => {
  it("grants phax architecture to a plan with a provider", () => {
    expect(ARCHITECTURE_AGENT_COMMAND).toBe("phax architecture");
    expect(
      authoringAgentCommands({ kind: "plan", architectureProvider: true, assignmentBounds: false }),
    ).toEqual(["phax architecture"]);
  });

  it("grants phax architecture to a plan with bounds and no provider", () => {
    expect(
      authoringAgentCommands({ kind: "plan", architectureProvider: false, assignmentBounds: true }),
    ).toEqual(["phax architecture"]);
  });

  it("grants nothing to a plan with neither a provider nor bounds", () => {
    expect(
      authoringAgentCommands({
        kind: "plan",
        architectureProvider: false,
        assignmentBounds: false,
      }),
    ).toEqual([]);
  });

  it("grants nothing to a spec, even with a provider and bounds", () => {
    expect(
      authoringAgentCommands({ kind: "spec", architectureProvider: true, assignmentBounds: true }),
    ).toEqual([]);
  });
});

describe("plainBeforeGateCommands", () => {
  const pipe = { pipe: ["oxlint -f json .", "holdline oxlint check"], exit: "last" } as const;

  it("grants both command strings of a plain step's pipe, alone or in its list", () => {
    expect(plainBeforeGateCommands([{ command: pipe }])).toEqual([
      "oxlint -f json .",
      "holdline oxlint check",
    ]);
    expect(plainBeforeGateCommands([{ command: ["pnpm format", pipe] }])).toEqual([
      "pnpm format",
      "oxlint -f json .",
      "holdline oxlint check",
    ]);
  });

  it("grants none of a protected writer's pipe", () => {
    expect(
      plainBeforeGateCommands([
        {
          command: [pipe, "pnpm exec oxfmt lint-baseline.json"],
          protectedWrites: ["lint-baseline.json"],
          runsFrom: [".oxlintrc.json"],
        },
        { command: "pnpm format" },
      ]),
    ).toEqual(["pnpm format"]);
  });
});

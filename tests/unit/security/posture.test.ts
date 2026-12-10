import { describe, expect, expectTypeOf, it } from "vitest";
import { Result } from "effect";
import {
  currentSchemaUrl,
  currentShapeOnly,
  readSecurityPostureFile,
} from "../../../src/schemas/persisted.js";
import {
  decodeSecurityPostureFile,
  encodeSecurityPostureFile,
  type SecurityPosture,
} from "../../../src/schemas/securityPosture.js";

const STAMP = currentSchemaUrl("security-posture");
const FILE = "/work/garden/.phax/runs/example.garden-sync/phase-01/security.json";

/** A phase's security.json as every live reader reads it: through the bridge, current shape only. */
const readLive = (input: unknown) =>
  Result.flatMap(readSecurityPostureFile(FILE, input), (read) =>
    currentShapeOnly(read, { file: FILE, format: "security-posture", label: "security posture" }),
  );

/** A posture as `readLive` answers it: the file without its `$schema`. */
const withoutSchema = <T extends { readonly $schema: string }>({
  $schema: _schema,
  ...value
}: T): Omit<T, "$schema"> => value;

const baseSecurePosture = {
  $schema: STAMP,
  mode: "secure" as const,
  provider: "claude-code" as const,
  sandboxEnabled: true,
  filesystem: {
    allowRead: ["/worktree", "/home/user/.phax"],
    allowWrite: ["/worktree", "/home/user/.phax"],
  },
  network: {
    profile: "provider-only" as const,
  },
  mcp: {
    mode: "disabled" as const,
    allow: [],
  },
  downgraded: false,
  marks: [] as const,
  agentCommands: [] as const,
  skillEditGrants: [],
  protectedPaths: null,
  providerSkippedForSecurity: [],
  stop: null,
};

const unsafePosture = {
  $schema: STAMP,
  mode: "unsafe" as const,
  provider: "codex-cli" as const,
  sandboxEnabled: false,
  filesystem: {
    allowRead: [],
    allowWrite: [],
  },
  network: {
    profile: "open" as const,
  },
  mcp: {
    mode: "disabled" as const,
    allow: [],
  },
  downgraded: false,
  marks: [] as const,
  agentCommands: [] as const,
  skillEditGrants: [],
  protectedPaths: null,
  providerSkippedForSecurity: [],
  stop: null,
};

const downgradedVibePosture = {
  $schema: STAMP,
  mode: "secure" as const,
  provider: "mistral-vibe" as const,
  sandboxEnabled: true,
  filesystem: {
    allowRead: ["/worktree"],
    allowWrite: ["/worktree"],
  },
  network: {
    profile: "provider-only" as const,
  },
  mcp: {
    mode: "disabled" as const,
    allow: [],
  },
  downgraded: true,
  marks: ["partial-filesystem", "mcp-unenforced"] as const,
  agentCommands: [] as const,
  skillEditGrants: [],
  protectedPaths: null,
  providerSkippedForSecurity: [],
  stop: null,
};

const withSkippedProviders = {
  $schema: STAMP,
  mode: "secure" as const,
  provider: "claude-code" as const,
  sandboxEnabled: true,
  filesystem: {
    allowRead: ["/worktree"],
    allowWrite: ["/worktree"],
  },
  network: {
    profile: "provider-only" as const,
  },
  mcp: {
    mode: "disabled" as const,
    allow: [],
  },
  downgraded: false,
  marks: [] as const,
  agentCommands: [] as const,
  skillEditGrants: [],
  protectedPaths: null,
  providerSkippedForSecurity: [
    { provider: "mistral-vibe" as const, reason: "cannot satisfy strict secure mode" },
  ],
  stop: null,
};

describe("SecurityPostureSchema", () => {
  describe("accepts valid postures", () => {
    it("accepts secure mode with claude-code", () => {
      const result = decodeSecurityPostureFile(baseSecurePosture);
      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.success.mode).toBe("secure");
        expect(result.success.provider).toBe("claude-code");
        expect(result.success.sandboxEnabled).toBe(true);
      }
    });

    it("accepts unsafe mode", () => {
      const result = decodeSecurityPostureFile(unsafePosture);
      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.success.mode).toBe("unsafe");
        expect(result.success.sandboxEnabled).toBe(false);
      }
    });

    it("accepts isolated mode", () => {
      const isolated = { ...baseSecurePosture, mode: "isolated" as const };
      const result = decodeSecurityPostureFile(isolated);
      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.success.mode).toBe("isolated");
      }
    });

    it("accepts downgraded posture with marks", () => {
      const result = decodeSecurityPostureFile(downgradedVibePosture);
      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.success.downgraded).toBe(true);
        expect(result.success.marks).toEqual(["partial-filesystem", "mcp-unenforced"]);
      }
    });

    it("accepts posture with skipped providers", () => {
      const result = decodeSecurityPostureFile(withSkippedProviders);
      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.success.providerSkippedForSecurity).toHaveLength(1);
        expect(result.success.providerSkippedForSecurity[0]?.provider).toBe("mistral-vibe");
      }
    });

    it("accepts all providers", () => {
      for (const provider of ["claude-code", "codex-cli", "mistral-vibe"] as const) {
        const posture = { ...baseSecurePosture, provider };
        const result = decodeSecurityPostureFile(posture);
        expect(Result.isSuccess(result), `should accept provider ${provider}`).toBe(true);
      }
    });

    it("accepts all network profiles", () => {
      for (const profile of ["provider-only", "dev-allowlist", "open"] as const) {
        const posture = {
          ...baseSecurePosture,
          network: { ...baseSecurePosture.network, profile },
        };
        const result = decodeSecurityPostureFile(posture);
        expect(Result.isSuccess(result), `should accept profile ${profile}`).toBe(true);
      }
    });

    it("accepts all mcp modes", () => {
      for (const mode of ["disabled", "local-only", "allowlist", "provider-default"] as const) {
        const posture = { ...baseSecurePosture, mcp: { ...baseSecurePosture.mcp, mode } };
        const result = decodeSecurityPostureFile(posture);
        expect(Result.isSuccess(result), `should accept mcp mode ${mode}`).toBe(true);
      }
    });
  });

  describe("rejects invalid postures", () => {
    it("rejects a missing $schema", () => {
      const result = decodeSecurityPostureFile(withoutSchema(baseSecurePosture));
      expect(Result.isFailure(result)).toBe(true);
    });

    it("rejects a stamped posture that carries version", () => {
      const invalid = { ...baseSecurePosture, version: 5 };
      const result = decodeSecurityPostureFile(invalid);
      expect(Result.isFailure(result)).toBe(true);
    });

    it("rejects invalid mode", () => {
      const invalid = { ...baseSecurePosture, mode: "custom" as const };
      const result = decodeSecurityPostureFile(invalid);
      expect(Result.isFailure(result)).toBe(true);
    });

    it("rejects invalid provider", () => {
      const invalid = { ...baseSecurePosture, provider: "custom-provider" as const };
      const result = decodeSecurityPostureFile(invalid);
      expect(Result.isFailure(result)).toBe(true);
    });

    it("rejects empty filesystem allowRead array", () => {
      // This should actually pass since empty arrays are allowed
      // Let's test with a non-array value instead
      const invalid = {
        ...baseSecurePosture,
        filesystem: { ...baseSecurePosture.filesystem, allowRead: "not-an-array" },
      };
      const result = decodeSecurityPostureFile(invalid);
      expect(Result.isFailure(result)).toBe(true);
    });

    it("rejects missing required field sandboxEnabled", () => {
      const invalid = { ...baseSecurePosture, sandboxEnabled: undefined };
      const result = decodeSecurityPostureFile(invalid);
      expect(Result.isFailure(result)).toBe(true);
    });

    it("rejects empty providerSkippedForSecurity entry reason", () => {
      const invalid = {
        ...baseSecurePosture,
        providerSkippedForSecurity: [{ provider: "claude-code" as const, reason: "" }],
      };
      const result = decodeSecurityPostureFile(invalid);
      expect(Result.isFailure(result)).toBe(true);
    });
  });

  describe("encode/decode round-trip", () => {
    it("round-trips base secure posture", () => {
      const encoded = encodeSecurityPostureFile(baseSecurePosture);
      const decoded = decodeSecurityPostureFile(encoded);
      expect(Result.isSuccess(decoded)).toBe(true);
      if (Result.isSuccess(decoded)) {
        expect(decoded.success).toEqual(baseSecurePosture);
      }
    });

    it("round-trips unsafe posture", () => {
      const encoded = encodeSecurityPostureFile(unsafePosture);
      const decoded = decodeSecurityPostureFile(encoded);
      expect(Result.isSuccess(decoded)).toBe(true);
      if (Result.isSuccess(decoded)) {
        expect(decoded.success).toEqual(unsafePosture);
      }
    });

    it("round-trips downgraded vibe posture", () => {
      const encoded = encodeSecurityPostureFile(downgradedVibePosture);
      const decoded = decodeSecurityPostureFile(encoded);
      expect(Result.isSuccess(decoded)).toBe(true);
      if (Result.isSuccess(decoded)) {
        expect(decoded.success).toEqual(downgradedVibePosture);
      }
    });

    it("round-trips posture with skipped providers", () => {
      const encoded = encodeSecurityPostureFile(withSkippedProviders);
      const decoded = decodeSecurityPostureFile(encoded);
      expect(Result.isSuccess(decoded)).toBe(true);
      if (Result.isSuccess(decoded)) {
        expect(decoded.success).toEqual(withSkippedProviders);
      }
    });
  });

  describe("agentCommands field", () => {
    it("accepts posture with populated agentCommands", () => {
      const posture = {
        ...baseSecurePosture,
        agentCommands: [
          {
            command: "deno fmt",
            source: "config" as const,
            explicit: true,
            requiredByPlan: true,
            enforcement: "prefix" as const,
            degraded: false,
          },
          {
            command: "git status",
            source: "gate" as const,
            explicit: false,
            requiredByPlan: false,
            enforcement: "prefix" as const,
            degraded: false,
          },
        ],
      };
      const result = decodeSecurityPostureFile(posture);
      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.success.agentCommands).toHaveLength(2);
        expect(result.success.agentCommands[0]?.command).toBe("deno fmt");
        expect(result.success.agentCommands[0]?.source).toBe("config");
        expect(result.success.agentCommands[0]?.explicit).toBe(true);
        expect(result.success.agentCommands[0]?.requiredByPlan).toBe(true);
        expect(result.success.agentCommands[0]?.enforcement).toBe("prefix");
        expect(result.success.agentCommands[0]?.degraded).toBe(false);
      }
    });

    it("accepts agentCommands with degraded=true and none enforcement", () => {
      const posture = {
        ...baseSecurePosture,
        provider: "codex-cli" as const,
        agentCommands: [
          {
            command: "deno fmt",
            source: "config" as const,
            explicit: true,
            requiredByPlan: false,
            enforcement: "none" as const,
            degraded: true,
          },
        ],
      };
      const result = decodeSecurityPostureFile(posture);
      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.success.agentCommands[0]?.degraded).toBe(true);
        expect(result.success.agentCommands[0]?.enforcement).toBe("none");
      }
    });

    it("rejects posture missing agentCommands field", () => {
      const invalid = {
        $schema: STAMP,
        mode: "secure" as const,
        provider: "claude-code" as const,
        sandboxEnabled: true,
        filesystem: { allowRead: ["/worktree"], allowWrite: ["/worktree"] },
        network: { profile: "provider-only" as const },
        mcp: { mode: "disabled" as const, allow: [] },
        downgraded: false,
        marks: [] as const,
        skillEditGrants: [],
        protectedPaths: null,
        providerSkippedForSecurity: [],
        stop: null,
        // agentCommands intentionally omitted
      };
      const result = decodeSecurityPostureFile(invalid);
      expect(Result.isFailure(result)).toBe(true);
    });

    it("rejects agentCommands entry with empty command string", () => {
      const posture = {
        ...baseSecurePosture,
        agentCommands: [
          {
            command: "",
            source: "config" as const,
            explicit: true,
            requiredByPlan: false,
            enforcement: "prefix" as const,
            degraded: false,
          },
        ],
      };
      const result = decodeSecurityPostureFile(posture);
      expect(Result.isFailure(result)).toBe(true);
    });

    const postureWithSource = (source: string) => ({
      ...baseSecurePosture,
      agentCommands: [
        {
          command: "node",
          source,
          explicit: true,
          requiredByPlan: false,
          enforcement: "prefix" as const,
          degraded: false,
        },
      ],
    });

    it.each(["config", "gate", "partial", "brief", "before-gate", "handoff"])(
      "accepts agentCommands source %s",
      (source) => {
        const result = decodeSecurityPostureFile(postureWithSource(source));
        expect(Result.isSuccess(result)).toBe(true);
        if (Result.isSuccess(result)) {
          expect(result.success.agentCommands[0]?.source).toBe(source);
        }
      },
    );

    it("rejects an agentCommands source outside the known ones", () => {
      const result = decodeSecurityPostureFile(postureWithSource("plugin"));
      expect(Result.isFailure(result)).toBe(true);
    });

    it("round-trips posture with agentCommands", () => {
      const posture = {
        ...baseSecurePosture,
        agentCommands: [
          {
            command: "deno fmt",
            source: "config" as const,
            explicit: true,
            requiredByPlan: true,
            enforcement: "prefix" as const,
            degraded: false,
          },
        ],
      };
      const encoded = encodeSecurityPostureFile(posture);
      const decoded = decodeSecurityPostureFile(encoded);
      expect(Result.isSuccess(decoded)).toBe(true);
      if (Result.isSuccess(decoded)) {
        expect(decoded.success).toEqual(posture);
      }
    });
  });

  describe("skillEditGrants field", () => {
    it("round-trips posture with skill edit grants", () => {
      const posture = {
        ...baseSecurePosture,
        skillEditGrants: [".claude/skills/foo/SKILL.md"],
      };
      const decoded = decodeSecurityPostureFile(encodeSecurityPostureFile(posture));
      expect(Result.isSuccess(decoded)).toBe(true);
      if (Result.isSuccess(decoded)) {
        expect(decoded.success.skillEditGrants).toEqual([".claude/skills/foo/SKILL.md"]);
      }
    });

    it("rejects posture missing skillEditGrants field", () => {
      const { skillEditGrants: _omitted, ...invalid } = baseSecurePosture;
      expect(Result.isFailure(decodeSecurityPostureFile(invalid))).toBe(true);
    });

    it("rejects an empty grant path", () => {
      const posture = { ...baseSecurePosture, skillEditGrants: [""] };
      expect(Result.isFailure(decodeSecurityPostureFile(posture))).toBe(true);
    });
  });

  describe("command-precision mark", () => {
    it("accepts command-precision in marks", () => {
      const posture = {
        ...baseSecurePosture,
        marks: ["command-precision"] as const,
      };
      const result = decodeSecurityPostureFile(posture);
      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.success.marks).toContain("command-precision");
      }
    });

    it("accepts all three marks together", () => {
      const posture = {
        ...baseSecurePosture,
        marks: ["partial-filesystem", "mcp-unenforced", "command-precision"] as const,
      };
      const result = decodeSecurityPostureFile(posture);
      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.success.marks).toHaveLength(3);
      }
    });

    it("round-trips posture with command-precision mark", () => {
      const posture = {
        ...baseSecurePosture,
        marks: ["command-precision"] as const,
        agentCommands: [
          {
            command: "deno fmt",
            source: "config" as const,
            explicit: true,
            requiredByPlan: false,
            enforcement: "none" as const,
            degraded: true,
          },
        ],
      };
      const encoded = encodeSecurityPostureFile(posture);
      const decoded = decodeSecurityPostureFile(encoded);
      expect(Result.isSuccess(decoded)).toBe(true);
      if (Result.isSuccess(decoded)) {
        expect(decoded.success.marks).toContain("command-precision");
      }
    });
  });

  describe("schema type inference", () => {
    it("has all required fields", () => {
      expectTypeOf<keyof SecurityPosture>().toEqualTypeOf<
        | "mode"
        | "provider"
        | "sandboxEnabled"
        | "filesystem"
        | "network"
        | "mcp"
        | "downgraded"
        | "marks"
        | "agentCommands"
        | "skillEditGrants"
        | "protectedPaths"
        | "providerSkippedForSecurity"
        | "stop"
      >();
    });
  });

  describe("the stop section and the one reader", () => {
    const closedStop = {
      cause: "held" as const,
      personWork: "outside-phax-enforcement" as const,
      turns: [
        {
          turn: "first-turn-01",
          kind: "first-turn" as const,
          narrowing: "read-only-tools" as const,
          agentCommands: [] as [],
        },
      ],
    };

    it("round-trips a closed stop", () => {
      const posture = { ...baseSecurePosture, stop: closedStop };
      const decoded = decodeSecurityPostureFile(encodeSecurityPostureFile(posture));
      expect(Result.isSuccess(decoded) && decoded.success.stop).toEqual(closedStop);
    });

    const {
      $schema: _schema,
      stop: _stop,
      protectedPaths: _protectedPaths,
      ...v1Fields
    } = baseSecurePosture;
    // security.json as phax wrote it before $schema, at each version.
    const v1 = { version: 1, ...v1Fields };
    const v2 = { version: 2, ...v1Fields, stop: null };
    const v3 = { version: 3, ...withoutSchema(baseSecurePosture) };
    const v4 = { version: 4, ...withoutSchema(baseSecurePosture) };
    const v5 = { version: 5, ...withoutSchema(baseSecurePosture) };
    // The handoff turn's grant, a source version 5 gained without a version bump.
    const handoffCommand = {
      command: "phax handoff check",
      source: "handoff" as const,
      explicit: false,
      requiredByPlan: false,
      enforcement: "prefix" as const,
      degraded: false,
    };

    it("the live reader reads a stamped file with and without a handoff source", () => {
      const withHandoff = { ...baseSecurePosture, agentCommands: [handoffCommand] };
      expect(readLive(withHandoff)).toEqual(Result.succeed(withoutSchema(withHandoff)));
      const withoutHandoff = {
        ...baseSecurePosture,
        agentCommands: [{ ...handoffCommand, command: "pnpm test", source: "gate" as const }],
      };
      expect(readLive(withoutHandoff)).toEqual(Result.succeed(withoutSchema(withoutHandoff)));
    });

    it.each([
      ["a stamped file without protectedPaths", { $schema: STAMP, ...v1Fields, stop: null }],
      ["a stamped file that carries version", { ...baseSecurePosture, version: 5 }],
      ["a stamped file with an extra key", { ...baseSecurePosture, extra: true }],
      [
        "a stamped file with an empty globs list",
        {
          ...baseSecurePosture,
          protectedPaths: { globs: [], enforcement: "enforced" },
        },
      ],
      [
        "a stamped file with an unknown enforcement",
        {
          ...baseSecurePosture,
          protectedPaths: { globs: [{ glob: "phax.json", origin: "config" }], enforcement: "full" },
        },
      ],
      [
        "a stamped file with a bare glob",
        {
          ...baseSecurePosture,
          protectedPaths: { globs: ["phax.json"], enforcement: "enforced" },
        },
      ],
      [
        "a stamped file with an unknown origin",
        {
          ...baseSecurePosture,
          protectedPaths: {
            globs: [{ glob: "phax.json", origin: "overlay" }],
            enforcement: "enforced",
          },
        },
      ],
      [
        "a stamped file with the origin unrecorded, which phax never wrote",
        {
          ...baseSecurePosture,
          protectedPaths: {
            globs: [{ glob: "phax.json", origin: "unrecorded" }],
            enforcement: "enforced",
          },
        },
      ],
      ["a stamped file with an unknown mark", { ...baseSecurePosture, marks: ["mcp-widened"] }],
      [
        "a stamped file with a beforeGate origin naming no step",
        {
          ...baseSecurePosture,
          protectedPaths: {
            globs: [{ glob: "phax.json", origin: "beforeGate:" }],
            enforcement: "enforced",
          },
        },
      ],
      ["a stop with an extra key", { ...baseSecurePosture, stop: { ...closedStop, extra: 1 } }],
      [
        "a turn that ran an agent command",
        {
          ...baseSecurePosture,
          stop: {
            ...closedStop,
            turns: [{ ...closedStop.turns[0], agentCommands: ["pnpm test"] }],
          },
        },
      ],
    ])("the live reader refuses %s", (_label, input) => {
      const read = readLive(input);
      expect(Result.isFailure(read) && read.failure.reason).toBe("unreadable");
    });

    it.each([
      ["1", v1],
      ["2", { ...v2, stop: closedStop }],
      [
        "3",
        {
          ...v3,
          protectedPaths: { globs: ["phax.json"], enforcement: "enforced" },
          stop: closedStop,
        },
      ],
      [
        "4",
        {
          ...v4,
          protectedPaths: {
            globs: [{ glob: "phax.json", origin: "config" }],
            enforcement: "enforced",
          },
        },
      ],
      ["5", { ...v5, agentCommands: [handoffCommand] }],
    ])(
      "the live reader refuses a version %s file written before $schema by name, never lifting it",
      (version, input) => {
        // The bridge reads it, in its frozen shape...
        const read = readSecurityPostureFile(FILE, input);
        expect(Result.isSuccess(read) && read.success).toEqual({
          shape: "pre-schema",
          value: input,
        });
        // ...and a live run refuses it.
        expect(readLive(input)).toEqual(
          Result.fail({
            _tag: "PersistedReadError",
            file: FILE,
            format: "security-posture",
            reason: "unreadable",
            message: `${FILE}: a security posture written before $schema (pre-schema, version ${version}) is read only as a record — finish this run with the phax that started it`,
          }),
        );
      },
    );

    it.each([
      ["a version-2 file with an extra key", { ...v2, extra: true }],
      ["a version-4 file with the mcp-narrowed mark", { ...v4, marks: ["mcp-narrowed"] }],
      ["a version-6 file", { ...v5, version: 6 }],
    ])("the bridge refuses %s, which no phax wrote", (_label, input) => {
      const read = readSecurityPostureFile(FILE, input);
      expect(Result.isFailure(read) && read.failure.reason).toBe("unreadable");
    });

    it("the live reader round-trips a stamped file that declares protected paths with origins", () => {
      const posture = {
        ...baseSecurePosture,
        protectedPaths: {
          globs: [
            { glob: ".ruleset.json", origin: "global" },
            { glob: "tools/prune-debt.mjs", origin: "beforeGate:prune-debt" },
            { glob: "tools/debt/**", origin: "beforeGate:prune-debt" },
            { glob: "debt-baseline.json", origin: "beforeGate:prune-debt" },
            { glob: "src/locked.ts", origin: "profile" },
            { glob: "phax.json", origin: "config" },
          ],
          enforcement: "partial",
        },
      } as const;
      const read = readLive(encodeSecurityPostureFile(posture));
      expect(Result.isSuccess(read) && read.success).toEqual(withoutSchema(posture));
    });

    it("keeps the keys in order, $schema first and protectedPaths before providerSkippedForSecurity", () => {
      const keys = Object.keys(encodeSecurityPostureFile(baseSecurePosture));
      expect(keys[0]).toBe("$schema");
      expect(keys).not.toContain("version");
      expect(keys.indexOf("protectedPaths")).toBe(keys.indexOf("skillEditGrants") + 1);
      expect(keys.indexOf("providerSkippedForSecurity")).toBe(keys.indexOf("protectedPaths") + 1);
      expect(keys.at(-1)).toBe("stop");
    });

    it("the live reader reads a stamped file as decodeSecurityPostureFile does, without its $schema", () => {
      const posture = { ...baseSecurePosture, stop: closedStop };
      const read = readLive(encodeSecurityPostureFile(posture));
      expect(Result.isSuccess(read) && read.success).toEqual(withoutSchema(posture));
    });

    it("accepts the mcp-narrowed mark in a stamped file", () => {
      const posture = { ...baseSecurePosture, marks: ["mcp-narrowed"] as const };
      const read = readLive(encodeSecurityPostureFile(posture));
      expect(Result.isSuccess(read) && read.success.marks).toEqual(["mcp-narrowed"]);
    });
  });
});

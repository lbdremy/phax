import { Effect, Result } from "effect";
import { describe, expect, it } from "vitest";
import { aggregateVerifiedSurfaces } from "../../src/app/gateAttribution.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import {
  encodeGateAttributionFile,
  type GateAttribution,
} from "../../src/schemas/gateAttribution.js";
import type { BeforeGatelessAttribution } from "../../src/schemas/gateTimeLift.js";
import {
  currentSchemaUrl,
  readGateAttributionFile,
  withSchemaUrl,
} from "../../src/schemas/persisted.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";

const runPath = "/fake/runs/my-run";

const UNKNOWN = { kind: "unknown" } as const;
const NOT_RUN = { kind: "not-run" } as const;
const MEASURED = {
  kind: "measured",
  startedAt: "2026-11-23T10:00:00.000Z",
  durationMs: 1200,
} as const;
/** An attempt that ran no before-gate step and so no gate-write check. */
const NO_BEFORE_GATE = { beforeGate: [], gateWrites: null } as const;

describe("aggregateVerifiedSurfaces", () => {
  it("unions verified surfaces across phases", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(
      `${runPath}/phase-01/gate-attribution.json`,
      JSON.stringify({
        phase: "phase-01",
        steps: [{ command: "pnpm format", surface: "local", result: "pass" }],
      }),
    );
    fakeFs.impl.setFile(
      `${runPath}/phase-02/gate-attribution.json`,
      JSON.stringify({
        phase: "phase-02",
        steps: [{ command: "pnpm build", surface: "product", result: "pass" }],
      }),
    );

    const result = await Effect.runPromise(
      aggregateVerifiedSurfaces(runPath, ["phase-01", "phase-02"]).pipe(
        Effect.provide(fakeFs.layer),
      ),
    );

    expect(result).toEqual(["local", "product"]);
  });

  it("reads an attribution phax writes ($schema) beside one recorded before $schema", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(
      `${runPath}/phase-01/gate-attribution.json`,
      JSON.stringify(
        withSchemaUrl("gate-attribution", {
          phase: "phase-01",
          time: MEASURED,
          ...NO_BEFORE_GATE,
          steps: [{ command: "pnpm lint", surface: "structural", result: "pass", time: MEASURED }],
          protectedPaths: null,
        }),
      ),
    );
    // Pre-schema: no $schema and no version, as 0.16.0 wrote it.
    fakeFs.impl.setFile(
      `${runPath}/phase-02/gate-attribution.json`,
      JSON.stringify({
        phase: "phase-02",
        steps: [{ command: "pnpm build", surface: "product", result: "pass" }],
      }),
    );

    const result = await Effect.runPromise(
      aggregateVerifiedSurfaces(runPath, ["phase-01", "phase-02"]).pipe(
        Effect.provide(fakeFs.layer),
      ),
    );

    expect(result).toEqual(["product", "structural"]);
  });

  it("skips phases with a missing attribution file", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(
      `${runPath}/phase-01/gate-attribution.json`,
      JSON.stringify({
        phase: "phase-01",
        steps: [{ command: "pnpm format", surface: "local", result: "pass" }],
      }),
    );

    const result = await Effect.runPromise(
      aggregateVerifiedSurfaces(runPath, ["phase-01", "phase-02"]).pipe(
        Effect.provide(fakeFs.layer),
      ),
    );

    expect(result).toEqual(["local"]);
  });

  it("skips phases with an undecodable attribution file", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(`${runPath}/phase-01/gate-attribution.json`, "not json");

    const result = await Effect.runPromise(
      aggregateVerifiedSurfaces(runPath, ["phase-01"]).pipe(Effect.provide(fakeFs.layer)),
    );

    expect(result).toEqual([]);
  });

  it("leaves acceptance off the run when a later phase skipped the step another one verified", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(
      `${runPath}/phase-02/gate-attribution.json`,
      JSON.stringify(
        withSchemaUrl("gate-attribution", {
          phase: "phase-02",
          time: MEASURED,
          ...NO_BEFORE_GATE,
          steps: [
            { command: "pnpm test", surface: "local", result: "pass", time: MEASURED },
            {
              command: "node tools/oracles.mjs",
              surface: "acceptance",
              result: "pass",
              time: MEASURED,
            },
          ],
          protectedPaths: null,
        }),
      ),
    );
    fakeFs.impl.setFile(
      `${runPath}/phase-03/gate-attribution.json`,
      JSON.stringify(
        withSchemaUrl("gate-attribution", {
          phase: "phase-03",
          time: MEASURED,
          ...NO_BEFORE_GATE,
          steps: [
            { command: "pnpm test", surface: "local", result: "pass", time: MEASURED },
            {
              command: "node tools/oracles.mjs",
              surface: "acceptance",
              result: "skipped",
              time: NOT_RUN,
            },
          ],
          protectedPaths: null,
        }),
      ),
    );

    const result = await Effect.runPromise(
      aggregateVerifiedSurfaces(runPath, ["phase-02", "phase-03"]).pipe(
        Effect.provide(fakeFs.layer),
      ),
    );

    expect(result).toEqual(["local"]);
  });

  it("returns an empty set for no phases", async () => {
    const fakeFs = makeFakeFileSystem();

    const result = await Effect.runPromise(
      aggregateVerifiedSurfaces(runPath, []).pipe(Effect.provide(fakeFs.layer)),
    );

    expect(result).toEqual([]);
  });
});

describe("readGateAttributionFile", () => {
  it("round-trips a current attribution that passed and one that failed the check", () => {
    const steps = [
      { command: "pnpm test", surface: "local" as const, result: "pass" as const, time: MEASURED },
    ];
    const pass: GateAttribution = {
      phase: "phase-01",
      time: MEASURED,
      ...NO_BEFORE_GATE,
      steps,
      protectedPaths: { result: "pass", changes: [], time: MEASURED },
    };
    const fail: GateAttribution = {
      phase: "phase-02",
      time: MEASURED,
      ...NO_BEFORE_GATE,
      steps,
      protectedPaths: {
        result: "fail",
        changes: [{ path: "phax.json", kind: "edited", entry: "phax.json" }],
        time: MEASURED,
      },
    };
    for (const attribution of [pass, fail]) {
      const written = JSON.parse(
        JSON.stringify(encodeGateAttributionFile(withSchemaUrl("gate-attribution", attribution))),
      );
      expect(written.$schema).toBe(currentSchemaUrl("gate-attribution"));
      expect(Object.keys(written)).toEqual([
        "$schema",
        "phase",
        "time",
        "beforeGate",
        "steps",
        "gateWrites",
        "protectedPaths",
      ]);
      expect(readGateAttributionFile("gate-attribution.json", written)).toEqual(
        Result.succeed(attribution),
      );
    }
  });

  it("round-trips the before-gate steps of an attempt and its gate-write check", () => {
    const tree = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
    const blob = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391";
    const attribution: GateAttribution = {
      phase: "phase-01",
      time: MEASURED,
      beforeGate: [
        {
          id: "fmt",
          command: "pnpm format",
          exitCode: 0,
          changed: ["src/totals.ts"],
          time: MEASURED,
          outcome: "pass",
        },
        {
          id: "prune-debt",
          command: ["node tools/prune-debt.mjs", "pnpm exec oxfmt debt-baseline.json"],
          exitCode: 0,
          changed: ["debt-baseline.json", "old-baseline.json"],
          time: MEASURED,
          outcome: "accepted",
          treeBefore: tree,
          written: [
            { path: "debt-baseline.json", blob },
            { path: "old-baseline.json", blob: null },
          ],
        },
      ],
      steps: [{ command: "node gen-check.mjs", surface: "local", result: "fail", time: MEASURED }],
      gateWrites: { result: "fail", command: "node gen-check.mjs", changed: ["src/generated.ts"] },
      protectedPaths: { result: "pass", changes: [], time: MEASURED },
    };
    const written = JSON.parse(
      JSON.stringify(encodeGateAttributionFile(withSchemaUrl("gate-attribution", attribution))),
    );
    expect(readGateAttributionFile("gate-attribution.json", written)).toEqual(
      Result.succeed(attribution),
    );
  });

  it("refuses a writer's tree that is not a full object id, naming the field", () => {
    const read = readGateAttributionFile(
      "phase-01/gate-attribution.json",
      withSchemaUrl("gate-attribution", {
        phase: "phase-01",
        time: MEASURED,
        beforeGate: [
          {
            id: "prune-debt",
            command: "node tools/prune-debt.mjs",
            exitCode: 0,
            changed: [],
            time: MEASURED,
            outcome: "accepted",
            treeBefore: "HEAD",
            written: [],
          },
        ],
        steps: [],
        gateWrites: null,
        protectedPaths: null,
      }),
    );
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isFailure(read)) expect(read.failure.message).toMatch(/\btreeBefore\b/);
  });

  it("refuses a failed check that lists no change", () => {
    const read = readGateAttributionFile(
      "gate-attribution.json",
      withSchemaUrl("gate-attribution", {
        phase: "phase-01",
        time: MEASURED,
        ...NO_BEFORE_GATE,
        steps: [],
        protectedPaths: { result: "fail", changes: [], time: MEASURED },
      }),
    );
    expect(Result.isFailure(read)).toBe(true);
  });

  it("refuses a current-stamp attribution whose step has no time, naming the time field", () => {
    const read = readGateAttributionFile(
      "phase-01/gate-attribution.json",
      withSchemaUrl("gate-attribution", {
        phase: "phase-01",
        time: MEASURED,
        ...NO_BEFORE_GATE,
        steps: [{ command: "pnpm test", surface: "local", result: "pass" }],
        protectedPaths: null,
      }),
    );
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isFailure(read)) {
      expect(read.failure.message).toContain("phase-01/gate-attribution.json");
      expect(read.failure.message).toMatch(/\btime\b/);
    }
  });

  it("refuses a skipped acceptance step with a measured time and a run one with not-run", () => {
    const configured = { command: "pnpm test", surface: "local", result: "pass", time: MEASURED };
    const refusedSteps = [
      { command: "node oracles.mjs", surface: "acceptance", result: "skipped", time: MEASURED },
      { command: "node oracles.mjs", surface: "acceptance", result: "pass", time: NOT_RUN },
      { command: "node oracles.mjs", surface: "acceptance", result: "fail", time: NOT_RUN },
      { command: "pnpm lint", surface: "local", result: "pass", time: NOT_RUN },
    ];
    for (const step of refusedSteps) {
      const read = readGateAttributionFile(
        "gate-attribution.json",
        withSchemaUrl("gate-attribution", {
          phase: "phase-01",
          time: MEASURED,
          ...NO_BEFORE_GATE,
          steps: [configured, step],
          protectedPaths: null,
        }),
      );
      expect(Result.isFailure(read), JSON.stringify(step)).toBe(true);
    }
  });

  it("reads a 0.33.0 attribution with its times unknown and a skipped acceptance step not-run", () => {
    const read = readGateAttributionFile("phase-02/gate-attribution.json", {
      $schema: schemaUrl("gate-attribution", "0.33.0"),
      phase: "phase-02",
      steps: [
        { command: "pnpm test", surface: "local", result: "pass" },
        { command: "node oracles.mjs", surface: "acceptance", result: "skipped" },
      ],
      protectedPaths: { result: "pass", changes: [] },
    });
    expect(read).toEqual(
      Result.succeed({
        phase: "phase-02",
        time: UNKNOWN,
        ...NO_BEFORE_GATE,
        steps: [
          { command: "pnpm test", surface: "local", result: "pass", time: UNKNOWN },
          { command: "node oracles.mjs", surface: "acceptance", result: "skipped", time: NOT_RUN },
        ],
        protectedPaths: { result: "pass", changes: [], time: UNKNOWN },
      }),
    );
  });

  it("reads a 0.43.0 attribution with its times kept, no before-gate step and no gate-write check", () => {
    const steps = [
      { command: "pnpm test", surface: "local", result: "pass", time: MEASURED },
      { command: "node oracles.mjs", surface: "acceptance", result: "skipped", time: NOT_RUN },
    ] as const;
    const protectedPaths = { result: "pass", changes: [], time: MEASURED } as const;
    const read = readGateAttributionFile("phase-02/gate-attribution.json", {
      $schema: schemaUrl("gate-attribution", "0.43.0"),
      phase: "phase-02",
      time: MEASURED,
      steps,
      protectedPaths,
    });
    expect(read).toEqual(
      Result.succeed({
        phase: "phase-02",
        time: MEASURED,
        beforeGate: [],
        steps,
        gateWrites: null,
        protectedPaths,
      }),
    );
  });

  it("refuses a 0.43.0 attribution whose step has no time", () => {
    const read = readGateAttributionFile("phase-02/gate-attribution.json", {
      $schema: schemaUrl("gate-attribution", "0.43.0"),
      phase: "phase-02",
      time: MEASURED,
      steps: [{ command: "pnpm test", surface: "local", result: "pass" }],
      protectedPaths: null,
    });
    expect(Result.isFailure(read)).toBe(true);
  });

  it("reads a 0.45.0 attribution with string commands as it is", () => {
    const attribution = {
      phase: "phase-02",
      time: MEASURED,
      beforeGate: [
        {
          id: "fmt",
          command: "pnpm format",
          exitCode: 0,
          changed: [],
          time: MEASURED,
          outcome: "pass",
        },
        {
          id: "prune",
          command: ["node tools/prune.mjs", "pnpm exec oxfmt baseline.json"],
          exitCode: 1,
          changed: [],
          time: MEASURED,
          outcome: "fail",
        },
      ],
      steps: [{ command: "pnpm test", surface: "local", result: "fail", time: MEASURED }],
      gateWrites: { result: "fail", command: "pnpm test", changed: ["src/generated.ts"] },
      protectedPaths: null,
    } as const;
    const read = readGateAttributionFile("phase-02/gate-attribution.json", {
      $schema: schemaUrl("gate-attribution", "0.45.0"),
      ...attribution,
    });
    expect(read).toEqual(Result.succeed(attribution));
  });

  it("refuses a 0.45.0 attribution that records a pipe: that shape had none", () => {
    const read = readGateAttributionFile("phase-02/gate-attribution.json", {
      $schema: schemaUrl("gate-attribution", "0.45.0"),
      phase: "phase-02",
      time: MEASURED,
      beforeGate: [],
      steps: [
        {
          command: { pipe: ["pnpm test --reporter=json", "node judge.mjs"], exit: "last" },
          surface: "local",
          result: "pass",
          time: MEASURED,
        },
      ],
      gateWrites: null,
      protectedPaths: null,
    });
    expect(Result.isFailure(read)).toBe(true);
  });

  it("reads a current attribution with a pipe at every command path, under the current stamp", () => {
    const attribution: GateAttribution = {
      phase: "phase-01",
      time: MEASURED,
      beforeGate: [
        {
          id: "lint-report",
          command: {
            pipe: ["pnpm exec oxlint --format json", "node lint-judge.mjs"],
            exit: "last",
          },
          exitCode: 0,
          changed: [],
          time: MEASURED,
          outcome: "pass",
        },
        {
          id: "prune",
          command: [
            { pipe: ["node list-debt.mjs", "node prune-debt.mjs"], exit: "first-failure" },
            "pnpm exec oxfmt debt-baseline.json",
          ],
          exitCode: 0,
          changed: [],
          time: MEASURED,
          outcome: "pass",
        },
      ],
      steps: [
        {
          command: { pipe: ["pnpm test --reporter=json", "node test-judge.mjs"], exit: "last" },
          surface: "local",
          result: "fail",
          time: MEASURED,
        },
      ],
      gateWrites: {
        result: "fail",
        command: { pipe: ["node gen.mjs", "node gen-check.mjs"], exit: "first-failure" },
        changed: ["src/generated.ts"],
      },
      protectedPaths: null,
    };
    const written = JSON.parse(
      JSON.stringify(encodeGateAttributionFile(withSchemaUrl("gate-attribution", attribution))),
    );
    expect(written.$schema).toBe(currentSchemaUrl("gate-attribution"));
    expect(written.$schema).toBe(schemaUrl("gate-attribution", "0.46.0"));
    expect(readGateAttributionFile("gate-attribution.json", written)).toEqual(
      Result.succeed(attribution),
    );
  });

  it.each([
    [
      "a pipe of one command",
      { pipe: ["pnpm test"], exit: "last" },
      "steps[0].command.pipe[1]: is missing",
    ],
    [
      "a pipe of three commands",
      { pipe: ["a", "b", "c"], exit: "last" },
      "steps[0].command.pipe[2]: is unexpected, expected: 0 | 1",
    ],
    [
      "an empty command",
      { pipe: ["pnpm test", ""], exit: "last" },
      'steps[0].command.pipe[1]: Expected a non empty string, actual ""',
    ],
    ["a pipe without its exit", { pipe: ["a", "b"] }, "steps[0].command.exit: is missing"],
    [
      "an exit of any",
      { pipe: ["a", "b"], exit: "any" },
      'steps[0].command.exit: Expected "last" | "first-failure", actual "any"',
    ],
    [
      "an extra key",
      { pipe: ["a", "b"], exit: "last", shell: true },
      'steps[0].command.shell: is unexpected, expected: "pipe" | "exit"',
    ],
  ])("refuses %s in a current attribution, naming the field", (_label, command, refusal) => {
    const read = readGateAttributionFile(
      "phase-01/gate-attribution.json",
      withSchemaUrl("gate-attribution", {
        phase: "phase-01",
        time: MEASURED,
        beforeGate: [],
        steps: [{ command, surface: "local", result: "pass", time: MEASURED }],
        gateWrites: null,
        protectedPaths: null,
      }),
    );
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isFailure(read)) {
      expect(read.failure.message).toBe(`phase-01/gate-attribution.json: ${refusal}`);
    }
  });

  const change = { path: "phax.json", kind: "edited", entry: "phax.json" };
  const olderStamps: ReadonlyArray<{
    readonly stamp: string;
    readonly document: Record<string, unknown>;
    readonly expected: BeforeGatelessAttribution;
  }> = [
    {
      stamp: "pre-schema",
      document: {
        phase: "phase-01",
        steps: [
          { command: "pnpm test", surface: "local", result: "pass" },
          { command: "pnpm build", surface: "product", result: "fail" },
        ],
      },
      expected: {
        phase: "phase-01",
        time: UNKNOWN,
        steps: [
          { command: "pnpm test", surface: "local", result: "pass", time: UNKNOWN },
          { command: "pnpm build", surface: "product", result: "fail", time: UNKNOWN },
        ],
        protectedPaths: null,
      },
    },
    ...["0.17.0", "0.20.0"].map((release) => ({
      stamp: release,
      document: {
        $schema: schemaUrl("gate-attribution", release),
        phase: "phase-01",
        steps: [{ command: "pnpm test", surface: "local", result: "pass" }],
      },
      expected: {
        phase: "phase-01",
        time: UNKNOWN,
        steps: [{ command: "pnpm test", surface: "local", result: "pass", time: UNKNOWN }],
        protectedPaths: null,
      } satisfies BeforeGatelessAttribution,
    })),
    {
      stamp: "0.21.0",
      document: {
        $schema: schemaUrl("gate-attribution", "0.21.0"),
        phase: "phase-01",
        steps: [
          { command: "pnpm test", surface: "local", result: "pass" },
          { command: "node ./audit.mjs", surface: "structural", result: "refused" },
        ],
      },
      expected: {
        phase: "phase-01",
        time: UNKNOWN,
        steps: [
          { command: "pnpm test", surface: "local", result: "pass", time: UNKNOWN },
          { command: "node ./audit.mjs", surface: "structural", result: "refused", time: UNKNOWN },
        ],
        protectedPaths: null,
      },
    },
    {
      stamp: "0.26.0",
      document: {
        $schema: schemaUrl("gate-attribution", "0.26.0"),
        phase: "phase-02",
        steps: [
          { command: "pnpm test", surface: "local", result: "pass" },
          { command: "node oracles.mjs", surface: "oracle", result: "skipped" },
        ],
      },
      expected: {
        phase: "phase-02",
        time: UNKNOWN,
        steps: [
          { command: "pnpm test", surface: "local", result: "pass", time: UNKNOWN },
          { command: "node oracles.mjs", surface: "acceptance", result: "skipped", time: NOT_RUN },
        ],
        protectedPaths: null,
      },
    },
    {
      stamp: "0.31.0",
      document: {
        $schema: schemaUrl("gate-attribution", "0.31.0"),
        phase: "phase-02",
        steps: [
          { command: "pnpm test", surface: "local", result: "pass" },
          { command: "node oracles.mjs", surface: "oracle", result: "pass" },
        ],
        protectedPaths: { result: "pass", changes: [] },
      },
      expected: {
        phase: "phase-02",
        time: UNKNOWN,
        steps: [
          { command: "pnpm test", surface: "local", result: "pass", time: UNKNOWN },
          { command: "node oracles.mjs", surface: "acceptance", result: "pass", time: UNKNOWN },
        ],
        protectedPaths: { result: "pass", changes: [], time: UNKNOWN },
      },
    },
    {
      stamp: "0.33.0",
      document: {
        $schema: schemaUrl("gate-attribution", "0.33.0"),
        phase: "phase-02",
        steps: [
          { command: "pnpm test", surface: "local", result: "pass" },
          { command: "node oracles.mjs", surface: "acceptance", result: "skipped" },
        ],
        protectedPaths: { result: "fail", changes: [change] },
      },
      expected: {
        phase: "phase-02",
        time: UNKNOWN,
        steps: [
          { command: "pnpm test", surface: "local", result: "pass", time: UNKNOWN },
          { command: "node oracles.mjs", surface: "acceptance", result: "skipped", time: NOT_RUN },
        ],
        protectedPaths: {
          result: "fail",
          changes: [{ path: "phax.json", kind: "edited", entry: "phax.json" }],
          time: UNKNOWN,
        },
      },
    },
  ];

  it.each(olderStamps)(
    "reads a $stamp attribution with every time unknown, a skipped acceptance step not-run",
    ({ document, expected }) => {
      expect(readGateAttributionFile("gate-attribution.json", document)).toEqual(
        Result.succeed({ ...expected, ...NO_BEFORE_GATE }),
      );
    },
  );
});

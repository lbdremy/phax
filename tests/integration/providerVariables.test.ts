// The provider variables at the boundary (env-at-the-boundary):
//   ac-provider-vars: CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME come from the runner's
//     environment, decoded by the command's env source, never from the process environment; an
//     empty one falls back to the user's home.
//   ac-command-help: run, shell and completions name exactly the variables each reads.
//   ac-json-schema-env: their --json-schema env holds those variables, and every catalogue entry
//     equals the command's own --json-schema answer.
import { join } from "node:path";
import { Effect } from "effect";
import * as Schema from "effect/Schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  defineCommand,
  reject,
  strip,
  withoutSteps,
} from "../../src/cli/commandLibrary/contract/index.js";
import { makeProviderStoreRootsLayer } from "../../src/infra/providerStoreRoots.js";
import { ProviderStoreRoots } from "../../src/ports/providerStores.js";
import { ProviderVariables } from "../../src/schemas/providerVariables.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { phaxCall, runnerCall } from "../helpers/runnerCall.js";

/** A command declaring the shared provider variables, answering the store roots it resolves. */
const rootsCommand = defineCommand({
  name: "roots",
  summary: "Answer the provider store roots",
  input: { env: strip(ProviderVariables) },
  output: reject(
    Schema.Struct({
      claude: Schema.NullOr(Schema.String),
      codex: Schema.NullOr(Schema.String),
      vibeAcceptEditsOverride: Schema.NullOr(Schema.String),
      vibeConfig: Schema.NullOr(Schema.String),
    }),
  ),
  exits: {},
  next: {},
  answers: withoutSteps("Nothing follows."),
  run: ({ input }) =>
    Effect.gen(function* () {
      return yield* ProviderStoreRoots;
    }).pipe(Effect.provide(makeProviderStoreRootsLayer(input.env))),
});

/** A JSON answer's field, read without a type assertion. */
const field = (value: unknown, key: string): unknown => Reflect.get(Object(value), key);

/** The property names of a command's `--json-schema` env, sorted. */
const envKeys = (contract: unknown): ReadonlyArray<string> =>
  Object.keys(Object(field(field(contract, "env"), "properties"))).toSorted();

describe("ac-provider-vars: the provider store roots come from the runner's variables", () => {
  let home: ReturnType<typeof isolatePhaxHome>;

  beforeEach(() => {
    home = isolatePhaxHome();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    home.restore();
  });

  it("reads CODEX_HOME and VIBE_HOME from the runner's env, and an empty CLAUDE_CONFIG_DIR falls back to HOME", async () => {
    vi.stubEnv("CODEX_HOME", "/other");

    const result = await runnerCall([rootsCommand], ["roots", "--json"], {
      env: { CODEX_HOME: "/tmp/codex", CLAUDE_CONFIG_DIR: "", VIBE_HOME: "/tmp/vibe" },
    });

    expect(result.code).toBe(0);
    expect(JSON.parse(result.out)).toEqual({
      claude: join(home.home, ".claude"),
      codex: "/tmp/codex",
      vibeAcceptEditsOverride: "/tmp/vibe/agents/accept-edits.toml",
      vibeConfig: "/tmp/vibe/config.toml",
    });
  });
});

/** The help's environment lines: the library writes one, before the examples. */
const environmentLines = (lines: ReadonlyArray<string>): ReadonlyArray<string> =>
  lines.filter((line) => line.startsWith("environment:"));

describe("ac-command-help: each command's help names the variables it reads", () => {
  it("run's help names PHAX_HOME and the three provider variables", async () => {
    const result = await phaxCall(["run", "--help"]);

    expect(result.code).toBe(0);
    expect(environmentLines(result.outLines)).toEqual([
      "environment: PHAX_HOME, CLAUDE_CONFIG_DIR, CODEX_HOME, VIBE_HOME",
    ]);
  });

  it("shell's help names PHAX_HOME and SHELL", async () => {
    const result = await phaxCall(["shell", "--help"]);

    expect(result.code).toBe(0);
    expect(environmentLines(result.outLines)).toEqual(["environment: PHAX_HOME, SHELL"]);
  });

  it("completions' help has no environment line", async () => {
    const result = await phaxCall(["completions", "--help"]);

    expect(result.code).toBe(0);
    expect(environmentLines(result.outLines)).toEqual([]);
  });
});

describe("ac-json-schema-env: --json-schema's env", () => {
  it("run's env holds PHAX_HOME and the three provider variables, with their descriptions", async () => {
    const result = await phaxCall(["run", "--json-schema"]);

    expect(result.code).toBe(0);
    const contract: unknown = JSON.parse(result.out);
    expect(envKeys(contract)).toEqual([
      "CLAUDE_CONFIG_DIR",
      "CODEX_HOME",
      "PHAX_HOME",
      "VIBE_HOME",
    ]);
    const properties = field(field(contract, "env"), "properties");
    expect(field(properties, "CODEX_HOME")).toMatchObject({
      description: "Codex's home, where phax reads its session store (default: ~/.codex)",
    });
  });

  it("shell's env holds PHAX_HOME and SHELL, none required", async () => {
    const result = await phaxCall(["shell", "--json-schema"]);

    expect(result.code).toBe(0);
    const contract: unknown = JSON.parse(result.out);
    expect(envKeys(contract)).toEqual(["PHAX_HOME", "SHELL"]);
    expect(field(contract, "env")).toMatchObject({ required: [] });
  });

  it("completions' env is null", async () => {
    const result = await phaxCall(["completions", "--json-schema"]);

    expect(result.code).toBe(0);
    expect(field(JSON.parse(result.out), "env")).toBeNull();
  });

  it("every catalogue entry equals the command's own --json-schema answer", async () => {
    const whole = await phaxCall(["--json-schema"]);

    expect(whole.code).toBe(0);
    const entries: unknown = field(JSON.parse(whole.out), "commands");
    expect(Array.isArray(entries)).toBe(true);
    for (const entry of Array.isArray(entries) ? entries : []) {
      const name: unknown = field(entry, "name");
      const words = Array.isArray(name) ? name.map(String) : [];
      const own = await phaxCall([...words, "--json-schema"]);
      expect(own.code, words.join(" ")).toBe(0);
      expect(JSON.parse(own.out), words.join(" ")).toEqual(entry);
    }
  });
});

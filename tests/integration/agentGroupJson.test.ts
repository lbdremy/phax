import { unfilteredRouting } from "../../src/domain/routing/resolve.js";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as Schema from "effect/Schema";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { phaxHomeFile } from "../../src/domain/phaxHome.js";
import {
  makeAgentGroup,
  makeAgentResolveCommand,
  REAL_AGENT_LAYERS,
} from "../../src/cli/definitions/agent.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import { resolvedModel } from "../helpers/resolution.js";
import type { ThinkingLevel } from "../../src/domain/routing/types.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NextStep } from "../../src/schemas/nextStep.js";
import { declaredSteps } from "../helpers/declaredSteps.js";
import { runnerCall } from "../helpers/runnerCall.js";

vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

// The `agent` group through the command runner, over a real file system rooted in the temporary
// PHAX home (the module-level paths of ~/.phax and ~/.vibe point there) and a fake Shell: no probe
// runs a real executable and no real ~/.phax, ~/.claude, ~/.codex or ~/.vibe is read.
//   ac-json-every-command, ac-versioned-stable, ac-text-unchanged, ac-error-sentence, ac-written
//   and ac-groups.

const MESSAGE_KINDS = ["note", "written", "error", "refused", "defect"];
const DIGEST = /^sha256:[0-9a-f]{64}$/;

interface WrittenFile {
  readonly path: string;
  readonly format: string | null;
  readonly digest: string;
}

/** The group over a fake Shell that finds claude and vibe, and not codex. */
function group() {
  const shell = makeFakeShell();
  for (const [executable, available] of [
    ["claude", true],
    ["vibe", true],
    ["codex", false],
  ] as const) {
    shell.impl.setResponse(`${executable} --version`, {
      exitCode: available ? 0 : 1,
      stdout: "",
      stderr: "",
    });
  }
  return makeAgentGroup({ shell: shell.layer, fileSystem: NodeFileSystemLayer });
}

function call(argv: ReadonlyArray<string>) {
  return runnerCall([group()], ["agent", ...argv]);
}

function sha256(path: string): string {
  return `sha256:${createHash("sha256").update(readFileSync(path)).digest("hex")}`;
}

function messageKinds(errLines: ReadonlyArray<string>): ReadonlyArray<string> {
  return errLines.map((line) => (JSON.parse(line) as { kind: string }).kind);
}

function removeBackups(path: string): void {
  const dir = dirname(path);
  for (const name of readdirSync(dir)) {
    if (name.includes(".phax-backup-")) rmSync(`${dir}/${name}`);
  }
}

// The default phax home's files under the isolated user home: the calls hand no PHAX_HOME.
const homeFile = (name: "providers.json" | "model-routing.json"): string =>
  phaxHomeFile(phaxHomeOf({}), name);

beforeEach(() => {
  for (const path of [homeFile("providers.json"), homeFile("model-routing.json")]) {
    rmSync(path, { force: true });
    mkdirSync(dirname(path), { recursive: true });
    removeBackups(path);
  }
});

const decodeProbe = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ next: Schema.Array(NextStep) })),
);
const decodeSetup = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      enabled: Schema.Array(Schema.String),
      disabled: Schema.Array(Schema.String),
    }),
  ),
);

describe("agent --json", () => {
  it.each([
    ["models", ["models"]],
    ["resolve", ["resolve", "--model", "claude-sonnet-4-6", "--effort", "medium"]],
    ["probe", ["probe"]],
    ["setup providers", ["setup", "providers", "--dry-run"]],
  ])("%s answers one indented JSON value and only message lines on stderr", async (_, argv) => {
    const result = await call([...argv, "--json"]);
    expect(result.code).toBe(0);
    expect(result.out.endsWith("}\n")).toBe(true);
    const value: unknown = JSON.parse(result.out);
    expect(result.out).toBe(`${JSON.stringify(value, null, 2)}\n`);
    for (const kind of messageKinds(result.errLines)) expect(MESSAGE_KINDS).toContain(kind);
  });

  it("probe answers each provider's availability and whether config enables it", async () => {
    const result = await call(["probe", "--json"]);
    expect(JSON.parse(result.out)).toEqual({
      providers: [
        { provider: "claude-code", available: true, enabled: true },
        { provider: "mistral-vibe", available: true, enabled: false },
        { provider: "codex-cli", available: false, enabled: false },
      ],
      next: declaredSteps("agent probe", { differs: true }),
    });
  });

  // The fake shell finds claude and vibe, and not codex.
  it.each([
    [
      "an installed provider that the file turns off, which stays off",
      { "claude-code": true, "mistral-vibe": false, "codex-cli": false },
      { matches: true },
    ],
    [
      "an enabled provider that is not installed",
      { "claude-code": true, "mistral-vibe": false, "codex-cli": true },
      { "enabled-missing": true },
    ],
  ])("probe suggests what the setup would change: %s", async (_name, enabled, state) => {
    const providers = Object.fromEntries(
      Object.entries(DEFAULT_PROVIDER_CONFIG.providers).map(([provider, entry]) => [
        provider,
        { ...entry, enabled: new Map(Object.entries(enabled)).get(provider) },
      ]),
    );
    writeFileSync(homeFile("providers.json"), JSON.stringify({ providers }));
    const answer = decodeProbe((await call(["probe", "--json"])).out);
    expect(answer.next).toEqual(declaredSteps("agent probe", state));

    // Following the step shows a change, and a probe with no step is one no setup would change.
    const [argv = ["phax", "agent", "setup", "providers", "--prune", "--dry-run"]] =
      answer.next.flatMap((step) => (step.argv === null ? [] : [step.argv]));
    const setup = decodeSetup((await call([...argv.slice(2), "--json"])).out);
    expect(setup.enabled.concat(setup.disabled)).toHaveLength(answer.next.length);
  });

  it("probe prints today's text without --json", async () => {
    const result = await call(["probe"]);
    expect(result.code).toBe(0);
    expect(result.out).toContain("  claude-code: available\n");
    expect(result.out).toContain("  codex-cli: unavailable (disabled in config)\n");
  });
});

describe("agent resolve --json", () => {
  // A request whose selection carries a thinking level, and one whose selection carries none.
  const REQUESTS: ReadonlyArray<readonly [string, ThinkingLevel]> = [
    ["claude-sonnet-4-6", "medium"],
    ["claude-sonnet-4-6", "none"],
    ["claude-haiku-4-5", "off"],
    ["claude-opus-4-6", "max"],
  ];

  it.each(REQUESTS)(
    "writes JSON.stringify of the resolution for %s @ %s",
    async (model, effort) => {
      const expected = resolvedModel(
        { model, effort },
        DEFAULT_MODEL_ROUTING,
        DEFAULT_PROVIDER_CONFIG,
        unfilteredRouting("catalog-preflight"),
      );
      const result = await call(["resolve", "--model", model, "--effort", effort, "--json"]);
      expect(result.code).toBe(0);
      expect(result.out).toBe(`${JSON.stringify(expected, null, 2)}\n`);
    },
  );

  it("encodes a resolution with no thinking level, or with skipped providers, as stringify does", () => {
    // The default catalog always selects a thinking level, so the absent key is checked on the
    // contract itself, with the key order of the resolver's objects.
    const contract = makeAgentResolveCommand(REAL_AGENT_LAYERS).output.contract as Schema.Codec<
      unknown,
      unknown
    >;
    const base = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "medium" },
      DEFAULT_MODEL_ROUTING,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    const { thinking: _thinking, ...selected } = base.selected;
    const resolutions = [
      { ...base, selected },
      {
        ...base,
        reason: `${base.reason} Skipped for security.`,
        skippedForSecurity: [{ provider: "codex-cli", reason: "network" }],
      },
    ];
    for (const resolution of resolutions) {
      expect(JSON.stringify(Schema.encodeUnknownSync(contract)(resolution), null, 2)).toBe(
        JSON.stringify(resolution, null, 2),
      );
    }
    expect("thinking" in selected).toBe(false);
  });

  it("keeps today's sentence and exit 2 for an effort just outside the levels", async () => {
    const sentence =
      "`ultrax` is not an effort level\nhelp: give one of `none`, `off`, `low`, `medium`, `high`, `xhigh`, `max`, `ultracode`, `ultra`";
    const text = await call(["resolve", "--model", "claude-sonnet-4-6", "--effort", "ultrax"]);
    expect(text.code).toBe(2);
    expect(text.out).toBe("");
    expect(text.err).toBe(`${sentence}\n`);

    const json = await call([
      "resolve",
      "--model",
      "claude-sonnet-4-6",
      "--effort",
      "ultrax",
      "--json",
    ]);
    expect(json.code).toBe(2);
    expect(json.out).toBe("");
    expect(json.errLines).toHaveLength(1);
    expect(JSON.parse(json.errLines[0]!)).toMatchObject({ kind: "error", exit: 2 });
    expect(json.errLines[0]).toContain(JSON.stringify(sentence).slice(1, -1));
  });
});

describe("agent setup written files", () => {
  it("setup providers --yes --json lists providers.json, then its backup, as absolute records", async () => {
    const first = await call(["setup", "providers", "--yes", "--json"]);
    expect(first.code).toBe(0);
    const firstValue = JSON.parse(first.out) as {
      written: WrittenFile[];
      backupPath: string | null;
    };
    expect(firstValue.backupPath).toBeNull();
    expect(firstValue.written.map((file) => file.path)).toEqual([homeFile("providers.json")]);

    const second = await call(["setup", "providers", "--yes", "--with-routing", "--json"]);
    const value = JSON.parse(second.out) as { written: WrittenFile[]; backupPath: string };
    expect(value.written.map((file) => file.path)).toEqual([
      homeFile("providers.json"),
      value.backupPath,
      homeFile("model-routing.json"),
    ]);
    for (const file of value.written) {
      expect(isAbsolute(file.path)).toBe(true);
      expect(file.digest).toMatch(DIGEST);
      expect(file.digest).toBe(sha256(file.path));
    }
  });

  it("setup providers --dry-run writes nothing and says so", async () => {
    const result = await call(["setup", "providers", "--dry-run"]);
    expect(result.code).toBe(0);
    expect(result.out).toContain("Dry run — no changes written.\n");
    const json = JSON.parse((await call(["setup", "providers", "--dry-run", "--json"])).out) as {
      written: unknown[];
      retiredRemoved: unknown[];
      retiredReplaced: unknown[];
      fieldsDropped: unknown[];
      catalogAdded: unknown[];
    };
    expect(json.written).toEqual([]);
    expect(json.retiredRemoved).toEqual([]);
    expect(json.retiredReplaced).toEqual([]);
    expect(json.fieldsDropped).toEqual([]);
    // No providers.json yet: the built-in catalog is the starting config, so nothing is added.
    expect(json.catalogAdded).toEqual([]);
    expect(existsSync(homeFile("providers.json"))).toBe(false);
  });

  it("setup providers without --yes or --dry-run writes nothing once providers.json is current", async () => {
    expect((await call(["setup", "providers", "--yes"])).code).toBe(0);
    const bytes = readFileSync(homeFile("providers.json"), "utf8");

    const result = await call(["setup", "providers", "--json"]);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.out)).toMatchObject({ write: false, written: [] });
    expect(readFileSync(homeFile("providers.json"), "utf8")).toBe(bytes);

    // A routing scaffold still owed is a write: refused with 15.
    const owed = await call(["setup", "providers", "--with-routing"]);
    expect(owed.code).toBe(15);
    expect(existsSync(homeFile("model-routing.json"))).toBe(false);
  });

  it("setup providers --dry-run --with-routing scaffolds no model-routing.json", async () => {
    const result = await call(["setup", "providers", "--dry-run", "--with-routing"]);
    expect(result.code).toBe(0);
    expect(existsSync(homeFile("model-routing.json"))).toBe(false);
    expect(existsSync(homeFile("providers.json"))).toBe(false);
  });
});

describe("agent groups", () => {
  it.each([[["agent"]], [["agent", "setup"]]])(
    "%j alone writes its help on stderr and exits 64",
    async (argv) => {
      const result = await runnerCall([group()], argv);
      expect(result.code).toBe(64);
      expect(result.out).toBe("");
      expect(result.err).toContain("Usage:");
    },
  );

  it("agent setup providers --dry-run runs", async () => {
    const result = await call(["setup", "providers", "--dry-run"]);
    expect(result.code).toBe(0);
    expect(result.out).toContain("Dry run — no changes written.");
  });
});

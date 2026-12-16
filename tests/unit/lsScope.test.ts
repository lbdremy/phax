// `phax ls` scoping: the pure scope helpers of src/domain/runList.ts, the scope resolveLsScope
// answers over made-up repositories (a process repository and its linked code repository with
// state roots of their own), the listing it gives through the runner, and `--linked --all`
// refused by the flags decoder. Every repository, state root and phax home is temporary.
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect, Layer, Result } from "effect";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  LsLinkRefusedError,
  resolveLsScope,
  type LsScopeResolution,
} from "../../src/app/lsScope.js";
import { ConfigValidationError } from "../../src/domain/errors.js";
import { emptyScopeLine, inScope, type LsScope } from "../../src/domain/runList.js";
import { makeRootedNodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { decodeRunListFile } from "../../src/schemas/runList.js";
import { boundedOutput, GIT_BOUND_MS } from "../helpers/boundedSpawn.js";
import { stampedOverlay } from "../helpers/configLayers.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import { testHome } from "../helpers/testHome.js";

describe("inScope", () => {
  const namespaces: LsScope = { kind: "namespaces", namespaces: ["garden", "orchard"] };
  const all: LsScope = { kind: "all" };

  it.each([
    [namespaces, "garden", true],
    [namespaces, "orchard", true],
    [namespaces, "meadow", false],
    [namespaces, "garden-process", false],
    [{ kind: "namespaces", namespaces: [] }, "garden", false],
    [all, "garden", true],
    [all, "meadow", true],
  ] as const)("scope %j keeps namespace %s: %s", (scope, namespace, kept) => {
    expect(inScope({ namespace }, scope)).toBe(kept);
  });
});

describe("emptyScopeLine", () => {
  it.each([
    ["garden", false, "(no runs in garden; phax ls --all lists every project)"],
    [
      "garden-process",
      true,
      "(no runs in garden-process; phax ls --linked adds the linked code repository)",
    ],
  ] as const)("names %s (links code: %s)", (project, linksCode, line) => {
    expect(emptyScopeLine(project, linksCode)).toBe(line);
  });
});

// ── Made-up repositories ─────────────────────────────────────────────────────

function git(cwd: string, args: readonly string[]): void {
  boundedOutput("git", [...args], { boundMs: GIT_BOUND_MS, cwd });
}

function put(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function config(name: string, opts: { stateRoot?: string; codeRoot?: string } = {}): string {
  return JSON.stringify({
    $schema: currentSchemaUrl("phax-config"),
    name,
    ...(opts.stateRoot === undefined ? {} : { state: { root: opts.stateRoot } }),
    beforeGate: [],
    gateProfiles: {
      standard: {
        protectedPaths: [],
        beforeGate: [],
        steps: [{ command: "true", surface: "local", firing: "every-phase" }],
      },
    },
    publish: { auto: false },
    review: { compliance: { enabled: false } },
    ...(opts.codeRoot === undefined ? {} : { code: { root: opts.codeRoot } }),
  });
}

function initRepo(dir: string, files: Readonly<Record<string, string>>): void {
  mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-q", "-b", "main"]);
  disableGitAutoMaintenance(dir);
  git(dir, ["config", "--local", "user.name", "Ada Example"]);
  git(dir, ["config", "--local", "user.email", "ada@example.test"]);
  git(dir, ["config", "--local", "commit.gpgsign", "false"]);
  for (const [rel, text] of Object.entries(files)) put(join(dir, rel), text);
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", "seed"]);
}

function registry(stateRoot: string, runs: ReadonlyArray<[string, string]>): void {
  put(
    join(stateRoot, "registry.json"),
    JSON.stringify({
      $schema: currentSchemaUrl("registry"),
      runs: runs.map(([namespace, shortName], index) => ({
        namespace,
        shortName,
        runId: `${shortName}-run-${index + 1}`,
        state: "created",
        branch: `phax/${shortName}`,
        projectName: namespace,
        phasesCount: 2,
        createdAt: "2026-11-10T09:00:00.000Z",
        updatedAt: "2026-11-10T09:30:00.000Z",
      })),
    }),
  );
}

let root: string;
let home: string;
let restoreGit: () => void;
/** A process repository `ledger-process` linking `code` (namespace `ledger`), each with its own
 *  state root. */
let split: string;
let splitState: string;
let codeState: string;
/** A process repository `ledger-shared` linking `code`, both under one state root. */
let shared: string;
let sharedState: string;
let unlinked: string;
let broken: string;
let cracked: string;
let outside: string;

beforeAll(() => {
  restoreGit = isolateGit();
  root = realpathSync(mkdtempSync(join(tmpdir(), "phax-ls-scope-unit-")));
  home = join(root, "home");
  mkdirSync(home);
  splitState = join(root, "split-state");
  codeState = join(root, "code-state");
  sharedState = join(root, "shared-state");

  split = join(root, "ledger-process");
  initRepo(split, {
    "phax.json": config("ledger-process", { stateRoot: splitState, codeRoot: "code" }),
    ".gitignore": "/code/\n",
  });
  initRepo(join(split, "code"), { "phax.json": config("ledger", { stateRoot: codeState }) });

  shared = join(root, "ledger-shared");
  initRepo(shared, {
    "phax.json": config("ledger-shared", { stateRoot: sharedState, codeRoot: "code" }),
    ".gitignore": "/code/\n",
  });
  initRepo(join(shared, "code"), { "phax.json": config("ledger", { stateRoot: sharedState }) });

  unlinked = join(root, "unlinked");
  initRepo(unlinked, { "phax.json": config("unlinked", { stateRoot: splitState }) });

  broken = join(root, "broken-process");
  initRepo(broken, {
    "phax.json": config("broken-process", { stateRoot: splitState, codeRoot: "broken-code" }),
    ".gitignore": "/broken-code/\n",
  });
  initRepo(join(broken, "broken-code"), { "phax.json": "{ not json\n" });

  cracked = join(root, "cracked");
  initRepo(cracked, { "phax.json": "{ not json\n" });

  outside = join(root, "outside");
  mkdirSync(outside);

  // Each registry holds a decoy of the other project, which a scoped read never lists.
  registry(splitState, [
    ["ledger-process", "close-month"],
    ["ledger-process", "open-year"],
    ["ledger", "decoy-in-process-root"],
  ]);
  registry(codeState, [
    ["ledger", "post-entries"],
    ["ledger-process", "decoy-in-code-root"],
  ]);
}, 60_000);

afterAll(() => {
  removeTempDir(root);
  restoreGit();
});

function resolve(
  cwd: string,
  flags: { all?: boolean; linked?: boolean } = {},
  phaxHome: string = home,
): Promise<Result.Result<LsScopeResolution, ConfigValidationError | LsLinkRefusedError>> {
  return Effect.runPromise(
    Effect.result(
      resolveLsScope({
        cwd,
        home: testHome(phaxHome),
        all: flags.all === true,
        linked: flags.linked === true,
      }).pipe(Effect.provide(Layer.merge(makeRootedNodeFileSystemLayer(cwd), NodeGitLayer))),
    ),
  );
}

async function resolved(cwd: string, flags: { all?: boolean; linked?: boolean } = {}) {
  const answer = await resolve(cwd, flags);
  if (Result.isFailure(answer)) throw new Error(answer.failure.message);
  return answer.success;
}

async function refusal(cwd: string, flags: { all?: boolean; linked?: boolean } = {}) {
  const answer = await resolve(cwd, flags);
  if (Result.isSuccess(answer)) throw new Error("expected a refusal");
  return answer.failure;
}

describe("resolveLsScope", () => {
  it("scopes a project to its own namespace under its state root, with the --all pointer", async () => {
    const scope = await resolved(unlinked);
    expect(scope.reads).toEqual([
      { stateRoot: splitState, scope: { kind: "namespaces", namespaces: ["unlinked"] } },
    ]);
    expect(scope.config?.namespace).toBe("unlinked");
    expect(scope.emptyLine).toBe(emptyScopeLine("unlinked", false));
  });

  it("points a linking project's empty listing to --linked, and never reads a broken link", async () => {
    const scope = await resolved(broken);
    expect(scope.reads).toEqual([
      { stateRoot: splitState, scope: { kind: "namespaces", namespaces: ["broken-process"] } },
    ]);
    expect(scope.emptyLine).toBe(emptyScopeLine("broken-process", true));
  });

  it("reads every run of the project's registry with --all, and gives no empty line", async () => {
    const scope = await resolved(split, { all: true });
    expect(scope.reads).toEqual([{ stateRoot: splitState, scope: { kind: "all" } }]);
    expect(scope.emptyLine).toBeNull();
  });

  it("reads each linked namespace from its own project's state root when the roots differ", async () => {
    const scope = await resolved(split, { linked: true });
    expect(scope.reads).toEqual([
      { stateRoot: splitState, scope: { kind: "namespaces", namespaces: ["ledger-process"] } },
      { stateRoot: codeState, scope: { kind: "namespaces", namespaces: ["ledger"] } },
    ]);
    expect(scope.emptyLine).toBeNull();
  });

  it("reads once when the linked projects share a state root", async () => {
    const scope = await resolved(shared, { linked: true });
    expect(scope.reads).toEqual([
      {
        stateRoot: sharedState,
        scope: { kind: "namespaces", namespaces: ["ledger-shared", "ledger"] },
      },
    ]);
  });

  it("refuses --linked when phax.json links no code repository", async () => {
    const refused = await refusal(unlinked, { linked: true });
    expect(refused).toBeInstanceOf(LsLinkRefusedError);
    expect(refused.message).toBe(
      "`phax ls --linked` is refused, because `phax.json` links no code repository",
    );
  });

  it("refuses --linked naming the link when the linked phax.json does not load", async () => {
    const refused = await refusal(broken, { linked: true });
    expect(refused).toBeInstanceOf(LsLinkRefusedError);
    expect(refused.message).toMatch(
      /^`phax ls --linked` is refused\n {2}the linked code repository `broken-code`: /,
    );
  });

  it("lists the phax home's whole registry outside a project, and refuses --linked there", async () => {
    const scope = await resolved(outside);
    expect(scope.reads).toEqual([{ stateRoot: home, scope: { kind: "all" } }]);
    expect(scope.config).toBeNull();
    expect(scope.emptyLine).toBeNull();
    expect(await refusal(outside, { linked: true })).toBeInstanceOf(LsLinkRefusedError);
  });

  it("reads the registry under the state.root the home's config.json sets, outside a project", async () => {
    const configuredHome = join(root, "configured-home");
    const elsewhere = join(root, "elsewhere-state");
    put(
      join(configuredHome, "config.json"),
      JSON.stringify(stampedOverlay({ state: { root: elsewhere } })),
    );

    const answer = await resolve(outside, {}, configuredHome);

    if (Result.isFailure(answer)) throw new Error(answer.failure.message);
    expect(answer.success.reads).toEqual([{ stateRoot: elsewhere, scope: { kind: "all" } }]);
  });

  it("refuses outside a project when the home's config.json does not load", async () => {
    const crackedHome = join(root, "cracked-home");
    put(join(crackedHome, "config.json"), "{ not json\n");

    const answer = await resolve(outside, {}, crackedHome);

    if (Result.isSuccess(answer)) throw new Error("expected a refusal");
    expect(answer.failure).toBeInstanceOf(ConfigValidationError);
  });

  it("ls-broken-config: keeps the configuration error of a phax.json that does not load", async () => {
    const refused = await refusal(cracked);
    expect(refused).toBeInstanceOf(ConfigValidationError);
  });
});

// ── Through the runner ───────────────────────────────────────────────────────

describe("phax ls through the runner", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("ls --linked lists each namespace from its own project's state root", async () => {
    vi.spyOn(process, "cwd").mockReturnValue(split);
    const { code, out, err } = await phaxCall(["ls", "--linked", "--json"], {
      env: { PHAX_HOME: home },
    });

    expect(code, err).toBe(0);
    const decoded = decodeRunListFile(JSON.parse(out));
    if (Result.isFailure(decoded)) throw new Error(`not a run-list document: ${out}`);
    expect(decoded.success.runs.map((run) => run.qualifiedName).toSorted()).toEqual([
      "ledger-process.close-month",
      "ledger-process.open-year",
      "ledger.post-entries",
    ]);
  });

  it("refuses --linked together with --all from the flags, exit 64", async () => {
    vi.spyOn(process, "cwd").mockReturnValue(split);
    const { code, out, errLines } = await phaxCall(["ls", "--linked", "--all", "--json"], {
      env: { PHAX_HOME: home },
    });

    expect(code).toBe(64);
    expect(out).toBe("");
    expect(errLines).toHaveLength(1);
    const refused: unknown = JSON.parse(errLines[0] ?? "");
    expect(refused).toMatchObject({
      kind: "refused",
      source: "flags",
      exit: 64,
      text: expect.stringContaining("--linked and --all are exclusive"),
    });
  });
});

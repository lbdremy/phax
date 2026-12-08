import { Effect, Layer } from "effect";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_PROVIDER_CONFIG } from "../../src/domain/routing/defaults.js";
import type { ProviderId } from "../../src/domain/routing/types.js";
import { resolveProviderStoreRoots } from "../../src/domain/session/storeRoots.js";
import type { SecurityMode, SecurityPolicy } from "../../src/domain/security/types.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeNodeBackendLayer } from "../../src/infra/providers/dispatcher.js";
import { type AgentRunOptions, Backend, type BackendOps } from "../../src/ports/backend.js";
import { ProviderStoreRoots } from "../../src/ports/providerStores.js";
import { removeTempDir } from "../helpers/tempGit.js";

// One suite, run against the fake backend and the real dispatcher: what each answers when asked
// about a session's confinement beside a user accept-edits.toml in VIBE_HOME. The real
// dispatcher reads `<VIBE_HOME>/agents/accept-edits.toml` in a temporary VIBE_HOME; the fake is
// told the same path. Nothing spawns.

interface World {
  /** The worktree a session runs in (a temporary folder). */
  readonly worktree: string;
  /** Where a user accept-edits profile would replace Vibe's built-in one. */
  readonly override: string;
  readonly ops: BackendOps;
  /** Put a user accept-edits.toml at `override`, as the world knows it. */
  readonly addAcceptEdits: () => void;
}

/** A temporary root holding a worktree and a VIBE_HOME, removed after each case. */
let root: string | undefined;

afterEach(() => {
  removeTempDir(root);
  root = undefined;
});

function freshRoot(): { readonly worktree: string; readonly vibeHome: string } {
  root = realpathSync(mkdtempSync(join(tmpdir(), "phax-confinement-contract-")));
  const worktree = join(root, "worktree");
  const vibeHome = join(root, "vibe");
  mkdirSync(worktree, { recursive: true });
  mkdirSync(vibeHome, { recursive: true });
  return { worktree, vibeHome };
}

const overrideUnder = (vibeHome: string): string => join(vibeHome, "agents", "accept-edits.toml");

function fakeWorld(): World {
  const { worktree, vibeHome } = freshRoot();
  const override = overrideUnder(vibeHome);
  const { impl } = makeFakeBackend();
  return {
    worktree,
    override,
    ops: impl,
    addAcceptEdits: () => impl.setVibeAcceptEditsOverride(override),
  };
}

function dispatcherWorld(): World {
  const { worktree, vibeHome } = freshRoot();
  const override = overrideUnder(vibeHome);
  const ops = Effect.runSync(
    Effect.provide(
      Backend,
      makeNodeBackendLayer(DEFAULT_PROVIDER_CONFIG).pipe(
        Layer.provide(
          Layer.succeed(
            ProviderStoreRoots,
            resolveProviderStoreRoots({ VIBE_HOME: vibeHome }, join(root ?? "", "home")),
          ),
        ),
      ),
    ),
  );
  return {
    worktree,
    override,
    ops,
    addAcceptEdits: () => {
      mkdirSync(join(vibeHome, "agents"), { recursive: true });
      writeFileSync(override, 'name = "accept-edits"\n');
    },
  };
}

function policyOf(mode: SecurityMode, worktree: string): SecurityPolicy {
  const writable = mode === "unsafe" ? [] : [worktree];
  return {
    mode,
    filesystem: { allowRead: writable, allowWrite: writable },
    network: { profile: "provider-only" },
    mcp: { mode: "disabled", allow: [] },
    agentCommands: [],
    failClosed: mode !== "unsafe",
  };
}

function session(
  world: World,
  provider: ProviderId,
  mode: SecurityMode,
  readOnly = false,
): AgentRunOptions {
  return {
    provider,
    model: "a-model",
    effort: "high",
    cwd: world.worktree,
    security: policyOf(mode, world.worktree),
    agentCommands: [],
    ...(readOnly ? { readOnly: true } : {}),
    outputJsonlPath: join(world.worktree, "output.jsonl"),
  };
}

const ask = (world: World, options: AgentRunOptions): Promise<string | null> =>
  Effect.runPromise(world.ops.confinementRefusal(options));

const REFUSAL = "replaces Vibe's built-in accept-edits agent";

describe.each([
  ["fake", fakeWorld],
  ["dispatcher", dispatcherWorld],
])("Backend.confinementRefusal beside a user accept-edits.toml (%s)", (_name, make) => {
  it("refuses a secure Vibe session, naming the file", async () => {
    const world = make();
    world.addAcceptEdits();
    const refusal = await ask(world, session(world, "mistral-vibe", "secure"));
    expect(refusal).toContain(`${world.override} ${REFUSAL}`);
  });

  it("refuses a read-only Vibe session, which runs under accept-edits too", async () => {
    const world = make();
    world.addAcceptEdits();
    const refusal = await ask(world, session(world, "mistral-vibe", "unsafe", true));
    expect(refusal).toContain(`${world.override} ${REFUSAL}`);
  });

  it("answers nothing for a secure Vibe session when there is no such file", async () => {
    const world = make();
    expect(await ask(world, session(world, "mistral-vibe", "secure"))).toBeNull();
  });

  it("answers nothing for an unsafe Vibe session, which phax does not confine", async () => {
    const world = make();
    world.addAcceptEdits();
    expect(await ask(world, session(world, "mistral-vibe", "unsafe"))).toBeNull();
  });

  it("answers nothing for a secure Claude Code session", async () => {
    const world = make();
    world.addAcceptEdits();
    expect(await ask(world, session(world, "claude-code", "secure"))).toBeNull();
  });
});

describe("the fake and the dispatcher on the same accept-edits.toml", () => {
  it("answer the same refusal", async () => {
    const real = dispatcherWorld();
    real.addAcceptEdits();
    const { impl } = makeFakeBackend();
    impl.setVibeAcceptEditsOverride(real.override);
    const options = session(real, "mistral-vibe", "secure");

    const fromDispatcher = await ask(real, options);
    const fromFake = await Effect.runPromise(impl.confinementRefusal(options));

    expect(fromDispatcher).not.toBeNull();
    expect(fromFake).toBe(fromDispatcher);
  });
});

// The cleared plan a test hands executePlan: obtained only by running the real runPreflights over
// fake adapters, never built. By default the checks read an in-memory FileSystem whose phax home
// holds no routing file (so the loaders answer the built-in table and catalog) or the routing and
// catalog the test asks for, written there as the files the loaders read, and run the fake shell. A
// test whose checks must read the disk (an mcp.allow entry, a records clone) passes its own
// FileSystem layer, and the home on that disk.
import { Effect, Layer } from "effect";
import type { UsableHome } from "../../src/app/phaxHome.js";
import {
  type ClearedPlan,
  type RunPreflightError,
  runPreflights,
} from "../../src/app/runPreflight.js";
import type { ConfigValidationError } from "../../src/domain/errors.js";
import { type AppliedFinish, resolveFinish } from "../../src/domain/finish/resolveFinish.js";
import { phaxHomeFile } from "../../src/domain/phaxHome.js";
import type { NonEmptyArray } from "../../src/domain/routing/priorityOverride.js";
import type { ProviderId } from "../../src/domain/routing/types.js";
import { FakeFileSystemImpl } from "../../src/infra/fakes/fs.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { FileSystem } from "../../src/ports/fs.js";
import type { Shell } from "../../src/ports/shell.js";
import type { ModelRouting } from "../../src/schemas/modelRouting.js";
import type { ResolvedConfig } from "../../src/schemas/phaxConfig.js";
import type { PhaxPlan } from "../../src/schemas/phaxPlan.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { planMdFor } from "./planMarkdown.js";
import { testHome } from "./testHome.js";

/** A call without `--finish` over a project with every post-gate step off: what a preflight test
 *  whose configuration is partial hands runPreflights or freshRunPreflight, which carry it
 *  unchanged. */
export const NO_FINISH: AppliedFinish = resolveFinish({
  project: {
    complianceReview: false,
    codeReview: false,
    publish: { auto: false, pushBranch: false, createPullRequest: false },
  },
  finish: null,
});

/** The fake home's path, in the in-memory FileSystem. */
const FAKE_HOME_PATH = "/phax-home";

interface ClearPlanCommon {
  readonly plan: PhaxPlan;
  readonly config: ResolvedConfig;
  readonly gateProfileId: string;
  /** The finish the run applies after the gate; defaults to `config`'s settings without one. */
  readonly finish?: AppliedFinish;
  /** The plan.md the phases are located in; defaults to `planMdFor(plan)`. */
  readonly planMd?: string;
  /** The path a refusal names; defaults to `plan.md`. */
  readonly planPath?: string;
  /** The first phase still to run; defaults to 0. */
  readonly startIndex?: number;
  /** Defaults to `config.namespace`. */
  readonly namespace?: string;
  readonly workspaceId?: string;
  /** Defaults to false. */
  readonly allowSkillEdits?: boolean;
  readonly priorityOverride?: NonEmptyArray<ProviderId>;
  /** The shell the checks run; defaults to a fake shell. */
  readonly shell?: Layer.Layer<Shell>;
}

/** The checks read the in-memory FileSystem, whose home serves `routing` and `providerConfig`
 *  (each as its file) or, without them, nothing, so the loaders answer the built-in ones. */
interface ClearPlanOverFakeHome extends ClearPlanCommon {
  readonly routing?: ModelRouting;
  readonly providerConfig?: ProviderConfig;
  readonly fileSystem?: undefined;
  readonly home?: undefined;
}

/** The checks read `fileSystem`, the routing and catalog from `home` on it. */
interface ClearPlanOverFileSystem extends ClearPlanCommon {
  readonly fileSystem: Layer.Layer<FileSystem>;
  readonly home: UsableHome;
  readonly routing?: undefined;
  readonly providerConfig?: undefined;
}

export type ClearPlanInput = ClearPlanOverFakeHome | ClearPlanOverFileSystem;

function fakeHomeLayer(input: ClearPlanOverFakeHome): {
  readonly home: UsableHome;
  readonly layer: Layer.Layer<FileSystem>;
} {
  const home = testHome(FAKE_HOME_PATH);
  const fs = new FakeFileSystemImpl();
  if (input.routing !== undefined) {
    fs.setFile(phaxHomeFile(home, "model-routing.json"), JSON.stringify(input.routing));
  }
  if (input.providerConfig !== undefined) {
    fs.setFile(phaxHomeFile(home, "providers.json"), JSON.stringify(input.providerConfig));
  }
  return { home, layer: Layer.succeed(FileSystem, fs) };
}

/** The plan cleared by the real runPreflights, or the refusal it answered. */
export function clearPlan(
  input: ClearPlanInput,
): Effect.Effect<ClearedPlan, RunPreflightError | ConfigValidationError> {
  const { home, layer } =
    input.fileSystem === undefined
      ? fakeHomeLayer(input)
      : { home: input.home, layer: input.fileSystem };
  return runPreflights({
    plan: input.plan,
    planMd: input.planMd ?? planMdFor(input.plan),
    planPath: input.planPath ?? "plan.md",
    config: input.config,
    gateProfileId: input.gateProfileId,
    finish:
      input.finish ??
      resolveFinish({
        project: {
          complianceReview: input.config.complianceReview.enabled,
          codeReview: input.config.codeReview.enabled,
          publish: input.config.publish,
        },
        finish: null,
      }),
    workspaceId: input.workspaceId,
    namespace: input.namespace ?? input.config.namespace,
    allowSkillEdits: input.allowSkillEdits ?? false,
    startIndex: input.startIndex ?? 0,
    home,
    priorityOverride: input.priorityOverride,
  }).pipe(Effect.provide(layer), Effect.provide(input.shell ?? makeFakeShell().layer));
}

/** The plan cleared by the real runPreflights; rejects with the refusal when it is refused. */
export function clearedPlan(input: ClearPlanInput): Promise<ClearedPlan> {
  return Effect.runPromise(clearPlan(input));
}

// `agent setup providers` in two steps: `planProviderSetup` reads providers.json, probes the
// provider executables and plans the reconciled config, writing nothing; `applyProviderSetup`
// writes what the plan says (a timestamped backup of an existing providers.json, providers.json,
// and model-routing.json from defaults when `withRouting` and absent). The caller chooses between
// reporting the plan, refusing an unconfirmed write and applying it.
import { Effect } from "effect";
import { FileSystem, type FsError } from "../ports/fs.js";
import { Shell } from "../ports/shell.js";
import { ConfigValidationError } from "../domain/errors.js";
import { phaxHomeFile } from "../domain/phaxHome.js";
import type { UsableHome } from "./phaxHome.js";
import { readProviderConfigFile } from "./loadRouting.js";
import { DEFAULT_MODEL_ROUTING } from "../domain/routing/defaults.js";
import {
  planProviderConfig,
  providerSetupWouldWrite,
  type ProviderConfigPlan,
} from "../domain/routing/providerSetup.js";
import { probeProviders } from "./providerProbe.js";

export interface ProviderSetupOptions {
  readonly prune: boolean;
  readonly withRouting: boolean;
  /** The command's phax home, holding providers.json and model-routing.json. */
  readonly home: UsableHome;
}

/** What setup would do, read and probed with nothing written. */
export interface ProviderSetupPlan {
  readonly plan: ProviderConfigPlan;
  /** providers.json as the apply step writes it: the plan's config, two-space JSON. */
  readonly plannedText: string;
  /** providers.json's text now, or null when there is none. */
  readonly currentText: string | null;
  readonly withRouting: boolean;
  /** Whether model-routing.json exists now. */
  readonly routingExists: boolean;
  readonly providerConfigPath: string;
  readonly modelRoutingPath: string;
  /** Whether applying would write anything (providerSetupWouldWrite). */
  readonly wouldWrite: boolean;
}

/** What the apply step wrote. */
export interface ProviderSetupResult {
  readonly plan: ProviderConfigPlan;
  readonly backupPath: string | undefined;
  readonly routingScaffolded: boolean;
  readonly providerConfigPath: string;
  readonly modelRoutingPath: string;
}

const failedAt =
  (path: string) =>
  (e: FsError): ConfigValidationError =>
    new ConfigValidationError({ message: e.message, path });

/** Read providers.json, probe the providers and plan the reconciled config; writes nothing. */
export function planProviderSetup(
  options: ProviderSetupOptions,
): Effect.Effect<ProviderSetupPlan, ConfigValidationError, FileSystem | Shell> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const providersPath = phaxHomeFile(options.home, "providers.json");
    const routingPath = phaxHomeFile(options.home, "model-routing.json");

    const { source, config: current, fieldsDropped } = yield* readProviderConfigFile(options.home);
    const probes = yield* probeProviders(current);
    const plan = planProviderConfig(current, probes, {
      source,
      prune: options.prune,
      fieldsDropped: fieldsDropped.map((field) => field.path),
    });

    const fileExists = yield* Effect.mapError(fs.exists(providersPath), failedAt(providersPath));
    const currentText = fileExists
      ? yield* Effect.mapError(fs.readText(providersPath), failedAt(providersPath))
      : null;
    const routingExists = options.withRouting
      ? yield* Effect.mapError(fs.exists(routingPath), failedAt(routingPath))
      : false;
    const plannedText = JSON.stringify(plan.config, null, 2);

    return {
      plan,
      plannedText,
      currentText,
      withRouting: options.withRouting,
      routingExists,
      providerConfigPath: providersPath,
      modelRoutingPath: routingPath,
      wouldWrite: providerSetupWouldWrite({
        currentText,
        plannedText,
        withRouting: options.withRouting,
        routingExists,
      }),
    };
  });
}

/** Write the plan: a timestamped backup of an existing providers.json, providers.json, and
 *  model-routing.json from defaults when `withRouting` and it was absent (never overwritten). */
export function applyProviderSetup(
  planned: ProviderSetupPlan,
): Effect.Effect<ProviderSetupResult, ConfigValidationError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const { providerConfigPath, modelRoutingPath } = planned;

    let backupPath: string | undefined;
    if (planned.currentText !== null) {
      const path = `${providerConfigPath}.phax-backup-${Date.now()}`;
      yield* Effect.mapError(fs.writeAtomic(path, planned.currentText), failedAt(path));
      backupPath = path;
    }
    // writeAtomic creates a phax home that does not exist yet.
    yield* Effect.mapError(
      fs.writeAtomic(providerConfigPath, planned.plannedText),
      failedAt(providerConfigPath),
    );

    const routingScaffolded = planned.withRouting && !planned.routingExists;
    if (routingScaffolded) {
      yield* Effect.mapError(
        fs.writeAtomic(modelRoutingPath, JSON.stringify(DEFAULT_MODEL_ROUTING, null, 2)),
        failedAt(modelRoutingPath),
      );
    }

    return {
      plan: planned.plan,
      backupPath,
      routingScaffolded,
      providerConfigPath,
      modelRoutingPath,
    };
  });
}

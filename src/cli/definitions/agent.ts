// The `agent` group as the runner reads it: `models`, `resolve`, `probe` and the nested `setup`
// group (`providers`). Each answers one object under `--json` and prints today's
// text without it. `agent resolve` answers the routing resolution, its schema written so that
// encoding it gives exactly `JSON.stringify(resolution, null, 2)`; `setup providers` answers what
// the use case did and the files it wrote (providers.json, its backup and a scaffolded
// model-routing.json), each with an absolute path since they live outside any repository. `setup providers` also answers the retired ids it dropped (`retiredRemoved`), the
// successor ids it listed in their place (`retiredReplaced`) and the fields phax no longer reads
// that it dropped (`fieldsDropped`), and the catalog ids it added to an existing file
// (`catalogAdded`). `probe` and `setup providers` also answer the steps that follow. `setup providers` reports on --dry-run and writes on --yes; with neither, a
// call that would write is refused with exit 15 and a sentence naming both flags, and one with
// nothing to write reports. The retired `--write` is refused by the runner with exit 64. A
// configuration that does not load, an effort outside the thinking levels and a
// failed setup exit 2 with today's sentences; a request `agent resolve` finds no enabled provider
// for exits 1 with the refusal's lines, naming the providers.json of the phax home in use.
import { Data, Effect, Layer } from "effect";
import * as Schema from "effect/Schema";
import {
  loadModelRouting,
  loadProviderConfig,
  readProviderConfigFile,
} from "../../app/loadRouting.js";
import { probeProviders } from "../../app/providerProbe.js";
import { applyProviderSetup, planProviderSetup } from "../../app/providerSetup.js";
import { confirmationOf } from "../../domain/confirmation.js";
import {
  enabledMissingSteps,
  providersDifferSteps,
  providersMatchSteps,
  setupPreviewChangesSteps,
  setupPreviewUnchangedSteps,
  setupWrittenSteps,
} from "../../domain/nextSteps/configSteps.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { routingRefusedError } from "../../domain/errors.js";
import { phaxHomeFile } from "../../domain/phaxHome.js";
import { securityFilterFor } from "../../domain/security/capabilities.js";
import type { SecurityPolicy } from "../../domain/security/types.js";
import { DEFAULT_SECURITY_PROFILE } from "../../schemas/securityConfig.js";
import { providerFlagStatesOf } from "../../domain/routing/providerSetup.js";
import { resolveModel } from "../../domain/routing/resolve.js";
import type { ThinkingLevel } from "../../domain/routing/types.js";
import { NodeFileSystemLayer } from "../../infra/fs.js";
import { NodeShellLayer } from "../../infra/shell.js";
import { FileSystem } from "../../ports/fs.js";
import type { Shell } from "../../ports/shell.js";
import {
  ModelFamilySchema,
  ProviderIdSchema,
  RelationshipSchema,
  ThinkingLevelSchema,
} from "../../schemas/modelRouting.js";
import { NextStep } from "../../schemas/nextStep.js";
import {
  AliasAnnotationId,
  defineGroup,
  noSteps,
  reject,
  withoutSteps,
  withSteps,
  Written,
  written,
} from "../commandLibrary/contract/index.js";
import type { UsableHome } from "../../app/phaxHome.js";
import {
  confirmationErrors,
  confirmationExits,
  confirmationNext,
  confirmationRequired,
  confirmationTexts,
  ownNext,
  problemText,
  exposeMessage,
  MessageFields,
  usableHomeOf,
  defineHomeCommand,
} from "./shared.js";
import { routingRefused } from "./setupErrors.js";

/** The sentence the runner refuses the retired `--write` with (exit 64). */
const WRITE_RETIRED = "--write is gone: pass --yes to write, or --dry-run to preview";

/** The layers a test swaps: the program instance gets the real ones. */
export interface AgentLayers {
  readonly shell: Layer.Layer<Shell>;
  readonly fileSystem: Layer.Layer<FileSystem>;
}

/** The real adapters, which the program instance and the kept run functions use. */
export const REAL_AGENT_LAYERS: AgentLayers = {
  shell: NodeShellLayer,
  fileSystem: NodeFileSystemLayer,
};

/** The efforts `agent resolve` accepts, in the order its sentence lists them. */
const THINKING_LEVELS: readonly string[] = [
  "none",
  "off",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultracode",
  "ultra",
];

/** `--effort` is none of the thinking levels. */
class InvalidEffortError extends Data.TaggedError("InvalidEffortError")<{
  readonly message: string;
}> {}

/** A setup use case failed. */
class AgentSetupError extends Data.TaggedError("AgentSetupError")<{
  readonly message: string;
}> {}

/**
 * The policy `agent resolve` routes under: the default security profile, with
 * nothing granted. The command has no run or config in scope, so it asks for
 * the model a session under the default profile would get.
 */
const AGENT_RESOLVE_POLICY: SecurityPolicy = {
  mode: DEFAULT_SECURITY_PROFILE,
  filesystem: { allowRead: [], allowWrite: [] },
  network: { profile: "provider-only" },
  mcp: { mode: "disabled", allow: [] },
  agentCommands: [],
  failClosed: true,
};

const configErrors = { RoutingConfigError: 2 } as const;
const configFields = { RoutingConfigError: MessageFields } as const;
const configNext = { RoutingConfigError: ownNext } as const;
const configTexts = { RoutingConfigError: problemText };

/** Both routing configurations in `home`, or the error that refused them. */
function loadConfigs(layers: AgentLayers, home: UsableHome) {
  return Effect.all({
    routing: loadModelRouting(home),
    providerConfig: loadProviderConfig(home),
  }).pipe(
    Effect.provide(layers.fileSystem),
    Effect.mapError(routingRefused),
    Effect.mapError(exposeMessage),
  );
}

/** The records of the absolute paths that exist now, each read back from the disk. */
function writtenAbsolute(
  paths: ReadonlyArray<string>,
  layers: AgentLayers,
): Effect.Effect<ReadonlyArray<Written>> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const records: Written[] = [];
    for (const path of paths) {
      if (!(yield* fs.exists(path))) continue;
      records.push(yield* written(path, yield* fs.readBytes(path)));
    }
    return records;
  }).pipe(Effect.provide(layers.fileSystem), Effect.orDie);
}

// ── agent models ────────────────────────────────────────────────────────────────

const AgentModelsOutput = Schema.Struct({
  providerPriority: Schema.Array(ProviderIdSchema),
  allowDowngrade: Schema.Boolean,
  providers: Schema.Array(
    Schema.Struct({
      provider: Schema.String,
      enabled: Schema.Boolean,
      families: Schema.Array(
        Schema.Struct({
          family: Schema.String,
          models: Schema.Array(
            Schema.Struct({
              id: Schema.String,
              status: Schema.Literals(["active", "by-name", "deprecated"]),
              efforts: Schema.Array(ThinkingLevelSchema),
            }),
          ),
        }),
      ),
    }),
  ),
  equivalence: Schema.Array(
    Schema.Struct({
      spoke: Schema.String,
      efforts: Schema.Array(
        Schema.Struct({
          effort: Schema.String,
          claude: Schema.String,
          claudeEffort: ThinkingLevelSchema,
          relation: RelationshipSchema,
        }),
      ),
    }),
  ),
});

function makeAgentModelsCommand(layers: AgentLayers) {
  return defineHomeCommand({
    name: "models",
    summary: "Print the routing table and provider priority",
    input: {},
    output: reject(AgentModelsOutput),
    answers: withoutSteps("It only informs."),
    run: ({ preflight }) =>
      Effect.gen(function* () {
        const { routing, providerConfig } = yield* loadConfigs(
          layers,
          yield* usableHomeOf(preflight, "agent models"),
        );
        return {
          providerPriority: [...routing.providerPriority],
          allowDowngrade: routing.allowDowngrade,
          providers: Object.entries(providerConfig.providers).map(([provider, entry]) => ({
            provider,
            enabled: entry.enabled,
            families: Object.entries(entry.families ?? {}).map(([family, familyEntry]) => ({
              family,
              models: familyEntry.models.map((model) => ({
                id: model.id,
                status: model.status,
                efforts: [...model.efforts],
              })),
            })),
          })),
          equivalence: Object.entries(routing.equivalence).map(([spoke, byEffort]) => ({
            spoke,
            efforts: Object.entries(byEffort).map(([effort, edge]) => ({
              effort,
              claude: edge.claude,
              claudeEffort: edge.effort,
              relation: edge.relation,
            })),
          })),
        };
      }),
    exits: configErrors,
    errors: configFields,
    next: configNext,
    texts: configTexts,
    render: (value) => {
      const lines = [
        `Provider priority: ${value.providerPriority.join(" → ")}`,
        `Allow downgrade: ${value.allowDowngrade}`,
        "",
        "Catalog:",
      ];
      for (const provider of value.providers) {
        lines.push(`  ${provider.provider}${provider.enabled ? "" : " (disabled)"}:`);
        for (const family of provider.families) {
          lines.push(`    ${family.family}:`);
          for (const model of family.models) {
            const statusFlag = model.status === "active" ? "" : ` (${model.status})`;
            lines.push(`      ${model.id}${statusFlag}  efforts: ${model.efforts.join(", ")}`);
          }
        }
      }
      if (value.equivalence.length > 0) {
        lines.push("", "Equivalence (spoke → Claude hub):");
        for (const spoke of value.equivalence) {
          lines.push(`  ${spoke.spoke}:`);
          for (const edge of spoke.efforts) {
            lines.push(
              `    ${edge.effort} → ${edge.claude}/${edge.claudeEffort} (${edge.relation})`,
            );
          }
        }
      }
      return lines.join("\n");
    },
  });
}

// ── agent resolve ───────────────────────────────────────────────────────────────

/** The resolution as `JSON.stringify(resolution, null, 2)` writes it: keys in the resolver's
 *  order, `thinking` and `skippedForSecurity` absent when the resolution has none. */
const AgentResolveOutput = Schema.Struct({
  requested: Schema.Struct({
    model: Schema.String,
    family: ModelFamilySchema,
    effort: ThinkingLevelSchema,
  }),
  selected: Schema.Struct({
    provider: ProviderIdSchema,
    family: ModelFamilySchema,
    thinking: Schema.optionalKey(ThinkingLevelSchema),
    concreteModel: Schema.String,
  }),
  relationship: RelationshipSchema,
  route: Schema.Union([
    Schema.Struct({ kind: Schema.Literal("direct") }),
    Schema.Struct({
      kind: Schema.Literal("anchor"),
      anchor: Schema.Struct({ model: Schema.String, effort: ThinkingLevelSchema }),
      toAnchor: RelationshipSchema,
      fromAnchor: RelationshipSchema,
    }),
  ]),
  reason: Schema.String,
  skippedForSecurity: Schema.optionalKey(
    Schema.Array(Schema.Struct({ provider: ProviderIdSchema, reason: Schema.String })),
  ),
});

export function makeAgentResolveCommand(layers: AgentLayers) {
  return defineHomeCommand({
    name: "resolve",
    summary: "Show how a model and effort request resolves to a provider and a concrete model",
    input: {
      flags: reject(
        Schema.Struct({
          model: Schema.String.annotate({
            identifier: "id",
            description: "Request this model id, such as claude-sonnet-4-6",
          }),
          effort: Schema.String.annotate({
            identifier: "level",
            description:
              "Request this effort or thinking level: none, off, low, medium, high, xhigh, max, ultracode or ultra",
          }),
        }),
      ),
    },
    output: reject(AgentResolveOutput),
    answers: withoutSteps("It only informs."),
    run: ({ input, preflight }) =>
      Effect.gen(function* () {
        const { model, effort } = input.flags;
        if (!THINKING_LEVELS.includes(effort)) {
          return yield* Effect.fail(
            new InvalidEffortError({
              message: [
                `\`${effort}\` is not an effort level`,
                `help: give one of ${THINKING_LEVELS.map((level) => `\`${level}\``).join(", ")}`,
              ].join("\n"),
            }),
          );
        }
        const home = yield* usableHomeOf(preflight, "agent resolve");
        const { routing, providerConfig } = yield* loadConfigs(layers, home);
        const outcome = resolveModel(
          { model, effort: effort as ThinkingLevel },
          routing,
          providerConfig,
          securityFilterFor(AGENT_RESOLVE_POLICY),
        );
        if (outcome.kind === "refused") {
          return yield* Effect.fail(
            routingRefusedError(outcome.refusal, phaxHomeFile(home, "providers.json")),
          );
        }
        return outcome.resolution;
      }).pipe(Effect.mapError(exposeMessage)),
    exits: { ...configErrors, InvalidEffortError: 2, RoutingRefusedError: 1 },
    errors: {
      ...configFields,
      InvalidEffortError: MessageFields,
      RoutingRefusedError: MessageFields,
    },
    next: { ...configNext, InvalidEffortError: noSteps, RoutingRefusedError: noSteps },
    texts: {
      ...configTexts,
      InvalidEffortError: (error) => error.message,
      RoutingRefusedError: (error) => error.message,
    },
    render: (value) => {
      const lines = [
        `Requested:        ${value.requested.model} (${value.requested.family}) @ ${value.requested.effort}`,
      ];
      if (value.route.kind === "anchor") {
        lines.push(
          `Through anchor:   ${value.route.anchor.model} @ ${value.route.anchor.effort} (${value.route.toAnchor})`,
        );
      }
      lines.push(
        `Selected provider: ${value.selected.provider}`,
        `Selected family:  ${value.selected.family}`,
      );
      if (value.selected.thinking !== undefined) {
        lines.push(`Selected thinking: ${value.selected.thinking}`);
      }
      lines.push(
        `Concrete model:   ${value.selected.concreteModel}`,
        `Relationship:     ${value.relationship}`,
        `Reason:           ${value.reason}`,
      );
      return lines.join("\n");
    },
  });
}

// ── agent probe ─────────────────────────────────────────────────────────────────

const AgentProbeOutput = Schema.Struct({
  providers: Schema.Array(
    Schema.Struct({
      provider: Schema.String,
      available: Schema.Boolean,
      enabled: Schema.Boolean,
    }),
  ),
  next: Schema.Array(NextStep),
});

/** The states a probe ends in, each with the function that builds its steps. */
const agentProbeAnswers = withSteps([
  ["enabled-missing", enabledMissingSteps],
  ["differs", providersDifferSteps],
  ["matches", providersMatchSteps],
]);

/** `agent probe` over the shell that runs each provider's `--version`. */
function makeAgentProbeCommand(layers: AgentLayers) {
  return defineHomeCommand({
    name: "probe",
    summary: "Check which provider executables are available on PATH",
    help: "phax agent probe checks which provider executables are available on PATH. It never throws on an unavailable provider.",
    input: {},
    output: reject(AgentProbeOutput),
    answers: agentProbeAnswers,
    run: ({ preflight, nextFor }) =>
      Effect.gen(function* () {
        const home = yield* usableHomeOf(preflight, "agent probe");
        const { providerConfig } = yield* loadConfigs(layers, home);
        const { source } = yield* readProviderConfigFile(home).pipe(
          Effect.provide(layers.fileSystem),
          Effect.mapError(routingRefused),
          Effect.mapError(exposeMessage),
        );
        const results = yield* probeProviders(providerConfig).pipe(Effect.provide(layers.shell));
        const providers = results.map(({ provider, available }) => ({
          provider,
          available,
          enabled:
            providerConfig.providers[provider as keyof typeof providerConfig.providers]?.enabled ===
            true,
        }));
        return {
          providers,
          next: agentProbeAnswers.steps(
            providerFlagStatesOf(providerConfig, results, source),
            nextFor,
          ),
        };
      }),
    exits: configErrors,
    errors: configFields,
    next: configNext,
    texts: configTexts,
    render: (value) =>
      [
        ...value.providers.map(
          ({ provider, available, enabled }) =>
            `  ${provider}: ${available ? "available" : "unavailable"}${enabled ? "" : " (disabled in config)"}`,
        ),
        ...(value.next.length === 0 ? [] : [stepList(value.next)]),
      ].join("\n"),
  });
}

// ── agent setup providers ───────────────────────────────────────────────────────

const AgentSetupProvidersOutput = Schema.Struct({
  write: Schema.Boolean,
  withRouting: Schema.Boolean,
  retiredRemoved: Schema.Array(Schema.String),
  retiredReplaced: Schema.Array(Schema.String),
  fieldsDropped: Schema.Array(Schema.String),
  catalogAdded: Schema.Array(Schema.String),
  enabled: Schema.Array(Schema.String),
  disabled: Schema.Array(Schema.String),
  unchanged: Schema.Array(Schema.String),
  providerConfigPath: Schema.String,
  backupPath: Schema.NullOr(Schema.String),
  modelRoutingPath: Schema.String,
  routingScaffolded: Schema.Boolean,
  written: Schema.Array(Written),
  next: Schema.Array(NextStep),
});

/** The states a provider setup ends in, each with the function that builds its steps. */
const agentSetupProvidersAnswers = withSteps([
  ["preview/changes", setupPreviewChangesSteps],
  ["preview/unchanged", setupPreviewUnchangedSteps],
  ["written", setupWrittenSteps],
]);

/** A setup step failed: today's sentence. */
const setupFailed = (error: { readonly message: string }): AgentSetupError =>
  new AgentSetupError({ message: `the setup failed: ${error.message}` });

function makeAgentSetupProvidersCommand(layers: AgentLayers) {
  return defineHomeCommand({
    name: "providers",
    summary: "Write providers.json in the phax home from live executable probes",
    help: "phax agent setup providers writes providers.json in the phax home from live probes of the provider executables. A first write enables the installed providers, and an existing file keeps its flags. Preview the change with --dry-run, and write it with --yes.",
    input: {
      flags: reject(
        Schema.Struct({
          dryRun: Schema.optionalKey(
            Schema.Boolean.annotate({
              description: "Report what would change, and write nothing",
            }),
          ),
          yes: Schema.optionalKey(Schema.Boolean).annotateKey({
            description: "Write the reconciled config, after writing a timestamped backup",
            [AliasAnnotationId]: "y",
          }),
          prune: Schema.optionalKey(
            Schema.Boolean.annotate({
              description: "Disable the providers whose executable is unavailable, too",
            }),
          ),
          withRouting: Schema.optionalKey(
            Schema.Boolean.annotate({
              description:
                "Scaffold model-routing.json in the phax home from defaults when it is absent, and never overwrite it",
            }),
          ),
        }),
      ),
    },
    output: reject(AgentSetupProvidersOutput),
    answers: agentSetupProvidersAnswers,
    retiredOptions: { write: WRITE_RETIRED },
    run: ({ input, preflight, nextFor }) =>
      Effect.gen(function* () {
        const confirmation = confirmationOf({
          dryRun: input.flags.dryRun === true,
          yes: input.flags.yes === true,
        });
        const withRouting = input.flags.withRouting ?? false;
        const planned = yield* planProviderSetup({
          prune: input.flags.prune ?? false,
          withRouting,
          home: yield* usableHomeOf(preflight, "agent providers"),
        }).pipe(
          Effect.provide(Layer.merge(layers.fileSystem, layers.shell)),
          Effect.mapError(setupFailed),
        );
        if (confirmation === "required" && planned.wouldWrite) {
          return yield* Effect.fail(
            confirmationRequired("agent setup providers", `write ${planned.providerConfigPath}`),
          );
        }
        // A preview, or an unconfirmed call with nothing to write, reports the plan.
        const write = confirmation === "yes";
        const result = write
          ? yield* applyProviderSetup(planned).pipe(
              Effect.provide(layers.fileSystem),
              Effect.mapError(setupFailed),
            )
          : {
              plan: planned.plan,
              backupPath: undefined,
              routingScaffolded: false,
              providerConfigPath: planned.providerConfigPath,
              modelRoutingPath: planned.modelRoutingPath,
            };
        const { plan, backupPath, routingScaffolded, providerConfigPath, modelRoutingPath } =
          result;
        const preview = planned.wouldWrite
          ? { "preview/changes": { prune: input.flags.prune ?? false, withRouting } }
          : { "preview/unchanged": true as const };
        return {
          write,
          withRouting,
          retiredRemoved: [...plan.retiredRemoved],
          retiredReplaced: [...plan.retiredReplaced],
          fieldsDropped: [...plan.fieldsDropped],
          catalogAdded: [...plan.catalogAdded],
          enabled: [...plan.enabled],
          disabled: [...plan.disabled],
          unchanged: [...plan.unchanged],
          providerConfigPath,
          backupPath: backupPath ?? null,
          modelRoutingPath,
          routingScaffolded,
          written: yield* writtenAbsolute(
            [
              ...(write ? [providerConfigPath] : []),
              ...(backupPath === undefined ? [] : [backupPath]),
              ...(routingScaffolded ? [modelRoutingPath] : []),
            ],
            layers,
          ),
          next: agentSetupProvidersAnswers.steps(
            write ? { written: true as const } : preview,
            nextFor,
          ),
        };
      }).pipe(Effect.mapError(exposeMessage)),
    exits: { AgentSetupError: 2, ...confirmationExits },
    errors: { AgentSetupError: MessageFields, ...confirmationErrors },
    next: { AgentSetupError: noSteps, ...confirmationNext },
    texts: { AgentSetupError: (error) => error.message, ...confirmationTexts },
    render: (value) => {
      const lines: string[] = [];
      if (value.retiredRemoved.length > 0) {
        lines.push(
          `${value.write ? "Dropped" : "Would drop"} models phax no longer routes to (${value.retiredRemoved.length}): ${value.retiredRemoved.join(", ")}`,
        );
      }
      if (value.retiredReplaced.length > 0) {
        lines.push(
          `${value.write ? "Listed" : "Would list"} in their place: ${value.retiredReplaced.join(", ")}`,
        );
      }
      if (value.fieldsDropped.length > 0) {
        lines.push(
          `${value.write ? "Dropped" : "Would drop"} fields phax no longer reads (${value.fieldsDropped.length}): ${value.fieldsDropped.join(", ")}`,
        );
      }
      if (value.catalogAdded.length > 0) {
        lines.push(
          `  ${value.write ? "added" : "would add"} from phax's catalog: ${value.catalogAdded.join(", ")}`,
        );
      }
      const upToDate = value.enabled.length === 0 && value.disabled.length === 0;
      if (!value.write) {
        lines.push("Dry run — no changes written.");
        if (value.enabled.length > 0) {
          lines.push(`Would enable (${value.enabled.length}):`);
          for (const p of value.enabled) lines.push(`  + ${p}`);
        }
        if (value.disabled.length > 0) {
          lines.push(`Would disable (${value.disabled.length}):`);
          for (const p of value.disabled) lines.push(`  - ${p}`);
        }
        if (upToDate) lines.push("All providers already up-to-date.");
        if (value.unchanged.length > 0) {
          lines.push(`Unchanged (${value.unchanged.length}): ${value.unchanged.join(", ")}`);
        }
        if (value.next.length > 0) lines.push(stepList(value.next));
        return lines.join("\n");
      }
      if (upToDate) {
        lines.push("All providers already up-to-date.");
      } else {
        if (value.enabled.length > 0) {
          lines.push(`Enabled (${value.enabled.length}):`);
          for (const p of value.enabled) lines.push(`  + ${p}`);
        }
        if (value.disabled.length > 0) {
          lines.push(`Disabled (${value.disabled.length}):`);
          for (const p of value.disabled) lines.push(`  - ${p}`);
        }
      }
      lines.push(`Config written to: ${value.providerConfigPath}`);
      if (value.backupPath !== null) lines.push(`Backup written to: ${value.backupPath}`);
      if (value.withRouting) {
        lines.push(
          value.routingScaffolded
            ? `Routing config scaffolded: ${value.modelRoutingPath}`
            : `Routing config already exists, skipped: ${value.modelRoutingPath}`,
        );
      }
      return lines.join("\n");
    },
  });
}

// ── The group ───────────────────────────────────────────────────────────────────

/** The `agent` group over these layers; the program instance uses the real adapters. */
export function makeAgentGroup(layers: AgentLayers = REAL_AGENT_LAYERS) {
  return defineGroup({
    name: "agent",
    summary: "Inspect and manage model routing and provider configuration",
    commands: [
      makeAgentModelsCommand(layers),
      makeAgentResolveCommand(layers),
      makeAgentProbeCommand(layers),
      defineGroup({
        name: "setup",
        summary: "Set up provider integrations",
        commands: [makeAgentSetupProvidersCommand(layers)],
      }),
    ],
  });
}

export const agentGroup = makeAgentGroup();

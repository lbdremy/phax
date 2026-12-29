// `phax schema upgrade` as the runner reads it: stamps phax.json, phax.local.json and the phax
// home's config.json when they are still in the 0.47 shape, changing only `$schema` and `version`
// (only config.json outside a project). Its answer says whether it upgraded layers or found them
// current, lists each rewritten layer with its format, and the files it wrote as written-file
// records (none when current), and the steps that follow. A layer it cannot stamp is refused with exit 2, and nothing is
// written. A failed write exits 1 naming the layers rewritten and those not.
import { Effect } from "effect";
import * as Schema from "effect/Schema";
import { locatePhaxConfig } from "../../app/loadConfig.js";
import { upgradeConfigLayers } from "../../app/upgradeConfigLayers.js";
import { configCurrentSteps, configUpgradedSteps } from "../../domain/nextSteps/configSteps.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { NodeFileSystemLayer } from "../../infra/fs.js";
import { FileSystem } from "../../ports/fs.js";
import { NextStep } from "../../schemas/nextStep.js";
import { currentSchemaUrl } from "../../schemas/persisted.js";
import {
  defineGroup,
  noSteps,
  reject,
  withSteps,
  Written,
  written,
} from "../commandLibrary/contract/index.js";
import { defineHomeCommand, exposeMessage, gitRoot, recordedPath, usableHomeOf } from "./shared.js";

const SchemaUpgradeOutput = Schema.Struct({
  kind: Schema.Literals(["upgraded", "current"]),
  files: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      format: Schema.Literals(["phax-config", "phax-user-overlay"]),
    }),
  ),
  written: Schema.Array(Written),
  next: Schema.Array(NextStep),
});

/** The states an upgrade ends in, each with the function that builds its steps. */
const schemaUpgradeAnswers = withSteps([
  ["upgraded", configUpgradedSteps],
  ["current", configCurrentSteps],
]);

const schemaUpgradeCommand = defineHomeCommand({
  name: "upgrade",
  summary: "Stamp phax.json and its overlays with their published format when a release asks",
  help: "phax schema upgrade stamps phax.json and its overlays with their published format when a release asks for it. It changes only $schema and version.",
  input: {},
  output: reject(SchemaUpgradeOutput),
  answers: schemaUpgradeAnswers,
  run: ({ preflight, nextFor }) =>
    Effect.gen(function* () {
      const cwd = process.cwd();
      const home = yield* usableHomeOf(preflight, "schema upgrade");
      const result = yield* upgradeConfigLayers({ cwd, home });
      const root = gitRoot(cwd);
      // Each rewritten layer as the disk holds it now: its record's format is its `$schema`.
      const records = yield* Effect.forEach(result.files, (file) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem;
          return yield* written(recordedPath(file.path, root), yield* fs.readBytes(file.path));
        }),
      ).pipe(Effect.orDie);
      // Outside a project only config.json is stamped, and `phax validate` is refused there.
      const inProject = locatePhaxConfig(cwd) !== undefined;
      const state =
        result.kind === "current" ? { current: true as const } : { upgraded: true as const };
      return {
        kind: result.kind,
        files: result.files,
        written: records,
        next: schemaUpgradeAnswers.steps(inProject ? state : {}, nextFor),
      };
    }).pipe(Effect.provide(NodeFileSystemLayer), Effect.mapError(exposeMessage)),
  // Each refusal is corrected in the file it names.
  next: { ConfigLayerUpgradeRefusedError: noSteps, ConfigLayerWriteFailedError: noSteps },
  exits: { ConfigLayerUpgradeRefusedError: 2, ConfigLayerWriteFailedError: 1 },
  errors: {
    ConfigLayerUpgradeRefusedError: Schema.Struct({
      message: Schema.String,
      file: Schema.String,
    }),
    ConfigLayerWriteFailedError: Schema.Struct({
      message: Schema.String,
      file: Schema.String,
      rewritten: Schema.Array(Schema.String),
      notRewritten: Schema.Array(Schema.String),
    }),
  },
  texts: {
    ConfigLayerUpgradeRefusedError: (error) => error.message,
    ConfigLayerWriteFailedError: (error) => error.message,
  },
  render: (value) =>
    value.kind === "upgraded"
      ? [
          ...value.files.map((file) => `Upgraded ${file.path} to ${currentSchemaUrl(file.format)}`),
          ...(value.next.length === 0 ? [] : [stepList(value.next)]),
        ].join("\n")
      : "Every configuration layer is current",
});

export const schemaGroup = defineGroup({
  name: "schema",
  summary: "Upgrade the configuration layers to the running phax",
  commands: [schemaUpgradeCommand],
});

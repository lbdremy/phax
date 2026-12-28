// `phax schema upgrade` as the runner reads it: stamps phax.json, phax.local.json and the phax
// home's config.json when they are still in the 0.47 shape, changing only `$schema` and `version`
// (only config.json outside a project). Its answer says whether it upgraded layers or found them
// current, lists each rewritten layer with its format, and the files it wrote as written-file
// records (none when current). A layer it cannot stamp is refused with exit 2, and nothing is
// written. A failed write exits 1 naming the layers rewritten and those not.
import { Effect } from "effect";
import * as Schema from "effect/Schema";
import { upgradeConfigLayers } from "../../app/upgradeConfigLayers.js";
import { NodeFileSystemLayer } from "../../infra/fs.js";
import { FileSystem } from "../../ports/fs.js";
import { currentSchemaUrl } from "../../schemas/persisted.js";
import {
  defineGroup,
  noSteps,
  reject,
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
});

const schemaUpgradeCommand = defineHomeCommand({
  name: "upgrade",
  summary: "Stamp phax.json and its overlays with their published format when a release asks",
  help: "phax schema upgrade stamps phax.json and its overlays with their published format when a release asks for it. It changes only $schema and version.",
  input: {},
  output: reject(SchemaUpgradeOutput),
  run: ({ preflight }) =>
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
      return { kind: result.kind, files: result.files, written: records };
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
      ? value.files
          .map((file) => `Upgraded ${file.path} to ${currentSchemaUrl(file.format)}`)
          .join("\n")
      : "Every configuration layer is current",
});

export const schemaGroup = defineGroup({
  name: "schema",
  summary: "Upgrade the configuration layers to the running phax",
  commands: [schemaUpgradeCommand],
});

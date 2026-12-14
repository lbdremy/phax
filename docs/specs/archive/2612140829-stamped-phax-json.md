---
status: Completed
date: 2026-12-14
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-14
  baseline: 2cac801
---
# Stamped phax.json and its overlays

## 1. Context

phax reads its configuration from three layers. The first is phax.json, the team's baseline, committed and protected in every run by its own path. The second is phax.local.json beside it, the operator's own and gitignored. The third is config.json in the phax home, which serves every project on the machine. Re-checked on main on 2026-12-14.

phax.json versioning today: `"version": 1` is required (`Schema.Literal(1)`), and `$schema` is optional and may be any string. `phax init` (both the wizard and the non-interactive path) writes `"$schema": "./phax.schema.json"` and `"version": 1`, and generates phax.schema.json and phax.user.schema.json from the installed binary. `phax schema upgrade` regenerates those two files, loads no configuration, and 'never modifies phax.json'. The overlays carry neither key: their schema refuses `$schema` and `version` as unexpected keys.

Where the integer `version` is read or written: the phax.json decoder; buildPhaxConfig and initProject, which write it; mergeConfigLayers, which copies it (and the project's `$schema`) into the merged config; the run folder's copy of phax.json, which is that merged config; the `config/phax-config` corpus cases; and the examples in README.md, docs/security.md, docs/plan-extraction-model.md and examples/hello-world/phax.json. Nothing branches on its value.

Readers of the layers: loadConfig (every command that loads the configuration, through phax.json's discovery from the working directory or from the main checkout), homeStateRoot (the global overlay, outside any project), the init wizard (an existing phax.json's name), and the plan-approval code link, which reads phax.json's `code` key alone so that no other config problem blocks an approval. None of them goes through the bridge. Writers: `phax init`, `phax records init` (patches `records` and keeps every other member, `$schema` included), and run start, which writes `<run folder>/phax.json` as the merged config. No module reads that file back, and `phax resume --reload-config` does not rewrite it.

What is already true:
- Config refusals exit 2. An older shape is already refused by name, pointing at docs/upgrading.md: `oracles` (0.33.0), an array gate profile, and a missing `beforeGate` (0.43.0). Past phax.json changes were migrated by hand.
- config-snapshot.json (stamped 0.47.0) keeps each layer as the JSON that was read, as any JSON. `phax resume` resolves those layers with every check loadConfig runs, so a resumed run is already held to the running phax's config shape. `--reload-config` replaces the layers without resolving the old ones.
- run-status and config-snapshot are stamped 0.47.0 and 0.48.0 changes neither, so 0.48.0 resumes runs that 0.47.0 started.
- phaxConfig.ts is in CLOSURE_FORBIDDEN_FILES: it holds the resolution and the editor schemas, and it imports a domain type (Protection). The shape's sub-schemas live in securityConfig.ts, recordsConfig.ts and assignments.ts (outside the closure) and in architecture.ts and surface.ts (already allowlisted). securityConfig.ts imports types from src/domain/security/types.ts, which imports nothing.

0.47.0 is released. This spec ships in 0.48.0, the open release. New current shapes are stamped 0.48.0 through a `next` snapshot.

Ground read:

- `docs/briefs/stamped-phax-json.md` — The brief: the operator's direction of 2026-12-10 (stamped format, no integer version, phax never rewrites phax.json silently), three questions for §9, and what is out of scope.
- `src/schemas/phaxConfig.ts` — PhaxConfigSchema: `$schema` optional and any string, `version: Literal(1)` required. PhaxUserOverlaySchema has neither key and refuses both as unexpected. decodePhaxConfig, decodePhaxUserOverlay, the editor-schema functions, decodeCodeLinkDeclaration, and the resolution (Resolved*, resolve*, defaults). It imports securityConfig.ts, recordsConfig.ts, assignments.ts, architecture.ts, surface.ts and a type from src/domain/security/protectedPaths.ts.
- `src/app/loadConfig.ts` — Reads the three layers (phax.json, phax.local.json beside it, config.json in the phax home) as JSON, runs a series of refusals on the raw JSON, then decodes and merges them. Already refuses older shapes by name, pointing at docs/upgrading.md: `oracles`, an array gate profile, a missing `beforeGate`. Not through the bridge. homeStateRoot reads the global overlay outside any project.
- `src/domain/config/mergeLayers.ts` — The merged config copies the project's `$schema` and `version` into ResolvedConfig.raw.
- `src/app/configSnapshot.ts` — The snapshot keeps each layer as the JSON that was read. resolveConfigSnapshot runs the snapshot's layers through resolveConfigLayers, so a resumed run is held to the running phax's config shape. reloadConfigSnapshot replaces the layers without resolving the old ones.
- `src/app/resume.ts` — `phax resume` reads the snapshot (line 546). With --reload-config it replaces it from the main checkout's layers, and otherwise it resolves the snapshot (line 580).
- `src/app/runFolder.ts` — Line 81 writes `<run folder>/phax.json` as JSON.stringify(config.raw), the merged config. No src/ module reads it.
- `src/app/initProject.ts` — `phax init` (non-interactive path) writes phax.json with `$schema: ./phax.schema.json` and `version: 1`, plus phax.schema.json and phax.user.schema.json. upgradeConfigSchema backs `phax schema upgrade` and rewrites only the two schema files.
- `src/app/initWizard.ts` — The `phax init` wizard. It writes the same three files and reads an existing phax.json's name with decodePhaxConfig.
- `src/domain/init/buildConfig.ts` — buildPhaxConfig writes `$schema: ./phax.schema.json` and `version: 1`.
- `src/cli/definitions/schema.ts` — `phax schema upgrade`: 'Regenerate phax.schema.json from the installed binary's config contract; never modifies phax.json'. It answers kind updated|current with schemaPath, userSchemaPath and written. It refuses with exit 1 when there is no phax.json, and loads no configuration.
- `src/cli/definitions/init.ts` — `phax init --json` answers configPath, schemaPath, schemaReference and written records for phax.json, phax.schema.json and phax.user.schema.json.
- `src/app/configureRecords.ts` — `phax records init` patches `records` into phax.json and keeps every other parsed member, `$schema` included.
- `src/app/codeLink.ts` — A plan approval reads only phax.json's `code` key (readPhaxJsonObject plus decodeCodeLinkDeclaration), so that no other config problem blocks an approval.
- `src/schemas/persisted.ts` — The bridge: readPersisted, readRunFile/RunFileRead, currentShapeOnly (the live-run pattern), the newer-stamp refusal, withSchemaUrl and currentSchemaUrl.
- `src/schemas/schemaUrl.ts` — FORMAT_IDS has 56 ids and no config format. schemaUrlField accepts the format's URL at any X.Y.Z. editorJsonSchema renders the local editor schemas.
- `src/schemas/release.ts` — PHAX_RELEASE is 0.48.0. CURRENT_STAMPS: run-status 0.47.0 and config-snapshot 0.47.0, so 0.48.0 resumes runs that 0.47.0 started.
- `tests/unit/architecturalGuards.test.ts` — CLOSURE_SRC_ALLOWLIST is exact. CLOSURE_FORBIDDEN_FILES lists vibeOutput.ts, phaxConfig.ts and persisted.ts. BRIDGE_ONLY_DECODERS is typed over every FormatId and is the only structure keyed by format id.
- `.claude/skills/guard-lifts/SKILL.md` — A new closure module goes in CLOSURE_SRC_PENDING and a new format id in BridgePendingFormat, both merged before `phax run` and restored after the merge.
- `docs/specs/archive/2612100848-stamped-run-files.md` — The stamping pattern: format ids with a pre-schema shape, a frozen pre-schema module, the bridge as the only reader, corpus rules (`constraint <path> <keyword>`), live readers that take only the current shape, and the guard lifts.
- `docs/specs/archive/2612110752-stamped-run-files-follow-up.md` — The schema-decoder parity check over every format, beyond-JSON-Schema marks, and the run's phax.json copy deferred to this spec.
- `tests/behaviourCorpus/cases/config/phax-config.json` — Existing config corpus subjects `config/phax-config` and `config/phax-user-overlay` (76 cases in the first), with integer-version inputs.
- `README.md` — 'Set up a project' shows a phax.json with `./phax.schema.json` and `version: 1`. 'Check and upgrade' says `phax schema upgrade` regenerates the editor schemas. 'Persisted formats' says the run's copy of phax.json is the one unstamped run-folder file.
- `docs/upgrading.md` — 'After every upgrade' runs `phax schema upgrade`. Past phax.json changes were refused by name with exit 2 and migrated by hand (0.43.0 gate profiles, 0.33.0 `oracles`).
- `docs/json-output.md` — Line 147: the run's copy of phax.json is the one run file whose written-file `format` is null.

## 2. Problem

phax.json has two versioning schemes, and neither is the one every other file phax reads uses. The integer `version` is outside every release check: a configuration field can change without a snapshot, a frozen shape or a corpus case noticing. `$schema` points at a local file generated from whatever binary last ran `phax schema upgrade`, not at a published, frozen shape. So an editor or an agent writing phax.json validates against a moving target. Nothing tells a reader which release a phax.json was written for. The overlays name no shape at all.

That gap reaches the run records. The operator decided on 2026-12-10 that config-snapshot.json keeps each layer as the JSON that was read, so the snapshot's published schema says nothing about the layers. Until each layer names its own shape, a reader of a snapshot cannot validate what a run was configured with.

The run folder also keeps a second copy of the configuration, `<run folder>/phax.json`. It is a merge that no file holds, carries the integer `version`, is never read, and goes stale on `--reload-config`. It is the last run-folder JSON file without a format.

## 3. Product goal

phax.json and its two overlays become stamped formats of `@lbdremy/phax-schemas`, held to the same contract as every persisted format. Each layer's `$schema` names its published format at the release that shapes it. Each is read only through the bridge, keeps its integer-version shape in a frozen pre-schema module, and is covered by the behaviour corpus and the parity check. The integer `version` goes. An older layer is never rewritten silently: phax refuses it and names the one command that upgrades it, which the operator runs. A run's snapshot then names each layer's shape, and the snapshot's own format does not move.

> Every configuration file phax reads names its published shape in `$schema`, and phax changes the operator's file only when the operator runs the command that does it.

## 4. Terminology

- **layer** — One of the three configuration files phax reads: phax.json (the project layer), phax.local.json beside it (the local overlay), and config.json in the phax home (the global overlay).
- **phax-config** — The format id of phax.json. Its documents start with `$schema`: `https://docs.phax.run/schemas/phax-config/<X.Y.Z>.json`.
- **phax-user-overlay** — The format id shared by phax.local.json and the phax home's config.json. Their `$schema` is `https://docs.phax.run/schemas/phax-user-overlay/<X.Y.Z>.json`, and they accept the keys an overlay accepts today.
- **current shape** — The shape phax reads and writes now. For both formats it is stamped 0.48.0, recorded as the `next` snapshot until 0.48.0 is cut.
- **pre-schema shape** — The shape phax 0.47.x reads, before the stamp. For phax.json: `"version": 1`, and a `$schema` that is absent or is not a `https://docs.phax.run/schemas/` URL (typically `./phax.schema.json`). For an overlay: no `$schema`. Each is read by one frozen module named `pre-schema`.
- **older-shape refusal** — The refusal, with exit 2, of a configuration that has a layer in its pre-schema shape. It names every such layer and `phax schema upgrade`.
- **config-loading command** — Any command that loads the configuration through the three layers: `phax validate`, `phax run`, `phax resume`, `phax ls`, `phax plans lint`, the artifact commands that read gate profiles, and every other command that calls the config loader, inside or outside a project.
- **the bridge** — `src/schemas/persisted.ts`: the one module that reads a persisted document by its shape, and the only module besides each format's declaring module that names that format's file decoder.
- **constraint case** — A refused behaviour-corpus case named `constraint <path> <keyword>` (for example `constraint security.profile enum`), refused at the path it names, for one constraint of a format's snapshot.

## 5. Functional requirements

### 5.1 phax.json is the phax-config format

THE system SHALL read phax.json as the `phax-config` format, whose current shape requires `$schema` naming `phax-config` at a release.

### 5.2 The overlays are the phax-user-overlay format

THE system SHALL read phax.local.json and the phax home's config.json as the `phax-user-overlay` format, whose current shape requires `$schema` naming `phax-user-overlay` at a release.

### 5.3 The integer version goes

IF a phax.json whose `$schema` names `phax-config` carries a `version` key THEN the system SHALL refuse it with exit 2, naming the file and `version`.

### 5.4 Nothing else the layers configure changes

THE current shape of each format SHALL accept exactly the keys and values phax 0.47.x accepts in that layer, apart from `$schema` and `version`, and the resolved configuration of an upgraded layer SHALL equal the one phax 0.47.x resolved from it.

### 5.5 Two formats with a pre-schema shape

THE system SHALL register `phax-config` and `phax-user-overlay` as formats with a pre-schema shape. Each has a current shape stamped 0.48.0 and a pre-schema shape that is one frozen module reading what phax 0.47.x reads in that layer.

### 5.6 Published in the schemas package

`@lbdremy/phax-schemas` SHALL publish, for each of the two formats, the JSON Schema of each of its shapes and a parse function whose success names the shape it read.

### 5.7 Which documents are the pre-schema shape

WHEN the system reads a phax.json whose `$schema` is absent or is not a `https://docs.phax.run/schemas/` URL, or an overlay without `$schema`, THE system SHALL read it only by that format's frozen pre-schema module and report the shape it read as `pre-schema`.

### 5.8 An older layer is refused, never lifted

IF a config-loading command finds a layer in its pre-schema shape THEN the system SHALL refuse with exit 2, before any other check of the configuration, naming every layer in that shape and `phax schema upgrade`, and SHALL write nothing.

### 5.9 phax schema upgrade stamps the older layers

WHEN the operator runs `phax schema upgrade` and a layer is in its pre-schema shape THE system SHALL rewrite that layer so that its first member is `$schema` naming its format at the current stamp and it has no `version`, keep the file's text outside those two members unchanged, and print each file it rewrote.

### 5.10 Which layers phax schema upgrade reads

`phax schema upgrade` SHALL act on the phax.json found from the working directory, the phax.local.json beside it and the phax home's config.json, and outside a project on the phax home's config.json alone, without loading the configuration.

### 5.11 Nothing to upgrade

WHILE no layer is in its pre-schema shape `phax schema upgrade` SHALL write no file and SHALL say that every layer is current.

### 5.12 An older layer the frozen module refuses

IF a layer without the current stamp is not read by its frozen pre-schema module THEN `phax schema upgrade` SHALL refuse with a non-zero exit, naming the file and its first violation, and SHALL write no layer.

### 5.13 No local editor schemas

THE system SHALL write neither phax.schema.json nor phax.user.schema.json, from `phax init` or `phax schema upgrade`.

### 5.14 phax init writes a stamped phax.json

WHEN `phax init` creates phax.json THE system SHALL write `$schema` as its first key, naming `phax-config` at the current stamp, and no `version` key.

### 5.15 A newer stamp is refused

IF a layer names its format at a release newer than the running phax THEN the system SHALL refuse it, naming the file and saying to upgrade phax, and no command SHALL rewrite that file.

### 5.16 Read through the bridge only

THE system SHALL read every layer only through bridge readers, and each format's file decoder SHALL be named only by the bridge and by the src/schemas module that declares it.

### 5.17 The code link still reads `code` alone

WHEN a plan approval reads phax.json's `code` key THE system SHALL read that key in either shape of phax.json and refuse only a newer stamp.

### 5.18 Each snapshot layer names its shape

WHEN phax takes or reloads a configuration snapshot THE system SHALL keep each layer as the JSON that was read, its `$schema` included, and SHALL write the snapshot in the config-snapshot format and stamp it wrote before this change.

### 5.19 A snapshot with an older layer is refused on resume

IF `phax resume` without `--reload-config` would resolve a snapshot that has a layer in its pre-schema shape THEN the system SHALL refuse with exit 2, naming config-snapshot.json, the layer and `phax resume <run> --reload-config`, and SHALL write nothing.

### 5.20 No copy of phax.json in the run folder

THE system SHALL NOT write phax.json into a run folder.

### 5.21 Written-file records name the stamp

WHEN `phax init` or `phax schema upgrade` reports a layer as a written file THE system SHALL give that layer's `$schema` as the record's `format`.

### 5.22 Covered by the behaviour corpus

THE behaviour corpus SHALL hold, for each of the two formats: accepted current cases that together set every property path of its current snapshot; one refused current case per constraint, named `constraint <path> <keyword>`; an accepted and a refused pre-schema case with one refused case per constraint of the pre-schema snapshot; and, for `phax-config`, encode cases that set every property path. The parity check SHALL cover both formats' current and pre-schema snapshots.

### 5.23 The docs say what 0.48.0 does

THE documentation SHALL describe the change in a 0.48.0 entry of docs/upgrading.md and SHALL list the two formats in the README's persisted formats table. It SHALL show stamped layers in every phax.json and overlay example, and SHALL drop the run's phax.json copy from the unstamped exceptions in the README and docs/json-output.md.

## 6. Surface

### file: phax.json — normative

Summary: phax.json names its published format and release in `$schema`, so an editor or an agent validates it against the shape this phax reads, and the integer `version` is gone.

before:

    {
      "$schema": "./phax.schema.json",
      "version": 1,
      "name": "garden",
      "beforeGate": [],
      "gateProfiles": {
        "standard": {
          "protectedPaths": [],
          "beforeGate": [],
          "steps": [{ "command": "pnpm test", "surface": "local", "firing": "every-phase" }]
        }
      }
    }

after:

    {
      "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
      "name": "garden",
      "beforeGate": [],
      "gateProfiles": {
        "standard": {
          "protectedPaths": [],
          "beforeGate": [],
          "steps": [{ "command": "pnpm test", "surface": "local", "firing": "every-phase" }]
        }
      }
    }

### file: phax.local.json and ~/.phax/config.json — normative

Summary: A personal configuration layer names its published overlay format in `$schema`.

before:

    {
      "publish": { "auto": true },
      "security": { "agentCommands": ["pnpm vitest run"] }
    }

after:

    {
      "$schema": "https://docs.phax.run/schemas/phax-user-overlay/0.48.0.json",
      "publish": { "auto": true },
      "security": { "agentCommands": ["pnpm vitest run"] }
    }

### cli: any config-loading command on a 0.47 project — indicative

Summary: On a project configured for phax 0.47, the first 0.48.0 command that loads the configuration stops with exit 2, names each older file and says to run `phax schema upgrade`.

before:

    $ phax validate
    phax.json is valid

after:

    $ phax validate
    Configuration written for phax 0.47 or earlier is not read:
      /work/garden/phax.json: "version": 1, and $schema "./phax.schema.json" names no published format
      /work/garden/phax.local.json: no $schema
    Run `phax schema upgrade`, review the change and commit phax.json (see docs/upgrading.md).
    $? = 2

### cli: phax schema upgrade — normative

Summary: `phax schema upgrade` stamps each configuration layer still in the 0.47 shape, changing only `$schema` and `version`, and no longer writes local editor schemas.

before:

    $ phax schema upgrade
    Updated /work/garden/phax.schema.json
    Updated /work/garden/phax.user.schema.json

after:

    $ phax schema upgrade
    Upgraded /work/garden/phax.json to https://docs.phax.run/schemas/phax-config/0.48.0.json
    Upgraded /work/garden/phax.local.json to https://docs.phax.run/schemas/phax-user-overlay/0.48.0.json
    Upgraded /home/gardener/.phax/config.json to https://docs.phax.run/schemas/phax-user-overlay/0.48.0.json
    $ git diff phax.json
    -  "$schema": "./phax.schema.json",
    -  "version": 1,
    +  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
    $ phax schema upgrade
    Every configuration layer is current

### cli: phax schema upgrade --json — indicative

Summary: The JSON answer of `phax schema upgrade` lists each layer it stamped with its format, instead of the two local schema paths.

before:

    { "kind": "updated", "schemaPath": "/work/garden/phax.schema.json", "userSchemaPath": "/work/garden/phax.user.schema.json", "written": [ … ] }

after:

    { "kind": "upgraded",
      "files": [
        { "path": "/work/garden/phax.json", "format": "https://docs.phax.run/schemas/phax-config/0.48.0.json" },
        { "path": "/work/garden/phax.local.json", "format": "https://docs.phax.run/schemas/phax-user-overlay/0.48.0.json" }
      ],
      "written": [ { "path": "phax.json", "format": "https://docs.phax.run/schemas/phax-config/0.48.0.json", … }, … ] }
    { "kind": "current", "files": [], "written": [] }

### cli: phax init — normative

Summary: `phax init` writes a stamped phax.json and no local schema files.

before:

    $ phax init --yes
    Created PHAX config: /work/garden/phax.json
    Created JSON Schema: /work/garden/phax.schema.json

after:

    $ phax init --yes
    Created PHAX config: /work/garden/phax.json
    $ head -2 phax.json
    {
      "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",

### cli: phax resume on a run 0.47.0 started — indicative

Summary: Resuming a run whose configuration snapshot holds a 0.47 layer is refused and names `--reload-config`, which takes the upgraded files instead.

before:

    $ phax resume garden-sync --yes
    (the snapshot's version 1 layers resolve and the run resumes)

after:

    $ phax resume garden-sync --yes
    /work/garden/.phax/runs/example.garden-sync/config-snapshot.json: its project layer (phax.json) was read in the 0.47 shape ("version": 1). Run `phax schema upgrade`, commit, then `phax resume garden-sync --reload-config`.
    $? = 2

### file: <run folder>/config-snapshot.json — normative

Summary: Each layer of a run's configuration snapshot names its own published shape, while the snapshot's own format and stamp stay the same.

before:

    {
      "$schema": "https://docs.phax.run/schemas/config-snapshot/0.47.0.json",
      "takenAt": "2026-12-14T09:14:03.000Z",
      "sources": { "project": "phax.json", "localOverlay": "phax.local.json", "globalOverlay": null },
      "layers": {
        "project": { "$schema": "./phax.schema.json", "version": 1, "name": "garden", … },
        "localOverlay": { "publish": { "auto": true } },
        "globalOverlay": null
      },
      "reloads": []
    }

after:

    {
      "$schema": "https://docs.phax.run/schemas/config-snapshot/0.47.0.json",
      "takenAt": "2026-12-14T09:14:03.000Z",
      "sources": { "project": "phax.json", "localOverlay": "phax.local.json", "globalOverlay": null },
      "layers": {
        "project": { "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json", "name": "garden", … },
        "localOverlay": { "$schema": "https://docs.phax.run/schemas/phax-user-overlay/0.48.0.json", "publish": { "auto": true } },
        "globalOverlay": null
      },
      "reloads": []
    }

### file: <run folder>/phax.json — normative

Summary: A run folder no longer holds a merged copy of phax.json; config-snapshot.json is the run's record of its configuration.

before:

    {
      "$schema": "./phax.schema.json",
      "version": 1,
      "name": "garden",
      "publish": { "auto": true },
      …
    }

after:

    (no file: <run folder>/phax.json is not written)

### package: @lbdremy/phax-schemas — indicative

Summary: A records reader or an editor tool can parse and validate phax.json and the overlays, in the 0.48 shape and the 0.47 shape, and validate each layer of a config snapshot by the shape it names.

    import { parseDocument, parsePhaxConfig, parsePhaxUserOverlay } from "@lbdremy/phax-schemas";

    parsePhaxConfig(JSON.parse(phaxJson)).shape;      // "0.48.0" or "pre-schema"
    parsePhaxUserOverlay(JSON.parse(localJson)).shape; // "0.48.0" or "pre-schema"
    parseDocument(snapshot.layers.project);            // identified as phax-config

    // json/phax-config.schema.json, json/phax-user-overlay.schema.json

### internal: tests/unit/architecturalGuards.test.ts lifts — normative

Summary: Before the run starts, the operator lifts the schemas closure for exactly these seven modules and the bridge-only decoder map for these two format ids. phaxConfig.ts stays forbidden in the closure.

    const CLOSURE_SRC_PENDING = [
      "src/domain/security/types.ts",
      "src/schemas/assignments.ts",
      "src/schemas/history/phax-config/pre-schema.ts",
      "src/schemas/history/phax-user-overlay/pre-schema.ts",
      "src/schemas/phaxConfigFormat.ts",
      "src/schemas/recordsConfig.ts",
      "src/schemas/securityConfig.ts",
    ];
    type BridgePendingFormat = "phax-config" | "phax-user-overlay";
    // CLOSURE_FORBIDDEN_FILES unchanged: src/schemas/phaxConfig.ts stays in it.

### file: docs/upgrading.md (0.48.0 entry) — indicative

Summary: The 0.48.0 upgrade notes say what a 0.47 project sees and the one command to run.

before:

    ## After every upgrade
    …
    phax schema upgrade                   # phax.schema.json, the editor schema of phax.json

after:

    ## After every upgrade
    …
    phax schema upgrade                   # stamps phax.json and its overlays when a release asks

    ### 0.48.0

    - **phax.json and its overlays are stamped formats.** Run `phax schema upgrade` once, review the diff and commit phax.json. It sets `$schema` to https://docs.phax.run/schemas/phax-config/0.48.0.json (phax-user-overlay for phax.local.json and ~/.phax/config.json) and removes `version`, and changes nothing else. Until then every command that loads the configuration refuses with exit 2, naming the files.
    - **Delete phax.schema.json and phax.user.schema.json.** phax no longer writes them, and your editor reads the published URL.
    - **A run 0.47.0 started** resumes with `phax resume <run> --reload-config` once phax.json is upgraded.
    - **Upgrade the team together.** phax 0.47 refuses a stamped phax.json and a stamped overlay. Give a machine that keeps 0.47 its own `PHAX_HOME`.
    - **Runs no longer write `<run folder>/phax.json`.** Read config-snapshot.json.

## 7. Non-goals

- What the layers configure: no key is added to or removed from phax.json or the overlays beyond `$schema` and `version`. Which keys an overlay may carry, the merge rules and every resolved default stay as they are.
- The loader's checks against the repository and across layers, such as before-gate run orders, protected globs against submodules and directories, pipe and partial-command grammar, workspace paths and the namespace pattern. They stay phax's own and are not part of the published formats, so a document the package accepts can still be refused by phax.
- Changing the config-snapshot format or its stamp: its layers stay any JSON.
- Re-stamping a layer that is stamped at one release to a later one. No later shape exists yet.
- Upgrading phax.json in other branches, in a phase worktree or in a run's base. A run started by 0.47.0 is resumed with `--reload-config`.
- Rewriting existing run folders: a `<run folder>/phax.json` that an earlier phax wrote is left as it is.
- providers.json, model-routing.json and telemetry.json in the phax home: they stay unstamped here.
- Making phax 0.47 read a stamped layer. A 0.47 phax refuses one, and docs/upgrading.md says so.
- Fetching or resolving a `$schema` URL: phax never connects to the network for it, and `phax init` still does not.
- This repository's own phax.json. It is protected in every run, and the installed phax that drives the run reads it in the 0.47 shape (see the planning note).

## 8. Acceptance criteria

### phax init writes a stamped phax.json and no local schema

Given an empty git repository named garden, when `phax init --yes --json` runs, then phax.json's first key is `$schema` with the value `https://docs.phax.run/schemas/phax-config/0.48.0.json`, and it has no `version` key. Neither phax.schema.json nor phax.user.schema.json exists. The answer's written record for phax.json has `format` `https://docs.phax.run/schemas/phax-config/0.48.0.json`, and `phax validate` exits 0. (refs §5.14, §5.1, §5.13, §5.21)

### A stamped phax.json with a version is refused

Given a phax.json stamped `https://docs.phax.run/schemas/phax-config/0.48.0.json` that also holds `"version": 1`, when `phax validate` runs, then it exits 2 with a message naming phax.json and `version`. (refs §5.3, §5.1)

### Only the stamp and the version change

Given every accepted case of the `config/phax-config` and `config/phax-user-overlay` corpus subjects as of 0.47.0, each given its format's 0.48.0 `$schema` and stripped of `version`, when phax resolves each as a layer, then each is accepted. Its resolved configuration is deep-equal to the one phax 0.47.0's decoder gave the original, `version` and `$schema` aside. (refs §5.4, §5.2)

### A 0.47 project is refused, naming the upgrade

Given a project whose phax.json is `{"$schema": "./phax.schema.json", "version": 1, …}` and also declares a pipe step that phax refuses, a phax.local.json without `$schema`, and a home config.json stamped `phax-user-overlay` 0.48.0, when `phax validate`, `phax plans lint <plan>` and `phax run --plan <plan>` run, then each exits 2, before the pipe refusal, with one message naming phax.json and phax.local.json (and not config.json) and `phax schema upgrade`. No run folder, run branch or worktree exists, and both files are byte for byte as before. (refs §5.8, §5.7)

### phax schema upgrade stamps only the older layers

Given the project of 'A 0.47 project is refused, naming the upgrade' without the pipe step, and a home config.json without `$schema`, when `phax schema upgrade` runs, then `phax validate`, then `phax schema upgrade` again, then The first upgrade prints the three files. phax.json starts with `$schema` `https://docs.phax.run/schemas/phax-config/0.48.0.json` and has no `version`. phax.local.json and config.json start with `$schema` `https://docs.phax.run/schemas/phax-user-overlay/0.48.0.json`. In each file, the text outside those two members is byte for byte as before. `phax validate` exits 0. The second upgrade writes nothing and says every layer is current. (refs §5.9, §5.10, §5.11, §5.2)

### Outside a project only the global overlay is upgraded

Given a directory outside any git repository and a phax home whose config.json has no `$schema`, when `phax ls --all` runs, then `phax schema upgrade`, then `phax ls --all`, then the first `phax ls --all` exits 2 naming config.json and `phax schema upgrade`. The upgrade rewrites only config.json, and the second `phax ls --all` exits 0. (refs §5.10, §5.8)

### An older layer the frozen module refuses is not upgraded

Given a phax.json with `"version": 1` whose gate profile `standard` is a list of steps (the shape before 0.43.0), and a phax.local.json without `$schema`, when `phax schema upgrade` runs, then it exits non-zero, naming phax.json and `gateProfiles.standard`. phax.json and phax.local.json are byte for byte as before. (refs §5.12)

### A newer stamp is refused and never rewritten

Given a phax.json stamped `https://docs.phax.run/schemas/phax-config/0.49.0.json`, and a plan whose approval reads the code link, when `phax validate`, `phax schema upgrade` and `phax artifact approve <plan> --by operator` run, then `phax validate` and the approval refuse, each naming phax.json and saying it is newer than this phax (0.48.0) and to upgrade phax. phax.json is byte for byte as before after all three. (refs §5.15, §5.17)

### A plan approval still reads the code link of a 0.47 phax.json

Given a process repository whose phax.json has `"version": 1`, `"$schema": "./phax.schema.json"` and `"code": { "root": "code" }`, with the code repository checked out there, when `phax artifact approve <plan> --by operator` runs, then the approval is recorded with the code link's baseline, as it was under 0.47.0. (refs §5.17)

### A snapshot's layers name their formats

Given a project with a stamped phax.json and phax.local.json, and a fake provider, when `phax run --plan <plan>` creates the run folder, then config-snapshot.json's `$schema` is `https://docs.phax.run/schemas/config-snapshot/0.47.0.json`. Its project layer's `$schema` is the phax-config 0.48.0 URL, its localOverlay's is the phax-user-overlay 0.48.0 URL, and its globalOverlay is null. `parseDocument` from the built package identifies each non-null layer by its format id. (refs §5.18, §5.6)

### Resuming on a 0.47 snapshot names --reload-config

Given a paused run whose config-snapshot.json, stamped 0.47.0, has a project layer with `"version": 1`, and a main checkout whose phax.json is already upgraded, when `phax resume <run> --yes` runs, then `phax resume <run> --yes --reload-config`, then the first exits 2, naming config-snapshot.json, the project layer and `--reload-config`, and the run folder is byte for byte as before. The second resumes the run, and its config-snapshot.json then has a project layer stamped phax-config 0.48.0 and a `reloads` entry with `changed: true`. (refs §5.19, §5.18)

### A run folder holds no phax.json

Given a project with a stamped phax.json and a fake provider, when `phax run --plan <plan>` completes, then the run folder has no phax.json file, and every JSON file in it starts with `$schema`. (refs §5.20)

### The package reads both shapes of each layer

Given the built `@lbdremy/phax-schemas`, a phax.json stamped 0.48.0, a phax.json with `"version": 1` and `"$schema": "./phax.schema.json"`, an overlay stamped 0.48.0 and an overlay without `$schema`, when `parsePhaxConfig` reads the two phax.json files and `parsePhaxUserOverlay` the two overlays, then each stamped document parses as shape `0.48.0` (`next` before the cut) and each older one as `pre-schema`. The package holds `json/phax-config.schema.json` and `json/phax-user-overlay.schema.json`. (refs §5.6, §5.5, §5.7)

### Only the bridge names the two decoders

Given the restored guard, with `decodePhaxConfigFile` and `decodePhaxUserOverlayFile` in BRIDGE_ONLY_DECODERS, the seven modules of the lift in CLOSURE_SRC_ALLOWLIST, and src/schemas/phaxConfig.ts still in CLOSURE_FORBIDDEN_FILES, when `pnpm audit:architecture` runs, then it passes, and no src/ module outside src/schemas/ decodes a layer with a schema of its own. (refs §5.16, §5.5)

### The corpus and the parity check cover both formats

Given both format ids registered, with their snapshots and case files, when `pnpm test` runs tests/unit/behaviourCorpus/coverage.test.ts and the parity check, then both pass for `phax-config` and `phax-user-overlay`. Each refused current case is named `constraint <path> <keyword>` (for example `constraint security.profile enum` and `constraint version unexpected`). Each pre-schema module has an accepted case, a refused case and one case per constraint of its snapshot. `phax-config` has encode cases. The `constraint $schema required` reading uses `{older-than-release:0.48.0}`, and a newer stamp's refusal uses `{package-version}`. (refs §5.22)

### The docs say what 0.48.0 does

Given the change merged, when docs/upgrading.md, the README and docs/json-output.md are read, then docs/upgrading.md has a 0.48.0 entry. It says a 0.47 project is refused with exit 2 until `phax schema upgrade` is run and committed, that only `$schema` and `version` change, to delete phax.schema.json and phax.user.schema.json, that a run 0.47.0 started resumes with `--reload-config`, that phax 0.47 refuses stamped layers, and that runs no longer write `<run folder>/phax.json`. The README's table lists `phax-config` and `phax-user-overlay` with their locations, `parsePhaxConfig`, `parsePhaxUserOverlay` and their JSON Schemas, and every phax.json example starts with the phax-config URL and has no `version`. Neither the README nor docs/json-output.md names an unstamped run-folder file. (refs §5.23)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-upgrade-path — What does phax 0.48.0 do with a layer in the 0.47 shape (`"version": 1`, `$schema` absent or a local path)?

- refuse-and-upgrade — Refuse it with exit 2, naming `phax schema upgrade`, which the operator runs to change only `$schema` and `version`. phax.json goes from {"$schema": "./phax.schema.json", "version": 1, "name": "garden", …} to {"$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json", "name": "garden", …} after `phax schema upgrade` — abandons: Running 0.48.0 before the upgrade. Every config-loading command, and the resume of a run 0.47.0 started (until `--reload-config`), stops until the operator runs one command and commits. A stamped global overlay is then refused by any phax 0.47 still installed on the machine.
- read-frozen — Read it by its frozen pre-schema module and lift it (drop `version`), with no refusal and no command. phax.json stays {"$schema": "./phax.schema.json", "version": 1, "name": "garden", …} on disk, and phax reads it as {"name": "garden", …} — abandons: The single versioning scheme. Unedited files and every snapshot's layers keep naming no published shape for as long as phax reads them, and the live configuration path keeps a lift, which stamped-run-files refused for live run files.
- read-and-warn — Read it by its frozen module, warn on every command naming `phax schema upgrade`, and let the operator upgrade when they choose. phax.json stays {"$schema": "./phax.schema.json", "version": 1, …} until the operator runs the command, then becomes {"$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json", …} — abandons: A release that ends the older shape. phax keeps the lift and warns on every command until a later release refuses the shape, so the refusal and its upgrade note still come, one release later, after a warning on every command in between.

Recommendation: refuse-and-upgrade — It is the only option where 0.48.0 is the last release to touch the older shape: one command, already in the 'After every upgrade' routine, which the operator runs and reviews as a two-line diff. That honours both 'never rewritten silently' and 'one versioning scheme'. Phax has always refused an older config shape by name (`oracles`, array profiles, `beforeGate`), so the refusal is familiar. The resume cost is limited to runs 0.47.0 started, and `--reload-config` already exists for it. The mixed-version cost on one machine is real but temporary, and a separate PHAX_HOME solves it. §5 (r-older-refused, r-upgrade-*, r-snapshot-older) and §6 assume this option. read-frozen drops those requirements and adds a lift. read-and-warn adds a warning and defers the refusal.

Decision: refuse-and-upgrade — by operator (Rémy Loubradou), 2026-12-14
Why: Decided by the operator on 2026-12-14. Advocate: The strongest case for read-frozen: a team upgrades phax and every command and paused run keeps working, with no refusal, no commit and no mixed-version hazard on a shared machine. Principles: S1, S3, C1. Reversibility: costly. Revised: none.

### q-local-schema — What happens to the local phax.schema.json and phax.user.schema.json once `$schema` names the published URL? (Keeping the local file as the `$schema` target is not an option: the direction requires `$schema` to name the published release.)

- published-url — The published URL only: `phax init` and `phax schema upgrade` stop writing the two local files. phax.json goes from {"$schema": "./phax.schema.json", "version": 1, …} plus phax.schema.json and phax.user.schema.json to {"$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json", …} and no local schema file — abandons: Offline validation while typing. An editor fetches the URL, so with no network and no cached copy phax.json is not checked in the editor. `phax validate` still checks it.
- both — `$schema` names the URL, and phax keeps writing phax.schema.json and phax.user.schema.json for an editor mapped to them by its own settings. phax.json goes from {"$schema": "./phax.schema.json", "version": 1, …} to {"$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json", …}, and phax.schema.json is still regenerated — abandons: One schema for phax.json. The local file comes from the installed binary and the URL from the published release, so two schemas can disagree, and every repository keeps two generated files in step for an editor setting few people make.

Recommendation: published-url — The published snapshot is frozen and served at a URL that stays up for good. It is exactly the shape that phax and the parity check hold the file to, so the local copy only adds a second source that can drift. Editors cache fetched schemas, and the offline loss touches typing hints only: `phax validate` is unaffected. r-no-local-schema and the `phax init` and `phax schema upgrade` surfaces assume this option. Choosing both keeps the editor-schema functions and the two written-file records.

Decision: published-url — by operator (Rémy Loubradou), 2026-12-14
Why: Decided by the operator on 2026-12-14. Advocate: The strongest case for both: someone working offline, or behind a proxy that blocks the URL, still gets editor checking from a file in the repository. Principles: S1, S4. Reversibility: cheap. Revised: none.

### q-overlays — Are phax.local.json and the phax home's config.json their own format, or phax.json's format with every key optional?

- own-format — Their own format, `phax-user-overlay`, with today's overlay keys. An overlay goes from {"publish": {"auto": true}} to {"$schema": "https://docs.phax.run/schemas/phax-user-overlay/0.48.0.json", "publish": {"auto": true}} — abandons: One format for the configuration. A key shared by phax.json and the overlays changes two formats, two snapshots and two corpus files, and moves both stamps.
- same-format-optional — The `phax-config` format with every key optional. An overlay goes from {"publish": {"auto": true}} to {"$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json", "publish": {"auto": true}} — abandons: A published schema that refuses what phax refuses. phax-config would accept a phax.json without `name`, `beforeGate` or `gateProfiles`, and an overlay with `assignments`, `protectedPaths`, `code` or `beforeGate`. The parity check would then mark those refusals as beyond JSON Schema, though JSON Schema could express them.

Recommendation: own-format — phax already decodes the overlays with their own schema and already has a corpus subject for them. Two exact shapes keep the parity check meaningful. The cost of a shared key moving two stamps is mechanical, and the snapshot and corpus tooling absorbs it. r-overlay-format, the phax-user-overlay surface, and the second pending format id in the guard lift assume this option.

Decision: own-format — by operator (Rémy Loubradou), 2026-12-14
Why: Decided by the operator on 2026-12-14. Advocate: The strongest case for same-format-optional: one format means a new configuration key is declared, snapshotted and covered once, and a reader learns a single URL for every layer. Principles: S1, C2. Reversibility: irreversible. Revised: none.

### q-run-copy — What becomes of `<run folder>/phax.json`, the merged configuration run start writes and nothing reads? It was deferred to this spec by stamped-run-files-follow-up.

- drop-copy — Stop writing it: config-snapshot.json is the run's record of its configuration. The run folder goes from holding phax.json {"$schema": "./phax.schema.json", "version": 1, "name": "garden", …merged…} to having no phax.json — abandons: The effective configuration in one file. A reader who opened it now merges the snapshot's layers or runs `phax validate` on the run's base.
- stamp-copy — Keep writing it, stamped `phax-config` at the current release. The run folder's phax.json goes from {"$schema": "./phax.schema.json", "version": 1, …merged…} to {"$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json", …merged…} — abandons: A single record of the run's configuration. The copy is a merge that no file holds, `--reload-config` never rewrites it so it disagrees with config-snapshot.json after a reload, and a validator takes a merge for an operator's phax.json.

Recommendation: drop-copy — No module reads the copy, and config-snapshot.json has recorded the layers exactly since 0.45.0, reloads included. Stamping the copy would publish a second, staler record under a format that claims to be a phax.json. Dropping it makes 'every run-folder JSON file is stamped' true without an exception. r-no-run-copy and its surface assume this option.

Decision: drop-copy — by operator (Rémy Loubradou), 2026-12-14
Why: Decided by the operator on 2026-12-14. Advocate: The strongest case for stamp-copy: someone debugging a run reads the effective merged configuration in one file, without redoing the merge of three layers by hand. Principles: S1, S4. Reversibility: cheap. Revised: none.

## 10. Implementation-planning note

Settled:

- Format ids `phax-config` (phax.json) and `phax-user-overlay` (phax.local.json and the phax home's config.json). Each is a format with a pre-schema shape, not schema-born, and its current shape is stamped 0.48.0 through a `next` snapshot.
- Persisted shapes. The two current shapes move out of src/schemas/phaxConfig.ts into a new src/schemas/phaxConfigFormat.ts, which declares `decodePhaxConfigFile` and `decodePhaxUserOverlayFile` along with the shape schemas phaxConfig.ts declares today. phaxConfigFormat.ts imports only effect, securityConfig.ts, recordsConfig.ts, assignments.ts and modules already in CLOSURE_SRC_ALLOWLIST (architecture.ts, surface.ts, schemaUrl.ts, phaxPlan.ts). src/schemas/phaxConfig.ts stays in CLOSURE_FORBIDDEN_FILES: it keeps the resolution (ResolvedConfig and its Protection type, resolve*, defaults) and decodeCodeLinkDeclaration, and imports the shapes from phaxConfigFormat.ts. The package never reaches it.
- Frozen modules: src/schemas/history/phax-config/pre-schema.ts is the shape phax 0.47.x decodes (`version: 1` required, `$schema` optional and any string). src/schemas/history/phax-user-overlay/pre-schema.ts is the 0.47.x overlay shape (no `$schema`). Both are bridge-only and import only effect, each declaring its own literal sets.
- Bridge readers answer the shape they read, the way run files do (current or pre-schema). Every config-loading path takes only the current shape: loadConfig, homeStateRoot and the snapshot's resolveConfigSnapshot. The pre-schema read exists to name the refusal, and in `phax schema upgrade` and the package to read the older file. The init wizard's read of an existing name and the code link's read of `code` take either shape.
- Order of checks: the older-shape refusal and the newer-stamp refusal come before every refusal loadConfig runs on raw JSON today (`oracles`, name, gate profile shape, beforeGate, pipes, partials, protected paths). The older-shape refusal names all three layers at once.
- `phax schema upgrade` loads no configuration and acts on each layer separately, writing either all of them or none. It reads the phax home, so it becomes a home command. It no longer refuses for a missing phax.json: outside a project it upgrades the global overlay alone. The editor-schema functions (getPhaxConfigJsonSchema, getPhaxUserOverlayJsonSchema, serialize*) and their tests go.
- The config-snapshot format and its 0.47.0 stamp do not change. Each layer names its own shape through its own `$schema`. `--reload-config` is the remedy for a run 0.47.0 started.
- The run folder's phax.json is no longer written. mergeConfigLayers stops carrying `version`; whether ResolvedConfig.raw keeps `$schema` is the planner's call, as nothing writes it any more.
- Corpus: the `config/phax-config` and `config/phax-user-overlay` subjects become `formats/phax-config` and `formats/phax-user-overlay`, with current and pre-schema groups. `phax-config` joins WRITTEN_FORMATS (phax init writes it through its encoder). `phax-user-overlay` does not, because phax never encodes one: `phax schema upgrade` edits two members of the file's text. The parity check covers both formats. A rule JSON Schema cannot express, such as the records remote filter, is marked beyond JSON Schema with that rule. The partial step's at-least-one rule is already rendered as `anyOf`.
- Docs: a new 0.48.0 entry in docs/upgrading.md (0.47.0 is released, so its entry is not amended), and its 'After every upgrade' line for `phax schema upgrade`. Also the README's 'Set up a project' example and text, 'Check and upgrade', the Persisted formats table and the sentence about the run's copy; docs/json-output.md line 147; the phax.json examples in docs/security.md and docs/plan-extraction-model.md; examples/hello-world/phax.json; and the help and usage text of `phax init` and `phax schema upgrade` (phax.usage.kdl and help fixtures, regenerated through the repo's scripts).

Left open:

- How `phax schema upgrade` edits the text so that bytes outside `$schema` and `version` are kept, for example indentation of an inserted `$schema` and removing a trailing comma. The criterion that binds it is byte equality outside the two members.
- The exact wording of the older-shape refusal, of the snapshot refusal and of `phax schema upgrade`'s lines, and the spelling of its `--json` answer (indicative in §6). Exit 2 for the refusals and the named command `phax schema upgrade` are normative.
- The package's export names (`parsePhaxConfig`, `parsePhaxUserOverlay`, `toLatest…`) follow the existing `parse<Format>` pattern. Their final spelling is the planner's.
- Whether the published phax-config snapshot carries each field's description, as the editor schema did. Editors show it as hover help. It should, if the snapshot renderer keeps descriptions without breaking the equivalence judge.
- Option ids of the four questions are decided by the operator before approval. The plan follows refuse-and-upgrade, published-url, own-format and drop-copy unless told otherwise.

Constraints:

- Guard lifts, merged before `phax run` as the guard-lifts skill writes them. CLOSURE_SRC_PENDING lists exactly src/domain/security/types.ts, src/schemas/assignments.ts, src/schemas/history/phax-config/pre-schema.ts, src/schemas/history/phax-user-overlay/pre-schema.ts, src/schemas/phaxConfigFormat.ts, src/schemas/recordsConfig.ts and src/schemas/securityConfig.ts. BridgePendingFormat is exactly "phax-config" | "phax-user-overlay". CLOSURE_FORBIDDEN_FILES does not change. A plan that needs another closure module amends this spec and the lift before the run. Both lifts are restored after the merge.
- Frozen modules import only effect and, once landed, are never edited: history.lock.json pins them.
- 0.48.0 is the open release: the two current shapes are stamped 0.48.0 through `next` snapshots. Snapshots, history.lock.json, release.ts, the README table's generated parts, phax.usage.kdl and help fixtures are regenerated only through the repo's scripts.
- Release-bound refusal wording in corpus cases goes through `{package-version}` and `{older-than-release:0.48.0}`.
- No back-compat shim: `version` is absent from the current phax-config shape, never optional. `$schema` is required in both current shapes. Older shapes are read only by their frozen modules, and in phax only to refuse or to upgrade.
- This repository's phax.json is protected, and the installed phax 0.47 that drives the run reads it. The run does not change it, and no test may decode it with the new code. The operator upgrades it, and deletes phax.schema.json and phax.user.schema.json, with `phax schema upgrade` once 0.48.0 is installed, as part of the release. Tests set their own PHAX_HOME, so the operator's global overlay is never read.
- Fixtures and examples use made-up names: garden, example.garden-sync, /work/garden, /home/gardener.
- One run, ordered so that every phase is green. First the two formats (ids, snapshots, frozen modules, history lock, package formats, bridge readers, the shape move out of phaxConfig.ts, corpus and encode cases, parity). Then loadConfig and the snapshot resolution moved onto the bridge with the older-shape refusals. Then `phax init` and `phax schema upgrade`. Then dropping the run copy. Docs come last.

## 11. Docs page

Page: docs/upgrading.md (the 0.48.0 entry and 'After every upgrade')

Reader: An operator whose project, overlays and maybe paused runs were configured for phax 0.47, upgrading to 0.48.0. They want to know why every command now stops, the one command that fixes it, what it changes in their files, and what happens to a run already in flight.

Example: `phax validate` refused with exit 2, naming phax.json and phax.local.json. Then `phax schema upgrade`, whose `git diff phax.json` shows only `$schema` (now `https://docs.phax.run/schemas/phax-config/0.48.0.json`) and `version` removed. Then deleting phax.schema.json and phax.user.schema.json, and `phax resume garden-sync --reload-config` for a run 0.47.0 started.

## 12. Decision log

- 2026-12-14 q-upgrade-path decided refuse-and-upgrade — operator (Rémy Loubradou)
- 2026-12-14 q-local-schema decided published-url — operator (Rémy Loubradou)
- 2026-12-14 q-overlays decided own-format — operator (Rémy Loubradou)
- 2026-12-14 q-run-copy decided drop-copy — operator (Rémy Loubradou)

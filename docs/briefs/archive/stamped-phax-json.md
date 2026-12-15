Write the phax spec `stamped-phax-json`: phax.json and its overlays (`phax.local.json`, the global overlay) carry a
`$schema` naming a release of a format published in `@lbdremy/phax-schemas`, like every file phax reads, and the
integer `version` goes.

## Why

The operator, 2026-12-10, deciding `stamped-run-files`' question on `config-snapshot.json`: the snapshot keeps each
configuration layer as the JSON read, so the snapshot's published schema says nothing about the layers. Once phax.json
is stamped, each layer names its own shape through its own `$schema`, and a reader validates every layer by the shape it
names, without the snapshot moving whenever a configuration field is added.

Today phax.json has two versioning schemes, the same as the seven run-folder files `stamped-run-files` removes:

- `"version": 1` (`src/schemas/phaxConfig.ts`), an integer that no release check covers;
- `"$schema": "./phax.schema.json"`, a local file `phax init` writes and `phax schema upgrade` regenerates from the
  installed binary, not a published, frozen shape.

What that costs: an agent or an editor writing phax.json validates against whatever binary generated the local file; a
configuration field changes without the release rehearsal noticing; and nothing tells a reader which release a
phax.json (or a snapshot's layer) was written for.

## The direction (the operator's, 2026-12-10)

1. phax.json is a stamped format of `@lbdremy/phax-schemas`: `$schema` names the release, a snapshot per release,
   frozen history shapes, behaviour-corpus cases. The overlays are a format too (a partial phax.json), or the spec says
   why they are not.
2. The integer `version` goes.
3. phax.json is the operator's file, not phax's: phax never rewrites it silently. An older phax.json is read by its
   frozen shape, or refused with the command that upgrades it; the spec decides which.

## What exists (read it first)

- `src/schemas/phaxConfig.ts`, `src/app/loadConfig.ts` (layers, overlays, the merge), `src/app/configSnapshot.ts`.
- `phax init` (`src/app/initProject.ts`, `src/domain/init/buildConfig.ts`) and `phax schema upgrade`
  (`src/cli/definitions/schema.ts`), which write phax.schema.json and the user schema.
- `docs/briefs/archive/stamped-run-files.md` once it lands, for the stamping pattern and the guard lifts a new format
  needs (the `guard-lifts` skill).
- `docs/upgrading.md`: every past change to phax.json and how operators were told.

## Questions for the spec's §9

1. **Upgrade path.** An older phax.json: read by its frozen shape, refused with an upgrade command, or upgraded by a
   command the operator runs? Recommendation first, each option framed by what it abandons.
2. **The local phax.schema.json.** Kept (editors resolve a relative path offline), replaced by the published URL, or
   both?
3. **The overlays.** Their own format (a partial phax.json), or the same format with every key optional?

## Out of scope

- What phax.json configures: no field is added or removed beyond the stamp and the version.
- The run-folder files (`stamped-run-files`).

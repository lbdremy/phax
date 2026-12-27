import { Schema } from "effect";
import { refusalLabel } from "./refusal/adapter.js";
import { isExportedPattern, NonEmptyString } from "./strictString.js";

// Self-contained: it imports only effect and two modules the schemas package already
// carries, because the schemas package renders the record manifests that carry it.

/** A sha256 in lowercase hex: 64 characters. */
const Sha256Schema = Schema.String.check(
  isExportedPattern(/^[0-9a-f]{64}$/, refusalLabel("Sha256")),
).pipe(Schema.annotate({ description: "The sha256 hex of the source's text." }));

/**
 * One doctrine a session followed, as its record names it. `sha256` is of the
 * exact text phax sent the session, so the text can be found again and checked.
 *
 * - `default`: the default doctrine skill phax bundles, by its name (for example
 *   `phax-spec-doctrine`), its `SKILL.md` verbatim.
 * - `project`: the project's own doctrine, `.phax/doctrine/<kind>.md`, by its
 *   repository path, its bytes decoded verbatim.
 * - `file`: the `--doctrine` file the person gave for that session, by its
 *   repository path, its bytes decoded verbatim.
 */
export const SessionDoctrineSourceSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("default"), name: NonEmptyString, sha256: Sha256Schema }),
  Schema.Struct({ kind: Schema.Literal("project"), path: NonEmptyString, sha256: Sha256Schema }),
  Schema.Struct({ kind: Schema.Literal("file"), path: NonEmptyString, sha256: Sha256Schema }),
]);

export type SessionDoctrineSource = Schema.Schema.Type<typeof SessionDoctrineSourceSchema>;

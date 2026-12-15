import { Schema } from "effect";

function isSafeRecordsRemote(remote: string): boolean {
  if (remote.startsWith("https://")) return true;
  if (remote.startsWith("ssh://")) return true;
  // scp-like syntax: git@host:path (no whitespace, host has no ':' or '/')
  return /^git@[^\s:/]+:\S+$/.test(remote);
}

// The same rule as `isSafeRecordsRemote`, for the published JSON Schema.
const SAFE_RECORDS_REMOTE_PATTERN = String.raw`^(?:https://|ssh://|git@[^\s:/]+:\S+$)`;

export const RecordsRemoteSchema = Schema.NonEmptyString.check(
  Schema.makeFilter(isSafeRecordsRemote, {
    message: "`records.destination.remote` is not an `https://`, `ssh://` or `git@host:path` URL",
    toJsonSchema: () => ({ pattern: SAFE_RECORDS_REMOTE_PATTERN }),
  }),
);

const InRepoRecordsDestinationSchema = Schema.Struct({
  kind: Schema.Literal("in-repo"),
  // Required only when the source repo's visibility cannot be detected and
  // transcripts are enabled (spec §5.4) — an explicit statement that the
  // project owner has confirmed the repo is private, not a default-on trust.
  acknowledgedUnknownVisibility: Schema.optional(Schema.Boolean),
});

const RepoRecordsDestinationSchema = Schema.Struct({
  kind: Schema.Literal("repo"),
  remote: RecordsRemoteSchema,
});

export const RecordsDestinationSchema = Schema.Union([
  InRepoRecordsDestinationSchema,
  RepoRecordsDestinationSchema,
]);

export type RecordsDestination = Schema.Schema.Type<typeof RecordsDestinationSchema>;

export const RecordsConfigSchema = Schema.Struct({
  transcript: Schema.Boolean,
  destination: RecordsDestinationSchema,
  autoPush: Schema.Boolean,
});

export type RecordsConfig = Schema.Schema.Type<typeof RecordsConfigSchema>;

export interface ResolvedRecordsConfig {
  readonly enabled: boolean;
  readonly transcript: boolean;
  readonly destination: RecordsDestination;
  readonly autoPush: boolean;
}

const DISABLED_RECORDS_CONFIG: ResolvedRecordsConfig = {
  enabled: false,
  transcript: false,
  destination: { kind: "in-repo" },
  autoPush: false,
};

export function resolveRecordsConfig(raw: RecordsConfig | undefined): ResolvedRecordsConfig {
  if (raw === undefined) return DISABLED_RECORDS_CONFIG;
  return {
    enabled: true,
    transcript: raw.transcript,
    destination: raw.destination,
    autoPush: raw.autoPush,
  };
}

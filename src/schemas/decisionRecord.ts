import { Schema, type Types } from "effect";
import { SessionDoctrineSourceSchema, type SessionDoctrineSource } from "./doctrineSource.js";
import { ProviderIdSchema } from "./providerId.js";
import {
  liftFrozenTokenUsage,
  RecordShapeSchema,
  TokenUsageSchema,
  type FrozenTokenUsage,
} from "./runRecord.js";
import { refusalLabel } from "./refusal/adapter.js";
import { schemaUrlField } from "./schemaUrl.js";
import { isExportedPattern } from "./strictString.js";

/**
 * How an interactive decide session that spawned ended: its decisions landed
 * in one commit (`committed`), the operator refused the body diff
 * (`declined`), the revised document arbitrated nothing (`undecided`), or it
 * failed (a refused document, a limit, a change during the session, a failed
 * write or commit). Only a `committed` record names a commit.
 */
export const InteractiveDecisionOutcomeSchema = Schema.Literals([
  "committed",
  "declined",
  "undecided",
  "failed",
]);

/**
 * How a verdicts-mode decide that spawned its writer session ended: the
 * verdicts landed in one commit (`committed`), or it failed (a refused answer,
 * a limit, a change during the session, a failed write or commit). There is
 * no operator to decline a diff and no verdict left undecided. Only a
 * `committed` record names a commit.
 */
export const VerdictsDecisionOutcomeSchema = Schema.Literals(["committed", "failed"]);

/**
 * Why a failed decide failed: the failed session's kind, `answer-refused` (a
 * document refused, retried or not), `artifact-changed` (the artifact changed
 * during the session) or `commit-failed` (the decided artifact could not be
 * written or committed). Defined here so the schemas package closure gains no
 * domain module; a type test keeps it equal to the reader's kinds plus the
 * three.
 */
const DecisionFailureSchema = Schema.Literals([
  "network",
  "rate-limit",
  "usage-limit",
  "not-authenticated",
  "provider-error",
  "max-turns",
  "killed",
  "unknown",
  "answer-refused",
  "artifact-changed",
  "commit-failed",
]);

export type DecisionFailure = Schema.Schema.Type<typeof DecisionFailureSchema>;

/** How a decide that spawned a session ended, in either mode. */
export const DecisionRecordOutcomeSchema = Schema.Literals([
  "committed",
  "declined",
  "undecided",
  "failed",
]);

export type DecisionRecordOutcome = Schema.Schema.Type<typeof DecisionRecordOutcomeSchema>;

/**
 * Who decided: `interactive` is an operator's session, `verdicts` a verdicts
 * file transcribed by a headless writer session.
 */
export const DecisionRecordModeSchema = Schema.Literals(["interactive", "verdicts"]);

/** Whether the session resumed the artifact's kept authoring session or started a new one. */
const DecisionRecordSessionSchema = Schema.Literals(["new", "resumed-authoring"]);

const CountSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

/**
 * The manifest (`record.json`) of one decide session, keyed
 * `decision/<decisionId>` on `phax/records/v1`. A distinct kind beside the
 * phase and authoring manifests. `sourceSha` is HEAD when the session started;
 * `commit` is the decide commit, present only when it landed. It carries no
 * provider session id, so a resumed authoring session's id never reaches the
 * records branch.
 */
const decisionRecordManifestFields = {
  kind: Schema.Literal("decision"),
  /** `<stamp>-<slug>/<NN>`: the record key's tail and the `Decision-Id` trailer. */
  decisionId: Schema.String.check(
    isExportedPattern(/^[^/\s]+\/\d{2,}$/, refusalLabel("DecisionId")),
  ).pipe(Schema.annotate({ description: "`<stamp>-<slug>/<NN>`, the Decision-Id trailer." })),
  /** Repo-relative path of the artifact decided. */
  artifact: Schema.NonEmptyString,
  artifactKind: Schema.Literals(["spec", "plan"]),
  session: DecisionRecordSessionSchema,
  /**
   * Each doctrine source the session followed, in the order sent: the default
   * doctrine skill or the project's doctrine, then the `--doctrine` file, each
   * with the sha256 of the exact text sent.
   */
  doctrine: Schema.Array(SessionDoctrineSourceSchema),
  /** The question ids presented (interactive) or named by the verdicts file (verdicts), in order. */
  questions: Schema.Array(Schema.NonEmptyString),
  /** How many questions the session arbitrated, and how many of those verdicts departed. */
  arbitrated: CountSchema,
  departed: CountSchema,
  sourceSha: Schema.NonEmptyString,
  shape: RecordShapeSchema,
  provider: ProviderIdSchema,
  /** The concrete model the session ran. */
  model: Schema.NonEmptyString,
  effort: Schema.NonEmptyString,
};

/** The session's turns: the first answer and, when retried, the retry. */
const usageField = { usage: TokenUsageSchema };

// A verdicts record also names the model asked for, by flag or built-in
// default: `model` is the concrete one the writer ran, which routing may have
// chosen over it.
const requestedModelField = { requestedModel: Schema.NonEmptyString };

const InteractiveCommittedFields = {
  ...decisionRecordManifestFields,
  mode: Schema.Literal("interactive"),
  outcome: Schema.Literal("committed"),
  commit: Schema.NonEmptyString,
  ...usageField,
};

const InteractiveUnsettledFields = {
  ...decisionRecordManifestFields,
  mode: Schema.Literal("interactive"),
  outcome: Schema.Literals(["declined", "undecided"]),
  commit: Schema.Null,
  ...usageField,
};

const InteractiveFailedFields = {
  ...decisionRecordManifestFields,
  mode: Schema.Literal("interactive"),
  outcome: Schema.Literal("failed"),
  commit: Schema.Null,
  failure: DecisionFailureSchema,
  ...usageField,
};

const VerdictsCommittedFields = {
  ...decisionRecordManifestFields,
  ...requestedModelField,
  mode: Schema.Literal("verdicts"),
  outcome: Schema.Literal("committed"),
  commit: Schema.NonEmptyString,
  ...usageField,
};

const VerdictsFailedFields = {
  ...decisionRecordManifestFields,
  ...requestedModelField,
  mode: Schema.Literal("verdicts"),
  outcome: Schema.Literal("failed"),
  commit: Schema.Null,
  failure: DecisionFailureSchema,
  ...usageField,
};

/** A failed manifest in memory: `failure` is null only for a stamp below 0.30.0. */
type WithLiftedFailure<T extends { readonly failure: DecisionFailure }> = Types.Simplify<
  Omit<T, "failure"> & { readonly failure: DecisionFailure | null }
>;

/**
 * A decision record manifest in memory: never a `$schema`. A failed variant's
 * `failure` is null only when read from a stamp below 0.30.0, which recorded
 * none; the file schema requires a value, so the writer cannot write null.
 */
export type DecisionRecordManifest =
  | Types.Simplify<Schema.Struct.Type<typeof InteractiveCommittedFields>>
  | Types.Simplify<Schema.Struct.Type<typeof InteractiveUnsettledFields>>
  | WithLiftedFailure<Schema.Struct.Type<typeof InteractiveFailedFields>>
  | Types.Simplify<Schema.Struct.Type<typeof VerdictsCommittedFields>>
  | WithLiftedFailure<Schema.Struct.Type<typeof VerdictsFailedFields>>;

/**
 * A decision record's `record.json` as phax writes it: `$schema` first, then
 * the manifest's fields. Born with `$schema`. Unknown keys are rejected,
 * `mode` selects the outcomes (interactive: committed, declined, undecided,
 * failed; verdicts: committed, failed), and `commit` is a string exactly when
 * the outcome is `committed`.
 */
export const DecisionRecordManifestFileSchema = Schema.Union([
  Schema.Struct({
    $schema: schemaUrlField("decision-record-manifest"),
    ...InteractiveCommittedFields,
  }),
  Schema.Struct({
    $schema: schemaUrlField("decision-record-manifest"),
    ...InteractiveUnsettledFields,
  }),
  Schema.Struct({
    $schema: schemaUrlField("decision-record-manifest"),
    ...InteractiveFailedFields,
  }),
  Schema.Struct({
    $schema: schemaUrlField("decision-record-manifest"),
    ...VerdictsCommittedFields,
  }),
  Schema.Struct({
    $schema: schemaUrlField("decision-record-manifest"),
    ...VerdictsFailedFields,
  }),
]);

export type DecisionRecordManifestFile = Schema.Schema.Type<
  typeof DecisionRecordManifestFileSchema
>;

/**
 * A manifest as a writer builds it: the file's fields without `$schema`. Unlike
 * `DecisionRecordManifest`, a failed one always names its failure.
 */
export type WrittenDecisionRecordManifest = DecisionRecordManifestFile extends infer F
  ? F extends unknown
    ? Omit<F, "$schema">
    : never
  : never;

export const decodeDecisionRecordManifestFile = Schema.decodeUnknownResult(
  DecisionRecordManifestFileSchema,
  { onExcessProperty: "error", reportInput: true },
);

export const encodeDecisionRecordManifest = Schema.encodeSync(DecisionRecordManifestFileSchema);

export function isDecisionRecordManifest(manifest: object): manifest is DecisionRecordManifest {
  return "kind" in manifest && manifest.kind === "decision";
}

/**
 * A doctrine source a frozen decision shape recorded: a `skill` (the bundled
 * skill or the project's copy of it, by name) or a `file`, each with a
 * `fingerprint` of its text.
 */
type FrozenDecisionDoctrineSource =
  | {
      readonly kind: "skill";
      readonly name: string;
      readonly source: "bundled" | "project";
      readonly fingerprint: string;
    }
  | { readonly kind: "file"; readonly path: string; readonly fingerprint: string };

/**
 * Lifts the doctrine sources a frozen decision shape recorded, faithfully: a
 * `skill` source from `bundled` becomes `default`, named by the skill; one from
 * `project` becomes `project` at the path phax read it from,
 * `.claude/skills/<name>/SKILL.md`; a `file` keeps its path. Each `fingerprint`
 * becomes the `sha256` it was. The one lift every frozen shape (0.25.0, 0.28.0,
 * 0.30.0, 0.34.0) goes through.
 */
export function liftFrozenDecisionDoctrine(
  sources: readonly FrozenDecisionDoctrineSource[],
): readonly SessionDoctrineSource[] {
  return sources.map((source): SessionDoctrineSource => {
    if (source.kind === "file") {
      return { kind: "file", path: source.path, sha256: source.fingerprint };
    }
    return source.source === "bundled"
      ? { kind: "default", name: source.name, sha256: source.fingerprint }
      : {
          kind: "project",
          path: `.claude/skills/${source.name}/SKILL.md`,
          sha256: source.fingerprint,
        };
  });
}

/**
 * Lifts a manifest a frozen shape below 0.30.0 described into the current
 * in-memory one: its Vibe usage becomes unavailable, a failed record, which
 * named no failure, gets `failure: null`, and its doctrine sources lift
 * through `liftFrozenDecisionDoctrine`. The frozen shapes differ from the
 * current one in these fields alone, so the lifted value is a
 * `DecisionRecordManifest`.
 */
export function liftFrozenDecisionManifest(
  manifest: Omit<DecisionRecordManifest, "usage" | "failure" | "doctrine"> & {
    readonly usage: FrozenTokenUsage;
    readonly doctrine: readonly FrozenDecisionDoctrineSource[];
  },
): DecisionRecordManifest {
  const lifted = {
    ...manifest,
    usage: liftFrozenTokenUsage(manifest.usage),
    doctrine: liftFrozenDecisionDoctrine(manifest.doctrine),
  };
  return (
    manifest.outcome === "failed" ? { ...lifted, failure: null } : lifted
  ) as DecisionRecordManifest;
}

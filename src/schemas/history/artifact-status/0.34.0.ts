// The frozen 0.34.0 shape of `artifact-status`: the answer of `phax artifact
// status <path> --json` phax 0.34.0 through 0.52.x printed, never saved.
// `$schema` first, then the artifact's path, kind, status and legal
// transitions, its approval, how it was authored and its questions. The
// document carries no `next`. Every key is required and any other key is
// refused. Never edit this module: packages/schemas/history.lock.json pins its
// bytes. In phax, only the tests may import it. The schemas package lists it
// as the format's 0.34.0 release. It carries its own closed sets, so a later
// change to src/schemas/artifactStatusDocument.ts cannot move it.
import { Schema } from "effect";

// `Schema.isPattern` whose JSON Schema is the RegExp's source, whatever its
// flags: Effect 4 exports a pattern only for a RegExp with the `u` flag.
function isExportedPattern(regExp: RegExp, annotations?: Schema.Annotations.Filter) {
  return Schema.isPattern(regExp, {
    toJsonSchema: () => ({ pattern: regExp.source }),
    ...annotations,
  });
}

// The name phax's refusal gives the expected value. The annotation key is the one phax's renderer
// reads (src/schemas/refusal/adapter.ts).
const refusalLabel = (label: string) => ({ phaxRefusalLabel: label });

const strictKeys ={ parseOptions: { onExcessProperty: "error" } } as const;

const SchemaUrlSchema = Schema.String.check(
  isExportedPattern(
    /^https:\/\/docs\.phax\.run\/schemas\/artifact-status\/(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\.json$/,
  ),
).pipe(
  Schema.annotate({
    description:
      "The artifact-status format's shape, named by the phax release that last changed it (not necessarily the release that wrote this file): https://docs.phax.run/schemas/artifact-status/<X.Y.Z>.json",
  }),
);

const StatusNameSchema = Schema.Literals(["Draft", "Approved", "Stale", "Abandoned", "Completed"]);

const QuestionIdsSchema = Schema.Array(Schema.NonEmptyString);

// ── the approval

const ApprovedBySchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("machine"),
    grant: Schema.String.check(isExportedPattern(/^[a-z0-9]+(-[a-z0-9]+)*$/, refusalLabel("Grant"))).pipe(
      Schema.annotate({
        description: "The grant the machine declared with `--by machine:<grant>`.",
      }),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("operator"),
    name: Schema.NonEmptyString.annotate({
      description: "The operator's git user.name when they approved.",
    }),
  }),
  Schema.Struct({ kind: Schema.Literal("unattributed") }),
]);

const ApprovalSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("none") }),
  Schema.Struct({ kind: Schema.Literal("unrecorded") }).annotate({
    description:
      "The artifact is approved but no approval record backs it: run `phax artifact approve` to record one.",
  }),
  Schema.Struct({
    kind: Schema.Literal("recorded"),
    date: Schema.NonEmptyString.annotate({ description: "The approval's date." }),
    baseline: Schema.NonEmptyString.annotate({
      description: "The baseline the approval stamped.",
    }),
    approver: ApprovedBySchema.annotate({
      description: "The arbiter as the approval record stores it.",
    }),
    editedSinceApproval: Schema.Boolean.annotate({
      description: "Whether the artifact's text differs from the one the approval recorded.",
    }),
  }).annotate(strictKeys),
]);

// ── the authoring

const AgreementSchema = Schema.Union([
  Schema.Literals(["in-sync", "diverged"]),
  Schema.Struct({
    kind: Schema.Literal("invalid"),
    message: Schema.NonEmptyString,
  }).annotate(strictKeys),
  Schema.Struct({
    kind: Schema.Literal("stamped"),
    format: Schema.Literals(["spec-document", "plan-document"]),
    shape: Schema.NonEmptyString.annotate({
      description:
        "The shape the sidecar is stamped at: a release, or `pre-schema`. It is below the format's current shape, so it is not compared.",
    }),
  }).annotate(strictKeys),
]);

const AuthoringSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("interactive") }),
  Schema.Struct({
    kind: Schema.Literal("headless"),
    sidecar: Schema.NonEmptyString.annotate({
      description: "The sidecar's repo-relative path.",
    }),
    agreement: AgreementSchema.annotate({
      description: "Whether the artifact's body is still the rendering of its sidecar.",
    }),
  }).annotate(strictKeys),
]);

// ── the questions

const QuestionsSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("none") }),
  Schema.Struct({
    kind: Schema.Literal("departs"),
    line: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)).annotate({
      description: "The 1-based line of the hand-authored §9 that departs from the format.",
    }),
    text: Schema.String,
  }).annotate(strictKeys),
  Schema.Struct({
    kind: Schema.Literal("parsed"),
    open: QuestionIdsSchema,
    arbitrated: QuestionIdsSchema,
    lifted: QuestionIdsSchema.annotate({
      description: "The arbitrated questions whose verdict was lifted.",
    }),
  }).annotate(strictKeys),
]);

// ── the document

export const ArtifactStatusV0_34_0Schema = Schema.Struct({
  $schema: SchemaUrlSchema,
  path: Schema.NonEmptyString.annotate({ description: "The artifact's repo-relative path." }),
  kind: Schema.Literals(["spec", "plan"]),
  status: StatusNameSchema,
  legalTransitions: Schema.Array(StatusNameSchema).annotate({
    description: "The statuses the artifact may move to, in the order phax lists them.",
  }),
  approval: ApprovalSchema,
  authoring: AuthoringSchema,
  questions: QuestionsSchema,
}).annotate(strictKeys);

export type ArtifactStatusV0_34_0 = Schema.Schema.Type<typeof ArtifactStatusV0_34_0Schema>;

export const decodeArtifactStatusV0_34_0 = Schema.decodeUnknownResult(ArtifactStatusV0_34_0Schema, {
  onExcessProperty: "error",
  reportInput: true,
});

import { Result, absurd } from "effect";
import {
  type DocumentSidecar,
  type PlanDocumentLift,
  planDocumentV0_20_0AsV0_26_0,
  planPathLiftMessage,
  withDeclaredGateProfile,
} from "../../schemas/persisted.js";
import { CURRENT_STAMPS } from "../../schemas/release.js";
import { compareReleases } from "../../schemas/schemaUrl.js";
import { renderPlanBodyV0_25_0 } from "../authoring/renderPlanV0_25_0.js";
import { renderSpecBody } from "../authoring/renderSpec.js";
import { renderPlanBodyV0_26_0 } from "../authoring/renderPlanV0_26_0.js";
import { renderPlanBodyV0_32_0 } from "../authoring/renderPlanV0_32_0.js";
import { renderPlanBodyV0_38_0 } from "../authoring/renderPlanV0_38_0.js";
import { renderSpecBodyV0_17_0 } from "../authoring/renderSpecV0_17_0.js";
import { renderSpecBodyV0_25_0 } from "../authoring/renderSpecV0_25_0.js";
import { validateArtifact } from "./document.js";
import { parseArtifactName } from "./name.js";
import { type QuestionSummary, summarizeDocumentQuestions } from "./questions.js";
import { summariesToWrite as countSummariesToWrite } from "./surfaceSummaries.js";
import {
  type DocumentFormat,
  type OlderDocumentShape,
  type SidecarDocument,
  artifactBody,
  describeStampedShape,
  inspectSidecar,
  renderCurrent,
  sameRendering,
  serializeSidecar,
  sidecarRemedy,
} from "./sidecar.js";
import type { ArtifactKind, ArtifactStatus } from "./status.js";

// `phax artifact migrate-documents`, decided per sidecar from text alone: an
// older sidecar is migrated only while its body is still the rendering of its
// own shape, so no hand edit is ever overwritten. Pure: the app layer reads
// the files, checks git and approval records, and writes.

export const DOCUMENT_MIGRATION_COMMIT_SUBJECT =
  "chore(artifacts): migrate documents to their current shapes";

/** One live sidecar stamped below its format's current shape, with its artifact, as read. */
export interface DocumentMigrationInput {
  readonly kind: ArtifactKind;
  /** The artifact's repo-relative path. */
  readonly path: string;
  readonly sidecarPath: string;
  readonly md: string;
  readonly sidecarJson: string;
  /**
   * The gate profile the operator named with `--gate-profile`, already checked
   * against phax.json, or null. An older plan sidecar declares none, so it
   * migrates only with one; a spec sidecar ignores it.
   */
  readonly gateProfile: string | null;
}

/** A refused artifact: `<path> <problem>`, then the way out. */
export interface DocumentMigrationRefusal {
  readonly path: string;
  readonly problem: string;
  readonly remedy: string;
}

/** An artifact migration rewrites: its new sidecar text, and its new md, frontmatter kept byte for byte. */
export interface DocumentMigration {
  readonly kind: ArtifactKind;
  readonly path: string;
  readonly sidecarPath: string;
  readonly status: ArtifactStatus;
  readonly format: DocumentFormat;
  readonly fromShape: OlderDocumentShape;
  /** The lifted document, at the current in-memory shape. */
  readonly document: SidecarDocument;
  readonly sidecarText: string;
  readonly md: string;
  /** Whether `md` differs from the artifact as read; an unchanged md is never written. */
  readonly bodyChanged: boolean;
  readonly questions: QuestionSummary;
  /** Surface summaries the lift left as the placeholder; 0 for a plan. */
  readonly summariesToWrite: number;
}

export type DocumentMigrationDecision =
  | { readonly kind: "migrate"; readonly migration: DocumentMigration }
  | {
      readonly kind: "refuse";
      readonly refusal: DocumentMigrationRefusal;
      /** Set when the remedy is a rerun that names a gate profile. */
      readonly needsGateProfile?: true;
    };

function refuse(path: string, problem: string, remedy: string): DocumentMigrationDecision {
  return { kind: "refuse", refusal: { path, problem, remedy } };
}

function formatOf(kind: ArtifactKind): DocumentFormat {
  return kind === "spec" ? "spec-document" : "plan-document";
}

// The body the sidecar's own shape renders: the current rendering for
// spec-document 0.27.0, whose body did not change when the strict answer
// restamped it (a migration rewrites the sidecar and leaves the Markdown
// byte-identical); the rendering frozen at plan-document 0.38.0 for both
// 0.38.0 and 0.33.0 plan sidecars (0.33.0's body is 0.38.0's: only its file
// lists' admitted spellings changed), which writes no `## Gate profile`
// section, so the migration re-renders the body; the rendering frozen at plan-document 0.32.0 for both
// 0.32.0 and 0.28.0 plan sidecars (their test lines end `· oracle`, and the
// current rendering writes `· acceptance`, so the migration re-renders the
// body); the rendering frozen at spec-document
// 0.25.0 (no `Summary:` lines), the one frozen at spec-document 0.17.0
// (positional questions), the one frozen at plan-document 0.26.0 (test
// strategies as written), the one frozen at plan-document 0.25.0 (its
// `**Model reason:**` lines), or, for the older plan shapes, the 0.26.0
// rendering of the value stepped to 0.26.0 — headless, no oracle, no reason,
// no questions — exactly the body phax 0.26.0 and 0.27.0 rendered for them.
function renderOwnShape(sidecar: Exclude<DocumentSidecar, { readonly shape: "current" }>): string {
  if (sidecar.kind === "spec") {
    switch (sidecar.shape) {
      case "0.27.0":
        return renderSpecBody(sidecar.older);
      case "0.25.0":
        return renderSpecBodyV0_25_0(sidecar.older);
      case "0.17.0":
      case "pre-schema":
        return renderSpecBodyV0_17_0(sidecar.older);
    }
  }
  switch (sidecar.shape) {
    case "0.38.0":
    case "0.33.0":
      return renderPlanBodyV0_38_0(sidecar.older);
    case "0.32.0":
    case "0.28.0":
      return renderPlanBodyV0_32_0(sidecar.older);
    case "0.26.0":
      return renderPlanBodyV0_26_0(sidecar.older);
    case "0.25.0":
      return renderPlanBodyV0_25_0(sidecar.older);
    case "0.20.0":
    case "pre-schema":
      return renderPlanBodyV0_26_0(planDocumentV0_20_0AsV0_26_0(sidecar.older));
    default:
      return absurd(sidecar);
  }
}

// An older sidecar's document at the current shape, or a plan's refused lift:
// a plan's lift that declares no gate profile is completed with the operator's
// id, and stays refused without one.
function liftedDocument(
  sidecar: Exclude<DocumentSidecar, { readonly shape: "current" }>,
  gateProfile: string | null,
):
  | { readonly kind: "lifted"; readonly document: SidecarDocument }
  | Exclude<PlanDocumentLift, { readonly kind: "missing-gate-profile" }>
  | { readonly kind: "no-gate-profile" } {
  if (sidecar.kind === "spec") {
    return { kind: "lifted", document: { kind: "spec", document: sidecar.document } };
  }
  const { lift } = sidecar;
  if (lift.kind !== "missing-gate-profile") return lift;
  return gateProfile === null
    ? { kind: "no-gate-profile" }
    : {
        kind: "lifted",
        document: { kind: "plan", document: withDeclaredGateProfile(lift, gateProfile) },
      };
}

const TEST_STRATEGY_REMEDY =
  "Rewrite each phase's test strategy in the line format, in the sidecar and plan.md alike, or re-author the plan, then rerun.";

const PLAN_PATH_REMEDY =
  "Edit the path to its canonical form (or remove it), in the sidecar and plan.md alike, rerun `phax artifact migrate-documents`, then re-approve the plan if needed.";

const GATE_PROFILE_REMEDY =
  "Rerun with --gate-profile <id>, naming one of phax.json's gate profiles; an Approved plan then needs approving again.";

/**
 * Whether and how one older sidecar migrates. Refused when the artifact is
 * not a valid spec or plan, when the sidecar does not decode (a refused older
 * shape included), when a plan's test strategy cannot be read as test lines
 * (its refused lift, naming the phase and the first departing line), when a
 * plan holds a path that is not canonical (its refused lift, `<phase> <list>
 * "<written>" <problem>`), when a plan is given no gate profile (every older
 * plan sidecar declares none), or
 * when the body is not the sidecar's own-shape rendering
 * (compared as agreement compares). Otherwise the sidecar is rewritten at the
 * current shape, a plan's run declaring the given gate profile, and the body
 * re-rendered in the current layout; a body whose rendering did not change
 * keeps its md untouched.
 */
export function decideDocumentMigration(input: DocumentMigrationInput): DocumentMigrationDecision {
  const { kind, path, sidecarPath, md } = input;
  const slug = parseArtifactName(kind, path.slice(path.lastIndexOf("/") + 1))?.slug ?? path;
  const remedy = `${sidecarRemedy(kind, slug, sidecarPath)} Then rerun.`;

  const validated = validateArtifact(path, md);
  if (Result.isFailure(validated)) {
    return refuse(
      path,
      `cannot be read — ${validated.failure.message}`,
      "Fix its frontmatter, then rerun.",
    );
  }

  const { agreement, sidecar } = inspectSidecar({
    md,
    sidecarJson: input.sidecarJson,
    kind,
    sidecarPath,
  });
  if (sidecar === null) {
    const message =
      typeof agreement === "object" && agreement.kind === "invalid" ? agreement.message : "";
    return refuse(path, `has an invalid sidecar (${message})`, remedy);
  }
  if (sidecar.shape === "current") {
    return refuse(path, `has a sidecar already at its current shape`, "Nothing to migrate for it.");
  }
  // A plan whose test strategy cannot be read as test lines is refused before
  // its body is compared: no rewrite could keep what it declares.
  const lifted = liftedDocument(sidecar, input.gateProfile);
  // A plan holding a path that is not canonical is refused too: phax never
  // rewrites an approved plan's paths, so the operator edits them.
  if (lifted.kind === "refused-path") {
    return refuse(path, planPathLiftMessage(lifted), PLAN_PATH_REMEDY);
  }
  if (lifted.kind === "refused") {
    const { phase, departure } = lifted;
    return refuse(
      path,
      `${phase} testStrategy line ${String(departure.line)} departs from the test line format: "${departure.text}"`,
      TEST_STRATEGY_REMEDY,
    );
  }
  // A plan sidecar older than the gate profile declares none, and phax never
  // invents one: the operator names it.
  if (lifted.kind === "no-gate-profile") {
    const problem = "declares no gate profile (run.gateProfile)";
    return {
      kind: "refuse",
      refusal: { path, problem, remedy: GATE_PROFILE_REMEDY },
      needsGateProfile: true,
    };
  }
  const { document } = lifted;

  const format = formatOf(kind);
  const ownShape = renderOwnShape(sidecar);
  const body = artifactBody(md);
  if (!sameRendering(body, ownShape)) {
    return refuse(
      path,
      `is not its sidecar's ${describeStampedShape(format, sidecar.shape)} rendering — a hand edit would be overwritten`,
      remedy,
    );
  }

  const current = renderCurrent(document);
  // The frontmatter block as written, byte for byte: everything before the body.
  const newMd = sameRendering(current, ownShape)
    ? md
    : md.slice(0, md.length - body.length) + current;
  const arrays = document.kind === "spec" ? document.document : document.document.preamble;

  return {
    kind: "migrate",
    migration: {
      kind,
      path,
      sidecarPath,
      status: validated.success.status,
      format,
      fromShape: sidecar.shape,
      document,
      sidecarText: serializeSidecar(document),
      md: newMd,
      bodyChanged: newMd !== md,
      questions: summarizeDocumentQuestions(arrays),
      summariesToWrite: document.kind === "spec" ? countSummariesToWrite(document.document) : 0,
    },
  };
}

// ── Report ─────────────────────────────────────────────────────────────────

/** A migrated artifact as the report names it. */
export interface MigratedArtifact {
  readonly path: string;
  readonly status: ArtifactStatus;
  readonly questions: QuestionSummary;
  /** Surface summaries left as the placeholder, still to write; 0 for a plan. */
  readonly summariesToWrite: number;
  readonly bodyChanged: boolean;
  /** An Approved artifact whose approval record no longer matches its new text. */
  readonly editedSinceApproval: boolean;
}

/** The artifacts of one format migrated from one older shape, sorted by path. */
export interface DocumentMigrationGroup {
  readonly format: DocumentFormat;
  readonly fromShape: OlderDocumentShape;
  readonly toShape: string;
  readonly artifacts: readonly MigratedArtifact[];
}

/** A live plan whose approval recorded a spec the migration re-rendered. */
export interface PlanLeftStale {
  readonly path: string;
  readonly specPath: string;
}

/** The outcome of `phax artifact migrate-documents`. */
export type DocumentMigrationResult =
  | { readonly kind: "nothing-to-migrate" }
  | {
      readonly kind: "migrated";
      readonly groups: readonly DocumentMigrationGroup[];
      readonly stalePlans: readonly PlanLeftStale[];
      readonly commit: { readonly hash: string; readonly subject: string };
    };

const FORMAT_ORDER: readonly DocumentFormat[] = ["spec-document", "plan-document"];

// Releases first, oldest first; the shape written before `$schema` last.
function compareShapes(a: OlderDocumentShape, b: OlderDocumentShape): number {
  if (a === b) return 0;
  if (a === "pre-schema") return 1;
  if (b === "pre-schema") return -1;
  return compareReleases(a, b);
}

/**
 * Groups migrated artifacts by format (specs first) and older shape, each
 * group naming its format's current stamp; artifacts sorted by path.
 */
export function groupMigratedArtifacts(
  entries: ReadonlyArray<{
    readonly migration: DocumentMigration;
    readonly editedSinceApproval: boolean;
  }>,
): readonly DocumentMigrationGroup[] {
  const groups: DocumentMigrationGroup[] = [];
  for (const format of FORMAT_ORDER) {
    const ofFormat = entries.filter((e) => e.migration.format === format);
    const shapes = [...new Set(ofFormat.map((e) => e.migration.fromShape))].toSorted(compareShapes);
    for (const fromShape of shapes) {
      const artifacts = ofFormat
        .filter((e) => e.migration.fromShape === fromShape)
        .map(({ migration, editedSinceApproval }) => ({
          path: migration.path,
          status: migration.status,
          questions: migration.questions,
          summariesToWrite: migration.summariesToWrite,
          bodyChanged: migration.bodyChanged,
          editedSinceApproval,
        }))
        .toSorted((a, b) => (a.path < b.path ? -1 : 1));
      groups.push({ format, fromShape, toShape: CURRENT_STAMPS[format], artifacts });
    }
  }
  return groups;
}

/** The migration commit's body: one line per rewritten artifact. */
export function documentMigrationCommitBody(migrations: readonly DocumentMigration[]): string {
  const lines = migrations.map(
    (m) =>
      `- ${m.path}: ${describeStampedShape(m.format, m.fromShape)} → ${CURRENT_STAMPS[m.format]}` +
      (m.bodyChanged ? "" : " (body unchanged)"),
  );
  return [
    "Rewrite each live spec and plan sidecar stamped below its format's current shape, and re-render its body.",
    "",
    ...lines,
  ].join("\n");
}

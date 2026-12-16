import { Result, absurd } from "effect";
import { ArtifactValidationError } from "../errors.js";
import { isApprovalRecordPath } from "./approvalRecordFile.js";
import { decodeArtifactFrontmatter, type FrontmatterProblem } from "./frontmatter.js";
import { artifactNameGrammar, parseArtifactName } from "./name.js";
import { type ArtifactKind, type ArtifactStatus, isTerminalStatus } from "./status.js";

export interface ArtifactClassification {
  readonly kind: ArtifactKind;
  readonly inArchive: boolean;
}

const SPEC_ARCHIVE_DIR = "docs/specs/archive/";
const SPEC_DIR = "docs/specs/";
const PLAN_ARCHIVE_DIR = "docs/plans/archive/";
const PLAN_DIR = "docs/plans/";

export function classifyArtifactPath(repoRelPath: string): ArtifactClassification | null {
  // Record files sit under docs/plans/ and docs/specs/ but are never artifacts.
  if (isApprovalRecordPath(repoRelPath)) return null;
  if (repoRelPath.startsWith(SPEC_ARCHIVE_DIR)) return { kind: "spec", inArchive: true };
  if (repoRelPath.startsWith(SPEC_DIR)) return { kind: "spec", inArchive: false };
  if (repoRelPath.startsWith(PLAN_ARCHIVE_DIR)) return { kind: "plan", inArchive: true };
  if (repoRelPath.startsWith(PLAN_DIR)) return { kind: "plan", inArchive: false };
  return null;
}

/**
 * Whether a declared path names a spec inside the repository: it classifies as
 * a spec (under `docs/specs/` or `docs/specs/archive/`) and holds no `.`, `..`
 * or empty segment, so joining it onto the repository root never leaves it.
 * An absolute path never classifies.
 */
export function isRepoSpecPath(repoRelPath: string): boolean {
  if (classifyArtifactPath(repoRelPath)?.kind !== "spec") return false;
  return repoRelPath
    .split("/")
    .every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

export function archivePathFor(repoRelPath: string): string {
  const classification = classifyArtifactPath(repoRelPath);
  if (classification === null) {
    throw new Error(`archivePathFor: ${repoRelPath} is not a recognized artifact path`);
  }
  const dir = classification.kind === "spec" ? SPEC_DIR : PLAN_DIR;
  const archiveDir = classification.kind === "spec" ? SPEC_ARCHIVE_DIR : PLAN_ARCHIVE_DIR;
  if (classification.inArchive) return repoRelPath;
  const fileName = repoRelPath.slice(dir.length);
  return `${archiveDir}${fileName}`;
}

// The allowed frontmatter key set per kind, rendered into schema-failure
// messages so an author sees exactly what a spec or plan block may contain.
const ALLOWED_KEYS: Record<ArtifactKind, string> = {
  spec: "status, date, audience, scope",
  plan: "status, source-spec, completes-spec (required with a source spec, absent without), approved",
};

export function frontmatterProblemMessage(
  repoRelPath: string,
  kind: ArtifactKind,
  problem: FrontmatterProblem,
): string {
  switch (problem.kind) {
    case "missing-block":
      return [
        `\`${repoRelPath}\` has no frontmatter block`,
        "  lifecycle metadata must be YAML frontmatter",
        "more: docs/specs/2608110950-artifact-frontmatter-metadata.md",
      ].join("\n");
    case "yaml-syntax":
      return `the frontmatter of \`${repoRelPath}\` does not parse as YAML: ${problem.detail}`;
    case "schema":
      return [
        `the frontmatter of \`${repoRelPath}\` does not decode`,
        `  the keys a ${kind} allows are ${ALLOWED_KEYS[kind]}`,
        problem.detail,
      ].join("\n");
    default:
      return absurd(problem);
  }
}

export function validateArtifact(
  repoRelPath: string,
  md: string,
): Result.Result<{ kind: ArtifactKind; status: ArtifactStatus }, ArtifactValidationError> {
  const classification = classifyArtifactPath(repoRelPath);
  if (classification === null) {
    return Result.fail(
      new ArtifactValidationError({
        path: repoRelPath,
        message: [
          `\`${repoRelPath}\` is not a recognized artifact path`,
          "  an artifact is under `docs/specs/`, `docs/specs/archive/`, `docs/plans/` or `docs/plans/archive/`",
        ].join("\n"),
      }),
    );
  }

  const fileName = repoRelPath.slice(repoRelPath.lastIndexOf("/") + 1);
  if (parseArtifactName(classification.kind, fileName) === null) {
    return Result.fail(
      new ArtifactValidationError({
        path: repoRelPath,
        message: `the name of \`${repoRelPath}\` does not match \`${artifactNameGrammar(classification.kind)}\``,
      }),
    );
  }

  const decoded = decodeArtifactFrontmatter(classification.kind, md);
  if (Result.isFailure(decoded)) {
    return Result.fail(
      new ArtifactValidationError({
        path: repoRelPath,
        message: frontmatterProblemMessage(repoRelPath, classification.kind, decoded.failure),
      }),
    );
  }
  const status = decoded.success.status;

  const terminal = isTerminalStatus(status);
  if (terminal && !classification.inArchive) {
    return Result.fail(
      new ArtifactValidationError({
        path: repoRelPath,
        message: `\`${repoRelPath}\` has the terminal status \`${status}\` but is not inside an \`archive/\` directory`,
      }),
    );
  }
  if (!terminal && classification.inArchive) {
    return Result.fail(
      new ArtifactValidationError({
        path: repoRelPath,
        message: `\`${repoRelPath}\` has the non-terminal status \`${status}\` but is inside an \`archive/\` directory`,
      }),
    );
  }

  return Result.succeed({ kind: classification.kind, status });
}

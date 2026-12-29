// `phax plans lint`'s use case: the lint of a plan, with what its next steps depend on.
import { Effect } from "effect";
import { classifyArtifactPath } from "../domain/artifact/document.js";
import { readPlanFrontmatter } from "../domain/artifact/lineage.js";
import { sidecarPathFor } from "../domain/artifact/sidecar.js";
import { type ArtifactStatus, parsePlanStatus } from "../domain/artifact/status.js";
import type { ArtifactValidationError, ConfigValidationError } from "../domain/errors.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import type { Git, GitError } from "../ports/git.js";
import type { Shell } from "../ports/shell.js";
import { lintPlan, type LintPlanOptions, type LintReport } from "./lintPlan.js";

/** What the lint's next steps depend on beside its findings. */
interface LintedPlan {
  /** The status the plan's frontmatter decodes to, or null when it has none that reads. */
  readonly status: ArtifactStatus | null;
  /** Whether the plan lives under docs/plans/. */
  readonly tracked: boolean;
  /** Whether a sidecar sits beside the plan: it was authored headless. */
  readonly headless: boolean;
}

/** `lintPlan`, with what the steps that follow it depend on. */
export function lintPlanWithState(
  opts: LintPlanOptions,
): Effect.Effect<
  { readonly report: LintReport; readonly linted: LintedPlan },
  FsError | GitError | ConfigValidationError | ArtifactValidationError,
  FileSystem | Shell | Git
> {
  return Effect.gen(function* () {
    const report = yield* lintPlan(opts);
    const fs = yield* FileSystem;
    const frontmatter = readPlanFrontmatter(yield* fs.readText(opts.planMdPath));
    return {
      report,
      linted: {
        status: frontmatter.kind === "decoded" ? parsePlanStatus(frontmatter.status) : null,
        tracked: classifyArtifactPath(opts.repoRelPath) !== null,
        headless: yield* fs.exists(sidecarPathFor(opts.planMdPath)),
      },
    };
  });
}

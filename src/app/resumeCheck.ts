/**
 * Every check `phax resume` makes before it acts, whatever its confirmation: the resume preflight
 * (resumePreflight), then, for a run that resumes, the clearing of its plan from the next phase
 * (clearResumedRun). Read-only and lock-free, so `phax resume` answers its preview (--dry-run) or
 * its refusal for want of --yes (exit 15) only once the resume itself would go ahead, and every
 * other refusal keeps its code.
 */
import { Effect } from "effect";
import {
  FinishDroppedOnReloadError,
  LegacyRunRefusedError,
  RecordedGateProfileMissingError,
  RecordedGateProfileUndefinedError,
  ResumeRefusedError,
  RunPhasesUnreadableError,
  RunPlanUnloadableError,
  RunRefUnresolvedError,
  RunStatusUnreadableError,
  SkipAcceptanceRefusedError,
} from "../domain/errors.js";
import type { FileSystem } from "../ports/fs.js";
import type { Git } from "../ports/git.js";
import type { Shell } from "../ports/shell.js";
import {
  type ClearedResumedRun,
  type ClearResumedRunError,
  type ClearResumedRunOptions,
  clearResumedRun,
  type ResumePreflightInput,
  type ResumePreflightRefusal,
  resumePreflight,
  type ResumingRun,
} from "./resumePreflight.js";

/** A run already in review, as the resume preflight answered it: nothing to clear. */
type InReviewResumable = Extract<
  Effect.Success<ReturnType<typeof resumePreflight>>,
  { readonly kind: "in-review" }
>;

/**
 * A run every check of a resume passed: the resume preflight's proof and the cleared plan, with
 * what the resume runs with (`cleared.recorded`: the recorded mode, the effective priority, the
 * priority owed to run-status.json and the drift facts).
 */
interface ClearedResume {
  readonly kind: "resume";
  readonly resumable: ResumingRun;
  readonly cleared: ClearedResumedRun;
}

/** What checkResume answers: a run already in review, or a run cleared to resume. */
type CheckedResume = InReviewResumable | ClearedResume;

/** True when a refusal of checkResume is the resume preflight's, not the clearing's. */
export function isResumePreflightRefusal(
  error: ResumePreflightRefusal | ClearResumedRunError,
): error is ResumePreflightRefusal {
  return (
    error instanceof RunRefUnresolvedError ||
    error instanceof RunStatusUnreadableError ||
    error instanceof LegacyRunRefusedError ||
    error instanceof RunPhasesUnreadableError ||
    error instanceof ResumeRefusedError ||
    error instanceof RunPlanUnloadableError ||
    error instanceof RecordedGateProfileMissingError ||
    error instanceof RecordedGateProfileUndefinedError ||
    error instanceof FinishDroppedOnReloadError ||
    error instanceof SkipAcceptanceRefusedError
  );
}

/**
 * The resume preflight, then, for a run that resumes, the clearing of its plan from the next
 * phase: the plan.md read, the recorded mode and priority decided against the configuration,
 * model-routing.json and the resume's `--provider-priority`, the run preflight set routed by the
 * effective priority with its assignment and acceptance checks, the routing configuration and the
 * runsFrom globs. A run already in review is not cleared. Takes no lock and writes nothing.
 */
export function checkResume(
  input: ResumePreflightInput,
  options: ClearResumedRunOptions,
): Effect.Effect<
  CheckedResume,
  ResumePreflightRefusal | ClearResumedRunError,
  FileSystem | Shell | Git
> {
  return Effect.gen(function* () {
    const resumable = yield* resumePreflight(input);
    if (resumable.kind === "in-review") return resumable;
    const cleared = yield* clearResumedRun(resumable, options);
    const checked: ClearedResume = { kind: "resume", resumable, cleared };
    return checked;
  });
}

// The pure decisions of a fix run's landing (spec finding-fix-runs §5.10, §5.11, §5.14, §5.19):
// whether the fix's own code review holds it, where a landing goes on from the status it recorded
// and the root's current tip, and whether a tree must pass the gate before it lands. The use case
// (src/app/landFixRun.ts) reads the facts through the ports and asks.
import { absurd } from "effect";
import type { FixRecord, Landing } from "../../schemas/status.js";

/** A code-review finding's severity. */
type Severity = "bug" | "deviation" | "concern" | "info";

/** The fix run's own code review, as the hold reads it. */
export type FixReview =
  /** No code review applied to the fix run. */
  | { readonly kind: "none" }
  /** A code review applied, but it failed, was refused or wrote no answer. */
  | { readonly kind: "failed" }
  /** The code review answered these findings, in review order. */
  | {
      readonly kind: "answered";
      readonly findings: ReadonlyArray<{ readonly id: string; readonly severity: Severity }>;
    };

/** Why a landing is held, as run-status `fix.landing` records it without its status. */
export type LandingHold =
  | { readonly cause: "bug"; readonly findings: readonly [string, ...string[]] }
  | { readonly cause: "review-failed" };

/**
 * Whether the fix's own code review holds its landing: null when it may go on (no code review
 * applied, or one that reports no `bug`), the bugs' ids in review order, or a review that failed.
 * A `concern`, a `deviation` or an `info` never holds it.
 */
export function landingHold(review: FixReview): LandingHold | null {
  switch (review.kind) {
    case "none":
      return null;
    case "failed":
      return { cause: "review-failed" };
    case "answered": {
      const [first, ...rest] = review.findings.flatMap(({ id, severity }) =>
        severity === "bug" ? [id] : [],
      );
      return first === undefined ? null : { cause: "bug", findings: [first, ...rest] };
    }
    default:
      return absurd(review);
  }
}

/**
 * Where a landing goes on, in the order the steps are recorded: from the start (the pull request,
 * the tip, the gate), at the fast-forward, at the fates, at the push, at the comments, or nowhere
 * because it landed. `moved` is a landing recorded before a fast-forward whose root tip is now
 * neither end: it goes on as a landing whose tip moved.
 */
type LandingStart =
  | { readonly step: "from-start" }
  | { readonly step: "fast-forward"; readonly from: string; readonly to: string }
  | { readonly step: "record"; readonly from: string; readonly to: string }
  | { readonly step: "moved" }
  | { readonly step: "push"; readonly from: string; readonly to: string; readonly commit: string }
  | {
      readonly step: "publish";
      readonly from: string;
      readonly to: string;
      readonly commit: string;
      /** The ids whose comment was posted. */
      readonly posted: ReadonlyArray<string>;
      /** The ids to post, in the order named. */
      readonly post: ReadonlyArray<string>;
      /** The id whose comment may have reached GitHub unrecorded: never posted again. */
      readonly notAgain: ReadonlyArray<string>;
    }
  | {
      readonly step: "landed";
      readonly posted: ReadonlyArray<string>;
      readonly unposted: ReadonlyArray<string>;
    };

/**
 * Where a landing recorded as `landing` goes on from the root's tip `rootTip`, the findings of the
 * fix in the order named. A held or stopped landing, and one waiting, starts again: nothing moved.
 * A landing recorded before its fast-forward goes on at the fast-forward when the tip is still
 * `from`, at the fates when it is `to`, and as a moved tip otherwise. Past the fates the tip does
 * not matter: the push, then the comments the record does not show posted, the one being posted
 * when it stopped never posted again, since phax posts a comment at most once.
 */
export function landingStart(
  landing: Landing,
  rootTip: string,
  findings: FixRecord["findings"],
): LandingStart {
  switch (landing.status) {
    case "waiting":
    case "held":
    case "stopped":
      return { step: "from-start" };
    case "landing": {
      const { from, to } = landing;
      if (rootTip === to) return { step: "record", from, to };
      if (rootTip === from) return { step: "fast-forward", from, to };
      return { step: "moved" };
    }
    case "recorded":
      return { step: "push", from: landing.from, to: landing.to, commit: landing.commit };
    case "publishing": {
      const { from, to, commit, posted, current } = landing;
      if (!landing.pushed) return { step: "push", from, to, commit };
      const notAgain = current === null ? [] : [current];
      return {
        step: "publish",
        from,
        to,
        commit,
        posted,
        post: findings.filter((id) => !posted.includes(id) && !notAgain.includes(id)),
        notAgain,
      };
    }
    case "landed":
      return { step: "landed", posted: landing.posted, unposted: landing.unposted };
    default:
      return absurd(landing);
  }
}

/** Whether `tree` must pass the gate before it lands: true unless `gates` holds it green. */
export function needsGate(gates: FixRecord["gates"], tree: string): boolean {
  return !gates.some((gate) => gate.tree === tree && gate.outcome === "green");
}

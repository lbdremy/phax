// The phax.json keys of the finish tests, an acceptance file frozen with
// tests/integration/finishPreview.acceptance.test.ts: a test lays `finishKeys(change)` over a do
// world's phax.json with `setConfig` of tests/fixtures/do/doRunWorld.ts, which keeps the world's
// other keys. A later phase passes `change` to turn a project step off, or to change or remove a
// finish, and never edits this file.

/** The keys a test may replace, each whole; `undefined` drops the key from phax.json. */
interface FinishKeysChange {
  readonly review?: unknown;
  readonly publish?: unknown;
  readonly finishes?: unknown;
}

/** The top-level phax.json keys of the finish tests: both reviews on, a project that publishes a
 *  pull request, and the finishes `light` and `push-only`; each key of `change` replaces its
 *  default whole. */
export function finishKeys(change: FinishKeysChange = {}): Readonly<Record<string, unknown>> {
  return {
    review: { compliance: { enabled: true }, code: { enabled: true } },
    publish: { auto: true, pushBranch: true, createPullRequest: true },
    finishes: {
      light: { complianceReview: false, publish: "none" },
      "push-only": { codeReview: false, publish: "push" },
    },
    ...change,
  };
}

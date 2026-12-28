import { describe, expect, it } from "vitest";
import {
  renderFindingDefer,
  renderFindingDismiss,
  renderFindingFix,
  renderFindingPost,
  type FindingFixOutput,
  type FindingPostOutput,
} from "../../../src/cli/definitions/finding.js";

const SHA = "9f8e7d6c5b4a39281706f5e4d3c2b1a098765432";

const answer = (overrides: Partial<FindingFixOutput>): FindingFixOutput => ({
  run: { namespace: "phax", shortName: "gate-retry", runId: "run-1", state: "review_open" },
  commit: {
    sha: SHA,
    made: true,
    subject: "fix(review): F2, F5 of gate-retry",
    paths: [
      { path: "src/app/gate.ts", pathClass: "code" },
      { path: "tests/gate.test.ts", pathClass: "tests" },
    ],
    followed: null,
  },
  recorded: [
    { finding: "F2", key: "run-1/finding/F2/01", recordCommit: "a".repeat(40) },
    { finding: "F5", key: "run-1/finding/F5/01", recordCommit: "b".repeat(40) },
  ],
  findings: [],
  pullRequest: { kind: "not-posted", reason: "publish-auto-off" },
  next: [],
  ...overrides,
});

const PR_URL = "https://github.com/acme/app/pull/7";
const posted = (pushed: boolean): FindingFixOutput["pullRequest"] => ({
  kind: "posted",
  url: PR_URL,
  pushed: pushed ? { remote: "origin", branch: "phax/gate-retry--phase-02", sha: SHA } : null,
  comments: [
    { finding: "F2", url: `${PR_URL}#issuecomment-1` },
    { finding: "F5", url: `${PR_URL}#issuecomment-2` },
  ],
});

describe("renderFindingFix", () => {
  it("prints the commit, its paths with their classes, then one recorded line per finding", () => {
    expect(renderFindingFix(answer({})).split("\n")).toEqual([
      "✓ committed 9f8e7d6 fix(review): F2, F5 of gate-retry",
      "  paths: src/app/gate.ts (code), tests/gate.test.ts (tests)",
      "✓ recorded F2 fixed on phax/records/v1",
      "✓ recorded F5 fixed on phax/records/v1",
    ]);
  });

  it("names the commit and its classes on each recorded line when it was already there", () => {
    const backfilled = answer({
      commit: {
        sha: SHA,
        made: false,
        subject: null,
        paths: [
          { path: "tests/gate.test.ts", pathClass: "tests" },
          { path: "src/app/gate.ts", pathClass: "code" },
          { path: "docs/gates.md", pathClass: "docs" },
        ],
        followed: null,
      },
      recorded: [{ finding: "F3", key: "run-1/finding/F3/01", recordCommit: "c".repeat(40) }],
    });
    expect(renderFindingFix(backfilled).split("\n")).toEqual([
      "✓ recorded F3 fixed by 9f8e7d6 (code, docs, tests) on phax/records/v1",
    ]);
  });

  it.each([
    [
      "a held commit followed by key",
      {
        named: "1".repeat(40),
        notOn: ["phax/gate-retry--phase-02", "main"],
        matches: [
          { finding: "F2", by: "key" as const },
          { finding: "F5", by: "key" as const },
        ],
      },
      "✓ 1111111 is on neither phax/gate-retry--phase-02 nor main; its rewrite 9f8e7d6 on main carries run-1 F2, F5 (by key)",
    ],
    [
      "a held commit followed by patch id",
      {
        named: "1".repeat(40),
        notOn: ["main"],
        matches: [
          { finding: "F2", by: "patch-id" as const },
          { finding: "F5", by: "patch-id" as const },
        ],
      },
      "✓ 1111111 is not on main; its rewrite 9f8e7d6 on main has its patch id (by patch id)",
    ],
    [
      "a held commit followed by key for one finding and by patch id for the other",
      {
        named: "1".repeat(40),
        notOn: ["main"],
        matches: [
          { finding: "F2", by: "key" as const },
          { finding: "F5", by: "patch-id" as const },
        ],
      },
      "✓ 1111111 is not on main; its rewrite 9f8e7d6 on main carries run-1 F2 (by key) and has its patch id for F5 (by patch id)",
    ],
    [
      "a commit no longer held",
      {
        named: "abc1234",
        notOn: null,
        matches: [
          { finding: "F2", by: "key" as const },
          { finding: "F5", by: "key" as const },
        ],
      },
      "✓ abc1234 is not in the repository; its rewrite 9f8e7d6 on main carries run-1 F2, F5 (by key)",
    ],
  ])("names the named commit and its rewrite when --commit was followed: %s", (_n, given, line) => {
    const followed = answer({
      commit: {
        sha: SHA,
        made: false,
        subject: null,
        paths: [{ path: "src/app/gate.ts", pathClass: "code" }],
        followed: { ...given, branch: "main" },
      },
    });
    expect(renderFindingFix(followed).split("\n")).toEqual([
      line,
      "✓ recorded F2 fixed by 9f8e7d6 (code) on phax/records/v1",
      "✓ recorded F5 fixed by 9f8e7d6 (code) on phax/records/v1",
    ]);
  });

  it("adds the pushed line and one commented line per comment when the pull request was reached", () => {
    expect(renderFindingFix(answer({ pullRequest: posted(true) })).split("\n")).toEqual([
      "✓ committed 9f8e7d6 fix(review): F2, F5 of gate-retry",
      "  paths: src/app/gate.ts (code), tests/gate.test.ts (tests)",
      "✓ recorded F2 fixed on phax/records/v1",
      "✓ recorded F5 fixed on phax/records/v1",
      "✓ pushed phax/gate-retry--phase-02 to origin",
      `✓ commented F2 on ${PR_URL}`,
      `✓ commented F5 on ${PR_URL}`,
    ]);
  });

  it("adds nothing when the pull request was not posted to", () => {
    expect(renderFindingFix(answer({})).split("\n")).toHaveLength(4);
  });

  it.each([
    ["pull-request-merged", "merged"],
    ["pull-request-closed", "closed"],
  ] as const)("adds one line saying nothing reached a %s pull request", (reason, state) => {
    const out = renderFindingFix(answer({ pullRequest: { kind: "not-posted", reason } }));
    expect(out.split("\n").slice(4)).toEqual([
      `○ the pull request is ${state}: nothing pushed or commented`,
    ]);
  });
});

describe("renderFindingPost", () => {
  const url = "https://github.com/acme/app/pull/7";
  const post = (pullRequest: FindingPostOutput["pullRequest"]): FindingPostOutput => ({
    run: { namespace: "phax", shortName: "gate-retry", runId: "run-1", state: "review_open" },
    pullRequest,
    pullRequestState: "open",
    findings: [],
  });

  it("on a merged pull request, prints where each fix was found, then each comment, nothing pushed", () => {
    const NEW = "8b04d6e0123456789abcdef0123456789abcdef0";
    type Finding = FindingPostOutput["findings"][number];
    const at = "2026-01-01T00:00:00.000Z";
    const finding = (
      id: string,
      history: Finding["history"],
      landed: Finding["landed"],
    ): Finding => ({
      id,
      source: "compliance-review",
      severity: "concern",
      phaseId: "phase-01",
      dimension: "tests",
      message: "m",
      fate: history.at(-1)?.fate ?? "open",
      history,
      landed,
    });
    const fixedFinding = (id: string, by: "key" | "patch-id" | "recorded") =>
      finding(
        id,
        [
          {
            fate: "fixed",
            commit: SHA,
            pathClasses: ["code"],
            by: { kind: "operator", name: "Ada" },
            at,
          },
        ],
        { status: "found", by, commit: NEW, branch: "main", recorded: SHA },
      );
    const out = renderFindingPost({
      ...post({
        url,
        pushed: null,
        comments: [
          { finding: "F2", url: `${url}#issuecomment-1` },
          { finding: "F3", url: `${url}#issuecomment-2` },
          { finding: "F5", url: `${url}#issuecomment-3` },
        ],
      }),
      pullRequestState: "merged",
      findings: [
        fixedFinding("F2", "key"),
        finding(
          "F3",
          [
            {
              fate: "deferred",
              to: "NEXT_STEPS.md",
              why: "later",
              by: { kind: "operator", name: "Ada" },
              at,
            },
          ],
          null,
        ),
        fixedFinding("F5", "patch-id"),
      ],
    });
    expect(out.split("\n")).toEqual([
      "✓ F2: 8b04d6e on main (by key)",
      "✓ F5: 8b04d6e on main (by patch id)",
      `✓ commented F2 on ${url} (nothing pushed: the pull request is merged)`,
      `✓ commented F3 on ${url} (nothing pushed: the pull request is merged)`,
      `✓ commented F5 on ${url} (nothing pushed: the pull request is merged)`,
    ]);
  });

  it("prints the push, then one commented line per comment", () => {
    const out = renderFindingPost(
      post({
        url,
        pushed: { remote: "origin", branch: "phax/gate-retry--phase-02", sha: SHA },
        comments: [
          { finding: "F2", url: `${url}#issuecomment-1` },
          { finding: "F5", url: `${url}#issuecomment-2` },
        ],
      }),
    );
    expect(out.split("\n")).toEqual([
      "✓ pushed phax/gate-retry--phase-02 to origin",
      `✓ commented F2 on ${url}`,
      `✓ commented F5 on ${url}`,
    ]);
  });

  it("prints no pushed line when nothing was pushed", () => {
    const out = renderFindingPost(
      post({ url, pushed: null, comments: [{ finding: "F3", url: `${url}#issuecomment-1` }] }),
    );
    expect(out).toBe(`✓ commented F3 on ${url}`);
  });
});

describe("renderFindingDismiss and renderFindingDefer", () => {
  const operator = { kind: "operator", name: "Ada" };
  const base = {
    run: { namespace: "phax", shortName: "gate-retry", runId: "run-1", state: "review_open" },
    commit: null,
    recorded: [],
    pullRequest: { kind: "not-posted", reason: "publish-auto-off" },
    next: [],
  };
  const dismissed = (id: string) => ({
    id,
    history: [{ fate: "dismissed", verdict: { by: operator } }],
  });

  it("prints one recorded line per dismissed id, with the operator", () => {
    const out = renderFindingDismiss({
      ...base,
      findings: [dismissed("F2"), dismissed("F3")],
    } as unknown as FindingFixOutput);
    expect(out.split("\n")).toEqual([
      "✓ recorded F2 dismissed on phax/records/v1 (by Ada)",
      "✓ recorded F3 dismissed on phax/records/v1 (by Ada)",
    ]);
  });

  it("prints one recorded line per deferred id, with its pointer", () => {
    const out = renderFindingDefer({
      ...base,
      findings: [{ id: "F5", history: [{ fate: "deferred", to: "docs/next.md", by: operator }] }],
    } as unknown as FindingFixOutput);
    expect(out).toBe("✓ recorded F5 deferred → docs/next.md on phax/records/v1");
  });

  it("adds one commented line per comment, and no pushed line, when posted", () => {
    const comment = { finding: "F2", url: `${PR_URL}#issuecomment-1` };
    const pullRequest: FindingFixOutput["pullRequest"] = {
      kind: "posted",
      url: PR_URL,
      pushed: null,
      comments: [comment],
    };
    const dismissedOut = renderFindingDismiss({
      ...base,
      pullRequest,
      findings: [dismissed("F2")],
    } as unknown as FindingFixOutput);
    expect(dismissedOut.split("\n")).toEqual([
      "✓ recorded F2 dismissed on phax/records/v1 (by Ada)",
      `✓ commented F2 on ${PR_URL}`,
    ]);
    const deferredOut = renderFindingDefer({
      ...base,
      pullRequest,
      findings: [{ id: "F2", history: [{ fate: "deferred", to: "docs/next.md", by: operator }] }],
    } as unknown as FindingFixOutput);
    expect(deferredOut.split("\n")).toEqual([
      "✓ recorded F2 deferred → docs/next.md on phax/records/v1",
      `✓ commented F2 on ${PR_URL}`,
    ]);
  });
});

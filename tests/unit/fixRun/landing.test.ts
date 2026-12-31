// The pure decisions of a fix run's landing (src/domain/fixRun/landing.ts): whether its own code
// review holds it, where a landing goes on from its recorded status and the root's tip, and
// whether a tree needs the gate before it lands.
import { describe, expect, it } from "vitest";
import {
  type FixReview,
  landingHold,
  landingStart,
  needsGate,
} from "../../../src/domain/fixRun/landing.js";
import type { FixRecord, Landing } from "../../../src/schemas/status.js";

type LandingStart = ReturnType<typeof landingStart>;

const FROM = "a".repeat(40);
const TO = "b".repeat(40);
const ELSEWHERE = "c".repeat(40);
const COMMIT = "d".repeat(40);
const FINDINGS: FixRecord["findings"] = ["F2", "F5", "F7"];

describe("landingHold", () => {
  it.each<{ name: string; review: FixReview; hold: ReturnType<typeof landingHold> }>([
    { name: "no code review applied", review: { kind: "none" }, hold: null },
    {
      name: "a code review that failed, was refused or answered nothing",
      review: { kind: "failed" },
      hold: { cause: "review-failed" },
    },
    { name: "a review with no finding", review: { kind: "answered", findings: [] }, hold: null },
    {
      name: "a concern",
      review: { kind: "answered", findings: [{ id: "F1", severity: "concern" }] },
      hold: null,
    },
    {
      name: "an info",
      review: { kind: "answered", findings: [{ id: "F1", severity: "info" }] },
      hold: null,
    },
    {
      name: "a deviation",
      review: { kind: "answered", findings: [{ id: "F1", severity: "deviation" }] },
      hold: null,
    },
    {
      name: "one bug",
      review: { kind: "answered", findings: [{ id: "F1", severity: "bug" }] },
      hold: { cause: "bug", findings: ["F1"] },
    },
    {
      name: "two bugs among concerns, in review order",
      review: {
        kind: "answered",
        findings: [
          { id: "F1", severity: "concern" },
          { id: "F2", severity: "bug" },
          { id: "F3", severity: "info" },
          { id: "F4", severity: "bug" },
        ],
      },
      hold: { cause: "bug", findings: ["F2", "F4"] },
    },
  ])("$name", ({ review, hold }) => {
    expect(landingHold(review)).toEqual(hold);
  });
});

describe("landingStart", () => {
  const tips = { "at from": FROM, "at to": TO, elsewhere: ELSEWHERE } as const;
  type Tip = keyof typeof tips;
  const TIPS: ReadonlyArray<Tip> = ["at from", "at to", "elsewhere"];

  const restarts: ReadonlyArray<{ name: string; landing: Landing }> = [
    { name: "waiting", landing: { status: "waiting" } },
    { name: "held on a bug", landing: { status: "held", cause: "bug", findings: ["F1"] } },
    { name: "held on a failed review", landing: { status: "held", cause: "review-failed" } },
    {
      name: "stopped on a conflict",
      landing: { status: "stopped", reason: "conflict", tip: ELSEWHERE, paths: ["a.ts"] },
    },
    {
      name: "stopped on a red gate",
      landing: {
        status: "stopped",
        reason: "red-gate",
        tip: TO,
        log: "landing/gate-attempt-01.log",
      },
    },
    {
      name: "stopped on a dirty worktree",
      landing: { status: "stopped", reason: "dirty", paths: ["a.ts"] },
    },
    {
      name: "stopped on a merged pull request",
      landing: {
        status: "stopped",
        reason: "pull-request",
        url: "https://x/pull/1",
        state: "merged",
      },
    },
  ];

  const table: ReadonlyArray<{ name: string; landing: Landing; tip: Tip; start: LandingStart }> = [
    // Nothing moved yet: the landing starts again, whatever the tip.
    ...restarts.flatMap(({ name, landing }) =>
      TIPS.map((tip) => ({
        name,
        landing,
        tip,
        start: { step: "from-start" } as const,
      })),
    ),
    // Recorded before the fast-forward: the root's tip says whether it happened.
    {
      name: "landing",
      landing: { status: "landing", from: FROM, to: TO },
      tip: "at from",
      start: { step: "fast-forward", from: FROM, to: TO },
    },
    {
      name: "landing",
      landing: { status: "landing", from: FROM, to: TO },
      tip: "at to",
      start: { step: "record", from: FROM, to: TO },
    },
    {
      name: "landing",
      landing: { status: "landing", from: FROM, to: TO },
      tip: "elsewhere",
      start: { step: "moved" },
    },
    // Past the fast-forward and the fates: the tip no longer matters.
    ...TIPS.map((tip) => ({
      name: "recorded",
      landing: { status: "recorded", from: FROM, to: TO, commit: COMMIT } as const,
      tip,
      start: { step: "push", from: FROM, to: TO, commit: COMMIT } as const,
    })),
    ...TIPS.map((tip) => ({
      name: "publishing, one posted and one being posted",
      landing: {
        status: "publishing",
        from: FROM,
        to: TO,
        commit: COMMIT,
        pushed: true,
        posted: ["F2"],
        current: "F5",
      } as const,
      tip,
      start: {
        step: "publish",
        from: FROM,
        to: TO,
        commit: COMMIT,
        posted: ["F2"],
        post: ["F7"],
        notAgain: ["F5"],
      } as const,
    })),
    ...TIPS.map((tip) => ({
      name: "publishing, pushed and nothing being posted",
      landing: {
        status: "publishing",
        from: FROM,
        to: TO,
        commit: COMMIT,
        pushed: true,
        posted: [],
        current: null,
      } as const,
      tip,
      start: {
        step: "publish",
        from: FROM,
        to: TO,
        commit: COMMIT,
        posted: [],
        post: ["F2", "F5", "F7"],
        notAgain: [],
      } as const,
    })),
    ...TIPS.map((tip) => ({
      name: "publishing, not pushed",
      landing: {
        status: "publishing",
        from: FROM,
        to: TO,
        commit: COMMIT,
        pushed: false,
        posted: [],
        current: null,
      } as const,
      tip,
      start: { step: "push", from: FROM, to: TO, commit: COMMIT } as const,
    })),
    ...TIPS.map((tip) => ({
      name: "landed",
      landing: {
        status: "landed",
        from: FROM,
        to: TO,
        commit: COMMIT,
        posted: ["F2"],
        unposted: ["F5", "F7"],
      } as const,
      tip,
      start: { step: "landed", posted: ["F2"], unposted: ["F5", "F7"] } as const,
    })),
  ];

  it.each(table)("$name, the root's tip $tip → $start.step", ({ landing, tip, start }) => {
    expect(landingStart(landing, tips[tip], FINDINGS)).toEqual(start);
  });
});

describe("needsGate", () => {
  const TREE = "e".repeat(40);
  const OTHER = "f".repeat(40);

  it.each<{ name: string; gates: FixRecord["gates"]; needs: boolean }>([
    { name: "no gate yet", gates: [], needs: true },
    {
      name: "a green gate of the tree",
      gates: [{ tree: TREE, outcome: "green", log: null }],
      needs: false,
    },
    {
      name: "a red gate of the tree only",
      gates: [{ tree: TREE, outcome: "red", log: "landing/gate-attempt-01.log" }],
      needs: true,
    },
    {
      name: "a green gate of another tree",
      gates: [{ tree: OTHER, outcome: "green", log: null }],
      needs: true,
    },
    {
      name: "a red gate, then a green one of the tree",
      gates: [
        { tree: TREE, outcome: "red", log: "landing/gate-attempt-01.log" },
        { tree: TREE, outcome: "green", log: "landing/gate-attempt-02.log" },
      ],
      needs: false,
    },
  ])("$name → $needs", ({ gates, needs }) => {
    expect(needsGate(gates, TREE)).toBe(needs);
  });
});

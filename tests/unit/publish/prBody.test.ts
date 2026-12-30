import { describe, expect, it } from "vitest";
import {
  buildShortPrBody,
  PR_BODY_MAX_BYTES,
  type HandoffGap,
  type PhaseHandoffEntry,
  type ShortPrBodyInput,
} from "../../../src/domain/publish/prBody.js";
import { renderPrFooter } from "../../../src/domain/publish/prFooter.js";
import type { PhaseHandoff } from "../../../src/schemas/phaseHandoff.js";
import {
  gatherReviewNotes,
  renderReviewNotes,
  type ReviewNoteGroup,
} from "../../../src/domain/review/reviewNotes.js";
import type {
  AnyShapeComplianceReview,
  ComplianceReview,
} from "../../../src/schemas/complianceReview.js";
import type { PrFinding, PrFindings } from "../../../src/domain/publish/prFindings.js";
import { CODE_REVIEW_ESCAPES, CODE_REVIEW_LENSES } from "../../../src/schemas/codeReview.js";
import type { CodeReviewFindingEntry } from "../../../src/schemas/findingList.js";

// A handoff document with no deviation; its text is never in the PR body.
const emptyDocument: PhaseHandoff = {
  delivered: ["DELIVERED-TEXT"],
  decisions: [{ decision: "DECISION-TEXT", why: "DECISION-WHY-TEXT" }],
  locations: [{ path: "src/greet.ts", names: ["greet"] }],
  mustKnow: ["MUST-KNOW-TEXT"],
  deviations: [],
  deviationJustifications: [],
};

// Phase-02's document: five deviations justified in three entries, the first of
// whose reasons names no path, and docs/export.md left uncovered.
const phase02Document: PhaseHandoff = {
  ...emptyDocument,
  deviations: [
    { kind: "renamed", path: "src/app/csv.ts", from: "src/legacy/csv.ts" },
    { kind: "deleted", path: "src/legacy/format.ts" },
    { kind: "unplanned-created", path: "tests/fixtures/invoices/a.csv" },
    { kind: "unplanned-created", path: "tests/fixtures/invoices/b.csv" },
    { kind: "missing-edit", path: "docs/export.md" },
  ],
  deviationJustifications: [
    {
      paths: ["tests/fixtures/invoices/a.csv", "tests/fixtures/invoices/b.csv"],
      why: "fixtures the plan named by folder",
    },
    { paths: ["src/app/csv.ts"], why: "moved from src/legacy/ so the export owns it" },
    { paths: ["src/legacy/format.ts"], why: "format.ts deleted with git rm" },
  ],
};

const exportGap: HandoffGap = {
  kind: "uncovered",
  path: "docs/export.md",
  deviation: "missing-edit",
  message: "covered by no justification",
};

const handoffs: ReadonlyArray<PhaseHandoffEntry> = [
  { phaseId: "phase-01", handoff: { kind: "legacy", deviations: 3 } },
  {
    phaseId: "phase-02",
    handoff: { kind: "structured", document: phase02Document, gaps: [exportGap] },
  },
  { phaseId: "phase-03", handoff: { kind: "structured", document: emptyDocument, gaps: [] } },
];

const generatedPath = (i: number): string =>
  `src/generated/module-${String(i).padStart(4, "0")}/index.ts`;

// Phase-02 with `count` uncovered paths and nothing else to justify.
function manyGaps(count: number): ReadonlyArray<PhaseHandoffEntry> {
  const gaps = Array.from({ length: count }, (_, i): HandoffGap => ({
    kind: "uncovered",
    path: generatedPath(i),
    deviation: "unplanned-created",
    message: "covered by no justification",
  }));
  const deviations = gaps.map((g) => ({ kind: "unplanned-created" as const, path: g.path }));
  return [
    {
      phaseId: "phase-02",
      handoff: { kind: "structured", document: { ...emptyDocument, deviations }, gaps },
    },
  ];
}

// The fields every shape carries: a 0.17.0 or pre-schema review has no ledger.
const review: AnyShapeComplianceReview = {
  verdict: "conformant-with-deviations",
  summary: "COMPLIANCE-SUMMARY-TEXT",
  perPhase: [
    { phaseId: "phase-01", verdict: "conformant", findings: [] },
    {
      phaseId: "phase-02",
      verdict: "conformant-with-deviations",
      findings: [{ dimension: "files", severity: "deviation", message: "FINDING-MESSAGE-TEXT" }],
    },
    { phaseId: "phase-03", verdict: "conformant", findings: [] },
  ],
  attentionPoints: [
    "Check that `greet --color` falls back to plain text when NO_COLOR is set.",
    "The greeting width is hard-coded to 80 columns.",
  ],
  pointers: ["POINTER-TEXT"],
};

const noteGroups = gatherReviewNotes([
  {
    phaseId: "phase-01",
    notes: [{ owner: "docs team", note: "The greet help text names a flag that was renamed." }],
  },
  {
    phaseId: "phase-02",
    notes: [
      { owner: "docs team", note: "The greet help text names a flag that was renamed." },
      { owner: "design", note: "Pick the accent color for the greeting." },
    ],
  },
]);

const base: ShortPrBodyInput = {
  qualifiedName: "acme.greet-cli",
  shortName: "greet-cli",
  sourceSpecOutcome: "`docs/specs/2610091100-greet-cli.md` — completed on this branch (abc1234)\n",
  gateProfileId: "standard",
  phases: [
    { phaseId: "phase-01", title: "The greet command", status: "passed", stop: null },
    { phaseId: "phase-02", title: "Colored output", status: "passed", stop: null },
    { phaseId: "phase-03", title: "Plain renderer tests", status: "passed", stop: null },
  ],
  verifiedSurfaces: ["local", "structural"],
  compliance: { kind: "reviewed", review },
  codeReviewed: false,
  findings: { kind: "read", records: "read", findings: [] },
  phaseHandoffs: handoffs,
  reviewNoteGroups: noteGroups,
  runFolder: { path: "/home/dev/.phax/runs/acme.greet-cli", homeDir: "/home/dev" },
  records: "not-configured",
  footer: {
    version: "9.8.7",
    plan: { kind: "path", path: "docs/plans/2610101200-greet-cli-plan.md" },
    spec: { kind: "none" },
    agents: [{ provider: "claude", model: "claude-made-up-1", effort: "medium", phases: 3 }],
    qualifiedName: "acme.greet-cli",
  },
};

const FOOTER = renderPrFooter(base.footer);

function lineOf(text: string, id: string): string {
  return text.split("\n").find((l) => l.startsWith(`- \`${id}\``)) ?? "";
}

function build(overrides: Partial<ShortPrBodyInput> = {}): string {
  const result = buildShortPrBody({ ...base, ...overrides });
  expect(result.shortened).toBe(false);
  return result.body;
}

function section(body: string, heading: string): string {
  const start = body.indexOf(`${heading}\n`);
  expect(start).toBeGreaterThanOrEqual(0);
  const next = body.indexOf("\n## ", start + heading.length);
  return body.slice(start, next === -1 ? undefined : next);
}

describe("buildShortPrBody — shape", () => {
  it("orders summary, phases, needs-your-review, review notes and full detail", () => {
    const body = build();
    const phases = body.indexOf("## Phases");
    const needs = body.indexOf("## Needs your review");
    const notes = body.indexOf("## Review notes");
    const full = body.indexOf("## Full detail");
    expect(body.startsWith("**Run** ")).toBe(true);
    expect(0).toBeLessThan(phases);
    expect(phases).toBeLessThan(needs);
    expect(needs).toBeLessThan(notes);
    expect(notes).toBeLessThan(full);
  });

  it("holds none of the review handoff's detail", () => {
    const body = build();
    expect(body.split("\n").some((line) => line.startsWith("# "))).toBe(false);
    for (const absent of [
      "## Phase details",
      "File reconciliation",
      "## Plan compliance review",
      "Global File Reconciliation",
      "DELIVERED-TEXT",
      "DECISION-TEXT",
      "DECISION-WHY-TEXT",
      "MUST-KNOW-TEXT",
      "src/greet.ts",
      "COMPLIANCE-SUMMARY-TEXT",
      "FINDING-MESSAGE-TEXT",
      "POINTER-TEXT",
      "shortened",
    ]) {
      expect(body).not.toContain(absent);
    }
  });

  it("writes the summary one fact per line with hard breaks", () => {
    const body = build();
    const summary = body.slice(0, body.indexOf("\n\n## Phases"));
    expect(summary).toBe(
      [
        "**Run** `acme.greet-cli` · **Plan** `docs/plans/2610101200-greet-cli-plan.md` · **Gate profile** `standard`\\",
        "**Spec** `docs/specs/2610091100-greet-cli.md` — completed on this branch (abc1234)\\",
        "**Phases** 3/3 passed · **Verified surfaces** local, structural\\",
        "**Compliance** conformant-with-deviations",
      ].join("\n"),
    );
  });

  it("writes loose plan, no spec line, no gate profile and no surface when absent", () => {
    const body = build({
      footer: { ...base.footer, plan: { kind: "unrecorded" } },
      sourceSpecOutcome: undefined,
      gateProfileId: undefined,
      verifiedSurfaces: [],
    });
    expect(body).toContain("**Plan** loose plan · **Gate profile** (none)");
    expect(body).not.toContain("**Spec**");
    expect(body).toContain("**Verified surfaces** none");
  });

  // ac-pr-body, ac-path-in-text-only
  it("writes one line per phase with the counts its handoff document gives", () => {
    const phases = section(build(), "## Phases");
    expect(phases).toContain(
      "- `phase-01` The greet command — conformant · 3 deviations, not checked",
    );
    expect(phases).toContain(
      "- `phase-02` Colored output — conformant-with-deviations · 5 deviations, 3 justifications, 1 gap",
    );
    expect(phases).toContain("- `phase-03` Plain renderer tests — conformant · no deviation");
  });

  it("writes singular counts, and counts a gap even with no deviation", () => {
    const unknownGap: HandoffGap = {
      kind: "unknown",
      path: "src/old.ts",
      deviation: null,
      message: "not a deviation of this phase",
    };
    const phases = section(
      build({
        phaseHandoffs: [
          { phaseId: "phase-01", handoff: { kind: "legacy", deviations: 1 } },
          {
            phaseId: "phase-02",
            handoff: {
              kind: "structured",
              document: {
                ...emptyDocument,
                deviations: [{ kind: "deleted", path: "src/a.ts" }],
                deviationJustifications: [{ paths: ["src/a.ts"], why: "gone" }],
              },
              gaps: [],
            },
          },
          {
            phaseId: "phase-03",
            handoff: {
              kind: "structured",
              document: {
                ...emptyDocument,
                deviationJustifications: [{ paths: ["src/old.ts"], why: "renamed" }],
              },
              gaps: [unknownGap],
            },
          },
        ],
      }),
      "## Phases",
    );
    expect(phases).toContain("— conformant · 1 deviation, not checked");
    expect(phases).toContain("— conformant-with-deviations · 1 deviation, 1 justification, 0 gaps");
    expect(phases).toContain("— conformant · 0 deviations, 1 justification, 1 gap");
  });

  it("writes no count for a phase without a handoff phax reads, and no deviation for a legacy one without", () => {
    const body = build({
      phaseHandoffs: [
        { phaseId: "phase-01", handoff: { kind: "none" } },
        { phaseId: "phase-02", handoff: { kind: "legacy", deviations: 0 } },
      ],
    });
    expect(lineOf(body, "phase-01")).toBe("- `phase-01` The greet command — conformant");
    expect(lineOf(body, "phase-02")).toBe(
      "- `phase-02` Colored output — conformant-with-deviations · no deviation",
    );
    expect(lineOf(body, "phase-03")).toBe("- `phase-03` Plain renderer tests — conformant");
    expect(section(body, "## Needs your review")).toContain("### Justified deviations\n\nNone.");
  });

  it("suffixes a stopped phase's line and leaves the others as they are", () => {
    const ada = { name: "Ada Example", email: "ada@example.com" };
    const summary = {
      corrections: ["a", "b"],
      guards: ["g1", "g2"],
      noGuard: [],
      correctedSection: "",
      guardsSection: "",
    };
    const plain = build();
    const body = build({
      phases: [
        base.phases[0]!,
        {
          ...base.phases[1]!,
          stop: {
            phaseId: "phase-02",
            cause: "held",
            outcome: "corrected",
            closedBy: ada,
            summary,
          },
        },
        {
          ...base.phases[2]!,
          stop: {
            phaseId: "phase-03",
            cause: "held",
            outcome: "unchanged",
            closedBy: ada,
            summary,
          },
        },
      ],
    });
    expect(lineOf(body, "phase-01")).toBe(lineOf(plain, "phase-01"));
    expect(lineOf(body, "phase-02")).toBe(
      `${lineOf(plain, "phase-02")} · held, corrected by Ada Example (2 guards)`,
    );
    expect(lineOf(body, "phase-03")).toBe(
      `${lineOf(plain, "phase-03")} · held, reviewed without change by Ada Example`,
    );
  });

  it("writes a skipped phase without verdict or counts, and does not count it passed", () => {
    const body = build({
      phases: [
        base.phases[0]!,
        base.phases[1]!,
        { phaseId: "phase-03", title: "Plain renderer tests", status: "skipped", stop: null },
      ],
    });
    expect(body).toContain("- `phase-03` Plain renderer tests — skipped\n");
    expect(body).toContain("**Phases** 2/3 passed");
  });

  // ac-pr-body
  it("lists each exact gap, then each justification, then the legacy phase as not checked", () => {
    const needs = section(build(), "## Needs your review");
    expect(needs).toContain(
      [
        "### Handoff gaps",
        "",
        "- `docs/export.md` — missing-edit in phase-02: covered by no justification",
        "",
        "### Justified deviations",
        "",
        "- phase-02 · 2 paths — fixtures the plan named by folder",
        "- phase-02 · 1 path — moved from src/legacy/ so the export owns it",
        "- phase-02 · 1 path — format.ts deleted with git rm",
        "- phase-01 · 3 paths — not checked: handoff written before phax 0.47.0",
      ].join("\n"),
    );
    // Nothing else names phase-02, and no deviation is listed from a text match.
    expect(needs.split("\n").filter((l) => l.includes("phase-02"))).toHaveLength(4);
    expect(needs).not.toMatch(/unexplained/i);
    expect(needs).not.toContain("tests/fixtures/invoices");
  });

  it("reports a phase whose phase-handoff.json does not read as unreadable, never as legacy", () => {
    const body = build({
      phaseHandoffs: [{ phaseId: "phase-01", handoff: { kind: "unreadable" } }],
    });
    expect(section(body, "## Phases")).toContain(
      "- `phase-01` The greet command — conformant · handoff unreadable",
    );
    const needs = section(body, "## Needs your review");
    expect(needs).toContain(
      "### Handoff gaps\n\n- phase-01 · `phase-handoff.json` does not read: its deviations were not checked",
    );
    expect(body).not.toContain("handoff written before phax");
    expect(body).not.toContain("not checked: handoff");
  });

  it("names an unknown path's kind and keeps a gap on one line", () => {
    const needs = section(
      build({
        phaseHandoffs: [
          {
            phaseId: "phase-02",
            handoff: {
              kind: "structured",
              document: emptyDocument,
              gaps: [
                {
                  kind: "unknown",
                  path: "src/legacy/csv.ts",
                  deviation: null,
                  message:
                    "not a deviation of this phase:\nold path of the rename to src/app/csv.ts",
                },
              ],
            },
          },
        ],
      }),
      "## Needs your review",
    );
    expect(needs).toContain(
      "- `src/legacy/csv.ts` — unknown in phase-02: not a deviation of this phase: old path of the rename to src/app/csv.ts\n",
    );
  });

  it("keeps a justification on one line and renders an @-token as code", () => {
    const needs = section(
      build({
        phaseHandoffs: [
          {
            phaseId: "phase-02",
            handoff: {
              kind: "structured",
              document: {
                ...emptyDocument,
                deviations: [{ kind: "unplanned-edited", path: "package.json" }],
                deviationJustifications: [
                  { paths: ["package.json"], why: "bumps @effect/platform\n\n## for the fix" },
                ],
              },
              gaps: [],
            },
          },
        ],
      }),
      "## Needs your review",
    );
    expect(needs).toContain("- phase-02 · 1 path — bumps `@effect/platform` ## for the fix");
  });

  it("writes None. when no handoff leaves a gap or a justification", () => {
    const needs = section(build({ phaseHandoffs: [] }), "## Needs your review");
    expect(needs).toContain("### Handoff gaps\n\nNone.\n\n### Justified deviations\n\nNone.");
  });

  it("lists the attention points verbatim, before the gaps", () => {
    const needs = section(build(), "## Needs your review");
    expect(needs).toContain(
      "### Compliance attention points\n\n" +
        "- Check that `greet --color` falls back to plain text when NO_COLOR is set.\n" +
        "- The greeting width is hard-coded to 80 columns.",
    );
    expect(needs.indexOf("### Compliance attention points")).toBeLessThan(
      needs.indexOf("### Handoff gaps"),
    );
  });

  it("keeps each attention point on its own line", () => {
    const needs = section(
      build({
        compliance: {
          kind: "reviewed",
          review: {
            ...review,
            attentionPoints: ["Check the fallback\n\n## when NO_COLOR is set."],
          },
        },
      }),
      "## Needs your review",
    );
    expect(needs).toContain(
      "### Compliance attention points\n\n- Check the fallback ## when NO_COLOR is set.",
    );
  });

  it("renders an @-token in an attention point as code", () => {
    const needs = section(
      build({
        compliance: {
          kind: "reviewed",
          review: { ...review, attentionPoints: ["Phase 02 bumps @effect/platform."] },
        },
      }),
      "## Needs your review",
    );
    expect(needs).toContain("- Phase 02 bumps `@effect/platform`.");
  });

  it("writes None. when the review has no attention point", () => {
    const needs = section(
      build({ compliance: { kind: "reviewed", review: { ...review, attentionPoints: [] } } }),
      "## Needs your review",
    );
    expect(needs).toContain("### Compliance attention points\n\nNone.");
  });

  it("shows a 0.32.0 review's verdict and attention points as it does an older one's", () => {
    const current: ComplianceReview = {
      ...review,
      unplannedChanges: [{ phaseId: "phase-02", path: "README.md", note: "Not in the plan" }],
      unmetPromises: [{ phaseId: "phase-01", promise: "A unit test", note: "None found" }],
    };
    expect(build({ compliance: { kind: "reviewed", review: current } })).toBe(
      build({ compliance: { kind: "reviewed", review } }),
    );
  });

  it("writes not reviewed everywhere and no attention points without a review", () => {
    const body = build({ compliance: { kind: "not-reviewed" } });
    expect(body).toContain("**Compliance** not reviewed");
    expect(body).toContain(
      "- `phase-01` The greet command — not reviewed · 3 deviations, not checked",
    );
    expect(body).toContain("- `phase-02` Colored output — not reviewed · 5 deviations");
    expect(body).not.toContain("### Compliance attention points");
  });

  it("writes not reviewed for a phase the review does not name", () => {
    const body = build({
      compliance: { kind: "reviewed", review: { ...review, perPhase: [] } },
    });
    expect(body).toContain("- `phase-03` Plain renderer tests — not reviewed · no deviation");
  });

  it("renders the review notes exactly as the review handoff does", () => {
    const notes = section(build(), "## Review notes");
    expect(notes.trimEnd()).toBe(renderReviewNotes(noteGroups));
    expect(notes.match(/names a flag that was renamed/g)).toHaveLength(1);
    expect(notes).toContain("(phase-01, phase-02)");
  });

  it("has no review notes section without notes", () => {
    expect(build({ reviewNoteGroups: [] })).not.toContain("## Review notes");
  });

  it("points to the review handoff in the run folder, home written as ~", () => {
    const body = build();
    expect(body).toContain("`~/.phax/runs/acme.greet-cli/review-handoff.md`");
    expect(body).toContain("`phax review-handoff greet-cli`");
    expect(body).not.toContain("/home/dev");
    expect(section(body, "## Full detail")).not.toMatch(/branch/i);
    expect(build({ sourceSpecOutcome: undefined })).not.toMatch(/branch/i);
  });

  it("keeps a run folder outside the home directory as it is", () => {
    const body = build({
      runFolder: { path: "/srv/phax/runs/acme.greet-cli", homeDir: "/home/dev" },
    });
    expect(body).toContain("`/srv/phax/runs/acme.greet-cli/review-handoff.md`");
  });

  it("does not rewrite a sibling of the home directory", () => {
    const body = build({
      runFolder: { path: "/home/developer/runs/acme.greet-cli", homeDir: "/home/dev" },
    });
    expect(body).toContain("`/home/developer/runs/acme.greet-cli/review-handoff.md`");
  });

  it("names phax records explain only when records are configured", () => {
    expect(build()).not.toContain("phax records explain");
    const body = build({ records: "configured" });
    expect(section(body, "## Full detail")).toContain("`phax records explain <commit>`");
  });
});

const SHORTENED_NOTE =
  "\n\n---\n\n*This description was shortened to fit GitHub's limit. " +
  "The review handoff named under Full detail lists every entry.*";

function manyNotes(count: number): ReadonlyArray<ReviewNoteGroup> {
  return gatherReviewNotes([
    {
      phaseId: "phase-01",
      notes: Array.from({ length: count }, (_, i) => ({
        owner: i % 2 === 0 ? "docs team" : "design",
        note: `Review the generated greeting variant number ${i} for tone and length.`,
      })),
    },
  ]);
}

describe("buildShortPrBody — size cap", () => {
  it("cuts handoff gaps first and keeps attention points and notes whole", () => {
    const attentionPoints = Array.from(
      { length: 30 },
      (_, i) => `Attention point ${i}: check the greeting edge case.`,
    );
    const groups = gatherReviewNotes([
      {
        phaseId: "phase-01",
        notes: Array.from({ length: 5 }, (_, i) => ({ owner: "docs team", note: `Note ${i}.` })),
      },
    ]);
    const started = performance.now();
    const { body, shortened } = buildShortPrBody({
      ...base,
      compliance: { kind: "reviewed", review: { ...review, attentionPoints } },
      phaseHandoffs: manyGaps(2000),
      reviewNoteGroups: groups,
    });
    expect(performance.now() - started).toBeLessThan(2000);

    expect(shortened).toBe(true);
    expect(Buffer.byteLength(body, "utf8")).toBeLessThanOrEqual(PR_BODY_MAX_BYTES);
    expect(body.endsWith(`${SHORTENED_NOTE}\n\n${FOOTER}`)).toBe(true);

    const kept = body.match(/- `src\/generated\/module-\d{4}\/index\.ts`/g) ?? [];
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(2000);
    expect(body).toContain(`- …and ${2000 - kept.length} more handoff gaps`);
    // Keeping one more gap would not fit.
    expect(Buffer.byteLength(body, "utf8")).toBeGreaterThan(PR_BODY_MAX_BYTES - 200);

    for (const point of attentionPoints) expect(body).toContain(`- ${point}`);
    expect(body).not.toContain("more attention point");
    expect(section(body, "## Review notes").trimEnd()).toBe(renderReviewNotes(groups));
    expect(body).not.toContain("more review note");
    expect(body).toContain("## Full detail");
  });

  it("cuts justified deviations once every gap is cut, before the attention points", () => {
    const justified: PhaseHandoffEntry = {
      phaseId: "phase-03",
      handoff: {
        kind: "structured",
        document: {
          ...emptyDocument,
          deviationJustifications: Array.from({ length: 50 }, (_, i) => ({
            paths: [`docs/page-${i}.md`],
            why: `Justification ${i}: ${"y".repeat(80)}`,
          })),
        },
        gaps: [],
      },
    };
    const input: ShortPrBodyInput = { ...base, phaseHandoffs: [...manyGaps(10), justified] };
    const full = Buffer.byteLength(buildShortPrBody(input).body, "utf8");

    // One byte over: only gaps are cut.
    const nearly = buildShortPrBody({ ...input, maxBytes: full - 1 }).body;
    expect(nearly).toMatch(/- …and \d+ more handoff gaps?\n/);
    expect(nearly).not.toContain("more justification");

    // Past every gap: the justifications are cut, the attention points kept.
    const { body, shortened } = buildShortPrBody({ ...input, maxBytes: full - 2000 });
    expect(shortened).toBe(true);
    expect(body).toContain("### Handoff gaps\n\n- …and 10 more handoff gaps");
    expect(body).toContain("- phase-03 · 1 path — Justification 0:");
    expect(body).toMatch(/- …and \d+ more justifications/);
    expect(body).not.toContain("more attention point");
  });

  it("cuts attention points once every gap and justification is cut", () => {
    const attentionPoints = Array.from(
      { length: 50 },
      (_, i) => `Attention point ${i}: ${"x".repeat(80)}`,
    );
    const { body, shortened } = buildShortPrBody({
      ...base,
      compliance: { kind: "reviewed", review: { ...review, attentionPoints } },
      phaseHandoffs: manyGaps(10),
      maxBytes: 4000,
    });
    expect(shortened).toBe(true);
    expect(Buffer.byteLength(body, "utf8")).toBeLessThanOrEqual(4000);
    expect(body).toContain("### Handoff gaps\n\n- …and 10 more handoff gaps");
    expect(body).not.toContain("src/generated/");
    expect(body).toContain("- Attention point 0:");
    expect(body).toMatch(/- …and \d+ more attention points/);
    expect(section(body, "## Review notes").trimEnd()).toBe(renderReviewNotes(noteGroups));
  });

  it("cuts review notes last, keeping the heading, the intro and the first notes", () => {
    const groups = manyNotes(2000);
    const { body, shortened } = buildShortPrBody({
      ...base,
      phaseHandoffs: manyGaps(10),
      reviewNoteGroups: groups,
    });
    expect(shortened).toBe(true);
    expect(Buffer.byteLength(body, "utf8")).toBeLessThanOrEqual(PR_BODY_MAX_BYTES);

    const needs = section(body, "## Needs your review");
    expect(needs).toContain("### Handoff gaps\n\n- …and 10 more handoff gaps");
    expect(needs).toContain("### Compliance attention points\n\n- …and 2 more attention points");
    expect(needs).not.toContain("src/generated/");
    expect(needs).not.toContain("NO_COLOR");

    const notes = section(body, "## Review notes");
    expect(notes).toContain(
      "## Review notes\n\nNotes the gate steps left for a person. None was sent to the agent.",
    );
    expect(notes).toContain("- Review the generated greeting variant number 0 for tone");
    expect(notes).toMatch(/- …and \d+ more review notes\n*$/);
    expect(body.indexOf("## Review notes")).toBeLessThan(body.indexOf("## Full detail"));
    expect(body.endsWith(`${SHORTENED_NOTE}\n\n${FOOTER}`)).toBe(true);
  });

  it("keeps the notes heading and intro when every note is cut", () => {
    const input: ShortPrBodyInput = {
      ...base,
      compliance: { kind: "not-reviewed" },
      phaseHandoffs: [],
      reviewNoteGroups: manyNotes(4),
    };
    const fullyCut = buildShortPrBody({ ...input, maxBytes: 1 }).body;
    const { body } = buildShortPrBody({
      ...input,
      maxBytes: Buffer.byteLength(fullyCut, "utf8") + 20,
    });
    expect(section(body, "## Review notes")).toContain(
      "Notes the gate steps left for a person. None was sent to the agent.\n\n- …and 4 more review notes",
    );
    expect(body).not.toContain("### docs team");
  });

  it("returns the fully cut body when the never-cut sections alone exceed the cap", () => {
    const { body, shortened } = buildShortPrBody({ ...base, maxBytes: 100 });
    expect(shortened).toBe(true);
    expect(body).toContain("- …and 1 more handoff gap\n");
    expect(body).toContain("- …and 4 more justifications");
    expect(body).toContain("- …and 2 more attention points");
    expect(body).toContain("- …and 2 more review notes");
    expect(body).toContain("## Phases");
    expect(body).toContain("## Full detail");
    expect(body.endsWith(`${SHORTENED_NOTE}\n\n${FOOTER}`)).toBe(true);
  });

  it("writes the singular count line for one cut entry", () => {
    const longGap: HandoffGap = { ...exportGap, path: `src/${"long/".repeat(60)}last.ts` };
    const input: ShortPrBodyInput = {
      ...base,
      phaseHandoffs: [
        {
          phaseId: "phase-02",
          handoff: { kind: "structured", document: emptyDocument, gaps: [longGap] },
        },
      ],
    };
    const full = buildShortPrBody(input).body;
    const { body } = buildShortPrBody({
      ...input,
      maxBytes: Buffer.byteLength(full, "utf8") - 1,
    });
    expect(body).toContain("### Handoff gaps\n\n- …and 1 more handoff gap\n");
  });
});

type Fate = "open" | "fixed" | "dismissed" | "deferred";

function finding(n: number, fate: Fate, over: Partial<CodeReviewFindingEntry> = {}): PrFinding {
  const history: PrFinding["history"] =
    fate === "deferred"
      ? [
          {
            fate: "deferred",
            to: "docs/briefs/later.md",
            why: "later",
            by: { kind: "operator", name: "Remy" },
            at: "2026-01-01T00:00:00.000Z",
          },
        ]
      : [];
  return {
    id: `F${n}`,
    source: "code-review",
    severity: "concern",
    file: "src/greet.ts",
    line: n,
    message: "The greeting ignores NO_COLOR.",
    lens: CODE_REVIEW_LENSES[0],
    escape: CODE_REVIEW_ESCAPES[0],
    criterion: null,
    suggestion: "Honour NO_COLOR.",
    fate,
    history,
    landed: null,
    ...over,
  };
}

function read(...findings: PrFinding[]): PrFindings {
  return { kind: "read", records: "read", findings };
}

describe("buildShortPrBody — review findings", () => {
  it("puts the section right after Needs your review and before the review notes", () => {
    const body = build({
      findings: read(
        finding(1, "open", { severity: "bug", file: "src/a.ts", line: 3, message: "First." }),
        finding(2, "deferred"),
        finding(3, "fixed"),
        finding(4, "dismissed"),
      ),
    });
    const findings = section(body, "## Review findings").trimEnd();
    expect(findings).toBe(
      [
        "## Review findings",
        "",
        "Open (1)",
        "- F1 bug — `src/a.ts:3` — First.",
        "",
        "Deferred (1)",
        "- F2 concern — `src/greet.ts:2` — The greeting ignores NO_COLOR. → `docs/briefs/later.md`",
        "",
        "Fixed: 1 · Dismissed: 1",
      ].join("\n"),
    );
    expect(body.indexOf("## Needs your review")).toBeLessThan(body.indexOf("## Review findings"));
    expect(body.indexOf("## Review findings")).toBeLessThan(body.indexOf("## Review notes"));
    expect(body).not.toContain("### Code review findings");
  });

  it("says no findings for a run without one", () => {
    expect(section(build({ findings: read() }), "## Review findings").trimEnd()).toBe(
      "## Review findings\n\nNo findings.",
    );
  });

  it("says why the findings could not be read", () => {
    const body = build({ findings: { kind: "unreadable", reason: "no such run" } });
    expect(body).toContain("The findings could not be read (no such run)");
  });

  it("keeps a finding on one line with an intact code span", () => {
    const body = build({
      findings: read(
        finding(1, "open", { file: "src/we`ird.ts", message: "One\n\n## fake heading" }),
        finding(2, "open", { file: "a\nb.ts" }),
      ),
    });
    expect(body).toContain("- F1 concern — `` src/we`ird.ts:1 `` — One ## fake heading");
    expect(body).toContain("- F2 concern — `a b.ts:2` —");
  });

  it("renders an @-token as code so it mentions nobody, outside code spans and emails", () => {
    const body = build({
      findings: read(
        finding(1, "open", {
          message: "Pin @effect/platform; ask @alice, not `@bob`; mail ops@example.com.",
        }),
      ),
    });
    expect(body).toContain(
      "— Pin `@effect/platform`; ask `@alice`, not `@bob`; mail ops@example.com.",
    );
  });

  it("cuts deferred findings before open ones, after the attention points", () => {
    const long = (n: number, fate: Fate) =>
      finding(n, fate, { message: `Finding number ${n}: ${"x".repeat(60)}` });
    const findings = [
      ...Array.from({ length: 100 }, (_, i) => long(i + 1, "open")),
      ...Array.from({ length: 100 }, (_, i) => long(i + 101, "deferred")),
      long(201, "fixed"),
    ];
    const input: ShortPrBodyInput = {
      ...base,
      findings: read(...findings),
      phaseHandoffs: manyGaps(10),
      maxBytes: 12000,
    };
    const { body, shortened } = buildShortPrBody(input);
    expect(shortened).toBe(true);
    expect(Buffer.byteLength(body, "utf8")).toBeLessThanOrEqual(12000);
    const needs = section(body, "## Needs your review");
    expect(needs).toContain("### Handoff gaps\n\n- …and 10 more handoff gaps");
    expect(needs).toContain("### Compliance attention points\n\n- …and 2 more attention points");
    const found = section(body, "## Review findings");
    expect(found).toContain("Open (100)\n- F1 concern");
    expect(found).toContain("Deferred (100)\n- …and 100 more deferred findings");
    expect(found).toContain("Fixed: 1 · Dismissed: 0");
    expect(section(body, "## Review notes").trimEnd()).toBe(renderReviewNotes(noteGroups));
  });

  it("cuts open findings once the deferred ones are gone, keeping the count line", () => {
    const { body } = buildShortPrBody({
      ...base,
      findings: read(finding(1, "open"), finding(2, "open"), finding(3, "deferred")),
      phaseHandoffs: manyGaps(10),
      reviewNoteGroups: manyNotes(2000),
    });
    const found = section(body, "## Review findings");
    expect(found).toContain("Open (2)\n- …and 2 more open findings");
    expect(found).toContain("Deferred (1)\n- …and 1 more deferred finding");
    expect(found).toContain("Fixed: 0 · Dismissed: 0");
    expect(body).toContain("- …and 2 more attention points");
    expect(body).toMatch(/- …and \d+ more review notes/);
  });

  it("writes the singular noun for one cut open finding", () => {
    const input: ShortPrBodyInput = {
      ...base,
      compliance: { kind: "reviewed", review: { ...review, attentionPoints: [] } },
      phaseHandoffs: [],
      findings: read(finding(1, "open", { message: "y".repeat(3000) })),
    };
    const full = buildShortPrBody(input).body;
    const { body } = buildShortPrBody({
      ...input,
      maxBytes: Buffer.byteLength(full, "utf8") - 1,
    });
    expect(body).toContain("- …and 1 more open finding\n");
  });
});

describe("buildShortPrBody — footer", () => {
  it("ends the body with the footer, after Full detail", () => {
    const body = build();
    expect(body.endsWith(`\n\n${FOOTER}`)).toBe(true);
    expect(body.indexOf("## Full detail")).toBeLessThan(body.indexOf(FOOTER));
  });

  it("keeps the footer whole after the shortened note, at every cut stage", () => {
    for (const maxBytes of [100, 4000, PR_BODY_MAX_BYTES]) {
      const { body, shortened } = buildShortPrBody({
        ...base,
        phaseHandoffs: manyGaps(2000),
        maxBytes,
      });
      expect(shortened).toBe(true);
      expect(body.endsWith(`${SHORTENED_NOTE}\n\n${FOOTER}`)).toBe(true);
    }
  });

  it("shortens a body pushed over the cap only by the footer", () => {
    const withoutFooter = buildShortPrBody(base).body.slice(0, -`\n\n${FOOTER}`.length);
    const { body, shortened } = buildShortPrBody({
      ...base,
      maxBytes: Buffer.byteLength(withoutFooter, "utf8") + 1,
    });
    expect(shortened).toBe(true);
    expect(body.endsWith(FOOTER)).toBe(true);
  });

  it("names the plan in the summary as the footer does", () => {
    const plan = {
      kind: "permalink",
      path: "docs/plans/archive/2610101200-greet-cli-plan.md",
      url: "https://github.com/example/repo/blob/abc/docs/plans/archive/2610101200-greet-cli-plan.md",
    } as const;
    const body = build({ footer: { ...base.footer, plan } });
    const link = `[\`${plan.path}\`](${plan.url})`;
    expect(body.split("\n")[0]).toContain(`**Plan** ${link} · **Gate profile**`);
    expect(body).toContain(`\n**Plan** ${link}\\\n`);
  });
});

describe("buildShortPrBody — reviews the finish left out", () => {
  const CODE_NOTE =
    "> Not reviewed: code review (finish `light` turned it off). Run `phax review-code greet-cli --headless` to review it.";
  const COMPLIANCE_NOTE =
    "> Not reviewed: compliance review (finish `light` turned it off). Run `phax review-compliance greet-cli` to review it.";
  const notReviewed = { kind: "not-reviewed" } as const;
  const reviewed = { kind: "reviewed", review } as const;

  it.each([
    {
      name: "both reviews left out and neither shown",
      finish: { id: "light", leftOut: ["compliance-review", "code-review"] as const },
      compliance: notReviewed,
      findings: read(),
      notes: [COMPLIANCE_NOTE, CODE_NOTE],
    },
    {
      name: "the code review left out, the compliance review run",
      finish: { id: "light", leftOut: ["code-review"] as const },
      compliance: reviewed,
      findings: read(),
      notes: [CODE_NOTE],
    },
    {
      name: "the compliance review left out but run by hand since",
      finish: { id: "light", leftOut: ["compliance-review"] as const },
      compliance: reviewed,
      findings: read(),
      notes: [],
    },
    {
      name: "the code review left out but run by hand since, with a finding",
      finish: { id: "light", leftOut: ["code-review"] as const },
      compliance: notReviewed,
      codeReviewed: true,
      findings: read(finding(1, "open")),
      notes: [],
    },
    {
      name: "the code review left out but run by hand since, finding nothing",
      finish: { id: "light", leftOut: ["code-review"] as const },
      compliance: notReviewed,
      codeReviewed: true,
      findings: read(),
      notes: [],
    },
    {
      name: "the code review left out but run by hand since, its findings unreadable",
      finish: { id: "light", leftOut: ["code-review"] as const },
      compliance: notReviewed,
      codeReviewed: true,
      findings: { kind: "unreadable", reason: "no records" } as const,
      notes: [],
    },
    {
      name: "only the publication left out",
      finish: { id: "light", leftOut: ["pull-request"] as const },
      compliance: notReviewed,
      findings: read(),
      notes: [],
    },
    {
      name: "no finish",
      finish: { id: null, leftOut: [] as const },
      compliance: notReviewed,
      findings: read(),
      notes: [],
    },
  ])("$name", ({ finish, compliance, codeReviewed = false, findings, notes }) => {
    const body = build({ finish, compliance, codeReviewed, findings });
    const quoted = body.split("\n").filter((line) => line.startsWith("> Not reviewed"));
    expect(quoted).toEqual(notes);
    if (notes.length > 0) {
      // Between the summary and the phases, so never cut.
      expect(body.indexOf("> Not reviewed")).toBeLessThan(body.indexOf("## Phases"));
    }
  });

  it("writes today's body for a run without a finish, recorded or not, or one leaving nothing out", () => {
    const today = build();
    expect(build({ finish: { id: null, leftOut: [] } })).toBe(today);
    expect(build({ finish: undefined })).toBe(today);
    expect(build({ finish: { id: "full", leftOut: [] } })).toBe(today);
  });
});

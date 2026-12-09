import { describe, expect, it } from "vitest";
import { buildReviewHandoffContent } from "../../src/app/reviewHandoff.js";
import type { BranchName } from "../../src/domain/branded.js";
import type { GlobalFileReconciliation } from "../../src/domain/reconciliation/global.js";
import type { RunReviewInfo } from "../../src/domain/runReviewInfo.js";
import { phaseStatus } from "../helpers/phaseStatusFixture.js";

const globalEmpty: GlobalFileReconciliation = {
  files: [],
  unplanned: [],
  missing: [],
  attentionPoints: [],
};

const globalMd =
  "## Global File Reconciliation\n\n**Run**: ns/run\n\n| File | Planned in | Touched in | Status | Notes |\n| --- | --- | --- | --- | --- |";

const info: RunReviewInfo = {
  namespace: "ns",
  shortName: "run",
  runId: "run-001",
  runState: "completed",
  branch: "phax/run",
  runTitle: "Test Run",
  finalPhaseBranch: "phax/run--phase-01" as BranchName,
  stateRoot: "/tmp/state",
  runPath: "/tmp/state/run",
  finalPhaseId: "phase-01",
  finalPhaseTitle: "Phase 01",
  worktreePath: "/tmp/worktrees/run/phase-01",
  claudeSessionId: undefined,
  gateProfileId: "full",
  phaseStatuses: [
    phaseStatus({
      phaseId: "phase-01",
      phaseIndex: 0,
      state: "passed",
      model: "claude-sonnet-4-6",
      effort: "medium",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      branchName: "phax/run--phase-01",
      base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    }),
  ],
  planPhases: [{ id: "phase-01", title: "Phase 01" }],
  updatedAt: "2026-01-01T00:00:00Z",
  stoppedReason: undefined,
  lastError: undefined,
};

const phaseContent = {
  phaseId: "phase-01",
  title: "Phase 01",
  fileReconciliationMd: "## PHAX File Reconciliation\n\nAll matched.",
  phaseHandoffMd: "## What was delivered\n\nDone.",
  gaps: [],
};

const phaseContents = [phaseContent];

describe("buildReviewHandoffContent — without compliance", () => {
  it("includes ## Phase details section", () => {
    const output = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents);
    expect(output).toContain("## Phase details");
  });

  it("writes ## Handoff gaps as _None._ when no handoff left a gap", () => {
    const output = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents);
    expect(output).toContain("## Handoff gaps\n\n_None._\n");
    expect(output).not.toContain("## Deviations not explained in any handoff");
  });

  it("lists each gap by its exact path, kind and phase", () => {
    const output = buildReviewHandoffContent(info, globalEmpty, globalMd, [
      {
        ...phaseContent,
        gaps: [
          {
            kind: "uncovered",
            path: "docs/export.md",
            deviation: "missing-edit",
            message: "covered by no justification",
          },
          {
            kind: "unknown",
            path: "src/legacy/csv.ts",
            deviation: null,
            message: "not a deviation of this phase",
          },
        ],
      },
    ]);
    expect(output).toContain(
      [
        "## Handoff gaps",
        "",
        "- `docs/export.md` — missing-edit in phase-01: covered by no justification",
        "- `src/legacy/csv.ts` — unknown in phase-01: not a deviation of this phase",
        "",
      ].join("\n"),
    );
  });

  it("does not include ## Plan compliance review section", () => {
    const output = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents);
    expect(output).not.toContain("## Plan compliance review");
  });

  it("omitted compliance is byte-identical to four-argument call", () => {
    const withUndefined = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents, {
      complianceReviewMd: undefined,
    });
    const withoutArg = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents);
    expect(withUndefined).toBe(withoutArg);
  });
});

describe("buildReviewHandoffContent — acceptance pairs", () => {
  const acceptancePairsMd =
    "## Acceptance pairs\n\n| Acceptance phase | Passed by | Authored | Passed |";

  it("renders the section between the handoff gaps and the compliance review", () => {
    const output = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents, {
      acceptancePairsMd,
      complianceReviewMd: "conformant",
    });
    const at = (heading: string) => output.indexOf(heading);
    expect(at("## Handoff gaps")).toBeLessThan(at("## Acceptance pairs"));
    expect(at("## Acceptance pairs")).toBeLessThan(at("## Plan compliance review"));
  });

  it("omitted section is byte-identical to no extras", () => {
    expect(
      buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents, {
        acceptancePairsMd: undefined,
      }),
    ).toBe(buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents));
  });
});

describe("buildReviewHandoffContent — with compliance", () => {
  const complianceMd = "## Verdict\n\nconformant — all phases delivered as planned.";

  it("includes ## Plan compliance review section", () => {
    const output = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents, {
      complianceReviewMd: complianceMd,
    });
    expect(output).toContain("## Plan compliance review");
  });

  it("contains the supplied compliance markdown verbatim", () => {
    const output = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents, {
      complianceReviewMd: complianceMd,
    });
    expect(output).toContain(complianceMd);
  });

  it("places ## Plan compliance review after ## Handoff gaps", () => {
    const output = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents, {
      complianceReviewMd: complianceMd,
    });
    const deviationsIdx = output.indexOf("## Handoff gaps");
    const complianceIdx = output.indexOf("## Plan compliance review");
    expect(deviationsIdx).toBeGreaterThanOrEqual(0);
    expect(complianceIdx).toBeGreaterThan(deviationsIdx);
  });

  it("places ## Plan compliance review before ## Phase details", () => {
    const output = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents, {
      complianceReviewMd: complianceMd,
    });
    const complianceIdx = output.indexOf("## Plan compliance review");
    const phaseDetailsIdx = output.indexOf("## Phase details");
    expect(complianceIdx).toBeGreaterThanOrEqual(0);
    expect(phaseDetailsIdx).toBeGreaterThan(complianceIdx);
  });

  it("sections are separated by exactly one blank line", () => {
    const output = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents, {
      complianceReviewMd: complianceMd,
    });
    // No triple newline anywhere (which would mean a double blank line)
    expect(output).not.toContain("\n\n\n");
  });

  it("with compliance differs from without compliance", () => {
    const without = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents);
    const withCompliance = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents, {
      complianceReviewMd: complianceMd,
    });
    expect(withCompliance).not.toBe(without);
  });
});

describe("buildReviewHandoffContent — source spec outcome", () => {
  const outcomes = {
    completed: "`docs/specs/archive/2609101270-demo.md` — completed on this branch (1f04e22)",
    blocked:
      "`docs/specs/2609101270-demo.md` — kept: live plans remain (docs/plans/2609101271-sibling-plan.md, Approved)",
    notCompleting:
      "`docs/specs/2609101270-demo.md` — kept: this plan does not complete it (completes-spec: false)",
  };

  for (const [name, outcome] of Object.entries(outcomes)) {
    it(`renders the ${name} outcome under ## Source spec`, () => {
      const output = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents, {
        sourceSpecOutcomeMd: `${outcome}\n`,
      });
      expect(output).toContain(`## Source spec\n\n${outcome}\n`);
      expect(output).not.toContain("\n\n\n");
    });
  }

  it("places ## Source spec right after ## Run summary, before the global reconciliation", () => {
    const output = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents, {
      sourceSpecOutcomeMd: outcomes.notCompleting,
    });
    const summaryIdx = output.indexOf("## Run summary");
    const specIdx = output.indexOf("## Source spec");
    const globalIdx = output.indexOf("## Global File Reconciliation");
    expect(summaryIdx).toBeGreaterThanOrEqual(0);
    expect(specIdx).toBeGreaterThan(summaryIdx);
    expect(globalIdx).toBeGreaterThan(specIdx);
  });

  it("renders no ## Source spec section when the outcome is absent", () => {
    const output = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents);
    expect(output).not.toContain("## Source spec");
  });
});

describe("buildReviewHandoffContent — review notes", () => {
  const reviewNotesMd =
    "## Review notes\n\nNotes the gate steps left for a person. None was sent to the agent.\n\n### docs-team\n\n- README mentions greet() (phase-01)";
  const complianceMd = "## Verdict\n\nconformant — all phases delivered as planned.";

  it("renders the section directly before ## Phase details, after the compliance review", () => {
    const output = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents, {
      complianceReviewMd: complianceMd,
      reviewNotesMd,
    });
    expect(output).toContain(`${complianceMd}\n\n${reviewNotesMd}\n\n## Phase details`);
    expect(output).not.toContain("\n\n\n");
  });

  it("sits directly before ## Phase details without a compliance review", () => {
    const output = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents, {
      reviewNotesMd,
    });
    expect(output).toContain(`_None._\n\n${reviewNotesMd}\n\n## Phase details`);
    expect(output).not.toContain("\n\n\n");
  });

  it("renders no ## Review notes section without notes", () => {
    const output = buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents, {
      reviewNotesMd: undefined,
    });
    expect(output).not.toContain("## Review notes");
    expect(output).toBe(buildReviewHandoffContent(info, globalEmpty, globalMd, phaseContents));
  });
});

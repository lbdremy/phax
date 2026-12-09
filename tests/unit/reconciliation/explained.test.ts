import { describe, expect, it } from "vitest";
import { findUnexplainedGlobalDeviations } from "../../../src/domain/reconciliation/explained.js";
import type {
  GlobalFileEntry,
  GlobalFileReconciliation,
} from "../../../src/domain/reconciliation/global.js";

function entry(
  path: string,
  overrides: Partial<GlobalFileEntry> & Pick<GlobalFileEntry, "status">,
): GlobalFileEntry {
  return {
    path,
    plannedInPhases: [],
    touchedInPhases: [],
    optionalInPhases: [],
    reviewCorrectedInPhases: [],
    expectedActions: [],
    actualActions: [],
    planned: false,
    unplanned: false,
    missing: false,
    extraTouch: false,
    attention: "review",
    ...overrides,
  };
}

function makeGlobal(
  unplanned: readonly GlobalFileEntry[],
  missing: readonly GlobalFileEntry[],
): GlobalFileReconciliation {
  const files = [...unplanned, ...missing];
  return { files, unplanned, missing, attentionPoints: files };
}

describe("findUnexplainedGlobalDeviations", () => {
  it("excludes an unplanned entry named in its phase's handoff", () => {
    const global = makeGlobal(
      [entry("src/extra.ts", { status: "unplanned", unplanned: true, touchedInPhases: ["p1"] })],
      [],
    );
    const handoffs = [{ phaseId: "p1", handoffMd: "src/extra.ts was needed for X." }];
    expect(findUnexplainedGlobalDeviations(global, handoffs)).toEqual([]);
  });

  it("lists an unplanned entry absent from its phases' handoffs, with its phases", () => {
    const global = makeGlobal(
      [
        entry("src/extra.ts", {
          status: "unplanned",
          unplanned: true,
          touchedInPhases: ["p1", "p2"],
        }),
      ],
      [],
    );
    const handoffs = [
      { phaseId: "p1", handoffMd: "Nothing special." },
      { phaseId: "p2", handoffMd: "Still nothing." },
      { phaseId: "p3", handoffMd: "src/extra.ts is named here, in an unrelated phase." },
    ];
    expect(findUnexplainedGlobalDeviations(global, handoffs)).toEqual([
      { path: "src/extra.ts", kind: "unplanned", phaseIds: ["p1", "p2"] },
    ]);
  });

  it("counts a phase without a handoff as an empty one", () => {
    const global = makeGlobal(
      [entry("src/extra.ts", { status: "unplanned", unplanned: true, touchedInPhases: ["p1"] })],
      [],
    );
    expect(findUnexplainedGlobalDeviations(global, [])).toEqual([
      { path: "src/extra.ts", kind: "unplanned", phaseIds: ["p1"] },
    ]);
  });

  it("lists a missing entry with kind missing and its planned phases", () => {
    const global = makeGlobal(
      [],
      [entry("src/planned.ts", { status: "missing", missing: true, plannedInPhases: ["p2"] })],
    );
    expect(
      findUnexplainedGlobalDeviations(global, [{ phaseId: "p2", handoffMd: "Done." }]),
    ).toEqual([{ path: "src/planned.ts", kind: "missing", phaseIds: ["p2"] }]);
  });

  it("lists unplanned entries before missing ones", () => {
    const global = makeGlobal(
      [entry("z-unplanned.ts", { status: "unplanned", unplanned: true, touchedInPhases: ["p1"] })],
      [entry("a-missing.ts", { status: "missing", missing: true, plannedInPhases: ["p1"] })],
    );
    const kinds = findUnexplainedGlobalDeviations(global, [{ phaseId: "p1", handoffMd: "" }]).map(
      (d) => d.kind,
    );
    expect(kinds).toEqual(["unplanned", "missing"]);
  });
});

import type { BranchName } from "./branded.js";
import type { AppliedFinish } from "./finish/resolveFinish.js";
import type { PhaseStatus } from "../schemas/status.js";

export interface RunReviewInfo {
  readonly namespace: string;
  readonly shortName: string;
  readonly runId: string;
  readonly runState: string;
  readonly branch: string;
  readonly runTitle: string | undefined;
  readonly finalPhaseBranch: BranchName;
  readonly stateRoot: string;
  readonly runPath: string;
  readonly finalPhaseId: string;
  readonly finalPhaseTitle: string;
  readonly worktreePath: string;
  readonly claudeSessionId: string | undefined;
  readonly gateProfileId: string | undefined;
  /**
   * The finish the run applies after the gate, as its run-status.json recorded it at start.
   * Absent for a run an earlier phax started, which recorded none.
   */
  readonly finish?: AppliedFinish;
  readonly phaseStatuses: readonly PhaseStatus[];
  readonly planPhases: ReadonlyArray<{ id: string; title: string }>;
  readonly updatedAt: string;
  readonly stoppedReason: string | undefined;
  readonly lastError: string | undefined;
}

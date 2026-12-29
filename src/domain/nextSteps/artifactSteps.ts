// The steps of the artifact family. Approving and reopening an artifact each have two variants,
// the operator's and a machine's. Deciding has two ways, both the operator's: a verdict always
// comes from the operator, and phax refuses one credited to a machine. A path is the one the call
// gave, so that a step runs from the directory of the call.
import { Result } from "effect";
import type { NextStep } from "../../schemas/nextStep.js";
import { type ArbiterDeclaration, parseArbiterDeclaration } from "../artifact/arbiter.js";
import { parseArtifactName } from "../artifact/name.js";
import { type ArtifactKind, type ArtifactStatus, isTerminalStatus } from "../artifact/status.js";
import { commandLine } from "./render.js";
import { phaxStep, type RunnableStep, type TemplateWord, unwrittenStep } from "./step.js";

/** Who the call named with `--by`: the operator, a machine grant, or no one (null) when it gave no
 *  `--by` or one that does not read. */
export function callArbiter(by: string | undefined): ArbiterDeclaration | null {
  if (by === undefined) return null;
  const declared = parseArbiterDeclaration(by);
  return Result.isSuccess(declared) ? declared.success : null;
}

interface Whys {
  readonly operator: string;
  /** The machine's variant offered beside the operator's, as the words before its command. */
  readonly orMachine: string;
  /** The machine's variant filled with the call's own grant. */
  readonly machine: string;
  /** The operator's variant offered after a machine's. */
  readonly orOperator: string;
}

/** A gesture's two variants: the first can be run as is. */
type ArbiterSteps = readonly [RunnableStep, NextStep];

/** The operator's variant and a machine's: the operator's first, unless the call was itself given
 *  a machine grant, which then fills the machine's variant and puts it first. */
function arbiterSteps(
  words: readonly string[],
  by: ArbiterDeclaration | null,
  whys: Whys,
): ArbiterSteps {
  const operator = [...words, "--by", "operator"];
  if (by?.kind === "machine") {
    return [
      phaxStep([...words, "--by", `machine:${by.grant}`], whys.machine, "none"),
      phaxStep(operator, whys.orOperator, "operator"),
    ];
  }
  return [
    phaxStep(operator, whys.operator, "operator"),
    unwrittenStep(whys.orMachine, [...words, "--by", ["machine:", { missing: "grant" }]], "none"),
  ];
}

/** The two variants of approving the artifact at `path`. */
export function approveSteps(path: string, by: ArbiterDeclaration | null): ArbiterSteps {
  return arbiterSteps(["artifact", "approve", path], by, {
    operator: "Approve it, once the operator has read it and agrees.",
    orMachine: "Or approve it as a machine that was granted approvals,",
    machine: "Approve it under the grant of this call.",
    orOperator: "Or approve it, once the operator has read it and agrees.",
  });
}

/** The two variants of reopening the artifact at `path`. */
export function reopenSteps(path: string, by: ArbiterDeclaration | null): ArbiterSteps {
  return arbiterSteps(["artifact", "reopen", path], by, {
    operator: "Reopen it to revise it.",
    orMachine: "Or reopen it as a machine that was granted it,",
    machine: "Reopen it to revise it, under the grant of this call.",
    orOperator: "Or reopen it, once the operator agrees.",
  });
}

/** Deciding the artifact at `path` with the operator, in an interactive session. */
export function decideStep(path: string): RunnableStep {
  return phaxStep(
    ["artifact", "decide", path],
    "Answer the open questions with the operator.",
    "operator",
  );
}

/** Deciding the artifact at `path` from a verdicts file the operator's answers were written to. */
export function decideVerdictsStep(path: string, lead: string): NextStep {
  return unwrittenStep(
    lead,
    ["artifact", "decide", path, "--verdicts", [{ missing: "verdicts" }], "--by", "operator"],
    "operator",
  );
}

/** The two ways to decide the artifact at `path`: in a session, or from a verdicts file. */
export function decideSteps(path: string): readonly NextStep[] {
  return [
    decideStep(path),
    decideVerdictsStep(path, "Or, once the operator has answered, record their answers"),
  ];
}

/** The lint that holds the plan at `path` to what an approval requires. */
export function planLintStep(path: string, why: string): RunnableStep {
  return phaxStep(["plans", "lint", path], why, "none");
}

/** An artifact with no question left, and who the call named with `--by`. */
interface SettledArtifact {
  readonly path: string;
  readonly by: ArbiterDeclaration | null;
}

/** A Draft spec with no question left: approving it. */
export const settledSpecSteps = ({ path, by }: SettledArtifact): readonly NextStep[] =>
  approveSteps(path, by);

/** Reading a plan before its approval: its lint, then its overview. */
const planReadingSteps = (path: string): readonly NextStep[] => [
  planLintStep(path, "Check the plan before its approval."),
  overviewStep(path),
];

/** Reading a plan phase by phase before its approval. */
export const overviewStep = (path: string): NextStep =>
  phaxStep(
    ["plans", "overview", path],
    "Read it phase by phase, with its tests and the criteria they cover, before it is approved.",
    "none",
  );

/** A Draft plan with no question left: checking it, reading it, then approving it. */
export const settledPlanSteps = ({ path, by }: SettledArtifact): readonly NextStep[] => [
  ...planReadingSteps(path),
  ...approveSteps(path, by),
];

/** A spec just approved: writing its plan. The slug is the spec's. */
export const approvedSpecSteps = (path: string): readonly NextStep[] => {
  const name = parseArtifactName("spec", path.slice(path.lastIndexOf("/") + 1));
  return [
    unwrittenStep(
      "Write the spec's plan, saying whether it is the last one,",
      [
        "artifact",
        "new",
        "plan",
        name?.slug ?? [{ missing: "slug" }],
        "--spec",
        path,
        "--headless",
        "--brief",
        [{ missing: "brief" }],
        [{ missing: "last-or-not", named: "last-or-not (--last or --not-last)" }],
      ],
      "none",
    ),
  ];
};

/** A plan just approved: checking it against the code, running it, or reading it first. */
export const approvedPlanSteps = (path: string): readonly NextStep[] => [
  planLintStep(
    path,
    "Check the plan against the code and the configuration: approval checks only the plan itself.",
  ),
  phaxStep(["run", "--plan", path], "Run the approved plan.", "none"),
  phaxStep(
    ["plans", "overview", path],
    "Or read first what the run will do, phase by phase.",
    "none",
  ),
  phaxStep(["plans", "estimate", path], "Or see first what it would cost.", "none"),
];

/** Approving again an artifact whose approval no longer stands, `once` naming what comes first. */
export function approveAgainSteps(
  path: string,
  by: ArbiterDeclaration | null,
  once: string,
): ArbiterSteps {
  return arbiterSteps(["artifact", "approve", path], by, {
    operator: `Approve it again, ${once}`,
    orMachine: "Or approve it as a machine that was granted approvals,",
    machine: "Approve it again under the grant of this call.",
    orOperator: `Or approve it again, ${once}`,
  });
}

/** A plan marked stale by hand: reopening it, or checking it and approving it again. */
export const staledPlanSteps = ({ path, by }: SettledArtifact): readonly NextStep[] => [
  ...reopenSteps(path, by),
  planLintStep(path, "Or, when it still holds, check it before it is approved again."),
  ...approveAgainSteps(path, by, "once the operator agrees."),
];

/** Revising the artifact at `path` from an amendment phax does not know. */
export const reviseStep = (path: string): NextStep =>
  unwrittenStep(
    "Revise it from an amendment",
    ["artifact", "revise", path, "--amendment", [{ missing: "amendment" }]],
    "none",
  );

const REVISED_AGAIN = "once it is revised and the operator agrees.";
const EDITED_AGAIN = "once it is edited and the operator agrees.";

/** A reopened spec that was authored headless: revising it, then approving it again. */
export const reopenedHeadlessSpecSteps = ({ path, by }: SettledArtifact): readonly NextStep[] => [
  reviseStep(path),
  ...approveAgainSteps(path, by, REVISED_AGAIN),
];

/** A reopened plan that was authored headless: revising it, reading it, then approving it again. */
export const reopenedHeadlessPlanSteps = ({ path, by }: SettledArtifact): readonly NextStep[] => [
  reviseStep(path),
  ...planReadingSteps(path),
  ...approveAgainSteps(path, by, REVISED_AGAIN),
];

/** A reopened spec written by hand: approving it again once edited. */
export const reopenedHandSpecSteps = ({ path, by }: SettledArtifact): readonly NextStep[] =>
  approveAgainSteps(path, by, EDITED_AGAIN);

/** A reopened plan written by hand: reading it, then approving it again once edited. */
export const reopenedHandPlanSteps = ({ path, by }: SettledArtifact): readonly NextStep[] => [
  ...planReadingSteps(path),
  ...approveAgainSteps(path, by, EDITED_AGAIN),
];

/** Which builder gives what follows reopening the artifact at `path`: `headless` says whether a
 *  sidecar sits beside it. */
export function reopenedStatesOf(
  kind: ArtifactKind,
  headless: boolean,
  path: string,
  by: ArbiterDeclaration | null,
) {
  const input: SettledArtifact = { path, by };
  if (kind === "spec") {
    return headless ? { "headless/spec": input } : { "hand-authored/spec": input };
  }
  return headless ? { "headless/plan": input } : { "hand-authored/plan": input };
}

/** A blank spec: approving it once it is written. */
export const blankSpecSteps = (path: string): readonly NextStep[] =>
  arbiterSteps(["artifact", "approve", path], null, {
    operator: "Approve it, once it is written and the operator agrees.",
    orMachine: "Or approve it as a machine that was granted approvals,",
    machine: "Approve it under the grant of this call.",
    orOperator: "Or approve it, once it is written and the operator agrees.",
  });

/** A blank plan: checking it, then approving it once it is written. */
export const blankPlanSteps = (path: string): readonly NextStep[] => [
  planLintStep(path, "Check the plan before its approval."),
  ...blankSpecSteps(path),
];

/** The artifacts a migration of the sidecars left needing approval, in the order it lists them. */
export const outdatedApprovalSteps = (paths: readonly string[]): readonly NextStep[] =>
  paths.flatMap((path) => approveAgainSteps(path, null, "once the operator agrees."));

/** A migration state nothing follows. */
export const noMigrationSteps = (_done: true): readonly NextStep[] => [];

/** A plan an adjustment session ended on: checking it, reading it, then approving it again. */
export const adjustedPlanSteps = (path: string): readonly NextStep[] => [
  planLintStep(path, "Check the adjusted plan."),
  overviewStep(path),
  ...approveAgainSteps(path, null, "once the operator agrees."),
];

/** The states a decide leaves an artifact in, by their id, each with the input of its builder. The
 *  ids are those `artifact decide` declares (`answers`). */
interface DecidedStates {
  readonly "open-questions"?: string;
  readonly "no-open-question/spec"?: SettledArtifact;
  readonly "no-open-question/plan"?: SettledArtifact;
}

/** Which builder gives what follows a decide that left the artifact at `path` a Draft: `open` are
 *  the questions still open. */
export function decidedStatesOf(
  kind: ArtifactKind,
  path: string,
  open: readonly string[],
  by: ArbiterDeclaration | null,
): DecidedStates {
  if (open.length > 0) return { "open-questions": path };
  return kind === "spec"
    ? { "no-open-question/spec": { path, by } }
    : { "no-open-question/plan": { path, by } };
}

// ── Where an artifact stands ────────────────────────────────────────────────

const READ_AGAIN = "once the operator has read it as it is now and agrees.";

/** A spec whose approval no longer covers its text: approving it again. */
export const editedSpecSteps = (path: string): readonly NextStep[] =>
  approveAgainSteps(path, null, READ_AGAIN);

/** A plan whose approval no longer covers its text: reading it, then approving it again. */
export const editedPlanSteps = (path: string): readonly NextStep[] => [
  ...planReadingSteps(path),
  ...editedSpecSteps(path),
];

/** An artifact whose sidecar an older phax wrote: every other gesture on it waits for this. */
export const olderShapeSteps = (_older: true): readonly NextStep[] => [
  phaxStep(
    ["artifact", "migrate-documents"],
    "Rewrite the live sidecars at their current shape first.",
    "none",
  ),
];

/** A Completed or Abandoned artifact. */
export const finishedArtifactSteps = (_finished: true): readonly NextStep[] => [];

/** What of an artifact's state its next steps depend on. */
interface StandingArtifact {
  readonly path: string;
  readonly kind: ArtifactKind;
  readonly status: ArtifactStatus;
  /** Whether an approval record covers the artifact's text as it is now. */
  readonly approvalStands: boolean;
  /** `older` is stamped below the current shape; `broken` does not decode, or no longer renders
   *  the artifact's body. */
  readonly sidecar: "none" | "in-sync" | "older" | "broken";
  /** `unreadable`: a hand-authored question section departs from the format. */
  readonly questions: "settled" | "open" | "unreadable";
  /** Whether a live plan implements the spec. */
  readonly planned: boolean;
}

/** Which builder gives what follows from where an artifact stands: at most one. phax refuses to
 *  approve or decide an artifact whose sidecar is broken or whose questions do not read, and to
 *  approve one with an open question; the remedy is an edit, so no state gives it a step. */
export function standingStatesOf(artifact: StandingArtifact) {
  const { path, kind, status, sidecar, questions } = artifact;
  if (isTerminalStatus(status)) return { finished: true as const };
  if (sidecar === "older") return { "older-shape": true as const };
  if (status === "Stale") return { stale: { path, by: null } };
  if (status === "Approved" && artifact.approvalStands) {
    if (kind === "plan") return { "approved/plan": path };
    return artifact.planned ? {} : { "approved/spec": path };
  }
  if (sidecar === "broken" || questions === "unreadable") return {};
  if (status === "Draft") {
    if (questions === "open") return { "draft/open-questions": path };
    return kind === "spec"
      ? { "draft/spec": { path, by: null } }
      : { "draft/plan": { path, by: null } };
  }
  if (questions === "open") return {};
  return kind === "spec" ? { "edited/spec": path } : { "edited/plan": path };
}

/** Splitting the approval ledgers an older phax wrote. */
export const MIGRATE_APPROVALS_STEP = phaxStep(
  ["artifact", "migrate-approvals"],
  "Split the old approval ledgers into one record file per artifact, then run the command again.",
  "none",
);

/** Rewriting the sidecars an older phax wrote. */
export const MIGRATE_DOCUMENTS_STEP = phaxStep(
  ["artifact", "migrate-documents"],
  "Rewrite the live sidecars at their current shape, then run the command again.",
  "none",
);

/** The refused migration of the sidecars again, with the call's gate profile when it gave one, or
 *  the one a refused plan needs. */
export function migrateAgainSteps(
  needsGateProfile: boolean,
  gateProfile: string | undefined,
): readonly NextStep[] {
  const words = ["artifact", "migrate-documents"];
  const lead = "Fix each artifact as its line says, then run the migration again";
  if (needsGateProfile) {
    return [unwrittenStep(lead, [...words, "--gate-profile", [{ missing: "profile" }]], "none")];
  }
  const named = gateProfile === undefined ? [] : ["--gate-profile", gateProfile];
  return [phaxStep([...words, ...named], `${lead}.`, "none")];
}

/** What a refused session command asks for, by how its call is corrected. */
export type SessionRemedy =
  /** The artifact is Approved or Stale: reopen it. */
  | "reopen"
  /** The artifact's sidecar has an older shape: migrate it. */
  | "migrate-documents"
  /** Interactive decide has no terminal: give a verdicts file. */
  | "verdicts"
  /** The call must name who gives the gesture, or named someone who cannot. */
  | "by"
  /** The artifact changed while the session ran: run the same call again. */
  | "rerun";

/** A session command's call, as it is run again. */
export interface SessionRerun {
  readonly command: "new" | "decide" | "revise";
  /** The words of the call with this `--by`, or with the one it was given. A document the call
   *  read from stdin is a missing part, since no command line can hold it. */
  readonly words: (by?: TemplateWord) => readonly TemplateWord[];
}

/** The call of a session command on an existing artifact, as its refusals correct it. */
export interface SessionCall extends SessionRerun {
  readonly command: "decide" | "revise";
  /** The path the call gave. */
  readonly path: string;
  readonly by: ArbiterDeclaration | null;
}

/** The step of a command whose words may hold a missing part: runnable when none does. */
function stepOf(
  lead: string,
  words: readonly TemplateWord[],
  approval: NextStep["approval"],
): NextStep {
  const known = words.filter((word) => typeof word === "string");
  return known.length === words.length
    ? phaxStep(known, `${lead}.`, approval)
    : unwrittenStep(lead, words, approval);
}

/** The same call again, for a reason `lead` gives. Every decide needs the operator. */
export function rerunStep(call: SessionRerun, lead: string): NextStep {
  return stepOf(lead, call.words(), call.command === "decide" ? "operator" : "none");
}

/** The same call as a sentence writes it: a document read from stdin is `-`, to pipe again. */
export function rerunCommand(call: SessionRerun): string {
  const words = call.words();
  const line = commandLine([
    "phax",
    ...words.map((word) => (typeof word === "string" ? word : "-")),
  ]);
  const piped = words
    .flatMap((word) => (typeof word === "string" ? [] : word))
    .find((part) => typeof part !== "string");
  return piped === undefined ? line : `${line} (pipe the same ${piped.missing} again)`;
}

const REMEDY_STEPS: Readonly<Record<SessionRemedy, (call: SessionCall) => readonly NextStep[]>> = {
  reopen: (call) => reopenSteps(call.path, call.by),
  "migrate-documents": () => [MIGRATE_DOCUMENTS_STEP],
  verdicts: (call) => [decideVerdictsStep(call.path, "Record the operator's answers")],
  rerun: (call) => [rerunStep(call, "Read what changed, then run the command again")],
  by: (call) =>
    call.command === "decide"
      ? [stepOf("Credit the verdicts to the operator", call.words("operator"), "operator")]
      : [
          stepOf("Revise it for the operator", call.words("operator"), "none"),
          stepOf(
            "Or revise it as a machine",
            call.words(["machine:", { missing: "grant" }]),
            "none",
          ),
        ],
};

/** The steps that correct a refused session command. */
export function sessionRemedySteps(remedy: SessionRemedy, call: SessionCall): readonly NextStep[] {
  return REMEDY_STEPS[remedy](call);
}

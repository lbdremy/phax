// A task projected into an ordinary one-phase plan: the phax-plan a run reads and the plan.md its
// phase's section is located in. phax builds both directly, never extracting them. The caller's
// prose (the intent and the commit body) sits in fenced blocks longer than any backtick run it
// holds, so a heading or a fence it carries never splits a section. Pure.
import { Result } from "effect";
import type { DoTaskFile } from "../../schemas/doTask.js";
import type { Effort, PhaxPlan } from "../../schemas/phaxPlan.js";
import { decodeShortName, type ShortName, slugifyShortName } from "../branded.js";
import { PHASE_MODEL_POLICY } from "../routing/phaseModelPolicy.js";

/** Where a value of the assignment came from: the task named it, or the catalog's default. */
type AssignmentSource = "task" | "catalog";

/** The model and effort a task runs with, resolved, and where each came from. */
export interface TaskAssignment {
  readonly model: string;
  readonly effort: Effort;
  readonly modelSource: AssignmentSource;
  readonly effortSource: AssignmentSource;
}

/**
 * The task's model and effort: each as the document names it, or the routing catalog's default
 * assignment when it is null. Each source is `task` when the document names that value, and
 * `catalog` when it is null, so a task naming one value and not the other records both sources.
 */
export function resolveTaskAssignment(
  document: Pick<DoTaskFile, "model" | "effort">,
): TaskAssignment {
  const fallback = PHASE_MODEL_POLICY.defaultAssignment;
  return {
    model: document.model ?? fallback.model,
    effort: document.effort ?? fallback.effort,
    modelSource: document.model === null ? "catalog" : "task",
    effortSource: document.effort === null ? "catalog" : "task",
  };
}

/** The short name a title gives: its first four slug words, or `task` when none remains. */
export function deriveShortName(title: string): ShortName {
  const words = slugifyShortName(title)
    .split("-")
    .filter((word) => word !== "");
  const decoded = decodeShortName(words.slice(0, 4).join("-"));
  if (Result.isSuccess(decoded)) return decoded.success;
  return Result.getOrThrow(decodeShortName("task"));
}

/** The task's one phase: its id, and the anchor its plan.md heading carries. */
const PHASE_ID = "phase-01";
const PHASE_ANCHOR = "phase-01-task";

/** `text` in a fenced block whose fence is one backtick longer than its longest run (three at
 *  least), so nothing in it closes the block. */
function fenced(text: string): string {
  const longest = Math.max(0, ...Array.from(text.matchAll(/`+/g), (run) => run[0].length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}text\n${text}\n${fence}`;
}

const listSection = (heading: string, paths: ReadonlyArray<string>): string =>
  [`### ${heading}`, "", ...(paths.length === 0 ? ["- (none)"] : paths.map((p) => `- ${p}`))].join(
    "\n",
  );

/** The plan.md of a projected task: its title, gate profile and one phase's section. */
function renderPlanMd(document: DoTaskFile, assignment: TaskAssignment): string {
  return [
    `# ${document.title}`,
    "",
    "## Gate profile",
    "",
    `\`${document.gateProfile}\``,
    "",
    "## Required commands",
    "",
    "- (none)",
    "",
    `## ${PHASE_ID} — ${document.title} {#${PHASE_ANCHOR}}`,
    "",
    `**Recommended model:** ${assignment.model}`,
    `**Recommended effort:** ${assignment.effort}`,
    "",
    "### Detailed instructions",
    "",
    fenced(document.intent),
    "",
    listSection("Planned files to create", document.plannedFilesToCreate),
    "",
    listSection("Planned files to edit", document.plannedFilesToEdit),
    "",
    listSection("Optional files that may be edited", document.optionalFilesToEdit),
    "",
    "### Commit subject",
    "",
    fenced(document.commit.subject),
    "",
    "### Commit body",
    "",
    fenced(document.commit.body),
    "",
  ].join("\n");
}

/**
 * The one-phase plan a task runs as, and its plan.md: the run named `shortName` on branch
 * `phax/<shortName>` under the task's gate profile with no required command, and its one headless
 * phase carrying the task's title, files and commit with the resolved model and effort.
 */
export function projectDoTask(
  document: DoTaskFile,
  assignment: TaskAssignment,
  shortName: ShortName,
): { readonly plan: PhaxPlan; readonly planMd: string } {
  const plan: PhaxPlan = {
    run: {
      shortName,
      title: document.title,
      branch: `phax/${shortName}`,
      requiredCommands: [],
      gateProfile: document.gateProfile,
    },
    phases: [
      {
        id: PHASE_ID,
        title: document.title,
        model: assignment.model,
        effort: assignment.effort,
        planMarkdownAnchor: `#${PHASE_ANCHOR}`,
        plannedFilesToCreate: [...document.plannedFilesToCreate],
        plannedFilesToEdit: [...document.plannedFilesToEdit],
        optionalFilesToEdit: [...document.optionalFilesToEdit],
        mode: "headless",
        acceptance: null,
        testLines: [],
        commit: { subject: document.commit.subject, body: document.commit.body },
      },
    ],
  };
  return { plan, planMd: renderPlanMd(document, assignment) };
}

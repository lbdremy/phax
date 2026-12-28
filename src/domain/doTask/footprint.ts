// A task's footprint: the files it lists, held to the bound phax.json sets (`do.maxFiles`, 8 when
// absent) and to the protected list a run under its gate profile holds. Pure.
import type { DoTaskFile } from "../../schemas/doTask.js";
import type { PhaxConfig } from "../../schemas/phaxConfig.js";
import { unwrittenStep } from "../nextSteps/step.js";
import { matchProtected, type ProtectedList } from "../security/protectedPaths.js";

/** The bound when phax.json sets no `do.maxFiles`. */
const DEFAULT_DO_MAX_FILES = 8;

/** The largest number of files a task may list, and where it is set. */
export interface TaskBound {
  readonly max: number;
  readonly source: "phax.json do.maxFiles" | "default";
}

/** The bound phax.json's `do.maxFiles` sets, else the default. */
export function taskBound(raw: Pick<PhaxConfig, "do">): TaskBound {
  const max = raw.do?.maxFiles;
  return max === undefined
    ? { max: DEFAULT_DO_MAX_FILES, source: "default" }
    : { max, source: "phax.json do.maxFiles" };
}

/** Where the bound is set, as a refusal and the dry run name it: phax.json's `do.maxFiles`, the
 *  key that sets it, for the default bound too. */
export function boundSource(bound: TaskBound): string {
  return bound.source === "default"
    ? "the default bound, as phax.json do.maxFiles is unset"
    : bound.source;
}

type TaskFiles = Pick<
  DoTaskFile,
  "plannedFilesToCreate" | "plannedFilesToEdit" | "optionalFilesToEdit"
>;

/** Every file a task lists: to create, to edit and optional, in that order. */
export function taskFiles(document: TaskFiles): ReadonlyArray<string> {
  return [
    ...document.plannedFilesToCreate,
    ...document.plannedFilesToEdit,
    ...document.optionalFilesToEdit,
  ];
}

/**
 * The refusal of a task that lists more files than the bound, the three lists counted together,
 * or undefined when it is within it.
 */
export function boundRefusal(
  document: TaskFiles,
  bound: TaskBound,
): ReadonlyArray<string> | undefined {
  const count = taskFiles(document).length;
  if (count <= bound.max) return undefined;
  return [
    `phax do refused: the task lists ${count} files, more than the ${bound.max} allowed (${boundSource(bound)})`,
    "help: a change this wide is a plan: write one with `phax artifact new plan <slug>`, or split the task",
  ];
}

/** The step of the command `boundRefusal`'s help line names: its slug is the caller's to choose. */
export const WRITE_PLAN_STEP = unwrittenStep(
  "Split the task, or write the change as a plan",
  ["artifact", "new", "plan", [{ missing: "slug" }]],
  "none",
);

/**
 * The refusal of a task that lists a protected file, planned or optional, naming each with the
 * entry that protects it, or undefined when none is. Matched as the gate matches, ignoring case.
 */
export function protectedRefusal(
  document: TaskFiles,
  list: ProtectedList | null,
): ReadonlyArray<string> | undefined {
  if (list === null) return undefined;
  const hits = taskFiles(document).flatMap((path) => {
    const entry = matchProtected(list, path);
    return entry === undefined ? [] : [`  ${path} (protected by ${entry.entry})`];
  });
  if (hits.length === 0) return undefined;
  return [
    `phax do refused: the task lists ${hits.length === 1 ? "a protected file" : `${hits.length} protected files`}, which no phase may change`,
    ...hits,
  ];
}

/**
 * Which open runs a `phax do` task shares files with. The caller hands the open runs of the
 * task's namespace (neither archived nor completed) with every path their plan names, created,
 * edited or optional, in any phase; this answers each run that shares at least one path with
 * the task, in the order given, with the shared paths in the task's order. Pure: no I/O.
 */

/** An open run of the namespace and the paths its plan names. */
interface OpenRunPaths {
  readonly qualifiedName: string;
  readonly plannedPaths: ReadonlyArray<string>;
}

/** An open run the task shares paths with. */
interface RunOverlap {
  readonly qualifiedName: string;
  readonly sharedPaths: ReadonlyArray<string>;
}

/** A registry entry, as the overlap reads it. */
interface RegisteredRun {
  readonly namespace: string;
  readonly shortName: string;
  readonly state: string;
}

/** The registry's runs of `namespace` still open: neither archived nor completed. Another
 *  project's runs are never read. */
export function openRunsOf<R extends RegisteredRun>(
  namespace: string,
  runs: ReadonlyArray<R>,
): ReadonlyArray<R> {
  return runs.filter(
    (run) => run.namespace === namespace && run.state !== "archived" && run.state !== "completed",
  );
}

/** Each open run sharing a path with the task, the shared paths in task order. */
export function overlappingRuns(
  taskPaths: ReadonlyArray<string>,
  openRuns: ReadonlyArray<OpenRunPaths>,
): ReadonlyArray<RunOverlap> {
  return openRuns.flatMap((run) => {
    const planned = new Set(run.plannedPaths);
    const sharedPaths = [...new Set(taskPaths)].filter((path) => planned.has(path));
    return sharedPaths.length === 0 ? [] : [{ qualifiedName: run.qualifiedName, sharedPaths }];
  });
}

/** The warning line for one overlap. */
export function overlapWarning(overlap: RunOverlap): string {
  return `Warning: the open run ${overlap.qualifiedName} also plans ${overlap.sharedPaths.join(", ")}; the task runs anyway, but the two may conflict when they merge.`;
}

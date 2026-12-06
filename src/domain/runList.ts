// The rows of `phax ls --json`, as the `run-list` document holds them. Pure:
// ls reads the runs and their stops, this shapes what it read.
import type { RunList, RunListRow } from "../schemas/runList.js";

/** One run as `phax ls` reconciled it, with the stop it waits at. */
export interface LsRunRow {
  readonly qualifiedName: string;
  readonly namespace: string;
  readonly shortName: string;
  readonly state: RunListRow["state"];
  readonly branch: string;
  /** `-` where the run's progress is unknown. */
  readonly currentPhase: string;
  /** `-` where the run's gate profile is unknown. */
  readonly gateProfile: string;
  readonly updatedAt: string;
  readonly lockState: RunListRow["lockState"];
  /** Undefined where records are off, or belong to another project. */
  readonly recordsPending: number | undefined;
  readonly archivePath: string | undefined;
  /** The run's review-stop document, with its `$schema`; null when it has none or it cannot be read. */
  readonly stop: RunListRow["stop"];
  /** The URL of the pull request phax opened for the run; undefined when it opened none or its record cannot be read. */
  readonly pullRequest: string | undefined;
}

const UNKNOWN = "-";

/**
 * The runs of one registry `phax ls` keeps: those of the listed namespaces, or every run.
 */
export type LsScope =
  | { readonly kind: "namespaces"; readonly namespaces: readonly string[] }
  | { readonly kind: "all" };

/** Whether the registry entry of namespace `entry.namespace` is in `scope`. */
export function inScope(entry: { readonly namespace: string }, scope: LsScope): boolean {
  return scope.kind === "all" || scope.namespaces.includes(entry.namespace);
}

/**
 * The line an empty default listing of `project` prints in place of `(no runs)`: it points to
 * `phax ls --linked` in a project that links a code repository, to `phax ls --all` otherwise.
 */
export function emptyScopeLine(project: string, linksCode: boolean): string {
  return linksCode
    ? `(no runs in ${project}; phax ls --linked adds the linked code repository)`
    : `(no runs in ${project}; phax ls --all lists every project)`;
}

/**
 * The run list for `rows`. Every key is written: null stands where the table
 * prints `-` and where `ls --json` used to leave a key out.
 */
export function buildRunList(rows: ReadonlyArray<LsRunRow>): RunList {
  return {
    runs: rows.map((r) => ({
      qualifiedName: r.qualifiedName,
      namespace: r.namespace,
      shortName: r.shortName,
      state: r.state,
      branch: r.branch,
      currentPhase: r.currentPhase === UNKNOWN ? null : r.currentPhase,
      gateProfile: r.gateProfile === UNKNOWN ? null : r.gateProfile,
      updatedAt: r.updatedAt,
      lockState: r.lockState,
      recordsPending: r.recordsPending ?? null,
      archivePath: r.archivePath ?? null,
      stop: r.stop,
      pullRequest: r.pullRequest ?? null,
    })),
  };
}

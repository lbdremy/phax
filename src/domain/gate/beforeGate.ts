// Before-gate steps: the run order and the configuration rules over the steps
// as declared. Pure: the rules read the declarations as written (before the
// decode, so a refusal names the entry at fault) and answer every refusal
// found, one line each. (Line comments, because globs hold `**/`.)
//
// Contract:
//
// - `placeSteps(list)` gives each step of a list with its place: `<path>[<i>]`,
//   followed by ` in <file>` when the list carries a file (an overlay's).
// - `runOrder(global, profile)` is the global list's placed steps, then the
//   profile's: the order a run executes them in.
// - `resolvedRunOrder(config, profileId, workspaceId)` is the run order of a
//   run gated by that profile, the profile entry picked as the gate picks it.
// - `missingRunsFrom(order, tracked)` names each `runsFrom` glob of the order
//   that matches no tracked path, case-folded.
// - `beforeGateRefusals(input)` checks every list once (`stepRefusals`), then
//   every run order (`runOrderRefusals`), and answers the refusals in that
//   order, each text once.
// - `stepRefusals(step)`: `protectedWrites` without `runsFrom` or the reverse;
//   a `command` that is an empty list; a `protectedWrites` entry holding any of
//   `*?[]`.
// - `runOrderRefusals(order, configPath)`: an id declared twice (naming both
//   places); a `protectedWrites` path two writers name (case-folded); a
//   `protectedWrites` path a `runsFrom` glob of the order matches, or equal to
//   `configPath` (case-folded); a plain step after a writer (naming both).
//   A writer is a step declaring `protectedWrites` or `runsFrom`.
// - `judgeStepChanges(step, changed, list)` judges the paths one step changed,
//   between the tree taken before it and the tree after its last command. Its
//   protected paths are those of `changed` an entry of the effective list
//   matches (`matchProtected`; none when the list is null). A plain step (no
//   `protectedWrites`) gives `protected` naming them when there is any, else
//   `pass`. A writer gives `refused` naming those its `protectedWrites` does
//   not hold, case-folded, when there is any, else `accepted`. Either names
//   its paths in `changed`'s order.
// - `hasProtectedWriter(steps)`: some step declares `protectedWrites`.
// - `stepProtectedChanges(changes, atFault, list)` is the protected change of
//   each path of `atFault`, in its order: `created` for an added path,
//   `deleted` for a deleted one, `edited` otherwise, with the list entry that
//   matches it.
import { matchesGlob } from "../architecture/glob.js";
import type { ChangedPath } from "../interactive/worktreeChange.js";
import {
  matchProtected,
  type ProtectedChange,
  type ProtectedList,
} from "../security/protectedPaths.js";

/** One list of before-gate steps as declared, at `path` (such as `beforeGate`
 *  or `gateProfiles.standard.beforeGate`), in `file` when an overlay holds it. */
export interface StepList<S> {
  readonly path: string;
  readonly steps: readonly S[];
  readonly file?: string | undefined;
}

/** A step with its place: `beforeGate[0]`, `gateProfiles.standard.beforeGate[1]`. */
export interface PlacedStep<S> {
  readonly place: string;
  readonly step: S;
}

export function placeSteps<S>(list: StepList<S>): readonly PlacedStep<S>[] {
  const suffix = list.file === undefined ? "" : ` in ${list.file}`;
  return list.steps.map((step, index) => ({ place: `${list.path}[${index}]${suffix}`, step }));
}

/** The steps a run executes, in order: the global steps, then the profile's. */
export function runOrder<S>(global: StepList<S>, profile: StepList<S>): readonly PlacedStep<S>[] {
  return [...placeSteps(global), ...placeSteps(profile)];
}

type ProfileSteps<S> = Readonly<
  Record<string, { readonly beforeGate: readonly S[]; readonly steps: readonly unknown[] }>
>;

/** The parts of the decoded configuration a run's order reads. */
interface RunOrderConfig<S> {
  readonly beforeGate: readonly S[];
  readonly gateProfiles: ProfileSteps<S>;
  readonly workspaces?:
    | readonly { readonly id: string; readonly gateProfiles?: ProfileSteps<S> | undefined }[]
    | undefined;
}

/**
 * The run order of a run gated by `profileId`, as resolved: the global steps,
 * then the steps of the profile entry the run uses (the workspace's entry
 * under the id when it defines steps, as the gate's own resolution picks it,
 * else the top-level one). A profile the configuration does not define adds
 * no step.
 */
export function resolvedRunOrder<S>(
  config: RunOrderConfig<S>,
  profileId: string,
  workspaceId: string | undefined,
): readonly PlacedStep<S>[] {
  const global = { path: "beforeGate", steps: config.beforeGate };
  const workspaceIndex =
    workspaceId === undefined
      ? -1
      : (config.workspaces ?? []).findIndex((w) => w.id === workspaceId);
  const workspaceProfiles = config.workspaces?.[workspaceIndex]?.gateProfiles;
  const own =
    workspaceProfiles !== undefined && Object.hasOwn(workspaceProfiles, profileId)
      ? workspaceProfiles[profileId]
      : undefined;
  if (own !== undefined && own.steps.length > 0) {
    return runOrder(global, {
      path: `workspaces[${workspaceIndex}].gateProfiles.${profileId}.beforeGate`,
      steps: own.beforeGate,
    });
  }
  const topLevel = Object.hasOwn(config.gateProfiles, profileId)
    ? config.gateProfiles[profileId]
    : undefined;
  return runOrder(global, {
    path: `gateProfiles.${profileId}.beforeGate`,
    steps: topLevel?.beforeGate ?? [],
  });
}

/**
 * The refusal of each `runsFrom` glob of a run order that matches none of
 * `tracked` (the repo-relative paths at the run's base), case-folded, in run
 * order: `<place>.runsFrom[<j>]: "<glob>" matches no file at the run's base`.
 */
export function missingRunsFrom(
  order: readonly PlacedStep<unknown>[],
  tracked: readonly string[],
): readonly string[] {
  const folded = tracked.map((path) => path.toLowerCase());
  return order.flatMap(({ place, step }) =>
    view(step).runsFrom.flatMap((glob, index) => {
      const pattern = glob.toLowerCase();
      return folded.some((path) => matchesGlob(pattern, path))
        ? []
        : [
            `${place}.runsFrom[${index}]: ${JSON.stringify(glob)} matches no file at the run's base`,
          ];
    }),
  );
}

/** One run order to check: phax.json's global steps and one profile's. */
export interface RunOrderInput {
  readonly global: StepList<unknown>;
  readonly profiles: readonly StepList<unknown>[];
  /** The repo-relative POSIX path of the loaded phax.json. */
  readonly configPath: string;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringsOf(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

interface StepView {
  readonly id: string | undefined;
  readonly command: unknown;
  readonly hasWrites: boolean;
  readonly hasRunsFrom: boolean;
  readonly protectedWrites: readonly string[];
  readonly runsFrom: readonly string[];
}

function view(step: unknown): StepView {
  const record = isRecord(step) ? step : {};
  return {
    id: typeof record["id"] === "string" ? record["id"] : undefined,
    command: record["command"],
    hasWrites: Object.hasOwn(record, "protectedWrites"),
    hasRunsFrom: Object.hasOwn(record, "runsFrom"),
    protectedWrites: stringsOf(record["protectedWrites"]),
    runsFrom: stringsOf(record["runsFrom"]),
  };
}

const named = (place: string, id: string | undefined): string =>
  id === undefined ? place : `${place} ${JSON.stringify(id)}`;

const NOT_LITERAL = /[*?[\]]/;

/** The refusals one step earns on its own, whatever list it is in. */
export function stepRefusals(placed: PlacedStep<unknown>): readonly string[] {
  const { place, step } = placed;
  const own = view(step);
  const refusals: string[] = [];
  if (own.hasWrites && !own.hasRunsFrom) {
    refusals.push(`${place}.protectedWrites: declared without runsFrom`);
  }
  if (own.hasRunsFrom && !own.hasWrites) {
    refusals.push(`${place}.runsFrom: declared without protectedWrites`);
  }
  if (Array.isArray(own.command) && own.command.length === 0) {
    refusals.push(`${named(place, own.id)}: command is an empty list; give at least one command`);
  }
  for (const [index, path] of own.protectedWrites.entries()) {
    if (NOT_LITERAL.test(path)) {
      refusals.push(
        `${place}.protectedWrites[${index}]: ${JSON.stringify(path)} is a glob; name each file`,
      );
    }
  }
  return refusals;
}

/** The refusals of one run order: the steps as they run together. */
export function runOrderRefusals(
  order: readonly PlacedStep<unknown>[],
  configPath: string,
): readonly string[] {
  const refusals: string[] = [];
  const steps = order.map((placed) => ({ place: placed.place, own: view(placed.step) }));

  const firstById = new Map<string, string>();
  for (const { place, own } of steps) {
    if (own.id === undefined) continue;
    const first = firstById.get(own.id);
    if (first === undefined) firstById.set(own.id, place);
    else {
      refusals.push(
        `beforeGate id ${JSON.stringify(own.id)} is declared twice: ${first} and ${place}`,
      );
    }
  }

  const owners = new Map<string, { readonly place: string; readonly id: string | undefined }>();
  const runsFrom = steps.flatMap(({ place, own }) =>
    own.runsFrom.map((glob, index) => ({ entry: `${place}.runsFrom[${index}]`, glob })),
  );
  const foldedConfig = configPath.toLowerCase();
  for (const { place, own } of steps) {
    for (const [index, path] of own.protectedWrites.entries()) {
      const entry = `${place}.protectedWrites[${index}]`;
      const quoted = JSON.stringify(path);
      const folded = path.toLowerCase();
      const owner = owners.get(folded);
      if (owner === undefined) owners.set(folded, { place, id: own.id });
      else if (owner.place !== place) {
        refusals.push(
          `${entry}: ${quoted} is also written by ${named(owner.place, owner.id)}; give each file one writer`,
        );
      }
      if (folded === foldedConfig) {
        refusals.push(
          `${entry}: ${quoted} is the loaded phax.json; no step writes the configuration`,
        );
      }
      const code = runsFrom.find(({ glob }) => matchesGlob(glob.toLowerCase(), folded));
      if (code !== undefined) {
        refusals.push(
          `${entry}: ${quoted} is matched by ${code.entry} ${JSON.stringify(code.glob)}; a writer never writes the code a writer runs from`,
        );
      }
    }
  }

  let writer: { readonly place: string; readonly id: string | undefined } | undefined;
  for (const { place, own } of steps) {
    const isWriter = own.hasWrites || own.hasRunsFrom;
    if (isWriter) {
      writer ??= { place, id: own.id };
      continue;
    }
    if (writer !== undefined) {
      const writerName = writer.id === undefined ? writer.place : JSON.stringify(writer.id);
      refusals.push(
        `${named(place, own.id)} runs after the protected writer ${writerName}; move it before every protected writer`,
      );
    }
  }
  return refusals;
}

/** A decoded before-gate step as the judgement reads it: a writer declares `protectedWrites`. */
interface JudgedStep {
  readonly protectedWrites?: readonly string[] | undefined;
}

/** What one step's changes come to. `atFault` names the protected paths that decided it. */
export type StepJudgement =
  | { readonly outcome: "pass" | "accepted" }
  | { readonly outcome: "protected" | "refused"; readonly atFault: readonly [string, ...string[]] };

/**
 * Judges one before-gate step by the paths it changed, from the tree taken
 * before it to the tree after it (spec gate-tolerances §5.22, §5.24, §5.25):
 * a plain step that changed a protected path is `protected`; a writer that
 * changed a protected path outside its own `protectedWrites` (matched
 * case-folded) is `refused`; any other step passes (`pass`, or `accepted`
 * for a writer). With no protected list, nothing is protected.
 */
export function judgeStepChanges(
  step: JudgedStep,
  changed: readonly string[],
  list: ProtectedList | null,
): StepJudgement {
  const touched =
    list === null ? [] : changed.filter((path) => matchProtected(list, path) !== undefined);
  if (step.protectedWrites === undefined) {
    const [first, ...rest] = touched;
    return first === undefined
      ? { outcome: "pass" }
      : { outcome: "protected", atFault: [first, ...rest] };
  }
  const own = new Set(step.protectedWrites.map((path) => path.toLowerCase()));
  const [first, ...rest] = touched.filter((path) => !own.has(path.toLowerCase()));
  return first === undefined
    ? { outcome: "accepted" }
    : { outcome: "refused", atFault: [first, ...rest] };
}

/** What phax says of a gate step that changed the worktree beside a protected writer. */
export const GATE_ONLY_READS =
  "a gate only reads in a profile with a protected writer; move this step to beforeGate";

/** Whether some step of a run order is a protected writer. */
export function hasProtectedWriter(steps: readonly JudgedStep[]): boolean {
  return steps.some((step) => step.protectedWrites !== undefined);
}

/**
 * The protected changes a judged step is at fault for, as the protected-paths
 * check names them: each path with its kind from the step's own diff (`A`
 * created, `D` deleted, anything else edited), and the list entry, glob and
 * origin that protect it.
 */
export function stepProtectedChanges(
  changes: readonly ChangedPath[],
  atFault: readonly string[],
  list: ProtectedList,
): readonly ProtectedChange[] {
  const statusOf = new Map(changes.map((change) => [change.path, change.status]));
  return atFault.flatMap((path): readonly ProtectedChange[] => {
    const matched = matchProtected(list, path);
    if (matched === undefined) return [];
    const status = statusOf.get(path);
    const kind = status === "A" ? "created" : status === "D" ? "deleted" : "edited";
    return [{ path, kind, entry: matched.entry, glob: matched.glob, origin: matched.origin }];
  });
}

/**
 * Every refusal of the before-gate declarations: each list's steps once, then
 * each run order (the global steps with one profile's; the global steps alone
 * when no profile is given), each text once, in the order found.
 */
export function beforeGateRefusals(input: RunOrderInput): readonly string[] {
  const found: string[] = [];
  for (const list of [input.global, ...input.profiles]) {
    for (const placed of placeSteps(list)) found.push(...stepRefusals(placed));
  }
  const profiles =
    input.profiles.length === 0 ? [{ path: "", steps: [] as const }] : input.profiles;
  for (const profile of profiles) {
    found.push(...runOrderRefusals(runOrder(input.global, profile), input.configPath));
  }
  return [...new Set(found)];
}

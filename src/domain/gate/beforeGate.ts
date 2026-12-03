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
import { matchesGlob } from "../architecture/glob.js";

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

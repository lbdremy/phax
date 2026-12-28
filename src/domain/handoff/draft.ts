// The handoff draft phax prepares before the handoff turn (`prepareDraft`) and
// the operations the `phax handoff` commands apply to it: `justify` adds one
// justification naming explicit deviation paths, `addToDraft` appends to a
// section, and `renderDeviationLines` lists the deviations an agent names. Each
// operation returns the new draft or a refusal, never a partial change, so a
// refused call leaves the draft as it was. Pure.
import { absurd, Result } from "effect";
import type { Deviation } from "../../schemas/deviation.js";
import type { PhaseHandoffDraft } from "../../schemas/phaseHandoff.js";
import { CURRENT_STAMPS } from "../../schemas/release.js";
import { schemaUrl } from "../../schemas/schemaUrl.js";

/**
 * The draft phax writes before a handoff turn: `$schema` at the current
 * `phase-handoff` stamp, the phase's `deviations` in their order, and every
 * other list empty.
 */
export function prepareDraft(deviations: ReadonlyArray<Deviation>): PhaseHandoffDraft {
  return {
    $schema: schemaUrl("phase-handoff", CURRENT_STAMPS["phase-handoff"]),
    delivered: [],
    decisions: [],
    locations: [],
    mustKnow: [],
    deviations,
    deviationJustifications: [],
  };
}

/** Whether `listed` names exactly `deviations`, in order: each kind, path and a rename's old
 *  path alike. */
export function listsDeviations(
  listed: ReadonlyArray<Deviation>,
  deviations: ReadonlyArray<Deviation>,
): boolean {
  return (
    listed.length === deviations.length &&
    listed.every((entry, index) => {
      const deviation = deviations[index];
      return (
        deviation !== undefined &&
        entry.kind === deviation.kind &&
        entry.path === deviation.path &&
        (entry.kind === "renamed"
          ? deviation.kind === "renamed" && entry.from === deviation.from
          : true)
      );
    })
  );
}

type Paths = readonly [string, ...string[]];

/** One `phax handoff justify` call: the paths it names, its reason, and `--replace`. */
export interface JustifyCall {
  readonly paths: Paths;
  readonly why: string;
  readonly replace: boolean;
}

/** A path `justify` refuses: no deviation of the phase (`renamedTo` when it is a rename's old
 *  path, else null), or already covered by the justification at index `justification`. */
type RefusedPath =
  | { readonly kind: "unknown"; readonly path: string; readonly renamedTo: string | null }
  | { readonly kind: "covered"; readonly path: string; readonly justification: number };

/** Why `justify` refuses a call: a path named twice in it (a refused call), or the paths it
 *  refuses, each once, in the call's order. */
export type JustifyRefusal =
  | { readonly kind: "call"; readonly path: string }
  | { readonly kind: "paths"; readonly refused: readonly [RefusedPath, ...RefusedPath[]] };

const nonEmpty = <T>(items: ReadonlyArray<T>): readonly [T, ...T[]] | undefined => {
  const [first, ...rest] = items;
  return first === undefined ? undefined : [first, ...rest];
};

/**
 * The draft with one more justification, last, naming exactly the call's
 * paths with its reason. Every path must be a deviation of the phase (by its
 * path; a rename by its new one) and, without `replace`, covered by no
 * justification yet. With `replace`, the paths are first taken out of the
 * justifications that name them, and a justification left with no path is
 * dropped; an unknown path is still refused.
 */
export function justify(
  draft: PhaseHandoffDraft,
  deviations: ReadonlyArray<Deviation>,
  call: JustifyCall,
): Result.Result<PhaseHandoffDraft, JustifyRefusal> {
  const twice = call.paths.find((path, index) => call.paths.indexOf(path) !== index);
  if (twice !== undefined) return Result.fail({ kind: "call", path: twice });

  const known = new Set(deviations.map((deviation) => deviation.path));
  const renamedTo = new Map(
    deviations.flatMap((deviation) =>
      deviation.kind === "renamed" ? [[deviation.from, deviation.path] as const] : [],
    ),
  );
  const coveredBy = new Map<string, number>();
  draft.deviationJustifications.forEach((justification, index) => {
    for (const path of justification.paths) if (!coveredBy.has(path)) coveredBy.set(path, index);
  });
  const refused = nonEmpty(
    call.paths.flatMap((path): RefusedPath[] => {
      if (!known.has(path)) {
        return [{ kind: "unknown", path, renamedTo: renamedTo.get(path) ?? null }];
      }
      const justification = coveredBy.get(path);
      return call.replace || justification === undefined
        ? []
        : [{ kind: "covered", path, justification }];
    }),
  );
  if (refused !== undefined) return Result.fail({ kind: "paths", refused });

  const named = new Set(call.paths);
  const kept = call.replace
    ? draft.deviationJustifications.flatMap((justification) => {
        const paths = nonEmpty(justification.paths.filter((path) => !named.has(path)));
        return paths === undefined ? [] : [{ ...justification, paths }];
      })
    : draft.deviationJustifications;
  return Result.succeed({
    ...draft,
    deviationJustifications: [...kept, { paths: call.paths, why: call.why }],
  });
}

/** The line a refused path prints as. */
function refusedPathLine(refused: RefusedPath): string {
  if (refused.kind === "covered") {
    return `✗ \`${refused.path}\` is already covered by \`deviationJustifications[${refused.justification}]\``;
  }
  return refused.renamedTo === null
    ? `✗ \`${refused.path}\` is not a deviation of this phase`
    : `✗ \`${refused.path}\` is not a deviation of this phase, because it is the old path of the rename to \`${refused.renamedTo}\``;
}

const LIST_DEVIATIONS_HELP = "help: `phax handoff deviations` lists the deviations of this phase";

/** The remedy of a refused path. */
function refusedPathHelp(refused: RefusedPath): string {
  if (refused.kind === "covered") return "help: `--replace` moves a path that is already covered";
  return refused.renamedTo === null ? LIST_DEVIATIONS_HELP : `help: name \`${refused.renamedTo}\``;
}

/**
 * What a refused `justify` call prints: each refused path, or the path named twice, then that
 * the draft is unchanged, then each remedy once.
 */
export function renderJustifyRefusal(refusal: JustifyRefusal): string {
  const [problems, remedies] = justifyRefusalParts(refusal);
  return [...problems, "  the draft is unchanged", ...new Set(remedies)].join("\n");
}

/** The same without the remedy that names `phax handoff deviations`, which a step holds; or
 *  undefined when the refusal has no such remedy. */
export function justifyRefusalProblem(refusal: JustifyRefusal): string | undefined {
  const [problems, remedies] = justifyRefusalParts(refusal);
  if (!remedies.includes(LIST_DEVIATIONS_HELP)) return undefined;
  const kept = [...new Set(remedies)].filter((line) => line !== LIST_DEVIATIONS_HELP);
  return [...problems, "  the draft is unchanged", ...kept].join("\n");
}

/** A refused call's problem lines and their remedy lines. */
function justifyRefusalParts(
  refusal: JustifyRefusal,
): readonly [readonly string[], readonly string[]] {
  return refusal.kind === "call"
    ? [[`✗ \`${refusal.path}\` is named twice in this call`], ["help: name each path once"]]
    : [refusal.refused.map(refusedPathLine), refusal.refused.map(refusedPathHelp)];
}

/** The sections `phax handoff add` appends to. */
export type AddField = "delivered" | "decision" | "location" | "must-know";

/** One `phax handoff add` call. `names` is the comma-separated text `--names` was given. */
export interface AddCall {
  readonly field: AddField;
  readonly value: string;
  readonly why?: string | undefined;
  readonly names?: string | undefined;
}

/** A refused `add` call, with the sentence it prints. */
export interface AddRefusal {
  readonly kind: "call";
  readonly message: string;
}

const refusedAdd = (problem: string, help: string): Result.Result<PhaseHandoffDraft, AddRefusal> =>
  Result.fail({
    kind: "call",
    message: [`✗ ${problem}`, "  the draft is unchanged", `help: ${help}`].join("\n"),
  });

/**
 * The draft with the call's value appended to its section: `delivered`,
 * `decisions` (with `why`), `locations` (the value as the path, `names` split
 * on commas, each trimmed) or `mustKnow`. A decision without `why` and a
 * location without `names` or with an empty name are refused calls; `why` and
 * `names` are read only by the section that takes them.
 */
export function addToDraft(
  draft: PhaseHandoffDraft,
  call: AddCall,
): Result.Result<PhaseHandoffDraft, AddRefusal> {
  switch (call.field) {
    case "delivered":
      return Result.succeed({ ...draft, delivered: [...draft.delivered, call.value] });
    case "must-know":
      return Result.succeed({ ...draft, mustKnow: [...draft.mustKnow, call.value] });
    case "decision":
      if (call.why === undefined) {
        return refusedAdd(
          "`add decision` has no `--why`",
          "give the decision's reason with `--why <text>`",
        );
      }
      return Result.succeed({
        ...draft,
        decisions: [...draft.decisions, { decision: call.value, why: call.why }],
      });
    case "location": {
      if (call.names === undefined) {
        return refusedAdd(
          "`add location` has no `--names`",
          "give the names a reader uses there with `--names <a,b>`",
        );
      }
      const split = call.names.split(",").map((name) => name.trim());
      const names = nonEmpty(split);
      if (names === undefined || split.includes("")) {
        return refusedAdd(
          `\`--names ${JSON.stringify(call.names)}\` holds an empty name`,
          "give a name between each pair of commas in `--names`",
        );
      }
      return Result.succeed({
        ...draft,
        locations: [...draft.locations, { path: call.value, names }],
      });
    }
    default:
      return absurd(call.field);
  }
}

/** A deviation as `phax handoff deviations` lists it: `from` is a rename's old path. */
interface DeviationLine {
  readonly kind: string;
  readonly path: string;
  readonly from?: string | null | undefined;
}

/**
 * Each deviation on its own line, its kind padded to one column then its path
 * (a rename with `(from <old>)`), in the given order; then a blank line and
 * the paths as one JSON array, ready to paste.
 */
export function renderDeviationLines(deviations: ReadonlyArray<DeviationLine>): string {
  const width = Math.max(0, ...deviations.map((deviation) => deviation.kind.length)) + 2;
  const lines =
    deviations.length === 0
      ? ["(no deviations)"]
      : deviations.map(
          (deviation) =>
            `${deviation.kind.padEnd(width)}${deviation.path}${
              deviation.from === undefined || deviation.from === null
                ? ""
                : `  (from ${deviation.from})`
            }`,
        );
  const paths = deviations.map((deviation) => JSON.stringify(deviation.path)).join(", ");
  return [...lines, "", `[${paths}]`].join("\n");
}

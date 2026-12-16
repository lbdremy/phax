// The handoff judge: the one decision on a phase-handoff document, shared by
// `phax handoff check` and phax's own judgment after the handoff turn, so both
// give the same findings in the same order. It decodes the document strictly,
// listing every decoder issue, then compares the document with the phase's
// deviations by path alone: the draft's `deviations` list against the
// reconciliation's, and each deviation against the justifications' paths.
// Nothing written in a text field ever covers a deviation. Pure.
import { absurd, Result } from "effect";
import type { SchemaError } from "effect/Schema";
import type { Deviation } from "../../schemas/deviation.js";
import type { HandoffFindings } from "../../schemas/handoffFindings.js";
import { decodeCurrentPhaseHandoff } from "../../schemas/persisted.js";
import {
  decodePhaseHandoffDraft,
  type PhaseHandoffDraft,
  type PhaseHandoffFile,
} from "../../schemas/phaseHandoff.js";
import { refusalsOf } from "../../schemas/refusal/adapter.js";
import type { Refusal } from "../../schemas/refusal/model.js";
import { refusalMessage, refusalPath } from "../../schemas/refusal/render.js";

/** The handoff draft, relative to the phase worktree's root. */
export const HANDOFF_DRAFT_FILE = ".phax-context/handoff.json";

/** A handoff document as read: its text only when it is a regular file. */
export type DraftRead =
  | { readonly kind: "absent" }
  /** A symbolic link: never read. */
  | { readonly kind: "linked"; readonly target: string }
  /** A directory or a special file. */
  | { readonly kind: "not-a-file" }
  | { readonly kind: "text"; readonly text: string };

type DeviationKind = Deviation["kind"];

/** One reason a handoff document is refused, or one gap it leaves. */
export type HandoffFinding =
  /** The document could not be read as JSON: `file` is what it is called (the draft's path, a
   *  file argument as given, or `stdin`); `target` is a link's target, else null. */
  | {
      readonly kind: "file";
      readonly file: string;
      readonly problem: "missing" | "linked" | "not-a-file" | "not-json";
      readonly target: string | null;
    }
  /** A decoder issue at `field` (`mustKnow`, `deviationJustifications[1].why`; `""` for the
   *  document itself). */
  | { readonly kind: "field"; readonly field: string; readonly message: string }
  /** A deviation of the reconciliation that the document's `deviations` list leaves out. */
  | { readonly kind: "dropped"; readonly deviation: Deviation }
  /** The entry at `field` of the document's list names the reconciliation's `deviation` by its
   *  path, with another kind or old path (`listed`). */
  | {
      readonly kind: "changed";
      readonly field: string;
      readonly listed: Deviation;
      readonly deviation: Deviation;
    }
  /** The entry at `field` of the document's list is no deviation of the reconciliation, or
   *  names again a deviation the entry at `first` already names (else `first` is null). */
  | {
      readonly kind: "added";
      readonly field: string;
      readonly listed: Deviation;
      readonly first: string | null;
    }
  /** A deviation no justification names: its path, kind, and a rename's old path (else null). */
  | {
      readonly kind: "uncovered";
      readonly path: string;
      readonly deviation: DeviationKind;
      readonly from: string | null;
    }
  /** A justification path at `field` that is no deviation; `renamedTo` is the rename's new path
   *  when it is a rename's old path, else null. */
  | {
      readonly kind: "unknown";
      readonly field: string;
      readonly path: string;
      readonly renamedTo: string | null;
    }
  /** A deviation path named again at `field`, first named at `first`. */
  | {
      readonly kind: "twice";
      readonly field: string;
      readonly path: string;
      readonly deviation: DeviationKind;
      readonly first: string;
    };

/** What the judge makes of a document. */
export type HandoffJudgment =
  /** No document can be recorded: the decoder's findings, then, when the document reads as a
   *  draft (its `delivered` alone is empty), the list and coverage findings too. */
  | { readonly kind: "undecodable"; readonly findings: ReadonlyArray<HandoffFinding> }
  /** The document decodes. It carries the reconciliation's deviations, whatever its own list
   *  says; `findings` are the list and coverage findings, none when it is accepted. */
  | {
      readonly kind: "decoded";
      readonly document: PhaseHandoffFile;
      readonly findings: ReadonlyArray<HandoffFinding>;
    };

type FileFinding = Extract<HandoffFinding, { readonly kind: "file" }>;

type Parsed =
  | { readonly kind: "json"; readonly value: unknown }
  | { readonly kind: "refused"; readonly finding: FileFinding };

/** The JSON value of a document, or the finding that it has none. */
function parsed(read: DraftRead, file: string): Parsed {
  const refused = (problem: FileFinding["problem"], target: string | null = null): Parsed => ({
    kind: "refused",
    finding: { kind: "file", file, problem, target },
  });
  switch (read.kind) {
    case "absent":
      return refused("missing");
    case "linked":
      return refused("linked", read.target);
    case "not-a-file":
      return refused("not-a-file");
    case "text":
      try {
        return { kind: "json", value: JSON.parse(read.text) as unknown };
      } catch {
        return refused("not-json");
      }
    default:
      return absurd(read);
  }
}

/** A decoder refusal as a finding. An empty list (Effect reports its first item missing) and an
 *  empty string both read `must not be empty`; a key the format does not name reads `is an
 *  unknown key`, without listing the keys it names, so the line names that key alone. */
function fieldFinding(refusal: Refusal): HandoffFinding {
  const last = refusal.path.at(-1);
  if (refusal.kind === "missing" && last === 0 && refusal.message === undefined) {
    return {
      kind: "field",
      field: refusalPath(refusal.path.slice(0, -1), "bracketed"),
      message: "must not be empty",
    };
  }
  const field = refusalPath(refusal.path, "bracketed");
  if (refusal.kind === "unexpected") return { kind: "field", field, message: "is an unknown key" };
  if (refusal.kind === "filter" && refusal.actual === "") {
    return { kind: "field", field, message: "must not be empty" };
  }
  return { kind: "field", field, message: refusalMessage(refusal) };
}

/** Every decoder issue, in the decoder's order, each line once. */
function decoderFindings(error: SchemaError): ReadonlyArray<HandoffFinding> {
  const seen = new Set<string>();
  return refusalsOf(error)
    .map(fieldFinding)
    .filter((finding) => {
      const line = renderFindingLine(finding);
      if (seen.has(line)) return false;
      seen.add(line);
      return true;
    });
}

const sameDeviation = (a: Deviation, b: Deviation): boolean =>
  a.kind === b.kind &&
  a.path === b.path &&
  (a.kind === "renamed" ? b.kind === "renamed" && a.from === b.from : true);

/** The list and coverage findings of a document that reads as a draft, in order: dropped,
 *  changed, added, uncovered, then unknown and twice in document order. */
function coverageFindings(
  draft: Pick<PhaseHandoffDraft, "deviations" | "deviationJustifications">,
  deviations: ReadonlyArray<Deviation>,
): ReadonlyArray<HandoffFinding> {
  const byPath = new Map(deviations.map((deviation) => [deviation.path, deviation]));

  // The document's list against the reconciliation's: the first entry naming a path is matched.
  const firstListed = new Map<string, number>();
  draft.deviations.forEach((entry, index) => {
    if (!firstListed.has(entry.path)) firstListed.set(entry.path, index);
  });
  const dropped = deviations
    .filter((deviation) => !firstListed.has(deviation.path))
    .map((deviation): HandoffFinding => ({ kind: "dropped", deviation }));
  const changed: HandoffFinding[] = [];
  const added: HandoffFinding[] = [];
  draft.deviations.forEach((listed, index) => {
    const field = `deviations[${index}]`;
    const deviation = byPath.get(listed.path);
    const first = firstListed.get(listed.path);
    if (deviation === undefined) {
      added.push({ kind: "added", field, listed, first: null });
    } else if (first !== index) {
      added.push({ kind: "added", field, listed, first: `deviations[${first}]` });
    } else if (!sameDeviation(listed, deviation)) {
      changed.push({ kind: "changed", field, listed, deviation });
    }
  });

  // Coverage: only the justifications' paths count.
  const renamedTo = new Map(
    deviations.flatMap((deviation) =>
      deviation.kind === "renamed" ? [[deviation.from, deviation.path] as const] : [],
    ),
  );
  const firstNamed = new Map<string, string>();
  const named: HandoffFinding[] = [];
  draft.deviationJustifications.forEach((justification, index) => {
    justification.paths.forEach((path, position) => {
      const field = `deviationJustifications[${index}].paths[${position}]`;
      const deviation = byPath.get(path);
      if (deviation === undefined) {
        named.push({ kind: "unknown", field, path, renamedTo: renamedTo.get(path) ?? null });
        return;
      }
      const first = firstNamed.get(path);
      if (first === undefined) firstNamed.set(path, field);
      else named.push({ kind: "twice", field, path, deviation: deviation.kind, first });
    });
  });
  const uncovered = deviations
    .filter((deviation) => !firstNamed.has(deviation.path))
    .map((deviation): HandoffFinding => ({
      kind: "uncovered",
      path: deviation.path,
      deviation: deviation.kind,
      from: deviation.kind === "renamed" ? deviation.from : null,
    }));

  return [...dropped, ...changed, ...added, ...uncovered, ...named];
}

/**
 * Judges a handoff document against the phase's `deviations` (the
 * reconciliation's, never the document's own list). `file` is what the
 * document is called in a finding: the draft's path unless given. The
 * decoder's findings come first and alone when the document does not read
 * even as a draft; otherwise the list findings (dropped, changed, added), then
 * the uncovered deviations in the reconciliation's order, then the unknown
 * and twice-named paths in document order.
 */
export function judgeHandoff(
  read: DraftRead,
  deviations: ReadonlyArray<Deviation>,
  file: string = HANDOFF_DRAFT_FILE,
): HandoffJudgment {
  const json = parsed(read, file);
  if (json.kind === "refused") return { kind: "undecodable", findings: [json.finding] };
  const asDocument = decodeCurrentPhaseHandoff(json.value);
  if (Result.isSuccess(asDocument)) {
    return {
      kind: "decoded",
      document: { ...asDocument.success, deviations },
      findings: coverageFindings(asDocument.success, deviations),
    };
  }
  const decoder = decoderFindings(asDocument.failure);
  const asDraft = decodePhaseHandoffDraft(json.value);
  return {
    kind: "undecodable",
    findings: Result.isSuccess(asDraft)
      ? [...decoder, ...coverageFindings(asDraft.success, deviations)]
      : decoder,
  };
}

/** One gap of an accepted handoff, as phase-handoff-findings.json records it. */
type Gap = HandoffFindings["findings"][number];

/**
 * The gaps an accepted handoff is recorded with: its uncovered, unknown and
 * twice-named paths, in the judgment's order, each with its exact path and
 * kind. The list findings (dropped, changed, added) are no gaps: the recorded
 * document carries the reconciliation's deviations in place of the draft's
 * list.
 */
export function gapsOf(findings: ReadonlyArray<HandoffFinding>): Gap[] {
  return findings.flatMap((finding): Gap[] => {
    switch (finding.kind) {
      case "uncovered":
        return [
          {
            kind: "uncovered",
            path: finding.path,
            deviation: finding.deviation,
            message:
              finding.from === null
                ? "covered by no justification"
                : `covered by no justification (renamed from ${finding.from})`,
          },
        ];
      case "unknown":
        return [
          {
            kind: "unknown",
            path: finding.path,
            deviation: null,
            message:
              finding.renamedTo === null
                ? "not a deviation of this phase"
                : `not a deviation of this phase: old path of the rename to ${finding.renamedTo}`,
          },
        ];
      case "twice":
        return [
          {
            kind: "twice",
            path: finding.path,
            deviation: finding.deviation,
            message: `named again by ${finding.field}, first named by ${finding.first}`,
          },
        ];
      case "file":
      case "field":
      case "dropped":
      case "changed":
      case "added":
        return [];
      default:
        return absurd(finding);
    }
  });
}

/** A draft as read for `justify` and `add`: decoded, or the findings that refuse it. */
export type DraftReading =
  | { readonly kind: "draft"; readonly draft: PhaseHandoffDraft }
  | { readonly kind: "unreadable"; readonly findings: ReadonlyArray<HandoffFinding> };

/** Reads a draft as the commands that fill it do: strictly, `delivered` possibly empty. */
export function readDraft(read: DraftRead, file: string = HANDOFF_DRAFT_FILE): DraftReading {
  const json = parsed(read, file);
  if (json.kind === "refused") return { kind: "unreadable", findings: [json.finding] };
  const decoded = decodePhaseHandoffDraft(json.value);
  return Result.isSuccess(decoded)
    ? { kind: "draft", draft: decoded.success }
    : { kind: "unreadable", findings: decoderFindings(decoded.failure) };
}

/** A path as a finding names it, in backticks. */
const ticked = (path: string): string => `\`${path}\``;

/** A deviation as a finding names it: its path, then its kind (a rename's old path). */
function described(deviation: Deviation): string {
  return `${ticked(deviation.path)} (${kindWords(deviation)})`;
}

function kindWords(deviation: Deviation): string {
  return deviation.kind === "renamed" ? `renamed from ${ticked(deviation.from)}` : deviation.kind;
}

function fileLine(finding: FileFinding): string {
  switch (finding.problem) {
    case "missing":
      return `${finding.file}: is missing`;
    case "linked":
      return `${finding.file}: is a symbolic link to ${ticked(finding.target ?? "?")}, which phax does not read`;
    case "not-a-file":
      return `${finding.file}: is not a regular file`;
    case "not-json":
      return `${finding.file}: is not JSON`;
    default:
      return absurd(finding.problem);
  }
}

/** The line a finding prints as, the same in `phax handoff check` and after the handoff turn. */
export function renderFindingLine(finding: HandoffFinding): string {
  switch (finding.kind) {
    case "file":
      return fileLine(finding);
    case "field":
      return `${finding.field === "" ? "the document" : finding.field}: ${finding.message}`;
    case "dropped":
      return `deviations: ${described(finding.deviation)} was dropped from the list, so list it as the reconciliation does`;
    case "changed":
      return `${finding.field}: ${ticked(finding.listed.path)} was changed to ${kindWords(finding.listed)}, but the reconciliation lists it as ${kindWords(finding.deviation)}`;
    case "added":
      return finding.first === null
        ? `${finding.field}: ${described(finding.listed)} was added to the list, but it is not a deviation of this phase`
        : `${finding.field}: ${described(finding.listed)} is listed twice, because ${finding.first} already lists it`;
    case "uncovered":
      return `deviation ${ticked(finding.path)} (${finding.from === null ? finding.deviation : `renamed from ${ticked(finding.from)}`}) is covered by no justification`;
    case "unknown":
      return finding.renamedTo === null
        ? `${finding.field}: ${ticked(finding.path)} is not a deviation of this phase`
        : `${finding.field}: ${ticked(finding.path)} is not a deviation of this phase, because it is the old path of the rename to ${ticked(finding.renamedTo)}, so name ${ticked(finding.renamedTo)}`;
    case "twice":
      return `${finding.field}: ${ticked(finding.path)} is also named by ${finding.first}`;
    default:
      return absurd(finding);
  }
}

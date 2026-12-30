import type { AnyShapeComplianceReview } from "../../schemas/complianceReview.js";
import type { HandoffFindings } from "../../schemas/handoffFindings.js";
import type { PhaseHandoff } from "../../schemas/phaseHandoff.js";
import type { RecordedSurface } from "../../schemas/surface.js";
import {
  LEFT_OUT_LABELS,
  type LeftOutReview,
  type LeftOutStep,
  leftOutReviews,
} from "../finish/resolveFinish.js";
import { prPhaseStopSuffix, type ReviewedPhase } from "../interactive/reviewedPhases.js";
import { reviewWords } from "../nextSteps/findingSteps.js";
import { commandLine } from "../nextSteps/render.js";
import { onOneLine } from "../reportText.js";
import { codeSpan, withoutMentions } from "./markdownSafe.js";
import { renderPrFindingsSection, splitPrFindings, type PrFindings } from "./prFindings.js";
import { renderPlanRef, renderPrFooter, type PrFooterInput } from "./prFooter.js";
import { renderReviewNotesSection, type ReviewNoteGroup } from "../review/reviewNotes.js";

// GitHub PR bodies cap at ~65536 bytes. We use a safe margin below that limit.
export const PR_BODY_MAX_BYTES = 60000;

const SHORTENED_NOTE =
  "\n\n---\n\n*This description was shortened to fit GitHub's limit. " +
  "The review handoff named under Full detail lists every entry.*";

/**
 * The release that first recorded a phase's handoff as a `phase-handoff`
 * document: a handoff without one was written by an earlier phax, and its
 * deviations were never checked.
 */
const STRUCTURED_HANDOFF_RELEASE = "0.47.0";

/** One gap an accepted handoff was recorded with, as phase-handoff-findings.json holds it. */
export type HandoffGap = HandoffFindings["findings"][number];

/**
 * What a phase's handoff tells its readers: the accepted document with the
 * gaps it was accepted with (none when the phase has no findings file), the
 * deviation count of a handoff an earlier release wrote as Markdown alone
 * (`legacy`, never checked), a phase-handoff.json that is there but does not
 * read (`unreadable`), or nothing (no handoff phax reads, or a person's
 * handoff at a declared stop).
 */
export type PhaseHandoffFacts =
  | {
      readonly kind: "structured";
      readonly document: PhaseHandoff;
      readonly gaps: ReadonlyArray<HandoffGap>;
    }
  | { readonly kind: "legacy"; readonly deviations: number }
  | { readonly kind: "unreadable" }
  | { readonly kind: "none" };

/** A phase's handoff facts, by phase. */
export interface PhaseHandoffEntry {
  readonly phaseId: string;
  readonly handoff: PhaseHandoffFacts;
}

/**
 * The line the PR body lists under its handoff gaps for a phase whose
 * phase-handoff.json does not read: none of its deviations was checked.
 */
function renderUnreadableHandoff(phaseId: string): string {
  return `- ${phaseId} · \`phase-handoff.json\` does not read: its deviations were not checked`;
}

/**
 * One gap as the PR body and the review handoff list it: its exact path, its
 * deviation's kind (`unknown` for a path that is no deviation of the phase),
 * its phase and phax's message.
 */
export function renderHandoffGap(phaseId: string, gap: HandoffGap): string {
  const kind = gap.deviation ?? gap.kind;
  return `- ${codeSpan(onOneLine(gap.path))} — ${kind} in ${phaseId}: ${onOneLine(gap.message)}`;
}

/** How a phase ended, as the PR body counts it. */
type PrBodyPhaseStatus = "passed" | "skipped" | "unfinished";

/** The decoded run facts the short PR body is built from. */
export interface ShortPrBodyInput {
  // The run's qualified name (`<namespace>.<name>`) and its short name.
  readonly qualifiedName: string;
  readonly shortName: string;
  // The one-line fragment of source-spec-outcome.md, when the run states one.
  readonly sourceSpecOutcome: string | undefined;
  readonly gateProfileId: string | undefined;
  // In plan order.
  readonly phases: ReadonlyArray<{
    readonly phaseId: string;
    readonly title: string;
    readonly status: PrBodyPhaseStatus;
    // How the phase stopped for a person, or null when it never did.
    readonly stop: ReviewedPhase | null;
  }>;
  readonly verifiedSurfaces: readonly RecordedSurface[];
  readonly compliance:
    | { readonly kind: "reviewed"; readonly review: AnyShapeComplianceReview }
    | { readonly kind: "not-reviewed" };
  // Every finding of the run as `phax finding list` reads it, or why it could not be read.
  readonly findings: PrFindings;
  // Each phase's handoff facts; a phase not listed has none.
  readonly phaseHandoffs: ReadonlyArray<PhaseHandoffEntry>;
  readonly reviewNoteGroups: ReadonlyArray<ReviewNoteGroup>;
  readonly runFolder: { readonly path: string; readonly homeDir: string };
  readonly records: "configured" | "not-configured";
  // The footer's facts; the summary's Plan fact renders the same plan ref.
  readonly footer: PrFooterInput;
  // The finish the run recorded, absent for a run an earlier phax started, which recorded none.
  readonly finish?: RunFinish | undefined;
  readonly maxBytes?: number;
}

/** What the body reads of a run's finish: its id, null without one, and the steps it left out. */
interface RunFinish {
  readonly id: string | null;
  readonly leftOut: readonly LeftOutStep[];
}

export interface ShortPrBody {
  readonly body: string;
  readonly shortened: boolean;
}

// How many entries of each cuttable list the body keeps.
interface Keep {
  readonly gaps: number;
  readonly justified: number;
  readonly attentionPoints: number;
  readonly openFindings: number;
  readonly deferredFindings: number;
  readonly notes: number;
}

// The order the lists are cut in when the body is over its cap.
const CUT_ORDER: ReadonlyArray<keyof Keep> = [
  "gaps",
  "justified",
  "attentionPoints",
  "deferredFindings",
  "openFindings",
  "notes",
];

/**
 * The pull request description of a run: a run summary, one line per phase,
 * what needs a person's review, the review notes and where the full review
 * handoff lives, then the phax footer. The Review findings section follows
 * Needs your review. Every deviation count, justification and gap comes from
 * the phases' handoff documents, never from matching paths in text. Over
 * `maxBytes`, it cuts the handoff gaps first, then the justified deviations,
 * then attention points, then deferred findings, then open findings, then
 * review notes, and says so just before the footer, which is never cut. The
 * findings' count line is never cut.
 */
export function buildShortPrBody(input: ShortPrBodyInput): ShortPrBody {
  const maxBytes = input.maxBytes ?? PR_BODY_MAX_BYTES;
  const handoffs = phaseHandoffsInOrder(input);
  const gapLines = handoffs.flatMap(({ phaseId, handoff }) =>
    handoff.kind === "structured"
      ? handoff.gaps.map((gap) => renderHandoffGap(phaseId, gap))
      : handoff.kind === "unreadable"
        ? [renderUnreadableHandoff(phaseId)]
        : [],
  );
  const justifiedLines = renderJustifiedLines(handoffs);
  const attentionPoints =
    input.compliance.kind === "reviewed" ? input.compliance.review.attentionPoints : [];
  const split = splitPrFindings(input.findings.kind === "read" ? input.findings.findings : []);
  const noteCount = input.reviewNoteGroups.reduce((n, g) => n + g.notes.length, 0);

  const notReviewed = renderNotReviewed(input);
  const head = [
    renderSummary(input),
    ...(notReviewed === null ? [] : [notReviewed]),
    renderPhases(input),
  ];
  const fullDetail = renderFullDetail(input);
  const footer = renderPrFooter(input.footer);
  const render = (keep: Keep, shortened: boolean): string => {
    const sections = [
      ...head,
      renderNeedsYourReview(input, gapLines, justifiedLines, keep),
      renderPrFindingsSection(
        input.findings,
        { open: keep.openFindings, deferred: keep.deferredFindings },
        input.shortName,
      ),
      ...(input.reviewNoteGroups.length > 0
        ? [renderNotes(input.reviewNoteGroups, keep.notes, noteCount)]
        : []),
      fullDetail,
    ];
    return `${sections.join("\n\n")}${shortened ? SHORTENED_NOTE : ""}\n\n${footer}`;
  };
  const fits = (keep: Keep): boolean => Buffer.byteLength(render(keep, true), "utf8") <= maxBytes;

  const totals: Keep = {
    gaps: gapLines.length,
    justified: justifiedLines.length,
    attentionPoints: attentionPoints.length,
    openFindings: split.open.length,
    deferredFindings: split.deferred.length,
    notes: noteCount,
  };
  const full = render(totals, false);
  if (Buffer.byteLength(full, "utf8") <= maxBytes) {
    return { body: full, shortened: false };
  }

  // Each stage runs only when emptying the lists before it was not enough.
  // When even no note fits, the never-cut sections alone exceed the cap and
  // the fully cut body is returned as it is.
  let keep = totals;
  for (const stage of CUT_ORDER) {
    const emptied: Keep = { ...keep, [stage]: 0 };
    if (fits(emptied)) {
      const kept = largestFitting(totals[stage], (n) => fits({ ...emptied, [stage]: n }));
      return { body: render({ ...emptied, [stage]: kept }, true), shortened: true };
    }
    keep = emptied;
  }
  return { body: render(keep, true), shortened: true };
}

// The largest n in [0, total] for which `fits(n)` holds, or -1 when none
// does. Body size grows with each kept entry, so `fits` is monotone.
function largestFitting(total: number, fits: (n: number) => boolean): number {
  let lo = -1;
  let hi = total;
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo + 1) / 2);
    if (fits(mid)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// The handoff facts of the run's phases, in plan order; a phase without
// facts is left out.
function phaseHandoffsInOrder(input: ShortPrBodyInput): ReadonlyArray<PhaseHandoffEntry> {
  return input.phases.flatMap(({ phaseId }) => {
    const listed = input.phaseHandoffs.find((h) => h.phaseId === phaseId);
    return listed === undefined ? [] : [listed];
  });
}

function counted(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

// One line per justification of each structured handoff, in plan order, then
// one line per legacy phase with a deviation, whose deviations were never
// checked.
function renderJustifiedLines(handoffs: ReadonlyArray<PhaseHandoffEntry>): string[] {
  const justified = handoffs.flatMap(({ phaseId, handoff }) =>
    handoff.kind === "structured"
      ? handoff.document.deviationJustifications.map(
          ({ paths, why }) =>
            `- ${phaseId} · ${counted(paths.length, "path", "paths")} — ${withoutMentions(onOneLine(why))}`,
        )
      : [],
  );
  const unchecked = handoffs.flatMap(({ phaseId, handoff }) =>
    handoff.kind === "legacy" && handoff.deviations > 0
      ? [
          `- ${phaseId} · ${counted(handoff.deviations, "path", "paths")} — not checked: handoff written before phax ${STRUCTURED_HANDOFF_RELEASE}`,
        ]
      : [],
  );
  return [...justified, ...unchecked];
}

function renderSummary(input: ShortPrBodyInput): string {
  const plan = renderPlanRef(input.footer.plan);
  const gateProfile = input.gateProfileId !== undefined ? `\`${input.gateProfileId}\`` : "(none)";
  const withheld = input.footer.plan.kind === "withheld";
  const spec = withheld ? undefined : input.sourceSpecOutcome?.trim();
  const passed = input.phases.filter((p) => p.status === "passed").length;
  const surfaces = input.verifiedSurfaces.length > 0 ? input.verifiedSurfaces.join(", ") : "none";
  const compliance =
    input.compliance.kind === "reviewed" ? input.compliance.review.verdict : "not reviewed";
  const lines = [
    `**Run** \`${input.qualifiedName}\`${withheld ? "" : ` · **Plan** ${plan}`} · **Gate profile** ${gateProfile}`,
    ...(spec !== undefined && spec !== "" ? [`**Spec** ${spec}`] : []),
    `**Phases** ${passed}/${input.phases.length} passed · **Verified surfaces** ${surfaces}`,
    `**Compliance** ${compliance}`,
  ];
  // A trailing backslash is a Markdown hard break: one summary fact per line.
  return lines.join("\\\n");
}

/** Whether the body already shows the result of the review: a compliance review that ran, or a
 *  code review finding it lists. */
function bodyShowsReview(input: ShortPrBodyInput, review: LeftOutReview): boolean {
  if (review === "compliance-review") return input.compliance.kind === "reviewed";
  return (
    input.findings.kind === "read" &&
    input.findings.findings.some(({ source }) => source === "code-review")
  );
}

/**
 * One quoted note per review the run's finish left out whose result the body does not show, with
 * the command that runs it; null for a run without a finish, or whose finish left no review out.
 */
function renderNotReviewed(input: ShortPrBodyInput): string | null {
  const finish = input.finish;
  if (finish === undefined || finish.id === null) return null;
  const id = finish.id;
  const notes = leftOutReviews(finish.leftOut)
    .filter((review) => !bodyShowsReview(input, review))
    .map(
      (review) =>
        `> Not reviewed: ${LEFT_OUT_LABELS[review]} (finish ${codeSpan(id)} turned it off). ` +
        `Run ${codeSpan(commandLine(["phax", ...reviewWords(review, input.shortName)]))} to review it.`,
    );
  // A blank quoted line keeps two notes as two paragraphs of one quote.
  return notes.length === 0 ? null : notes.join("\n>\n");
}

function renderPhases(input: ShortPrBodyInput): string {
  const lines = input.phases.map(({ phaseId, title, status, stop }) => {
    const head = `- \`${phaseId}\` ${title} — `;
    if (status === "skipped") return `${head}skipped`;
    const verdict =
      input.compliance.kind === "reviewed"
        ? (input.compliance.review.perPhase.find((p) => p.phaseId === phaseId)?.verdict ??
          "not reviewed")
        : "not reviewed";
    const handoff = input.phaseHandoffs.find((h) => h.phaseId === phaseId)?.handoff;
    const count = handoff === undefined ? null : handoffCount(handoff);
    const counts = count === null ? "" : ` · ${count}`;
    return `${head}${verdict}${counts}${stop === null ? "" : prPhaseStopSuffix(stop)}`;
  });
  return ["## Phases", lines.join("\n")].join("\n\n");
}

// A phase line's handoff counts, read from its handoff alone; null for a
// phase without a handoff phax reads.
function handoffCount(handoff: PhaseHandoffFacts): string | null {
  if (handoff.kind === "none") return null;
  if (handoff.kind === "unreadable") return "handoff unreadable";
  if (handoff.kind === "legacy") {
    return handoff.deviations === 0
      ? "no deviation"
      : `${counted(handoff.deviations, "deviation", "deviations")}, not checked`;
  }
  const deviations = handoff.document.deviations.length;
  const gaps = handoff.gaps.length;
  // A justified path that is no deviation is a gap: never hidden by `no deviation`.
  if (deviations === 0 && gaps === 0) return "no deviation";
  return [
    counted(deviations, "deviation", "deviations"),
    counted(handoff.document.deviationJustifications.length, "justification", "justifications"),
    counted(gaps, "gap", "gaps"),
  ].join(", ");
}

function renderNeedsYourReview(
  input: ShortPrBodyInput,
  gapLines: readonly string[],
  justifiedLines: readonly string[],
  keep: Keep,
): string {
  const parts = ["## Needs your review"];
  if (input.compliance.kind === "reviewed") {
    parts.push(
      "### Compliance attention points",
      renderCutList(
        // One bullet each: a line break inside a point would end the list.
        onOneLine(input.compliance.review.attentionPoints).map((p) => `- ${withoutMentions(p)}`),
        keep.attentionPoints,
        ["attention point", "attention points"],
      ),
    );
  }
  parts.push(
    "### Handoff gaps",
    renderCutList(gapLines, keep.gaps, ["handoff gap", "handoff gaps"]),
    "### Justified deviations",
    renderCutList(justifiedLines, keep.justified, ["justification", "justifications"]),
  );
  return parts.join("\n\n");
}

// The first `kept` items, then one line counting the cut ones; `None.` when
// the list was empty to begin with.
function renderCutList(
  items: readonly string[],
  kept: number,
  noun: readonly [singular: string, plural: string],
): string {
  if (items.length === 0) return "None.";
  const lines = items.slice(0, kept);
  const cut = items.length - lines.length;
  if (cut > 0) lines.push(countLine(cut, noun));
  return lines.join("\n");
}

function countLine(cut: number, [singular, plural]: readonly [string, string]): string {
  return `- …and ${cut} more ${cut === 1 ? singular : plural}`;
}

// The review handoff's own rendering of the notes; when shortened, the first
// `kept` notes in render order (a group left without notes is dropped), then
// one line counting the cut ones. The heading and intro always stay.
function renderNotes(groups: ReadonlyArray<ReviewNoteGroup>, kept: number, total: number): string {
  if (kept >= total) return renderReviewNotesSection(groups);
  const keptGroups: ReviewNoteGroup[] = [];
  let left = kept;
  for (const group of groups) {
    if (left === 0) break;
    const notes = group.notes.slice(0, left);
    left -= notes.length;
    keptGroups.push({ owner: group.owner, notes });
  }
  const separator = keptGroups.length > 0 ? "\n" : "\n\n";
  return `${renderReviewNotesSection(keptGroups)}${separator}${countLine(total - kept, ["review note", "review notes"])}`;
}

function renderFullDetail(input: ShortPrBodyInput): string {
  const handoffPath = `${tildePath(input.runFolder.path, input.runFolder.homeDir)}/review-handoff.md`;
  const lines = [
    "## Full detail",
    "The full review handoff (file reconciliation, phase handoffs, compliance review) is in " +
      `the run folder on the machine that ran it: \`${handoffPath}\`. ` +
      `\`phax review-handoff ${input.shortName}\` writes it again.`,
  ];
  if (input.records === "configured") {
    lines.push(
      "A phase commit's prompt, diff, gates and handoff: `phax records explain <commit>`.",
    );
  }
  return lines.join("\n\n");
}

// `path` with the home directory written as `~`, when it lies inside it.
function tildePath(path: string, homeDir: string): string {
  if (path === homeDir) return "~";
  if (path.startsWith(`${homeDir}/`)) return `~${path.slice(homeDir.length)}`;
  return path;
}

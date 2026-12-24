import { Array as Arr, Result } from "effect";
import { slugifyShortName } from "../branded.js";
import { PlanValidationError } from "../errors.js";
import type { DisplayedPhaxPlan, ExtractedPhaxPlan, PhaxPlan } from "../../schemas/phaxPlan.js";
import { readPlanGateProfile } from "./parsePlanMarkdown.js";
import { parsePhaseHeading } from "../text/whitespace.js";
import { phaseHeadingSources } from "./sections.js";

export interface FinalizeResult {
  readonly plan: PhaxPlan;
  readonly warnings: string[];
  readonly detectedAnchors: string[];
}

/** A plan finalized for display only: the run carries no gate profile. */
export interface DisplayedFinalizeResult {
  readonly plan: Omit<PhaxPlan, "run"> & { readonly run: Omit<PhaxPlan["run"], "gateProfile"> };
  readonly warnings: string[];
  readonly detectedAnchors: string[];
}

type PhaseHeadings = ReturnType<typeof phaseHeadingSources>;

// Derive each phase title from its plan.md heading rather than asking the model
// to round-trip it through JSON. A `"` in a title would otherwise derail the
// extraction model into malformed output. Only the root-level phase headings
// count, read as written: a heading-shaped line inside a fenced code block or an
// HTML block is not a phase heading and never renames a phase.
function parsePhaseTitles(headings: PhaseHeadings): Map<string, string> {
  const titles = new Map<string, string>();
  for (const { source } of headings) {
    const heading = parsePhaseHeading(source);
    if (heading === null) continue;
    const id = heading.id.toLowerCase();
    const title = heading.title.trim();
    if (title.length > 0) titles.set(id, title);
  }
  return titles;
}

/**
 * Pure post-processing of a validated LLM extraction. Derives titles from
 * headings, slugifies shortName, sets branch, sets the run's gate profile to
 * the one plan.md declares, detects anchors, and collects warnings. Returns
 * Left<PlanValidationError> if any phase lacks a title heading, or if plan.md
 * declares no gate profile or more than one; the caller is responsible for
 * raising Left to an Effect failure.
 */
export function finalizeExtractedPlan(
  extracted: ExtractedPhaxPlan,
  planMd: string,
): Result.Result<FinalizeResult, PlanValidationError> {
  return Result.flatMap(finalizeDisplayedPlan(extracted, planMd), (displayed) => {
    // The run's gate profile is phax's own reading of the plan's `## Gate
    // profile` section, whatever the extracted value says: on the fallback path
    // the model is never asked for it.
    const gateProfile = readPlanGateProfile(planMd);
    if (Result.isFailure(gateProfile)) return Result.fail(gateProfile.failure);
    return Result.succeed({
      ...displayed,
      plan: { ...displayed.plan, run: { ...displayed.plan.run, gateProfile: gateProfile.success } },
    });
  });
}

/**
 * `finalizeExtractedPlan` for the commands that only show a plan: the same
 * titles, short name, branch, anchors and warnings, and no gate profile.
 */
export function finalizeDisplayedPlan(
  extracted: DisplayedPhaxPlan,
  planMd: string,
): Result.Result<DisplayedFinalizeResult, PlanValidationError> {
  // The ids of the root-level `## phase-NN` headings, as the parser recognises them: a
  // `## phase-NN` written mid-line, inside a list or in a code block is not a phase heading.
  const headings = phaseHeadingSources(planMd);
  const phaseTitles = parsePhaseTitles(headings);
  const missingTitle = extracted.phases.filter((p) => {
    const t = phaseTitles.get(p.id);
    return t === undefined || t.length === 0;
  });
  if (missingTitle.length > 0) {
    return Result.fail(
      new PlanValidationError({
        message: [
          `plan.md gives no title for ${missingTitle.map((p) => `\`${p.id}\``).join(", ")}`,
          "  each phase needs a `## <phase-id> — <title> {#anchor}` heading",
        ].join("\n"),
      }),
    );
  }

  const phasesWithTitles = Arr.map(extracted.phases, (p) => ({
    ...p,
    // Every phase has a title here: one missing is refused above.
    title: phaseTitles.get(p.id) ?? "",
  }));

  const shortName =
    slugifyShortName(extracted.run.shortName) || slugifyShortName(extracted.run.title) || "run";

  const plan: DisplayedFinalizeResult["plan"] = {
    run: {
      shortName,
      title: extracted.run.title,
      branch: `phax/${shortName}`,
      requiredCommands: extracted.run.requiredCommands,
    },
    phases: phasesWithTitles,
  };

  const detectedAnchors = headings.map((h) => h.phaseId);
  const warnings: string[] = [];

  if (detectedAnchors.length > 0 && plan.phases.length !== detectedAnchors.length) {
    warnings.push(
      `plan.md has ${detectedAnchors.length} detected phase anchor(s) but ${plan.phases.length} phase(s) were extracted.`,
    );
  }

  for (const phase of plan.phases) {
    const anchorPhaseId = phase.planMarkdownAnchor.match(/phase-\d{2}/i)?.[0]?.toLowerCase();
    if (anchorPhaseId && !detectedAnchors.includes(anchorPhaseId)) {
      warnings.push(
        `Phase "${phase.id}" references anchor "${phase.planMarkdownAnchor}" not found in plan.md.`,
      );
    }
  }

  return Result.succeed({ plan, warnings, detectedAnchors });
}

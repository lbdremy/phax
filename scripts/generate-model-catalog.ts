// Generates two marker-delimited regions of the phax-planning skill: the
// model-catalog table from DEFAULT_PROVIDER_CONFIG, and the phase model policy
// bullets from PHASE_MODEL_POLICY. Both modes first refuse a policy that names
// a model or effort the catalog does not list, and write nothing.
// Run with: pnpm gen:model-catalog
// Check for drift: pnpm gen:model-catalog -- --check
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { DEFAULT_PROVIDER_CONFIG } from "../src/domain/routing/defaults.js";
import {
  PHASE_MODEL_POLICY,
  phaseModelPolicyFindings,
  type PhaseModelPolicy,
} from "../src/domain/routing/phaseModelPolicy.js";
import type { ProviderConfig } from "../src/schemas/providerConfig.js";

export const BEGIN_MARKER = "<!-- BEGIN generated: model-catalog -->";
export const END_MARKER = "<!-- END generated: model-catalog -->";
export const BEGIN_POLICY_MARKER = "<!-- BEGIN generated: phase-model-policy -->";
export const END_POLICY_MARKER = "<!-- END generated: phase-model-policy -->";

/** A marker pair delimiting one generated region, labelled for errors. */
interface RegionMarkers {
  readonly begin: string;
  readonly end: string;
  readonly label: string;
}

const CATALOG_MARKERS: RegionMarkers = {
  begin: BEGIN_MARKER,
  end: END_MARKER,
  label: "Model catalog",
};

export const POLICY_MARKERS: RegionMarkers = {
  begin: BEGIN_POLICY_MARKER,
  end: END_POLICY_MARKER,
  label: "Phase model policy",
};

const SKILL_FILES = [".claude/skills/phax-planning/SKILL.md"];

/**
 * Render the catalog table from a ProviderConfig. Rows are grouped in the
 * order providers and families appear in the config — no sorting applied so
 * the output is stable and reproducible.
 */
export function renderCatalogTable(providerConfig: ProviderConfig): string {
  const rows: string[] = ["| ID | Family | Status | Efforts |", "| --- | --- | --- | --- |"];

  for (const providerEntry of Object.values(providerConfig.providers)) {
    const families = providerEntry.families;
    if (!families) continue;
    for (const [family, familyEntry] of Object.entries(families)) {
      for (const entry of familyEntry.models) {
        const effortsStr = entry.efforts.map((e) => `\`${e}\``).join(" \\| ");
        rows.push(`| \`${entry.id}\` | \`${family}\` | ${entry.status} | ${effortsStr} |`);
      }
    }
  }

  return rows.join("\n");
}

/**
 * Render the phase model policy as the three bullets of the skill's
 * "Choosing a model and effort" section, ids interpolated from the policy.
 */
export function renderPhaseModelPolicy(policy: PhaseModelPolicy): string {
  const { defaultAssignment, stronger, lighter } = policy;
  return [
    `- Default: \`${defaultAssignment.model}\` at \`${defaultAssignment.effort}\`.`,
    `- Stronger (a higher effort, or \`${stronger.model}\`): the phase must design something no code in the repository shows yet — a new state machine, an adapter to a system the code does not reach yet, a choice that crosses several parts of the architecture.`,
    `- Lighter (\`${lighter.model}\`): the phase reproduces a pattern the code already holds, and a configured gate checks it.`,
  ].join("\n");
}

/**
 * Rewrite the region between `markers` (the catalog markers by default) in
 * `content` with `tableContent`. Throws when either marker is absent.
 */
export function rewriteMarkerRegion(
  content: string,
  tableContent: string,
  markers: RegionMarkers = CATALOG_MARKERS,
): string {
  const beginIdx = content.indexOf(markers.begin);
  const endIdx = content.indexOf(markers.end);
  if (beginIdx === -1 || endIdx === -1) {
    throw new Error(
      `${markers.label} markers not found — add ${markers.begin} / ${markers.end} to the file first`,
    );
  }
  const before = content.slice(0, beginIdx + markers.begin.length);
  const after = content.slice(endIdx);
  return `${before}\n${tableContent}\n${after}`;
}

/**
 * Returns true when the committed region between `markers` (the catalog
 * markers by default) does not match `tableContent` (i.e. the file is stale
 * and needs regenerating).
 */
export function hasStaleRegion(
  content: string,
  tableContent: string,
  markers: RegionMarkers = CATALOG_MARKERS,
): boolean {
  const beginIdx = content.indexOf(markers.begin);
  const endIdx = content.indexOf(markers.end);
  if (beginIdx === -1 || endIdx === -1) return true;
  const current = content.slice(beginIdx + markers.begin.length, endIdx);
  return current !== `\n${tableContent}\n`;
}

// Anchor used when the file has not yet been migrated to the marker format.
// The generator replaces the entire block from this heading through the end of
// the "## Effort values" section with the marker-delimited catalog section.
const LEGACY_START = "## Model IDs\n";
const LEGACY_END = "\n\n## Required commands declaration";
const CATALOG_HEADING = "## Model catalog\n\n";

/**
 * Apply the catalog table to `content`. If markers already exist, delegates to
 * `rewriteMarkerRegion`. When the file still has the legacy hand-maintained
 * sections (## Model IDs / ## Effort values), replaces those with the
 * marker-delimited catalog block. Throws when neither the markers nor the
 * legacy anchor are found.
 */
export function applyToContent(content: string, tableContent: string): string {
  if (content.includes(BEGIN_MARKER)) {
    return rewriteMarkerRegion(content, tableContent);
  }
  const startIdx = content.indexOf(LEGACY_START);
  const endIdx = content.indexOf(LEGACY_END);
  if (startIdx === -1 || endIdx === -1) {
    throw new Error(
      `Cannot locate model catalog section in file — add ${BEGIN_MARKER} / ${END_MARKER} markers or restore the legacy ## Model IDs heading`,
    );
  }
  const markerBlock = `${CATALOG_HEADING}${BEGIN_MARKER}\n${tableContent}\n${END_MARKER}`;
  return content.slice(0, startIdx) + markerBlock + content.slice(endIdx);
}

// ─── Phase-04 prose patches ──────────────────────────────────────────────────
// This one-time prose update is applied (idempotently) when running without
// --check. It wires the phax-planning prose to the catalog/equivalence model
// that replaced the tier scale. The model-routing skill
// (.claude/skills/model-routing/SKILL.md) is hand-maintained: this script
// neither writes nor checks it.

const PLANNING_SKILL_CATALOG_INTRO =
  `## Model catalog\n\n` +
  `Each entry below is a versioned model id from the provider catalog with its effort set and status. ` +
  `Plan phases reference concrete model ids (e.g. \`claude-sonnet-4-6\`); phax resolves them natively ` +
  `when the execution provider serves the same family, or translates through the Claude-hub equivalence ` +
  `table otherwise. The catalog is the source of truth — the run-start preflight rejects any phase ` +
  `whose id or effort is not listed here.\n\n`;

const OLD_PLANNING_CATALOG_HEADING = `## Model catalog\n\n<!-- BEGIN generated: model-catalog -->`;
const NEW_PLANNING_CATALOG_SECTION =
  PLANNING_SKILL_CATALOG_INTRO + `<!-- BEGIN generated: model-catalog -->`;

function applyPlanningSkillProse(content: string): string {
  if (!content.includes(OLD_PLANNING_CATALOG_HEADING)) return content;
  return content.replace(OLD_PLANNING_CATALOG_HEADING, NEW_PLANNING_CATALOG_SECTION);
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
  const checkMode = process.argv.includes("--check");
  const repoRoot = join(fileURLToPath(import.meta.url), "../..");

  const findings = phaseModelPolicyFindings(PHASE_MODEL_POLICY, DEFAULT_PROVIDER_CONFIG);
  if (findings.length > 0) {
    for (const finding of findings) console.error(`✗ phase model policy: ${finding}`);
    process.exit(1);
  }

  const tableContent = renderCatalogTable(DEFAULT_PROVIDER_CONFIG);
  const policyContent = renderPhaseModelPolicy(PHASE_MODEL_POLICY);

  let stale = false;
  for (const relPath of SKILL_FILES) {
    const filePath = join(repoRoot, relPath);
    const content = readFileSync(filePath, "utf8");

    if (checkMode) {
      if (hasStaleRegion(content, tableContent)) {
        console.error(`Stale model catalog in ${relPath} — run: pnpm gen:model-catalog`);
        stale = true;
      }
      if (hasStaleRegion(content, policyContent, POLICY_MARKERS)) {
        console.error(`Stale phase-model-policy block in ${relPath} — run: pnpm gen:model-catalog`);
        stale = true;
      }
    } else {
      // Apply prose patches first (idempotent), then the catalog table and the
      // phase model policy.
      const withProse = applyPlanningSkillProse(content);
      const withCatalog = applyToContent(withProse, tableContent);
      const updated = rewriteMarkerRegion(withCatalog, policyContent, POLICY_MARKERS);
      if (updated !== content) {
        writeFileSync(filePath, updated, "utf8");
        console.log(`Updated: ${relPath}`);
      } else {
        console.log(`Already up to date: ${relPath}`);
      }
    }
  }

  if (stale) process.exit(1);
}

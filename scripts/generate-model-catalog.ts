// Generates two marker-delimited regions, each in its own file: the model-catalog
// table from DEFAULT_PROVIDER_CONFIG in the planning contract
// (.claude/skills/phax-planning/SKILL.md), and the phase model policy bullets
// from PHASE_MODEL_POLICY in the default planning doctrine
// (.claude/skills/phax-planning-doctrine/SKILL.md). Both modes first refuse a
// policy that names a model or effort the catalog does not list, and a region
// whose markers sit in the other file, and write nothing.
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

/** A marker pair delimiting one generated region: its name, and a label for errors. */
interface RegionMarkers {
  readonly name: string;
  readonly begin: string;
  readonly end: string;
  readonly label: string;
}

export const CATALOG_MARKERS: RegionMarkers = {
  name: "model-catalog",
  begin: BEGIN_MARKER,
  end: END_MARKER,
  label: "Model catalog",
};

export const POLICY_MARKERS: RegionMarkers = {
  name: "phase-model-policy",
  begin: BEGIN_POLICY_MARKER,
  end: END_POLICY_MARKER,
  label: "Phase model policy",
};

/** A generated region, declared with the one repository file it lives in. */
interface GeneratedRegion {
  readonly file: string;
  readonly markers: RegionMarkers;
}

export const PLANNING_CONTRACT_FILE = ".claude/skills/phax-planning/SKILL.md";
export const PLANNING_DOCTRINE_FILE = ".claude/skills/phax-planning-doctrine/SKILL.md";

export const GENERATED_REGIONS: readonly GeneratedRegion[] = [
  { file: PLANNING_CONTRACT_FILE, markers: CATALOG_MARKERS },
  { file: PLANNING_DOCTRINE_FILE, markers: POLICY_MARKERS },
];

/** A region with the text it must hold between its markers. */
export interface RenderedRegion extends GeneratedRegion {
  readonly text: string;
}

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
 * Render the phase model policy as the three bullets of the default planning
 * doctrine's model-choice section, ids interpolated from the policy.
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
 * and needs regenerating), or when either marker is missing.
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

const hasMarkers = (content: string, markers: RegionMarkers): boolean =>
  content.includes(markers.begin) && content.includes(markers.end);

/**
 * One error per region whose begin or end marker sits in another region's
 * file: a region lives only in the file it is declared with. `contents` maps
 * each region's file to its text; a file absent from it is not read.
 */
export function misplacedRegionErrors(
  contents: ReadonlyMap<string, string>,
  regions: readonly GeneratedRegion[],
): string[] {
  const files = [...new Set(regions.map((region) => region.file))];
  return regions.flatMap((region) =>
    files
      .filter((file) => file !== region.file)
      .filter((file) => {
        const content = contents.get(file) ?? "";
        return content.includes(region.markers.begin) || content.includes(region.markers.end);
      })
      .map(
        (file) =>
          `✗ ${region.markers.name} region found in ${file}: it belongs in ${region.file} only`,
      ),
  );
}

/**
 * What check mode reports, one line per finding: a region in the wrong file,
 * then each region missing from its file or stale there, naming the file.
 * Empty when every region is in its file and current.
 */
export function checkRegions(
  contents: ReadonlyMap<string, string>,
  regions: readonly RenderedRegion[],
): string[] {
  const stale = regions.flatMap((region) => {
    const content = contents.get(region.file) ?? "";
    if (!hasMarkers(content, region.markers)) {
      return [
        `✗ ${region.markers.name} region missing from ${region.file} — add ${region.markers.begin} / ${region.markers.end}`,
      ];
    }
    return hasStaleRegion(content, region.text, region.markers)
      ? [`✗ ${region.markers.name} region stale in ${region.file} — run: pnpm gen:model-catalog`]
      : [];
  });
  return [...misplacedRegionErrors(contents, regions), ...stale];
}

/**
 * What write mode does: the errors that refuse the whole write (a region in
 * the wrong file, a region missing from its file), or each file's new text
 * with every region rewritten in it.
 */
export function writeRegions(
  contents: ReadonlyMap<string, string>,
  regions: readonly RenderedRegion[],
):
  | { readonly kind: "refused"; readonly errors: readonly string[] }
  | { readonly kind: "written"; readonly contents: ReadonlyMap<string, string> } {
  const missing = regions
    .filter((region) => !hasMarkers(contents.get(region.file) ?? "", region.markers))
    .map(
      (region) =>
        `✗ ${region.markers.name} region missing from ${region.file} — add ${region.markers.begin} / ${region.markers.end}`,
    );
  const errors = [...misplacedRegionErrors(contents, regions), ...missing];
  if (errors.length > 0) return { kind: "refused", errors };
  const updated = new Map(contents);
  for (const region of regions) {
    updated.set(
      region.file,
      rewriteMarkerRegion(updated.get(region.file) ?? "", region.text, region.markers),
    );
  }
  return { kind: "written", contents: updated };
}

/** Each generated region with the text the shipped catalog and policy give it. */
export function renderedRegions(
  providerConfig: ProviderConfig,
  policy: PhaseModelPolicy,
): RenderedRegion[] {
  return GENERATED_REGIONS.map((region) => ({
    ...region,
    text:
      region.markers === CATALOG_MARKERS
        ? renderCatalogTable(providerConfig)
        : renderPhaseModelPolicy(policy),
  }));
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

  const regions = renderedRegions(DEFAULT_PROVIDER_CONFIG, PHASE_MODEL_POLICY);
  const files = [...new Set(regions.map((region) => region.file))];
  const contents = new Map(
    files.map((file) => [file, readFileSync(join(repoRoot, file), "utf8")] as const),
  );

  if (checkMode) {
    const errors = checkRegions(contents, regions);
    for (const error of errors) console.error(error);
    if (errors.length > 0) process.exit(1);
  } else {
    const result = writeRegions(contents, regions);
    if (result.kind === "refused") {
      for (const error of result.errors) console.error(error);
      process.exit(1);
    }
    for (const file of files) {
      const updated = result.contents.get(file) ?? "";
      if (updated !== contents.get(file)) {
        writeFileSync(join(repoRoot, file), updated, "utf8");
        console.log(`Updated: ${file}`);
      } else {
        console.log(`Already up to date: ${file}`);
      }
    }
  }
}

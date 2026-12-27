import type { PackageJson } from "../../schemas/packageJson.js";

export function slugify(raw: string): string {
  const stripped = raw.replace(/^@[^/]+\//, "");
  let slug = stripped
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .replace(/-+$/, "");

  if (/^[0-9]/.test(slug)) {
    slug = "p-" + slug;
  }

  return slug;
}

export function detectName(pkg: PackageJson, cwdBasename: string): string {
  if (pkg.name) {
    const s = slugify(pkg.name);
    if (s) return s;
  }
  const s = slugify(cwdBasename);
  if (s) return s;
  return "project";
}

export type PackageManager = "npm" | "pnpm" | "yarn" | "bun";

/** The lock files phax init looks for at the project root, each with the manager that writes it. */
export const LOCK_FILES: ReadonlyArray<{
  readonly name: string;
  readonly manager: PackageManager;
}> = [
  { name: "package-lock.json", manager: "npm" },
  { name: "npm-shrinkwrap.json", manager: "npm" },
  { name: "yarn.lock", manager: "yarn" },
  { name: "pnpm-lock.yaml", manager: "pnpm" },
  { name: "bun.lock", manager: "bun" },
  { name: "bun.lockb", manager: "bun" },
];

export type PackageManagerDetection = {
  readonly name: PackageManager;
  readonly from: "field" | "lock-file" | "assumed";
  readonly lockFiles: ReadonlyArray<string>;
};

const FIELD_PREFIXES: ReadonlyArray<PackageManager> = ["pnpm", "yarn", "npm", "bun"];

export function detectPackageManager(
  pkg: PackageJson,
  lockFiles: ReadonlyArray<string>,
): PackageManagerDetection {
  const found = LOCK_FILES.filter((l) => lockFiles.includes(l.name));
  const echoed = found.map((l) => l.name);
  const field = pkg.packageManager;
  if (field) {
    const named = FIELD_PREFIXES.find((m) => field.startsWith(m));
    if (named) return { name: named, from: "field", lockFiles: echoed };
  }
  const first = found[0];
  if (first && found.every((l) => l.manager === first.manager)) {
    return { name: first.manager, from: "lock-file", lockFiles: echoed };
  }
  return { name: "npm", from: "assumed", lockFiles: echoed };
}

const FIX_CLAUSE =
  "If the project uses pnpm, yarn or bun, set packageManager in package.json and run phax init --force, or edit the commands in phax.json.";

/** The sentence phax init shows when it assumed npm, or null when something named the manager. */
export function packageManagerNote(detection: PackageManagerDetection): string | null {
  if (detection.from !== "assumed") return null;
  if (detection.lockFiles.length === 0) {
    return `phax init found no packageManager field it knows in package.json and no lock file, so it wrote npm commands. ${FIX_CLAUSE}`;
  }
  return `phax init found lock files of several package managers (${detection.lockFiles.join(", ")}), so it wrote npm commands, which run the scripts whichever manager installed the dependencies. ${FIX_CLAUSE}`;
}

export type GateCommandSuggestion = {
  readonly script: string;
  readonly command: string;
  readonly recommended: boolean;
};

const ORDERED_SCRIPTS = [
  "typecheck",
  "lint",
  "test:unit",
  "test",
  "format",
  "format:check",
  "build",
] as const;

const RECOMMENDED_SCRIPTS = new Set<string>(["typecheck", "lint", "test:unit", "test"]);

export function suggestGateCommands(
  pkg: PackageJson,
  pm: PackageManager,
): ReadonlyArray<GateCommandSuggestion> {
  const scripts = pkg.scripts ?? {};
  const hasTestUnit = Object.prototype.hasOwnProperty.call(scripts, "test:unit");
  const results: GateCommandSuggestion[] = [];

  for (const script of ORDERED_SCRIPTS) {
    if (!Object.prototype.hasOwnProperty.call(scripts, script)) continue;
    let recommended = RECOMMENDED_SCRIPTS.has(script);
    if (script === "test" && hasTestUnit) recommended = false;
    const command = pm === "npm" || pm === "bun" ? `${pm} run ${script}` : `${pm} ${script}`;
    results.push({ script, command, recommended });
  }

  return results;
}

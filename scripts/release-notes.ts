// Reads what a release's runs delivered and writes the release notes from it.
// The runs are the Run-Id and Short-Name trailers of the commits since the
// previous release's tag, matched to the plans completed in the same range;
// each plan that completes its spec leads to that spec, whose sidecar holds the
// guiding rule and the surfaces; a plan with completes-spec: false is work in
// progress, announced nowhere and its spec never read, though its run's commits
// still stay out of the commit lists. A run any of whose commits carries the
// Run-Kind: do trailer is a phax do task: it names no plan, so it is listed once
// as a task and its commits stay out of the commit lists. A fix run's commits
// carry the Short-Name of the run they land on, and its phase commit carries
// both Run-Kind: do and Finding-Run: they fold under that run, plan or task,
// whose item lists the fix's subject, and never make it a task. scripts/releaseNotes.ts
// renders the facts gathered here.
// Reads git and the files under the root and writes nothing; progress and
// warnings go to stderr. Previews the opened version's notes:
//   pnpm release:notes [--root <dir>]
// and prints the GitHub release body of a notes file, its path relative to
// the current directory:
//   pnpm exec tsx scripts/release-notes.ts --github-body docs/releases/<X.Y.Z>.md
// scripts/release-cut.ts calls releaseNotes at the cut and writes the result.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Result } from "effect";
import { fromMarkdown } from "mdast-util-from-markdown";
import { toString } from "mdast-util-to-string";
import { slugifyShortName } from "../src/domain/branded.js";
import { archivePathFor, isRepoSpecPath } from "../src/domain/artifact/document.js";
import { readPlanFrontmatter } from "../src/domain/artifact/lineage.js";
import { artifactBody, sidecarPathFor } from "../src/domain/artifact/sidecar.js";
import { readDocumentSidecar } from "../src/schemas/persisted.js";
import { compareReleases } from "../src/schemas/schemaUrl.js";
import { readLedger, readVersion } from "./release-cut.js";
import {
  githubReleaseBody,
  renderReleaseNotes,
  type ReleaseCommit,
  type ReleaseNotes,
  type ReleaseNotesInput,
  type ReleasePlan,
  type ReleaseSpec,
  type ReleaseTask,
} from "./releaseNotes.js";

export const REPOSITORY = "https://github.com/lbdremy/phax";

const UPGRADING = "docs/upgrading.md";

/**
 * One commit of the range; `runId`, `shortName`, `runKind` and `findingRun`
 * are the first value of the trailer, if any. `runKind` is `do` on a `phax do`
 * run's phase commit. `findingRun` names the reviewed run on a fix run's phase
 * commit, which carries the short name of the run it lands on.
 */
export interface LogRecord {
  readonly hash: string;
  readonly subject: string;
  readonly runId: string | null;
  readonly shortName: string | null;
  readonly runKind: string | null;
  readonly findingRun: string | null;
}

/** The `git log` format `parseLog` reads: git parses the trailers, the script never reads a body. */
export const LOG_FORMAT =
  "%H%x1f%s%x1f%(trailers:key=Run-Id,valueonly,separator=%x1d)%x1f%(trailers:key=Short-Name,valueonly,separator=%x1d)%x1f%(trailers:key=Run-Kind,valueonly,separator=%x1d)%x1f%(trailers:key=Finding-Run,valueonly,separator=%x1d)%x1e";

/** A fix run's phase commit: a `phax do` commit that names the run it fixes. */
function isFixCommit(record: LogRecord): boolean {
  return record.runKind === "do" && record.findingRun !== null;
}

function firstValue(field: string | undefined): string | null {
  const value = (field ?? "").split("\x1d")[0]?.trim() ?? "";
  return value === "" ? null : value;
}

/**
 * The commits of `git log --reverse --no-merges --format=<LOG_FORMAT> <range>`,
 * oldest first. Every record after the first starts with the newline git
 * writes after the format; a trailer key that appears twice keeps its first
 * value.
 */
export function parseLog(text: string): ReadonlyArray<LogRecord> {
  return text
    .split("\x1e")
    .map((record, index) => (index === 0 ? record : record.replace(/^\n/, "")))
    .filter((record) => record !== "")
    .map((record) => {
      const [hash = "", subject = "", runId, shortName, runKind, findingRun] = record.split("\x1f");
      return {
        hash,
        subject,
        runId: firstValue(runId),
        shortName: firstValue(shortName),
        runKind: firstValue(runKind),
        findingRun: firstValue(findingRun),
      };
    });
}

function runGit(repoRoot: string, args: ReadonlyArray<string>): { status: number; out: string } {
  const result = spawnSync("git", [...args], {
    cwd: repoRoot,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.error !== undefined) throw result.error;
  if (result.status === 0) return { status: 0, out: result.stdout };
  return { status: result.status ?? 1, out: result.stderr };
}

function git(repoRoot: string, args: ReadonlyArray<string>): string {
  const { status, out } = runGit(repoRoot, args);
  if (status !== 0) throw new Error(`git ${args.join(" ")} failed: ${out.trim()}`);
  return out;
}

/** The first level-1 heading's text and the source of the first paragraph after it. */
function titleAndLede(body: string): { title: string | null; firstParagraph: string } {
  const tree = fromMarkdown(body);
  const at = tree.children.findIndex((node) => node.type === "heading" && node.depth === 1);
  const heading = tree.children[at];
  if (heading === undefined) return { title: null, firstParagraph: "" };
  const paragraph = tree.children.slice(at + 1).find((node) => node.type === "paragraph");
  const start = paragraph?.position?.start.offset;
  const end = paragraph?.position?.end.offset;
  return {
    title: toString(heading),
    firstParagraph: start === undefined || end === undefined ? "" : body.slice(start, end),
  };
}

/** The parsed sidecar of the document at `mdPath`, or null when it has none. */
function readSidecarJson(repoRoot: string, mdPath: string): { path: string; json: unknown } | null {
  const path = sidecarPathFor(mdPath);
  const absolute = join(repoRoot, path);
  if (!existsSync(absolute)) return null;
  try {
    return { path, json: JSON.parse(readFileSync(absolute, "utf8")) as unknown };
  } catch {
    throw new Error(`${path}: not JSON`);
  }
}

interface CompletedPlan {
  readonly plan: Omit<ReleasePlan, "spec" | "fixes">;
  readonly sourceSpec: { readonly path: string; readonly completesSpec: boolean } | null;
  /** The run short names that name it: its title's slug first, then its sidecar's when it differs. */
  readonly shortNames: readonly string[];
}

/** A completed plan archived in the range, or null when its status is anything else. */
function readCandidate(repoRoot: string, path: string): CompletedPlan | null {
  const md = readFileSync(join(repoRoot, path), "utf8");
  const frontmatter = readPlanFrontmatter(md);
  if (frontmatter.kind === "none") throw new Error(`${path}: no frontmatter`);
  if (frontmatter.kind === "undecodable") throw new Error(`${path}: ${frontmatter.problem}`);
  if (frontmatter.status !== "Completed") return null;
  const { title, firstParagraph } = titleAndLede(artifactBody(md));
  if (title === null) throw new Error(`${path}: no "# " title`);
  // The run's short name as `phax run` gives it comes first: the
  // deterministic reading of plan.md takes the "# " title, which finalize
  // slugifies. A headless plan's sidecar also holds the planner's
  // `run.shortName`, which no run reads and which can differ from the title's
  // slug ("plan's" reads as "plans"); a run named after it still matches.
  const shortNames = [slugifyShortName(title) || "run"];
  const sidecar = readSidecarJson(repoRoot, path);
  if (sidecar !== null) {
    const read = readDocumentSidecar("plan", sidecar.path, sidecar.json);
    if (Result.isFailure(read)) throw new Error(read.failure.message);
    const { run } = read.success.shape === "current" ? read.success.document : read.success.older;
    const fromSidecar = slugifyShortName(run.shortName) || slugifyShortName(run.title);
    if (fromSidecar !== "" && !shortNames.includes(fromSidecar)) shortNames.push(fromSidecar);
  }
  return {
    plan: { path, title, firstParagraph },
    sourceSpec:
      frontmatter.sourceSpec.kind === "spec"
        ? { path: frontmatter.sourceSpec.path, completesSpec: frontmatter.sourceSpec.completesSpec }
        : null,
    shortNames,
  };
}

/** The spec a plan names, at its path or in the archive; warns once when it has no sidecar. */
function readSpec(
  repoRoot: string,
  planPath: string,
  declared: string,
  warnings: string[],
  cache: Map<string, ReleaseSpec>,
): ReleaseSpec {
  let archived: string;
  try {
    if (!isRepoSpecPath(declared)) throw new Error("not a spec path");
    archived = archivePathFor(declared);
  } catch {
    throw new Error(`${planPath}: source-spec ${declared} is not a spec path`);
  }
  const path = [declared, archived].find((candidate) => existsSync(join(repoRoot, candidate)));
  if (path === undefined) {
    throw new Error(
      `${planPath}: its source spec ${declared} is in neither docs/specs/ nor docs/specs/archive/`,
    );
  }
  const known = cache.get(path);
  if (known !== undefined) return known;
  const sidecar = readSidecarJson(repoRoot, path);
  let spec: ReleaseSpec;
  if (sidecar === null) {
    const { title } = titleAndLede(artifactBody(readFileSync(join(repoRoot, path), "utf8")));
    if (title === null) throw new Error(`${path}: no "# " title`);
    warnings.push(`${path} has no sidecar: it is announced by its title alone`);
    spec = { path, title, guidingRule: null, surface: [] };
  } else {
    const read = readDocumentSidecar("spec", sidecar.path, sidecar.json);
    if (Result.isFailure(read)) throw new Error(read.failure.message);
    const { document } = read.success;
    spec = {
      path,
      title: document.title,
      guidingRule: document.productGoal.guidingRule,
      surface: document.surface.map(({ surface, summary, before, after }) => ({
        surface,
        summary,
        before,
        after,
      })),
    };
  }
  cache.set(path, spec);
  return spec;
}

/**
 * The facts the notes of `version` are written from, and the warnings found
 * on the way. Throws an `Error` naming the file or the remedy when an input
 * is wrong.
 */
export function collectReleaseNotes(
  repoRoot: string,
  version: string,
): { input: ReleaseNotesInput; warnings: ReadonlyArray<string> } {
  const warnings: string[] = [];
  const previous = readLedger(repoRoot, "no release notes")
    .filter((release) => compareReleases(release, version) < 0)
    .at(-1);
  if (previous === undefined) {
    throw new Error(
      `no release below ${version} in packages/schemas/releases.json — no release notes`,
    );
  }
  const tag = `refs/tags/v${previous}`;
  if (runGit(repoRoot, ["rev-parse", "--verify", "--quiet", tag]).status !== 0) {
    throw new Error(
      `v${previous} is not a tag in ${repoRoot} — fetch the tags (git fetch --tags), or clone with the full history`,
    );
  }
  const log = parseLog(
    git(repoRoot, ["log", "--reverse", "--no-merges", `--format=${LOG_FORMAT}`, `${tag}..HEAD`]),
  );

  const archived = git(repoRoot, [
    "diff",
    "--name-only",
    "--no-renames",
    "--diff-filter=A",
    tag,
    "HEAD",
    "--",
    "docs/plans/archive",
  ])
    .split("\n")
    .filter((path) => path.endsWith("-plan.md"));
  const candidates: CompletedPlan[] = [];
  for (const path of archived) {
    const candidate = readCandidate(repoRoot, path);
    if (candidate !== null) candidates.push(candidate);
  }
  const byShortName = new Map<string, CompletedPlan>();
  for (const candidate of candidates) {
    for (const name of candidate.shortNames) {
      const other = byShortName.get(name);
      if (other !== undefined) {
        throw new Error(
          `${other.plan.path} and ${candidate.plan.path} both have the run short name ${name}`,
        );
      }
      byShortName.set(name, candidate);
    }
  }

  // The runs, in order of their first commit.
  const runNames: string[] = [];
  for (const record of log) {
    if (
      record.runId !== null &&
      record.shortName !== null &&
      !runNames.includes(record.shortName)
    ) {
      runNames.push(record.shortName);
    }
  }
  // A fix run's commits carry the Short-Name of the run they land on, so they
  // fold under that run: its phase commit is listed under it, and none of them
  // makes it a task.
  const fixesOf = (shortName: string): string[] =>
    log
      .filter((record) => record.shortName === shortName && isFixCommit(record))
      .map((record) => record.subject);
  // A run any of whose commits carries Run-Kind: do, other than a fix run's,
  // is a task: listed once, by the subject of that commit, and never read as a
  // plan's run.
  const tasks: ReleaseTask[] = [];
  for (const shortName of runNames) {
    const doCommit = log.find(
      (record) =>
        record.runId !== null &&
        record.shortName === shortName &&
        record.runKind === "do" &&
        !isFixCommit(record),
    );
    if (doCommit !== undefined) {
      tasks.push({ shortName, subject: doCommit.subject, fixes: fixesOf(shortName) });
    }
  }
  const isTask = (name: string): boolean => tasks.some((task) => task.shortName === name);
  const matched = runNames
    .filter((name) => !isTask(name))
    .flatMap((name) => {
      const candidate = byShortName.get(name);
      return candidate === undefined ? [] : [candidate];
    })
    .filter((candidate, index, all) => all.indexOf(candidate) === index);
  for (const name of runNames) {
    if (!byShortName.has(name) && !isTask(name)) {
      warnings.push(
        `run ${name} names no plan completed since v${previous}: its commits are listed as commits without a run`,
      );
    }
  }
  const commits: ReleaseCommit[] = [];
  for (const record of log) {
    const { shortName } = record;
    const inRun = shortName !== null && runNames.includes(shortName);
    if (shortName !== null && record.runId === null && !inRun) {
      warnings.push(
        `${record.hash.slice(0, 7)}: Short-Name ${shortName} names no run since v${previous}: it is listed as a commit without a run`,
      );
    }
    if (inRun && (byShortName.has(shortName) || isTask(shortName))) continue;
    commits.push({ hash: record.hash, subject: record.subject });
  }
  for (const candidate of candidates) {
    if (!candidate.shortNames.some((name) => runNames.includes(name))) {
      warnings.push(
        `${candidate.plan.path} was completed since v${previous}, but no run commit names ${candidate.shortNames.join(" or ")}: it is not announced`,
      );
    }
  }

  // Only the plans the release announces reach the builder: a plan with
  // completes-spec: false is work in progress, and its spec is never read.
  const specs = new Map<string, ReleaseSpec>();
  const plans: ReleasePlan[] = matched.flatMap(
    ({ plan, sourceSpec, shortNames }): ReleasePlan[] => {
      const fixes = log
        .filter((record) => record.shortName !== null && shortNames.includes(record.shortName))
        .filter(isFixCommit)
        .map((record) => record.subject);
      if (sourceSpec === null) return [{ ...plan, spec: null, fixes }];
      if (!sourceSpec.completesSpec) return [];
      const spec = readSpec(repoRoot, plan.path, sourceSpec.path, warnings, specs);
      return [{ ...plan, spec, fixes }];
    },
  );

  if (!existsSync(join(repoRoot, UPGRADING))) throw new Error(`${UPGRADING} is missing`);
  const upgrading = readFileSync(join(repoRoot, UPGRADING), "utf8");
  return {
    input: { version, previous, repository: REPOSITORY, upgrading, plans, tasks, commits },
    warnings,
  };
}

/** The notes of `version`: the collector's warnings first, the renderer's after them. */
export function releaseNotes(repoRoot: string, version: string): ReleaseNotes {
  const { input, warnings } = collectReleaseNotes(repoRoot, version);
  const rendered = renderReleaseNotes(input);
  return { markdown: rendered.markdown, warnings: [...warnings, ...rendered.warnings] };
}

/** The GitHub release body of the notes file at `file` (relative to `cwd`, named X.Y.Z.md). */
export function githubBodyOf(cwd: string, file: string): string {
  const version = /^(\d+\.\d+\.\d+)\.md$/.exec(basename(file))?.[1];
  if (version === undefined) throw new Error(`${file}: a release notes file is named X.Y.Z.md`);
  const absolute = resolve(cwd, file);
  if (!existsSync(absolute)) throw new Error(`${file} is missing`);
  return githubReleaseBody(readFileSync(absolute, "utf8"), version);
}

export const USAGE =
  "usage: pnpm release:notes [--root <dir>], or pnpm exec tsx scripts/release-notes.ts --github-body <file>";

/** What the command line asks for; refuses anything but the two forms of `USAGE`. */
export type Command =
  | { readonly kind: "notes"; readonly root: string | null }
  | { readonly kind: "github-body"; readonly file: string };

export function parseArguments(args: ReadonlyArray<string>): Command {
  const values = new Map<string, string>();
  for (let at = 0; at < args.length; at += 2) {
    const flag = args[at] ?? "";
    const value = args[at + 1];
    if ((flag !== "--root" && flag !== "--github-body") || values.has(flag)) {
      throw new Error(`unexpected argument ${flag} — ${USAGE}`);
    }
    if (value === undefined) throw new Error(`${flag} needs a value — ${USAGE}`);
    values.set(flag, value);
  }
  const file = values.get("--github-body");
  const root = values.get("--root") ?? null;
  if (file === undefined) return { kind: "notes", root };
  if (root !== null) throw new Error(`--github-body takes no --root — ${USAGE}`);
  return { kind: "github-body", file };
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
  try {
    const command = parseArguments(process.argv.slice(2));
    if (command.kind === "github-body") {
      process.stdout.write(githubBodyOf(process.cwd(), command.file));
    } else {
      const repoRoot =
        command.root === null
          ? join(fileURLToPath(import.meta.url), "../..")
          : resolve(command.root);
      const version = readVersion(repoRoot);
      console.error(`release notes of ${version} in ${repoRoot}`);
      const { markdown, warnings } = releaseNotes(repoRoot, version);
      for (const warning of warnings) console.error(`! ${warning}`);
      process.stdout.write(markdown);
    }
  } catch (error) {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

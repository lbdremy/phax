// The docs print the confirming commands (`phax resume`, `phax reset-phase`, `phax prune`,
// `phax agent setup providers`) as a reader copies them, and such a command without `--yes` or
// `--dry-run` is refused with exit 15 and does nothing (spec agent-cli-ergonomics). Every command
// line the docs print must therefore say which of the two it means: each line of a fenced code
// block that runs one, and each inline code span that gives one an argument or a flag. A bare
// `phax resume` in prose names the command and runs nothing, so it is not checked.
//
// Scanned: README.md and every docs/**/*.md, except the specs, plans and briefs (their
// archives included), the release notes cut at release time (docs/releases), the dated reports
// under docs/research and docs/security/reports, and the generated CLI reference (docs/cli/
// reference.md, and its copy in README.md between the GENERATED CLI REFERENCE markers).
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../..", import.meta.url).pathname;

const EXCLUDED_DIRS = [
  "docs/specs",
  "docs/plans",
  "docs/briefs",
  "docs/releases",
  "docs/research",
  "docs/security/reports",
];
const EXCLUDED_FILES = ["docs/cli/reference.md"];

/** The commands the docs print on purpose without either flag: a call shown refused whatever
 *  its flags, and the before half of an upgrade note. Keyed by file, each an exact trimmed
 *  line or code span. */
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  // `--skip-acceptance` at a stop is refused with exit 1, with or without `--yes`.
  "docs/interactive-phases.md": ["phax resume --skip-acceptance"],
  "docs/acceptance-phases.md": ["phax resume --skip-acceptance"],
  "docs/upgrading.md": [
    // 0.46.0: the call without `--yes` that no longer previews, and its before/after block.
    "phax resume <run>",
    "phax reset-phase <run>",
    "phax resume garden-sync             # preview, exit 0",
    "phax resume garden-sync             # refused, exit 15",
    "phax agent setup providers            # report, exit 0",
    "phax agent setup providers --write    # writes",
  ],
};

const CONFIRMING = /^phax (?:resume|reset-phase|prune|agent setup providers)(?=\s|$)/;
const CONFIRMED = /(?:^|\s)(?:--yes|-y|--dry-run|--help|-h)(?=\s|$)/;

function markdownFiles(dir: string): string[] {
  const rel = relative(ROOT, dir);
  if (EXCLUDED_DIRS.includes(rel)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return markdownFiles(path);
    if (!entry.name.endsWith(".md")) return [];
    return EXCLUDED_FILES.includes(relative(ROOT, path)) ? [] : [path];
  });
}

/** A printed confirming command missing both flags, as `<file>:<line>: <command>`. */
interface Unconfirmed {
  readonly file: string;
  readonly line: number;
  readonly command: string;
}

/** The confirming command a line or code span prints, without a leading `$ `; null when it
 *  prints none. */
function confirmingCommand(text: string): string | null {
  const command = text.trim().replace(/^\$\s+/, "");
  return CONFIRMING.test(command) ? command : null;
}

function unconfirmedIn(file: string): Unconfirmed[] {
  const rel = relative(ROOT, file);
  const allowed = ALLOWED[rel] ?? [];
  const found: Unconfirmed[] = [];
  const report = (line: number, command: string) => {
    if (!CONFIRMED.test(command) && !allowed.includes(command)) {
      found.push({ file: rel, line, command });
    }
  };
  let fenced = false;
  let generated = false;
  for (const [index, text] of readFileSync(file, "utf8").split("\n").entries()) {
    if (text.includes("<!-- BEGIN GENERATED CLI REFERENCE -->")) generated = true;
    if (text.includes("<!-- END GENERATED CLI REFERENCE -->")) generated = false;
    if (generated) continue;
    if (/^\s*(?:```|~~~)/.test(text)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) {
      const command = confirmingCommand(text);
      if (command !== null) report(index + 1, command);
      continue;
    }
    for (const [, span = ""] of text.matchAll(/`([^`]+)`/g)) {
      const command = confirmingCommand(span);
      // A span naming the command alone runs nothing: only one with an argument or a flag is a
      // command line.
      if (command !== null && command.replace(CONFIRMING, "").trim() !== "") {
        report(index + 1, command);
      }
    }
  }
  return found;
}

const FILES = [join(ROOT, "README.md"), ...markdownFiles(join(ROOT, "docs"))];

describe("the docs print confirming commands with --yes or --dry-run", () => {
  it("scans README.md and the docs pages", () => {
    expect(FILES.length).toBeGreaterThan(10);
    expect(FILES.map((file) => relative(ROOT, file))).toEqual(
      expect.arrayContaining(["README.md", "docs/gate-profiles.md", "docs/acceptance-phases.md"]),
    );
  });

  it("every printed resume, reset-phase, prune and agent setup providers line says --yes or --dry-run", () => {
    const found = FILES.flatMap(unconfirmedIn).map(
      ({ file, line, command }) => `${file}:${line}: ${command}`,
    );
    expect(found).toEqual([]);
  });

  it("every allow-listed line is still on its page", () => {
    for (const [file, lines] of Object.entries(ALLOWED)) {
      const text = readFileSync(join(ROOT, file), "utf8");
      for (const line of lines) expect(text, `${file}: ${line}`).toContain(line);
    }
  });
});

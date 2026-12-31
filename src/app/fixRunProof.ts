// What a finding fixed by a fix run proves, as its fate comment says it (spec finding-fix-runs
// §5.25, §5.26): read from the fix commit, so that `phax finding fix`, a fix run's landing and
// `phax finding post` render the same comment for the same fate. The commit's `Run-Kind: do` and
// `Run-Id` name the run; the registry finds it, live or archived; its run-status `fix` says it is
// a fix run; and its own code review's findings, with their fates, give the count left open.
// Every read goes through a port, and nothing here fails: a commit phax cannot follow to a fix run
// proves nothing, and its comment keeps its two lines.
import { join } from "node:path";
import { Effect, Result } from "effect";
import type { FixRunProof } from "../domain/findings/fateComment.js";
import { runKey } from "../domain/runRef.js";
import { FileSystem } from "../ports/fs.js";
import { Git } from "../ports/git.js";
import { readRunStatusFile } from "../schemas/persisted.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import { listRunFindings, resolveFindingRun } from "./findingList.js";
import type { UsableHome } from "./phaxHome.js";
import { readRegistry } from "./registry.js";
import { readRunReviews } from "./runReviews.js";

/** The value of the trailer `key` in `message`'s last paragraph, or null. */
function trailerOf(message: string, key: string): string | null {
  const paragraphs = message
    .replaceAll("\r\n", "\n")
    .trimEnd()
    .split(/\n\s*\n/);
  for (const line of (paragraphs.at(-1) ?? "").split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith(`${key}: `)) return trimmed.slice(key.length + 2).trim();
  }
  return null;
}

/** Whether the run folder's run-status.json names a fix: its `fix` is not null. */
function isFixRunFolder(runFolder: string): Effect.Effect<boolean, never, FileSystem> {
  return Effect.gen(function* () {
    const path = join(runFolder, "run-status.json");
    const text = yield* (yield* FileSystem).readText(path);
    const parsed = yield* Effect.try((): unknown => JSON.parse(text));
    const read = readRunStatusFile(path, parsed);
    return (
      Result.isSuccess(read) && read.success.kind === "current" && read.success.status.fix !== null
    );
  }).pipe(Effect.orElseSucceed(() => false));
}

/**
 * The proof lines' facts for the fix `commit` in `repo`: the fix run's short name and how many of
 * its own code review's findings are open (null when no code review ran on it), or null when the
 * commit is no fix run's — no `Run-Kind: do`, no `Run-Id`, a run the registry does not hold, or a
 * do run that fixes nothing — or when anything cannot be read.
 */
export function fixRunProof(
  repo: string,
  commit: string,
  context: { readonly config: ResolvedConfig; readonly home: UsableHome },
): Effect.Effect<FixRunProof | null, never, FileSystem | Git> {
  return Effect.gen(function* () {
    const { config, home } = context;
    const message = yield* (yield* Git).commitMessage(repo, commit);
    const runId = trailerOf(message, "Run-Id");
    if (trailerOf(message, "Run-Kind") !== "do" || runId === null) return null;
    const entry = (yield* readRegistry(config.stateRoot)).runs.find((run) => run.runId === runId);
    if (entry === undefined) return null;
    const ref = runKey(entry.namespace, entry.shortName);
    const run = yield* resolveFindingRun(ref, config, home);
    if (run.runFolder === null || !(yield* isFixRunFolder(run.runFolder))) return null;
    const reviews = yield* readRunReviews({
      runId: run.runId,
      runFolder: run.runFolder,
      source: run.source,
    });
    if (!reviews.reviews.some(({ review }) => review.source === "code-review")) {
      return { fixRun: run.shortName, openFindings: null };
    }
    const listed = yield* listRunFindings({ ref, config, home });
    const open = listed.document.findings.filter(
      ({ source, fate }) => source === "code-review" && fate === "open",
    );
    return { fixRun: run.shortName, openFindings: open.length };
  }).pipe(Effect.orElseSucceed((): FixRunProof | null => null));
}

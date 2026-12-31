// A fix run's task: the code-review findings of a run in review, projected into the do-task
// document a `phax do` run reads, with the short name, the commit subject and the start line the
// fix run takes from them. Pure: the target is resolved by the caller (src/app/fixTarget.ts), and
// which of `--files`' paths the start tip holds is read by the caller and handed in.
import { Result } from "effect";
import type { DoTaskFile } from "../../schemas/doTask.js";
import { currentSchemaUrl } from "../../schemas/persisted.js";
import type { Effort } from "../../schemas/phaxPlan.js";
import { decodeShortName, type ShortName } from "../branded.js";
import type { AppliedFinish } from "../finish/resolveFinish.js";

/** A run a fix run names: its qualified name, its short name and its run id. */
interface FixRunName {
  readonly qualifiedName: string;
  readonly shortName: string;
  readonly runId: string;
}

/** A code-review finding as the reviewed run's review recorded it. */
interface FixFinding {
  readonly id: string;
  readonly file: string;
  /** The 1-based line, or null when the review named the file alone. */
  readonly line: number | null;
  readonly severity: string;
  readonly message: string;
  readonly escape: string;
  readonly criterion: string | null;
  readonly suggestion: string;
}

/**
 * What a fix run fixes, as the projection reads it: the run whose findings are named, the root
 * run whose final branch receives the fix, the findings in the order named, the root's final
 * branch and pull request, and the gate profile the fix runs under when the call names none.
 */
export interface FixTaskTarget {
  readonly reviewed: FixRunName;
  readonly root: FixRunName;
  readonly findings: ReadonlyArray<FixFinding>;
  readonly finalBranch: string;
  readonly pullRequest: string | null;
  readonly gateProfile: string;
}

/** What the call adds to a fix: its `--task` document, or the shorthand's flags. */
interface FixTaskCall {
  /** The `--task` document: its intent, files, commit, gate profile, model and effort. */
  readonly task: DoTaskFile | null;
  /** The `--files` paths, or null when the call names none. */
  readonly files: ReadonlyArray<string> | null;
  /** The paths of `files` the start tip's tree holds. */
  readonly presentAtStart: ReadonlySet<string>;
  readonly gate: string | null;
  readonly model: string | null;
  readonly effort: Effort | null;
}

const idsOf = (target: Pick<FixTaskTarget, "findings">): ReadonlyArray<string> =>
  target.findings.map((finding) => finding.id);

/** The subject of a fix: `fix(review): F2, F5 of gate-retry`, the ids in the order named. */
function fixSubject(ids: ReadonlyArray<string>, rootShortName: string): string {
  return `fix(review): ${ids.join(", ")} of ${rootShortName}`;
}

/**
 * A fix run's short name: `fix-<root short name>-<ids lowercased, joined by ->`, else
 * `fix-<root short name>` when that is no short name (too long), else `fix`.
 */
export function fixShortName(rootShortName: string, ids: ReadonlyArray<string>): ShortName {
  const candidates = [
    `fix-${rootShortName}-${ids.map((id) => id.toLowerCase()).join("-")}`,
    `fix-${rootShortName}`,
  ];
  for (const candidate of candidates) {
    const decoded = decodeShortName(candidate);
    if (Result.isSuccess(decoded)) return decoded.success;
  }
  return Result.getOrThrow(decodeShortName("fix"));
}

const location = (finding: FixFinding): string =>
  finding.line === null ? finding.file : `${finding.file}:${finding.line}`;

/**
 * The intent of a fix: a paragraph naming the findings and the reviewed run, then one block per
 * finding with each value the review recorded, verbatim, on its own labeled line.
 */
function fixIntent(target: Pick<FixTaskTarget, "reviewed" | "findings">): string {
  const ids = idsOf(target);
  const lead = [
    `This task fixes the code-review ${ids.length === 1 ? "finding" : "findings"} ${ids.join(", ")} of the run ${target.reviewed.qualifiedName}.`,
    "Each finding below is quoted as the review recorded it. Fix what it reports in the code, and add or change a test that shows the fix.",
  ].join(" ");
  const blocks = target.findings.map((finding) =>
    [
      `Finding ${finding.id}`,
      `id: ${finding.id}`,
      `location: ${location(finding)}`,
      `severity: ${finding.severity}`,
      `message: ${finding.message}`,
      `escape: ${finding.escape}`,
      `criterion: ${finding.criterion ?? "none"}`,
      `suggestion: ${finding.suggestion}`,
    ].join("\n"),
  );
  return [lead, ...blocks].join("\n\n");
}

/** `paths` without repeats and without any path of `taken`, in order. */
function fresh(paths: ReadonlyArray<string>, taken: ReadonlySet<string>): string[] {
  const kept: string[] = [];
  for (const path of paths) {
    if (taken.has(path) || kept.includes(path)) continue;
    kept.push(path);
  }
  return kept;
}

/**
 * The do-task document of a fix: titled `Fix <ids> of <root short name>`, its intent `fixIntent`
 * followed by the `--task` document's, its gate profile `--gate`'s or the document's, else the
 * target's. It plans each finding's file for edit, in order, joined by `--files` (each for edit
 * when the start tip holds it, for create otherwise) or by the document's lists. Its model and
 * effort are the flags' or the document's, else null, and its commit the document's, else
 * `fixSubject` with a body naming the findings and the run.
 */
export function fixTaskDocument(target: FixTaskTarget, call: FixTaskCall): DoTaskFile {
  const ids = idsOf(target);
  const { task } = call;
  const findingFiles = fresh(
    target.findings.map((finding) => finding.file),
    new Set(),
  );
  const extraCreate =
    call.files === null
      ? (task?.plannedFilesToCreate ?? [])
      : call.files.filter((path) => !call.presentAtStart.has(path));
  const extraEdit =
    call.files === null
      ? (task?.plannedFilesToEdit ?? [])
      : call.files.filter((path) => call.presentAtStart.has(path));
  const edit = [...findingFiles, ...fresh(extraEdit, new Set(findingFiles))];
  const create = fresh(extraCreate, new Set(edit));
  const optional = fresh(task?.optionalFilesToEdit ?? [], new Set([...edit, ...create]));
  const intent = fixIntent(target);
  return {
    $schema: currentSchemaUrl("do-task"),
    title: `Fix ${ids.join(", ")} of ${target.root.shortName}`,
    intent: task === null ? intent : `${intent}\n\n${task.intent}`,
    gateProfile: call.gate ?? task?.gateProfile ?? target.gateProfile,
    model: call.model ?? task?.model ?? null,
    effort: call.effort ?? task?.effort ?? null,
    plannedFilesToCreate: create,
    plannedFilesToEdit: edit,
    optionalFilesToEdit: optional,
    commit: task?.commit ?? {
      subject: fixSubject(ids, target.root.shortName),
      body: `Fixes the code-review ${ids.length === 1 ? "finding" : "findings"} ${ids.join(", ")} of the run ${target.reviewed.qualifiedName}.`,
    },
  };
}

/**
 * The line a fix run says once it is named: the findings and the reviewed run, the final branch
 * it lands on, the pull request it updates (none when the run has none, or when the fix run
 * publishes nothing), and that it opens none.
 */
export function fixStartLine(
  target: Pick<FixTaskTarget, "reviewed" | "findings" | "finalBranch" | "pullRequest">,
  publication: AppliedFinish["publish"]["value"],
): string {
  const updates =
    publication === "none"
      ? "no pull request (publishes nothing)"
      : (target.pullRequest ?? "no pull request");
  return [
    `fixes ${idsOf(target).join(", ")} of ${target.reviewed.qualifiedName}`,
    `lands on ${target.finalBranch}`,
    `updates ${updates}`,
    "opens no pull request",
  ].join(" · ");
}

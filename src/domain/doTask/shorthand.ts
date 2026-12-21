// The shorthand of `phax do`: `phax do "<intent>" --files <paths> --gate <profile>` builds the
// same do-task document an agent gives with `--task`. Pure: the files present at the start commit
// are read by the caller and handed in.
import { Result, Schema } from "effect";
import type { DoTaskFile } from "../../schemas/doTask.js";
import { currentSchemaUrl } from "../../schemas/persisted.js";
import { type Effort, PlanEffortSchema } from "../../schemas/phaxPlan.js";
import { describePlanPathProblem, readPlanPath } from "../plan/planPath.js";

/**
 * The paths of a `--files` value: comma-separated canonical plan paths, each trimmed. Refuses an
 * empty list, an empty item, a path named twice and a path that is not canonical (absolute, leaving
 * the repository, or written another way), each refusal naming the value.
 */
export function readFilesFlag(raw: string): Result.Result<ReadonlyArray<string>, string> {
  if (raw.trim() === "") return Result.fail("--files names no path: give comma-separated paths");
  const paths: string[] = [];
  for (const item of raw.split(",").map((part) => part.trim())) {
    if (item === "") {
      return Result.fail(`--files ${raw}: an item between commas is empty`);
    }
    const reading = readPlanPath(item);
    if (reading.kind !== "canonical") {
      return Result.fail(`--files: ${item} ${describePlanPathProblem(reading)}`);
    }
    if (paths.includes(item)) return Result.fail(`--files names ${item} twice`);
    paths.push(item);
  }
  return Result.succeed(paths);
}

/** A `--effort` value: one of the efforts a plan phase may name. */
export function readEffortFlag(raw: string): Result.Result<Effort, string> {
  return Schema.is(PlanEffortSchema)(raw)
    ? Result.succeed(raw)
    : Result.fail(
        `--effort ${raw} is not an effort: give one of ${PlanEffortSchema.literals.join(", ")}`,
      );
}

/** A `--model` value: a model id, not blank. */
export function readModelFlag(raw: string): Result.Result<string, string> {
  return raw.trim() === "" || raw.trim() !== raw
    ? Result.fail(`--model ${JSON.stringify(raw)} is not a model id`)
    : Result.succeed(raw);
}

interface ShorthandValues {
  /** The intent as the caller gave it, not blank. */
  readonly intent: string;
  /** The `--files` paths, canonical and distinct. */
  readonly files: ReadonlyArray<string>;
  /** The paths of `files` the start commit holds as files. */
  readonly presentAtStart: ReadonlySet<string>;
  readonly gateProfile: string;
  readonly model: string | null;
  readonly effort: Effort | null;
}

/**
 * The do-task document the shorthand gives: the intent trimmed as intent and commit body, its
 * first non-blank line trimmed as title and commit subject, each file planned for edit when the
 * start commit holds it and for create otherwise, no optional file, and the model and effort as
 * given or null.
 */
export function buildDoTaskFromShorthand(values: ShorthandValues): DoTaskFile {
  const intent = values.intent.trim();
  const title = (intent.split(/\r?\n/).find((line) => line.trim() !== "") ?? intent).trim();
  return {
    $schema: currentSchemaUrl("do-task"),
    title,
    intent,
    gateProfile: values.gateProfile,
    model: values.model,
    effort: values.effort,
    plannedFilesToCreate: values.files.filter((path) => !values.presentAtStart.has(path)),
    plannedFilesToEdit: values.files.filter((path) => values.presentAtStart.has(path)),
    optionalFilesToEdit: [],
    commit: { subject: title, body: intent },
  };
}

/** The text kept as do-task.json for a built document: two-space JSON and a final newline. */
export function encodeBuiltTask(document: DoTaskFile): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}

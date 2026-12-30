import { Effect, Result } from "effect";
import { join } from "node:path";
import type { ArtifactKind } from "../../domain/artifact/status.js";
import { headlessContract, interactiveContract } from "../../domain/doctrine/contract.js";
import type {
  BundledInstructions,
  DecideInstructions,
  ReviewInstructions,
} from "../../domain/doctrine/instructions.js";
import {
  type DecideKind,
  type DoctrineKind,
  DOCTRINE_SKILLS,
} from "../../domain/doctrine/kinds.js";
import { FileSystem, type FsError } from "../../ports/fs.js";
import type { OutputPort } from "../../ports/output.js";
// From the definition, not the kept run function's module: that one imports the bridge, which
// imports phaxProgram, which holds the run and resume definitions that import this module.
import { defaultBundleRoot } from "../definitions/skills.js";

/** A bundled skill: its name, the path of its SKILL.md, and that file's text, verbatim. */
interface BundledSkill {
  readonly name: string;
  readonly path: string;
  readonly text: string;
}

const bundledSkillPath = (name: string): string => join(defaultBundleRoot(), name, "SKILL.md");

const malformed = (path: string, reason: string): string =>
  `the contract skill ${path} has a malformed block: ${reason}`;

/**
 * The bundled contract skill and default doctrine skill of a kind of work, each
 * read whole from `<bundle root>/<skill>/SKILL.md`. Only the bundle is read:
 * never a skill under the working tree's `.claude/skills/`.
 */
function readBundledInstructions(
  kind: DoctrineKind,
): Effect.Effect<
  { readonly contractSkill: BundledSkill; readonly defaultDoctrine: BundledSkill },
  FsError,
  FileSystem
> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const { contract, defaultDoctrine } = DOCTRINE_SKILLS[kind];
    const read = (name: string) =>
      Effect.gen(function* () {
        const path = bundledSkillPath(name);
        return { name, path, text: yield* fs.readText(path) };
      });
    return { contractSkill: yield* read(contract), defaultDoctrine: yield* read(defaultDoctrine) };
  });
}

/**
 * What a code review reads from the bundle: the review contract
 * with its Markdown layout for an interactive session and without it for a
 * headless one, and the default review doctrine skill, by name, with its
 * text verbatim. The use case resolves the doctrine in force from them. Fails
 * (the Result's failure, a sentence naming the skill file) when the contract's
 * block markers are malformed; a read failure is the effect's error.
 */
export function readReviewInstructions(): Effect.Effect<
  Result.Result<ReviewInstructions, string>,
  FsError,
  FileSystem
> {
  return readBothContracts("review");
}

/**
 * What a decide session of `kind` reads from the bundle: the decide contract
 * with its Markdown layout for an interactive session on a hand-authored
 * artifact and without it for every other, and the default
 * decide doctrine skill, by name, with its text verbatim. The use case
 * resolves the doctrine in force from them. Fails as `readReviewInstructions`.
 */
export function readDecideInstructions(
  kind: DecideKind,
): Effect.Effect<Result.Result<DecideInstructions, string>, FsError, FileSystem> {
  return readBothContracts(kind);
}

/** A kind's contract, interactive and headless, and its default doctrine skill. */
function readBothContracts(
  kind: DoctrineKind,
): Effect.Effect<Result.Result<ReviewInstructions, string>, FsError, FileSystem> {
  return Effect.gen(function* () {
    const { contractSkill, defaultDoctrine } = yield* readBundledInstructions(kind);
    const contract = Result.all({
      interactive: interactiveContract(contractSkill.text),
      headless: headlessContract(contractSkill.text),
    });
    return Result.match(contract, {
      onFailure: (reason) => Result.fail(malformed(contractSkill.path, reason)),
      onSuccess: (texts) =>
        Result.succeed({
          contract: texts,
          defaultDoctrine: { name: defaultDoctrine.name, text: defaultDoctrine.text },
        }),
    });
  });
}

/**
 * The review instructions `executePlan` needs for the run-end code review, read
 * on the code review the run applies (`codeReview`, the applied finish's value,
 * which a finish may turn on over a project that has it off). Off, it reads
 * nothing, prints nothing and answers `undefined`. On, it answers the bundled
 * instructions, or `undefined` when they could not be read, with a warning that
 * names why, so the run end does not repeat one.
 */
export function readReviewInstructionsForRun(
  codeReview: boolean,
  out: OutputPort,
): Effect.Effect<ReviewInstructions | undefined, never, FileSystem> {
  if (!codeReview) return Effect.succeed(undefined);
  const notRun = (why: string) =>
    Effect.sync(() => {
      out.warn(`[phax] Warning: code review not run: ${why}`);
      return undefined;
    });
  return readReviewInstructions().pipe(
    Effect.flatMap((read) =>
      Result.isSuccess(read) ? Effect.succeed(read.success) : notRun(read.failure),
    ),
    Effect.catch((error) =>
      notRun(`could not read the bundled review instructions (${error.message})`),
    ),
  );
}

/**
 * What a headless authoring or revision session of `kind` reads from the
 * bundle: its contract without the Markdown layout, and the kind's default
 * doctrine skill, by name, with its text verbatim. The use case resolves the
 * doctrine in force from them. Fails (the Result's failure, a sentence naming
 * the skill file) when the contract's block markers are malformed; a read
 * failure is the effect's error.
 */
export function readAuthoringInstructions(
  kind: ArtifactKind,
): Effect.Effect<Result.Result<BundledInstructions, string>, FsError, FileSystem> {
  return Effect.gen(function* () {
    const { contractSkill, defaultDoctrine } = yield* readBundledInstructions(kind);
    return Result.match(headlessContract(contractSkill.text), {
      onFailure: (reason) => Result.fail(malformed(contractSkill.path, reason)),
      onSuccess: (contract) =>
        Result.succeed({
          contract,
          defaultDoctrine: { name: defaultDoctrine.name, text: defaultDoctrine.text },
        }),
    });
  });
}

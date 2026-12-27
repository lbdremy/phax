import { Effect, Result } from "effect";
import { join } from "node:path";
import type { ArtifactKind } from "../../domain/artifact/status.js";
import { headlessContract } from "../../domain/doctrine/contract.js";
import { sessionInstructions } from "../../domain/doctrine/instructions.js";
import { type DoctrineKind, DOCTRINE_SKILLS } from "../../domain/doctrine/kinds.js";
import { FileSystem, type FsError } from "../../ports/fs.js";
// From the definition, not a kept run function's module, as bundledReviewSkill.ts does.
import { defaultBundleRoot } from "../definitions/skills.js";

/** A bundled skill: its name, the path of its SKILL.md, and that file's text, verbatim. */
interface BundledSkill {
  readonly name: string;
  readonly path: string;
  readonly text: string;
}

const bundledSkillPath = (name: string): string => join(defaultBundleRoot(), name, "SKILL.md");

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
 * What a headless authoring or revision session of `kind` reads first. A spec
 * gets `sessionInstructions`: its contract without the Markdown layout, the
 * contract-wins sentence, then the default spec doctrine. A plan still gets
 * the whole `phax-planning` skill. Fails (the Result's failure, a sentence
 * naming the skill file) when the contract's layout markers are malformed; a
 * read failure is the effect's error.
 */
export function readAuthoringInstructions(
  kind: ArtifactKind,
): Effect.Effect<Result.Result<string, string>, FsError, FileSystem> {
  return Effect.gen(function* () {
    if (kind === "plan") {
      const fs = yield* FileSystem;
      return Result.succeed(yield* fs.readText(bundledSkillPath(DOCTRINE_SKILLS.plan.contract)));
    }
    const { contractSkill, defaultDoctrine } = yield* readBundledInstructions("spec");
    return Result.match(headlessContract(contractSkill.text), {
      onFailure: (reason) =>
        Result.fail(
          `the contract skill ${contractSkill.path} has a malformed layout block: ${reason}`,
        ),
      onSuccess: (contract) =>
        Result.succeed(
          sessionInstructions({
            contract,
            doctrine: { kind: "default", name: defaultDoctrine.name, text: defaultDoctrine.text },
          }),
        ),
    });
  });
}

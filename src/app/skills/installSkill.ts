import { join } from "node:path";
import { Effect } from "effect";
import { FileSystem, FsError } from "../../ports/fs.js";
import { SkillInstallError } from "../../domain/errors.js";
import { EXPOSED_SKILL_NAMES, findExposedSkill } from "../../domain/skills/catalog.js";
import { resolveSkillDestination } from "../../domain/skills/destination.js";
import type { SkillTarget, SkillScope } from "../../domain/skills/types.js";

export interface InstallSkillInput {
  skillName: string;
  target: SkillTarget;
  scope: SkillScope;
  projectRoot: string;
  homeDir: string;
  bundleRoot: string;
}

export interface InstallSkillResult {
  target: SkillTarget;
  scope: SkillScope;
  skillName: string;
  destination: string;
  status: "created" | "updated" | "already-present";
}

function mapFsError(context: string): (e: FsError) => SkillInstallError {
  return (e) => new SkillInstallError({ message: `${context}: ${e.message}` });
}

export function installSkill(
  input: InstallSkillInput,
): Effect.Effect<InstallSkillResult, SkillInstallError, FileSystem> {
  return Effect.gen(function* () {
    const { skillName, target, scope, projectRoot, homeDir, bundleRoot } = input;
    const fs = yield* FileSystem;

    const skill = findExposedSkill(skillName);
    if (skill === null) {
      return yield* Effect.fail(
        new SkillInstallError({
          message: `the skill \`${skillName}\` is not one that phax exposes\nhelp: name one of ${EXPOSED_SKILL_NAMES.map((name) => `\`${name}\``).join(", ")}`,
        }),
      );
    }

    const { skillDir } = resolveSkillDestination({
      target,
      scope,
      projectRoot,
      homeDir,
      skillName,
    });

    // Validate bundle: every manifest file must exist in the bundle
    const bundled: { readonly file: string; readonly content: string }[] = [];
    for (const file of skill.files) {
      const bundlePath = join(bundleRoot, skill.sourceDir, file);
      const content = yield* Effect.mapError(
        fs.readText(bundlePath),
        (e: FsError) =>
          new SkillInstallError({
            message: `the bundled skill file \`${bundlePath}\` is missing: ${e.message}`,
          }),
      );
      bundled.push({ file, content });
    }

    // Compute status by comparing destination to bundle
    const skillDirExists = yield* Effect.mapError(
      fs.exists(skillDir),
      mapFsError(`the skill directory \`${skillDir}\` cannot be checked`),
    );

    let status: "created" | "updated" | "already-present";
    if (!skillDirExists) {
      status = "created";
    } else {
      let allIdentical = true;
      for (const { file, content } of bundled) {
        const destPath = join(skillDir, file);
        const destExists = yield* Effect.mapError(
          fs.exists(destPath),
          mapFsError(`\`${destPath}\` cannot be checked`),
        );
        if (!destExists) {
          allIdentical = false;
          break;
        }
        const destContent = yield* Effect.mapError(
          fs.readText(destPath),
          mapFsError(`\`${destPath}\` cannot be read`),
        );
        if (destContent !== content) {
          allIdentical = false;
          break;
        }
      }
      status = allIdentical ? "already-present" : "updated";
    }

    // Write files unless already-present
    if (status !== "already-present") {
      for (const { file, content } of bundled) {
        const destPath = join(skillDir, file);
        yield* Effect.mapError(
          fs.writeAtomic(destPath, content),
          mapFsError(`\`${destPath}\` cannot be written`),
        );
      }
    }

    // Post-validate: required file must exist
    const requiredPath = join(skillDir, skill.requiredFile);
    const requiredExists = yield* Effect.mapError(
      fs.exists(requiredPath),
      mapFsError(`the required file \`${requiredPath}\` cannot be checked`),
    );
    if (!requiredExists) {
      return yield* Effect.fail(
        new SkillInstallError({
          message: `the required file \`${requiredPath}\` is missing after the install wrote the skill`,
        }),
      );
    }

    return { target, scope, skillName, destination: skillDir, status };
  });
}

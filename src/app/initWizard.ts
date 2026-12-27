import { basename, join } from "node:path";
import { Effect, Result } from "effect";
import { FileSystem, type FsError } from "../ports/fs.js";
import { Git, type GitError } from "../ports/git.js";
import { GitHub, type GitHubError } from "../ports/github.js";
import { Prompt, type PromptCancelled, type PromptError } from "../ports/prompt.js";
import { decodePackageJson, type PackageJson } from "../schemas/packageJson.js";
import { currentSchemaUrl, readPhaxConfigFile } from "../schemas/persisted.js";
import { resolveRecordsConfig } from "../schemas/recordsConfig.js";
import { decodeNamespace } from "../domain/branded.js";
import {
  detectName,
  detectPackageManager,
  LOCK_FILES,
  packageManagerNote,
  suggestGateCommands,
  type PackageManagerDetection,
} from "../domain/init/detect.js";
import { buildPhaxConfig, type WizardAnswers } from "../domain/init/buildConfig.js";
import { askRecordsAnswers } from "./configureRecords.js";
import { reconcileRecordsSync } from "./recordsSync.js";
import { effectiveStateRoot } from "./projectContext.js";
import type { UsableHome } from "./phaxHome.js";
import { serializePhaxConfig } from "./initProject.js";

/** What runInitWizard answers: phax.json already there, or created with the manager it wrote commands for. */
export type InitWizardResult =
  | { readonly kind: "already_initialized"; readonly configPath: string }
  | {
      readonly kind: "created";
      readonly configPath: string;
      readonly schemaReference: string;
      readonly packageManager: PackageManagerDetection & { readonly note: string | null };
    };

function safeParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

export function runInitWizard(input: {
  cwd: string;
  force?: boolean;
  interactive: boolean;
  /** The command's phax home: where the runs live, as phax init writes no state.root. */
  home: UsableHome;
}): Effect.Effect<
  InitWizardResult,
  FsError | GitError | GitHubError | PromptError | PromptCancelled,
  Prompt | FileSystem | Git | GitHub
> {
  const { cwd, force = false, interactive, home } = input;
  const configPath = join(cwd, "phax.json");
  const schemaReference = currentSchemaUrl("phax-config");

  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const prompt = yield* Prompt;

    const exists = yield* fs.exists(configPath);

    let existingName: string | undefined;

    if (exists && !force) {
      if (!interactive) {
        return { kind: "already_initialized" as const, configPath };
      }
      const existingText = yield* Effect.catch(fs.readText(configPath), () => Effect.succeed("{}"));
      // Either shape gives its name; a phax.json the bridge refuses gives none.
      const parsedConfig = Result.getOrNull(
        readPhaxConfigFile(configPath, safeParseJson(existingText)),
      );
      existingName = parsedConfig?.value.name;

      const reconfigure = yield* prompt.confirm({
        message: "phax.json already exists. Reconfigure it?",
        initialValue: true,
      });
      if (!reconfigure) {
        return { kind: "already_initialized" as const, configPath };
      }
    }

    const pkgText = yield* Effect.catch(fs.readText(join(cwd, "package.json")), () =>
      Effect.succeed("{}"),
    );
    const pkg = Result.getOrElse(
      decodePackageJson(safeParseJson(pkgText)),
      (): PackageJson => ({}),
    );

    const lockFiles: string[] = [];
    for (const lock of LOCK_FILES) {
      if (yield* fs.exists(join(cwd, lock.name))) lockFiles.push(lock.name);
    }
    const detection = detectPackageManager(pkg, lockFiles);
    const pm = detection.name;
    const detectedName = existingName ?? detectName(pkg, basename(cwd));
    const suggestions = suggestGateCommands(pkg, pm);
    const note = packageManagerNote(detection);
    const exampleTest =
      suggestGateCommands({ scripts: { test: "" } }, pm)[0]?.command ?? "npm run test";

    let answers: WizardAnswers;

    if (interactive) {
      yield* prompt.intro("phax init — configure your project");

      const name = yield* prompt.text({
        message: "Project slug (name)",
        defaultValue: detectedName,
        validate: (value) => {
          const result = decodeNamespace(value);
          return Result.isFailure(result)
            ? "the name does not match `^[a-z][a-z0-9-]*$`, as `my-project` does"
            : undefined;
        },
      });

      let gateCommands: ReadonlyArray<string>;
      if (suggestions.length > 0) {
        if (note !== null) yield* prompt.note(note, "Package manager");
        gateCommands = yield* prompt.multiselect({
          message: "Select gate commands (run before merge)",
          options: suggestions.map((s) => ({
            value: s.command,
            label: s.command,
            hint: s.script,
          })),
          initialValues: suggestions.filter((s) => s.recommended).map((s) => s.command),
        });
      } else {
        const cmd = yield* prompt.text({
          message: `Gate command (e.g. ${exampleTest})`,
          placeholder: exampleTest,
        });
        gateCommands = cmd ? [cmd] : [];
      }

      const complianceEnabled = yield* prompt.confirm({
        message: "Enable compliance review?",
        initialValue: false,
      });

      const publishAuto = yield* prompt.confirm({
        message: "Automatically publish (push branch / create PR) when a run reaches review?",
        initialValue: false,
      });

      let publishPushBranch = true;
      let publishCreatePr = true;
      if (publishAuto) {
        publishPushBranch = yield* prompt.confirm({
          message: "Push branch after run?",
          initialValue: true,
        });
        publishCreatePr = yield* prompt.confirm({
          message: "Create pull request after run?",
          initialValue: true,
        });
      }

      const recordsEnabled = yield* prompt.confirm({
        message: "Record each phase's artifacts (prompt, diff, transcript) as it runs?",
        initialValue: false,
      });

      let records: WizardAnswers["records"];
      if (recordsEnabled) {
        const github = yield* GitHub;
        const { visibility } = yield* github.visibility(cwd);
        records = yield* askRecordsAnswers({ visibility });
      }

      answers = {
        name,
        gateCommands,
        complianceEnabled,
        publishAuto,
        publishPushBranch,
        publishCreatePr,
        ...(records !== undefined ? { records } : {}),
      };

      yield* prompt.outro("Done! Run `phax validate` or `phax run` to get started.");
    } else {
      answers = {
        name: detectedName,
        gateCommands: suggestions.filter((s) => s.recommended).map((s) => s.command),
        complianceEnabled: false,
        publishAuto: false,
        publishPushBranch: true,
        publishCreatePr: true,
      };
    }

    const config = buildPhaxConfig(answers);
    yield* fs.writeAtomic(configPath, serializePhaxConfig(config));

    if (answers.records !== undefined) {
      yield* reconcileRecordsSync({
        records: resolveRecordsConfig(answers.records),
        // phax init writes no state.root, so the runs live in the command's phax home.
        stateRoot: effectiveStateRoot(undefined, home),
        namespace: answers.name,
      });
    }

    // The note is about the commands phax init chose, so it goes with a file that holds one.
    const written = answers.gateCommands;
    const wroteSuggestion = suggestions.some((s) => written.includes(s.command));

    return {
      kind: "created" as const,
      configPath,
      schemaReference,
      packageManager: { ...detection, note: wroteSuggestion ? note : null },
    };
  });
}

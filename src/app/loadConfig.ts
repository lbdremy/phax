import { readFileSync, existsSync, lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { homedir } from "node:os";
import { execFileSync } from "node:child_process";
import { Result, Schema } from "effect";
import {
  ConfigValidationError,
  type OlderConfigLayer,
  OlderConfigLayersError,
  OlderStampConfigError,
} from "../domain/errors.js";
import { decodeNamespace } from "../domain/branded.js";
import { mergeConfigLayers } from "../domain/config/mergeLayers.js";
import { parseGitmodulesPaths } from "../domain/config/gitmodules.js";
import {
  codeRootMessage,
  codeRootProblem,
  phaxConfigCandidates,
} from "../domain/config/codeLink.js";
import { findDuplicateCommand } from "../domain/gate/commandWords.js";
import { describePartialRefusal, parsePartialCommand } from "../domain/gate/partialCommand.js";
import { pipeRefusals } from "../domain/gate/pipeRefusals.js";
import { isPhaseWorktree } from "../domain/security/phaseGuard.js";
import { type Protection, submoduleConflict } from "../domain/security/protectedPaths.js";
import {
  type StepList,
  beforeGateRefusals,
  placeSteps,
  runOrder,
  runOrderRefusals,
  stepRefusals,
} from "../domain/gate/beforeGate.js";
import { phaxHomeFile } from "../domain/phaxHome.js";
import type { UsableHome } from "./phaxHome.js";
import { PHAX_CONTEXT_DIR } from "./phaxContext.js";
import {
  type ResolvedConfig,
  type PhaxConfig,
  type PhaxUserOverlay,
  DEFAULT_EXTRACT_MODEL,
  resolvePublishConfig,
  resolveComplianceReviewConfig,
  resolveCodeReviewConfig,
  resolveAuthoringConfig,
} from "../schemas/phaxConfig.js";
import { resolveSecurityConfig, DEFAULT_SECURITY_PROFILE } from "../schemas/securityConfig.js";
import { resolveRecordsConfig } from "../schemas/recordsConfig.js";
import {
  classifyConfigLayerStamp,
  isOlderStampRefusal,
  readPhaxConfigFile,
  readPhaxUserOverlayFile,
} from "../schemas/persisted.js";
import { architectureGlobProblem } from "../schemas/architecture.js";

const MISSING_NAME_MESSAGE =
  'the project name is missing in `phax.json`\nhelp: add a `name` field, for example `"name": "louloupapers"`';

function validateNameField(raw: unknown): ConfigValidationError | undefined {
  const name = isRecord(raw) ? raw["name"] : undefined;
  if (typeof name !== "string" || name === "") {
    return new ConfigValidationError({ message: MISSING_NAME_MESSAGE, path: "name" });
  }
  const result = decodeNamespace(name);
  if (Result.isFailure(result)) {
    return new ConfigValidationError({ message: MISSING_NAME_MESSAGE, path: "name" });
  }
  return undefined;
}

// The 0.32.0 spelling of the acceptance provider key. A layer owning it is
// refused before the decode, naming its own file, so the remedy is the new key
// rather than an unknown-key error (or a silently ignored block).
function retiredOraclesKeyError(raw: unknown, filePath: string): ConfigValidationError | undefined {
  if (typeof raw !== "object" || raw === null || !Object.hasOwn(raw, "oracles")) {
    return undefined;
  }
  return new ConfigValidationError({
    message: `${filePath}: \`oracles\` is no longer read\nhelp: write \`acceptance\` in its place`,
    path: filePath,
  });
}

function findGitRoot(startDir: string): string | undefined {
  try {
    const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: startDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return root.length > 0 ? root : undefined;
  } catch {
    return undefined;
  }
}

function findPhaxConfig(startDir: string, gitRoot: string): string | undefined {
  return phaxConfigCandidates(startDir, gitRoot).find((candidate) => existsSync(candidate));
}

function expandTilde(p: string): string {
  if (p === "~" || p.startsWith("~/")) {
    return join(homedir(), p.slice(2));
  }
  return p;
}

function validateWorkspacePaths(
  config: PhaxConfig,
  gitRoot: string,
): ConfigValidationError | undefined {
  if (!config.workspaces) return undefined;
  for (const ws of config.workspaces) {
    const absPath = resolve(gitRoot, ws.path);
    if (!absPath.startsWith(gitRoot + "/") && absPath !== gitRoot) {
      return new ConfigValidationError({
        message: `the path \`${ws.path}\` of the workspace \`${ws.id}\` is outside the repository root \`${gitRoot}\``,
        path: `workspaces[${ws.id}].path`,
      });
    }
  }
  return undefined;
}

function validateUniqueWorkspaceIds(config: PhaxConfig): ConfigValidationError | undefined {
  if (!config.workspaces || config.workspaces.length === 0) return undefined;
  const ids = config.workspaces.map((ws) => ws.id);
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) {
      return new ConfigValidationError({
        message: `the workspace id \`${id}\` is declared more than once`,
        path: "workspaces[].id",
      });
    }
    seen.add(id);
  }
  return undefined;
}

// `still failing` matches a step by its command in the previous attempt, so
// a profile may list each command once (top-level and workspace profiles).
function validateUniqueGateCommands(config: PhaxConfig): ConfigValidationError | undefined {
  const profileSets: { readonly prefix: string; readonly profiles: typeof config.gateProfiles }[] =
    [
      { prefix: "gateProfiles", profiles: config.gateProfiles },
      ...(config.workspaces ?? []).flatMap((ws) =>
        ws.gateProfiles
          ? [{ prefix: `workspaces[${ws.id}].gateProfiles`, profiles: ws.gateProfiles }]
          : [],
      ),
    ];
  for (const { prefix, profiles } of profileSets) {
    for (const [profile, { steps }] of Object.entries(profiles)) {
      const duplicate = findDuplicateCommand(steps);
      if (duplicate) {
        const path = `${prefix}.${profile}.steps`;
        return new ConfigValidationError({
          message: `${path} lists the command "${duplicate.command}" twice (steps ${duplicate.first} and ${duplicate.second})`,
          path,
        });
      }
    }
  }
  return undefined;
}

// The keys only phax.json may carry; a user overlay that has one is refused.
const PROJECT_ONLY_KEYS = ["assignments", "protectedPaths", "code", "finishes"] as const;

// The keys a finish may set.
const FINISH_KEYS = ["complianceReview", "codeReview", "publish"] as const;

// phax.json's raw `finishes`, checked before the full decode so each refusal
// names the finish and the key at fault: a value that is not an object of
// objects, a finish holding a key other than FINISH_KEYS, and a finish holding
// none of them. A wrong value type is left to the decode.
function finishesError(raw: unknown, configPath: string): ConfigValidationError | undefined {
  if (!isRecord(raw) || !Object.hasOwn(raw, "finishes")) return undefined;
  const refuse = (message: string) => new ConfigValidationError({ message, path: configPath });
  const finishes = raw["finishes"];
  if (!isRecord(finishes)) {
    return refuse("finishes: an object from a finish id to a finish is required");
  }
  const allowed: readonly string[] = FINISH_KEYS;
  for (const [id, finish] of Object.entries(finishes)) {
    if (!isRecord(finish)) {
      return refuse(
        `finishes.${id}: an object is required; a finish sets complianceReview, codeReview or publish`,
      );
    }
    const foreign = Object.keys(finish).find((key) => !allowed.includes(key));
    if (foreign !== undefined) {
      return refuse(
        `finishes.${id}: "${foreign}" is not a finish setting; a finish sets only complianceReview, codeReview and publish`,
      );
    }
    if (Object.keys(finish).length === 0) {
      return refuse(
        `finishes.${id} sets nothing; a finish sets complianceReview, codeReview or publish`,
      );
    }
  }
  return undefined;
}

// The submodule paths of the repository's .gitmodules; none without the file.
function readSubmodulePaths(
  gitRoot: string,
  configPath: string,
): Result.Result<readonly string[], ConfigValidationError> {
  const file = join(gitRoot, ".gitmodules");
  if (!existsSync(file)) return Result.succeed([]);
  try {
    return Result.succeed(parseGitmodulesPaths(readFileSync(file, "utf8")));
  } catch (err) {
    return Result.fail(
      new ConfigValidationError({
        message: `\`${file}\` cannot be read: ${String(err)}`,
        path: configPath,
      }),
    );
  }
}

// phax.json's raw `protectedPaths`, checked before the full decode so each
// refusal names the entry at fault (`protectedPaths[N]`) and the dialect rule it
// breaks, then against the submodules .gitmodules declares: a submodule's files
// are not part of this repository's tree. Last, an entry naming a directory is
// refused, since it would protect none of the files in it.
function protectedPathsError(
  raw: unknown,
  configPath: string,
  gitRoot: string,
): ConfigValidationError | undefined {
  if (!isRecord(raw) || !Object.hasOwn(raw, "protectedPaths")) {
    return undefined;
  }
  const declared = raw["protectedPaths"];
  const refuse = (message: string) => new ConfigValidationError({ message, path: configPath });
  if (!Array.isArray(declared) || declared.length === 0) {
    return refuse("protectedPaths: a non-empty list of globs is required");
  }
  for (const [index, glob] of declared.entries()) {
    if (typeof glob !== "string") {
      return refuse(`protectedPaths[${index}]: a glob string is required`);
    }
    const problem = architectureGlobProblem(glob);
    if (problem !== undefined) return refuse(`protectedPaths[${index}]: ${problem}`);
  }
  const submodules = readSubmodulePaths(gitRoot, configPath);
  if (Result.isFailure(submodules)) return submodules.failure;
  const conflict = submoduleConflict(declared as readonly string[], submodules.success);
  if (conflict !== undefined) {
    return refuse(
      `protectedPaths[${conflict.index}]: ${JSON.stringify(conflict.glob)} is inside the submodule ${conflict.submodule}`,
    );
  }
  const directory = literalDirectory(declared as readonly string[], gitRoot);
  if (directory !== undefined) {
    return refuse(
      `protectedPaths[${directory.index}]: ${JSON.stringify(directory.glob)} is a directory; protect its files with ${JSON.stringify(`${directory.glob}/**`)}`,
    );
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The raw `partial` of every gate step, in phax.json or a user overlay, checked
// before the full decode so each refusal names the step's bracketed path, the
// variant and the construct. A non-string variant is left to the decode.
function partialCommandsError(raw: unknown, configPath: string): ConfigValidationError | undefined {
  const refuse = (message: string) => new ConfigValidationError({ message, path: configPath });
  const usage = 'declare "files", "diff" or both';
  const checkProfiles = (prefix: string, profiles: unknown): ConfigValidationError | undefined => {
    if (!isRecord(profiles)) return undefined;
    for (const [profile, entry] of Object.entries(profiles)) {
      const steps = isRecord(entry) ? entry["steps"] : undefined;
      if (!Array.isArray(steps)) continue;
      for (const [index, step] of steps.entries()) {
        if (!isRecord(step) || !Object.hasOwn(step, "partial")) continue;
        const path = `${prefix}.${profile}.steps[${index}].partial`;
        const partial = step["partial"];
        if (!isRecord(partial)) return refuse(`${path}: ${usage}`);
        const unknownKey = Object.keys(partial).find((key) => key !== "files" && key !== "diff");
        if (unknownKey !== undefined) {
          return refuse(
            `${path}: ${JSON.stringify(unknownKey)} is not a partial variant; ${usage}`,
          );
        }
        if (!Object.hasOwn(partial, "files") && !Object.hasOwn(partial, "diff")) {
          return refuse(`${path}: ${usage}`);
        }
        for (const variant of ["files", "diff"] as const) {
          const command = partial[variant];
          if (typeof command !== "string") continue;
          const parsed = parsePartialCommand(command, variant);
          if (Result.isFailure(parsed)) {
            return refuse(`${path}.${variant}: ${describePartialRefusal(parsed.failure)}`);
          }
        }
      }
    }
    return undefined;
  };
  if (!isRecord(raw)) return undefined;
  const top = checkProfiles("gateProfiles", raw["gateProfiles"]);
  if (top) return top;
  const workspaces = raw["workspaces"];
  if (!Array.isArray(workspaces)) return undefined;
  for (const [index, workspace] of workspaces.entries()) {
    if (!isRecord(workspace)) continue;
    const id = typeof workspace["id"] === "string" ? workspace["id"] : String(index);
    const found = checkProfiles(`workspaces[${id}].gateProfiles`, workspace["gateProfiles"]);
    if (found) return found;
  }
  return undefined;
}

const PROFILE_KEYS = ["protectedPaths", "beforeGate", "steps"] as const;
const PROFILE_SHAPE = `{ ${PROFILE_KEYS.map((key) => JSON.stringify(key)).join(", ")} }`;
const UPGRADING_GUIDE = "docs/upgrading.md";

// Every gate profile of a layer, top-level and in workspace entries, checked
// before the decode: a profile written as a list of steps (the shape before
// 0.43.0) or an object missing one of its three keys is refused naming the
// profile's path and the upgrading guide, rather than as a decode mismatch.
function gateProfileShapeError(raw: unknown, refuse: (message: string) => ConfigValidationError) {
  const checkProfiles = (prefix: string, profiles: unknown): ConfigValidationError | undefined => {
    if (!isRecord(profiles)) return undefined;
    for (const [id, profile] of Object.entries(profiles)) {
      const path = `${prefix}.${id}`;
      if (Array.isArray(profile)) {
        return refuse(
          `${path} is a list of steps, but a profile is now ${PROFILE_SHAPE}\nmore: ${UPGRADING_GUIDE}`,
        );
      }
      if (!isRecord(profile)) continue;
      const missing = PROFILE_KEYS.find((key) => !Object.hasOwn(profile, key));
      if (missing !== undefined) {
        return refuse(
          `${path} is missing \`${missing}\`, because a profile is ${PROFILE_SHAPE}\nmore: ${UPGRADING_GUIDE}`,
        );
      }
    }
    return undefined;
  };
  if (!isRecord(raw)) return undefined;
  const top = checkProfiles("gateProfiles", raw["gateProfiles"]);
  if (top) return top;
  const workspaces = raw["workspaces"];
  if (!Array.isArray(workspaces)) return undefined;
  for (const [index, workspace] of workspaces.entries()) {
    if (!isRecord(workspace)) continue;
    const id = typeof workspace["id"] === "string" ? workspace["id"] : String(index);
    const found = checkProfiles(`workspaces[${id}].gateProfiles`, workspace["gateProfiles"]);
    if (found) return found;
  }
  return undefined;
}

// phax.json's required top-level `beforeGate`, refused by name when absent so
// a configuration written before 0.43.0 is pointed at the upgrading guide.
function missingBeforeGateError(
  raw: unknown,
  configPath: string,
): ConfigValidationError | undefined {
  if (!isRecord(raw) || Object.hasOwn(raw, "beforeGate")) return undefined;
  return new ConfigValidationError({
    message: `\`phax.json\` is missing \`beforeGate\`\nhelp: write \`"beforeGate": []\` to run no before-gate step\nmore: ${UPGRADING_GUIDE}`,
    path: configPath,
  });
}

// Every gate profile of a layer as written, top-level then in workspace
// entries, with its path (`gateProfiles.<id>` or `workspaces[<ws>].gateProfiles.<id>`).
function rawProfiles(
  raw: unknown,
): readonly { readonly path: string; readonly profile: Readonly<Record<string, unknown>> }[] {
  if (!isRecord(raw)) return [];
  const found: { path: string; profile: Readonly<Record<string, unknown>> }[] = [];
  const collect = (prefix: string, profiles: unknown): void => {
    if (!isRecord(profiles)) return;
    for (const [id, profile] of Object.entries(profiles)) {
      if (isRecord(profile)) found.push({ path: `${prefix}.${id}`, profile });
    }
  };
  collect("gateProfiles", raw["gateProfiles"]);
  const workspaces = raw["workspaces"];
  if (Array.isArray(workspaces)) {
    for (const [index, workspace] of workspaces.entries()) {
      if (!isRecord(workspace)) continue;
      const id = typeof workspace["id"] === "string" ? workspace["id"] : String(index);
      collect(`workspaces[${id}].gateProfiles`, workspace["gateProfiles"]);
    }
  }
  return found;
}

const stepListOf = (path: string, value: unknown, file?: string): StepList<unknown> => ({
  path,
  steps: Array.isArray(value) ? value : [],
  ...(file !== undefined ? { file } : {}),
});

// phax.json's before-gate lists as written: the global list, then each
// profile's (top-level and workspace entries).
function rawBeforeGateLists(raw: unknown): {
  readonly global: StepList<unknown>;
  readonly profiles: readonly StepList<unknown>[];
} {
  return {
    global: stepListOf("beforeGate", isRecord(raw) ? raw["beforeGate"] : undefined),
    profiles: rawProfiles(raw).map(({ path, profile }) =>
      stepListOf(`${path}.beforeGate`, profile["beforeGate"]),
    ),
  };
}

// The globs phax.json declares beside its top-level `protectedPaths`: each
// profile's `protectedPaths` and every step's `runsFrom` and `protectedWrites`,
// each with its entry. Non-strings are left to the decode.
function declaredStepGlobs(
  raw: unknown,
): readonly { readonly entry: string; readonly glob: string; readonly writes: boolean }[] {
  const globs: { entry: string; glob: string; writes: boolean }[] = [];
  const strings = (entry: string, value: unknown, writes: boolean): void => {
    if (!Array.isArray(value)) return;
    for (const [index, glob] of value.entries()) {
      if (typeof glob === "string") globs.push({ entry: `${entry}[${index}]`, glob, writes });
    }
  };
  for (const { path, profile } of rawProfiles(raw)) {
    strings(`${path}.protectedPaths`, profile["protectedPaths"], false);
  }
  const { global, profiles } = rawBeforeGateLists(raw);
  for (const list of [global, ...profiles]) {
    for (const { place, step } of placeSteps(list)) {
      if (!isRecord(step)) continue;
      strings(`${place}.runsFrom`, step["runsFrom"], false);
      strings(`${place}.protectedWrites`, step["protectedWrites"], true);
    }
  }
  return globs;
}

// phax.json's before-gate declarations, checked before the decode so each
// refusal names the entry at fault: the rules of src/domain/gate/beforeGate.ts
// over every run order, then each profile `protectedPaths`, `runsFrom` and
// `protectedWrites` glob as the top-level `protectedPaths` is checked (the
// dialect, the submodules, a literal naming a directory). Every refusal is
// answered, one per line.
function beforeGateError(
  raw: unknown,
  configPath: string,
  relativeConfigPath: string,
  gitRoot: string,
): ConfigValidationError | undefined {
  const refusals: string[] = [
    ...beforeGateRefusals({
      ...rawBeforeGateLists(raw),
      configPath: relativeConfigPath,
    }),
  ];
  const declared = declaredStepGlobs(raw);
  for (const { entry, glob } of declared) {
    const problem = architectureGlobProblem(glob);
    if (problem !== undefined) refusals.push(`${entry}: ${problem}`);
  }
  const submodules = readSubmodulePaths(gitRoot, configPath);
  if (Result.isFailure(submodules)) return submodules.failure;
  for (const { entry, glob } of declared) {
    const conflict = submoduleConflict([glob], submodules.success);
    if (conflict !== undefined) {
      refusals.push(
        `${entry}: ${JSON.stringify(glob)} is inside the submodule ${conflict.submodule}`,
      );
    }
  }
  const directory = literalDirectory(
    declared.map(({ glob }) => glob),
    gitRoot,
  );
  const at = directory === undefined ? undefined : declared[directory.index];
  if (at !== undefined) {
    const quoted = JSON.stringify(at.glob);
    refusals.push(
      at.writes
        ? `${at.entry}: ${quoted} is a directory; name each file the step writes`
        : `${at.entry}: ${quoted} is a directory; protect its files with ${JSON.stringify(`${at.glob}/**`)}`,
    );
  }
  if (refusals.length === 0) return undefined;
  return new ConfigValidationError({
    message: `\`${configPath}\` has entries that phax does not accept:\n${refusals.map((r) => `  ${r}`).join("\n")}`,
    path: configPath,
  });
}

// The pipes of a layer as written (`pipeRefusals`), checked before its decode
// so each refusal names the step that holds the pipe, prefixed with `file`.
function pipeError(raw: unknown, file: string, path: string): ConfigValidationError | undefined {
  const refusals = pipeRefusals(raw);
  if (refusals.length === 0) return undefined;
  return new ConfigValidationError({
    message: refusals.map((refusal) => `${file}: ${refusal}`).join("\n"),
    path,
  });
}

// What a `workspaces` entry's gate profile may not declare, in any layer: a
// `protectedPaths` or a `beforeGate` that is not empty. The protected list is
// read off the top-level profiles alone, and no command selects a workspace,
// so such a declaration would neither run nor protect anything.
function workspaceProfileRefusals(raw: unknown): readonly string[] {
  const refusals: string[] = [];
  for (const { path, profile } of rawProfiles(raw)) {
    if (!path.startsWith("workspaces[")) continue;
    for (const key of ["protectedPaths", "beforeGate"] as const) {
      const value = profile[key];
      if (Array.isArray(value) && value.length > 0) {
        refusals.push(
          `${path}.${key} is accepted only in a top-level gate profile, since no command selects a workspace; write []`,
        );
      }
    }
  }
  return refusals;
}

// phax.json's workspace gate profiles, held to `workspaceProfileRefusals`.
function workspaceProfileError(
  raw: unknown,
  configPath: string,
): ConfigValidationError | undefined {
  const refusals = workspaceProfileRefusals(raw);
  if (refusals.length === 0) return undefined;
  return new ConfigValidationError({
    message: `\`${configPath}\` has entries that phax does not accept:\n${refusals.map((r) => `  ${r}`).join("\n")}`,
    path: configPath,
  });
}

// What an overlay may not declare, checked before its decode so the refusal
// names the overlay and the key: a top-level `beforeGate`, a profile
// `protectedPaths` that is not empty, and a step with `protectedWrites` or
// `runsFrom`. Each overlay step is then held to the rules a step earns alone
// (an empty command list). A workspace entry's profile is held to
// `workspaceProfileRefusals`, as in phax.json.
function overlayProtectionError(raw: unknown, filePath: string): ConfigValidationError | undefined {
  if (!isRecord(raw)) return undefined;
  const refusals: string[] = [...workspaceProfileRefusals(raw)];
  if (Object.hasOwn(raw, "beforeGate")) refusals.push("beforeGate is accepted only in phax.json");
  for (const { path, profile } of rawProfiles(raw)) {
    if (path.startsWith("workspaces[")) continue;
    const paths = profile["protectedPaths"];
    if (Array.isArray(paths) && paths.length > 0) {
      refusals.push(`${path}.protectedPaths is accepted only in phax.json; write []`);
    }
    for (const placed of placeSteps(stepListOf(`${path}.beforeGate`, profile["beforeGate"]))) {
      const step = isRecord(placed.step) ? placed.step : {};
      const writerKeys = (["protectedWrites", "runsFrom"] as const).filter((key) =>
        Object.hasOwn(step, key),
      );
      refusals.push(
        ...(writerKeys.length > 0
          ? writerKeys.map((key) => `${placed.place}.${key} is accepted only in phax.json`)
          : stepRefusals(placed)),
      );
    }
  }
  if (refusals.length === 0) return undefined;
  return new ConfigValidationError({
    message: refusals.map((refusal) => `${filePath}: ${refusal}`).join("\n"),
    path: filePath,
  });
}

// The run orders an overlay brings: phax.json's global steps with each profile
// an overlay put in place (whole, or through its workspaces), held to the
// order and doubled-id rules and named in the overlay's file.
function mergedRunOrderError(
  project: PhaxConfig,
  overlays: readonly { readonly path: string; readonly overlay: PhaxUserOverlay | undefined }[],
  configPath: string,
): ConfigValidationError | undefined {
  const global: StepList<unknown> = { path: "beforeGate", steps: project.beforeGate };
  const lists: StepList<unknown>[] = [];
  const claimed = new Set<string>();
  const workspacesFrom = overlays.find(({ overlay }) => overlay?.workspaces !== undefined);
  // Highest layer first: the local overlay, then the global one.
  for (const { path: file, overlay } of overlays) {
    for (const [id, profile] of Object.entries(overlay?.gateProfiles ?? {})) {
      if (claimed.has(id)) continue;
      claimed.add(id);
      lists.push({ path: `gateProfiles.${id}.beforeGate`, steps: profile.beforeGate, file });
    }
  }
  if (workspacesFrom !== undefined) {
    for (const workspace of workspacesFrom.overlay?.workspaces ?? []) {
      for (const [id, profile] of Object.entries(workspace.gateProfiles ?? {})) {
        lists.push({
          path: `workspaces[${workspace.id}].gateProfiles.${id}.beforeGate`,
          steps: profile.beforeGate,
          file: workspacesFrom.path,
        });
      }
    }
  }
  const refusals = [
    ...new Set(lists.flatMap((list) => runOrderRefusals(runOrder(global, list), configPath))),
  ];
  if (refusals.length === 0) return undefined;
  return new ConfigValidationError({
    message: `the overlays put the before-gate steps in a run order that phax does not accept:\n${refusals.map((r) => `  ${r}`).join("\n")}`,
    path: lists.find((list) => list.file !== undefined)?.file ?? configPath,
  });
}

// What phax.json alone declares protected: its top-level `protectedPaths`,
// its global steps and its own top-level profiles' `protectedPaths` and steps.
function protectionOf(project: PhaxConfig, configPath: string): Protection {
  return {
    configPath,
    global: project.protectedPaths ?? null,
    beforeGate: project.beforeGate,
    profiles: Object.fromEntries(
      Object.entries(project.gateProfiles).map(([id, profile]) => [
        id,
        { protectedPaths: profile.protectedPaths, beforeGate: profile.beforeGate },
      ]),
    ),
  };
}

// The first of `declared` that names one path (no `*` or `?`) and that path a
// directory: a tree in HEAD, or a directory on disk now. Such an entry matches
// no file, since a glob covers files. HEAD is read by one `git cat-file`
// fed the paths on stdin; a repository with no commit has no tree to name.
function literalDirectory(
  declared: readonly string[],
  gitRoot: string,
): { readonly index: number; readonly glob: string } | undefined {
  const literals = [...declared.entries()].filter(([, glob]) => !/[*?]/.test(glob));
  if (literals.length === 0) return undefined;
  let types: readonly string[] = [];
  try {
    types = execFileSync("git", ["cat-file", "--batch-check=%(objecttype)"], {
      cwd: gitRoot,
      encoding: "utf8",
      input: literals.map(([, glob]) => `HEAD:${glob}\n`).join(""),
      stdio: ["pipe", "pipe", "ignore"],
    }).split("\n");
  } catch {
    types = [];
  }
  const found = literals.find(([, glob], i) => {
    if (types[i] === "tree") return true;
    try {
      return lstatSync(join(gitRoot, glob)).isDirectory();
    } catch {
      return false;
    }
  });
  return found === undefined ? undefined : { index: found[0], glob: found[1] };
}

function realPathOrSelf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

// The path of the phax.json phax loaded, relative to the git root, in POSIX form.
function repoRelativeConfigPath(configPath: string, gitRoot: string): string {
  return relative(realPathOrSelf(gitRoot), realPathOrSelf(configPath)).split(sep).join("/");
}

function localUserConfigPath(projectConfigPath: string): string {
  return join(dirname(projectConfigPath), "phax.local.json");
}

const decodeJson = Schema.decodeUnknownResult(Schema.Json);

// A JSON file's content, or a refusal naming the file.
function readJsonFile(filePath: string): Result.Result<Schema.Json, ConfigValidationError> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
    // JSON.parse answers a JSON value; the decode only types it.
    return Result.mapError(
      decodeJson(parsed),
      (err) =>
        new ConfigValidationError({
          message: `\`${filePath}\` cannot be read or parsed: ${err.message}`,
          path: filePath,
        }),
    );
  } catch (err) {
    return Result.fail(
      new ConfigValidationError({
        message: `\`${filePath}\` cannot be read or parsed: ${String(err)}`,
        path: filePath,
      }),
    );
  }
}

// A user overlay's JSON as read; null when the file is absent. A file holding
// the JSON `null` is refused here, as its decode refuses it, so null keeps
// meaning absent.
function readOverlayLayer(filePath: string): Result.Result<Schema.Json, ConfigValidationError> {
  if (!existsSync(filePath)) return Result.succeed(null);
  const read = readJsonFile(filePath);
  if (Result.isFailure(read) || read.success !== null) return read;
  const refused = validateUserOverlay(null, filePath);
  return Result.isFailure(refused) ? Result.fail(refused.failure) : read;
}

// A user overlay layer as read: none when absent (null), else validated.
function overlayOfLayer(
  layer: Schema.Json,
  filePath: string,
): Result.Result<PhaxUserOverlay | undefined, ConfigValidationError> {
  return layer === null ? Result.succeed(undefined) : validateUserOverlay(layer, filePath);
}

// A user overlay as read, held to what an overlay may declare, then decoded.
function validateUserOverlay(
  raw: unknown,
  filePath: string,
): Result.Result<PhaxUserOverlay, ConfigValidationError> {
  const retiredKey = retiredOraclesKeyError(raw, filePath);
  if (retiredKey) return Result.fail(retiredKey);
  // Refused before the decode, so the refusal names the remedy rather than an
  // unknown key: the bounds and the protected files are the repository's, not a
  // workstation's.
  // A refusal of `finishes` names the overlay's file; the older keys keep their message.
  for (const key of PROJECT_ONLY_KEYS) {
    if (typeof raw === "object" && raw !== null && Object.hasOwn(raw, key)) {
      const where = key === "finishes" ? `${filePath}: ` : "";
      return Result.fail(
        new ConfigValidationError({
          message: `${where}"${key}" is accepted only in phax.json`,
          path: filePath,
        }),
      );
    }
  }
  const profileShapeRefusal = gateProfileShapeError(
    raw,
    (message) => new ConfigValidationError({ message: `${filePath}: ${message}`, path: filePath }),
  );
  if (profileShapeRefusal) return Result.fail(profileShapeRefusal);
  const pipeRefusal = pipeError(raw, filePath, filePath);
  if (pipeRefusal) return Result.fail(pipeRefusal);
  const protectionRefusal = overlayProtectionError(raw, filePath);
  if (protectionRefusal) return Result.fail(protectionRefusal);
  const partialRefusal = partialCommandsError(raw, filePath);
  if (partialRefusal) return Result.fail(partialRefusal);
  const read = readPhaxUserOverlayFile(filePath, raw);
  if (Result.isFailure(read)) {
    return Result.fail(
      new ConfigValidationError({ message: read.failure.message, path: filePath }),
    );
  }
  // Every caller has refused an overlay in the 0.47 shape before (`olderLayersRefusal`); one
  // read here is refused the same way, never used.
  if (read.success.shape !== "current") {
    return Result.fail(new OlderConfigLayersError([olderLayerOf(filePath, raw)]));
  }
  return Result.succeed(read.success.value);
}

export interface ConfigSources {
  readonly project: string;
  readonly localOverlay: string | undefined;
  readonly globalOverlay: string | undefined;
}

/**
 * Reports which config files loadConfig would read for a cwd, reusing the same
 * discovery helpers and existence rules. Returns undefined when no git root or
 * no phax.json is found (the same two conditions under which loadConfig returns Left). The
 * global overlay is looked for in `home`.
 */
export function describeConfigSources(cwd: string, home: UsableHome): ConfigSources | undefined {
  const gitRoot = findGitRoot(cwd);
  if (!gitRoot) return undefined;
  const configPath = findPhaxConfig(cwd, gitRoot);
  if (!configPath) return undefined;
  const localPath = localUserConfigPath(configPath);
  const globalPath = phaxHomeFile(home, "config.json");
  return {
    project: configPath,
    localOverlay: existsSync(localPath) ? localPath : undefined,
    globalOverlay: existsSync(globalPath) ? globalPath : undefined,
  };
}

function findGitDir(startDir: string, flag: "--git-dir" | "--git-common-dir"): string | undefined {
  try {
    const dir = execFileSync("git", ["rev-parse", "--path-format=absolute", flag], {
      cwd: startDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return dir.length > 0 ? dir : undefined;
  } catch {
    return undefined;
  }
}

export interface WorkingTreeLocation {
  /** The root of the working tree holding the cwd (a linked worktree's own root). */
  readonly root: string;
  /** The repository's main checkout: the parent of git's common dir. */
  readonly mainRoot: string;
  /** True in a linked worktree: its git dir differs from the common dir. */
  readonly isLinkedWorktree: boolean;
}

/**
 * Locates the working tree holding `cwd` and the repository's main checkout,
 * found through git's common dir. In the main checkout both are the same
 * root. `mainRoot` falls back to `root` when the common dir is not a `.git`
 * folder (a bare repository's worktree). Undefined outside any working tree.
 */
export function locateWorkingTree(cwd: string): WorkingTreeLocation | undefined {
  const root = findGitRoot(cwd);
  if (!root) return undefined;
  const commonDir = findGitDir(cwd, "--git-common-dir");
  const gitDir = findGitDir(cwd, "--git-dir");
  const mainRoot =
    commonDir !== undefined && basename(commonDir) === ".git" ? dirname(commonDir) : root;
  const isLinkedWorktree = commonDir !== undefined && gitDir !== undefined && gitDir !== commonDir;
  return { root, mainRoot, isLinkedWorktree };
}

/**
 * Whether `cwd` is inside a phase worktree (the phase guard's detection rule):
 * a linked worktree whose root holds `.phax-context/`.
 */
export function isInPhaseWorktree(cwd: string): boolean {
  const tree = locateWorkingTree(cwd);
  if (tree === undefined) return false;
  return isPhaseWorktree({
    isLinkedWorktree: tree.isLinkedWorktree,
    hasPhaxContext: existsSync(join(tree.root, PHAX_CONTEXT_DIR)),
  });
}

export function locatePhaxConfig(cwd: string): string | undefined {
  const gitRoot = findGitRoot(cwd);
  if (!gitRoot) return undefined;
  return findPhaxConfig(cwd, gitRoot);
}

export type LoadConfigError = ConfigValidationError;

/**
 * The state root of `home` outside any project: the `state.root` its own config.json declares,
 * read and checked as loadConfig reads that layer (`~` as the user's home), else `home.path`. A
 * config.json that does not load is refused as it is in a project: one in the 0.47 shape first,
 * before any other check, with an `OlderConfigLayersError` naming it and `phax schema upgrade`.
 */
export function homeStateRoot(home: UsableHome): Result.Result<string, LoadConfigError> {
  const path = phaxHomeFile(home, "config.json");
  return Result.flatMap(readOverlayLayer(path), (layer) => {
    const older = olderLayersRefusal([{ kind: "globalOverlay", path, raw: layer }]);
    if (older !== undefined) return Result.fail(older);
    return Result.map(overlayOfLayer(layer, path), (overlay) =>
      overlay?.state?.root !== undefined ? expandTilde(overlay.state.root) : home.path,
    );
  });
}

/** Which of a configuration's three layers: phax.json, phax.local.json, or the home's config.json. */
export type ConfigLayerKind = keyof ConfigLayers;

/** A configuration layer as read, at its absolute path: its JSON, null for an absent overlay. */
interface LayerAt {
  readonly kind: ConfigLayerKind;
  readonly path: string;
  readonly raw: Schema.Json;
}

/** Why a layer is in the 0.47 shape, from its own `version` and `$schema` as written. */
function olderShapeReason(raw: unknown): string {
  const layer = isRecord(raw) ? raw : {};
  const version = Object.hasOwn(layer, "version")
    ? [`"version": ${JSON.stringify(layer["version"])}`]
    : [];
  const stamp = Object.hasOwn(layer, "$schema")
    ? `$schema ${JSON.stringify(layer["$schema"])} names no published format`
    : "no $schema";
  return [...version, stamp].join(", and ");
}

function olderLayerOf(path: string, raw: unknown): OlderConfigLayer {
  return { path, reason: olderShapeReason(raw) };
}

/** A layer in the 0.47 shape, with which layer it is. */
interface OlderLayerOfKind extends OlderConfigLayer {
  readonly kind: ConfigLayerKind;
}

/**
 * The layers in the 0.47 shape, in the order given, each classified by its stamp through the
 * bridge (`classifyConfigLayerStamp`) before any decode or any other check; an absent overlay
 * (null) and a layer that is not a JSON object are left to the checks after. A stamp the bridge
 * refuses (a newer phax's, another format's) fails with that layer's error, naming its file.
 */
export function olderConfigLayers(
  layers: readonly LayerAt[],
): Result.Result<readonly OlderLayerOfKind[], ConfigValidationError> {
  const older: OlderLayerOfKind[] = [];
  for (const { kind, path, raw } of layers) {
    if (!isRecord(raw)) continue;
    const format = kind === "project" ? "phax-config" : "phax-user-overlay";
    const stamp = classifyConfigLayerStamp(format, path, raw);
    if (Result.isFailure(stamp)) {
      return Result.fail(new ConfigValidationError({ message: stamp.failure.message, path }));
    }
    if (stamp.success === "pre-schema") older.push({ kind, ...olderLayerOf(path, raw) });
  }
  return Result.succeed(older);
}

// `olderConfigLayers` as one refusal: a layer the bridge refuses, else every older layer gathered
// into one `OlderConfigLayersError`; undefined when every layer is current.
function olderLayersRefusal(layers: readonly LayerAt[]): ConfigValidationError | undefined {
  const older = olderConfigLayers(layers);
  if (Result.isFailure(older)) return older.failure;
  const [first, ...rest] = older.success.map(({ path, reason }) => ({ path, reason }));
  return first === undefined ? undefined : new OlderConfigLayersError([first, ...rest]);
}

/** The three layers of a configuration whose phax.json is at `configPath`, each at its file. */
export function layersAt(
  layers: ConfigLayers,
  configPath: string,
  home: UsableHome,
): readonly LayerAt[] {
  return [
    { kind: "project", path: configPath, raw: layers.project },
    { kind: "localOverlay", path: localUserConfigPath(configPath), raw: layers.localOverlay },
    { kind: "globalOverlay", path: phaxHomeFile(home, "config.json"), raw: layers.globalOverlay },
  ];
}

/**
 * The three configuration layers as read, before any check: phax.json's JSON, and each user
 * overlay's (phax.local.json beside phax.json, config.json in the phax home), null when absent.
 */
export interface ConfigLayers {
  readonly project: Schema.Json;
  readonly localOverlay: Schema.Json;
  readonly globalOverlay: Schema.Json;
}

/** The absolute path of each layer phax read; null for an overlay that was absent. */
interface ConfigLayerFiles {
  readonly project: string;
  readonly localOverlay: string | null;
  readonly globalOverlay: string | null;
}

/** A configuration loaded from disk: resolved, with the layers it was resolved from. */
export interface LoadedConfig {
  readonly config: ResolvedConfig;
  readonly layers: ConfigLayers;
  readonly files: ConfigLayerFiles;
  /**
   * The root of the working tree the layers were read in: the main checkout for
   * `loadConfigFromMainCheckout`, whatever working tree `config.repoRoot` names.
   */
  readonly configRoot: string;
}

/**
 * The two roots a configuration resolves against: the working tree it acts on (`repoRoot`: its
 * HEAD and files back the checks of the declared globs, and it is `ResolvedConfig.repoRoot`),
 * and the one phax.json was read in (`configRoot`: phax.json's repository path is taken against
 * it). The same root, except for a configuration read from the main checkout by a command
 * invoked in a linked worktree.
 */
export interface ConfigRoots {
  readonly repoRoot: string;
  readonly configRoot: string;
}

/**
 * The configuration of the repository holding `cwd`: its phax.json, overlaid by the global user
 * overlay in `home` and the local one beside phax.json. The state root defaults to `home.path`.
 * The home is the one the command computed from its program variables; the program's preflight
 * has already refused an unusable one.
 */
export function loadConfig(
  cwd: string,
  home: UsableHome,
): Result.Result<ResolvedConfig, LoadConfigError> {
  const gitRoot = findGitRoot(cwd);
  if (!gitRoot) {
    return Result.fail(
      new ConfigValidationError({
        message: "the current directory is not inside a git repository",
      }),
    );
  }
  return Result.map(
    loadFrom(cwd, { repoRoot: gitRoot, configRoot: gitRoot }, home),
    ({ config }) => config,
  );
}

/**
 * The configuration of the repository's main checkout, wherever `cwd` is: in a linked worktree,
 * `cwd`'s path relative to that worktree's root is mapped onto the main checkout, so the nearest
 * phax.json is looked for as from the same directory there. phax.json and phax.local.json are
 * read in the main checkout, never in the worktree holding `cwd`. Only where the layers are read
 * moves: the repository root of the resolved configuration stays the working tree holding `cwd`
 * (the tree checked for cleanliness, the run branch's base), and the declared globs are checked
 * against it. Answers the layers read beside it.
 */
export function loadConfigFromMainCheckout(
  cwd: string,
  home: UsableHome,
): Result.Result<LoadedConfig, LoadConfigError> {
  const tree = locateWorkingTree(cwd);
  if (tree === undefined) {
    return Result.fail(
      new ConfigValidationError({
        message: "the current directory is not inside a git repository",
      }),
    );
  }
  const inTree = relative(realPathOrSelf(tree.root), realPathOrSelf(cwd));
  const startDir =
    inTree === "" || inTree.startsWith("..") || isAbsolute(inTree)
      ? tree.mainRoot
      : join(tree.mainRoot, inTree);
  return loadFrom(startDir, { repoRoot: tree.root, configRoot: tree.mainRoot }, home);
}

// Finds the nearest phax.json from `startDir` up to `roots.configRoot`, reads the three layers
// and resolves them.
function loadFrom(
  startDir: string,
  roots: ConfigRoots,
  home: UsableHome,
): Result.Result<LoadedConfig, LoadConfigError> {
  const configPath = findPhaxConfig(startDir, roots.configRoot);
  if (!configPath) {
    return Result.fail(
      new ConfigValidationError({
        message: `no \`phax.json\` is found from \`${startDir}\` up to the git root \`${roots.configRoot}\``,
      }),
    );
  }
  const project = readJsonFile(configPath);
  if (Result.isFailure(project)) return Result.fail(project.failure);
  const globalOverlayPath = phaxHomeFile(home, "config.json");
  const globalOverlay = readOverlayLayer(globalOverlayPath);
  if (Result.isFailure(globalOverlay)) return Result.fail(globalOverlay.failure);
  const localOverlayPath = localUserConfigPath(configPath);
  const localOverlay = readOverlayLayer(localOverlayPath);
  if (Result.isFailure(localOverlay)) return Result.fail(localOverlay.failure);
  const layers: ConfigLayers = {
    project: project.success,
    localOverlay: localOverlay.success,
    globalOverlay: globalOverlay.success,
  };
  return Result.map(resolveConfigLayers(layers, configPath, roots, home), (config) => ({
    config,
    configRoot: roots.configRoot,
    layers,
    files: {
      project: configPath,
      localOverlay: layers.localOverlay === null ? null : localOverlayPath,
      globalOverlay: layers.globalOverlay === null ? null : globalOverlayPath,
    },
  }));
}

/**
 * Every refusal and resolution of a configuration, from its three layers as read: phax.json's
 * JSON (`layers.project`, at `configPath`), and the overlays' (null when absent; the local one is
 * named beside `configPath`, the global one in `home`). Reads no configuration file: a snapshot's
 * layers resolve as the files they were read from did. The checks of the declared globs still
 * read the repository at `roots.repoRoot` (its .gitmodules and HEAD's tree); phax.json's
 * repository path is `configPath` taken against `roots.configRoot`.
 *
 * The order of checks: first each layer's stamp, through the bridge (`olderConfigLayers`): a
 * stamp it refuses fails with that layer's error, and every layer in the 0.47 shape is gathered
 * into one `OlderConfigLayersError`. Only then phax.json's checks of its JSON as written, its
 * decode, each overlay's checks and decode, and the checks of the merged configuration. A
 * stamped layer its current decoder refuses is refused at its decode, after those checks.
 */
export function resolveConfigLayers(
  layers: ConfigLayers,
  configPath: string,
  roots: ConfigRoots,
  home: UsableHome,
): Result.Result<ResolvedConfig, LoadConfigError> {
  const raw: unknown = layers.project;
  const gitRoot = roots.repoRoot;
  const relativeConfigPath = repoRelativeConfigPath(configPath, roots.configRoot);

  const older = olderLayersRefusal(layersAt(layers, configPath, home));
  if (older) return Result.fail(older);

  const retiredKey = retiredOraclesKeyError(raw, configPath);
  if (retiredKey) return Result.fail(retiredKey);

  const nameError = validateNameField(raw);
  if (nameError) return Result.fail(nameError);

  const profileShapeRefusal = gateProfileShapeError(
    raw,
    (message) => new ConfigValidationError({ message, path: configPath }),
  );
  if (profileShapeRefusal) return Result.fail(profileShapeRefusal);

  const missingBeforeGate = missingBeforeGateError(raw, configPath);
  if (missingBeforeGate) return Result.fail(missingBeforeGate);

  const workspaceRefusal = workspaceProfileError(raw, configPath);
  if (workspaceRefusal) return Result.fail(workspaceRefusal);

  const protectedPathsRefusal = protectedPathsError(raw, configPath, gitRoot);
  if (protectedPathsRefusal) return Result.fail(protectedPathsRefusal);

  const pipeRefusal = pipeError(raw, relativeConfigPath, configPath);
  if (pipeRefusal) return Result.fail(pipeRefusal);

  const beforeGateRefusal = beforeGateError(raw, configPath, relativeConfigPath, gitRoot);
  if (beforeGateRefusal) return Result.fail(beforeGateRefusal);

  const partialRefusal = partialCommandsError(raw, configPath);
  if (partialRefusal) return Result.fail(partialRefusal);

  const finishesRefusal = finishesError(raw, configPath);
  if (finishesRefusal) return Result.fail(finishesRefusal);

  const read = readPhaxConfigFile(configPath, raw);
  if (Result.isFailure(read)) {
    const refused = { message: read.failure.message, path: configPath };
    return Result.fail(
      isOlderStampRefusal(raw)
        ? new OlderStampConfigError(refused)
        : new ConfigValidationError(refused),
    );
  }

  // The stamps were classified first, so phax.json reads in its current shape; one read in the
  // 0.47 shape is refused as such, never used.
  if (read.success.shape !== "current") {
    return Result.fail(new OlderConfigLayersError([olderLayerOf(configPath, raw)]));
  }
  const projectConfig = read.success.value;

  const globalUserPath = phaxHomeFile(home, "config.json");
  const globalUserResult = overlayOfLayer(layers.globalOverlay, globalUserPath);
  if (Result.isFailure(globalUserResult)) return Result.fail(globalUserResult.failure);
  const globalUser = globalUserResult.success;

  const localUserPath = localUserConfigPath(configPath);
  const localUserResult = overlayOfLayer(layers.localOverlay, localUserPath);
  if (Result.isFailure(localUserResult)) return Result.fail(localUserResult.failure);
  const localUser = localUserResult.success;

  const config = mergeConfigLayers({
    project: projectConfig,
    ...(globalUser !== undefined ? { globalUser } : {}),
    ...(localUser !== undefined ? { localUser } : {}),
  });

  const overlayOrderError = mergedRunOrderError(
    projectConfig,
    [
      { path: localUserPath, overlay: localUser },
      { path: globalUserPath, overlay: globalUser },
    ],
    relativeConfigPath,
  );
  if (overlayOrderError) return Result.fail(overlayOrderError);

  const dupError = validateUniqueWorkspaceIds(config);
  if (dupError) return Result.fail(dupError);

  const gateCommandError = validateUniqueGateCommands(config);
  if (gateCommandError) return Result.fail(gateCommandError);

  const pathError = validateWorkspacePaths(config, gitRoot);
  if (pathError) return Result.fail(pathError);

  if (projectConfig.code !== undefined) {
    const codeProblem = codeRootProblem(projectConfig.code.root);
    if (codeProblem !== null) {
      return Result.fail(
        new ConfigValidationError({
          message: codeRootMessage(projectConfig.code.root, codeProblem),
          path: configPath,
        }),
      );
    }
  }

  const root: string = gitRoot;
  function resolvePathList(paths: readonly string[] | undefined): readonly string[] {
    if (!paths || paths.length === 0) return [];
    return paths.map((p) => resolve(root, expandTilde(p)));
  }

  const declaredSubmodules = readSubmodulePaths(gitRoot, configPath);
  const rawSecurity = config.security;
  const resolvedSecurity = resolveSecurityConfig(
    rawSecurity
      ? {
          ...rawSecurity,
          filesystem: rawSecurity.filesystem
            ? {
                allowRead: resolvePathList(rawSecurity.filesystem.allowRead),
                allowWrite: resolvePathList(rawSecurity.filesystem.allowWrite),
              }
            : undefined,
          // A relative mcp.allow entry is the main checkout's file for every consumer, so
          // Claude, the preflight and Codex all read the same absolute path.
          mcp: rawSecurity.mcp
            ? {
                ...rawSecurity.mcp,
                ...(rawSecurity.mcp.allow !== undefined
                  ? { allow: resolvePathList(rawSecurity.mcp.allow) }
                  : {}),
              }
            : undefined,
        }
      : undefined,
    DEFAULT_SECURITY_PROFILE,
  );

  const resolved: ResolvedConfig = {
    // `do` is phax.json's alone (a user overlay that carries it is refused), so
    // it is read off the decoded project layer, which the merge does not carry.
    raw: projectConfig.do === undefined ? config : { ...config, do: projectConfig.do },
    namespace: config.name,
    // Weakest first: the built-in ~/.phax, then PHAX_HOME (both are `home.path`), then an
    // explicit state.root in any layer, read as written with `~` as the user's home.
    stateRoot: config.state?.root !== undefined ? expandTilde(config.state.root) : home.path,
    repoRoot: gitRoot,
    maxFixAttempts: config.agent?.maxFixAttempts ?? 1,
    extractPlanModel: config.agent?.extractPlan?.model ?? DEFAULT_EXTRACT_MODEL,
    extractPlanEffort: config.agent?.extractPlan?.effort ?? "low",
    fileReconciliationMode: config.fileReconciliation?.mode ?? "report_only",
    security: resolvedSecurity,
    publish: resolvePublishConfig(config.publish),
    ...(config.brief !== undefined ? { brief: config.brief } : {}),
    ...(config.planAuditor !== undefined ? { planAuditor: config.planAuditor } : {}),
    ...(config.architecture !== undefined ? { architecture: config.architecture } : {}),
    ...(config.acceptance !== undefined ? { acceptance: config.acceptance } : {}),
    complianceReview: resolveComplianceReviewConfig(config.review?.compliance),
    codeReview: resolveCodeReviewConfig(config.review?.code),
    authoring: resolveAuthoringConfig(config.authoring),
    records: resolveRecordsConfig(config.records),
    ...(config.assignments !== undefined ? { assignments: config.assignments } : {}),
    ...(config.code !== undefined ? { code: { root: config.code.root, configPath } } : {}),
    // From phax.json alone: read off the decoded project layer, never an overlay.
    protection: protectionOf(projectConfig, relativeConfigPath),
    beforeGate: projectConfig.beforeGate,
    submodules: Result.isSuccess(declaredSubmodules) ? declaredSubmodules.success : [],
  };

  return Result.succeed(resolved);
}

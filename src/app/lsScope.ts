// Which runs `phax ls` lists: the registries it reads and the namespaces it keeps of each.
// The current project's by default; every run of its registry with `--all`; its own and the
// linked code repository's with `--linked`, which alone reads the linked phax.json; the phax
// home's whole registry outside a project, under the state root the home's own config.json
// declares, else the home itself. A phax.json, or the home's config.json, that is found but does
// not load refuses as every command's configuration does.
import { Data, Effect, Result } from "effect";
import { ConfigValidationError } from "../domain/errors.js";
import { emptyScopeLine, type LsScope } from "../domain/runList.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import { Git, type GitError } from "../ports/git.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import { findProjectConfig, resolveCodeLink } from "./codeLink.js";
import { homeStateRoot, loadConfig } from "./loadConfig.js";
import type { UsableHome } from "./phaxHome.js";

/** `phax ls --linked` refused: no code repository is linked, or the link does not resolve. */
export class LsLinkRefusedError extends Data.TaggedError("LsLinkRefusedError")<{
  readonly message: string;
}> {}

/** One registry `phax ls` reads, under `stateRoot`, and the runs of it it keeps. */
interface LsRegistryRead {
  readonly stateRoot: string;
  readonly scope: LsScope;
}

/** What `phax ls` lists from where it runs. */
export interface LsScopeResolution {
  /** The registries to read, in listing order; never two under one state root. */
  readonly reads: readonly LsRegistryRead[];
  /** The current project's configuration; null outside a project. */
  readonly config: ResolvedConfig | null;
  /** The text an empty listing prints in place of `(no runs)`: set for the default scope in a
   *  project only. */
  readonly emptyLine: string | null;
}

export interface LsScopeInput {
  readonly cwd: string;
  readonly home: UsableHome;
  readonly all: boolean;
  readonly linked: boolean;
}

const NO_LINK = "`phax ls --linked` is refused, because `phax.json` links no code repository";
const NO_PROJECT_LINK =
  "`phax ls --linked` is refused outside a project, where no `phax.json` links a code repository";

/** Whether `cwd` is in a project: inside a git working tree that holds a phax.json between `cwd`
 *  and the tree's top level. */
function inProject(cwd: string): Effect.Effect<boolean, GitError | FsError, Git | FileSystem> {
  return Effect.gen(function* () {
    const top = yield* (yield* Git).repoTopLevel(cwd);
    if (top === null) return false;
    return (yield* findProjectConfig(cwd, top)) !== null;
  });
}

/** The linked code repository's configuration, or the refusal naming the link. */
function linkedConfig(
  config: ResolvedConfig,
  home: UsableHome,
): Effect.Effect<ResolvedConfig, LsLinkRefusedError, Git | FileSystem> {
  const declared = config.code;
  if (declared === undefined) return Effect.fail(new LsLinkRefusedError({ message: NO_LINK }));
  const refuse = (reason: string) =>
    new LsLinkRefusedError({
      message: `\`phax ls --linked\` is refused\n  the linked code repository \`${declared.root}\`: ${reason}`,
    });
  return Effect.gen(function* () {
    const link = yield* resolveCodeLink(config).pipe(Effect.mapError((e) => refuse(e.message)));
    if (link === null) return yield* Effect.fail(new LsLinkRefusedError({ message: NO_LINK }));
    const code = loadConfig(link.path, home);
    if (Result.isFailure(code)) return yield* Effect.fail(refuse(code.failure.message));
    return code.success;
  });
}

/**
 * The registries `phax ls` reads from `cwd` and the runs it keeps of each. Outside a project
 * (no git working tree, or no phax.json in it): the phax home's registry, under the `state.root`
 * the home's config.json declares (homeStateRoot) as in a project, every run, and `--linked`
 * refused. In a project: its own namespace under its state root by default, every
 * run of that registry with `--all`, and with `--linked` its namespace and the linked code
 * repository's, each under its own project's state root (one read when both are equal).
 */
export function resolveLsScope(
  input: LsScopeInput,
): Effect.Effect<LsScopeResolution, ConfigValidationError | LsLinkRefusedError, Git | FileSystem> {
  const { cwd, home, all, linked } = input;
  return Effect.gen(function* () {
    const located = yield* inProject(cwd).pipe(
      Effect.mapError(
        (e) =>
          new ConfigValidationError({
            message: `cannot tell whether \`${cwd}\` is in a project\n  ${e.message}`,
          }),
      ),
    );
    if (!located) {
      if (linked) return yield* Effect.fail(new LsLinkRefusedError({ message: NO_PROJECT_LINK }));
      const stateRoot = homeStateRoot(home);
      if (Result.isFailure(stateRoot)) return yield* Effect.fail(stateRoot.failure);
      return {
        reads: [{ stateRoot: stateRoot.success, scope: { kind: "all" } }],
        config: null,
        emptyLine: null,
      } satisfies LsScopeResolution;
    }

    const loaded = loadConfig(cwd, home);
    if (Result.isFailure(loaded)) return yield* Effect.fail(loaded.failure);
    const config = loaded.success;

    if (all) {
      return {
        reads: [{ stateRoot: config.stateRoot, scope: { kind: "all" } }],
        config,
        emptyLine: null,
      } satisfies LsScopeResolution;
    }

    if (!linked) {
      return {
        reads: [
          {
            stateRoot: config.stateRoot,
            scope: { kind: "namespaces", namespaces: [config.namespace] },
          },
        ],
        config,
        emptyLine: emptyScopeLine(config.namespace, config.code !== undefined),
      } satisfies LsScopeResolution;
    }

    const code = yield* linkedConfig(config, home);
    const reads: readonly LsRegistryRead[] =
      code.stateRoot === config.stateRoot
        ? [
            {
              stateRoot: config.stateRoot,
              scope: {
                kind: "namespaces",
                namespaces: [...new Set([config.namespace, code.namespace])],
              },
            },
          ]
        : [
            {
              stateRoot: config.stateRoot,
              scope: { kind: "namespaces", namespaces: [config.namespace] },
            },
            {
              stateRoot: code.stateRoot,
              scope: { kind: "namespaces", namespaces: [code.namespace] },
            },
          ];
    return { reads, config, emptyLine: null } satisfies LsScopeResolution;
  });
}

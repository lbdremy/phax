// `phax validate` as the runner reads it: what the configuration (and, with `--plan`, a plan)
// comes to when it decodes, and today's lines as its text. A config or plan that does not decode
// is a declared error, exit 2, with today's sentence.
import { resolve } from "node:path";
import { Data, Effect, Result } from "effect";
import * as Schema from "effect/Schema";
import { invalidBoundMessages } from "../../app/assignmentBounds.js";
import { resolveCodeLink } from "../../app/codeLink.js";
import { describeConfigSources, loadConfig } from "../../app/loadConfig.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { loadPlan } from "../../app/loadPlan.js";
import { ConfigValidationError } from "../../domain/errors.js";
import { partialPrefixesByProfile } from "../../domain/gate/partialCommand.js";
import {
  type Protection,
  type ProtectedList,
  protectedListsByProfile,
  skippedSubmodules,
} from "../../domain/security/protectedPaths.js";
import { reject } from "../commandLibrary/contract/index.js";
import { configProblemLines } from "../commands/reportConfigError.js";
import { makeRepoRootedFileSystemLayer } from "../commands/runLayers.js";
import { exposeMessage, usableHomeOf, defineHomeCommand } from "./shared.js";

/** The configuration did not decode: `error: …` (`configProblemLines`), with the file it names. */
class ConfigInvalidError extends Data.TaggedError("ConfigInvalidError")<{
  readonly message: string;
  readonly path?: string | undefined;
}> {}

/** The assignment bounds fail the routing catalog: one sentence per problem. */
class BoundsInvalidError extends Data.TaggedError("BoundsInvalidError")<{
  readonly message: string;
  readonly problems: ReadonlyArray<string>;
  readonly at?: string | undefined;
}> {}

/** The plan did not decode: `Plan validation failed: …`, with the path as typed, after the
 *  config it validated. */
class PlanInvalidError extends Data.TaggedError("PlanInvalidError")<{
  readonly message: string;
  readonly path?: string | undefined;
  readonly config: typeof ValidateOutput.Type;
}> {}

const Sources = Schema.Struct({
  project: Schema.String,
  local: Schema.NullOr(Schema.String),
  global: Schema.NullOr(Schema.String),
});

/** The phax home in use, and whether PHAX_HOME or the default chose it. */
const Home = Schema.Struct({
  path: Schema.String,
  from: Schema.Literals(["PHAX_HOME", "default"]),
});

/** A protected glob with where phax.json declares it: `global`, `profile`, `config` or
 *  `beforeGate:<step id>`. */
const ProtectedGlob = Schema.Struct({ glob: Schema.String, origin: Schema.String });

const ValidateOutput = Schema.Struct({
  namespace: Schema.String,
  home: Home,
  sources: Schema.NullOr(Sources),
  // What every run protects, whatever its profile: the global globs, the global
  // before-gate steps' runsFrom and protectedWrites, then the loaded phax.json.
  protectedPaths: Schema.NullOr(Schema.Array(ProtectedGlob)),
  // What each of phax.json's profiles adds to that list, for those that add any.
  profileProtectedPaths: Schema.Array(
    Schema.Struct({ profile: Schema.String, globs: Schema.Array(ProtectedGlob) }),
  ),
  // The submodule paths .gitmodules declares; the text names the ones a `**` glob skips.
  submodules: Schema.Array(Schema.String),
  partialPrefixes: Schema.Array(
    Schema.Struct({ profile: Schema.String, prefixes: Schema.Array(Schema.String) }),
  ),
  assignments: Schema.NullOr(
    Schema.Struct({ total: Schema.Number, part: Schema.Number, globs: Schema.Number }),
  ),
  plan: Schema.NullOr(
    Schema.Struct({ path: Schema.String, shortName: Schema.String, phases: Schema.Number }),
  ),
});

const ValidateFlags = Schema.Struct({
  plan: Schema.optionalKey(
    Schema.String.annotate({
      identifier: "path",
      description: "Validate the phax-plan.json at this path too",
    }),
  ),
});

const OptionalPath = Schema.Struct({
  message: Schema.String,
  path: Schema.optional(Schema.String),
});

export const validateCommand = defineHomeCommand({
  name: "validate",
  summary: "Validate phax.json and its user overlays, and a phax-plan.json with --plan",
  help: "phax validate merges the config layers and checks that they decode. The layers are phax.json, phax.local.json and the phax home's config.json, which is ~/.phax/config.json unless PHAX_HOME is set. A user overlay that carries assignments is refused, because assignments is accepted only in phax.json. With --plan, it also checks that the given phax-plan.json decodes.\n\nIt exits 0 when everything is valid and 2 otherwise. It has no side effects.",
  topics: [
    {
      name: "protected-paths",
      text: 'The protected paths are listed, each glob with its origin: the globs of phax.json\'s "protectedPaths" in order (global), then the runsFrom and protectedWrites of its top-level "beforeGate" steps (beforeGate:<id>), then the phax.json phax loaded, which is protected too, by its repo-relative path (config). Then one line per gate profile of phax.json that adds to that list (its "protectedPaths", profile, and its own beforeGate steps\' globs), consecutive globs of one origin grouped under it. --json carries protectedPaths and profileProtectedPaths as { glob, origin } entries. A malformed glob exits 2 naming protectedPaths[N], and protectedPaths in phax.local.json or the phax home\'s config.json is refused, because it is accepted only in phax.json.',
    },
    {
      name: "partial-commands",
      text: "The prefixes that gate steps' partial commands allow a secure session to start are listed per gate profile that declares any: the words of each pipe segment before its first placeholder, each one a command the agent may run with any further arguments.",
    },
    {
      name: "assignment-bounds",
      text: "The assignment bounds of phax.json are checked against the routing catalog: each bound's model must be in the catalog, its min and max efforts must be efforts that model offers, and min may not come after max. A bad bound exits 2 naming assignments[N] and the field. The shape of a bound is checked at decode time by every command; the catalog check is this command's, lint's and the run preflight's.",
    },
    {
      name: "code-link",
      text: 'A process repository may link its code repository with "code": { "root": "<dir>" }, accepted only in phax.json. The root must be written as a relative path inside the repository, and four checks run: the directory exists, it is exactly the top level of a git repository, this repository ignores it, and this repository does not track it (no gitlink and no file under it in the index, which an ignore rule does not remove). A refusal exits 2 naming code.root and the reason.',
    },
    {
      name: "home",
      text: "The phax home in use is printed on the line after the success line with its source: (PHAX_HOME) when the variable chose it, (default) for ~/.phax. --json carries it as home: { path, from }.",
    },
  ],
  examples: ["phax validate", "phax validate --plan phax-plan.json"],
  input: { flags: reject(ValidateFlags) },
  output: reject(ValidateOutput),
  run: ({ input, preflight }) =>
    Effect.gen(function* () {
      const cwd = process.cwd();
      // The program's preflight has already refused an unusable PHAX_HOME.
      const home = yield* usableHomeOf(preflight, "validate");
      const loaded = loadConfig(cwd, home);
      if (Result.isFailure(loaded)) {
        return yield* Effect.fail(
          new ConfigInvalidError({ message: loaded.failure.message, path: loaded.failure.path }),
        );
      }
      const config = loaded.success;
      const sources = describeConfigSources(cwd, home);

      // The bounds are checked before the config is reported valid, so a bad bound never follows
      // a success line.
      if (config.assignments !== undefined) {
        const checked = yield* Effect.result(
          invalidBoundMessages(config, home).pipe(
            Effect.provide(makeRepoRootedFileSystemLayer(config)),
          ),
        );
        const problems = Result.isSuccess(checked) ? checked.success : [checked.failure.message];
        if (problems.length > 0) {
          const at = Result.isSuccess(checked) ? sources?.project : checked.failure.path;
          return yield* Effect.fail(
            new BoundsInvalidError({ message: problems.join("\n"), problems, at }),
          );
        }
      }

      // The code link is checked against the repository: a root that is missing, not a
      // repository's top level or not ignored is refused like any other config problem.
      const link = yield* Effect.result(
        resolveCodeLink(config).pipe(
          Effect.provide(makeRepoRootedFileSystemLayer(config)),
          Effect.provide(makeNodeGitLayer()),
        ),
      );
      if (Result.isFailure(link)) {
        return yield* Effect.fail(
          new ConfigInvalidError({
            message: link.failure.message,
            path: link.failure instanceof ConfigValidationError ? link.failure.path : undefined,
          }),
        );
      }

      const parts = config.assignments?.filter((bound) => bound.kind === "part").length ?? 0;
      const assignments =
        config.assignments === undefined
          ? null
          : {
              total: config.assignments.length,
              part: parts,
              globs: config.assignments.length - parts,
            };

      const validated = {
        namespace: config.namespace,
        home: { path: home.path, from: home.from },
        sources:
          sources === undefined
            ? null
            : {
                project: sources.project,
                local: sources.localOverlay ?? null,
                global: sources.globalOverlay ?? null,
              },
        ...protectedPathsOf(config.protection),
        submodules: config.submodules ?? [],
        partialPrefixes: partialPrefixesByProfile(config.raw),
        assignments,
        plan: null,
      };

      let plan: { path: string; shortName: string; phases: number } | null = null;
      if (input.flags.plan !== undefined) {
        const typed = input.flags.plan;
        // Resolved explicitly against the invocation directory, rather than relying on
        // loadPlan's underlying read to do it implicitly.
        const resolvedPlanPath = resolve(cwd, typed);
        const planResult = loadPlan(resolvedPlanPath);
        if (Result.isFailure(planResult)) {
          // loadPlan's message embeds the resolved absolute path; swap back to what the user
          // typed so the error names a path they wrote.
          return yield* Effect.fail(
            new PlanInvalidError({
              message: planResult.failure.message.split(resolvedPlanPath).join(typed),
              path: planResult.failure.path ? typed : undefined,
              config: validated,
            }),
          );
        }
        plan = {
          path: typed,
          shortName: planResult.success.run.shortName,
          phases: planResult.success.phases.length,
        };
      }

      return { ...validated, plan };
    }).pipe(Effect.mapError(exposeMessage)),
  exits: { ConfigInvalidError: 2, BoundsInvalidError: 2, PlanInvalidError: 2 },
  errors: {
    ConfigInvalidError: OptionalPath,
    BoundsInvalidError: Schema.Struct({
      message: Schema.String,
      problems: Schema.Array(Schema.String),
      at: Schema.optional(Schema.String),
    }),
    PlanInvalidError: Schema.Struct({
      message: Schema.String,
      path: Schema.optional(Schema.String),
      config: ValidateOutput,
    }),
  },
  texts: {
    ConfigInvalidError: (error) => configProblemLines(error, false).join("\n"),
    BoundsInvalidError: (error) =>
      [
        ...error.problems.map((problem) => `error: ${problem}`),
        ...(error.at === undefined ? [] : [`  at: ${error.at}`]),
      ].join("\n"),
    // The config's lines on stdout, as they were printed before the plan was read.
    PlanInvalidError: (error) => ({
      out: renderValidated(error.config),
      err: `Plan validation failed: ${error.message}${error.path ? `\n  at: ${error.path}` : ""}`,
    }),
  },
  render: (value) => renderValidated(value),
});

type ProtectedGlobs = ReadonlyArray<typeof ProtectedGlob.Type>;

const globsOf = (list: ProtectedList): ProtectedGlobs =>
  list.map(({ glob, origin }) => ({ glob, origin }));

/** The protected lists as validate answers them: each glob with its origin. */
function protectedPathsOf(protection: Protection | undefined): {
  readonly protectedPaths: ProtectedGlobs | null;
  readonly profileProtectedPaths: ReadonlyArray<{
    readonly profile: string;
    readonly globs: ProtectedGlobs;
  }>;
} {
  const lists = protection === undefined ? null : protectedListsByProfile(protection);
  return lists === null
    ? { protectedPaths: null, profileProtectedPaths: [] }
    : {
        protectedPaths: globsOf(lists.global),
        profileProtectedPaths: lists.profiles.map(({ profile, additions }) => ({
          profile,
          globs: globsOf(additions),
        })),
      };
}

/** `a, b (origin1), c (origin2)`: consecutive globs of one origin under one parenthesised origin. */
function groupedByOrigin(globs: ProtectedGlobs): string {
  const groups: { origin: string; globs: string[] }[] = [];
  for (const { glob, origin } of globs) {
    const last = groups.at(-1);
    if (last !== undefined && last.origin === origin) last.globs.push(glob);
    else groups.push({ origin, globs: [glob] });
  }
  return groups.map((group) => `${group.globs.join(", ")} (${group.origin})`).join(", ");
}

/** The config's lines, then the plan's when it was validated. */
function renderValidated(value: typeof ValidateOutput.Type): string {
  const lines = [
    `✓ config is valid (project: ${value.namespace})`,
    `  home:    ${value.home.path} (${value.home.from})`,
  ];
  if (value.sources !== null) {
    lines.push(`  project: ${value.sources.project}`);
    lines.push(`  local:   ${value.sources.local ?? "(none)"}`);
    lines.push(`  global:  ${value.sources.global ?? "(none)"}`);
  }
  if (value.protectedPaths !== null) {
    const each = value.protectedPaths.map(({ glob, origin }) => {
      const skipped = skippedSubmodules(glob, value.submodules);
      const noun = skipped.length === 1 ? "submodule" : "submodules";
      const skips = skipped.length === 0 ? "" : `; skips ${noun} ${skipped.join(", ")}`;
      return `${glob} (${origin}${skips})`;
    });
    lines.push(`  protected paths: ${each.join(", ")}`);
  }
  for (const { profile, globs } of value.profileProtectedPaths) {
    lines.push(`  protected paths, profile ${profile}: ${groupedByOrigin(globs)}`);
  }
  for (const { profile, prefixes } of value.partialPrefixes) {
    lines.push(`  partial commands allow (${profile}): ${prefixes.join(", ")}`);
  }
  if (value.assignments !== null) {
    const { total, part, globs } = value.assignments;
    lines.push(`  ${total} assignment bounds (${part} part, ${globs} globs)`);
  }
  if (value.plan !== null) {
    lines.push(
      `✓ ${value.plan.path} is valid (run: ${value.plan.shortName}, ${value.plan.phases} phase(s))`,
    );
  }
  return lines.join("\n");
}

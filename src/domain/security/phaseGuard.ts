/**
 * The phase guard: inside a phase worktree, phax refuses every command that
 * acts on phax state or an artifact's lifecycle, before the command runs. It
 * guards against an agent running such a command by mistake on a provider
 * without command enforcement; it is not a boundary — the sandbox's write
 * scope is.
 */

export type PhaseGuardClass = "allowed" | "refused";

/**
 * Every command of phaxProgram (src/cli/definitions/program.ts), by its full name. Allowed are
 * `phax brief`, `phax architecture`, `phax handoff` (its four commands write nothing but the
 * handoff draft under `.phax-context/`) and the commands that only read. `schema upgrade` is
 * refused: it rewrites phax.json, phax.local.json and the operator's `<phax home>/config.json`,
 * which only the operator changes. A unit test fails on a registered command missing here, so a
 * new command is refused until it is classified.
 */
export const PHASE_GUARD_CLASSIFICATION: Readonly<Record<string, PhaseGuardClass>> = {
  brief: "allowed",
  architecture: "allowed",
  "handoff justify": "allowed",
  "handoff add": "allowed",
  "handoff check": "allowed",
  "handoff deviations": "allowed",
  validate: "allowed",
  ls: "allowed",
  path: "allowed",
  "session-info": "allowed",
  completions: "allowed",
  "plans lint": "allowed",
  "plans overview": "allowed",
  "plans status": "allowed",
  "artifact status": "allowed",
  "artifact schema": "allowed",
  "finding list": "allowed",
  "records explain": "allowed",
  "records status": "allowed",
  "records list": "allowed",
  "security status": "allowed",

  unlock: "refused",
  "schema upgrade": "refused",
  enter: "refused",
  "enter-phase": "refused",
  shell: "refused",
  open: "refused",
  archive: "refused",
  prune: "refused",
  "cost backfill": "refused",
  run: "refused",
  do: "refused",
  resume: "refused",
  "reset-phase": "refused",
  "review-handoff": "refused",
  "publish-pr": "refused",
  "review-compliance": "refused",
  "review-code": "refused",
  "adjust-plan": "refused",
  init: "refused",
  report: "refused",
  "agent models": "refused",
  "agent resolve": "refused",
  "agent probe": "refused",
  "agent setup providers": "refused",
  "skills install": "refused",
  "artifact approve": "refused",
  "artifact stale": "refused",
  "artifact abandon": "refused",
  "artifact complete": "refused",
  "artifact reopen": "refused",
  "artifact decide": "refused",
  "artifact revise": "refused",
  "artifact new spec": "refused",
  "artifact new plan": "refused",
  "artifact migrate-approvals": "refused",
  "artifact migrate-documents": "refused",
  "plans overlap": "refused",
  "plans estimate": "refused",
  "finding fix": "refused",
  "finding dismiss": "refused",
  "finding defer": "refused",
  "finding post": "refused",
  "records init": "refused",
  "records sync": "refused",
};

/**
 * Options that turn an allowed command into one acting on an artifact's
 * lifecycle: `plans status --apply` flips stale plans and commits the flip.
 */
const REFUSED_OPTIONS: Readonly<Record<string, readonly string[]>> = {
  "plans status": ["apply"],
};

/**
 * A phase worktree is recognised from the cwd alone: a linked git worktree
 * whose root holds `.phax-context/`. No environment variable — the agent's
 * test processes would inherit it — and no escape hatch.
 */
export function isPhaseWorktree(tree: {
  readonly isLinkedWorktree: boolean;
  readonly hasPhaxContext: boolean;
}): boolean {
  return tree.isLinkedWorktree && tree.hasPhaxContext;
}

/**
 * The refusal to print for `commandPath` run inside a phase worktree, or
 * undefined when it may run. An unclassified command is refused.
 */
export function phaseGuardRefusal(
  commandPath: string,
  options: Readonly<Record<string, unknown>> = {},
): string | undefined {
  const allowed =
    PHASE_GUARD_CLASSIFICATION[commandPath] === "allowed" &&
    !(REFUSED_OPTIONS[commandPath] ?? []).some(
      (o) => options[o] !== undefined && options[o] !== false,
    );
  return allowed
    ? undefined
    : `✗ phax ${commandPath} is not available inside a phase worktree; run it from the main checkout (inside, only phax brief, phax architecture, phax handoff and read-only commands run)`;
}

/**
 * Whether the guard lets `words`, a call without its leading `phax`, run
 * inside a phase worktree. The command is the longest run of leading words
 * that is classified; a call naming none is refused, as the guard refuses it.
 */
export function phaseGuardAllows(words: readonly string[]): boolean {
  const commandPath = words
    .map((_, index) => words.slice(0, index + 1).join(" "))
    .findLast((path) => Object.hasOwn(PHASE_GUARD_CLASSIFICATION, path));
  if (commandPath === undefined) return false;
  const end = words.indexOf("--");
  const options = Object.fromEntries(
    (end === -1 ? words : words.slice(0, end))
      .filter((word) => word.startsWith("--"))
      .map((word) => [word.slice(2).split("=")[0] ?? "", true]),
  );
  return phaseGuardRefusal(commandPath, options) === undefined;
}

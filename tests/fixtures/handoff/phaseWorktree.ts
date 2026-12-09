// A phase worktree for the `phax handoff` commands, in temporary directories only: a git
// repository isolated from the person's configuration (`isolateGit`, its own user.name and
// user.email) with one commit, a linked worktree made with `git worktree add` whose root holds
// `.phax-context/`, and a temporary PHAX home. `.phax-context/` holds exactly what phax writes
// before a handoff turn: the reconciliation copy (file-reconciliation.json, current shape) and
// the draft (handoff.json: `$schema`, the reconciliation's deviations, every other list empty). No
// plan.md and no other phase's files. The commands are run through `phaxProgram`'s runner.
import { Readable } from "node:stream";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { phaxProgram } from "../../../src/cli/definitions/program.js";
import { deviationsOf } from "../../../src/schemas/deviation.js";
import { currentSchemaUrl, withSchemaUrl } from "../../../src/schemas/persisted.js";
import {
  encodePhaseFileReconciliation,
  type PhaseFileReconciliation,
} from "../../../src/schemas/reconciliation.js";
import { GIT_BOUND_MS, boundedOutput } from "../../helpers/boundedSpawn.js";
import { isolateGit } from "../../helpers/isolateGit.js";
import { runnerCall } from "../../helpers/runnerCall.js";
import { disableGitAutoMaintenance, removeTempDir } from "../../helpers/tempGit.js";

/** What a handoff call ended with. */
export interface HandoffCall {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** A reconciliation's lists, each empty unless given. */
type Lists = Partial<
  Omit<PhaseFileReconciliation, "phaseId" | "deviations" | "hasDeviations" | "reviewCorrections">
>;

/** A reconciliation of `phaseId` over `lists`, its deviations derived as phax derives them. */
export function reconciliationOf(lists: Lists, phaseId = "phase-02"): PhaseFileReconciliation {
  const full = {
    createdAsPlanned: [],
    editedAsPlanned: [],
    missingPlannedCreate: [],
    missingPlannedEdit: [],
    createdButPlannedEdit: [],
    editedButPlannedCreate: [],
    unplannedCreated: [],
    unplannedEdited: [],
    optionalTouched: [],
    deletions: [],
    renames: [],
    ...lists,
  };
  const deviations = deviationsOf(full);
  return {
    phaseId,
    ...full,
    deviations,
    reviewCorrections: [],
    hasDeviations: deviations.length > 0,
  };
}

/** The spec's example: a rename, a deletion, two unplanned fixtures, a planned edit left undone
 *  and two files created as planned. Its five deviations, in order: renamed src/app/csv.ts (from
 *  src/legacy/csv.ts), deleted src/legacy/format.ts, unplanned-created a.csv and b.csv,
 *  missing-edit docs/export.md. */
const EXAMPLE_RECONCILIATION: PhaseFileReconciliation = {
  phaseId: "phase-02",
  createdAsPlanned: ["src/app/exportInvoices.ts", "src/app/extra.ts"],
  editedAsPlanned: [],
  missingPlannedCreate: [],
  missingPlannedEdit: ["docs/export.md"],
  createdButPlannedEdit: [],
  editedButPlannedCreate: [],
  unplannedCreated: ["tests/fixtures/invoices/a.csv", "tests/fixtures/invoices/b.csv"],
  unplannedEdited: [],
  optionalTouched: [],
  deletions: ["src/legacy/format.ts"],
  renames: [{ from: "src/legacy/csv.ts", to: "src/app/csv.ts" }],
  deviations: [
    { kind: "renamed", path: "src/app/csv.ts", from: "src/legacy/csv.ts" },
    { kind: "deleted", path: "src/legacy/format.ts" },
    { kind: "unplanned-created", path: "tests/fixtures/invoices/a.csv" },
    { kind: "unplanned-created", path: "tests/fixtures/invoices/b.csv" },
    { kind: "missing-edit", path: "docs/export.md" },
  ],
  reviewCorrections: [],
  hasDeviations: true,
};

/** The draft as phax writes it before the handoff turn: `$schema`, the reconciliation's
 *  deviations, and every other list empty. */
export function draftOf(reconciliation: PhaseFileReconciliation) {
  return {
    $schema: currentSchemaUrl("phase-handoff"),
    delivered: [] as string[],
    decisions: [] as { decision: string; why: string }[],
    locations: [] as { path: string; names: string[] }[],
    mustKnow: [] as string[],
    deviations: reconciliation.deviations,
    deviationJustifications: [] as { paths: string[]; why: string }[],
  };
}

/** A document as JSON text, as the fixture writes it: indented, with a trailing newline. A
 *  string is taken as the text itself. */
function documentText(document: unknown): string {
  return typeof document === "string" ? document : `${JSON.stringify(document, null, 2)}\n`;
}

export interface PhaseWorktree {
  /** The repository's main checkout: no `.phax-context/`, never a phase worktree. */
  readonly mainCheckout: string;
  /** The linked phase worktree's root. */
  readonly worktree: string;
  /** Its `.phax-context/`. */
  readonly phaxContext: string;
  /** The temporary PHAX home every call is handed. */
  readonly home: string;
  /** The reconciliation written to `.phax-context/file-reconciliation.json`. */
  readonly reconciliation: PhaseFileReconciliation;
  /** Writes `.phax-context/handoff.json`: the document as JSON, or a string as it is. */
  readonly writeDraft: (document: unknown) => void;
  /** The bytes of `.phax-context/handoff.json` now. */
  readonly draftBytes: () => Buffer;
  /** `phax <argv>` from `cwd` through phaxProgram's runner, the working directory restored. */
  readonly handoff: (cwd: string, ...argv: ReadonlyArray<string>) => Promise<HandoffCall>;
  /** The same, with `stdin` piped in (not a terminal). */
  readonly handoffWithStdin: (
    cwd: string,
    stdin: string,
    ...argv: ReadonlyArray<string>
  ) => Promise<HandoffCall>;
  /** `git status --porcelain` of `cwd`, untracked files listed one by one. */
  readonly gitStatus: (cwd: string) => ReadonlyArray<string>;
  /** Removes every directory and puts git's environment back. */
  readonly remove: () => void;
}

function git(cwd: string, ...args: string[]): string {
  return boundedOutput("git", args, { cwd, boundMs: GIT_BOUND_MS });
}

/** `process.stdin` replaced by a pipe holding `text` while `run` runs: a command reads `-` from
 *  the process's stdin, which the runner does not bind to an argument. */
async function withPipedStdin<T>(text: string, run: () => Promise<T>): Promise<T> {
  const original = Object.getOwnPropertyDescriptor(process, "stdin");
  const pipe = Object.assign(Readable.from([text]), { isTTY: false });
  Object.defineProperty(process, "stdin", {
    configurable: true,
    enumerable: true,
    get: () => pipe,
  });
  try {
    return await run();
  } finally {
    if (original === undefined) Reflect.deleteProperty(process, "stdin");
    else Object.defineProperty(process, "stdin", original);
  }
}

/** A phase worktree whose `.phax-context/` holds `reconciliation` (the spec's example by
 *  default) and the draft phax writes for it. */
export function makePhaseWorktree(
  reconciliation: PhaseFileReconciliation = EXAMPLE_RECONCILIATION,
): PhaseWorktree {
  const restoreGit = isolateGit();
  const base = realpathSync(mkdtempSync(join(tmpdir(), "phax-handoff-worktree-")));
  const mainCheckout = join(base, "repo");
  const worktree = join(base, "phase-02");
  const home = join(base, "phax-home");
  const phaxContext = join(worktree, ".phax-context");
  const draftPath = join(phaxContext, "handoff.json");
  try {
    mkdirSync(mainCheckout);
    mkdirSync(home);
    git(mainCheckout, "init", "-q", "-b", "main");
    disableGitAutoMaintenance(mainCheckout);
    git(mainCheckout, "config", "user.name", "Made Up");
    git(mainCheckout, "config", "user.email", "made-up@example.invalid");
    git(mainCheckout, "config", "commit.gpgsign", "false");
    writeFileSync(join(mainCheckout, ".gitignore"), ".phax-context/\n");
    writeFileSync(join(mainCheckout, "README.md"), "made-up\n");
    git(mainCheckout, "add", ".gitignore", "README.md");
    git(mainCheckout, "commit", "-q", "-m", "init");
    git(mainCheckout, "worktree", "add", "-q", "-b", "phase-02", worktree);
    mkdirSync(phaxContext);
    writeFileSync(
      join(phaxContext, "file-reconciliation.json"),
      `${JSON.stringify(
        withSchemaUrl("phase-file-reconciliation", encodePhaseFileReconciliation(reconciliation)),
        null,
        2,
      )}\n`,
    );
    writeFileSync(draftPath, documentText(draftOf(reconciliation)));
  } catch (error) {
    removeTempDir(base);
    restoreGit();
    throw error;
  }

  const call = async (
    cwd: string,
    argv: ReadonlyArray<string>,
    stdin: string | undefined,
  ): Promise<HandoffCall> => {
    const previous = process.cwd();
    process.chdir(cwd);
    try {
      const result = await runnerCall(phaxProgram.commands, argv, {
        env: { PHAX_HOME: home },
        ...(stdin === undefined ? {} : { stdin }),
      });
      return { code: result.code, stdout: result.out, stderr: result.err };
    } finally {
      process.chdir(previous);
    }
  };

  return {
    mainCheckout,
    worktree,
    phaxContext,
    home,
    reconciliation,
    writeDraft: (document) => writeFileSync(draftPath, documentText(document)),
    draftBytes: () => readFileSync(draftPath),
    handoff: (cwd, ...argv) => call(cwd, argv, undefined),
    handoffWithStdin: (cwd, stdin, ...argv) => withPipedStdin(stdin, () => call(cwd, argv, stdin)),
    gitStatus: (cwd) =>
      git(cwd, "status", "--porcelain", "--untracked-files=all")
        .split("\n")
        .filter((line) => line !== ""),
    remove: () => {
      removeTempDir(base);
      restoreGit();
    },
  };
}

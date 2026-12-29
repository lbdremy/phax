// The `phax handoff` use cases, run from a phase worktree: `justify` and `add`
// fill the handoff draft, `check` judges it (or a file, or stdin) and
// `deviations` lists what it must justify. Each reads only the worktree's
// .phax-context/file-reconciliation.json and .phax-context/handoff.json through
// the guarded `.phax-context` read, never plan.md, another phase or a run
// folder, so the commands serve a phase with no plan. `justify` and `add`
// write the draft only when they succeed: a refused call leaves its bytes as
// they were. Every problem is a refusal; nothing fails.
import { absurd, Effect, Result } from "effect";
import {
  addToDraft,
  type AddField,
  justify,
  justifyRefusalProblem,
  renderJustifyRefusal,
} from "../domain/handoff/draft.js";
import {
  type DraftRead,
  HANDOFF_DRAFT_FILE,
  type HandoffFinding,
  judgeHandoff,
  readDraft,
  renderFindingLine,
} from "../domain/handoff/judge.js";
import { isPhaseWorktree } from "../domain/security/phaseGuard.js";
import { FileSystem } from "../ports/fs.js";
import { Terminal } from "../ports/terminal.js";
import type { Deviation } from "../schemas/deviation.js";
import { readPhaseFileReconciliationFile } from "../schemas/persisted.js";
import { encodePhaseHandoffDraft, type PhaseHandoffDraft } from "../schemas/phaseHandoff.js";
import { locateWorkingTree } from "./loadConfig.js";
import {
  type PhaxContextFileRead,
  phaxContextDirState,
  readPhaxContextFile,
  writePhaxContextFile,
} from "./phaxContext.js";

/** The reconciliation copy phax writes before the handoff turn, relative to the worktree root. */
const RECONCILIATION_FILE = ".phax-context/file-reconciliation.json";

type HandoffCommand = "justify" | "add" | "check" | "deviations";

/** Why a call is refused: `worktree`, no phase worktree or no readable reconciliation in it;
 *  `draft`, a draft that does not read as one; `justify`, a path that is not a deviation or is
 *  already covered; `call`, a malformed call. */
type RefusalReason = "worktree" | "draft" | "justify" | "call";

/** A refused call, with the lines a person reads. */
export interface HandoffRefusal<R extends RefusalReason = RefusalReason> {
  readonly kind: "refused";
  readonly reason: R;
  readonly message: string;
  /** The lines without the command that lists the deviations, when the message names it. */
  readonly problem?: string | undefined;
}

const refused = <R extends RefusalReason>(reason: R, message: string): HandoffRefusal<R> => ({
  kind: "refused",
  reason,
  message,
});

/** The phase worktree a call runs in: its root and its reconciliation's deviations. */
interface PhaseWorktree {
  readonly kind: "worktree";
  readonly root: string;
  readonly deviations: ReadonlyArray<Deviation>;
}

const asDraftRead = (read: PhaxContextFileRead): DraftRead => {
  switch (read.kind) {
    case "absent":
      return { kind: "absent" };
    case "linked":
      return { kind: "linked", target: read.target };
    case "not-a-file":
      return { kind: "not-a-file" };
    case "file":
      return { kind: "text", text: read.text };
    default:
      return absurd(read);
  }
};

/**
 * The phase worktree holding `cwd`, with the deviations of its
 * `.phax-context/file-reconciliation.json`, or the refusal that names the
 * command and says why.
 */
function phaseWorktree(
  command: HandoffCommand,
  cwd: string,
): Effect.Effect<PhaseWorktree | HandoffRefusal<"worktree">, never, FileSystem> {
  return Effect.gen(function* () {
    const sentence = `✗ phax handoff ${command} works on a phase worktree's handoff draft and reconciliation; run it inside the phase worktree`;
    const notHere = (why?: string) =>
      refused("worktree", why === undefined ? sentence : `${sentence}\n  ${why}`);
    const tree = locateWorkingTree(cwd);
    if (tree === undefined) return notHere();
    const state = yield* Effect.result(phaxContextDirState(tree.root));
    if (Result.isFailure(state)) return notHere(state.failure.message.split("\n")[0]);
    if (
      !isPhaseWorktree({
        isLinkedWorktree: tree.isLinkedWorktree,
        hasPhaxContext: state.success === "directory",
      })
    ) {
      return notHere();
    }
    const read = yield* Effect.result(readPhaxContextFile(tree.root, RECONCILIATION_FILE));
    if (Result.isFailure(read)) return notHere(read.failure.message.split("\n")[0]);
    const file = read.success;
    switch (file.kind) {
      case "absent":
        return notHere(`${RECONCILIATION_FILE} is missing: phax writes it before the handoff turn`);
      case "linked":
        return notHere(
          `${RECONCILIATION_FILE} is a symbolic link (→ ${file.target}); phax does not read it`,
        );
      case "not-a-file":
        return notHere(`${RECONCILIATION_FILE} is not a regular file`);
      case "file":
        break;
    }
    let json: unknown;
    try {
      json = JSON.parse(file.text) as unknown;
    } catch {
      return notHere(`${RECONCILIATION_FILE} is not JSON`);
    }
    const reconciliation = readPhaseFileReconciliationFile(RECONCILIATION_FILE, json);
    if (Result.isFailure(reconciliation)) return notHere(reconciliation.failure.message);
    return { kind: "worktree", root: tree.root, deviations: reconciliation.success.deviations };
  });
}

/** The refusal of a draft that does not read as one, with a line per reason. */
const unreadableDraft = (
  command: HandoffCommand,
  lines: ReadonlyArray<string>,
): HandoffRefusal<"draft"> =>
  refused(
    "draft",
    [
      `✗ phax handoff ${command} cannot read the draft ${HANDOFF_DRAFT_FILE}; it is unchanged`,
      ...lines.map((line) => `  ${line}`),
    ].join("\n"),
  );

/** The draft of the phase worktree at `root`, decoded, or the refusal listing why not. */
function readDraftFile(
  command: HandoffCommand,
  root: string,
): Effect.Effect<
  { readonly kind: "draft"; readonly draft: PhaseHandoffDraft } | HandoffRefusal<"draft">,
  never,
  FileSystem
> {
  return Effect.gen(function* () {
    const read = yield* Effect.result(readPhaxContextFile(root, HANDOFF_DRAFT_FILE));
    if (Result.isFailure(read)) {
      return unreadableDraft(command, [read.failure.message.split("\n")[0] ?? ""]);
    }
    const reading = readDraft(asDraftRead(read.success));
    return reading.kind === "draft"
      ? reading
      : unreadableDraft(command, reading.findings.map(renderFindingLine));
  });
}

/** The draft as the file holds it: `$schema` first, indented, with a trailing newline. */
const draftText = (draft: PhaseHandoffDraft): string =>
  `${JSON.stringify(encodePhaseHandoffDraft(draft), null, 2)}\n`;

/** Writes the draft, or the refusal saying it could not be written. */
function writeDraft(
  command: HandoffCommand,
  root: string,
  draft: PhaseHandoffDraft,
): Effect.Effect<HandoffRefusal<"draft"> | undefined, never, FileSystem> {
  return writePhaxContextFile(root, HANDOFF_DRAFT_FILE, draftText(draft)).pipe(
    Effect.as(undefined),
    Effect.catch((error) =>
      Effect.succeed(
        refused(
          "draft",
          `✗ phax handoff ${command} could not write ${HANDOFF_DRAFT_FILE}: ${error.message.split("\n")[0] ?? ""}`,
        ),
      ),
    ),
  );
}

/** What `justify` answers: the draft's justifications, the paths covered, and those left. */
export interface JustifyAnswer {
  readonly kind: "justified";
  readonly justifications: number;
  readonly covered: ReadonlyArray<string>;
  /** The deviation paths no justification covers, in the reconciliation's order. */
  readonly remaining: ReadonlyArray<string>;
}

/** `phax handoff justify <path>... --why <text> [--replace]`. */
export function handoffJustify(input: {
  readonly cwd: string;
  readonly paths: readonly [string, ...string[]];
  readonly why: string;
  readonly replace: boolean;
}): Effect.Effect<JustifyAnswer | HandoffRefusal, never, FileSystem> {
  return Effect.gen(function* () {
    const worktree = yield* phaseWorktree("justify", input.cwd);
    if (worktree.kind === "refused") return worktree;
    const read = yield* readDraftFile("justify", worktree.root);
    if (read.kind === "refused") return read;
    const justified = justify(read.draft, worktree.deviations, input);
    if (Result.isFailure(justified)) {
      const refusal = justified.failure;
      const message = renderJustifyRefusal(refusal);
      return refusal.kind === "call"
        ? refused("call", message)
        : { ...refused("justify", message), problem: justifyRefusalProblem(refusal) };
    }
    const draft = justified.success;
    const written = yield* writeDraft("justify", worktree.root, draft);
    if (written !== undefined) return written;
    const named = new Set(draft.deviationJustifications.flatMap((each) => each.paths));
    return {
      kind: "justified",
      justifications: draft.deviationJustifications.length,
      covered: input.paths,
      remaining: worktree.deviations
        .map((deviation) => deviation.path)
        .filter((path) => !named.has(path)),
    };
  });
}

/** What `add` answers: the field appended to and the draft as written. */
export interface AddAnswer {
  readonly kind: "added";
  readonly field: AddField;
  readonly draft: PhaseHandoffDraft;
}

/** `phax handoff add <field> <value> [--why <text>] [--names <a,b>]`. */
export function handoffAdd(input: {
  readonly cwd: string;
  readonly field: AddField;
  readonly value: string;
  readonly why?: string | undefined;
  readonly names?: string | undefined;
}): Effect.Effect<AddAnswer | HandoffRefusal<"worktree" | "draft" | "call">, never, FileSystem> {
  return Effect.gen(function* () {
    const worktree = yield* phaseWorktree("add", input.cwd);
    if (worktree.kind === "refused") return worktree;
    const read = yield* readDraftFile("add", worktree.root);
    if (read.kind === "refused") return read;
    const added = addToDraft(read.draft, input);
    if (Result.isFailure(added)) return refused("call", added.failure.message);
    const written = yield* writeDraft("add", worktree.root, added.success);
    if (written !== undefined) return written;
    return { kind: "added", field: input.field, draft: added.success };
  });
}

/** What `check` judges: the draft, a file named relative to the cwd, or stdin. */
export type CheckSource =
  | { readonly kind: "draft" }
  | { readonly kind: "file"; readonly path: string }
  | { readonly kind: "stdin" };

/** A finding as `check` answers it: the field and the deviation path it names, if any. */
interface CheckFinding {
  readonly kind: HandoffFinding["kind"];
  readonly field: string | null;
  readonly path: string | null;
  readonly message: string;
}

/** What `check` answers. */
export interface CheckAnswer {
  readonly kind: "judged";
  readonly accepted: boolean;
  /** The reconciliation's deviations. */
  readonly deviations: number;
  /** The document's justifications; 0 when it does not decode. */
  readonly justifications: number;
  readonly findings: ReadonlyArray<CheckFinding>;
  /** What the draft still lacks, or undefined when the judged document is not the draft or does
   *  not read as one: `justify` and `add` change the draft alone. */
  readonly draftGaps?: DraftGaps | undefined;
}

/** What a readable draft still lacks. */
interface DraftGaps {
  /** The deviation paths no justification covers, in the reconciliation's order. */
  readonly uncovered: ReadonlyArray<string>;
  /** Its `delivered` section holds no value. */
  readonly emptyDelivered: boolean;
}

function draftGapsOf(read: DraftRead, deviations: ReadonlyArray<Deviation>): DraftGaps | undefined {
  const reading = readDraft(read);
  if (reading.kind !== "draft") return undefined;
  const named = new Set(reading.draft.deviationJustifications.flatMap((each) => each.paths));
  return {
    uncovered: deviations.map((deviation) => deviation.path).filter((path) => !named.has(path)),
    emptyDelivered: reading.draft.delivered.length === 0,
  };
}

function checkFinding(finding: HandoffFinding): CheckFinding {
  const message = renderFindingLine(finding);
  switch (finding.kind) {
    case "file":
      return { kind: finding.kind, field: null, path: null, message };
    case "field":
      return {
        kind: finding.kind,
        field: finding.field === "" ? null : finding.field,
        path: null,
        message,
      };
    case "dropped":
      return { kind: finding.kind, field: "deviations", path: finding.deviation.path, message };
    case "changed":
    case "added":
      return { kind: finding.kind, field: finding.field, path: finding.listed.path, message };
    case "uncovered":
      return { kind: finding.kind, field: null, path: finding.path, message };
    case "unknown":
    case "twice":
      return { kind: finding.kind, field: finding.field, path: finding.path, message };
    default:
      return absurd(finding);
  }
}

/** The file argument as given, relative to the cwd: the agent's own document. A link is not
 *  followed. */
function readFileArgument(path: string): Effect.Effect<DraftRead, never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const entry = yield* fs.entryKind(path);
    let read: DraftRead = { kind: "not-a-file" };
    if (entry.kind === "absent") read = { kind: "absent" };
    else if (entry.kind === "symlink") read = { kind: "linked", target: entry.target };
    else if (entry.kind === "file") read = { kind: "text", text: yield* fs.readText(path) };
    return read;
  }).pipe(Effect.catch(() => Effect.succeed<DraftRead>({ kind: "not-a-file" })));
}

/** `phax handoff check [file|-]`. */
export function handoffCheck(input: {
  readonly cwd: string;
  readonly source: CheckSource;
}): Effect.Effect<CheckAnswer | HandoffRefusal<"worktree" | "call">, never, FileSystem | Terminal> {
  return Effect.gen(function* () {
    const worktree = yield* phaseWorktree("check", input.cwd);
    if (worktree.kind === "refused") return worktree;
    let read: DraftRead;
    let file: string;
    switch (input.source.kind) {
      case "draft": {
        file = HANDOFF_DRAFT_FILE;
        const draft = yield* Effect.result(readPhaxContextFile(worktree.root, HANDOFF_DRAFT_FILE));
        read = Result.isFailure(draft) ? { kind: "not-a-file" } : asDraftRead(draft.success);
        break;
      }
      case "file":
        file = input.source.path;
        read = yield* readFileArgument(input.source.path);
        break;
      case "stdin": {
        file = "stdin";
        const terminal = yield* Terminal;
        if (yield* terminal.stdinIsTerminal) {
          return refused(
            "call",
            "✗ phax handoff check - reads the document on stdin, and stdin is a terminal: pipe it in",
          );
        }
        const text = yield* Effect.result(terminal.readStdin);
        if (Result.isFailure(text)) return refused("call", `✗ ${text.failure.message}`);
        read = { kind: "text", text: text.success };
        break;
      }
    }
    const judgment = judgeHandoff(read, worktree.deviations, file);
    return {
      kind: "judged",
      accepted: judgment.kind === "decoded" && judgment.findings.length === 0,
      deviations: worktree.deviations.length,
      justifications:
        judgment.kind === "decoded" ? judgment.document.deviationJustifications.length : 0,
      findings: judgment.findings.map(checkFinding),
      draftGaps: input.source.kind === "draft" ? draftGapsOf(read, worktree.deviations) : undefined,
    };
  });
}

/** What `deviations` answers: the reconciliation's deviations, in its order. */
export interface DeviationsAnswer {
  readonly kind: "listed";
  readonly deviations: ReadonlyArray<Deviation>;
  /** What the draft still lacks, or undefined when it does not read as a draft. */
  readonly draftGaps?: DraftGaps | undefined;
}

/** `phax handoff deviations`. */
export function handoffDeviations(input: {
  readonly cwd: string;
}): Effect.Effect<DeviationsAnswer | HandoffRefusal<"worktree">, never, FileSystem> {
  return Effect.gen(function* () {
    const worktree = yield* phaseWorktree("deviations", input.cwd);
    if (worktree.kind === "refused") return worktree;
    const draft = yield* Effect.result(readPhaxContextFile(worktree.root, HANDOFF_DRAFT_FILE));
    return {
      kind: "listed" as const,
      deviations: worktree.deviations,
      draftGaps: Result.isFailure(draft)
        ? undefined
        : draftGapsOf(asDraftRead(draft.success), worktree.deviations),
    };
  });
}

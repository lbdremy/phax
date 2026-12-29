// `phax handoff justify | add | check | deviations` as the runner reads them: the commands an
// agent fills and checks its phase's handoff draft (.phax-context/handoff.json) with, inside a
// phase worktree. Each reads only the worktree's .phax-context/file-reconciliation.json and
// .phax-context/handoff.json; `justify` and `add` write only the draft, and only when they exit 0.
// Each run calls one use case of src/app/handoffCommands.ts over a FileSystem rooted at the
// invocation directory, and answers its refusal as the error the command declares.
import { absurd, Data, Effect, Layer } from "effect";
import * as Schema from "effect/Schema";
import {
  handoffAdd,
  handoffCheck,
  handoffDeviations,
  handoffJustify,
  type HandoffRefusal,
} from "../../app/handoffCommands.js";
import { renderDeviationLines } from "../../domain/handoff/draft.js";
import {
  acceptedHandoffSteps,
  checkHandoffSteps,
  missingFieldSteps,
  uncoveredDeviationSteps,
} from "../../domain/nextSteps/lifecycleSteps.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { makeRootedNodeFileSystemLayer } from "../../infra/fs.js";
import { makeNodeTerminalLayer } from "../../infra/terminal.js";
import { DEVIATION_KINDS } from "../../schemas/deviation.js";
import { NextStep } from "../../schemas/nextStep.js";
import { PhaseHandoffFileSchema } from "../../schemas/phaseHandoff.js";
import {
  defineCommand,
  defineGroup,
  noSteps,
  reject,
  withSteps,
} from "../commandLibrary/contract/index.js";
import { JustifyRefusedError, justifyRefused } from "./lifecycleErrors.js";
import { exposeMessage, MessageFields, ownNext, problemText } from "./shared.js";

/** Not a phase worktree, or no readable .phax-context/file-reconciliation.json in it. */
class NotPhaseWorktreeError extends Data.TaggedError("NotPhaseWorktreeError")<{
  readonly message: string;
}> {}

/** The draft is missing, a link, not a regular file, or does not read as a draft. */
class DraftUnreadableError extends Data.TaggedError("DraftUnreadableError")<{
  readonly message: string;
}> {}

/** A call the decode lets through but the command refuses: `add decision` without `--why`,
 *  `add location` without `--names` or with an empty name, a path named twice in one `justify`,
 *  `check -` with a terminal on stdin. */
class CallRefusedError extends Data.TaggedError("CallRefusedError")<{
  readonly message: string;
}> {}

/** The phase worktree's errors, as each command declares them. */
const worktreeExits = { NotPhaseWorktreeError: 1 } as const;
const worktreeErrors = { NotPhaseWorktreeError: MessageFields } as const;
const worktreeNext = { NotPhaseWorktreeError: noSteps } as const;
const worktreeTexts = {
  NotPhaseWorktreeError: (error: NotPhaseWorktreeError): string => error.message,
} as const;

type HandoffError =
  | NotPhaseWorktreeError
  | DraftUnreadableError
  | JustifyRefusedError
  | CallRefusedError;

/** A use case's refusal as the error its command declares, its message exposed. */
function refusalError(refusal: HandoffRefusal<"worktree">): NotPhaseWorktreeError;
function refusalError(
  refusal: HandoffRefusal<"worktree" | "call">,
): NotPhaseWorktreeError | CallRefusedError;
function refusalError(
  refusal: HandoffRefusal<"worktree" | "draft" | "call">,
): NotPhaseWorktreeError | DraftUnreadableError | CallRefusedError;
function refusalError(refusal: HandoffRefusal): HandoffError;
function refusalError(refusal: HandoffRefusal): HandoffError {
  const fields = { message: refusal.message };
  switch (refusal.reason) {
    case "worktree":
      return exposeMessage(new NotPhaseWorktreeError(fields));
    case "draft":
      return exposeMessage(new DraftUnreadableError(fields));
    case "justify":
      return exposeMessage(justifyRefused(refusal.message, refusal.problem));
    case "call":
      return exposeMessage(new CallRefusedError(fields));
    default:
      return absurd(refusal.reason);
  }
}

const PathArg = Schema.NonEmptyString.annotate({
  identifier: "path",
  description:
    "Name a deviation path as `phax handoff deviations` lists it, a rename by its new path",
});

const DeviationKind = Schema.Literals(DEVIATION_KINDS);

const counted = (count: number, noun: string): string =>
  `${count} ${noun}${count === 1 ? "" : "s"}`;

const stillNeed = (count: number): string =>
  `${counted(count, "deviation")} still need${count === 1 ? "s" : ""} a reason`;

/** The sentence of an answer, followed by its steps when it has any. */
const withNext = (text: string, next: ReadonlyArray<NextStep>): string =>
  next.length === 0 ? text : `${text}\n${stepList(next)}`;

// ── justify ─────────────────────────────────────────────────────────────────────

const JustifyOutput = Schema.Struct({
  /** The draft's justifications after the call. */
  justifications: Schema.Number,
  /** The paths the new justification covers, as given. */
  covered: Schema.Array(Schema.String),
  /** The deviation paths no justification covers yet, in the reconciliation's order. */
  remaining: Schema.Array(Schema.String),
  next: Schema.Array(NextStep),
});

const justifyAnswers = withSteps([
  ["remaining", uncoveredDeviationSteps],
  ["covered", checkHandoffSteps],
]);

const justifyCommand = defineCommand({
  name: "justify",
  summary: "Add one justification covering the named deviation paths to the handoff draft",
  help: "phax handoff justify adds one justification to .phax-context/handoff.json that names exactly the given deviation paths, with --why as its reason. One reason may cover several paths, but each path is covered once. A path that another justification already covers is refused with exit 1, and so is a path that is not a deviation of the phase. A rename's old path is such a path, so name a rename by its new path. A refusal leaves the draft unchanged.\n\n--replace first takes the named paths out of the justifications that cover them and drops a justification left empty, then adds the new one. The command writes .phax-context/handoff.json only when it exits 0.",
  examples: [
    'phax handoff justify tests/fixtures/invoices/a.csv tests/fixtures/invoices/b.csv --why "fixtures the plan named by folder"',
    'phax handoff justify --replace docs/export.md --why "the page moved to the next release"',
  ],
  input: {
    args: reject(Schema.NonEmptyArray(PathArg)),
    flags: reject(
      Schema.Struct({
        why: Schema.NonEmptyString.annotate({
          identifier: "text",
          description: "Give the reason the named deviations were needed, required and non-empty",
        }),
        replace: Schema.optionalKey(
          Schema.Boolean.annotate({
            description:
              "Take the named paths out of their current justifications before adding this one, dropping one left empty",
          }),
        ),
      }),
    ),
  },
  output: reject(JustifyOutput),
  answers: justifyAnswers,
  run: ({ input, nextFor }) => {
    const cwd = process.cwd();
    return handoffJustify({
      cwd,
      paths: input.args,
      why: input.flags.why,
      replace: input.flags.replace === true,
    }).pipe(
      Effect.provide(makeRootedNodeFileSystemLayer(cwd)),
      Effect.flatMap((answer) =>
        answer.kind === "refused"
          ? Effect.fail(refusalError(answer))
          : Effect.succeed({
              justifications: answer.justifications,
              covered: [...answer.covered],
              remaining: [...answer.remaining],
              next: justifyAnswers.steps(
                answer.remaining.length === 0 ? { covered: true } : { remaining: answer.remaining },
                nextFor,
              ),
            }),
      ),
    );
  },
  exits: {
    ...worktreeExits,
    DraftUnreadableError: 1,
    JustifyRefusedError: 1,
    CallRefusedError: 64,
  },
  errors: {
    ...worktreeErrors,
    DraftUnreadableError: MessageFields,
    JustifyRefusedError: MessageFields,
    CallRefusedError: MessageFields,
  },
  next: {
    ...worktreeNext,
    DraftUnreadableError: noSteps,
    JustifyRefusedError: ownNext,
    CallRefusedError: noSteps,
  },
  texts: {
    ...worktreeTexts,
    DraftUnreadableError: (error) => error.message,
    JustifyRefusedError: problemText,
    CallRefusedError: (error) => error.message,
  },
  render: (value) =>
    withNext(
      `✓ 1 justification covers ${counted(value.covered.length, "deviation")} (${stillNeed(value.remaining.length)})`,
      value.next,
    ),
});

// ── add ─────────────────────────────────────────────────────────────────────────

const AddField = Schema.Literals(["delivered", "decision", "location", "must-know"]).annotate({
  identifier: "field",
  description:
    "Append to this section: delivered, decision with --why, location with --names, or must-know",
});

/** The draft as `add` leaves it, without `$schema`: the document's keys, `delivered` possibly
 *  still empty. */
const document = PhaseHandoffFileSchema.fields;
const DraftOutput = Schema.Struct({
  delivered: Schema.Array(Schema.String),
  decisions: document.decisions,
  locations: document.locations,
  mustKnow: document.mustKnow,
  deviations: document.deviations,
  deviationJustifications: document.deviationJustifications,
});

const AddOutput = Schema.Struct({
  field: AddField,
  draft: DraftOutput,
  next: Schema.Array(NextStep),
});

const addAnswers = withSteps([["added", checkHandoffSteps]]);

const addCommand = defineCommand({
  name: "add",
  summary:
    "Append a value to a delivered, decision, location or must-know section of the handoff draft",
  help: "phax handoff add appends the value to the named section of .phax-context/handoff.json. delivered says what exists now that did not before, and must-know gives a fact a reader needs that the code does not show. A decision takes its reason with --why. A location is a file path, and --names gives the comma-separated names a reader uses there.\n\nAn unknown field, an empty value, a decision without --why or a location without --names is a refused call, which exits 64 and leaves the draft unchanged. The command writes .phax-context/handoff.json only when it exits 0.",
  examples: [
    'phax handoff add delivered "src/app/exportInvoices.ts: the CSV export use case"',
    'phax handoff add decision "Amounts in minor units" --why "the ledger stores cents"',
    "phax handoff add location src/app/exportInvoices.ts --names exportInvoices,ExportError",
    'phax handoff add must-know "An export reads at most 10 000 invoices per call"',
  ],
  input: {
    args: reject(
      Schema.Tuple([
        AddField,
        Schema.NonEmptyString.annotate({
          identifier: "value",
          description: "Append this text, such as a decision, or a file path for location",
        }),
      ]),
    ),
    flags: reject(
      Schema.Struct({
        why: Schema.optionalKey(
          Schema.NonEmptyString.annotate({
            identifier: "text",
            description: "Give the decision's reason, required with decision",
          }),
        ),
        names: Schema.optionalKey(
          Schema.NonEmptyString.annotate({
            identifier: "a,b",
            description: "List the location's names, comma-separated, required with location",
          }),
        ),
      }),
    ),
  },
  output: reject(AddOutput),
  answers: addAnswers,
  run: ({ input, nextFor }) => {
    const cwd = process.cwd();
    const [field, value] = input.args;
    return handoffAdd({ cwd, field, value, why: input.flags.why, names: input.flags.names }).pipe(
      Effect.provide(makeRootedNodeFileSystemLayer(cwd)),
      Effect.flatMap((answer) => {
        if (answer.kind === "refused") return Effect.fail(refusalError(answer));
        const { $schema: _schema, ...draft } = answer.draft;
        const next = addAnswers.steps({ added: true }, nextFor);
        return Effect.succeed({ field: answer.field, draft, next });
      }),
    );
  },
  exits: { ...worktreeExits, DraftUnreadableError: 1, CallRefusedError: 64 },
  next: { ...worktreeNext, DraftUnreadableError: noSteps, CallRefusedError: noSteps },
  errors: {
    ...worktreeErrors,
    DraftUnreadableError: MessageFields,
    CallRefusedError: MessageFields,
  },
  texts: {
    ...worktreeTexts,
    DraftUnreadableError: (error) => error.message,
    CallRefusedError: (error) => error.message,
  },
  render: (value) => withNext("✓ added to .phax-context/handoff.json", value.next),
});

// ── check ───────────────────────────────────────────────────────────────────────

const Finding = Schema.Struct({
  /** What the finding is about: the document itself, a decoder issue, the draft's deviations list
   *  against the reconciliation's, or a deviation's coverage. */
  kind: Schema.Literals([
    "file",
    "field",
    "dropped",
    "changed",
    "added",
    "uncovered",
    "unknown",
    "twice",
  ]),
  /** The document field it names (`mustKnow`, `deviationJustifications[1].paths[0]`), or null. */
  field: Schema.NullOr(Schema.String),
  /** The deviation path it names, or null. */
  path: Schema.NullOr(Schema.String),
  /** The finding's line, as the text prints it. */
  message: Schema.String,
});

const CheckOutput = Schema.Struct({
  /** No finding: the document is accepted. */
  accepted: Schema.Boolean,
  /** How many deviations the reconciliation lists. */
  deviations: Schema.Number,
  /** How many justifications the document holds (0 when it does not decode). */
  justifications: Schema.Number,
  findings: Schema.Array(Finding),
  next: Schema.Array(NextStep),
});

const checkAnswers = withSteps([
  ["uncovered", uncoveredDeviationSteps],
  ["field", missingFieldSteps],
  ["accepted", acceptedHandoffSteps],
]);

const checkCommand = defineCommand({
  name: "check",
  summary: "Print what phax would refuse in the handoff draft, in a file or on stdin",
  help: "phax handoff check judges a phase-handoff document against the phase's reconciliation, with the decoder and the coverage check that phax applies after the handoff turn. It prints every finding: each decoder issue by its field, each deviation that no justification covers by its path and kind, each justification path that is not a deviation, and each path named twice. For a rename's old path, the finding names the new one. A path written only in a text field covers nothing.\n\nWith no argument it checks .phax-context/handoff.json, and with a file it checks that file, relative to the current directory. With - it checks the document piped on stdin, and a terminal on stdin is a refused call that exits 64. It exits 0 when the document is accepted and 1 when there is a finding, and it changes nothing.",
  examples: ["phax handoff check", "phax handoff check - < other-draft.json"],
  input: {
    args: reject(
      Schema.Tuple([
        Schema.optionalKey(
          Schema.NonEmptyString.annotate({
            identifier: "file",
            description: "Check this document instead of the draft, or - to read it on stdin",
          }),
        ),
      ]),
    ),
  },
  output: reject(CheckOutput),
  answers: checkAnswers,
  // `-` is read by the run, not the runner (the runner binds stdin only to a flag): through the
  // Terminal port, built at call time over `process.stdin`, which a test may have swapped.
  run: ({ input, nextFor }) => {
    const cwd = process.cwd();
    const [file] = input.args;
    return handoffCheck({
      cwd,
      source:
        file === undefined
          ? { kind: "draft" }
          : file === "-"
            ? { kind: "stdin" }
            : { kind: "file", path: file },
    }).pipe(
      Effect.provide(
        Layer.mergeAll(makeRootedNodeFileSystemLayer(cwd), makeNodeTerminalLayer(process.stdin)),
      ),
      Effect.flatMap((answer) =>
        answer.kind === "refused"
          ? Effect.fail(refusalError(answer))
          : Effect.succeed({
              accepted: answer.accepted,
              deviations: answer.deviations,
              justifications: answer.justifications,
              findings: answer.findings.map((finding) => ({ ...finding })),
              next: checkAnswers.steps(
                {
                  uncovered: answer.draftGaps?.uncovered.length
                    ? answer.draftGaps.uncovered
                    : undefined,
                  field: answer.draftGaps?.emptyDelivered === true ? "delivered" : undefined,
                  accepted: answer.accepted ? true : undefined,
                },
                nextFor,
              ),
            }),
      ),
    );
  },
  exits: { ...worktreeExits, CallRefusedError: 64 },
  next: { ...worktreeNext, CallRefusedError: noSteps },
  errors: { ...worktreeErrors, CallRefusedError: MessageFields },
  texts: { ...worktreeTexts, CallRefusedError: (error) => error.message },
  verdicts: { 1: (value) => !value.accepted },
  render: (value) =>
    withNext(
      value.accepted
        ? `✓ handoff accepted: ${value.deviations} deviations, ${value.justifications} justifications`
        : [
            `✗ handoff refused: ${value.findings.length} findings`,
            ...value.findings.map((finding) => `  ${finding.message}`),
          ].join("\n"),
      value.next,
    ),
});

// ── deviations ──────────────────────────────────────────────────────────────────

const DeviationsOutput = Schema.Struct({
  deviations: Schema.Array(
    Schema.Struct({
      kind: DeviationKind,
      path: Schema.String,
      /** A rename's old path; null for every other kind. */
      from: Schema.NullOr(Schema.String),
    }),
  ),
  /** The deviation paths, in order: what `justify` takes. */
  paths: Schema.Array(Schema.String),
  next: Schema.Array(NextStep),
});

const deviationsAnswers = withSteps([
  ["uncovered", uncoveredDeviationSteps],
  ["none", checkHandoffSteps],
]);

/** The state of a deviations listing: what the draft leaves uncovered, else the check. A draft
 *  that does not read leaves a phase with deviations no command to suggest. */
function deviationStates(count: number, uncovered: ReadonlyArray<string> | undefined) {
  if (count === 0) return { none: true as const };
  if (uncovered === undefined) return {};
  return uncovered.length === 0 ? { none: true as const } : { uncovered };
}

const deviationsCommand = defineCommand({
  name: "deviations",
  summary:
    "List the phase's deviations with their kinds, then the paths as a JSON array ready to paste",
  help: "phax handoff deviations prints each deviation of the phase's reconciliation on its own line, in the reconciliation's order, with its kind then its path. A rename shows by its new path, with the old one it came from. After a blank line, it prints the deviation paths as one JSON array. It changes nothing.",
  examples: ["phax handoff deviations"],
  input: {},
  output: reject(DeviationsOutput),
  answers: deviationsAnswers,
  run: ({ nextFor }) => {
    const cwd = process.cwd();
    return handoffDeviations({ cwd }).pipe(
      Effect.provide(makeRootedNodeFileSystemLayer(cwd)),
      Effect.flatMap((answer) =>
        answer.kind === "refused"
          ? Effect.fail(refusalError(answer))
          : Effect.succeed({
              deviations: answer.deviations.map((deviation) => ({
                kind: deviation.kind,
                path: deviation.path,
                from: deviation.kind === "renamed" ? deviation.from : null,
              })),
              paths: answer.deviations.map((deviation) => deviation.path),
              next: deviationsAnswers.steps(
                deviationStates(answer.deviations.length, answer.draftGaps?.uncovered),
                nextFor,
              ),
            }),
      ),
    );
  },
  exits: worktreeExits,
  next: worktreeNext,
  errors: worktreeErrors,
  texts: worktreeTexts,
  // The steps go before the last line, so that the paths' JSON array stays last, ready to paste.
  render: (value) => {
    const lines = renderDeviationLines(value.deviations).split("\n");
    return [withNext(lines.slice(0, -2).join("\n"), value.next), ...lines.slice(-2)].join("\n");
  },
});

// ── the group ───────────────────────────────────────────────────────────────────

export const handoffGroup = defineGroup({
  name: "handoff",
  summary: "Fill and check a phase's handoff draft inside a phase worktree",
  help: "Before a phase's handoff turn, phax writes a draft to .phax-context/handoff.json that lists every deviation of the phase's file reconciliation. It also writes a copy of that reconciliation as .phax-context/file-reconciliation.json. These commands fill and check the draft, and read only those two files of the phase worktree they run in. Outside a phase worktree, or with no reconciliation in it, each command exits 1 and says that it works on a phase worktree's handoff draft and reconciliation.\n\njustify <path>... --why <text> adds one justification covering the named deviation paths, and --replace moves them from earlier ones. add <field> <value> appends to a section: delivered, decision (with --why <text>), location (with --names <a,b>) or must-know. check [file|-] prints what phax would refuse, the draft by default. deviations lists the phase's deviations with their kinds, then the paths as a JSON array.\n\nExit codes: 0 done or accepted · 1 refused (a path that is not a deviation, a path already covered, findings, or not a phase worktree) · 64 refused call (no path, empty --why, unknown field, a missing --why or --names, a terminal read as stdin)",
  examples: [
    "phax handoff deviations",
    'phax handoff justify tests/fixtures/invoices/a.csv tests/fixtures/invoices/b.csv --why "fixtures the plan named by folder"',
    'phax handoff add delivered "src/app/exportInvoices.ts: the CSV export use case"',
    "phax handoff check",
  ],
  commands: [justifyCommand, addCommand, checkCommand, deviationsCommand],
});

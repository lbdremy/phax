// The prompts of a phase's handoff turn: the turn itself, which names the draft
// phax prepared, the phase's deviations, the four `phax handoff` commands and the
// `phase-handoff` JSON Schema, and each corrective resume, which lists every
// finding the draft was refused with. Neither names a provider nor hands one an
// answer schema: the handoff is a file the commands write. Pure.
import type { Deviation } from "../../schemas/deviation.js";
import { HANDOFF_DRAFT_FILE } from "./judge.js";

/** A fence longer than any run of backticks in the text it wraps. */
function fenceFor(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((run) => run[0].length));
  return "`".repeat(Math.max(3, longest + 1));
}

/** A deviation as the prompt lists it: its kind, its path, and a rename's old path. */
function deviationLine(deviation: Deviation): string {
  const from = deviation.kind === "renamed" ? ` (from ${deviation.from})` : "";
  return `- ${deviation.kind} ${deviation.path}${from}`;
}

function deviationLines(deviations: ReadonlyArray<Deviation>): string[] {
  if (deviations.length === 0) {
    return [
      "This phase has no deviations: the draft lists none, and no justification is needed.",
      "",
    ];
  }
  const count = deviations.length === 1 ? "1 deviation" : `${deviations.length} deviations`;
  return [
    `This phase has ${count}, already listed in the draft (\`phax handoff deviations\` shows them with their kinds):`,
    "",
    ...deviations.map(deviationLine),
    "",
    'Give each one a reason with `phax handoff justify <path>... --why "<reason>"`. One reason may cover several paths, and each path is covered once. A rename is named by its new path. To correct an earlier reason, `phax handoff justify --replace <path>... --why "<reason>"` takes the paths out of the justifications that cover them, then adds the new one.',
    "",
  ];
}

/**
 * The handoff turn's prompt: fill `.phax-context/handoff.json` only through
 * the `phax handoff` commands, justify each of `deviations` (a phase with none
 * says so), fill the sections, run `phax handoff check` before ending the
 * turn. Ends with `schema`, the `phase-handoff` JSON Schema as text.
 */
export function buildHandoffPrompt(input: {
  readonly deviations: ReadonlyArray<Deviation>;
  readonly schema: string;
}): string {
  const fence = fenceFor(input.schema);
  return [
    "# Phase handoff",
    "",
    `Gates have passed and the phase is committed. Fill your phase handoff draft, \`${HANDOFF_DRAFT_FILE}\` (schema below), only through \`phax handoff\` commands: do not write the file by hand, and change no other file.`,
    "",
    ...deviationLines(input.deviations),
    "Fill the sections with `phax handoff add`:",
    "",
    '- `phax handoff add delivered "<text>"`: one sentence per significant artifact, what exists now that did not before, naming files and exported symbols. At least one is required.',
    '- `phax handoff add decision "<decision>" --why "<reason>"`: a decision a reader would find surprising, or one that constrains later work, with its reason.',
    "- `phax handoff add location <path> --names <a,b>`: a file a reader imports or reads, with the exported names used there.",
    '- `phax handoff add must-know "<fact>"`: a fact the code does not show, such as an invariant, a known gap, an ordering constraint or a deliberate non-implementation.',
    "",
    "Write facts and decisions, not a transcript of the session. Before you end your turn, run `phax handoff check` and fix what it prints: phax judges the draft with the same check once your turn ends.",
    "",
    "## phase-handoff JSON Schema",
    "",
    `${fence}json`,
    input.schema,
    fence,
    "",
  ].join("\n");
}

/** The most corrective resumes a handoff turn is given. */
export const MAX_HANDOFF_CORRECTIONS = 2;

/**
 * A corrective resume's prompt: every finding line the draft was refused
 * with, in the judgment's order, and how to fix the draft. `attempt` is the
 * resume's number, 1 or 2; the last says that the draft is then recorded as
 * it stands.
 */
export function buildCorrectionPrompt(input: {
  readonly findings: ReadonlyArray<string>;
  readonly attempt: number;
}): string {
  const last = input.attempt >= MAX_HANDOFF_CORRECTIONS;
  return [
    `# Phase handoff refused (corrective resume ${input.attempt} of ${MAX_HANDOFF_CORRECTIONS})`,
    "",
    `phax judged \`${HANDOFF_DRAFT_FILE}\` and refused it with ${input.findings.length === 1 ? "this finding" : `these ${input.findings.length} findings`}:`,
    "",
    ...input.findings.map((finding) => `- ${finding}`),
    "",
    "Fix each one through `phax handoff` commands: `phax handoff justify` covers a deviation, `phax handoff justify --replace` moves a path to another reason, and `phax handoff add` fills a section. If the draft is missing or no longer reads as a draft, the commands refuse it: write it again as a whole `phase-handoff` document, valid against the schema you were given and listing the deviations `phax handoff deviations` prints. Change no other file.",
    "",
    "Run `phax handoff check` until it prints no finding, then end your turn.",
    ...(last
      ? [
          "",
          "This is the last corrective resume. After it, phax records the draft as it stands and lists any deviation left uncovered for review; a draft phax cannot read leaves the phase with no handoff and pauses the run.",
        ]
      : []),
    "",
  ].join("\n");
}

// The instructions every session phax starts receives first: its kind's
// contract, the sentence saying the contract wins, the doctrine in force, then
// the session doctrine file when one was given. Pure text.

const CONTRACT_WINS_LINE =
  "Where the doctrine or the session doctrine file contradicts the contract, the contract applies.";

/**
 * The doctrine a session follows: the default doctrine skill, by name, or the
 * project's own doctrine, by its repository-relative path; each with its text
 * verbatim.
 */
export type DoctrineInForce =
  | { readonly kind: "default"; readonly name: string; readonly text: string }
  | { readonly kind: "project"; readonly path: string; readonly text: string };

/** The `--doctrine` file: its repository-relative path and its text verbatim. */
export interface SessionDoctrineFile {
  readonly path: string;
  readonly text: string;
}

/**
 * What a headless session of a kind reads before its doctrine is resolved: the
 * kind's contract without its Markdown layout, and its default doctrine skill,
 * by name, with its text verbatim.
 */
export interface BundledInstructions {
  readonly contract: string;
  readonly defaultDoctrine: { readonly name: string; readonly text: string };
}

/**
 * What a code review reads from the bundle before its doctrine is resolved:
 * the review contract for an interactive session (without its frontmatter,
 * its layout kept) and for a headless one (`headlessContract`), and the
 * default review doctrine skill, by name, with its text verbatim.
 */
export interface ReviewInstructions {
  readonly contract: { readonly interactive: string; readonly headless: string };
  readonly defaultDoctrine: { readonly name: string; readonly text: string };
}

/**
 * What a decide session reads from the bundle before its doctrine is resolved,
 * in the review's shape: the decide contract of its kind whole (without its
 * frontmatter, its layout kept) for an interactive session on a hand-authored
 * artifact, and without its layout (`headlessContract`) for every other, and
 * the default decide doctrine skill, by name, with its text verbatim.
 */
export type DecideInstructions = ReviewInstructions;

/** What `sessionInstructions` places in a session's first message. */
export interface SessionInstructionsInput {
  readonly contract: string;
  /** The doctrine in force. */
  readonly doctrine: DoctrineInForce;
  /** The session doctrine file, placed after the doctrine in force; none when absent or null. */
  readonly sessionFile?: SessionDoctrineFile | null | undefined;
}

const doctrineHeading = (doctrine: DoctrineInForce): string =>
  doctrine.kind === "default"
    ? `# Doctrine — default (\`${doctrine.name}\`)`
    : `# Doctrine — project (\`${doctrine.path}\`)`;

/**
 * `# Contract`, the contract, the contract-wins sentence, then the `# Doctrine`
 * heading naming its source (`default (`<skill>`)` or `project (`<path>`)`) and
 * the doctrine text verbatim, then, with a session file,
 * `## Session doctrine (<path>)` and the file's text verbatim. The sources it
 * places are `doctrineSourcesOf(input)`, in this order.
 */
export function sessionInstructions(input: SessionInstructionsInput): string {
  const sessionFile = input.sessionFile ?? null;
  return [
    "# Contract",
    "",
    input.contract.trim(),
    "",
    CONTRACT_WINS_LINE,
    "",
    doctrineHeading(input.doctrine),
    "",
    input.doctrine.text,
    ...(sessionFile === null
      ? []
      : ["", `## Session doctrine (${sessionFile.path})`, "", sessionFile.text]),
  ].join("\n");
}

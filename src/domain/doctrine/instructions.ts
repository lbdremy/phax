// The instructions every session phax starts receives first: its kind's
// contract, the sentence saying the contract wins, then the doctrine in force.
// Pure text.

const CONTRACT_WINS_LINE =
  "Where the doctrine or the session doctrine file contradicts the contract, the contract applies.";

/** What `sessionInstructions` places in a session's first message. */
export interface SessionInstructionsInput {
  readonly contract: string;
  /** The doctrine in force: the default doctrine skill, by name, and its text verbatim. */
  readonly doctrine: { readonly kind: "default"; readonly name: string; readonly text: string };
}

/**
 * `# Contract`, the contract, the contract-wins sentence, then
 * `# Doctrine — default (`<skill>`)` and the doctrine text verbatim. The
 * sources it places are `doctrineSourcesOf(input)`, in this order.
 */
export function sessionInstructions(input: SessionInstructionsInput): string {
  return [
    "# Contract",
    "",
    input.contract.trim(),
    "",
    CONTRACT_WINS_LINE,
    "",
    `# Doctrine — default (\`${input.doctrine.name}\`)`,
    "",
    input.doctrine.text,
  ].join("\n");
}

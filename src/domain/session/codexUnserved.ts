/**
 * Codex's refusal of a model the account does not serve, as codex-cli prints
 * it: `The '<model>' model is not supported when using Codex with a ChatGPT
 * account.` phax turns it into its own refusal naming the served models.
 */
const UNSERVED_PATTERN =
  /The '([^'\s]+)' model is not supported when using Codex with a ChatGPT account\./;

/** The model Codex refused as unserved in `message`, or null for any other failure. */
export function unservedCodexModel(message: string): string | null {
  return UNSERVED_PATTERN.exec(message)?.[1] ?? null;
}

/** The served models read from Codex's model cache, or `"unreadable"`. */
export type CodexServedModels = readonly string[] | "unreadable";

/**
 * phax's refusal of an unserved model: `codex refused <model>: your Codex
 * account does not serve it`, then the served slugs in cache order with the
 * cache path, or a line saying they could not be read from it.
 */
export function renderUnservedRefusal(
  model: string,
  served: CodexServedModels,
  cachePath: string,
): string {
  const second =
    served === "unreadable"
      ? `the served models could not be read from ${cachePath}`
      : `served: ${served.join(", ")} (${cachePath})`;
  return `codex refused ${model}: your Codex account does not serve it\n${second}`;
}

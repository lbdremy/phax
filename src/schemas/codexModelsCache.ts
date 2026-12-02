import { Result, Schema } from "effect";

/**
 * Codex's own model cache, `~/.codex/models_cache.json`, as far as phax reads
 * it: the slug and visibility of each model the account is offered. Every
 * other key (of the file and of each model) is ignored. Codex writes it; phax
 * only reads it, to name the served models when Codex refuses one.
 */
const CodexModelsCacheSchema = Schema.Struct({
  models: Schema.Array(
    Schema.Struct({
      slug: Schema.String,
      visibility: Schema.String,
    }),
  ),
});

const decodeCache = Schema.decodeUnknownResult(CodexModelsCacheSchema, {
  onExcessProperty: "ignore",
});

/**
 * The served slugs of a model cache's text, in cache order: every model whose
 * visibility is not `hide`. `"unreadable"` for text that is not JSON or does
 * not decode. Never throws.
 */
export function servedCodexModels(text: string): readonly string[] | "unreadable" {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return "unreadable";
  }
  const decoded = decodeCache(parsed);
  if (Result.isFailure(decoded)) return "unreadable";
  return decoded.success.models
    .filter((model) => model.visibility !== "hide")
    .map((model) => model.slug);
}

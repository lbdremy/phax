import { readFile } from "node:fs/promises";
import type { CodexServedModels } from "../../domain/session/codexUnserved.js";
import { servedCodexModels } from "../../schemas/codexModelsCache.js";

/**
 * The served models in Codex's model cache at `path` (see
 * `codexModelsCachePath` in src/infra/providerStoreRoots.ts), read-only, or
 * `"unreadable"` when the file is absent, unreadable or does not decode.
 * Never throws.
 */
export async function readCodexServedModels(path: string): Promise<CodexServedModels> {
  try {
    return servedCodexModels(await readFile(path, "utf8"));
  } catch {
    return "unreadable";
  }
}

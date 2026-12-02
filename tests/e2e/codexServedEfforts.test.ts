/**
 * Real-CLI proof that every catalogued effort of every Codex model the
 * signed-in account serves answers (ac-codex-real-efforts). Run by
 * `pnpm test:e2e:real` with PHAX_E2E_RUN=1, codex on $PATH and signed in:
 *
 *   PHAX_E2E_RUN=1 pnpm test:e2e:real tests/e2e/codexServedEfforts.test.ts
 *
 * The served models are read from `~/.codex/models_cache.json` through phax's
 * own reader (src/infra/providers/codexModelsCache.ts), the one file under
 * `~/.codex` this suite opens. For each served slug the built-in catalog lists,
 * at each effort its entry lists, one read-only session through
 * `runCodexAgent` at that routed effort must succeed and answer `OK`. The suite
 * keeps the real HOME so Codex's sign-in works, and skips when codex does not
 * answer `--version` or the model cache does not exist.
 *
 * Neither the phase gate nor a phase agent runs this file: it spends real
 * tokens, one session per (model, effort).
 */

import { Effect } from "effect";
import { existsSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_PROVIDER_CONFIG } from "../../src/domain/routing/defaults.js";
import { resolveReviewSecurityPolicy } from "../../src/domain/security/resolveReviewPolicy.js";
import { codexModelsCachePath } from "../../src/infra/providerStoreRoots.js";
import { runCodexAgent } from "../../src/infra/providers/codexCli.js";
import { readCodexServedModels } from "../../src/infra/providers/codexModelsCache.js";
import type { AgentRunOptions } from "../../src/ports/backend.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { resolveSecurityConfig } from "../../src/schemas/securityConfig.js";
import { boundedOutput, GIT_BOUND_MS } from "../helpers/boundedSpawn.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { probeProvider } from "./helpers/providers.js";

const PROMPT = "Reply with the single word OK.";
const TIMEOUT = 300_000;

/** Why the suite cannot run, or undefined when it can. */
function skipReason(): string | undefined {
  if (process.env["PHAX_E2E_RUN"] !== "1") return "PHAX_E2E_RUN=1 is not set";
  if (!probeProvider("codex")) return "codex does not answer --version";
  if (!existsSync(codexModelsCachePath())) return `${codexModelsCachePath()} does not exist`;
  return undefined;
}

const SKIP = skipReason();
if (SKIP !== undefined) console.info(`codexServedEfforts e2e: skipped: ${SKIP}`);

/** The built-in codex-cli entry, enabled: its catalog is the one phax ships. */
const CODEX_ENTRY: ProviderConfig["providers"][string] = codexEntry();

function codexEntry(): ProviderConfig["providers"][string] {
  const builtIn = DEFAULT_PROVIDER_CONFIG.providers["codex-cli"];
  if (builtIn === undefined) throw new Error("the built-in config has no codex-cli provider");
  return { ...builtIn, enabled: true };
}

/** Each catalogued (model, effort) whose model the account serves, in catalog order. */
interface ServedCase {
  readonly model: string;
  readonly effort: string;
}

async function servedCases(): Promise<readonly ServedCase[] | string> {
  const served = await readCodexServedModels(codexModelsCachePath());
  if (served === "unreadable") return `${codexModelsCachePath()} could not be read`;
  return Object.values(CODEX_ENTRY.families ?? {}).flatMap((family) =>
    family.models
      .filter((entry) => served.includes(entry.id))
      .flatMap((entry) => entry.efforts.map((effort) => ({ model: entry.id, effort }))),
  );
}

// Read at collection time, so each (model, effort) is its own case.
const CASES = SKIP === undefined ? await servedCases() : [];

describe.skipIf(SKIP !== undefined)(
  "codex served models at every catalogued effort (real CLI)",
  () => {
    let cwd: string;

    beforeAll(() => {
      cwd = realpathSync(mkdtempSync(join(tmpdir(), "phax-e2e-codex-efforts-")));
      boundedOutput("git", ["init", "-q"], { cwd, boundMs: GIT_BOUND_MS });
    });

    afterAll(() => {
      if (cwd) removeTempDir(cwd);
    });

    it("the model cache names at least one catalogued model", () => {
      expect(typeof CASES === "string" ? CASES : "").toBe("");
      expect(CASES.length, "a served model the built-in catalog lists").toBeGreaterThan(0);
    });

    const options = (model: string, effort: string): AgentRunOptions => ({
      provider: "codex-cli",
      model,
      effort,
      cwd,
      security: resolveReviewSecurityPolicy({
        mode: "secure",
        worktreePath: cwd,
        config: resolveSecurityConfig(undefined, "secure"),
      }),
      readOnly: true,
    });

    for (const { model, effort } of typeof CASES === "string" ? [] : CASES) {
      it(`${model} at ${effort} answers OK`, { timeout: TIMEOUT }, async () => {
        const result = await Effect.runPromise(
          runCodexAgent(PROMPT, options(model, effort), CODEX_ENTRY),
        );
        expect(result.finalText.trim()).toBe("OK");
      });
    }
  },
);

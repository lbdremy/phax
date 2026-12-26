/**
 * The retry line from start to finish: `phax run` then `phax resume`, through phax's whole program
 * and the real backend, on a fake `claude` whose stream retries a lost API and then fails. The
 * line goes to stderr while the session runs, and never into the answer: under `--json` it is a
 * note on stderr. The adapter's own tests (tests/unit/providers/claudeCode.test.ts) stop at the
 * callback; this one proves the commands hand it over.
 *
 * No real provider can be reached: the fake `claude` stands first on PATH, HOME is temporary, and
 * no other provider is enabled.
 */
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PROVIDER_CONFIG } from "../../src/domain/routing/defaults.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { makeFakeProviderCli, type FakeProviderCli } from "../helpers/fakeProviderCli.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { createPreflightRepo, removePreflightRepo } from "./helpers/preflightRepo.js";

vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});

const SESSION = "3f9a0c1d-6e2b-4c7a-8d15-b0e4f7a29c68";
const FIRST = "provider unreachable, retrying (1/10)";
const SECOND = "provider overloaded, retrying (2/10)";

const retry = (attempt: number, errorStatus: number | null, error: string) => ({
  type: "system",
  subtype: "api_retry",
  attempt,
  max_retries: 10,
  error_status: errorStatus,
  error,
  session_id: SESSION,
});

/** Two retries, then the API error Claude Code gives up on. */
const LOST_API = [
  { type: "system", subtype: "init", session_id: SESSION, tools: [] },
  retry(1, null, "unknown"),
  retry(2, 529, "overloaded"),
  {
    type: "result",
    subtype: "success",
    is_error: true,
    terminal_reason: "api_error",
    api_error_status: null,
    result: "API Error: Can't reach the API server",
    session_id: SESSION,
  },
];

function claudeOnly(): string {
  const config: ProviderConfig = {
    ...DEFAULT_PROVIDER_CONFIG,
    providers: Object.fromEntries(
      Object.entries(DEFAULT_PROVIDER_CONFIG.providers).map(([id, entry]) => [
        id,
        { ...entry, enabled: id === "claude-code" },
      ]),
    ),
  };
  return JSON.stringify(config, null, 2) + "\n";
}

let cli: FakeProviderCli;
let env: Record<string, string>;
let cleanups: Array<() => void> = [];

beforeEach(() => {
  const restoreGit = isolateGit();
  const isolation = isolatePhaxHome();
  const origCwd = process.cwd();
  const homes = realpathSync(mkdtempSync(join(tmpdir(), "phax-api-retry-")));
  const phaxHome = join(homes, "phax");
  mkdirSync(phaxHome);
  writeFileSync(join(phaxHome, "providers.json"), claudeOnly());
  cli = makeFakeProviderCli(homes);
  cli.setScript({ sessionId: SESSION, finalText: "", exitCode: 1, stream: LOST_API });
  for (const [name, value] of Object.entries(cli.env)) vi.stubEnv(name, value);
  const repo = createPreflightRepo({ files: { ".gitignore": ".phax-context/\n" } });
  process.chdir(repo.repo);
  env = {
    PHAX_HOME: phaxHome,
    CODEX_HOME: join(homes, "codex"),
    VIBE_HOME: join(homes, "vibe"),
  };
  cleanups = [
    () => process.chdir(origCwd),
    () => removePreflightRepo(repo),
    () => removeTempDir(homes),
    () => isolation.restore(),
    () => restoreGit(),
  ];
});

afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  vi.unstubAllEnvs();
});

const retryLines = (lines: ReadonlyArray<string>): ReadonlyArray<string> =>
  lines.filter((line) => line.includes("retrying ("));

describe("the retry line of a Claude Code session", () => {
  it("reaches stderr in phax run and in phax resume, and never stdout", async () => {
    const ran = await phaxCall(["run", "--plan", "plan.md"], { env });
    expect(ran.code, ran.err).not.toBe(0);
    expect(retryLines(ran.errLines), ran.err).toEqual([FIRST, SECOND]);
    expect(retryLines(ran.outLines)).toEqual([]);

    const resumed = await phaxCall(["resume", "foo", "--yes"], { env });
    expect(resumed.code, resumed.err).not.toBe(0);
    expect(retryLines(resumed.errLines), resumed.err).toEqual([FIRST, SECOND]);
    expect(retryLines(resumed.outLines)).toEqual([]);
  });

  it("is a note on stderr under --json, outside the answer", async () => {
    const ran = await phaxCall(["run", "--plan", "plan.md", "--json"], { env });
    const notes = retryLines(ran.errLines).map((line): unknown => JSON.parse(line));
    expect(notes, ran.err).toEqual([
      expect.objectContaining({ kind: "note", text: FIRST }),
      expect.objectContaining({ kind: "note", text: SECOND }),
    ]);
    expect(retryLines(ran.outLines)).toEqual([]);
  });
});

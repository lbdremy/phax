// A review doctrine the run base holds but phax refuses, through the real CLI: `phax review-code`,
// headless and interactive, exits 12 before any session and does not send the operator to the
// working tree, which the review never reads. The run is a real one (`phax run`), its sessions
// answered by the fake `claude` of tests/helpers/fakeProviderCli.ts. HOME, PHAX_HOME and the git
// configuration point into the test's temporary directory.
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  CLI_BOUND_MS,
  CLI_LAUNCHER,
  boundedSpawn,
  cliArgs,
  type BoundedExit,
} from "../helpers/boundedSpawn.js";
import { makeFakeProviderCli, type FakeProviderCli } from "../helpers/fakeProviderCli.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { childEnvUnder } from "../helpers/providerStoreRoots.js";
import { removeTempDir } from "../helpers/tempGit.js";
import {
  createPreflightRepo,
  removePreflightRepo,
  type PreflightRepo,
} from "./helpers/preflightRepo.js";

const DOCTRINE_PATH = ".phax/doctrine/review.md";
const SESSION = "6a1c0e52-bbbb-4ccc-8ddd-0123456789ab";
const HANDOFF = [
  "## What was delivered",
  "- The phase wrote a file.",
  "## Key decisions and why",
  "- None.",
  "## Exact locations (file paths and exported names)",
  "- out.md",
  "## What the next phase needs to know",
  "- Nothing.",
  "",
].join("\n");

let base: string;
let home: string;
let fake: FakeProviderCli;
let restoreGit: () => void;
let fixture: PreflightRepo;

function runCli(...args: string[]): BoundedExit {
  const env = childEnvUnder(home, {
    ...fake.env,
    HOME: home,
    PHAX_HOME: join(home, ".phax"),
    GIT_CONFIG_GLOBAL: join(base, "gitconfig"),
    GIT_CONFIG_NOSYSTEM: "1",
  });
  return boundedSpawn(CLI_LAUNCHER, cliArgs(...args), {
    boundMs: CLI_BOUND_MS,
    cwd: fixture.repo,
    env: { ...env, HOME: home },
  });
}

beforeEach(() => {
  restoreGit = isolateGit();
  base = realpathSync(mkdtempSync(join(tmpdir(), "phax-review-doctrine-refused-")));
  fake = makeFakeProviderCli(base);
  home = fake.env["HOME"] ?? join(base, "home");
  mkdirSync(join(home, ".phax"), { recursive: true });
  writeFileSync(join(base, "gitconfig"), "");
  fixture = createPreflightRepo({
    config: { security: { profile: "unsafe" } },
    plan: { phases: [{ plannedFilesToCreate: ["out.md"], plannedFilesToEdit: [] }] },
    files: { ".gitignore": ".phax-context/\n", [DOCTRINE_PATH]: " \n" },
  });
});

afterEach(() => {
  removePreflightRepo(fixture);
  removeTempDir(base);
  restoreGit();
});

it(
  "review-code refuses an empty doctrine at the run base with exit 12, headless and interactive",
  { timeout: 180_000 },
  () => {
    fake.setScripts([
      { sessionId: SESSION, finalText: "done", writeFile: { path: "out.md", content: "x\n" } },
      {
        sessionId: SESSION,
        finalText: "handoff filled",
        writeFile: { path: ".phax-context/phase-handoff.md", content: HANDOFF },
      },
    ]);
    const started = runCli("run", "--plan", "plan.md");
    expect(started.status, started.stderr).toBe(0);
    const sessions = fake.traces().length;
    // Fixing the file in the working tree does not fix the base.
    writeFileSync(join(fixture.repo, DOCTRINE_PATH), "Now a doctrine.\n");

    for (const flags of [["--headless"], []]) {
      const refused = runCli("review-code", "foo", ...flags);

      expect(refused.status, refused.stderr).toBe(12);
      expect(refused.stderr).toContain(
        `the code review was refused: the doctrine \`${DOCTRINE_PATH}\` is empty at the run base`,
      );
      expect(refused.stderr).toContain("changing the file now does not help this run");
      expect(refused.stderr).not.toContain("to retry, run");
    }
    expect(fake.traces()).toHaveLength(sessions);
  },
);

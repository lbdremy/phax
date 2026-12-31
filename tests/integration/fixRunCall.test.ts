// What `phax do` reads of its operands now that `--fixes <run>` names findings: a call it cannot
// read is refused with exit 64 and its message before anything exists (no run folder, registry
// entry, branch or worktree), and an ordinary dry run prints the lines it printed before `--fixes`.
// Each call runs through the runner in its own world from tests/fixtures/do/doRepo.ts, which holds
// no run in review: the refusals come before any run is looked up.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type DoRepo, makeDoRepo, NOTHING_CREATED } from "../fixtures/do/doRepo.js";

// A temporary home for the modules that compute their ~/.phax paths.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

let repo: DoRepo;
beforeEach(() => {
  repo = makeDoRepo();
});
afterEach(() => {
  vi.restoreAllMocks();
  repo.dispose();
});

const headless = { terminal: false } as const;

describe("phax do's operands", () => {
  it.each([
    {
      call: "--fixes with no id",
      argv: ["do", "--fixes", "gate-retry", "--by", "operator"],
      message:
        "phax do refused: --fixes gate-retry names no finding: add the ids of its code-review findings, such as F2",
    },
    {
      call: "--fixes with an intent",
      argv: ["do", "--fixes", "gate-retry", "F2", "Cap the retry delay", "--by", "operator"],
      message:
        "phax do refused: --fixes and an intent are two inputs: name the findings with --fixes, and add intent with --task",
    },
    {
      call: "--fixes with an intent read on stdin",
      argv: ["do", "--fixes", "gate-retry", "-", "--by", "operator"],
      message:
        "phax do refused: --fixes and an intent are two inputs: name the findings with --fixes, and add intent with --task",
    },
    {
      call: "--fixes with a malformed id",
      argv: ["do", "--fixes", "gate-retry", "F2", "f5", "--by", "operator"],
      message:
        'phax do refused: "f5" is not a finding id: --fixes takes ids such as F2, as phax finding list shows them',
    },
    {
      call: "--fixes with malformed ids",
      argv: ["do", "--fixes", "gate-retry", "F0", "retry", "--by", "operator"],
      message:
        'phax do refused: "F0", "retry" are not finding ids: --fixes takes ids such as F2, as phax finding list shows them',
    },
    {
      call: "two intents without --fixes",
      argv: ["do", "Fix", "the typo", "--files", "docs/export.md", "--gate", "docs"],
      message:
        "phax do refused: phax do takes one intent, and was given 2 operands: quote the intent, or name the findings of a run with --fixes <run>",
    },
  ])("refuses $call with exit 64, creating nothing", async ({ argv, message }) => {
    const result = await repo.doCall(argv, headless);

    expect(result.code, result.stderr).toBe(64);
    expect(result.stderr).toContain(message);
    expect(result.stdout).toBe("");
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });
});

describe("an ordinary do dry run", () => {
  it("prints the lines it printed before --fixes", async () => {
    const result = await repo.doCall(
      [
        "do",
        "Fix the typo",
        "--files",
        "docs/export.md",
        "--gate",
        "docs",
        "--by",
        "operator",
        "--dry-run",
      ],
      headless,
    );

    expect(result.code, result.stderr).toBe(0);
    const lines = result.stdout.split("\n");
    // The model and the provider priority come from the routing catalog, which changes on its own.
    expect(lines.filter((line) => !/^(model|provider priority): /.test(line))).toEqual([
      "Would run: acme.fix-the-typo (phax do, 1 phase, from the arguments)",
      "task: Fix the typo",
      "gate docs: pnpm docs:check (every phase)",
      "finish: none",
      "  compliance review: off (phax.json review.compliance.enabled) · code review: off (phax.json review.code.enabled)",
      "  publish: none (phax.json publish)",
      "files: create none · edit docs/export.md · optional none (1 of 8 allowed, the default bound, as phax.json do.maxFiles is unset)",
      "security: secure (from phax.json security.profile)",
      "requester: operator (Ada Lovelace)",
      "",
      "  • Start the task.",
      "    phax do 'Fix the typo' --files docs/export.md --gate docs --by operator",
      "",
    ]);
    expect(lines[7]).toMatch(/^model: .* · effort: .*$/);
    expect(lines[9]).toMatch(/^provider priority: .* \(from model-routing\.json\)$/);
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });
});

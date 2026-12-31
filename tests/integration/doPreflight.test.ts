// What `phax do` prepares before a run is named, beyond the acceptance tests: the shorthand and a
// --task document with the same content clear the same one-phase plan, the unsafe banner is said
// for --security unsafe, and a dry run with no terminal and no --by reports the requester
// unresolved. Each runs in its own world from tests/fixtures/do/doRepo.ts.
import { join } from "node:path";
import { Effect, Layer } from "effect";
import * as Schema from "effect/Schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfigFromMainCheckout } from "../../src/app/loadConfig.js";
import { prepareDoTask } from "../../src/app/prepareDoTask.js";

type DoCall = Parameters<typeof prepareDoTask>[0];
import { RunAnswer } from "../../src/cli/definitions/runOutcome.js";
import { UNSAFE_BANNER } from "../../src/cli/unsafeBanner.js";
import { PHASE_MODEL_POLICY } from "../../src/domain/routing/phaseModelPolicy.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { makeRootedNodeFileSystemLayer } from "../../src/infra/fs.js";
import { makeNodeGitLayer } from "../../src/infra/git.js";
import { Terminal } from "../../src/ports/terminal.js";
import { type DoRepo, makeDoRepo, NOTHING_CREATED } from "../fixtures/do/doRepo.js";
import { testHome } from "../helpers/testHome.js";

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

/** prepareDoTask over the world's repository, with no terminal and nothing on stdin. */
function prepare(call: Omit<DoCall, "config" | "home" | "announceUnsafe" | "fixes">) {
  const home = testHome(join(repo.stateRoot, "home"));
  return Effect.runPromise(
    prepareDoTask({
      ...call,
      fixes: null,
      config: loadConfigFromMainCheckout(repo.repoDir, home),
      home,
      announceUnsafe: Effect.void,
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          makeRootedNodeFileSystemLayer(repo.repoDir),
          makeNodeGitLayer(),
          makeFakeShell().layer,
          makeFakeGitHub().layer,
          Layer.succeed(Terminal, {
            stdinIsTerminal: Effect.succeed(false),
            readStdin: Effect.succeed(""),
          }),
        ),
      ),
    ),
  );
}

describe("phax do prepares a task", () => {
  it("clears the same plan from the shorthand and from a --task document with the same content", async () => {
    const fromShorthand = await prepare({
      task: undefined,
      intent: "Export invoices as CSV",
      flags: {
        files: "src/app/exportInvoices.ts,docs/export.md",
        gate: "standard",
        by: "operator",
      },
    });
    const document = repo.taskDocument({
      title: "Export invoices as CSV",
      intent: "Export invoices as CSV",
      plannedFilesToCreate: ["src/app/exportInvoices.ts"],
      plannedFilesToEdit: ["docs/export.md"],
      optionalFilesToEdit: [],
      commit: { subject: "Export invoices as CSV", body: "Export invoices as CSV" },
    });
    const text = JSON.stringify(document, null, 2);
    const fromTask = await prepare({
      task: {
        document: { ...document, $schema: fromShorthand.document.$schema },
        text,
        input: "task-file",
        file: join(repo.repoDir, "task.json"),
      },
      intent: undefined,
      flags: { by: "operator" },
    });

    expect(fromShorthand.document).toEqual(fromTask.document);
    expect(fromShorthand.plan).toEqual(fromTask.plan);
    expect(fromShorthand.planMd).toBe(fromTask.planMd);
    expect(fromShorthand.input).toBe("arguments");
    expect(fromTask.input).toBe("task-file");
    expect(fromTask.taskText).toBe(text);
    expect(fromShorthand.taskText).toBe(`${JSON.stringify(fromShorthand.document, null, 2)}\n`);
    expect(fromShorthand.plan.run.shortName).toBe("export-invoices-as-csv");
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  it("says the unsafe banner for --security unsafe and records the mode from the flag", async () => {
    repo.writeTask(repo.taskDocument());
    const result = await repo.doCall(
      [
        "do",
        "--task",
        "task.json",
        "--by",
        "operator",
        "--security",
        "unsafe",
        "--dry-run",
        "--json",
      ],
      { terminal: false },
    );
    expect(result.code, result.stderr).toBe(0);
    expect(result.stderr).toContain("UNSAFE MODE");
    expect(UNSAFE_BANNER).toContain("UNSAFE MODE");
    const { outcome } = Schema.decodeUnknownSync(RunAnswer)(JSON.parse(result.stdout));
    expect(outcome.kind === "do-dry-run" ? outcome.report.security : null).toEqual({
      mode: "unsafe",
      source: "flag",
    });
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  it("reports the requester unresolved in a dry run with no terminal and no --by, and exits 0", async () => {
    repo.writeTask(repo.taskDocument());
    const json = await repo.doCall(["do", "--task", "task.json", "--dry-run", "--json"], {
      terminal: false,
    });
    expect(json.code, json.stderr).toBe(0);
    const { outcome } = Schema.decodeUnknownSync(RunAnswer)(JSON.parse(json.stdout));
    expect(outcome.kind === "do-dry-run" ? outcome.report.requester : null).toEqual({
      kind: "unresolved",
    });

    const text = await repo.doCall(["do", "--task", "task.json", "--dry-run"], { terminal: false });
    expect(text.code, text.stderr).toBe(0);
    expect(text.stdout).toContain("requester: unresolved");
    expect(text.stdout).toContain("Would run: acme.export-invoices-as-csv");
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  it.each(["Export invoices as CSV", "-v prints invoices twice", "--files is read twice"])(
    "suggests a start that previews the same task: %s",
    async (intent) => {
      const options = ["--files", "docs/export.md", "--gate", "standard", "--by", "operator"];
      const preview = async (words: readonly string[]) => {
        const call = await repo.doCall(["do", "--dry-run", "--json", ...words], {
          terminal: false,
        });
        expect(call.code, call.stderr).toBe(0);
        const { outcome } = Schema.decodeUnknownSync(RunAnswer)(JSON.parse(call.stdout));
        if (outcome.kind !== "do-dry-run") throw new Error(`not a do dry run: ${outcome.kind}`);
        return outcome;
      };

      const first = await preview([...options, "--", intent]);
      const [phax, verb, ...words] = first.next[0]?.argv ?? [];

      expect([phax, verb]).toEqual(["phax", "do"]);
      expect(first.report.title).toBe(intent);
      expect(await preview(words)).toEqual(first);
    },
  );

  it("reports the source of the model and of the effort apart when the task names one of them", async () => {
    const { model, effort } = PHASE_MODEL_POLICY.defaultAssignment;
    repo.writeTask(repo.taskDocument({ model, effort: null }));
    const json = await repo.doCall(
      ["do", "--task", "task.json", "--by", "operator", "--dry-run", "--json"],
      { terminal: false },
    );
    expect(json.code, json.stderr).toBe(0);
    const { outcome } = Schema.decodeUnknownSync(RunAnswer)(JSON.parse(json.stdout));
    const report = outcome.kind === "do-dry-run" ? outcome.report : null;
    expect(report).toMatchObject({ modelSource: "task", effortSource: "catalog" });

    const text = await repo.doCall(["do", "--task", "task.json", "--by", "operator", "--dry-run"], {
      terminal: false,
    });
    expect(text.code, text.stderr).toBe(0);
    expect(text.stdout).toContain(
      `model: ${model} (from the task) · effort: ${effort} (routing catalog default)`,
    );
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });
});

// Run completion over a run file stamped by a newer phax (spec stamped-run-files follow-up §5.1
// to §5.4, §10): auto-publish over a newer publication.json and the review handoff over a newer
// global-file-reconciliation.json each print the bridge's message as a warning, write none of
// their files, and leave the run in review_open. Drives executePlan with fake ports; the phase's
// session plants the newer file in the run folder before the run completes.
import { Effect, Layer, Result } from "effect";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeClaudeSessionId, decodeShortName } from "../../src/domain/branded.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { FileSystem } from "../../src/ports/fs.js";
import type { OutputPort } from "../../src/ports/output.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { PHAX_RELEASE } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import { liftFixturePhaxPlanToCurrent } from "../helpers/liftFixturePhaxPlan.js";
import { planMdFor } from "../helpers/planMarkdown.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";
import { testHome } from "../helpers/testHome.js";
import { validDocuments } from "../unit/schemasPackage/documents.js";

const NAMESPACE = "garden-sync";
const SHORT_NAME = "garden-beds";
const GATE = "node scripts/garden-check.mjs";
const shortName = Result.getOrThrow(decodeShortName(SHORT_NAME));
const SESSION_ID = Result.getOrThrow(decodeClaudeSessionId("session-phase-01"));

const HANDOFF_CONTENT = [
  "## What was delivered",
  "The garden beds.",
  "## Key decisions and why",
  "None.",
  "## Exact locations (file paths and exported names)",
  "None.",
  "## What the next phase needs to know",
  "Nothing.",
].join("\n");

const [major = 0, minor = 0] = PHAX_RELEASE.split(".").map(Number);
/** One minor release above the running phax. */
const NEWER_RELEASE = `${major}.${minor + 1}.0`;

/** A valid current document of `format`, stamped one minor above the running phax; its text. */
function newerDocument(format: "publication" | "global-file-reconciliation"): string {
  const current = validDocuments[format];
  if (current["$schema"] !== currentSchemaUrl(format)) {
    throw new Error(`the ${format} test document is not at its current stamp`);
  }
  return `${JSON.stringify({ ...current, $schema: schemaUrl(format, NEWER_RELEASE) }, null, 2)}\n`;
}

/** The text of `path`, or null when it does not exist. */
function bytesOf(path: string): string | null {
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

describe("run completion over a run file stamped by a newer phax", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-read-first-completion-"));
    await mkdir(join(worktreeOf(), ".phax-context"), { recursive: true });
    await writeFile(join(worktreeOf(), ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  function worktreeOf(): string {
    return join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT_NAME}`, "phase-01");
  }

  function makeConfig(): ResolvedConfig {
    return {
      raw: {
        version: 1,
        name: NAMESPACE,
        state: { root: stateRoot },
        beforeGate: [],
        gateProfiles: {
          full: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: GATE, surface: "local", firing: "every-phase", output: "log" }],
          },
        },
        commands: { setup: ["true"], cleanup: ["true"] },
      },
      stateRoot,
      namespace: NAMESPACE,
      repoRoot: stateRoot,
      maxFixAttempts: 1,
      extractPlanModel: "claude-haiku-4-5-20251001",
      extractPlanEffort: "low" as const,
      fileReconciliationMode: "report_only" as const,
      records: {
        enabled: true,
        transcript: false,
        destination: { kind: "in-repo" },
        autoPush: false,
      },
      security: {
        profile: "unsafe",
        filesystem: { allowRead: [], allowWrite: [] },
        network: { profile: "provider-only" },
        mcp: { mode: "disabled", allow: [] },
        agentCommands: [],
      },
      publish: resolvePublishConfig({ auto: true }),
      complianceReview: { enabled: false, model: "claude-sonnet-5", effort: "medium" },
      codeReview: { ...resolveCodeReviewConfig(undefined), enabled: false },
      authoring: resolveAuthoringConfig(undefined),
    };
  }

  /**
   * One single-phase run with publish.auto on. The phase's session writes `seed` (run-folder
   * file name → text) into the run folder, so the files are there when the run completes.
   */
  async function completeRun(seed: Readonly<Record<string, string>>) {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent(
        "phax-plan.json",
        {
          version: 1,
          run: {
            shortName: SHORT_NAME,
            title: "Garden Beds",
            branch: "ai/garden-beds",
            requiredCommands: [],
          },
          phases: [
            {
              id: "phase-01",
              title: "Garden beds",
              model: "claude-opus-5-5",
              effort: "low" as const,
              planMarkdownAnchor: "#phase-01-garden-beds",
              plannedFilesToCreate: [],
              plannedFilesToEdit: [],
              optionalFilesToEdit: [],
              commit: { subject: "ai(phase-01): garden beds", body: "Plants the beds." },
            },
          ],
        },
        "full",
      ),
    ).plan;
    const config = makeConfig();

    const git = makeFakeGit();
    git.impl.setRepoIsClean(true);
    git.impl.addExistingRemote("origin");
    git.impl.enqueueWorktreeIsClean(worktreeOf(), false);
    const github = makeFakeGitHub();
    github.impl.setCreatedPrUrl("https://github.com/example/garden/pull/42");
    const shell = makeFakeShell();
    shell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    shell.impl.setResponse(GATE, { exitCode: 0, stdout: "ok", stderr: "" });
    shell.impl.setResponse("git rev-parse HEAD", {
      exitCode: 0,
      stdout: "deadbeef12345678\n",
      stderr: "",
    });
    shell.impl.setResponse("git diff HEAD^ HEAD", { exitCode: 0, stdout: "", stderr: "" });

    let runPath = "";
    const backend = makeFakeBackend();
    backend.impl.setOnRunAgent(() => {
      for (const [name, text] of Object.entries(seed)) writeFileSync(join(runPath, name), text);
    });
    backend.impl.addRunResponse({
      sessionId: SESSION_ID,
      outputPath: "",
      finalText: "",
    });
    backend.impl.addResumeResponse({
      sessionId: SESSION_ID,
      outputPath: "",
      finalText: "",
    });

    // Every atomic write of the run, in order, with its content.
    const writes: { readonly path: string; readonly content: string }[] = [];
    const recordingFileSystem = Layer.effect(
      FileSystem,
      Effect.map(FileSystem, (fs) => ({
        ...fs,
        writeAtomic: (path: string, content: string) => {
          writes.push({ path, content });
          return fs.writeAtomic(path, content);
        },
      })),
    ).pipe(Layer.provide(NodeFileSystemLayer));
    const layers = Layer.mergeAll(
      git.layer,
      shell.layer,
      backend.layer,
      recordingFileSystem,
      NoopSystemTelemetryLayer,
      github.layer,
    );

    const created = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );
    runPath = created.runPath;
    const lines: { readonly stream: "log" | "warn" | "error"; readonly text: string }[] = [];
    const output: OutputPort = {
      log: (text) => lines.push({ stream: "log", text }),
      warn: (text) => lines.push({ stream: "warn", text }),
      error: (text) => lines.push({ stream: "error", text }),
    };
    const outcome = await Effect.runPromise(
      Effect.result(
        executePlan({
          phaxVersion: "0.0.0-test",
          output,
          cleared: await clearedPlan({ plan, config, gateProfileId: "full" }),
          shortName,
          branch: plan.run.branch,
          namespace: NAMESPACE,
          config,
          home: testHome(config.stateRoot),
          runPath,
          runId: created.runId,
        }).pipe(Effect.provide(layers)),
      ),
    );
    const runStatus: unknown = JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8"));
    return {
      outcome,
      runPath,
      writes,
      warnings: lines.filter((line) => line.stream === "warn").map((line) => line.text),
      runState:
        typeof runStatus === "object" && runStatus !== null && "state" in runStatus
          ? runStatus.state
          : undefined,
      pushes: git.impl.calls.filter((call) => call.method === "pushBranch"),
      pullRequests: github.impl.calls.filter(
        (call) => call.method === "createPullRequest" || call.method === "commentOnPullRequest",
      ),
    };
  }

  it("auto-publish over a newer publication.json warns with the bridge's message, pushes nothing, opens or updates no pull request, leaves publication.json and final-report.md byte for byte, and ends review_open", async () => {
    const newer = newerDocument("publication");
    const r = await completeRun({ "publication.json": newer });

    expect(r.pushes).toEqual([]);
    expect(r.pullRequests).toEqual([]);
    const publicationPath = join(r.runPath, "publication.json");
    const reportPath = join(r.runPath, "final-report.md");
    expect(bytesOf(publicationPath)).toBe(newer);
    expect(r.writes.filter((w) => w.path === publicationPath)).toEqual([]);
    // The review handoff wrote final-report.md; the refused publication did not touch it after.
    const reportWrites = r.writes.filter((w) => w.path === reportPath);
    expect(reportWrites).toHaveLength(1);
    expect(bytesOf(reportPath)).toBe(reportWrites[0]?.content);
    const warning = r.warnings.find((text) => text.includes("publication.json"));
    expect(warning).toMatch(/^\[phax\] Warning: /);
    expect(warning).toContain(`${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE})`);
    expect(warning).toContain("upgrade phax");
    expect(Result.isSuccess(r.outcome)).toBe(true);
    expect(r.runState).toBe("review_open");
  });

  it("the review handoff over a newer global-file-reconciliation.json warns with the bridge's message, writes none of the handoff files, publishes nothing, and ends review_open", async () => {
    const seed = {
      "global-file-reconciliation.json": newerDocument("global-file-reconciliation"),
      "global-file-reconciliation.md": "# Global file reconciliation\n\nWritten by a newer phax.\n",
      "review-handoff.md": "# Run Review Handoff\n\nWritten by a newer phax.\n",
      "final-report.md": "# Final report\n\nWritten by a newer phax.\n",
    };
    const r = await completeRun(seed);

    const handoffFiles = Object.keys(seed).map((name) => join(r.runPath, name));
    expect(
      Object.fromEntries(Object.keys(seed).map((name) => [name, bytesOf(join(r.runPath, name))])),
    ).toEqual(seed);
    expect(r.writes.filter((w) => handoffFiles.includes(w.path))).toEqual([]);
    expect(r.pushes).toEqual([]);
    expect(r.pullRequests).toEqual([]);
    expect(existsSync(join(r.runPath, "publication.json"))).toBe(false);
    const warning = r.warnings.find((text) => text.includes("global-file-reconciliation.json"));
    expect(warning).toMatch(/^\[phax\] Warning: /);
    expect(warning).toContain(`${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE})`);
    expect(warning).toContain("upgrade phax");
    expect(Result.isSuccess(r.outcome)).toBe(true);
    expect(r.runState).toBe("review_open");
  });
});

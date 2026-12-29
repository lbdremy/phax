// Acceptance criteria carry a `then` key (given/when/then) — data, never awaited.
/* eslint-disable unicorn/no-thenable */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeSessionId } from "../../src/domain/branded.js";
import {
  makeArtifactNewPlanCommand,
  makeArtifactNewSpecCommand,
} from "../../src/cli/definitions/artifactNew.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { inArtifactNew, runnerCall, type RunnerCallOptions } from "../helpers/runnerCall.js";
import { privateModeOffenders, underUmask022 } from "../helpers/privateModes.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { initTestRepo } from "../helpers/testRepo.js";

// The helper moves homedir() for the modules that compute ~/.phax paths at
// import; the HOME stub in beforeEach alone came after those were computed.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

// End-to-end through the command runner over a memory Io: real temp git and filesystem, a fake
// backend swapped in through the definition factory's deps — the only layer left unreal is the
// provider session itself. The runner reads --brief: the memory Io holds the brief file and the
// pipe.

const BRIEF = "Prune archived runs.\nFree their slugs.\n";

/** A bundled skill's SKILL.md, as the command reads it. */
function bundledSkill(name: string): string {
  return readFileSync(
    resolve(import.meta.dirname, "../../.claude/skills", name, "SKILL.md"),
    "utf8",
  );
}
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");
const SESSION_ID = "sess-authoring" as ClaudeSessionId;

/** `phax artifact new <kind> …argv`, the brief file as the repo holds it. */
async function artifactNew(
  kind: "spec" | "plan",
  argv: ReadonlyArray<string>,
  backendLayer: ReturnType<typeof makeFakeBackend>["layer"],
  options: RunnerCallOptions = {},
) {
  const command =
    kind === "spec"
      ? makeArtifactNewSpecCommand({ backendLayer })
      : makeArtifactNewPlanCommand({ backendLayer });
  const called = await runnerCall([inArtifactNew(command)], ["artifact", "new", kind, ...argv], {
    files: { "brief.md": BRIEF },
    ...options,
  });
  return {
    code: called.code,
    lines: called.outLines,
    errors: called.errLines,
  };
}

const SPEC_DOCUMENT = {
  $schema: currentSchemaUrl("spec-document"),
  kind: "spec",
  title: "Plan Prune",
  ground: [{ path: "docs/ideas/plan-prune.md", note: "the idea this spec makes precise" }],
  context: "A slug is held forever by its archived run.",
  problem: "The `-2` habit is the visible symptom.",
  productGoal: {
    statement: "Free a slug once its run is archived.",
    guidingRule: "A slug is held only by a live run.",
  },
  terminology: [{ term: "live run", definition: "a run that is not archived" }],
  requirements: [
    {
      id: "5.1",
      title: "Prune eligibility",
      pattern: "event",
      statement: "WHEN a run is archived THE system SHALL make it eligible to prune.",
    },
  ],
  surface: [
    {
      surface: "cli: `phax prune <run>`",
      summary: "An operator can free the slug of an archived run.",
      binding: "normative",
      before: null,
      after: "phax prune usage-cli\n  pruned usage-cli\n  $? = 0",
    },
  ],
  nonGoals: ["pruning a run that is not archived"],
  acceptanceCriteria: [
    {
      id: "AC-1",
      name: "Prune frees the slug",
      given: "an archived run usage-cli",
      when: "`phax prune usage-cli` runs",
      then: "the slug is free",
      refs: ["5.1"],
    },
  ],
  openQuestions: [
    {
      id: "Q1",
      question: "Is pruning manual or automatic past `keep`?",
      options: [
        { id: "manual", label: "an explicit `phax prune`", abandons: "self-shrinking" },
        { id: "auto", label: "prune at archive time", abandons: "later inspection" },
      ],
      recommendation: "manual",
      rationale: "records already keep the trajectory",
    },
  ],
  arbitratedQuestions: [],
  planningNote: { settled: ["manual prune"], open: [], constraints: ["no new state"] },
  docsPage: { kind: "none", why: "the CLI reference covers it" },
};

let repoDir: string;
let home: ReturnType<typeof isolatePhaxHome>;
let originalCwd: string;

function git(...args: string[]): string {
  return boundedOutput("git", args, { cwd: repoDir, boundMs: GIT_BOUND_MS });
}

beforeEach(() => {
  originalCwd = process.cwd();
  repoDir = realpathSync(mkdtempSync(join(tmpdir(), "phax-headless-cmd-")));
  initTestRepo(repoDir, { identity: { name: "Test", email: "test@example.com" } });

  writeFileSync(
    join(repoDir, "phax.json"),
    JSON.stringify({
      $schema: currentSchemaUrl("phax-config"),
      name: "test",
      beforeGate: [],
      gateProfiles: {
        fast: {
          protectedPaths: [],
          beforeGate: [],
          steps: [{ command: "true", surface: "local", firing: "every-phase" }],
        },
      },
    }),
  );
  writeFileSync(join(repoDir, "brief.md"), BRIEF);

  home = isolatePhaxHome();

  process.chdir(repoDir);
});

afterEach(() => {
  process.chdir(originalCwd);
  removeTempDir(repoDir);
  home.restore();
});

function headCommitPaths(): string[] {
  return git("diff-tree", "--no-commit-id", "--name-only", "-r", "--root", "HEAD")
    .trim()
    .split("\n")
    .filter((p) => p.length > 0)
    .toSorted();
}

describe("artifact new spec --headless (command)", () => {
  it("a brief file: writes the spec and sidecar, commits exactly those two paths, exits 0", async () => {
    const backend = makeFakeBackend();
    backend.impl.addRunResponse({
      sessionId: SESSION_ID,
      outputPath: "output.jsonl",
      finalText: JSON.stringify(SPEC_DOCUMENT),
    });

    const { code, lines, errors } = await artifactNew(
      "spec",
      ["plan-prune", "--headless", "--brief", "brief.md"],
      backend.layer,
    );

    expect(errors).toEqual([]);
    expect(code).toBe(0);
    expect(lines.some((l) => l.startsWith("authoring spec plan-prune —"))).toBe(true);
    expect(lines.some((l) => l.includes("(Draft, headless)"))).toBe(true);
    expect(lines.some((l) => l.startsWith("sidecar "))).toBe(true);
    expect(lines.some((l) => l.startsWith("commit "))).toBe(true);
    // No `records` block in phax.json: records are off.
    // The steps follow as an indented list.
    expect(lines.filter((l) => !l.startsWith("  ")).at(-1)).toBe("record off");

    const specFiles = headCommitPaths().filter((p) => p.startsWith("docs/specs/"));
    expect(specFiles).toHaveLength(2);
    const [md] = specFiles.filter((p) => p.endsWith(".md"));
    const [json] = specFiles.filter((p) => p.endsWith(".json"));
    expect(md).toBeDefined();
    expect(json).toBeDefined();
    if (md === undefined || json === undefined) return;

    const mdContent = readFileSync(join(repoDir, md), "utf8");
    expect(mdContent).toContain("status: Draft");
    expect(mdContent).toContain("# Plan Prune");

    // The sidecar is the answer itself, $schema first.
    const sidecarContent = JSON.parse(readFileSync(join(repoDir, json), "utf8"));
    expect(sidecarContent).toEqual(SPEC_DOCUMENT);
    expect(Object.keys(sidecarContent)[0]).toBe("$schema");

    expect(backend.impl.runCalls).toHaveLength(1);
  });

  it("--brief -: reads the brief from the piped stdin, same result", async () => {
    const backend = makeFakeBackend();
    backend.impl.addRunResponse({
      sessionId: "sess-authoring" as ClaudeSessionId,
      outputPath: "output.jsonl",
      finalText: JSON.stringify(SPEC_DOCUMENT),
    });

    const { code, errors } = await artifactNew(
      "spec",
      ["plan-prune-stdin", "--headless", "--brief", "-"],
      backend.layer,
      { stdin: BRIEF },
    );

    expect(errors).toEqual([]);
    expect(code).toBe(0);
    const specFiles = headCommitPaths().filter((p) => p.startsWith("docs/specs/"));
    expect(specFiles).toHaveLength(2);
    expect(backend.impl.runCalls[0]?.prompt).toContain("Prune archived runs.");
  });

  it("records on: writes the authoring record after the artifact commit and prints its key", async () => {
    writeFileSync(
      join(repoDir, "phax.json"),
      JSON.stringify({
        $schema: currentSchemaUrl("phax-config"),
        name: "test",
        beforeGate: [],
        gateProfiles: {
          fast: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "true", surface: "local", firing: "every-phase" }],
          },
        },
        // Transcript off: a skeleton record is safe in-repo whatever the
        // visibility, so the destination policy never asks `gh`.
        records: { transcript: false, destination: { kind: "in-repo" }, autoPush: false },
      }),
    );
    const backend = makeFakeBackend();
    backend.impl.addRunResponse({
      sessionId: "sess-authoring" as ClaudeSessionId,
      outputPath: "output.jsonl",
      finalText: JSON.stringify(SPEC_DOCUMENT),
    });

    const { code, lines, errors } = await artifactNew(
      "spec",
      ["plan-prune", "--headless", "--brief", "brief.md"],
      backend.layer,
    );

    expect(errors).toEqual([]);
    expect(code).toBe(0);
    const recordLine = lines.filter((l) => !l.startsWith("  ")).at(-1) ?? "";
    expect(recordLine).toMatch(/^record authoring\/\d{10}-plan-prune$/);
    const key = recordLine.slice("record ".length);

    const recordFiles = git("ls-tree", "-r", "--name-only", "phax/records/v1").trim().split("\n");
    expect(recordFiles).toEqual([
      `${key}/brief.md`,
      `${key}/document.json`,
      `${key}/prompt.md`,
      `${key}/record.json`,
    ]);

    const manifest = JSON.parse(git("show", `phax/records/v1:${key}/record.json`));
    const artifactCommit = git("rev-parse", "HEAD").trim();
    expect(manifest).toMatchObject({
      kind: "authoring",
      outcome: "committed",
      artifactKind: "spec",
      sourceSha: artifactCommit,
      shape: "skeleton",
    });
    // The record names the doctrine the session followed: the default spec doctrine skill, with
    // the sha256 of its SKILL.md, which the prompt the session was sent holds verbatim.
    const doctrine = bundledSkill("phax-spec-doctrine");
    expect(manifest.doctrine).toEqual([
      { kind: "default", name: "phax-spec-doctrine", sha256: sha256(doctrine) },
    ]);
    expect(git("show", `phax/records/v1:${key}/prompt.md`)).toContain(doctrine);
    // The artifact commit's Authoring-Id trailer names the record's key.
    const body = git("log", "-1", "--format=%B", "HEAD");
    expect(body).toContain(`Authoring-Id: ${key.slice("authoring/".length)}`);
  });

  it("ac-modes: writes its state-root folders 0700 and files 0600 under umask 022", async () => {
    // A state root that does not exist yet, so that the command creates it.
    const stateParent = realpathSync(mkdtempSync(join(tmpdir(), "phax-new-modes-")));
    const stateRoot = join(stateParent, "state");
    try {
      writeFileSync(
        join(repoDir, "phax.json"),
        JSON.stringify({
          $schema: currentSchemaUrl("phax-config"),
          name: "test",
          beforeGate: [],
          gateProfiles: {
            fast: {
              protectedPaths: [],
              beforeGate: [],
              steps: [{ command: "true", surface: "local", firing: "every-phase" }],
            },
          },
          state: { root: stateRoot },
        }),
      );
      const backend = makeFakeBackend();
      backend.impl.addRunResponse({
        sessionId: SESSION_ID,
        outputPath: "output.jsonl",
        finalText: JSON.stringify(SPEC_DOCUMENT),
      });

      const { code, errors } = await underUmask022(() =>
        artifactNew("spec", ["plan-prune", "--headless", "--brief", "brief.md"], backend.layer),
      );

      expect(errors).toEqual([]);
      expect(code).toBe(0);
      expect(existsSync(join(stateRoot, "authoring"))).toBe(true);
      expect(privateModeOffenders(stateRoot)).toEqual([]);
    } finally {
      removeTempDir(stateParent);
    }
  });

  it("--headless without --brief: refuses before spawning, exits 12", async () => {
    const backend = makeFakeBackend();

    const { code, errors } = await artifactNew("spec", ["plan-prune", "--headless"], backend.layer);

    expect(code).toBe(12);
    expect(errors.join("\n")).toContain("--brief");
    expect(backend.impl.runCalls).toHaveLength(0);
  });
});

describe("artifact new --doctrine without --headless (command)", () => {
  it.each(["spec", "plan"] as const)(
    "%s: refuses with exit 12 and writes no skeleton",
    async (kind) => {
      const backend = makeFakeBackend();

      const { code, errors } = await artifactNew(
        kind,
        ["plan-prune", "--doctrine", "notes/doctrine.md"],
        backend.layer,
      );

      expect(code).toBe(12);
      expect(errors.join("\n")).toContain("--doctrine needs --headless");
      expect(backend.impl.runCalls).toHaveLength(0);
      expect(existsSync(join(repoDir, kind === "spec" ? "docs/specs" : "docs/plans"))).toBe(false);
    },
  );
});

describe("artifact new plan --headless (command)", () => {
  const SPEC_PATH = "docs/specs/2609091412-plan-prune.md";

  beforeEach(() => {
    mkdirSync(join(repoDir, "docs/specs"), { recursive: true });
    writeFileSync(
      join(repoDir, SPEC_PATH),
      "---\nstatus: Draft\ndate: 2026-09-09\naudience: implementation planning with Claude Code\nscope: functional behavior and consumption surface\n---\n# Plan prune\n",
    );
  });

  it.each([
    { label: "--spec without --last or --not-last", spec: SPEC_PATH, last: false, notLast: false },
    { label: "--spec with both flags", spec: SPEC_PATH, last: true, notLast: true },
    { label: "--last without --spec", spec: undefined, last: true, notLast: false },
    { label: "--not-last without --spec", spec: undefined, last: false, notLast: true },
  ])("$label: refuses before the session, exits 12, writes nothing", async (c) => {
    const backend = makeFakeBackend();

    const { code, errors } = await artifactNew(
      "plan",
      [
        "plan-prune",
        ...(c.spec === undefined ? [] : ["--spec", c.spec]),
        ...(c.last ? ["--last"] : []),
        ...(c.notLast ? ["--not-last"] : []),
        "--headless",
        "--brief",
        "brief.md",
      ],
      backend.layer,
    );

    expect(code).toBe(12);
    expect(errors.join("\n")).toMatch(/--last|--not-last/);
    expect(backend.impl.runCalls).toHaveLength(0);
    expect(existsSync(join(repoDir, "docs/plans"))).toBe(false);
  });

  it("records a prompt.md listing every profile phax.json defines, with its steps", async () => {
    const step = (command: string) => ({ command, surface: "local", firing: "every-phase" });
    writeFileSync(
      join(repoDir, "phax.json"),
      JSON.stringify({
        $schema: currentSchemaUrl("phax-config"),
        name: "test",
        beforeGate: [],
        gateProfiles: {
          standard: { protectedPaths: [], beforeGate: [], steps: [step("pnpm typecheck")] },
          light: { protectedPaths: [], beforeGate: [], steps: [step("pnpm lint")] },
        },
        records: { transcript: false, destination: { kind: "in-repo" }, autoPush: false },
      }),
    );
    // A refused answer, twice: a failed session records its prompt too.
    const backend = makeFakeBackend();
    for (const outputPath of ["output.jsonl", "retry-output.jsonl"]) {
      backend.impl.addRunResponse({
        sessionId: SESSION_ID,
        outputPath,
        finalText: "{}",
      });
    }

    const { code } = await artifactNew(
      "plan",
      ["plan-prune", "--headless", "--brief", "brief.md"],
      backend.layer,
    );

    expect(code).toBe(5);
    const promptPath = git("ls-tree", "-r", "--name-only", "phax/records/v1")
      .split("\n")
      .find((p) => p.endsWith("/prompt.md"));
    // A failed session records the doctrine it followed too: the default planning doctrine.
    const recordPath = git("ls-tree", "-r", "--name-only", "phax/records/v1")
      .split("\n")
      .find((p) => p.endsWith("/record.json"));
    expect(JSON.parse(git("show", `phax/records/v1:${recordPath}`))).toMatchObject({
      outcome: "failed",
      doctrine: [
        {
          kind: "default",
          name: "phax-planning-doctrine",
          sha256: sha256(bundledSkill("phax-planning-doctrine")),
        },
      ],
    });
    expect(git("show", `phax/records/v1:${promptPath}`)).toContain(
      "## Gate profiles defined in phax.json\n\nDeclare exactly one of them as `run.gateProfile`; phax renders it as the plan's `## Gate profile` section.\n\nstandard\n  every-phase  pnpm typecheck\nlight\n  every-phase  pnpm lint\n",
    );
  });
});

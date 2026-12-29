// Acceptance criteria carry a `then` key (given/when/then) — data, never awaited.
/* eslint-disable unicorn/no-thenable */
import { Effect, Result, Layer } from "effect";
import { describe, expect, it } from "vitest";
import {
  authorArtifact,
  recordPushWarning,
  type AuthorArtifactInput,
} from "../../src/app/authorArtifact.js";
import { cacheEntryPath } from "../../src/app/planCacheStore.js";
import { exitCodeForAuthoringError, exitCodeForError } from "../../src/cli/commands/runLayers.js";
import type { ClaudeSessionId } from "../../src/domain/branded.js";
import {
  ArtifactCommitFailedError,
  ArtifactCreationError,
  AuthoringDocumentError,
  FailureWithFollowUpsError,
  RateLimitError,
} from "../../src/domain/errors.js";
import { EXTRACTOR_VERSION, planCacheKey } from "../../src/domain/planCache/key.js";
import { CODE_REVIEW_AGENT_COMMANDS } from "../../src/domain/security/agentCommands.js";
import type { RoutingResolution } from "../../src/domain/routing/types.js";
import { validateArtifact } from "../../src/domain/artifact/document.js";
import { splitFrontmatter } from "../../src/domain/artifact/frontmatter.js";
import { renderPlanBody } from "../../src/domain/authoring/renderPlan.js";
import { renderSpecBody } from "../../src/domain/authoring/renderSpec.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import type { ResolvedRecordsConfig } from "../../src/schemas/recordsConfig.js";
import { decodeExtractedPlanCacheEntry } from "../../src/schemas/extractedPlanCacheEntry.js";
import { answerJsonSchema } from "../../src/schemas/answerSchemas.js";
import {
  decodeAuthoredPlanDocument,
  decodePlanDocumentFile,
  projectExtractedPlan,
} from "../../src/schemas/planDocument.js";
import { currentSchemaUrl, withSchemaUrl } from "../../src/schemas/persisted.js";
import type { FormatId } from "../../src/schemas/schemaUrl.js";
import {
  decodeAuthoredSpecDocument,
  decodeSpecDocumentFile,
} from "../../src/schemas/specDocument.js";
import type { ResolvedSecurityConfig } from "../../src/schemas/securityConfig.js";
import { sentInstructions } from "../helpers/doctrineRecord.js";

const NOW = "2026-09-23T08:35:12.000Z";
const STATE_ROOT = "/state";
const REPO_ROOT = "/repo";
const SPEC_PATH = "docs/specs/2609230835-plan-prune.md";
const SPEC_SIDECAR = "docs/specs/2609230835-plan-prune.json";
const PLAN_PATH = "docs/plans/2609230835-plan-prune-plan.md";
const PLAN_SIDECAR = "docs/plans/2609230835-plan-prune-plan.json";
const SOURCE_SPEC = "docs/specs/2609091412-plan-prune.md";
const SESSION_FOLDER = "/state/authoring/2609230835-plan-prune";

const APPROVED_SPEC = `---
status: Approved
date: 2026-09-09
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-09-09
  baseline: abc1234
---
# Plan prune
`;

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

const PLAN_DOCUMENT = {
  $schema: currentSchemaUrl("plan-document"),
  kind: "plan",
  sourceSpec: SOURCE_SPEC,
  completesSpec: true,
  run: {
    shortName: "plan-prune",
    title: "Plan prune",
    requiredCommands: [],
    gateProfile: "standard",
  },
  preamble: {
    summary: "One phase: the prune command.",
    requiredCommandsNote: "No extra commands.",
    technicalArbitrations: [],
    openQuestions: [],
    arbitratedQuestions: [],
  },
  phases: [
    {
      id: "phase-01",
      title: "Prune command",
      assignmentReason: null,
      model: "claude-sonnet-5",
      effort: "high",
      planMarkdownAnchor: "#phase-01-prune-command",
      plannedFilesToCreate: ["src/app/prune.ts"],
      plannedFilesToEdit: ["src/cli/main.ts"],
      optionalFilesToEdit: [],
      mode: "headless",
      acceptance: null,
      commit: { subject: "feat(cli): phax prune", body: "Add `phax prune`." },
      objective: "Free a slug once its run is archived.",
      detailedInstructions: ["Add the use case."],
      boundaryContracts: null,
      testStrategy: [
        {
          guarantee: "Pruning an archived run frees its slug",
          size: "medium",
          technique: "example",
          oracle: "the registry after pruning",
          loop: "in-phase",
          criterion: null,
        },
      ],
      implementationOrder: ["Use case", "CLI"],
      excludedScope: [],
      verification: "The `standard` gate profile.",
      expectedHandoff: "The command's exit codes.",
    },
  ],
};

const fakeResolution: RoutingResolution = {
  requested: { model: "claude-opus-5-5", family: "claude-opus", effort: "high" },
  selected: {
    provider: "claude-code",
    family: "claude-opus",
    concreteModel: "claude-opus-5-5",
    thinking: "high",
  },
  relationship: "exact",
  route: { kind: "direct" },
  reason: "exact match",
};

const fakeSecurity: ResolvedSecurityConfig = {
  profile: "secure",
  filesystem: { allowRead: [], allowWrite: [] },
  network: { profile: "provider-only" },
  mcp: { mode: "disabled", allow: [] },
  agentCommands: [],
};

const NO_FLAGS = { last: false, notLast: false } as const;
const LAST = { last: true, notLast: false } as const;
const NOT_LAST = { last: false, notLast: true } as const;

function input(overrides: Partial<AuthorArtifactInput> = {}): AuthorArtifactInput {
  return {
    kind: "spec",
    slug: "plan-prune",
    brief: { text: "Prune archived runs.\nFree their slugs.\n", path: "brief.md" },
    sourceSpec: null,
    completion: NO_FLAGS,
    model: "claude-opus-5-5",
    effort: "high",
    resolution: fakeResolution,
    instructions: sentInstructions("# phax-spec skill\n\nWrite specs.\n"),
    doctrinePath: null,
    security: fakeSecurity,
    repoRoot: REPO_ROOT,
    stateRoot: STATE_ROOT,
    extractPlanModel: "claude-sonnet-5",
    extractPlanEffort: "medium",
    nowIso: NOW,
    records: RECORDS_OFF,
    publishRemote: "origin",
    architectureProvider: false,
    assignmentBounds: false,
    gateProfiles: [],
    acceptanceProvider: false,
    output: { warn: () => {} },
    ...overrides,
  };
}

const RECORDS_OFF: ResolvedRecordsConfig = {
  enabled: false,
  transcript: false,
  destination: { kind: "in-repo" },
  autoPush: false,
};

const RECORDS_IN_REPO: ResolvedRecordsConfig = {
  enabled: true,
  transcript: true,
  destination: { kind: "in-repo" },
  autoPush: false,
};

// The session answers `finalText`, and gives the same answer again if a
// refused document resumes it (tests/integration/authorArtifactRetry.test.ts
// covers a retry that answers differently).
/** The refusal of the final message "not json", which several failure tests return. */
const NOT_JSON_REFUSAL =
  "the session's final message is not JSON (Unexpected token 'o' at position 1): not json";

function setup(finalText?: string) {
  const fs = makeFakeFileSystem();
  const git = makeFakeGit();
  const backend = makeFakeBackend();
  const github = makeFakeGitHub();
  if (finalText !== undefined) {
    backend.impl.addRunResponse({
      sessionId: "sess-authoring" as ClaudeSessionId,
      outputPath: `${SESSION_FOLDER}/output.jsonl`,
      finalText,
    });
    backend.impl.addResumeResponse({
      sessionId: "sess-authoring" as ClaudeSessionId,
      outputPath: `${SESSION_FOLDER}/retry-output.jsonl`,
      finalText,
    });
  }
  git.impl.setHeadCommit("a1b2c3d4".repeat(5));
  const layer = Layer.mergeAll(fs.layer, git.layer, backend.layer, github.layer);
  const run = (i: AuthorArtifactInput) =>
    Effect.runPromise(Effect.result(authorArtifact(i).pipe(Effect.provide(layer))));
  return { fs: fs.impl, git: git.impl, backend: backend.impl, run };
}

/** An authored document as phax persists it: the answer itself, `$schema` first at the current stamp. */
function stamped(id: FormatId, doc: { readonly $schema: string }): object {
  const { $schema: _schema, ...rest } = doc;
  return withSchemaUrl(id, rest);
}

function repoFiles(fs: { files: Map<string, string> }): string[] {
  return [...fs.files.keys()].filter((path) => path.startsWith("docs/")).toSorted();
}

describe("authorArtifact — spec", () => {
  it("writes the rendered spec and its sidecar, then commits exactly the two paths", async () => {
    const { fs, git, backend, run } = setup(JSON.stringify(SPEC_DOCUMENT));

    const result = await run(input());

    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isFailure(result)) return;
    expect(result.success).toEqual({
      path: SPEC_PATH,
      openQuestions: ["Q1"],
      sidecarPath: SPEC_SIDECAR,
      commit: { hash: "a1b2c3d4".repeat(5), subject: "docs(specs): draft plan-prune" },
      authoringId: "2609230835-plan-prune",
      sessionFolder: SESSION_FOLDER,
      record: { kind: "records-off" },
      recordPush: { kind: "no-record" },
    });

    const doc = decodeAuthoredSpecDocument(SPEC_DOCUMENT);
    if (Result.isFailure(doc)) throw new Error("fixture does not decode");
    const md = fs.getFile(SPEC_PATH) ?? "";
    expect(md).toContain("status: Draft");
    expect(md).toContain("date: 2026-09-23");
    expect(splitFrontmatter(md)?.body).toBe(renderSpecBody(doc.success));

    // The sidecar and the session's document.json: $schema first, no version.
    const sidecar = fs.getFile(SPEC_SIDECAR) ?? "";
    const written: Record<string, unknown> = JSON.parse(sidecar);
    expect(Object.keys(written)[0]).toBe("$schema");
    expect(written).toEqual(stamped("spec-document", SPEC_DOCUMENT));
    expect(written).not.toHaveProperty("version");
    expect(fs.getFile(`${SESSION_FOLDER}/document.json`)).toBe(sidecar);
    // At the current shape: every question open, none arbitrated.
    expect(written["$schema"]).toBe(currentSchemaUrl("spec-document"));
    expect(written["arbitratedQuestions"]).toEqual([]);
    expect(Result.isSuccess(decodeSpecDocumentFile(written))).toBe(true);

    const commits = git.calls.filter((call) => call.method === "commitPaths");
    expect(commits).toHaveLength(1);
    const [commit] = commits;
    if (commit?.method !== "commitPaths") throw new Error("no commit");
    expect(commit.paths).toEqual([SPEC_PATH, SPEC_SIDECAR]);
    expect(commit.subject).toBe("docs(specs): draft plan-prune");
    expect(commit.body).toMatch(/\n\nArtifact: docs\/specs\/2609230835-plan-prune\.md\n/);
    expect(commit.body).toMatch(/\nAuthoring-Id: 2609230835-plan-prune$/);

    // No cache seed for a spec.
    expect([...fs.files.keys()].some((path) => path.includes("/cache/plans/"))).toBe(false);

    // One session, read-only review posture rooted at the repository.
    expect(backend.runCalls).toHaveLength(1);
    const options = backend.runCalls[0]?.options;
    expect(options?.cwd).toBe(REPO_ROOT);
    expect(options?.model).toBe("claude-opus-5-5");
    expect(options?.effort).toBe("high");
    expect(options?.security.filesystem.allowWrite).toEqual([`${REPO_ROOT}/.phax-context`]);
    expect(options?.outputJsonlPath).toBe(`${SESSION_FOLDER}/output.jsonl`);
    expect(options?.phaseFolderPath).toBe(SESSION_FOLDER);
  });

  it("records the brief and the prompt in the session folder", async () => {
    const { fs, backend, run } = setup(JSON.stringify(SPEC_DOCUMENT));

    await run(input());

    expect(fs.getFile(`${SESSION_FOLDER}/brief.md`)).toBe(
      "Prune archived runs.\nFree their slugs.\n",
    );
    const prompt = fs.getFile(`${SESSION_FOLDER}/prompt.md`);
    expect(prompt).toBe(backend.runCalls[0]?.prompt);
    expect(prompt).toContain("# phax-spec skill");
    expect(prompt).toContain("Free their slugs.");
    // The authoring answer is the published spec-document schema, its $schema a const.
    expect(prompt).toContain(JSON.stringify(answerJsonSchema("spec-document"), null, 2));
    expect(prompt).toContain(`"const": "${currentSchemaUrl("spec-document")}"`);
  });

  // ac-schema: the prompt carries the JSON Schema with the summary required right after surface.
  it("puts the surface summary in the prompt's JSON Schema, required right after surface", async () => {
    const { backend, run } = setup(JSON.stringify(SPEC_DOCUMENT));

    await run(input());

    const prompt = backend.runCalls[0]?.prompt ?? "";
    const item = (
      answerJsonSchema("spec-document") as {
        properties: { surface: { items: { required: string[]; additionalProperties: boolean } } };
      }
    ).properties.surface.items;
    expect(item.required.slice(0, 2)).toEqual(["surface", "summary"]);
    expect(item.additionalProperties).toBe(false);
    expect(prompt).toContain(JSON.stringify(answerJsonSchema("spec-document"), null, 2));
    expect(prompt).toContain("One sentence, in the consumer's words");
  });

  it("accepts a document wrapped in a json code fence", async () => {
    const { fs, run } = setup("```json\n" + JSON.stringify(SPEC_DOCUMENT) + "\n```");

    const result = await run(input());

    expect(Result.isSuccess(result)).toBe(true);
    expect(fs.getFile(SPEC_SIDECAR)).toBeDefined();
  });

  it("accepts a document preceded by a sentence of prose", async () => {
    const { fs, git, run } = setup(
      "Ground read. Writing the spec document now.\n" + JSON.stringify(SPEC_DOCUMENT),
    );

    const result = await run(input());

    expect(Result.isSuccess(result)).toBe(true);
    expect(fs.getFile(SPEC_PATH)).toBeDefined();
    expect(fs.getFile(SPEC_SIDECAR)).toBeDefined();
    const commit = git.calls.find((call) => call.method === "commitPaths");
    if (commit?.method !== "commitPaths") throw new Error("no commit");
    expect(commit.paths).toEqual([SPEC_PATH, SPEC_SIDECAR]);
  });
});

describe("authorArtifact — the session kept for decide (§5.2)", () => {
  // The artifact's stamp and the authoring id's stamp both come from
  // formatStamp(nowIso), so decide finds the folder from the file name.
  it("keeps the provider, session id and cwd in session.json after a first answer", async () => {
    const { fs, run } = setup(JSON.stringify(SPEC_DOCUMENT));

    const result = await run(input());

    expect(Result.isSuccess(result)).toBe(true);
    expect(SPEC_PATH).toContain(`/${SESSION_FOLDER.slice(SESSION_FOLDER.lastIndexOf("/") + 1)}.md`);
    expect(JSON.parse(fs.getFile(`${SESSION_FOLDER}/session.json`) ?? "null")).toEqual({
      version: 1,
      provider: "claude-code",
      sessionId: "sess-authoring",
      retrySessionId: null,
      cwd: REPO_ROOT,
    });
  });

  it("rewrites session.json with the retried session's id after a retry", async () => {
    const { fs, backend, run } = setup();
    backend.addRunResponse({
      sessionId: "sess-first" as ClaudeSessionId,
      outputPath: `${SESSION_FOLDER}/output.jsonl`,
      finalText: "not json",
    });
    backend.addResumeResponse({
      sessionId: "sess-retried" as ClaudeSessionId,
      outputPath: `${SESSION_FOLDER}/retry-output.jsonl`,
      finalText: JSON.stringify(SPEC_DOCUMENT),
    });

    const result = await run(input());

    expect(Result.isSuccess(result)).toBe(true);
    expect(JSON.parse(fs.getFile(`${SESSION_FOLDER}/session.json`) ?? "null")).toEqual({
      version: 1,
      provider: "claude-code",
      sessionId: "sess-first",
      retrySessionId: "sess-retried",
      cwd: REPO_ROOT,
    });
  });

  it("keeps session.json even when the session's document is refused twice", async () => {
    const { fs, run } = setup("not json");

    const result = await run(input());

    expect(Result.isFailure(result)).toBe(true);
    expect(JSON.parse(fs.getFile(`${SESSION_FOLDER}/session.json`) ?? "null")).toMatchObject({
      sessionId: "sess-authoring",
      retrySessionId: "sess-authoring",
    });
  });
});

describe("authorArtifact — plan", () => {
  it("seeds the extraction cache with the projection, keyed on the written file", async () => {
    const { fs, git, run } = setup(JSON.stringify(PLAN_DOCUMENT));
    fs.setFile(SOURCE_SPEC, APPROVED_SPEC);

    const result = await run(input({ kind: "plan", sourceSpec: SOURCE_SPEC, completion: LAST }));

    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isFailure(result)) return;
    expect(result.success.path).toBe(PLAN_PATH);
    expect(result.success.sidecarPath).toBe(PLAN_SIDECAR);
    expect(result.success.commit.subject).toBe("docs(plans): draft plan-prune");

    const doc = decodeAuthoredPlanDocument(PLAN_DOCUMENT);
    if (Result.isFailure(doc)) throw new Error("fixture does not decode");
    const md = fs.getFile(PLAN_PATH) ?? "";
    expect(md).toContain(`source-spec: ${SOURCE_SPEC}\ncompletes-spec: true\n`);
    expect(splitFrontmatter(md)?.body).toBe(renderPlanBody(doc.success));
    const sidecar = fs.getFile(PLAN_SIDECAR) ?? "";
    const written: Record<string, unknown> = JSON.parse(sidecar);
    expect(Object.keys(written)[0]).toBe("$schema");
    expect(written).toEqual(stamped("plan-document", PLAN_DOCUMENT));
    expect(fs.getFile(`${SESSION_FOLDER}/document.json`)).toBe(sidecar);
    // At the current shape: both preamble question arrays, empty.
    expect(written["$schema"]).toBe(currentSchemaUrl("plan-document"));
    expect(written["preamble"]).toMatchObject({ openQuestions: [], arbitratedQuestions: [] });
    expect(Result.isSuccess(decodePlanDocumentFile(written))).toBe(true);

    const key = planCacheKey(md, "claude-sonnet-5", "medium");
    const entryText = fs.getFile(cacheEntryPath(STATE_ROOT, key));
    expect(entryText).toBeDefined();
    const entry = decodeExtractedPlanCacheEntry(JSON.parse(entryText ?? ""));
    expect(Result.isSuccess(entry)).toBe(true);
    if (Result.isSuccess(entry)) {
      expect(entry.success.extracted).toEqual(projectExtractedPlan(doc.success));
      expect(entry.success.model).toBe("claude-sonnet-5");
      expect(entry.success.effort).toBe("medium");
      expect(entry.success.extractorVersion).toBe(EXTRACTOR_VERSION);
      expect(entry.success.extractedAt).toBe(NOW);
    }

    const commit = git.calls.find((call) => call.method === "commitPaths");
    if (commit?.method !== "commitPaths") throw new Error("no commit");
    expect(commit.paths).toEqual([PLAN_PATH, PLAN_SIDECAR]);
  });

  it("puts the source spec in the prompt", async () => {
    const { fs, backend, run } = setup(JSON.stringify(PLAN_DOCUMENT));
    fs.setFile(SOURCE_SPEC, APPROVED_SPEC);

    await run(input({ kind: "plan", sourceSpec: SOURCE_SPEC, completion: LAST }));

    expect(backend.runCalls[0]?.prompt).toContain("# Plan prune");
  });

  // The rendered spec shows criterion names only: the ids come from its sidecar,
  // read under the repository root as lint reads it.
  it("gives the session the source spec's criterion ids, read from its JSON sidecar", async () => {
    const { fs, backend, run } = setup(JSON.stringify(PLAN_DOCUMENT));
    fs.setFile(SOURCE_SPEC, APPROVED_SPEC);
    fs.setFile(`${REPO_ROOT}/${SOURCE_SPEC}`, APPROVED_SPEC);
    fs.setFile(
      `${REPO_ROOT}/docs/specs/2609091412-plan-prune.json`,
      JSON.stringify(stamped("spec-document", SPEC_DOCUMENT)),
    );

    await run(input({ kind: "plan", sourceSpec: SOURCE_SPEC, completion: LAST }));

    const prompt = backend.runCalls[0]?.prompt ?? "";
    expect(prompt).toContain(
      `## Source spec acceptance criteria (${SOURCE_SPEC}, ids from its JSON sidecar)\n\n- \`AC-1\` — Prune frees the slug\n`,
    );
    expect(prompt).toContain("set `criterion` to that criterion's id");
    expect(fs.getFile(`${SESSION_FOLDER}/prompt.md`)).toBe(prompt);
  });

  it("tells the session the source spec has no sidecar, so every criterion is null", async () => {
    const { fs, backend, run } = setup(JSON.stringify(PLAN_DOCUMENT));
    fs.setFile(SOURCE_SPEC, APPROVED_SPEC);
    fs.setFile(`${REPO_ROOT}/${SOURCE_SPEC}`, APPROVED_SPEC);

    await run(input({ kind: "plan", sourceSpec: SOURCE_SPEC, completion: LAST }));

    const prompt = backend.runCalls[0]?.prompt ?? "";
    expect(prompt).toContain(
      "- The source spec has no JSON sidecar, so its acceptance criteria carry no id: set every test line's `criterion` to null.",
    );
    expect(prompt).not.toContain("## Source spec acceptance criteria");
  });

  it("takes the lineage from --spec and --last, not from the session's document", async () => {
    const { fs, run } = setup(
      JSON.stringify({ ...PLAN_DOCUMENT, sourceSpec: null, completesSpec: null }),
    );
    fs.setFile(SOURCE_SPEC, APPROVED_SPEC);

    const result = await run(input({ kind: "plan", sourceSpec: SOURCE_SPEC, completion: LAST }));

    expect(Result.isSuccess(result)).toBe(true);
    const sidecar = JSON.parse(fs.getFile(PLAN_SIDECAR) ?? "");
    expect(sidecar.sourceSpec).toBe(SOURCE_SPEC);
    expect(sidecar.completesSpec).toBe(true);
  });

  it("states --last in the prompt", async () => {
    const { fs, backend, run } = setup(JSON.stringify(PLAN_DOCUMENT));
    fs.setFile(SOURCE_SPEC, APPROVED_SPEC);

    await run(input({ kind: "plan", sourceSpec: SOURCE_SPEC, completion: LAST }));

    expect(backend.runCalls[0]?.prompt).toContain("- Set `completesSpec` to `true`.");
  });

  it("--not-last wins over the session's completesSpec: true, in the frontmatter and the sidecar", async () => {
    const { fs, run } = setup(JSON.stringify(PLAN_DOCUMENT));
    fs.setFile(SOURCE_SPEC, APPROVED_SPEC);

    const result = await run(
      input({ kind: "plan", sourceSpec: SOURCE_SPEC, completion: NOT_LAST }),
    );

    expect(Result.isSuccess(result)).toBe(true);
    const md = fs.getFile(PLAN_PATH) ?? "";
    expect(md).toContain(`source-spec: ${SOURCE_SPEC}\ncompletes-spec: false\n`);
    expect(Result.isSuccess(validateArtifact(PLAN_PATH, md))).toBe(true);
    const sidecar = fs.getFile(PLAN_SIDECAR) ?? "";
    const notLast = { ...PLAN_DOCUMENT, completesSpec: false };
    expect(JSON.parse(sidecar)).toEqual(stamped("plan-document", notLast));
    expect(fs.getFile(`${SESSION_FOLDER}/document.json`)).toBe(sidecar);
  });

  it("a plan without --spec gets null for both sourceSpec and completesSpec", async () => {
    const { fs, run } = setup(
      JSON.stringify({ ...PLAN_DOCUMENT, sourceSpec: null, completesSpec: null }),
    );

    const result = await run(input({ kind: "plan", sourceSpec: null, completion: NO_FLAGS }));

    expect(Result.isSuccess(result)).toBe(true);
    const sidecar = JSON.parse(fs.getFile(PLAN_SIDECAR) ?? "");
    expect(sidecar.sourceSpec).toBeNull();
    expect(sidecar.completesSpec).toBeNull();
    expect(fs.getFile(PLAN_PATH) ?? "").not.toContain("completes-spec");
  });
});

describe("authorArtifact — the architecture provider", () => {
  const planInput = (overrides: Partial<AuthorArtifactInput> = {}) =>
    input({ kind: "plan", sourceSpec: SOURCE_SPEC, completion: LAST, ...overrides });

  it("a plan with a provider is granted phax architecture and told to run it", async () => {
    const { fs, backend, run } = setup(JSON.stringify(PLAN_DOCUMENT));
    fs.setFile(SOURCE_SPEC, APPROVED_SPEC);

    const result = await run(planInput({ architectureProvider: true }));

    expect(Result.isSuccess(result)).toBe(true);
    const options = backend.runCalls[0]?.options;
    expect(options?.agentCommands).toEqual(["phax architecture"]);
    expect(options?.security.agentCommands).toEqual([
      ...CODE_REVIEW_AGENT_COMMANDS,
      "phax architecture",
    ]);
    // Read-only, so the planner cannot rewrite the provider it is granted.
    expect(options?.readOnly).toBe(true);
    expect(backend.runCalls[0]?.prompt).toContain("An architecture provider is configured");
    expect(fs.getFile(`${SESSION_FOLDER}/prompt.md`)).toContain(
      "An architecture provider is configured",
    );
  });

  it("a plan with bounds alone is granted phax architecture, and no provider runs before the session", async () => {
    const { fs, backend, run } = setup(JSON.stringify(PLAN_DOCUMENT));
    fs.setFile(SOURCE_SPEC, APPROVED_SPEC);

    const result = await run(planInput({ architectureProvider: false, assignmentBounds: true }));

    expect(Result.isSuccess(result)).toBe(true);
    const options = backend.runCalls[0]?.options;
    expect(options?.agentCommands).toEqual(["phax architecture"]);
    expect(options?.security.agentCommands).toEqual([
      ...CODE_REVIEW_AGENT_COMMANDS,
      "phax architecture",
    ]);
    expect(options?.readOnly).toBe(true);
    expect(backend.runCalls[0]?.prompt).toContain("Assignment bounds are declared");
    expect(backend.runCalls[0]?.prompt).not.toContain("assignments[");
    // The use case gets only the boolean: it has no config to read bounds from and runs no provider.
  });

  it("a plan without a provider keeps today's options and is told not to run it", async () => {
    const { fs, backend, run } = setup(JSON.stringify(PLAN_DOCUMENT));
    fs.setFile(SOURCE_SPEC, APPROVED_SPEC);

    const result = await run(planInput({ architectureProvider: false }));

    expect(Result.isSuccess(result)).toBe(true);
    const options = backend.runCalls[0]?.options;
    expect(options).toBeDefined();
    expect(options).not.toHaveProperty("agentCommands");
    expect(options?.security.agentCommands).toEqual(CODE_REVIEW_AGENT_COMMANDS);
    expect(options?.readOnly).toBe(true);
    expect(fs.getFile(`${SESSION_FOLDER}/prompt.md`)).toContain(
      "No architecture provider is configured",
    );
  });

  it("a plan is told whether an oracles provider is configured, and is granted nothing for it", async () => {
    const configured = setup(JSON.stringify(PLAN_DOCUMENT));
    configured.fs.setFile(SOURCE_SPEC, APPROVED_SPEC);
    expect(Result.isSuccess(await configured.run(planInput({ acceptanceProvider: true })))).toBe(
      true,
    );
    expect(configured.backend.runCalls[0]?.prompt).toContain(
      "An acceptance provider is configured",
    );
    expect(configured.backend.runCalls[0]?.options).not.toHaveProperty("agentCommands");
    expect(configured.backend.runCalls[0]?.options.security.agentCommands).toEqual(
      CODE_REVIEW_AGENT_COMMANDS,
    );

    const absent = setup(JSON.stringify(PLAN_DOCUMENT));
    absent.fs.setFile(SOURCE_SPEC, APPROVED_SPEC);
    expect(Result.isSuccess(await absent.run(planInput({ acceptanceProvider: false })))).toBe(true);
    expect(absent.backend.runCalls[0]?.prompt).toContain("No acceptance provider is configured");
  });

  it("a spec session gets neither the grant nor the statement, whatever the config says", async () => {
    const { backend, run } = setup(JSON.stringify(SPEC_DOCUMENT));

    const result = await run(input({ architectureProvider: true }));

    expect(Result.isSuccess(result)).toBe(true);
    const options = backend.runCalls[0]?.options;
    expect(options).not.toHaveProperty("agentCommands");
    expect(options?.security.agentCommands).toEqual(CODE_REVIEW_AGENT_COMMANDS);
    expect(backend.runCalls[0]?.prompt).not.toContain("architecture provider");
  });
});

describe("authorArtifact — failures land nothing", () => {
  it("non-JSON final text: names 'not JSON', writes no artifact, commits nothing", async () => {
    const { fs, git, run } = setup("Here is your spec: it is great.");

    const result = await run(input());

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isSuccess(result)) return;
    expect(result.failure).toBeInstanceOf(AuthoringDocumentError);
    const refusal =
      "the session's final message is not JSON (Unexpected token 'H' at position 0): Here is your spec: it is great.";
    expect(result.failure.message).toBe(
      `spec document rejected twice — first answer: ${refusal}; retry: ${refusal}`,
    );
    expect(repoFiles(fs)).toEqual([]);
    expect(fs.getFile(`${SESSION_FOLDER}/document.json`)).toBeUndefined();
    expect(git.calls.some((call) => call.method === "commitPaths")).toBe(false);
  });

  it("schema-invalid document: the message names the first violation's path", async () => {
    const invalid = {
      ...SPEC_DOCUMENT,
      acceptanceCriteria: [{ ...SPEC_DOCUMENT.acceptanceCriteria[0], refs: ["5.9"] }],
    };
    const { fs, git, run } = setup(JSON.stringify(invalid));

    const result = await run(input());

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isSuccess(result)) return;
    expect(result.failure).toBeInstanceOf(AuthoringDocumentError);
    expect(result.failure.message).toContain("spec document rejected twice — ");
    expect(result.failure.message).toContain("acceptanceCriteria[0].refs[0]");
    expect(repoFiles(fs)).toEqual([]);
    expect(fs.getFile(`${SESSION_FOLDER}/document.json`)).toBeUndefined();
    expect(git.calls.some((call) => call.method === "commitPaths")).toBe(false);
  });

  // ac-answer-missing
  it("an answer whose second surface element has no summary is refused naming surface[1].summary, writing nothing", async () => {
    const { summary: _dropped, ...second } = {
      ...SPEC_DOCUMENT.surface[0],
      surface: "config: `phax.json` `archive.prune`",
    };
    const invalid = { ...SPEC_DOCUMENT, surface: [SPEC_DOCUMENT.surface[0], second] };
    const { fs, git, run } = setup(JSON.stringify(invalid));

    const result = await run(input());

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isSuccess(result)) return;
    expect(result.failure).toBeInstanceOf(AuthoringDocumentError);
    expect(result.failure.message).toContain("spec document rejected twice — ");
    expect(result.failure.message).toContain("surface[1].summary");
    expect(repoFiles(fs)).toEqual([]);
    expect(fs.getFile(`${SESSION_FOLDER}/document.json`)).toBeUndefined();
    expect(git.calls.some((call) => call.method === "commitPaths")).toBe(false);
  });

  it("a plan document without completesSpec, or with true beside sourceSpec: null, is refused writing nothing", async () => {
    const { completesSpec: _dropped, ...withoutCompletesSpec } = PLAN_DOCUMENT;
    const documents = [withoutCompletesSpec, { ...PLAN_DOCUMENT, sourceSpec: null }];
    for (const document of documents) {
      const { fs, git, run } = setup(JSON.stringify(document));
      fs.setFile(SOURCE_SPEC, APPROVED_SPEC);

      const result = await run(input({ kind: "plan", sourceSpec: SOURCE_SPEC, completion: LAST }));

      expect(Result.isFailure(result)).toBe(true);
      if (Result.isSuccess(result)) return;
      expect(result.failure).toBeInstanceOf(AuthoringDocumentError);
      expect(result.failure.message).toContain("plan document rejected twice — ");
      expect(result.failure.message).toContain("completesSpec");
      expect(repoFiles(fs)).toEqual([SOURCE_SPEC]);
      expect(fs.getFile(`${SESSION_FOLDER}/document.json`)).toBeUndefined();
      expect(git.calls.some((call) => call.method === "commitPaths")).toBe(false);
    }
  });

  it("a document carrying an arbitrated question, on both attempts, exits 5 writing nothing (§5.60)", async () => {
    const lifted = {
      ...SPEC_DOCUMENT.openQuestions[0],
      verdict: {
        kind: "lifted",
        chosen: "manual",
        abandoned: ["auto"],
        why: "records already keep the trajectory",
        at: "2026-09-28",
        by: { kind: "unattributed" },
      },
      history: [],
    };
    const refusal =
      "arbitratedQuestions[0]: an authoring session returns open questions only, so `arbitratedQuestions` must be `[]`";
    const cases = [
      { kind: "spec" as const, document: { ...SPEC_DOCUMENT, arbitratedQuestions: [lifted] } },
      {
        kind: "plan" as const,
        document: {
          ...PLAN_DOCUMENT,
          preamble: { ...PLAN_DOCUMENT.preamble, arbitratedQuestions: [lifted] },
        },
      },
    ];
    for (const { kind, document } of cases) {
      const { fs, git, backend, run } = setup(JSON.stringify(document));
      fs.setFile(SOURCE_SPEC, APPROVED_SPEC);

      const result = await run(
        kind === "spec"
          ? input()
          : input({ kind: "plan", sourceSpec: SOURCE_SPEC, completion: LAST }),
      );

      expect(Result.isFailure(result)).toBe(true);
      if (Result.isSuccess(result)) return;
      expect(result.failure).toBeInstanceOf(AuthoringDocumentError);
      const path = kind === "spec" ? refusal : `preamble.${refusal}`;
      expect(result.failure.message).toBe(
        `${kind} document rejected twice — first answer: ${path}; retry: ${path}`,
      );
      expect(exitCodeForAuthoringError(result.failure)).toBe(5);
      expect(backend.resumeCalls).toHaveLength(1);
      expect(repoFiles(fs)).toEqual([SOURCE_SPEC]);
      expect(fs.getFile(`${SESSION_FOLDER}/document.json`)).toBeUndefined();
      expect(git.calls.some((call) => call.method === "commitPaths")).toBe(false);
    }
  });

  // ac-other-reserved
  it("an answer listing an option other, or recommending other, exits 5 naming the question, writing nothing", async () => {
    const [first] = SPEC_DOCUMENT.openQuestions;
    if (first === undefined) throw new Error("the fixture has no open question");
    const withOtherOption = {
      ...first,
      options: [...first.options, { id: "other", label: "Something else", abandons: "the rest" }],
    };
    const cases = [
      {
        name: "an option other",
        question: withOtherOption,
        path: `openQuestions[0].options[${first.options.length}].id`,
      },
      {
        name: "a recommendation other",
        question: { ...first, recommendation: "other" },
        path: "openQuestions[0].recommendation",
      },
    ];
    for (const { name, question, path } of cases) {
      const { fs, git, backend, run } = setup(
        JSON.stringify({ ...SPEC_DOCUMENT, openQuestions: [question] }),
      );

      const result = await run(input());

      expect(Result.isFailure(result), name).toBe(true);
      if (Result.isSuccess(result)) return;
      expect(result.failure).toBeInstanceOf(AuthoringDocumentError);
      expect(result.failure.message).toContain(path);
      expect(result.failure.message).toContain(`${first.id}`);
      expect(result.failure.message).toContain(
        "`other` is reserved and implicit on every question",
      );
      expect(exitCodeForAuthoringError(result.failure)).toBe(5);
      expect(backend.resumeCalls).toHaveLength(1);
      expect(repoFiles(fs)).toEqual([]);
      expect(git.calls.some((call) => call.method === "commitPaths")).toBe(false);
    }
  });

  it("a document of the other kind is rejected", async () => {
    const { fs, run } = setup(JSON.stringify(PLAN_DOCUMENT));

    const result = await run(input());

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) expect(result.failure).toBeInstanceOf(AuthoringDocumentError);
    expect(repoFiles(fs)).toEqual([]);
  });

  it("an existing target is refused before the session is spawned", async () => {
    const { fs, backend, run } = setup(JSON.stringify(SPEC_DOCUMENT));
    fs.setFile(SPEC_PATH, APPROVED_SPEC);

    const result = await run(input());

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(ArtifactCreationError);
      expect(result.failure.message).toContain(SPEC_PATH);
    }
    expect(backend.runCalls.length).toBe(0);
    expect(fs.getFile(`${SESSION_FOLDER}/brief.md`)).toBeUndefined();
  });

  it("an existing sidecar is refused before the session is spawned", async () => {
    const { fs, backend, run } = setup(JSON.stringify(SPEC_DOCUMENT));
    fs.setFile(SPEC_SIDECAR, "{}");

    const result = await run(input());

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(ArtifactCreationError);
      expect(result.failure.message).toContain(SPEC_SIDECAR);
    }
    expect(backend.runCalls.length).toBe(0);
    expect(fs.getFile(SPEC_PATH)).toBeUndefined();
  });

  it("a bad slug or a missing --spec is refused before the session is spawned", async () => {
    const bad = setup(JSON.stringify(SPEC_DOCUMENT));
    const badSlug = await bad.run(input({ slug: "Plan_Prune" }));
    expect(Result.isFailure(badSlug) && badSlug.failure instanceof ArtifactCreationError).toBe(
      true,
    );
    expect(bad.backend.runCalls.length).toBe(0);

    const missing = setup(JSON.stringify(PLAN_DOCUMENT));
    const missingSpec = await missing.run(
      input({ kind: "plan", sourceSpec: SOURCE_SPEC, completion: LAST }),
    );
    expect(
      Result.isFailure(missingSpec) && missingSpec.failure instanceof ArtifactCreationError,
    ).toBe(true);
    expect(missing.backend.runCalls.length).toBe(0);
  });

  it("a bad --last/--not-last pairing is refused before the session, writing nothing", async () => {
    const cases: ReadonlyArray<Partial<AuthorArtifactInput>> = [
      { kind: "plan", sourceSpec: SOURCE_SPEC, completion: NO_FLAGS },
      { kind: "plan", sourceSpec: SOURCE_SPEC, completion: { last: true, notLast: true } },
      { kind: "plan", sourceSpec: null, completion: LAST },
    ];
    for (const overrides of cases) {
      const { fs, backend, run } = setup(JSON.stringify(PLAN_DOCUMENT));
      fs.setFile(SOURCE_SPEC, APPROVED_SPEC);

      const result = await run(input(overrides));

      expect(Result.isFailure(result) && result.failure instanceof ArtifactCreationError).toBe(
        true,
      );
      expect(backend.runCalls.length).toBe(0);
      expect(repoFiles(fs)).toEqual([SOURCE_SPEC]);
      expect(fs.getFile(`${SESSION_FOLDER}/brief.md`)).toBeUndefined();
    }
  });

  it("a rate limit from the backend propagates as RateLimitError", async () => {
    const { fs, backend, run } = setup();
    backend.failRunWithRateLimit(0, { kind: "rate_limit" });

    const result = await run(input());

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) expect(result.failure).toBeInstanceOf(RateLimitError);
    expect(repoFiles(fs)).toEqual([]);
  });

  it("a failed commit leaves both files in place and fails as ArtifactCommitFailedError", async () => {
    const { fs, git, run } = setup(JSON.stringify(SPEC_DOCUMENT));
    git.failNextCommitPaths("pre-commit hook failed");

    const result = await run(input());

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(ArtifactCommitFailedError);
      if (result.failure instanceof ArtifactCommitFailedError) {
        expect(result.failure.paths).toEqual([SPEC_PATH, SPEC_SIDECAR]);
        expect(result.failure.cause).toContain("pre-commit hook failed");
        expect(result.failure.commitMessage.subject).toBe("docs(specs): draft plan-prune");
        expect(result.failure.commitMessage.body).toMatch(/\nAuthoring-Id: 2609230835-plan-prune$/);
        expect(result.failure.message).toContain("-m 'docs(specs): draft plan-prune'");
        expect(result.failure.message).toContain("Authoring-Id: 2609230835-plan-prune'");
        expect(result.failure.message).toContain(
          `formatting the JSON sidecar \`${SPEC_SIDECAR}\` is safe`,
        );
      }
    }
    expect(repoFiles(fs)).toEqual([SPEC_SIDECAR, SPEC_PATH]);
  });
});

function recordWrites(git: ReturnType<typeof makeFakeGit>["impl"]) {
  return git.calls.flatMap((call) => (call.method === "writeTreeCommit" ? [call] : []));
}

describe("authorArtifact — authoring record", () => {
  const TRANSCRIPT = '{"type":"result","result":"{}"}\n';

  it("a committed session writes its record after the artifact commit, pointing back to it", async () => {
    const { fs, git, run } = setup(JSON.stringify(SPEC_DOCUMENT));
    fs.setFile(`${SESSION_FOLDER}/output.jsonl`, TRANSCRIPT);

    const result = await run(input({ records: RECORDS_IN_REPO }));

    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isFailure(result)) return;
    const writes = recordWrites(git);
    expect(writes).toHaveLength(1);
    const [write] = writes;
    expect(write?.branch).toBe("phax/records/v1");
    expect(write?.repo).toBe(REPO_ROOT);
    expect(write?.paths).toEqual([
      "authoring/2609230835-plan-prune/brief.md",
      "authoring/2609230835-plan-prune/document.json",
      "authoring/2609230835-plan-prune/output.jsonl",
      "authoring/2609230835-plan-prune/prompt.md",
      "authoring/2609230835-plan-prune/record.json",
    ]);
    expect(write?.message).toMatch(/^records\(authoring\): committed\n/);
    expect(write?.message).toContain("\nAuthoring-Id: 2609230835-plan-prune\n");
    expect(write?.message).toContain(`\nArtifact: ${SPEC_PATH}\n`);

    // The manifest names the routing the session ran on.
    const entries = Effect.runSync(git.readTree(REPO_ROOT, "phax/records/v1"));
    const manifestEntry = entries.find(
      (entry) => entry.path === "authoring/2609230835-plan-prune/record.json",
    );
    if (manifestEntry === undefined) throw new Error("no record.json in the record");
    const manifest: unknown = JSON.parse(
      new TextDecoder().decode(Effect.runSync(git.readBlob(REPO_ROOT, manifestEntry.oid))),
    );
    expect(manifest).toMatchObject({
      routing: {
        requested: { model: "claude-opus-5-5", effort: "high" },
        route: { kind: "direct" },
        selected: { provider: "claude-code", model: "claude-opus-5-5", effort: "high" },
        relationship: "exact",
      },
    });

    // The artifact commit precedes the record write.
    const commitIndex = git.calls.findIndex((call) => call.method === "commitPaths");
    const recordIndex = git.calls.findIndex((call) => call.method === "writeTreeCommit");
    expect(commitIndex).toBeGreaterThanOrEqual(0);
    expect(recordIndex).toBeGreaterThan(commitIndex);

    expect(result.success.record).toMatchObject({
      kind: "written",
      key: "authoring/2609230835-plan-prune",
      shape: "full",
    });
  });

  it("a failed session is still recorded — failed, no document — and the failure re-raised", async () => {
    const { fs, git, run } = setup("Here is your spec: it is great.");
    fs.setFile(`${SESSION_FOLDER}/output.jsonl`, TRANSCRIPT);

    const result = await run(input({ records: RECORDS_IN_REPO }));

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) expect(result.failure).toBeInstanceOf(AuthoringDocumentError);
    expect(git.calls.some((call) => call.method === "commitPaths")).toBe(false);
    const writes = recordWrites(git);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.message).toMatch(/^records\(authoring\): failed\n/);
    expect(writes[0]?.paths).not.toContain("authoring/2609230835-plan-prune/document.json");
    expect(writes[0]?.paths).toContain("authoring/2609230835-plan-prune/prompt.md");
  });

  it("an agent failure is recorded as failed", async () => {
    const { git, backend, run } = setup();
    backend.failRunWithRateLimit(0, { kind: "rate_limit" });

    const result = await run(input({ records: RECORDS_IN_REPO }));

    expect(Result.isFailure(result) && result.failure instanceof RateLimitError).toBe(true);
    const writes = recordWrites(git);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.message).toMatch(/^records\(authoring\): failed\n/);
  });

  it("a failed session's record warning rides on the error, for the CLI to print after the cause", async () => {
    const { run } = setup("not json");
    const warnings: string[] = [];

    const result = await run(
      input({
        records: {
          ...RECORDS_IN_REPO,
          destination: { kind: "repo", remote: "https://example.com/records.git" },
        },
        output: { warn: (message) => warnings.push(message) },
      }),
    );

    expect(Result.isFailure(result)).toBe(true);
    expect(warnings).toEqual([
      `spec document refused — ${NOT_JSON_REFUSAL}\n  resuming the session once to ask for the whole document again`,
    ]);
    const error = Result.isFailure(result) ? result.failure : undefined;
    expect(error).toBeInstanceOf(FailureWithFollowUpsError);
    expect(error instanceof FailureWithFollowUpsError && error.cause).toBeInstanceOf(
      AuthoringDocumentError,
    );
    expect(error instanceof FailureWithFollowUpsError && error.followUps).toEqual([
      {
        text: "authoring record not written — the dedicated records clone is not configured (run `phax records sync`)",
        problem: "authoring record not written — the dedicated records clone is not configured",
        next: [{ argv: ["phax", "records", "sync"], why: expect.any(String), approval: "none" }],
      },
    ]);
  });

  it("a refusal before the session records nothing", async () => {
    const { fs, git, run } = setup(JSON.stringify(SPEC_DOCUMENT));
    fs.setFile(SPEC_SIDECAR, "{}");

    const result = await run(input({ records: RECORDS_IN_REPO }));

    expect(Result.isFailure(result)).toBe(true);
    expect(recordWrites(git)).toHaveLength(0);
  });

  it("records off writes no record", async () => {
    const { git, run } = setup(JSON.stringify(SPEC_DOCUMENT));

    const result = await run(input());

    expect(Result.isSuccess(result) && result.success.record.kind).toBe("records-off");
    expect(recordWrites(git)).toHaveLength(0);
  });

  it("a record that cannot be written never fails the authoring", async () => {
    const { git, run } = setup(JSON.stringify(SPEC_DOCUMENT));

    const result = await run(
      input({
        records: {
          ...RECORDS_IN_REPO,
          destination: { kind: "repo", remote: "https://example.com/records.git" },
        },
      }),
    );

    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.record).toEqual({ kind: "deferred-destination", destination: "repo" });
    }
    expect(git.calls.some((call) => call.method === "commitPaths")).toBe(true);
    expect(recordWrites(git)).toHaveLength(0);
  });
});

function recordPushes(git: ReturnType<typeof makeFakeGit>["impl"]) {
  return git.calls.flatMap((call) => (call.method === "pushBranch" ? [call] : []));
}

describe("authorArtifact — authoring record push", () => {
  const PUBLISH_REMOTE = "upstream";
  const CLONE_PATH = "/state/records/acme";
  const AUTO_PUSH_IN_REPO: ResolvedRecordsConfig = { ...RECORDS_IN_REPO, autoPush: true };
  const AUTO_PUSH_REPO: ResolvedRecordsConfig = {
    ...AUTO_PUSH_IN_REPO,
    destination: { kind: "repo", remote: "https://example.com/acme-records.git" },
  };

  it("an in-repo destination pushes the records branch to the publish remote at the repo root", async () => {
    const { git, run } = setup(JSON.stringify(SPEC_DOCUMENT));

    const result = await run(input({ records: AUTO_PUSH_IN_REPO, publishRemote: PUBLISH_REMOTE }));

    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isFailure(result)) return;
    expect(recordPushes(git)).toEqual([
      { method: "pushBranch", branch: "phax/records/v1", remote: PUBLISH_REMOTE, repo: REPO_ROOT },
    ]);
    // The push shares the record, so it follows the record write.
    const writeIndex = git.calls.findIndex((call) => call.method === "writeTreeCommit");
    const pushIndex = git.calls.findIndex((call) => call.method === "pushBranch");
    expect(pushIndex).toBeGreaterThan(writeIndex);
    expect(result.success.recordPush).toEqual({
      kind: "pushed",
      remote: PUBLISH_REMOTE,
      path: REPO_ROOT,
    });
    expect(recordPushWarning(result.success.recordPush)).toBeUndefined();
  });

  it("a dedicated repo destination pushes to origin at the records clone", async () => {
    const { fs, git, run } = setup(JSON.stringify(SPEC_DOCUMENT));
    // The clone `phax records sync` made.
    fs.addDir(CLONE_PATH);

    const result = await run(
      input({
        records: AUTO_PUSH_REPO,
        recordsClonePath: CLONE_PATH,
        publishRemote: PUBLISH_REMOTE,
      }),
    );

    expect(Result.isSuccess(result)).toBe(true);
    expect(recordPushes(git)).toEqual([
      { method: "pushBranch", branch: "phax/records/v1", remote: "origin", repo: CLONE_PATH },
    ]);
  });

  it("autoPush false pushes nothing", async () => {
    const { git, run } = setup(JSON.stringify(SPEC_DOCUMENT));

    const result = await run(input({ records: RECORDS_IN_REPO, publishRemote: PUBLISH_REMOTE }));

    expect(Result.isSuccess(result) && result.success.recordPush).toEqual({
      kind: "not-configured",
    });
    expect(recordPushes(git)).toHaveLength(0);
  });

  it("records off pushes nothing — there is no record to share", async () => {
    const { git, run } = setup(JSON.stringify(SPEC_DOCUMENT));

    const result = await run(
      input({ records: { ...RECORDS_OFF, autoPush: true }, publishRemote: PUBLISH_REMOTE }),
    );

    expect(Result.isSuccess(result) && result.success.recordPush).toEqual({ kind: "no-record" });
    expect(recordPushes(git)).toHaveLength(0);
  });

  it("a failed session whose record is written still pushes it", async () => {
    const { git, run } = setup("Here is your spec: it is great.");

    const result = await run(input({ records: AUTO_PUSH_IN_REPO, publishRemote: PUBLISH_REMOTE }));

    expect(Result.isFailure(result) && result.failure instanceof AuthoringDocumentError).toBe(true);
    expect(recordWrites(git)).toHaveLength(1);
    expect(recordPushes(git)).toEqual([
      { method: "pushBranch", branch: "phax/records/v1", remote: PUBLISH_REMOTE, repo: REPO_ROOT },
    ]);
  });

  it("a failed push never fails a committed session; it surfaces as a warning", async () => {
    const { git, run } = setup(JSON.stringify(SPEC_DOCUMENT));
    git.failNextPushBranch("remote rejected");

    const result = await run(input({ records: AUTO_PUSH_IN_REPO, publishRemote: PUBLISH_REMOTE }));

    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isFailure(result)) return;
    expect(result.success.commit.subject).toBe("docs(specs): draft plan-prune");
    expect(result.success.recordPush).toEqual({
      kind: "failed",
      remote: PUBLISH_REMOTE,
      path: REPO_ROOT,
      message: "remote rejected",
      // The branch read after the refusal: a local record, nothing on the remote.
      branch: { state: "no-remote-branch", localTip: expect.any(String), remoteTip: null },
    });
    expect(recordPushWarning(result.success.recordPush)).toBe(
      `authoring record not pushed to ${PUBLISH_REMOTE} (remote rejected) — it stays pending (\`phax records status\` lists it); share it with \`git -C ${REPO_ROOT} push ${PUBLISH_REMOTE} phax/records/v1\``,
    );
  });

  it("a failed session's push warning rides on the error, after its record warning", async () => {
    const { git, run } = setup("not json");
    git.failNextPushBranch("network unreachable");
    const warnings: string[] = [];

    const result = await run(
      input({
        records: AUTO_PUSH_IN_REPO,
        publishRemote: PUBLISH_REMOTE,
        output: { warn: (message) => warnings.push(message) },
      }),
    );

    expect(Result.isFailure(result)).toBe(true);
    expect(warnings).toEqual([
      `spec document refused — ${NOT_JSON_REFUSAL}\n  resuming the session once to ask for the whole document again`,
    ]);
    const error = Result.isFailure(result) ? result.failure : undefined;
    expect(
      error instanceof FailureWithFollowUpsError && error.followUps.map(({ text }) => text),
    ).toEqual([
      `authoring record not pushed to ${PUBLISH_REMOTE} (network unreachable) — it stays pending (\`phax records status\` lists it); share it with \`git -C ${REPO_ROOT} push ${PUBLISH_REMOTE} phax/records/v1\``,
    ]);
  });

  it("recordPushWarning names the remote, the pending state and the git push", () => {
    const warning = recordPushWarning({
      kind: "failed",
      remote: "origin",
      path: CLONE_PATH,
      message: "denied",
      branch: null,
    });
    expect(warning).toContain("not pushed to origin (denied)");
    expect(warning).toContain("stays pending");
    expect(warning).toContain("`phax records status`");
    expect(warning).toContain(`\`git -C ${CLONE_PATH} push origin phax/records/v1\``);
    expect(recordPushWarning({ kind: "no-record" })).toBeUndefined();
    expect(recordPushWarning({ kind: "not-configured" })).toBeUndefined();
  });
});

function code(result: Result.Result<unknown, unknown>): number {
  return Result.isFailure(result) ? exitCodeForAuthoringError(result.failure) : 0;
}

describe("authorArtifact — exit codes", () => {
  it("maps each failure family to the spec's exit code", async () => {
    const notJson = await setup("not json").run(input());
    const refused = setup(JSON.stringify(SPEC_DOCUMENT));
    refused.fs.setFile(SPEC_SIDECAR, "{}");
    const sidecarExists = await refused.run(input());
    const limited = setup();
    limited.backend.failRunWithRateLimit(0, { kind: "usage_limit" });
    const usageLimit = await limited.run(input());
    const failedCommit = setup(JSON.stringify(SPEC_DOCUMENT));
    failedCommit.git.failNextCommitPaths("hook failed");
    const commitFailed = await failedCommit.run(input());

    expect(code(notJson)).toBe(5);
    expect(code(sidecarExists)).toBe(12);
    expect(code(usageLimit)).toBe(8);
    expect(code(commitFailed)).toBe(12);
  });

  it("leaves a transition's failed commit on its generic exit code", () => {
    const err = new ArtifactCommitFailedError({
      paths: [SPEC_PATH],
      cause: "hook failed",
      commitMessage: { subject: "chore(specs): approve plan-prune", body: "Transitions it." },
    });
    expect(exitCodeForError(err)).toBe(1);
  });
});

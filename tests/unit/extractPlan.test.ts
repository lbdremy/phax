import { describe, it, expect } from "vitest";
import { Effect, Layer, Schema, Result } from "effect";
import { extractPlanLlm } from "../../src/app/extractPlan.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { ExtractedPhaxPlanSchema, decodePhaxPlanFile } from "../../src/schemas/phaxPlan.js";
import { answerJsonSchema } from "../../src/schemas/answerSchemas.js";
import { CURRENT_STAMPS } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";

const decodeExtracted = Schema.decodeUnknownResult(ExtractedPhaxPlanSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

const PHAX_PLAN_URL = schemaUrl("phax-plan", CURRENT_STAMPS["phax-plan"]);

// The extraction model's answer phase: no `title` (derived from the plan
// heading), no `mode` and no `acceptance` (read from the header lines), its own
// `testLines`.
const baseAnswerPhase = {
  id: "phase-01",
  model: "claude-sonnet-4-6",
  effort: "low",
  planMarkdownAnchor: "#phase-01-first",
  plannedFilesToCreate: [],
  plannedFilesToEdit: [],
  optionalFilesToEdit: [],
  testLines: [],
  commit: { subject: "feat: do thing", body: "Does the thing." },
};

// The extracted phase: the answer plus phax's `mode` and `acceptance`, before the test lines.
const { commit: baseCommit, testLines: baseLines, ...baseAnswerFields } = baseAnswerPhase;
const baseExtractedPhase = {
  ...baseAnswerFields,
  mode: "headless",
  acceptance: null,
  testLines: baseLines,
  commit: baseCommit,
};

/** A made-up test line as the model transcribes it. */
const answerLine = {
  guarantee: "the first thing is done",
  size: "small",
  technique: "example",
  oracle: "the first thing",
  loop: "in-phase",
  criterion: "ac-first",
};

// The persisted phase carries the heading-derived `title`.
const basePersistedPhase = { ...baseExtractedPhase, title: "First Phase" };

describe("ExtractedPhaxPlanSchema — title is not extracted", () => {
  it("decodes a phase that omits title", () => {
    const result = decodeExtracted({
      version: 1,
      run: { shortName: "my-run", title: "My Run", requiredCommands: [], gateProfile: "standard" },
      phases: [baseExtractedPhase],
    });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("rejects a phase that includes title (excess property)", () => {
    const result = decodeExtracted({
      version: 1,
      run: { shortName: "my-run", title: "My Run", requiredCommands: [], gateProfile: "standard" },
      phases: [{ ...baseExtractedPhase, title: "Should Not Be Here" }],
    });
    expect(Result.isFailure(result)).toBe(true);
  });
});

describe("ExtractedPhaxPlanSchema — requiredCommands", () => {
  it("decodes successfully when requiredCommands is present and non-empty", () => {
    const result = decodeExtracted({
      version: 1,
      run: {
        shortName: "my-run",
        title: "My Run",
        requiredCommands: ["deno fmt", "deno lint"],
        gateProfile: "standard",
      },
      phases: [baseExtractedPhase],
    });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.run.requiredCommands).toEqual(["deno fmt", "deno lint"]);
    }
  });

  it("decodes successfully when requiredCommands is an empty array", () => {
    const result = decodeExtracted({
      version: 1,
      run: {
        shortName: "my-run",
        title: "My Run",
        requiredCommands: [],
        gateProfile: "standard",
      },
      phases: [baseExtractedPhase],
    });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("fails decode when requiredCommands is absent", () => {
    const result = decodeExtracted({
      version: 1,
      run: {
        shortName: "my-run",
        title: "My Run",
        gateProfile: "standard",
      },
      phases: [baseExtractedPhase],
    });
    expect(Result.isFailure(result)).toBe(true);
  });
});

describe("PhaxPlanFileSchema — requiredCommands", () => {
  it("decodes successfully with requiredCommands on run", () => {
    const result = decodePhaxPlanFile({
      $schema: PHAX_PLAN_URL,
      run: {
        shortName: "my-run",
        title: "My Run",
        branch: "phax/my-run",
        requiredCommands: ["pnpm test"],
        gateProfile: "standard",
      },
      phases: [basePersistedPhase],
    });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.run.requiredCommands).toEqual(["pnpm test"]);
    }
  });

  it("fails decode when requiredCommands is absent from persisted plan", () => {
    const result = decodePhaxPlanFile({
      $schema: PHAX_PLAN_URL,
      run: {
        shortName: "my-run",
        title: "My Run",
        branch: "phax/my-run",
        gateProfile: "standard",
      },
      phases: [basePersistedPhase],
    });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("fails decode when gateProfile is absent from persisted plan, naming it", () => {
    const result = decodePhaxPlanFile({
      $schema: PHAX_PLAN_URL,
      run: {
        shortName: "my-run",
        title: "My Run",
        branch: "phax/my-run",
        requiredCommands: [],
      },
      phases: [basePersistedPhase],
    });
    if (Result.isSuccess(result)) throw new Error("unexpected success");
    expect(String(result.failure)).toContain("gateProfile");
  });
});

/** The extraction model's final text: a plan answer carrying these phases. */
const EXTRACTION_STAMP = schemaUrl("phax-plan-extraction", CURRENT_STAMPS["phax-plan-extraction"]);

function answer(phases: readonly object[]): string {
  return JSON.stringify({
    $schema: EXTRACTION_STAMP,
    plan: {
      run: { shortName: "my-run", title: "My Run", requiredCommands: [] },
      phases,
    },
    incomplete: null,
  });
}

describe("extractPlanLlm — mode and oracle come from the header lines", () => {
  const PLAN_MD = [
    "# My Run",
    "",
    "## Gate profile",
    "",
    "`light`",
    "",
    "## phase-01 — First {#phase-01-first}",
    "",
    "**Recommended model:** claude-sonnet-4-6",
    "**Recommended effort:** low",
    "**Mode:** interactive",
    "**Acceptance phase:** yes",
    "**Acceptance test files:** `tests/a.test.ts`, `tests/b.test.ts`",
    "",
    "Does the first thing.",
    "",
    "## phase-02 — Second {#phase-02-second}",
    "",
    "**Recommended model:** claude-sonnet-4-6",
    "**Recommended effort:** low",
    "",
    "Does the second thing.",
    "",
  ].join("\n");

  const secondAnswerPhase = {
    ...baseAnswerPhase,
    id: "phase-02",
    planMarkdownAnchor: "#phase-02-second",
  };

  function extract(finalText: string) {
    const fs = makeFakeFileSystem();
    const backend = makeFakeBackend();
    backend.impl.addCompletionResponse({ finalText });
    return Effect.runPromise(
      Effect.result(
        extractPlanLlm(PLAN_MD, { model: "claude-sonnet-4-6", effort: "low" }).pipe(
          Effect.provide(Layer.merge(fs.layer, backend.layer)),
        ),
      ),
    );
  }

  it("adds mode and oracle to an answer that carries neither, after optionalFilesToEdit", async () => {
    const result = await extract(answer([baseAnswerPhase, secondAnswerPhase]));
    expect(Result.isSuccess(result)).toBe(true);
    if (!Result.isSuccess(result)) return;
    const [first, second] = result.success.phases;
    expect(first!.mode).toBe("interactive");
    expect(first!.acceptance).toEqual({
      passedBy: "phase-02",
      files: ["tests/a.test.ts", "tests/b.test.ts"],
    });
    expect(second!.mode).toBe("headless");
    expect(second!.acceptance).toBeNull();
    const keys = Object.keys(first!);
    expect(keys.slice(keys.indexOf("optionalFilesToEdit"))).toEqual([
      "optionalFilesToEdit",
      "mode",
      "acceptance",
      "testLines",
      "commit",
    ]);
  });

  it("takes the run's gate profile from plan.md: the answer carries none", async () => {
    const result = await extract(answer([baseAnswerPhase, secondAnswerPhase]));
    if (Result.isFailure(result)) throw new Error(result.failure.message);
    expect(result.success.run).toEqual({
      shortName: "my-run",
      title: "My Run",
      requiredCommands: [],
      gateProfile: "light",
    });
  });

  it("refuses an answer whose run carries a gate profile, by the strict decode", async () => {
    const result = await extract(
      JSON.stringify({
        $schema: EXTRACTION_STAMP,
        plan: {
          run: { shortName: "my-run", title: "My Run", requiredCommands: [], gateProfile: "full" },
          phases: [baseAnswerPhase, secondAnswerPhase],
        },
        incomplete: null,
      }),
    );
    if (Result.isSuccess(result)) throw new Error("unexpected success");
    expect(result.failure.message).toMatch(/^the extracted JSON fails schema validation:/);
    expect(result.failure.message).toContain("gateProfile");
  });

  it("keeps the answer's test lines, decoded through the test line schema", async () => {
    const result = await extract(
      answer([{ ...baseAnswerPhase, testLines: [answerLine] }, secondAnswerPhase]),
    );
    if (Result.isFailure(result)) throw new Error(result.failure.message);
    expect(result.success.phases[0].testLines).toEqual([answerLine]);
    expect(result.success.phases[1]!.testLines).toEqual([]);
  });

  it("refuses an answer whose test line has a size outside its set, by the strict decode", async () => {
    const result = await extract(
      answer([
        { ...baseAnswerPhase, testLines: [{ ...answerLine, size: "huge" }] },
        secondAnswerPhase,
      ]),
    );
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.message).toMatch(/^the extracted JSON fails schema validation:/);
      expect(result.failure.message).toContain("testLines");
    }
  });

  it("refuses an answer phase with no testLines", async () => {
    const { testLines: _lines, ...withoutLines } = baseAnswerPhase;
    const result = await extract(answer([withoutLines, secondAnswerPhase]));
    expect(Result.isFailure(result)).toBe(true);
  });

  it("asks for each test strategy item's coordinates verbatim, [] for none, and an error for a departing item", async () => {
    const fs = makeFakeFileSystem();
    const backend = makeFakeBackend();
    backend.impl.addCompletionResponse({ finalText: answer([baseAnswerPhase, secondAnswerPhase]) });
    await Effect.runPromise(
      Effect.result(
        extractPlanLlm(PLAN_MD, { model: "claude-sonnet-4-6", effort: "low" }).pipe(
          Effect.provide(Layer.merge(fs.layer, backend.layer)),
        ),
      ),
    );
    const prompt = backend.impl.completeCalls[0]!.prompt;
    expect(prompt).toContain("copy every coordinate verbatim, with criterion null");
    expect(prompt).toContain(
      "testLines is [] for a phase whose `### Test strategy` section is absent, empty or `- (none)`",
    );
    expect(prompt).toContain("If a test strategy item is not in that line format");
    expect(prompt).toContain(`"incomplete": "<the phase and the item>"`);
    expect(prompt).not.toContain('{"error"');
    expect(prompt).toContain(JSON.stringify(answerJsonSchema("phax-plan-extraction"), null, 2));
  });

  it("fails with the reason when the model reports the plan incomplete, in one call", async () => {
    const fs = makeFakeFileSystem();
    const backend = makeFakeBackend();
    backend.impl.addCompletionResponse({
      finalText: JSON.stringify({
        $schema: EXTRACTION_STAMP,
        plan: null,
        incomplete: "phase-02 has no commit subject",
      }),
    });
    const result = await Effect.runPromise(
      Effect.result(
        extractPlanLlm(PLAN_MD, { model: "claude-sonnet-4-6", effort: "low" }).pipe(
          Effect.provide(Layer.merge(fs.layer, backend.layer)),
        ),
      ),
    );
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.message).toBe(
        "the extraction model found the plan incomplete: phase-02 has no commit subject",
      );
    }
    expect(backend.impl.completeCalls).toHaveLength(1);
  });

  it("refuses an answer with version and no $schema, naming both, without a retry", async () => {
    const fs = makeFakeFileSystem();
    const backend = makeFakeBackend();
    backend.impl.addCompletionResponse({
      finalText: JSON.stringify({
        version: 1,
        run: { shortName: "my-run", title: "My Run", requiredCommands: [] },
        phases: [baseAnswerPhase, secondAnswerPhase],
      }),
    });
    const result = await Effect.runPromise(
      Effect.result(
        extractPlanLlm(PLAN_MD, { model: "claude-sonnet-4-6", effort: "low" }).pipe(
          Effect.provide(Layer.merge(fs.layer, backend.layer)),
        ),
      ),
    );
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.message).toMatch(
        /^the extracted JSON fails schema validation: \$schema: is missing/,
      );
      expect(result.failure.message).toContain("version: is unexpected");
    }
    expect(backend.impl.completeCalls).toHaveLength(1);
  });

  it("refuses an answer whose phases carry mode or acceptance, or the former oracle key", async () => {
    const withMode = await extract(
      answer([{ ...baseAnswerPhase, mode: "headless" }, secondAnswerPhase]),
    );
    expect(Result.isFailure(withMode)).toBe(true);
    const withAcceptance = await extract(
      answer([{ ...baseAnswerPhase, acceptance: null }, secondAnswerPhase]),
    );
    expect(Result.isFailure(withAcceptance)).toBe(true);
    const withOracle = await extract(
      answer([{ ...baseAnswerPhase, oracle: null }, secondAnswerPhase]),
    );
    expect(Result.isFailure(withOracle)).toBe(true);
  });

  it("refuses an answer phase plan.md has no heading for, naming it", async () => {
    const result = await extract(
      answer([baseAnswerPhase, { ...secondAnswerPhase, id: "phase-07" }]),
    );
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) expect(result.failure.message).toContain("phase-07");
  });
});

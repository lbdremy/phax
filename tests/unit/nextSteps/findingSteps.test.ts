// The steps of code review findings and of a recorded fate, against the coverage file's states.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  type FateFollowUps,
  fateStatesOf,
  type ReviewFindings,
  reviewFindingSteps,
} from "../../../src/domain/nextSteps/findingSteps.js";
import { commandLine } from "../../../src/domain/nextSteps/render.js";
import { buildWhatsNext } from "../../../src/domain/whatsNext.js";
import type { NextStep } from "../../../src/schemas/nextStep.js";
import { declaredSteps } from "../../helpers/declaredSteps.js";

const RUN = "gate-retry";
const SESSION: ReviewFindings["session"] = {
  provider: "claude-code",
  sessionId: "session-cr",
  worktreePath: "/wt/phase-02",
};

const CoverageFile = Schema.Struct({
  commands: Schema.Array(
    Schema.Struct({
      command: Schema.Array(Schema.String),
      answers: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          sameAs: Schema.optionalKey(Schema.String),
          next: Schema.optionalKey(
            Schema.Array(
              Schema.Struct({
                argv: Schema.NullOr(Schema.Array(Schema.String)),
                missing: Schema.Array(Schema.String),
                approval: Schema.String,
              }),
            ),
          ),
        }),
      ),
    }),
  ),
});
const coverage = Schema.decodeUnknownSync(CoverageFile)(
  JSON.parse(
    readFileSync(join(import.meta.dirname, "../../fixtures/nextSteps/coverage.json"), "utf8"),
  ),
);

/** A step as the file and phax can both be read: its command, whether it runs as is, its mark. */
interface Shape {
  readonly command: string;
  readonly runnable: boolean;
  readonly approval: string;
}

/** The file's steps of `<command>#<state>`. Its step for one finding stands for each of `ids`. */
function fileSteps(state: string, ids: readonly string[]): readonly Shape[] {
  const [command, id] = state.split("#");
  const answer = coverage.commands
    .find((entry) => entry.command.join(" ") === command)
    ?.answers.find((entry) => entry.id === id);
  if (answer?.sameAs !== undefined) return fileSteps(answer.sameAs, ids);
  if (answer?.next === undefined) throw new Error(`the coverage file has no steps for ${state}`);
  return answer.next.flatMap(({ argv, missing, approval }) => {
    const words = argv ?? [];
    const filled = (finding: string) =>
      words
        .map((word) => {
          if (word === "{run}") return RUN;
          if (word === "{finding}") return finding;
          if (word === "{findings}") return ids.join(" ");
          // The file names the value `commit`; the command's own help writes `<sha>`.
          if (word === "{commit}") return "<sha>";
          return word.replace(/^\{(.*)\}$/, "<$1>");
        })
        .join(" ");
    const each = words.includes("{finding}") ? ids : [""];
    return each.map((finding) => ({
      command: filled(finding),
      runnable: missing.length === 0,
      approval,
    }));
  });
}

const shapeOf = ({ argv, why, approval }: NextStep): Shape => ({
  command: argv === null ? (/`([^`]*)`/.exec(why)?.[1] ?? why) : commandLine(argv),
  runnable: argv !== null,
  approval,
});

describe("the steps of a code review's findings", () => {
  it.each([
    ["review-code#findings", ["F1"]],
    ["review-code#findings", ["F1", "F2"]],
    // The review's order, not the ids'.
    ["review-code#findings", ["F3", "F1", "F2"]],
    ["review-code#no-finding", []],
  ] as const)("%s, with %j", (state, ids) => {
    expect(reviewFindingSteps(RUN, ids, SESSION).map(shapeOf)).toEqual(fileSteps(state, ids));
  });

  it.each(["run", "resume", "do"])(
    "%s#review_open/findings: before the steps of the run in review",
    (command) => {
      const ids = ["F1", "F2"];
      const { steps } = buildWhatsNext(
        {
          kind: "review_open",
          shortName: RUN,
          phaseCount: 2,
          findings: { ids, session: SESSION },
        },
        new Date(0),
      );
      expect(steps.map(shapeOf)).toEqual(fileSteps(`${command}#review_open/findings`, ids));
    },
  );

  it("names the finding, its command and what phax does not know", () => {
    expect(reviewFindingSteps(RUN, ["F1"], SESSION)[0]).toEqual({
      argv: null,
      why: "Fix F1, then commit and record it with `phax finding fix gate-retry F1 --by <who> -- <paths>`: who fixes it and the paths.",
      approval: "none",
    });
  });
});

describe("the step of the review's session", () => {
  it("reopens a session phax can reopen, of the run as its caller names it", () => {
    expect(reviewFindingSteps(`acme.${RUN}`, ["F1"], SESSION).at(-1)).toEqual({
      argv: ["phax", "review-code", `acme.${RUN}`],
      why: "Or fix the findings in the review session.",
      approval: "none",
    });
  });

  it("has no command and says why for a session phax cannot reopen", () => {
    const codex = { ...SESSION, provider: "codex-cli" } as const;
    expect(reviewFindingSteps(RUN, ["F1"], codex).at(-1)).toEqual({
      argv: null,
      why: "Or fix the findings in the review session. codex-cli does not support interactive resume via phax. To resume manually, run: codex exec resume session-cr from /wt/phase-02.",
      approval: "none",
    });
  });
});

describe("what follows a recorded fate", () => {
  const settled: FateFollowUps = {
    untrailered: [],
    openCodeReviewFindings: false,
    pullRequest: false,
    inReview: true,
  };
  const TRAILERS = "finding fix#trailers-missing";

  it.each<readonly [string, FateFollowUps, readonly string[]]>([
    ["nothing left, no pull request", settled, ["#all-settled/no-pull-request"]],
    [
      "nothing left, a pull request",
      { ...settled, pullRequest: true },
      ["#all-settled/pull-request"],
    ],
    [
      "nothing left, no pull request, a run no longer in review",
      { ...settled, inReview: false },
      ["#all-settled/no-longer-in-review"],
    ],
    ["a finding open", { ...settled, openCodeReviewFindings: true }, ["#findings-open"]],
    [
      "a finding open, a pull request",
      { ...settled, openCodeReviewFindings: true, pullRequest: true },
      ["#findings-open"],
    ],
  ])("%s, warned or not, for fix, dismiss and defer", (_name, state, states) => {
    for (const command of ["finding fix", "finding dismiss", "finding defer"]) {
      expect(declaredSteps(command, fateStatesOf(RUN, state)).map(shapeOf)).toEqual(
        states.flatMap((id) => fileSteps(`${command}${id}`, [])),
      );
    }
    const warned = ["F1", "F2"];
    const atRisk = fateStatesOf(RUN, { ...state, untrailered: warned });
    expect(declaredSteps("finding fix", atRisk).map(shapeOf)).toEqual([
      ...fileSteps(TRAILERS, warned),
      ...states.flatMap((id) => fileSteps(`finding fix${id}`, [])),
    ]);
  });

  it("names the rebase and the missing sha in the step of a commit that could be lost", () => {
    const atRisk = fateStatesOf(RUN, { ...settled, untrailered: ["F1"], pullRequest: true });
    expect(declaredSteps("finding fix", atRisk)).toEqual([
      {
        argv: null,
        why: "After a rebase that changes this commit's diff, record the new commit with `phax finding fix gate-retry F1 --commit <sha> --by <who>`: the sha and who fixes it.",
        approval: "none",
      },
    ]);
  });
});

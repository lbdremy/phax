/**
 * A call's finish over the project's settings: the compliance review, the code review and the
 * publication level the call applies, each with where it comes from, and the steps the finish
 * leaves out that the project turns on. Pure: the callers read the configuration and the call's
 * finish, and every surface reads this answer rather than comparing the two on its own.
 */
import type { Schema } from "effect";
import type { Finish, ResolvedPublishConfig } from "../../schemas/phaxConfig.js";
import type { AppliedFinishSchema } from "../../schemas/status.js";

/**
 * The settings a call applies after the gate, each with its source, and the steps left out (in
 * the order compliance-review, code-review, then the publication): run-status.json's `finish`.
 * The id is null for a call without `--finish`.
 */
export type AppliedFinish = Schema.Schema.Type<typeof AppliedFinishSchema>;

/** How far a run publishes: nothing, the branch, or the branch and a pull request. */
type PublicationLevel = AppliedFinish["publish"]["value"];

/** What a finish sets: phax-config's finish, each key absent keeping the project's setting. */
type FinishOverrides = Finish;

/** Where an applied setting comes from: the project's phax.json, or the call's finish. */
type SettingSource = AppliedFinish["publish"]["source"];

interface AppliedSetting<A> {
  readonly value: A;
  readonly source: SettingSource;
}

/** A step the project turns on that the finish turns off. */
export type LeftOutStep = AppliedFinish["leftOut"][number];

/** A review a finish can leave out: every left-out step but a publication. */
export type LeftOutReview = Extract<LeftOutStep, "compliance-review" | "code-review">;

/** How the final report and the review text name a step the finish left out. */
export const LEFT_OUT_LABELS: Readonly<Record<LeftOutStep, string>> = {
  "compliance-review": "compliance review",
  "code-review": "code review",
  push: "push",
  "pull-request": "pull request",
};

/** The reviews among the steps a finish left out, in their order. */
export function leftOutReviews(leftOut: readonly LeftOutStep[]): readonly LeftOutReview[] {
  return leftOut.flatMap((step) =>
    step === "compliance-review" || step === "code-review" ? [step] : [],
  );
}

/** What a run does instead of a step the finish left out, as its first line says it. */
function startPhrase(step: LeftOutStep, level: PublicationLevel): string {
  if (step === "compliance-review") return "skipping the compliance review";
  if (step === "code-review") return "skipping the code review";
  return level === "none" ? "publishing nothing" : "pushing without a pull request";
}

/**
 * The line a run under a finish prints as it starts: `finish: <id>`, then the steps it leaves out
 * after ` — `. Null for a run without a finish, which prints nothing.
 */
export function finishStartLine(finish: AppliedFinish): string | null {
  if (finish.id === null) return null;
  const phrases = finish.leftOut.map((step) => startPhrase(step, finish.publish.value));
  return `finish: ${finish.id}${phrases.length === 0 ? "" : ` — ${phrases.join(", ")}`}`;
}

/** The publish switches the project's level is derived from. */
interface ProjectPublish {
  readonly auto: boolean;
  readonly pushBranch: boolean;
  readonly createPullRequest: boolean;
}

/** The project's settings a finish applies over. */
interface ProjectSettings {
  readonly complianceReview: boolean;
  readonly codeReview: boolean;
  readonly publish: ProjectPublish;
}

interface ResolveFinishInput {
  readonly project: ProjectSettings;
  readonly finish: { readonly id: string; readonly overrides: FinishOverrides } | null;
}

/**
 * The project's publication level: none when `auto` is off or neither the push nor the pull
 * request is on, push when the branch is pushed without a pull request, and pull-request when
 * `auto` opens one (even with `pushBranch` off, although that run pushes nothing itself).
 */
function projectPublicationLevel(publish: ProjectPublish): PublicationLevel {
  if (!publish.auto) return "none";
  if (publish.createPullRequest) return "pull-request";
  return publish.pushBranch ? "push" : "none";
}

/** The finish's value where it sets the key, else the project's. */
function applied<A>(project: A, finish: A | undefined): AppliedSetting<A> {
  return finish === undefined
    ? { value: project, source: "project" }
    : { value: finish, source: "finish" };
}

/** The publication the project makes that the applied level leaves out, if any. */
function publicationLeftOut(project: PublicationLevel, level: PublicationLevel): LeftOutStep[] {
  if (project === "pull-request" && level !== "pull-request") return ["pull-request"];
  if (project === "push" && level === "none") return ["push"];
  return [];
}

/**
 * The settings a call applies: each from the finish where it sets the key (its source `finish`,
 * even when it restates the project's value), else from the project. A step is left out exactly
 * when the project turns it on and the applied setting turns it off. Without a finish, the id is
 * null, every source is `project` and nothing is left out.
 */
export function resolveFinish({ project, finish }: ResolveFinishInput): AppliedFinish {
  const overrides: FinishOverrides = finish?.overrides ?? {};
  const projectLevel = projectPublicationLevel(project.publish);
  const complianceReview = applied(project.complianceReview, overrides.complianceReview);
  const codeReview = applied(project.codeReview, overrides.codeReview);
  const publish = applied(projectLevel, overrides.publish);
  const leftOut: LeftOutStep[] = [];
  if (project.complianceReview && !complianceReview.value) leftOut.push("compliance-review");
  if (project.codeReview && !codeReview.value) leftOut.push("code-review");
  leftOut.push(...publicationLeftOut(projectLevel, publish.value));
  return { id: finish?.id ?? null, complianceReview, codeReview, publish, leftOut };
}

/**
 * The publish configuration a run publishes with: the project's unchanged when the finish does
 * not set the publication; else the project's with `auto`, `pushBranch` and `createPullRequest`
 * rewritten to the finish's level (none turns `auto` off), its remote, provider, base branch and
 * title kept.
 */
export function publishConfigUnder(
  finish: AppliedFinish,
  projectPublish: ResolvedPublishConfig,
): ResolvedPublishConfig {
  if (finish.publish.source === "project") return projectPublish;
  const level = finish.publish.value;
  if (level === "none") return { ...projectPublish, auto: false };
  return {
    ...projectPublish,
    auto: true,
    pushBranch: true,
    createPullRequest: level === "pull-request",
  };
}

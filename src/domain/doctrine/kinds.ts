import type { ArtifactKind } from "../artifact/status.js";
import {
  PHAX_DECIDE_PLAN_SKILL,
  PHAX_DECIDE_SPEC_SKILL,
  PHAX_PLANNING_SKILL,
  PHAX_REVIEW_SKILL,
  PHAX_SPEC_SKILL,
} from "../skills/catalog.js";

// The five kinds of work a phax session does, and the two bundled skills each
// reads: its contract (phax's rules, never editable) and its default doctrine
// (phax's habits, which a project may replace). Pure data.

const DOCTRINE_KINDS = ["spec", "plan", "review", "decide-spec", "decide-plan"] as const;

/** A kind of work: one contract and one doctrine in force per session. */
export type DoctrineKind = (typeof DOCTRINE_KINDS)[number];

/** Each kind's contract skill and default doctrine skill, by name under the skill bundle. */
export const DOCTRINE_SKILLS: Readonly<
  Record<DoctrineKind, { readonly contract: string; readonly defaultDoctrine: string }>
> = {
  spec: { contract: PHAX_SPEC_SKILL, defaultDoctrine: "phax-spec-doctrine" },
  plan: { contract: PHAX_PLANNING_SKILL, defaultDoctrine: "phax-planning-doctrine" },
  review: { contract: PHAX_REVIEW_SKILL, defaultDoctrine: "phax-review-doctrine" },
  "decide-spec": { contract: PHAX_DECIDE_SPEC_SKILL, defaultDoctrine: "phax-decide-spec-doctrine" },
  "decide-plan": { contract: PHAX_DECIDE_PLAN_SKILL, defaultDoctrine: "phax-decide-plan-doctrine" },
};

/** The kinds of work of `phax artifact decide`: one per kind of artifact it decides. */
export type DecideKind = Extract<DoctrineKind, "decide-spec" | "decide-plan">;

/** The decide kind of work for an artifact of each kind. */
export const DECIDE_KIND_FOR: Readonly<Record<ArtifactKind, DecideKind>> = {
  spec: "decide-spec",
  plan: "decide-plan",
};

/** Where a project keeps its own doctrine of `kind`, from the repository root. */
export function projectDoctrinePath(kind: DoctrineKind): string {
  return `.phax/doctrine/${kind}.md`;
}

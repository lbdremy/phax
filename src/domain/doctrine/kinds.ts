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
  spec: { contract: "phax-spec", defaultDoctrine: "phax-spec-doctrine" },
  plan: { contract: "phax-planning", defaultDoctrine: "phax-planning-doctrine" },
  review: { contract: "phax-review", defaultDoctrine: "phax-review-doctrine" },
  "decide-spec": { contract: "phax-decide-spec", defaultDoctrine: "phax-decide-spec-doctrine" },
  "decide-plan": { contract: "phax-decide-plan", defaultDoctrine: "phax-decide-plan-doctrine" },
};

/** Where a project keeps its own doctrine of `kind`, from the repository root. */
export function projectDoctrinePath(kind: DoctrineKind): string {
  return `.phax/doctrine/${kind}.md`;
}

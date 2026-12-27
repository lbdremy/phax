import type { ArtifactKind } from "../artifact/status.js";
import type { DefinedGateProfile } from "../gate/gateProfile.js";
import { displayStepCommand } from "../gate/stepCommand.js";
import type { SpecCriteria } from "../plan/criterionCoverage.js";

/** The prompt's filename inside an authoring session folder. */
export const AUTHORING_PROMPT_FILENAME = "prompt.md";

export interface AuthoringPromptInput {
  readonly kind: ArtifactKind;
  /**
   * What the session reads first: for a spec, `sessionInstructions` (the headless contract, the
   * contract-wins sentence, then the doctrine); for a plan, the bundled skill's SKILL.md.
   */
  readonly instructions: string;
  /** The kind's published document answer schema (`answerJsonSchema("spec-document")` / `("plan-document")`). */
  readonly jsonSchema: object;
  readonly brief: string;
  /**
   * A plan's source spec: its path, its Markdown and its acceptance criteria as
   * its JSON sidecar declares them (the rendered spec shows no id); null for a
   * spec or a plan without one.
   */
  readonly sourceSpec: {
    readonly path: string;
    readonly markdown: string;
    readonly criteria: SpecCriteria;
  } | null;
  /** Whether a plan completes its source spec (`--last`/`--not-last`); null for a spec or a plan without one. */
  readonly completesSpec: boolean | null;
  readonly slug: string;
  /** Whether an architecture provider is configured, for a plan; null for a spec. */
  readonly architectureProvider: boolean | null;
  /** Whether the owner declares assignment bounds, for a plan; null for a spec. */
  readonly assignmentBounds: boolean | null;
  /** Whether an acceptance provider is configured, for a plan; null for a spec. */
  readonly acceptanceProvider: boolean | null;
  /** The gate profiles phax.json defines, for a plan; null for a spec. */
  readonly gateProfiles: readonly DefinedGateProfile[] | null;
}

export const GATE_PROFILES_HEADING = "## Gate profiles defined in phax.json";

export const GATE_PROFILES_LINE =
  "Declare exactly one of them as `run.gateProfile`; phax renders it as the plan's `## Gate profile` section.";

/** Each profile's id, then one line per step: its firing, padded across the list, and its command. */
export function renderGateProfileList(profiles: readonly DefinedGateProfile[]): string {
  if (profiles.length === 0) return "(none: phax.json defines no gate profile)";
  const width = Math.max(...profiles.flatMap((p) => p.steps.map((s) => s.firing.length)));
  return profiles
    .flatMap((p) => [
      p.id,
      ...p.steps.map((s) => `  ${s.firing.padEnd(width)}  ${displayStepCommand(s.command)}`),
    ])
    .join("\n");
}

const ACCEPTANCE_CONFIGURED_LINE =
  '- An acceptance provider is configured ("acceptance" in phax config): you may declare an acceptance phase and its passing phase, as the skill\'s acceptance-phase section says.';
const ACCEPTANCE_ABSENT_LINE =
  "- No acceptance provider is configured: declare no acceptance phase; every phase's `acceptance` is null.";

const ARCHITECTURE_CONFIGURED_LINE =
  "- An architecture provider is configured: before cutting phases and assigning models, run `phax architecture` (or `phax architecture <path>...` for the parts the plan touches) and plan against its answer.";
const ARCHITECTURE_BOUNDS_SENTENCE =
  " It lists the assignment bounds (phax.json `assignments`) after the parts: assign each phase against them.";
const BOUNDS_WITHOUT_PROVIDER_LINE =
  "- Assignment bounds are declared (phax.json `assignments`), and no architecture provider is configured: before cutting phases and assigning models, run `phax architecture`. It exits 1 with its no-provider line, then lists the bounds; read the architecture from the code and its documentation (README, CLAUDE.md or equivalent).";
const ARCHITECTURE_ABSENT_LINE =
  "- No architecture provider is configured: do not run `phax architecture`; read the architecture from the code and its documentation (README, CLAUDE.md or equivalent).";

// How a plan names the source spec's criterion ids on its test lines: each id
// from the sidecar's list, or, without one, why every line's criterion is null.
function criteriaLine(criteria: SpecCriteria): string {
  if (criteria.kind === "criteria") {
    return "- On each test line that proves one of the source spec's acceptance criteria, set `criterion` to that criterion's id, from the list under \"Source spec acceptance criteria\" below; a line that proves none has `criterion` null.";
  }
  if (criteria.reason === "no-sidecar") {
    return "- The source spec has no JSON sidecar, so its acceptance criteria carry no id: set every test line's `criterion` to null.";
  }
  return `- The source spec's criterion ids cannot be read (${criteria.message}): set every test line's \`criterion\` to null.`;
}

function architectureLine(provider: boolean, bounds: boolean): string {
  if (provider) return ARCHITECTURE_CONFIGURED_LINE + (bounds ? ARCHITECTURE_BOUNDS_SENTENCE : "");
  return bounds ? BOUNDS_WITHOUT_PROVIDER_LINE : ARCHITECTURE_ABSENT_LINE;
}

// The full prompt of a headless authoring session, in a fixed order: the
// instructions verbatim, the output contract, the document JSON Schema, the gate profiles
// (plan only), the source spec and its criterion ids (plan only), then the brief. Pure: the same input yields the same prompt, so
// the recorded prompt.md reproduces the session's input, less the closing line
// a native Claude Code spawn appends (see CLAUDE_STAMP_PROMPT_LINE).
export function buildAuthoringPrompt(input: AuthoringPromptInput): string {
  const documentName = `${input.kind} document`;
  const sections: string[] = [
    input.instructions.trimEnd(),
    "",
    "---",
    "",
    "# Headless authoring — output contract",
    "",
    `You are authoring the ${input.kind} \`${input.slug}\` in a headless session spawned by \`phax artifact new ${input.kind} --headless\`.`,
    "",
    ...(input.architectureProvider === null
      ? []
      : [architectureLine(input.architectureProvider, input.assignmentBounds === true)]),
    ...(input.acceptanceProvider === null
      ? []
      : [input.acceptanceProvider ? ACCEPTANCE_CONFIGURED_LINE : ACCEPTANCE_ABSENT_LINE]),
    `- Return ONLY a JSON object valid against the ${documentName} JSON Schema below.`,
    "- No code fences, no Markdown, no commentary before or after the JSON.",
    "- Write no files: phax renders the Markdown artifact from your JSON, writes it and commits it.",
    "- The JSON object is your final message.",
    "- `other` is a reserved id, implicit on every question: never list an option with the id `other`, and never recommend it.",
    ...(input.sourceSpec !== null
      ? [
          `- Set \`sourceSpec\` to \`${input.sourceSpec.path}\`.`,
          `- Set \`completesSpec\` to \`${String(input.completesSpec)}\`.`,
          criteriaLine(input.sourceSpec.criteria),
        ]
      : input.kind === "plan"
        ? [
            "- Set `sourceSpec` to null: this plan has no source spec.",
            "- Set `completesSpec` to null: this plan has no source spec.",
            "- Set every test line's `criterion` to null: this plan has no source spec.",
          ]
        : []),
    ...(input.kind === "spec"
      ? [
          "- Set `arbitratedQuestions` to `[]`: an authoring session leaves every question open, in `openQuestions`.",
        ]
      : [
          "- Leave each technical arbitration you cannot settle as an open question in `preamble.openQuestions`, in the same shape as a spec's: `id`, `question`, `options` (each with `id`, `label` and `abandons`), `recommendation` naming one option id, and `rationale`. The operator answers them before the plan is approved.",
          "- Settled arbitrations stay prose in `preamble.technicalArbitrations`.",
          "- Set `preamble.arbitratedQuestions` to `[]`: an authoring session arbitrates no question.",
        ]),
    "",
    `## ${documentName} JSON Schema`,
    "",
    JSON.stringify(input.jsonSchema, null, 2),
  ];

  if (input.gateProfiles !== null) {
    sections.push(
      "",
      GATE_PROFILES_HEADING,
      "",
      GATE_PROFILES_LINE,
      "",
      renderGateProfileList(input.gateProfiles),
    );
  }

  if (input.sourceSpec !== null) {
    sections.push(
      "",
      `## Source spec (${input.sourceSpec.path})`,
      "",
      input.sourceSpec.markdown.trimEnd(),
    );
    const { criteria } = input.sourceSpec;
    if (criteria.kind === "criteria") {
      sections.push(
        "",
        `## Source spec acceptance criteria (${criteria.spec}, ids from its JSON sidecar)`,
        "",
        ...criteria.criteria.map((c) => `- \`${c.id}\` — ${c.name}`),
      );
    }
  }

  sections.push("", "## Brief", "", input.brief.trimEnd(), "");
  return sections.join("\n");
}

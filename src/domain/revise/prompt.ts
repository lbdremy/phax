import { type SidecarDocument, serializeSidecar } from "../artifact/sidecar.js";
import {
  GATE_PROFILES_HEADING,
  GATE_PROFILES_LINE,
  renderGateProfileList,
} from "../authoring/prompt.js";
import type { DefinedGateProfile } from "../gate/gateProfile.js";

// The writer's prompts for `phax artifact revise`: pure text.

export interface RevisePromptInput {
  readonly kind: "spec" | "plan";
  readonly artifactPath: string;
  /** `new` starts a session that holds nothing; `resume` continues the kept authoring session. */
  readonly session: "new" | "resume";
  /**
   * What the session reads first, on a new session and on a resumed one alike: for a spec,
   * `sessionInstructions` (the headless contract, the contract-wins sentence, then the
   * doctrine); for a plan, the bundled skill's SKILL.md.
   */
  readonly instructions: string;
  readonly brief: string | null;
  readonly document: SidecarDocument;
  readonly amendment: string;
  readonly schemaUrl: string;
  /** The gate profiles phax.json defines, for a plan; null for a spec. */
  readonly gateProfiles: readonly DefinedGateProfile[] | null;
}

function rules(kind: "spec" | "plan", schemaUrl: string, namesGateProfile: boolean): string {
  return [
    `You are revising a Draft ${kind}: carry the amendment below into the current document.`,
    "",
    "Rules:",
    `- Return the whole revised document as one JSON object, as your final message alone, with "$schema" equal to ${schemaUrl}.`,
    "- Carry the amendment into the body wherever it applies, and leave everything else as it is.",
    "- Never change, remove or reorder a question, open or arbitrated.",
    "- A new ambiguity the amendment raises may be appended at the end of the open questions, under an id the document does not use.",
    "- `sourceSpec`, `completesSpec` and the frontmatter are not revised.",
    "- Write no files: this session is read-only.",
    ...(namesGateProfile
      ? ["- `run.gateProfile` names exactly one of the gate profiles below."]
      : []),
  ].join("\n");
}

/**
 * The prompt of the writer's first turn. It starts with the instructions whether the session
 * is new or resumes the authoring session, so the first turn always carries what the revision
 * follows; only a new session also gets the kept brief, which a resumed one already holds.
 */
export function buildRevisePrompt(input: RevisePromptInput): string {
  const parts: string[] = [input.instructions.trimEnd()];
  if (input.session === "new" && input.brief !== null) {
    parts.push("## The brief this artifact was authored from\n\n" + input.brief.trimEnd());
  }
  parts.push(rules(input.kind, input.schemaUrl, input.gateProfiles !== null));
  if (input.gateProfiles !== null) {
    const list = renderGateProfileList(input.gateProfiles);
    parts.push([GATE_PROFILES_HEADING, "", GATE_PROFILES_LINE, "", list].join("\n"));
  }
  parts.push(
    "## The current document (" +
      input.artifactPath +
      ")\n\n" +
      serializeSidecar(input.document).trimEnd(),
  );
  parts.push("## The amendment\n\n" + input.amendment);
  return parts.join("\n\n") + "\n";
}

/** The prompt of the one corrective resume: the refusal, then the same rules. */
export function buildReviseRetryPrompt(refusal: string): string {
  return [
    `Your revised document was refused: ${refusal}`,
    "",
    "Return the whole revised document again as one JSON object, as your final message alone, under the same rules: carry the amendment, leave everything else as it is, never change, remove or reorder a question, append new questions only at the end of the open questions under new ids, leave `sourceSpec`, `completesSpec` and the frontmatter alone, and write no files.",
  ].join("\n");
}

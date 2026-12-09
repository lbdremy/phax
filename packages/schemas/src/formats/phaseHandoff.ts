// The two documents of a headless phase's handoff: the phase handoff the
// phase hands back and the handoff findings its accepted handoff leaves. Each
// is born with `$schema`: no pre-schema shape, no frozen release, and a
// document without `$schema` is unreadable. Each refuses a key it does not
// name. The current shape, named by `CURRENT_SHAPES`, is phax's own file
// schema and decoder. The phase handoff is a strict answer: its const
// `$schema` reads only its own stamp.
import {
  HandoffFindingsFileSchema,
  decodeHandoffFindingsFile,
  type HandoffFindings,
  type HandoffFindingsFile,
} from "../../../../src/schemas/handoffFindings.js";
import {
  PhaseHandoffFileSchema,
  decodePhaseHandoffFile,
  type PhaseHandoff,
  type PhaseHandoffFile,
} from "../../../../src/schemas/phaseHandoff.js";
import { CURRENT_SHAPES } from "../generated/index.js";
import type { ParsedShape } from "../parsed.js";
import { defineFormat, type CurrentShapeName } from "../shapes.js";

// ── phase handoff

export type PhaseHandoffShapes = {
  [K in CurrentShapeName<"phase-handoff">]: PhaseHandoffFile;
};

/** The id of every phase handoff shape the package reads. */
export type PhaseHandoffShape = keyof PhaseHandoffShapes;

export const phaseHandoffFormat = defineFormat<PhaseHandoffShapes>({
  id: "phase-handoff",
  label: "phase handoff",
  preSchema: null,
  releases: [],
  current: {
    name: CURRENT_SHAPES["phase-handoff"],
    shape: { schema: PhaseHandoffFileSchema, decode: decodePhaseHandoffFile },
  },
});

/** Reads a phase's `phase-handoff.json` or a worktree's handoff draft. Never throws. */
export const parsePhaseHandoff: (input: unknown) => ParsedShape<PhaseHandoffShapes> =
  phaseHandoffFormat.parse;

/** The latest phase handoff: phax's in-memory value, with no `$schema`. */
export type LatestPhaseHandoff = PhaseHandoff;

/** Upgrades a parsed phase handoff in memory: drops `$schema`, keeps every other fact. */
export function toLatestPhaseHandoff(value: PhaseHandoffFile): LatestPhaseHandoff {
  const { $schema: _schema, ...recorded } = value;
  return recorded;
}

// ── handoff findings

export type HandoffFindingsShapes = {
  [K in CurrentShapeName<"handoff-findings">]: HandoffFindingsFile;
};

/** The id of every handoff findings shape the package reads. */
export type HandoffFindingsShape = keyof HandoffFindingsShapes;

export const handoffFindingsFormat = defineFormat<HandoffFindingsShapes>({
  id: "handoff-findings",
  label: "handoff findings",
  preSchema: null,
  releases: [],
  current: {
    name: CURRENT_SHAPES["handoff-findings"],
    shape: { schema: HandoffFindingsFileSchema, decode: decodeHandoffFindingsFile },
  },
});

/** Reads a phase's `phase-handoff-findings.json`. Never throws. */
export const parseHandoffFindings: (input: unknown) => ParsedShape<HandoffFindingsShapes> =
  handoffFindingsFormat.parse;

/** The latest handoff findings: phax's in-memory value, with no `$schema`. */
export type LatestHandoffFindings = HandoffFindings;

/** Upgrades parsed handoff findings in memory: drops `$schema`, keeps every other fact. */
export function toLatestHandoffFindings(value: HandoffFindingsFile): LatestHandoffFindings {
  const { $schema: _schema, ...recorded } = value;
  return recorded;
}

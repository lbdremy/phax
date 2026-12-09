// The four sections of a Markdown phase handoff as phax asked for it before the
// handoff became a `phase-handoff` document. Still read where a handoff written
// by hand or by an earlier release is accepted: the committed-handoff check
// (no phase-handoff.json beside it) and resume's remedy for a handoff turn that
// cannot run again.
export const REQUIRED_HANDOFF_SECTIONS = [
  "## What was delivered",
  "## Key decisions and why",
  "## Exact locations (file paths and exported names)",
  "## What the next phase needs to know",
] as const;

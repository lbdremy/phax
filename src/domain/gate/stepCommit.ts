// A protected writer's step commit (spec gate-tolerances §5.28, §5.29): the
// commit after the phase commit holding everything one writer changed. Its
// message, and how a commit message is read back as one. Pure.

/**
 * A protected writer's step commit message: the subject `chore(phax): <id>
 * after <phase id>`, a body naming the files the step wrote, then the
 * trailers `Run-Id`, `Short-Name`, `Phase-Title`, `Phax-Before-Gate` and
 * `Gate-Log` (the value given: relative to the run folder, or `none`). Never
 * `Phase-Id`: no reader takes a step commit for the phase's own.
 */
export function stepCommitMessage(opts: {
  /** The protected writer's id, as phax.json declares it. */
  readonly stepId: string;
  readonly phase: { readonly id: string; readonly title: string };
  readonly runId: string;
  /** The `Short-Name` trailer: the run's short name, or a fix run's root's. */
  readonly shortName: string;
  /** The `Gate-Log` trailer's value, as the phase commit writes it. */
  readonly gateLog: string;
  /** The paths the step changed, as its record lists them. */
  readonly written: readonly string[];
}): { readonly subject: string; readonly body: string } {
  return {
    subject: `chore(phax): ${opts.stepId} after ${opts.phase.id}`,
    body: [
      `Files written by the before-gate step ${opts.stepId}: ${opts.written.join(", ")}`,
      "",
      "---",
      "",
      `Run-Id: ${opts.runId}`,
      `Short-Name: ${opts.shortName}`,
      `Phase-Title: ${opts.phase.title}`,
      `Phax-Before-Gate: ${opts.stepId}`,
      `Gate-Log: ${opts.gateLog}`,
    ].join("\n"),
  };
}

/** The trailers of a commit message's last paragraph, by key. */
function trailersOf(message: string): ReadonlyMap<string, string> {
  const paragraph =
    message
      .trim()
      .split(/\n[ \t]*\n/)
      .at(-1) ?? "";
  const trailers = new Map<string, string>();
  for (const line of paragraph.split("\n")) {
    const match = /^([A-Za-z][A-Za-z-]*): (.+)$/.exec(line.trim());
    if (match?.[1] !== undefined && match[2] !== undefined) trailers.set(match[1], match[2]);
  }
  return trailers;
}

/**
 * The before-gate step a step commit of run `runId` names (its
 * `Phax-Before-Gate` trailer), or null for any other commit: one of another
 * run, one carrying `Phase-Id`, or one with no `Phax-Before-Gate`.
 */
export function stepOfCommitMessage(message: string, runId: string): string | null {
  const trailers = trailersOf(message);
  if (trailers.get("Run-Id") !== runId || trailers.has("Phase-Id")) return null;
  return trailers.get("Phax-Before-Gate") ?? null;
}

/** Whether `message` is the phase commit of `phaseId` in run `runId` (its `Run-Id` and `Phase-Id`). */
export function isPhaseCommitMessage(message: string, runId: string, phaseId: string): boolean {
  const trailers = trailersOf(message);
  return trailers.get("Run-Id") === runId && trailers.get("Phase-Id") === phaseId;
}

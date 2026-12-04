/**
 * Numbers a phase's gate attempts from the file names in its phase folder.
 * Every per-attempt file carries its attempt's number, in two or more digits:
 * `checks-attempt-NN.log`, `.request.json`, `.acceptance-request.json` (the
 * acceptance step's request; `.oracle-request.json` before 0.33.0),
 * `.attribution.json` (the step record), `.report-SS.json`, a before-gate
 * step's log `.before-gate.<id>.log`, and the fix transcript
 * `fix-attempt-NN.jsonl`.
 * An attempt is recorded when its log exists; one cut short before its log
 * was written is not. The per-phase `gate-attribution.json` carries no number.
 */

const CHECKS_FILE =
  /^checks-attempt-(\d{2,})\.(?:log|request\.json|acceptance-request\.json|oracle-request\.json|attribution\.json|report-\d{2,}\.json|before-gate\.[^/]+\.log)$/;
const FIX_TRANSCRIPT = /^fix-attempt-(\d{2,})\.jsonl$/;
const ATTEMPT_LOG = /^checks-attempt-(\d{2,})\.log$/;
const BEFORE_GATE_LOG = /^checks-attempt-(\d{2,})\.before-gate\.[^/]+\.log$/;

/** The attempt number of a per-attempt file name, or undefined for any other name. */
export function attemptNumberOf(name: string): number | undefined {
  const match = CHECKS_FILE.exec(name) ?? FIX_TRANSCRIPT.exec(name);
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

/** Whether `name` is a per-attempt file: any `checks-attempt-NN.*` file above or `fix-attempt-NN.jsonl`. */
export function isAttemptFile(name: string): boolean {
  return CHECKS_FILE.test(name) || FIX_TRANSCRIPT.test(name);
}

/**
 * Whether `name` is what an attempt's commands or agent printed: its gate log
 * `checks-attempt-NN.log`, a before-gate step's log
 * `checks-attempt-NN.before-gate.<id>.log`, or its fix transcript `fix-attempt-NN.jsonl`.
 */
export function isAttemptTranscript(name: string): boolean {
  return ATTEMPT_LOG.test(name) || BEFORE_GATE_LOG.test(name) || FIX_TRANSCRIPT.test(name);
}

/**
 * The number of the next gate attempt: one above the highest number on any
 * per-attempt file, so no existing file is ever overwritten, or 1.
 */
export function nextAttemptNumber(names: readonly string[]): number {
  let highest = 0;
  for (const name of names) {
    highest = Math.max(highest, attemptNumberOf(name) ?? 0);
  }
  return highest + 1;
}

/** The numbers of the recorded attempts (those with a log), ascending. */
export function recordedAttempts(names: readonly string[]): readonly number[] {
  return names
    .flatMap((name) => {
      const match = ATTEMPT_LOG.exec(name);
      return match?.[1] === undefined ? [] : [Number(match[1])];
    })
    .toSorted((a, b) => a - b);
}

/** The highest recorded attempt below `attempt`, or undefined when there is none. */
export function previousRecordedAttempt(
  names: readonly string[],
  attempt: number,
): number | undefined {
  return recordedAttempts(names)
    .filter((recorded) => recorded < attempt)
    .at(-1);
}

/** The highest recorded attempt, or undefined when no attempt is recorded. */
export function lastRecordedAttempt(names: readonly string[]): number | undefined {
  return recordedAttempts(names).at(-1);
}

/** An attempt's log name, its number padded to two digits (`checks-attempt-03.log`). */
export function attemptLogName(attempt: number): string {
  return `checks-attempt-${String(attempt).padStart(2, "0")}.log`;
}

/** The log name of the highest recorded attempt, or undefined when no attempt is recorded. */
export function lastRecordedAttemptLogName(names: readonly string[]): string | undefined {
  const attempt = lastRecordedAttempt(names);
  return attempt === undefined ? undefined : attemptLogName(attempt);
}

/** An attempt's fix transcript name, its number padded to two digits (`fix-attempt-03.jsonl`). */
export function fixTranscriptName(attempt: number): string {
  return `fix-attempt-${String(attempt).padStart(2, "0")}.jsonl`;
}

/**
 * Names the step record saved next to a gate attempt log, mirroring
 * `requestPathFor`: `checks-attempt-01.log` → `checks-attempt-01.attribution.json`.
 * A path that does not end in `.log` simply gets `.attribution.json` appended.
 */
export function stepRecordPathFor(attemptLogPath: string): string {
  const base = attemptLogPath.endsWith(".log")
    ? attemptLogPath.slice(0, -".log".length)
    : attemptLogPath;
  return `${base}.attribution.json`;
}

/**
 * Names a before-gate step's log beside its attempt's log, `.before-gate.<id>.log`
 * in place of `.log`: `checks-attempt-01.log` and `fmt` →
 * `checks-attempt-01.before-gate.fmt.log`. The id is percent-encoded
 * (`encodeURIComponent`), so an id holding `/` names no other folder.
 */
export function beforeGateLogPathFor(attemptLogPath: string, id: string): string {
  const base = attemptLogPath.endsWith(".log")
    ? attemptLogPath.slice(0, -".log".length)
    : attemptLogPath;
  return `${base}.before-gate.${encodeURIComponent(id)}.log`;
}

/**
 * Names the copy of a pipe's producer output beside the log it is spliced
 * into: the `n`th command of a before-gate step (1-based) beside the step's
 * log, or the gate step at position `n` beside the attempt log
 * (`checks-attempt-01.log` and 2 → `checks-attempt-01.log.producer-2.tmp`).
 * It lives until its log is written, then is removed: no attempt file.
 */
export function producerCopyPathFor(logPath: string, n: number): string {
  return `${logPath}.producer-${n}.tmp`;
}

/** The name of the highest-numbered fix transcript, or undefined when no fix was made. */
export function lastFixTranscriptName(names: readonly string[]): string | undefined {
  return names
    .flatMap((name) => {
      const match = FIX_TRANSCRIPT.exec(name);
      return match?.[1] === undefined ? [] : [{ name, attempt: Number(match[1]) }];
    })
    .toSorted((a, b) => a.attempt - b.attempt)
    .at(-1)?.name;
}

// The text of one fate comment on a pull request. Pure.
import { onOneLine } from "../reportText.js";
import { codeSpan, withoutMentions } from "../publish/markdownSafe.js";
import { findingLocation, type PrFinding } from "../publish/prFindings.js";

/**
 * What a finding fixed by a fix run proves (spec finding-fix-runs §5.25, §5.26): the fix run's
 * short name, and how many of its own code review's findings are open, or null when no code
 * review ran on the fix.
 */
export interface FixRunProof {
  readonly fixRun: string;
  readonly openFindings: number | null;
}

/** The two lines a fix run's proof adds to a fixed finding's comment. */
function proofLines(proof: FixRunProof): readonly [string, string] {
  const fixRun = withoutMentions(proof.fixRun);
  const { openFindings } = proof;
  const review =
    openFindings === null
      ? "No code review ran on the fix"
      : openFindings === 0
        ? "Its own review left no finding open"
        : `Its own review left ${openFindings} ${openFindings === 1 ? "finding" : "findings"} open: see ${codeSpan(`phax finding list ${proof.fixRun}`)}`;
  return [`No test failed first: fixed in one phase by ${fixRun}`, review];
}

/**
 * The comment for a finding's latest fate record, or null for a finding that is open or
 * unrecorded, or whose latest history entry does not match its fate. A fix names the commit
 * that carries it and the branch it was found on when its `landed` is found, else the recorded
 * commit alone, then its fate key, `<runId> <finding id>`, which stays true after a rewrite
 * (spec finding-fix-identity §5.12). A fix a fix run made adds `proof`'s two lines; a fix by
 * hand, whose `proof` is null, keeps the two lines.
 */
export function renderFateComment(
  finding: PrFinding,
  runId: string,
  proof: FixRunProof | null,
): string | null {
  const latest = finding.history.at(-1);
  if (latest === undefined || latest.fate !== finding.fate) return null;
  const { landed } = finding;
  const fixedBy =
    landed !== null && landed.status === "found"
      ? `${landed.commit.slice(0, 7)} on ${withoutMentions(landed.branch)}`
      : null;
  const second =
    latest.fate === "fixed"
      ? `Fixed by ${fixedBy ?? latest.commit.slice(0, 7)} (${latest.pathClasses.join(", ")}) · ${withoutMentions(runId)} ${finding.id}`
      : latest.fate === "dismissed"
        ? `Reason: ${withoutMentions(onOneLine(latest.verdict.why))}`
        : `Taken over by ${codeSpan(latest.to)}`;
  const first = `${finding.id} ${finding.fate} — ${findingLocation(finding)} — ${withoutMentions(onOneLine(finding.message))}`;
  const proven = latest.fate === "fixed" && proof !== null ? proofLines(proof) : [];
  return [first, second, ...proven].join("\n");
}

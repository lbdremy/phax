/**
 * No review, authoring, decide or revise session is granted a bare `git` (spec run-state-truth,
 * ac-review-git): any git its policy grants is exactly `git log`, `git diff`, `git show`,
 * `git status`, `git ls-files` and `git blame`. Acceptance test of phase-08, which passes it.
 *
 * The use cases expose no entry for the policy they hand their sessions, so each is built here as
 * the use case builds it: `resolveReviewSecurityPolicy` alone (decide, revise, the decide-verdicts
 * session), with `CODE_REVIEW_AGENT_COMMANDS` in place of its commands (code review, compliance
 * review), or with the authoring commands appended (authoring).
 *
 * Today `resolveReviewSecurityPolicy` grants `git`, a prefix that admits every git subcommand.
 */
import { describe, expect, it } from "vitest";
import {
  authoringAgentCommands,
  CODE_REVIEW_AGENT_COMMANDS,
} from "../../../src/domain/security/agentCommands.js";
import { resolveReviewSecurityPolicy } from "../../../src/domain/security/resolveReviewPolicy.js";
import type { SecurityMode, SecurityPolicy } from "../../../src/domain/security/types.js";
import type { ResolvedSecurityConfig } from "../../../src/schemas/securityConfig.js";

/** The git subcommands a review-like session may be granted, and nothing else of git. */
const READ_ONLY_GIT = [
  "git log",
  "git diff",
  "git show",
  "git status",
  "git ls-files",
  "git blame",
] as const;

const WORKTREE = "/work/tree";

const config = (profile: SecurityMode): ResolvedSecurityConfig => ({
  profile,
  filesystem: { allowRead: [], allowWrite: [] },
  network: { profile: "provider-only" },
  mcp: { mode: "disabled", allow: [] },
  agentCommands: ["pnpm test"],
});

/** Every review-like session's policy under `mode`, by the session it is handed to. */
function sessionPolicies(mode: SecurityMode): ReadonlyArray<readonly [string, SecurityPolicy]> {
  const base = resolveReviewSecurityPolicy({
    mode,
    worktreePath: WORKTREE,
    config: config(mode),
  });
  const authoring = authoringAgentCommands({
    kind: "plan",
    architectureProvider: true,
    assignmentBounds: true,
  });
  return [
    ["decide, revise and decide-verdicts", base],
    [
      "code review and compliance review",
      { ...base, agentCommands: [...CODE_REVIEW_AGENT_COMMANDS] },
    ],
    ["authoring", { ...base, agentCommands: [...base.agentCommands, ...authoring] }],
  ];
}

/** The commands of `agentCommands` that are git: `git` itself or a `git <subcommand>`. */
const gitEntries = (agentCommands: readonly string[]): readonly string[] =>
  agentCommands.filter((command) => command === "git" || command.startsWith("git "));

describe("no review-like session is granted a bare git", () => {
  // ac-review-git
  it.fails("grants no review, authoring, decide or revise session git alone, and any git only as the six named subcommands", () => {
    for (const mode of ["secure", "unsafe"] as const) {
      for (const [session, policy] of sessionPolicies(mode)) {
        const label = `${session} (${mode})`;
        expect(policy.agentCommands, label).not.toContain("git");
        for (const entry of gitEntries(policy.agentCommands)) {
          expect(READ_ONLY_GIT, `${label}: ${entry}`).toContain(entry);
        }
      }
    }
  });
});

// Acceptance tests for the positioning store once phax has two names: the
// title and the person pitch for phax.run, the reworded agent pitch, the
// exact-string factory exception, "verified code" that names its checks, no
// "proven", and a place that drifts from its text. Every test is marked
// `it.fails` until the store implements these rules; the texts are copied from
// the spec here, never imported from the store, because the store's values are
// what the tests judge.
import { describe, expect, it } from "vitest";
import {
  AGENT_PITCH,
  checkPitches,
  checkProven,
  checkRejectedNames,
  checkVerifiedAgainst,
  PERSON_PITCH,
  TITLE,
  type PageText,
  type Place,
} from "../../../site/build/positioning.js";

const SPEC_TITLE = "Build your software factory with phax.";

const SPEC_PERSON_PITCH =
  "phax is the backbone of your software factory: it drives your AI coding agents (Claude Code, OpenAI Codex, Mistral Vibe) phase by phase through your project's own checks. You approve the plan, it ships verified code, and you keep the whole memory. Every phase passed your gates, every file is accounted for, every finding has a fate: facts, not claims.";

const SPEC_AGENT_PITCH =
  "phax is verified delegation for AI coding agents: delegate a change to a coding agent and get results you can verify.";

const OLD_PERSON_PITCH =
  "phax is verified delegation for AI coding agents: hand work to Claude Code, OpenAI Codex or Mistral Vibe and get back facts, not claims. Every phase passed your checks, every file is accounted for, every finding has a fate, and the history stays in Git.";

/** A finding is one `✗ …` line naming the place and what it says wrong. */
function expectFinding(finding: string | undefined, ...parts: ReadonlyArray<string>): void {
  expect(finding).toBeDefined();
  expect(finding?.startsWith("✗ ")).toBe(true);
  for (const part of parts) expect(finding).toContain(part);
}

describe("the store's texts", () => {
  it.fails("holds the title and the person pitch word for word (ac-person-places)", () => {
    expect(TITLE).toBe(SPEC_TITLE);
    expect(PERSON_PITCH).toBe(SPEC_PERSON_PITCH);
  });

  it.fails("holds the reworded agent pitch, without 'another' (ac-agent-pitch)", () => {
    expect(AGENT_PITCH).toBe(SPEC_AGENT_PITCH);
    expect(AGENT_PITCH).not.toContain("another");
  });
});

describe("checkVerifiedAgainst", () => {
  it.fails("reports 'verified code' in a paragraph naming neither your checks nor your gates (ac-verified-against)", () => {
    const bare: PageText = {
      label: "phax.run /developers",
      paragraphs: ["Acme Widgets ships verified code every week."],
    };
    const findings = checkVerifiedAgainst([bare]);
    expect(findings).toHaveLength(1);
    expectFinding(
      findings[0],
      "phax.run /developers",
      "Acme Widgets ships verified code every week.",
    );

    expect(
      checkVerifiedAgainst([{ label: "phax.run home", paragraphs: [SPEC_PERSON_PITCH] }]),
    ).toEqual([]);
    expect(
      checkVerifiedAgainst([
        {
          label: "phax.run /developers",
          paragraphs: ["Acme Widgets ships verified code: every phase passed your gates."],
        },
      ]),
    ).toEqual([]);
  });
});

describe("checkProven", () => {
  it.fails("reports the whole word 'proven', never 'Provenance' (ac-no-proven)", () => {
    const findings = checkProven([
      { label: "phax.run /tech-leads", paragraphs: ["Acme Widgets runs proven code."] },
    ]);
    expect(findings).toHaveLength(1);
    expectFinding(findings[0], "phax.run /tech-leads", "proven");

    expect(checkProven([{ label: "phax.run home", paragraphs: [SPEC_PERSON_PITCH] }])).toEqual([]);
    expect(
      checkProven([
        { label: "phax.run /tech-leads", paragraphs: ["Provenance stays in the repository."] },
      ]),
    ).toEqual([]);
  });
});

describe("checkRejectedNames", () => {
  it.fails("lets 'software factory' pass inside the exact title and person pitch only, and 'harness' never (ac-rejected)", () => {
    expect(
      checkRejectedNames([{ label: "phax.run home", reader: "title", text: SPEC_TITLE }]),
    ).toEqual([]);
    expect(
      checkRejectedNames([{ label: "README.md", reader: "person", text: SPEC_PERSON_PITCH }]),
    ).toEqual([]);

    const factory = checkRejectedNames([
      {
        label: "phax.run /developers",
        reader: "name",
        text: "phax is a software factory for Acme Widgets.",
      },
    ]);
    expect(factory).toHaveLength(1);
    expectFinding(factory[0], "phax.run /developers", "software factory");

    const harness = checkRejectedNames([
      {
        label: "docs/comparisons/spec-kit-vs-phax.md",
        reader: "name",
        text: "phax is a harness for verified delegation.",
      },
    ]);
    expect(harness).toHaveLength(1);
    expectFinding(harness[0], "docs/comparisons/spec-kit-vs-phax.md", "harness");

    const mixed = checkRejectedNames([
      {
        label: "phax.run /delegation",
        reader: "name",
        text: `${SPEC_TITLE} phax is a software factory for Acme Widgets.`,
      },
    ]);
    expect(mixed).toHaveLength(1);
    expectFinding(mixed[0], "phax.run /delegation", "software factory");
  });
});

describe("checkPitches", () => {
  it.fails("reports a person place or the phax.run home heading that drifts from its text (ac-drift)", () => {
    const oldPitch = checkPitches([
      { label: "package.json", reader: "person", text: OLD_PERSON_PITCH },
    ]);
    expect(oldPitch).toHaveLength(1);
    expectFinding(oldPitch[0], "package.json");

    const heading = checkPitches([
      { label: "phax.run home", reader: "title", text: "Build your factory with phax." },
    ]);
    expect(heading).toHaveLength(1);
    expectFinding(heading[0], "phax.run home");

    const sound: ReadonlyArray<Place> = [
      { label: "package.json", reader: "person", text: SPEC_PERSON_PITCH },
      { label: "phax.run home", reader: "title", text: SPEC_TITLE },
    ];
    expect(checkPitches(sound)).toEqual([]);
  });
});

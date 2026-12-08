/**
 * What a resume runs with (src/domain/resumeRecorded.ts, spec run-state-truth §5.3, §5.5, §5.6,
 * §5.9): the recorded mode always, drift warned whenever the configuration's profile differs
 * (`isolated` included); the recorded priority without a flag, drift warned only for a
 * `model-routing` source; a flag equal to the recorded list changes nothing, and one that differs
 * becomes the priority with source `flag`, owed to run-status.json.
 *
 * The mode table and the priority table each give their expected answer per row; the whole
 * product of the two is then checked row by row, so neither answer depends on the other's inputs.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type ResumeRecorded,
  resumeRecorded,
  type ResumeRecordedInput,
} from "../../src/domain/resumeRecorded.js";
import type { NonEmptyArray } from "../../src/domain/routing/priorityOverride.js";
import type { ProviderId } from "../../src/domain/routing/types.js";
import type { SecurityMode } from "../../src/domain/security/types.js";
import type { RecordedPriority, RecordedSecurity } from "../../src/schemas/status.js";

type ModeDrift = NonNullable<ResumeRecorded["modeDrift"]>;
type PriorityDrift = NonNullable<ResumeRecorded["priorityDrift"]>;
type PriorityReplaced = NonNullable<ResumeRecorded["priorityReplaced"]>;

const RECORDED: NonEmptyArray<ProviderId> = ["claude-code", "codex-cli"];
const EDITED: NonEmptyArray<ProviderId> = ["codex-cli", "claude-code"];
const GIVEN: NonEmptyArray<ProviderId> = ["mistral-vibe", "claude-code"];

// ── The mode: recorded mode × its source × the configuration's profile ───────────────────────────

interface ModeRow {
  readonly recorded: RecordedSecurity;
  readonly profile: SecurityMode;
  readonly modeDrift: ModeDrift | null;
}

const MODE_ROWS: ReadonlyArray<ModeRow> = [
  { recorded: { mode: "secure", source: "flag" }, profile: "secure", modeDrift: null },
  {
    recorded: { mode: "secure", source: "flag" },
    profile: "unsafe",
    modeDrift: { recorded: "secure", current: "unsafe" },
  },
  {
    recorded: { mode: "secure", source: "flag" },
    profile: "isolated",
    modeDrift: { recorded: "secure", current: "isolated" },
  },
  { recorded: { mode: "secure", source: "config" }, profile: "secure", modeDrift: null },
  {
    recorded: { mode: "secure", source: "config" },
    profile: "unsafe",
    modeDrift: { recorded: "secure", current: "unsafe" },
  },
  {
    recorded: { mode: "secure", source: "config" },
    profile: "isolated",
    modeDrift: { recorded: "secure", current: "isolated" },
  },
  {
    recorded: { mode: "unsafe", source: "flag" },
    profile: "secure",
    modeDrift: { recorded: "unsafe", current: "secure" },
  },
  { recorded: { mode: "unsafe", source: "flag" }, profile: "unsafe", modeDrift: null },
  {
    recorded: { mode: "unsafe", source: "flag" },
    profile: "isolated",
    modeDrift: { recorded: "unsafe", current: "isolated" },
  },
  {
    recorded: { mode: "unsafe", source: "config" },
    profile: "secure",
    modeDrift: { recorded: "unsafe", current: "secure" },
  },
  { recorded: { mode: "unsafe", source: "config" }, profile: "unsafe", modeDrift: null },
  {
    recorded: { mode: "unsafe", source: "config" },
    profile: "isolated",
    modeDrift: { recorded: "unsafe", current: "isolated" },
  },
];

// ── The priority: recorded source × model-routing.json's list × the resume's flag ────────────────

type Routing = "same" | "edited";
type Flag = "absent" | "equal" | "different";

interface PriorityRow {
  readonly source: RecordedPriority["source"];
  readonly routing: Routing;
  readonly flag: Flag;
  readonly providerPriority: RecordedPriority;
  readonly priorityToRecord: NonEmptyArray<ProviderId> | null;
  readonly priorityDrift: PriorityDrift | null;
  readonly priorityReplaced: PriorityReplaced | null;
}

const kept = (source: RecordedPriority["source"]): RecordedPriority => ({
  providers: RECORDED,
  source,
});
const drift: PriorityDrift = { recorded: RECORDED, current: EDITED };
const replacedBy = {
  providerPriority: { providers: GIVEN, source: "flag" },
  priorityToRecord: GIVEN,
  priorityDrift: null,
  priorityReplaced: { given: GIVEN, replaced: RECORDED },
} as const;
const nothingOwed = { priorityToRecord: null, priorityReplaced: null } as const;

const PRIORITY_ROWS: ReadonlyArray<PriorityRow> = [
  // Recorded from the flag `phax run` was given: model-routing.json is never drift.
  {
    source: "flag",
    routing: "same",
    flag: "absent",
    providerPriority: kept("flag"),
    priorityDrift: null,
    ...nothingOwed,
  },
  {
    source: "flag",
    routing: "same",
    flag: "equal",
    providerPriority: kept("flag"),
    priorityDrift: null,
    ...nothingOwed,
  },
  { source: "flag", routing: "same", flag: "different", ...replacedBy },
  {
    source: "flag",
    routing: "edited",
    flag: "absent",
    providerPriority: kept("flag"),
    priorityDrift: null,
    ...nothingOwed,
  },
  {
    source: "flag",
    routing: "edited",
    flag: "equal",
    providerPriority: kept("flag"),
    priorityDrift: null,
    ...nothingOwed,
  },
  { source: "flag", routing: "edited", flag: "different", ...replacedBy },
  // Recorded from model-routing.json: an edited list is drift, kept unless a flag replaces it.
  {
    source: "model-routing",
    routing: "same",
    flag: "absent",
    providerPriority: kept("model-routing"),
    priorityDrift: null,
    ...nothingOwed,
  },
  {
    source: "model-routing",
    routing: "same",
    flag: "equal",
    providerPriority: kept("model-routing"),
    priorityDrift: null,
    ...nothingOwed,
  },
  { source: "model-routing", routing: "same", flag: "different", ...replacedBy },
  {
    source: "model-routing",
    routing: "edited",
    flag: "absent",
    providerPriority: kept("model-routing"),
    priorityDrift: drift,
    ...nothingOwed,
  },
  {
    source: "model-routing",
    routing: "edited",
    flag: "equal",
    providerPriority: kept("model-routing"),
    priorityDrift: drift,
    ...nothingOwed,
  },
  { source: "model-routing", routing: "edited", flag: "different", ...replacedBy },
];

const ROUTING: { readonly [R in Routing]: NonEmptyArray<ProviderId> } = {
  same: RECORDED,
  edited: EDITED,
};
const FLAG: { readonly [F in Flag]: NonEmptyArray<ProviderId> | undefined } = {
  absent: undefined,
  equal: RECORDED,
  different: GIVEN,
};

const ROWS = MODE_ROWS.flatMap((mode) =>
  PRIORITY_ROWS.map((priority) => ({
    name: `${mode.recorded.mode} from ${mode.recorded.source}, profile ${mode.profile}; priority from ${priority.source}, routing ${priority.routing}, flag ${priority.flag}`,
    mode,
    priority,
  })),
);

describe("resumeRecorded", () => {
  it("covers every combination of the two tables", () => {
    expect(ROWS).toHaveLength(4 * 3 * 2 * 2 * 3);
  });

  it.each(ROWS)("$name", ({ mode, priority }) => {
    const input: ResumeRecordedInput = {
      recordedSecurity: mode.recorded,
      recordedPriority: { providers: RECORDED, source: priority.source },
      configProfile: mode.profile,
      routingPriority: ROUTING[priority.routing],
      flagPriority: FLAG[priority.flag],
    };

    expect(resumeRecorded(input)).toEqual({
      security: mode.recorded,
      providerPriority: priority.providerPriority,
      priorityToRecord: priority.priorityToRecord,
      modeDrift: mode.modeDrift,
      priorityDrift: priority.priorityDrift,
      priorityReplaced: priority.priorityReplaced,
    });
  });
});

// ── The recorded mode is the mode, whatever the configuration says, and never isolated ───────────

const providerId = fc.constantFrom<ProviderId>("claude-code", "mistral-vibe", "codex-cli");
const providerList: fc.Arbitrary<NonEmptyArray<ProviderId>> = fc
  .uniqueArray(providerId, { minLength: 1, maxLength: 3 })
  .map(([first, ...rest]) => [first ?? "claude-code", ...rest]);

const inputs: fc.Arbitrary<ResumeRecordedInput> = fc.record({
  recordedSecurity: fc.record({
    mode: fc.constantFrom<RecordedSecurity["mode"]>("secure", "unsafe"),
    source: fc.constantFrom<RecordedSecurity["source"]>("flag", "config"),
  }),
  recordedPriority: fc.record({
    providers: providerList,
    source: fc.constantFrom<RecordedPriority["source"]>("flag", "model-routing"),
  }),
  configProfile: fc.constantFrom<SecurityMode>("secure", "unsafe", "isolated"),
  routingPriority: providerList,
  flagPriority: fc.option(providerList, { nil: undefined }),
});

const PROPERTY_SEED = 20_261_208;

describe("resumeRecorded — the recorded mode (property)", () => {
  it("is the effective mode for every configuration profile, never isolated", () => {
    fc.assert(
      fc.property(inputs, (input) => {
        const answer = resumeRecorded(input);
        expect(answer.security).toEqual(input.recordedSecurity);
        expect(answer.security.mode).not.toBe("isolated");
        expect(answer.modeDrift === null).toBe(input.configProfile === input.recordedSecurity.mode);
      }),
      { seed: PROPERTY_SEED, numRuns: 500 },
    );
  });
});

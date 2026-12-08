/**
 * What a resume runs with (src/domain/resumeRecorded.ts, spec run-state-truth §5.3, §5.5, §5.6,
 * §5.9): the recorded mode always, drift warned when the configuration's profile changed since the
 * run started to another mode than the recorded one (`isolated` included), never when nothing
 * changed; the recorded priority without a flag, drift warned only for a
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

// ── The mode: recorded mode × its source × the snapshot's profile × the configuration's now ──────

interface ModeRow {
  readonly recorded: RecordedSecurity;
  /** The profile the run's snapshot gave before the resume; null for a run with no snapshot. */
  readonly snapshot: SecurityMode | null;
  readonly profile: SecurityMode;
  readonly modeDrift: ModeDrift | null;
}

/** The file the rows' configuration sets its profile in. */
const FILE = "phax.local.json";

const drifted = (recorded: RecordedSecurity["mode"], current: SecurityMode): ModeDrift => ({
  recorded,
  current,
  file: FILE,
});

const MODE_ROWS: ReadonlyArray<ModeRow> = [
  // Nothing changed since the run started: never drift, whatever the recorded mode's source.
  {
    recorded: { mode: "secure", source: "flag" },
    snapshot: "secure",
    profile: "secure",
    modeDrift: null,
  },
  {
    recorded: { mode: "secure", source: "flag" },
    snapshot: "unsafe",
    profile: "unsafe",
    modeDrift: null,
  },
  {
    recorded: { mode: "secure", source: "flag" },
    snapshot: "isolated",
    profile: "isolated",
    modeDrift: null,
  },
  {
    recorded: { mode: "unsafe", source: "flag" },
    snapshot: "secure",
    profile: "secure",
    modeDrift: null,
  },
  {
    recorded: { mode: "secure", source: "config" },
    snapshot: "secure",
    profile: "secure",
    modeDrift: null,
  },
  {
    recorded: { mode: "unsafe", source: "config" },
    snapshot: "unsafe",
    profile: "unsafe",
    modeDrift: null,
  },
  // The configuration changed since the run started, to another mode than the recorded one.
  {
    recorded: { mode: "secure", source: "flag" },
    snapshot: "secure",
    profile: "unsafe",
    modeDrift: drifted("secure", "unsafe"),
  },
  {
    recorded: { mode: "secure", source: "flag" },
    snapshot: "secure",
    profile: "isolated",
    modeDrift: drifted("secure", "isolated"),
  },
  {
    recorded: { mode: "secure", source: "flag" },
    snapshot: "unsafe",
    profile: "isolated",
    modeDrift: drifted("secure", "isolated"),
  },
  {
    recorded: { mode: "unsafe", source: "flag" },
    snapshot: "unsafe",
    profile: "secure",
    modeDrift: drifted("unsafe", "secure"),
  },
  {
    recorded: { mode: "secure", source: "config" },
    snapshot: "secure",
    profile: "unsafe",
    modeDrift: drifted("secure", "unsafe"),
  },
  {
    recorded: { mode: "secure", source: "config" },
    snapshot: "secure",
    profile: "isolated",
    modeDrift: drifted("secure", "isolated"),
  },
  {
    recorded: { mode: "unsafe", source: "config" },
    snapshot: "unsafe",
    profile: "secure",
    modeDrift: drifted("unsafe", "secure"),
  },
  // The configuration changed back to the recorded mode: nothing to warn about.
  {
    recorded: { mode: "secure", source: "flag" },
    snapshot: "unsafe",
    profile: "secure",
    modeDrift: null,
  },
  {
    recorded: { mode: "unsafe", source: "flag" },
    snapshot: "secure",
    profile: "unsafe",
    modeDrift: null,
  },
  // No snapshot: the recorded mode is what the configuration said only when it gave it.
  {
    recorded: { mode: "secure", source: "config" },
    snapshot: null,
    profile: "secure",
    modeDrift: null,
  },
  {
    recorded: { mode: "secure", source: "config" },
    snapshot: null,
    profile: "unsafe",
    modeDrift: drifted("secure", "unsafe"),
  },
  {
    recorded: { mode: "unsafe", source: "config" },
    snapshot: null,
    profile: "isolated",
    modeDrift: drifted("unsafe", "isolated"),
  },
  {
    recorded: { mode: "secure", source: "flag" },
    snapshot: null,
    profile: "unsafe",
    modeDrift: null,
  },
  {
    recorded: { mode: "unsafe", source: "flag" },
    snapshot: null,
    profile: "secure",
    modeDrift: null,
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
    name: `${mode.recorded.mode} from ${mode.recorded.source}, snapshot ${mode.snapshot ?? "none"}, profile ${mode.profile}; priority from ${priority.source}, routing ${priority.routing}, flag ${priority.flag}`,
    mode,
    priority,
  })),
);

describe("resumeRecorded", () => {
  it("covers every combination of the two tables", () => {
    expect(ROWS).toHaveLength(MODE_ROWS.length * 2 * 2 * 3);
  });

  it.each(ROWS)("$name", ({ mode, priority }) => {
    const input: ResumeRecordedInput = {
      recordedSecurity: mode.recorded,
      recordedPriority: { providers: RECORDED, source: priority.source },
      configProfile: mode.profile,
      configProfileFile: FILE,
      snapshotProfile: mode.snapshot,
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
  configProfileFile: fc.constantFrom<string | null>("phax.json", "phax.local.json", null),
  snapshotProfile: fc.constantFrom<SecurityMode | null>("secure", "unsafe", "isolated", null),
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
        // A warned drift names a profile other than the recorded mode, and the file that sets it.
        if (answer.modeDrift !== null) {
          expect(answer.modeDrift.current).not.toBe(input.recordedSecurity.mode);
          expect(answer.modeDrift.file).toBe(input.configProfileFile);
        }
      }),
      { seed: PROPERTY_SEED, numRuns: 500 },
    );
  });

  it("warns of no drift when the configuration says what its snapshot said", () => {
    fc.assert(
      fc.property(inputs, (input) => {
        const unchanged = { ...input, snapshotProfile: input.configProfile };
        expect(resumeRecorded(unchanged).modeDrift).toBeNull();
      }),
      { seed: PROPERTY_SEED, numRuns: 500 },
    );
  });
});

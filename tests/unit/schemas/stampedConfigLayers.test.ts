// phax.json as the stamped phax-config format, read through the bridge (spec
// stamped-phax-json §5.1, §5.3, §5.7, §5.15, §5.16, §5.17 and the §6 phax.json
// surface): a stamped document reads as current, a 0.47 one as pre-schema, a
// stamped one carrying `version` or stamped newer than this phax is refused, and
// the code link reads `code` in either shape. phax.local.json and the phax
// home's config.json as the stamped phax-user-overlay format (§5.2 and the §6
// overlay surface): a stamped overlay reads as current, one without `$schema`
// as pre-schema, and a local `$schema`, a stamped `version` and a newer stamp
// are refused.
import { readFileSync } from "node:fs";
import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { mergeConfigLayers } from "../../../src/domain/config/mergeLayers.js";
import {
  classifyConfigLayerStamp,
  currentSchemaUrl,
  readPhaxConfigCode,
  readPhaxConfigFile,
  readPhaxUserOverlayFile,
  type PhaxConfigRead,
  type PhaxUserOverlayRead,
} from "../../../src/schemas/persisted.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type PhaxConfig,
  type PhaxUserOverlay,
} from "../../../src/schemas/phaxConfig.js";
import { resolveRecordsConfig } from "../../../src/schemas/recordsConfig.js";
import { PHAX_RELEASE } from "../../../src/schemas/release.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";
import {
  DEFAULT_SECURITY_PROFILE,
  resolveSecurityConfig,
} from "../../../src/schemas/securityConfig.js";
import { parsePhaxConfig, parsePhaxUserOverlay } from "../../../packages/schemas/src/index.js";
import { parseCorpusFile } from "../../behaviourCorpus/corpus.js";

const FILE = "/work/garden/phax.json";

const PROFILES = {
  standard: {
    protectedPaths: [],
    beforeGate: [],
    steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
  },
};

// The spec's §6 phax.json, before and after.
const BEFORE = {
  $schema: "./phax.schema.json",
  version: 1,
  name: "garden",
  beforeGate: [],
  gateProfiles: PROFILES,
};

const AFTER = {
  $schema: currentSchemaUrl("phax-config"),
  name: "garden",
  beforeGate: [],
  gateProfiles: PROFILES,
};

/** The release one minor above this phax's. */
function nextMinor(release: string): string {
  const [major = 0, minor = 0] = release.split(".").map(Number);
  return `${String(major)}.${String(minor + 1)}.0`;
}

const NEWER = { ...AFTER, $schema: schemaUrl("phax-config", nextMinor(PHAX_RELEASE)) };

function refusalOf(result: Result.Result<unknown, { readonly message: string }>): string {
  if (Result.isSuccess(result)) throw new Error("expected a refusal");
  return result.failure.message;
}

describe("readPhaxConfigFile", () => {
  it("reads the §6 after example as the current shape, without its $schema", () => {
    const { $schema: _schema, ...value } = AFTER;
    expect(readPhaxConfigFile(FILE, AFTER)).toEqual(
      Result.succeed({
        shape: "current",
        value: {
          ...value,
          gateProfiles: {
            standard: {
              ...PROFILES.standard,
              steps: [{ ...PROFILES.standard.steps[0], output: "log" }],
            },
          },
        },
      }),
    );
  });

  it("reads the §6 before example as the pre-schema shape, in its frozen shape", () => {
    const read = Result.getOrThrow(readPhaxConfigFile(FILE, BEFORE));
    expect(read.shape).toBe("pre-schema");
    expect(read.value).toMatchObject({ $schema: "./phax.schema.json", version: 1, name: "garden" });
  });

  it("refuses a current stamp carrying version, naming the file and version", () => {
    const message = refusalOf(readPhaxConfigFile(FILE, { ...AFTER, version: 1 }));
    expect(message.startsWith(FILE)).toBe(true);
    expect(message).toContain("version");
  });

  it("refuses a stamp one minor above this phax as newer, saying to upgrade", () => {
    const result = readPhaxConfigFile(FILE, NEWER);
    expect(Result.isFailure(result) && result.failure.reason).toBe("newer-release");
    const message = refusalOf(result);
    expect(message.startsWith(FILE)).toBe(true);
    expect(message).toContain(`phax.json ${nextMinor(PHAX_RELEASE)} is newer than this phax`);
    expect(message).toContain("upgrade phax");
  });

  it.each(["0.0.0", "0.20.0", "0.47.0"])(
    "refuses a stamp of its own format at %s, where no shape is known, as the package does",
    (release) => {
      const input = { ...AFTER, $schema: schemaUrl("phax-config", release) };
      const message = refusalOf(readPhaxConfigFile(FILE, input));
      expect(message.startsWith(FILE)).toBe(true);
      expect(message).toContain(`no phax-config shape is known at that release`);
      expect(message).toContain(`"$schema" to "${currentSchemaUrl("phax-config")}"`);
      expect(parsePhaxConfig(input).ok).toBe(false);
      expect(refusalOf(readPhaxConfigCode(FILE, input))).toContain("no phax-config shape");
    },
  );

  it("reads a phax.json stamped 0.48.0 through its frozen shape, as the current value", () => {
    const frozen = { ...AFTER, $schema: schemaUrl("phax-config", "0.48.0") };
    expect(readPhaxConfigFile(FILE, frozen)).toEqual(readPhaxConfigFile(FILE, AFTER));
    expect(Result.getOrThrow(readPhaxConfigFile(FILE, frozen)).shape).toBe("current");
    expect(classifyConfigLayerStamp("phax-config", FILE, frozen)).toEqual(Result.succeed("older"));
    expect(classifyConfigLayerStamp("phax-config", FILE, AFTER)).toEqual(Result.succeed("current"));
  });

  it("refuses do in a phax.json stamped 0.48.0, whose shape has no do, naming phax schema upgrade", () => {
    const frozen = { ...AFTER, $schema: schemaUrl("phax-config", "0.48.0"), do: { maxFiles: 3 } };
    const message = refusalOf(readPhaxConfigFile(FILE, frozen));
    expect(message.startsWith(FILE)).toBe(true);
    // The key, the stamp the file has, the stamp that takes the key, and the remedy.
    const [problem, help] = message.split("\n");
    expect(problem).toContain("`do`");
    expect(problem).toContain("0.48.0");
    expect(problem).toContain(currentSchemaUrl("phax-config"));
    expect(help).toBe("help: run `phax schema upgrade` to restamp it, then commit `phax.json`");
  });

  it("refuses do beside another problem in a phax.json stamped 0.48.0 the frozen way", () => {
    const frozen = {
      ...AFTER,
      $schema: schemaUrl("phax-config", "0.48.0"),
      do: { maxFiles: 3 },
      name: 7,
    };
    const message = refusalOf(readPhaxConfigFile(FILE, frozen));
    expect(message).toContain("do: is unexpected");
    expect(message).toContain("name:");
    expect(message).not.toContain("phax schema upgrade");
  });

  it("reads do.maxFiles at the current stamp, and refuses one below 1, fractional or with another key", () => {
    const read = Result.getOrThrow(readPhaxConfigFile(FILE, { ...AFTER, do: { maxFiles: 3 } }));
    expect(read.shape === "current" && read.value.do).toEqual({ maxFiles: 3 });
    for (const value of [{ maxFiles: 0 }, { maxFiles: -1 }, { maxFiles: 2.5 }, {}]) {
      expect(refusalOf(readPhaxConfigFile(FILE, { ...AFTER, do: value }))).toContain(
        "do.maxFiles:",
      );
    }
    expect(
      refusalOf(readPhaxConfigFile(FILE, { ...AFTER, do: { maxFiles: 3, maxLines: 10 } })),
    ).toContain("do.maxLines: is unexpected");
  });

  it("reads a phax.json stamped 0.51.0 through its frozen shape, as the current value", () => {
    const frozen = { ...AFTER, $schema: schemaUrl("phax-config", "0.51.0"), do: { maxFiles: 3 } };
    const current = { ...AFTER, do: { maxFiles: 3 } };
    expect(readPhaxConfigFile(FILE, frozen)).toEqual(readPhaxConfigFile(FILE, current));
    expect(Result.getOrThrow(readPhaxConfigFile(FILE, frozen)).shape).toBe("current");
    expect(classifyConfigLayerStamp("phax-config", FILE, frozen)).toEqual(Result.succeed("older"));
  });

  it.each(["0.48.0", "0.51.0"])(
    "refuses finishes in a phax.json stamped %s, naming phax schema upgrade",
    (release) => {
      const frozen = {
        ...AFTER,
        $schema: schemaUrl("phax-config", release),
        finishes: { light: { publish: "none" } },
      };
      const message = refusalOf(readPhaxConfigFile(FILE, frozen));
      expect(message.startsWith(FILE)).toBe(true);
      const [problem, help] = message.split("\n");
      expect(problem).toContain("`finishes`");
      expect(problem).toContain(`stamped ${release}`);
      expect(problem).toContain(currentSchemaUrl("phax-config"));
      expect(help).toBe("help: run `phax schema upgrade` to restamp it, then commit `phax.json`");
    },
  );

  it("refuses do and finishes together in a phax.json stamped 0.48.0, naming both", () => {
    const frozen = {
      ...AFTER,
      $schema: schemaUrl("phax-config", "0.48.0"),
      do: { maxFiles: 3 },
      finishes: { light: { publish: "none" } },
    };
    const [problem] = refusalOf(readPhaxConfigFile(FILE, frozen)).split("\n");
    expect(problem).toContain("the keys `do` and `finishes`");
  });

  it("reads finishes at the current stamp, and refuses a bad level, a foreign key or an empty finish", () => {
    const finishes = {
      light: { complianceReview: false, codeReview: false, publish: "none" },
      full: { codeReview: true, publish: "pull-request" },
    };
    const read = Result.getOrThrow(readPhaxConfigFile(FILE, { ...AFTER, finishes }));
    expect(read.shape === "current" && read.value.finishes).toEqual(finishes);
    expect(
      refusalOf(readPhaxConfigFile(FILE, { ...AFTER, finishes: { light: { publish: "merge" } } })),
    ).toContain("finishes.light.publish:");
    expect(
      refusalOf(readPhaxConfigFile(FILE, { ...AFTER, finishes: { light: { gate: "quick" } } })),
    ).toContain("finishes.light.gate: is unexpected");
    expect(refusalOf(readPhaxConfigFile(FILE, { ...AFTER, finishes: { light: {} } }))).toContain(
      'finishes.light: declare "complianceReview", "codeReview" or "publish"',
    );
  });
});

describe("readPhaxConfigCode", () => {
  it("reads code in either shape, and null without it", () => {
    const code = { root: "../garden-app" };
    expect(readPhaxConfigCode(FILE, { ...AFTER, code })).toEqual(Result.succeed(code));
    expect(readPhaxConfigCode(FILE, { ...BEFORE, code })).toEqual(Result.succeed(code));
    expect(readPhaxConfigCode(FILE, AFTER)).toEqual(Result.succeed(null));
    expect(readPhaxConfigCode(FILE, BEFORE)).toEqual(Result.succeed(null));
  });

  it("refuses a newer stamp, with or without code", () => {
    for (const input of [NEWER, { ...NEWER, code: { root: "../garden-app" } }]) {
      const result = readPhaxConfigCode(FILE, input);
      expect(Result.isFailure(result) && result.failure.reason).toBe("newer-release");
      expect(refusalOf(result)).toContain("upgrade phax");
    }
  });

  it("refuses a stamp of another format", () => {
    const input = { ...AFTER, $schema: currentSchemaUrl("phax-plan"), code: { root: "app" } };
    expect(refusalOf(readPhaxConfigCode(FILE, input))).toContain("names no phax-config shape");
  });
});

// ── ac-same-keys ──────────────────────────────────────────────────────────

/** The project layer loadConfig takes from a read: a 0.47 one without `version` and `$schema`. */
function projectLayer(read: PhaxConfigRead): PhaxConfig {
  if (read.shape === "current") return read.value;
  const { version: _version, $schema: _schema, ...value } = read.value;
  return value;
}

/** The pure merge and resolutions loadConfig applies to a project layer alone. */
function resolved(project: PhaxConfig): unknown {
  const config = mergeConfigLayers({ project });
  return {
    raw: config,
    security: resolveSecurityConfig(config.security, DEFAULT_SECURITY_PROFILE),
    publish: resolvePublishConfig(config.publish),
    complianceReview: resolveComplianceReviewConfig(config.review?.compliance),
    codeReview: resolveCodeReviewConfig(config.review?.code),
    authoring: resolveAuthoringConfig(config.authoring),
    records: resolveRecordsConfig(config.records),
  };
}

const corpusPath = new URL("../../behaviourCorpus/cases/formats/phax-config.json", import.meta.url);
const corpus = parseCorpusFile(readFileSync(corpusPath, "utf8"), corpusPath.pathname);
const preSchemaAccepted =
  "format" in corpus
    ? (corpus.shapes["pre-schema"] ?? []).filter((c) => c.expected?.ok === true)
    : [];

const decodeJsonObject = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Unknown));

describe("ac-same-keys: a 0.47 phax.json stamped and stripped of version resolves the same", () => {
  it("has pre-schema accepted cases to check", () => {
    expect(preSchemaAccepted.length).toBeGreaterThan(0);
  });

  it.each(preSchemaAccepted.map((c) => [c.name, c.input] as const))("%s", (_name, input) => {
    const { version: _version, $schema: _schema, ...keys } = decodeJsonObject(input);
    const stamped = { $schema: currentSchemaUrl("phax-config"), ...keys };

    const fromStamped = Result.getOrThrow(readPhaxConfigFile(FILE, stamped));
    expect(fromStamped.shape).toBe("current");
    const fromOriginal = Result.getOrThrow(readPhaxConfigFile(FILE, input));
    expect(fromOriginal.shape).toBe("pre-schema");

    expect(resolved(projectLayer(fromStamped))).toEqual(resolved(projectLayer(fromOriginal)));
  });
});

// ── phax-user-overlay ─────────────────────────────────────────────────────

const LOCAL = "/work/garden/phax.local.json";

// The spec's §6 overlay, before and after.
const OVERLAY_BEFORE = {
  publish: { auto: true },
  security: { agentCommands: ["pnpm vitest run"] },
};

const OVERLAY_AFTER = { $schema: currentSchemaUrl("phax-user-overlay"), ...OVERLAY_BEFORE };

describe("readPhaxUserOverlayFile", () => {
  it("reads the §6 after example as the current shape, without its $schema", () => {
    expect(readPhaxUserOverlayFile(LOCAL, OVERLAY_AFTER)).toEqual(
      Result.succeed({ shape: "current", value: OVERLAY_BEFORE }),
    );
  });

  it("reads the §6 before example, without $schema, as the pre-schema shape", () => {
    expect(readPhaxUserOverlayFile(LOCAL, OVERLAY_BEFORE)).toEqual(
      Result.succeed({ shape: "pre-schema", value: OVERLAY_BEFORE }),
    );
  });

  it("refuses an overlay whose $schema names a local file, naming the file and $schema", () => {
    const message = refusalOf(
      readPhaxUserOverlayFile(LOCAL, { ...OVERLAY_BEFORE, $schema: "./x.json" }),
    );
    expect(message.startsWith(LOCAL)).toBe(true);
    expect(message).toContain("$schema");
  });

  it("refuses a current stamp carrying version, naming the file and version", () => {
    const message = refusalOf(readPhaxUserOverlayFile(LOCAL, { ...OVERLAY_AFTER, version: 1 }));
    expect(message.startsWith(LOCAL)).toBe(true);
    expect(message).toContain("version");
  });

  it("refuses do, which phax.json alone accepts, as an unknown key", () => {
    const message = refusalOf(
      readPhaxUserOverlayFile(LOCAL, { ...OVERLAY_AFTER, do: { maxFiles: 3 } }),
    );
    expect(message.startsWith(LOCAL)).toBe(true);
    expect(message).toContain("do: is unexpected");
  });

  it("refuses a stamp one minor above this phax as newer, saying to upgrade", () => {
    const newer = {
      ...OVERLAY_BEFORE,
      $schema: schemaUrl("phax-user-overlay", nextMinor(PHAX_RELEASE)),
    };
    const result = readPhaxUserOverlayFile(LOCAL, newer);
    expect(Result.isFailure(result) && result.failure.reason).toBe("newer-release");
    const message = refusalOf(result);
    expect(message.startsWith(LOCAL)).toBe(true);
    expect(message).toContain(
      `configuration overlay ${nextMinor(PHAX_RELEASE)} is newer than this phax`,
    );
    expect(message).toContain("upgrade phax");
  });

  // The phase-03 deep property's counter-example (seed -655348792, path 1699:0:0) is the
  // 0.0.0 stamp with an empty body, which every overlay key being optional let phax read.
  it.each([
    { release: "0.0.0", body: {} },
    { release: "0.20.0", body: OVERLAY_AFTER },
    { release: "0.47.0", body: OVERLAY_AFTER },
  ])(
    "refuses a stamp of its own format at $release, where no shape is known, as the package does",
    ({ release, body }) => {
      const input = { ...body, $schema: schemaUrl("phax-user-overlay", release) };
      const message = refusalOf(readPhaxUserOverlayFile(LOCAL, input));
      expect(message.startsWith(LOCAL)).toBe(true);
      expect(message).toContain(`no phax-user-overlay shape is known at that release`);
      expect(message).toContain(`"$schema" to "${currentSchemaUrl("phax-user-overlay")}"`);
      expect(parsePhaxUserOverlay(input).ok).toBe(false);
    },
  );
});

/** The overlay loadConfig takes from a read: a 0.47 one as read, holding neither key. */
function overlayLayer(read: PhaxUserOverlayRead): PhaxUserOverlay {
  return read.value;
}

/** The pure merge and resolutions loadConfig applies to a project layer and a local overlay. */
function resolvedWithOverlay(project: PhaxConfig, localUser: PhaxUserOverlay): unknown {
  const config = mergeConfigLayers({ project, localUser });
  return {
    raw: config,
    security: resolveSecurityConfig(config.security, DEFAULT_SECURITY_PROFILE),
    publish: resolvePublishConfig(config.publish),
    complianceReview: resolveComplianceReviewConfig(config.review?.compliance),
    codeReview: resolveCodeReviewConfig(config.review?.code),
    authoring: resolveAuthoringConfig(config.authoring),
    records: resolveRecordsConfig(config.records),
  };
}

const overlayCorpusPath = new URL(
  "../../behaviourCorpus/cases/formats/phax-user-overlay.json",
  import.meta.url,
);
const overlayCorpus = parseCorpusFile(
  readFileSync(overlayCorpusPath, "utf8"),
  overlayCorpusPath.pathname,
);
const overlayPreSchemaAccepted =
  "format" in overlayCorpus
    ? (overlayCorpus.shapes["pre-schema"] ?? []).filter((c) => c.expected?.ok === true)
    : [];

describe("ac-same-keys: a 0.47 overlay, stamped, resolves the same over the same project layer", () => {
  const project = projectLayer(Result.getOrThrow(readPhaxConfigFile(FILE, AFTER)));

  it("has pre-schema accepted cases to check", () => {
    expect(overlayPreSchemaAccepted.length).toBeGreaterThan(0);
  });

  it.each(overlayPreSchemaAccepted.map((c) => [c.name, c.input] as const))("%s", (_name, input) => {
    const stamped = { $schema: currentSchemaUrl("phax-user-overlay"), ...decodeJsonObject(input) };

    const fromStamped = Result.getOrThrow(readPhaxUserOverlayFile(LOCAL, stamped));
    expect(fromStamped.shape).toBe("current");
    const fromOriginal = Result.getOrThrow(readPhaxUserOverlayFile(LOCAL, input));
    expect(fromOriginal.shape).toBe("pre-schema");

    expect(resolvedWithOverlay(project, overlayLayer(fromStamped))).toEqual(
      resolvedWithOverlay(project, overlayLayer(fromOriginal)),
    );
  });
});

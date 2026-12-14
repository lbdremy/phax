// phax.json as the stamped phax-config format, read through the bridge (spec
// stamped-phax-json §5.1, §5.3, §5.7, §5.15, §5.16, §5.17 and the §6 phax.json
// surface): a stamped document reads as current, a 0.47 one as pre-schema, a
// stamped one carrying `version` or stamped newer than this phax is refused, and
// the code link reads `code` in either shape.
import { readFileSync } from "node:fs";
import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { mergeConfigLayers } from "../../../src/domain/config/mergeLayers.js";
import {
  currentSchemaUrl,
  readPhaxConfigCode,
  readPhaxConfigFile,
  type PhaxConfigRead,
} from "../../../src/schemas/persisted.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type PhaxConfig,
} from "../../../src/schemas/phaxConfig.js";
import { resolveRecordsConfig } from "../../../src/schemas/recordsConfig.js";
import { PHAX_RELEASE } from "../../../src/schemas/release.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";
import {
  DEFAULT_SECURITY_PROFILE,
  resolveSecurityConfig,
} from "../../../src/schemas/securityConfig.js";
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

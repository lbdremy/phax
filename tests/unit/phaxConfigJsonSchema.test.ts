import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  getPhaxConfigJsonSchema,
  getPhaxUserOverlayJsonSchema,
} from "../../src/schemas/phaxConfig.js";
import { withoutAnnotations } from "../../packages/schemas/build/equivalence.js";
import { PhaxConfigPreSchemaSchema } from "../../src/schemas/history/phax-config/pre-schema.js";
import { PhaxUserOverlayPreSchemaSchema } from "../../src/schemas/history/phax-user-overlay/pre-schema.js";
import { editorJsonSchema } from "../../src/schemas/schemaUrl.js";

const SAFE_RECORDS_REMOTE = String.raw`^(?:https://|ssh://|git@[^\s:/]+:\S+$)`;

function findGateStepSchema(node: unknown): Record<string, unknown> | undefined {
  if (node === null || typeof node !== "object") return undefined;
  const record = node as Record<string, unknown>;
  const properties = record["properties"] as Record<string, unknown> | undefined;
  if (properties?.["output"] !== undefined) return record;
  for (const value of Object.values(record)) {
    if (value !== null && typeof value === "object") {
      const found = findGateStepSchema(value);
      if (found) return found;
    }
  }
  return undefined;
}

describe("getPhaxConfigJsonSchema", () => {
  it("returns a JSON-serializable object", () => {
    const schema = getPhaxConfigJsonSchema();
    expect(() => JSON.stringify(schema)).not.toThrow();
  });

  it("has properties for all required top-level fields", () => {
    const schema = getPhaxConfigJsonSchema() as Record<string, unknown>;
    const properties = schema["properties"] as Record<string, unknown>;
    expect(properties["$schema"]).toBeDefined();
    expect(properties["version"]).toBeUndefined();
    expect(properties["name"]).toBeDefined();
    expect(properties["state"]).toBeDefined();
    expect(properties["gateProfiles"]).toBeDefined();
  });

  it("lists all required top-level fields in required array", () => {
    const schema = getPhaxConfigJsonSchema() as Record<string, unknown>;
    const required = schema["required"] as string[];
    expect(Array.isArray(required)).toBe(true);
    for (const field of ["$schema", "name", "gateProfiles"]) {
      expect(required).toContain(field);
    }
    expect(required).not.toContain("state");
    expect(required).not.toContain("version");
  });

  it("lists output on a gate step with the closed enum and does not require it", () => {
    const schema = getPhaxConfigJsonSchema() as Record<string, unknown>;
    const stepSchema = findGateStepSchema(schema);
    expect(stepSchema).toBeDefined();
    const properties = stepSchema?.["properties"] as Record<string, unknown>;
    expect(properties["output"]).toMatchObject({ enum: ["log", "gate-report"] });
    const required = (stepSchema?.["required"] as string[] | undefined) ?? [];
    expect(required).not.toContain("output");
  });

  it("has exactly the contract's top-level properties in the project schema", () => {
    const schema = getPhaxConfigJsonSchema() as Record<string, unknown>;
    expect(Object.keys(schema["properties"] as object).toSorted()).toEqual(
      [
        "$schema",
        "name",
        "state",
        "agent",
        "commands",
        "fileReconciliation",
        "security",
        "publish",
        "brief",
        "planAuditor",
        "architecture",
        "acceptance",
        "review",
        "authoring",
        "beforeGate",
        "gateProfiles",
        "workspaces",
        "records",
        "assignments",
        "code",
        "protectedPaths",
      ].toSorted(),
    );
  });

  it("requires a top-level beforeGate and states each profile as an object with three required keys", () => {
    const schema: unknown = getPhaxConfigJsonSchema();
    expect(jsonKey(schema, "required")).toContain("beforeGate");
    const profile = jsonKey(
      jsonKey(jsonKey(jsonKey(schema, "properties"), "gateProfiles"), "patternProperties"),
      "",
    );
    expect(jsonKey(profile, "type")).toBe("object");
    const required = jsonKey(profile, "required");
    expect(new Set(Array.isArray(required) ? required : [])).toEqual(
      new Set(["protectedPaths", "beforeGate", "steps"]),
    );
  });

  it("restates the glob dialect for the globs bound, and says where assignments are accepted", () => {
    const text = JSON.stringify(getPhaxConfigJsonSchema());
    expect(text).toContain(
      "The files the bound covers, as globs: working-tree-root-relative POSIX paths, matched case-sensitively",
    );
    expect(text).toContain("Accepted in phax.json only");
  });

  it("has exactly the contract's top-level properties in the user schema", () => {
    const schema = getPhaxUserOverlayJsonSchema() as Record<string, unknown>;
    expect(Object.keys(schema["properties"] as object).toSorted()).toEqual(
      [
        "$schema",
        "state",
        "agent",
        "commands",
        "fileReconciliation",
        "security",
        "publish",
        "brief",
        "planAuditor",
        "architecture",
        "acceptance",
        "review",
        "authoring",
        "gateProfiles",
        "workspaces",
      ].toSorted(),
    );
    expect(Object.keys(schema["properties"] as object)).not.toContain("assignments");
    expect(Object.keys(schema["properties"] as object)).not.toContain("protectedPaths");
    expect(Object.keys(schema["properties"] as object)).not.toContain("code");
  });

  it.each([
    ["project", getPhaxConfigJsonSchema],
    ["user", getPhaxUserOverlayJsonSchema],
  ])(
    "describes the acceptance block in the %s schema: a required non-empty command, no other key",
    (_name, get) => {
      const schema = get() as Record<string, unknown>;
      const properties = schema["properties"] as Record<string, Record<string, unknown>>;
      expect(Object.keys(properties)).not.toContain("oracles");
      const acceptance = properties["acceptance"]!;
      expect(acceptance["description"]).toContain("acceptance provider");
      expect(Object.keys(acceptance["properties"] as object)).toEqual(["command"]);
      expect(acceptance["required"]).toEqual(["command"]);
      expect(acceptance["additionalProperties"]).toBe(false);
      const command = (acceptance["properties"] as Record<string, Record<string, unknown>>)[
        "command"
      ]!;
      expect(command["minLength"]).toBe(1);
      expect(command["description"]).toContain("acceptance request");
      expect(command["description"]).toContain("120 s");
    },
  );

  it("keeps the configured gate step surface to local, structural and product", () => {
    const stepSchema = findGateStepSchema(getPhaxConfigJsonSchema());
    expect(stepSchema).toBeDefined();
    const properties = stepSchema!["properties"] as Record<string, Record<string, unknown>>;
    const surface = properties["surface"]!;
    expect(surface["enum"]).toEqual(["local", "structural", "product"]);
  });

  it.each([
    ["project", getPhaxConfigJsonSchema],
    ["user", getPhaxUserOverlayJsonSchema],
  ])(
    "describes partial on a gate step in the %s schema: files and diff, at least one, no other key",
    (_name, get) => {
      const stepSchema = findGateStepSchema(get());
      expect(stepSchema).toBeDefined();
      const properties = stepSchema!["properties"] as Record<string, Record<string, unknown>>;
      const partial = properties["partial"]!;
      expect(partial).toBeDefined();
      expect(Object.keys(partial["properties"] as object).toSorted()).toEqual(["diff", "files"]);
      expect(partial["additionalProperties"]).toBe(false);
      expect(partial["anyOf"]).toEqual([{ required: ["files"] }, { required: ["diff"] }]);
      expect(partial["description"]).toContain("never runs them");
      const variants = partial["properties"] as Record<string, Record<string, unknown>>;
      expect(variants["files"]!["description"]).toContain("<files>");
      expect(variants["files"]!["minLength"]).toBe(1);
      expect(variants["diff"]!["description"]).toContain("no placeholder");
      expect(variants["diff"]!["minLength"]).toBe(1);
      expect((stepSchema!["required"] as string[]) ?? []).not.toContain("partial");
    },
  );

  // The committed phax.schema.json and phax.user.schema.json are the 0.47 shapes', which the
  // frozen modules keep; the stamped shapes are published as the phax-config and
  // phax-user-overlay formats instead. 0.47 stated no rule for a records remote; the frozen
  // module states its decoder's pattern, set aside here.
  it("commits root schema files equal to the ones the 0.47 shapes generate", () => {
    const root = new URL("../../", import.meta.url).pathname;
    const committed = JSON.parse(readFileSync(join(root, "phax.schema.json"), "utf8"));
    const committedUser = JSON.parse(readFileSync(join(root, "phax.user.schema.json"), "utf8"));
    expect(committed).toEqual(
      withoutRemotePattern(JSON.parse(JSON.stringify(editorJsonSchema(PhaxConfigPreSchemaSchema)))),
    );
    expect(committedUser).toEqual(
      JSON.parse(JSON.stringify(editorJsonSchema(PhaxUserOverlayPreSchemaSchema))),
    );
  });

  it("lists planAuditor.command as present, not required, with a description naming findings", () => {
    const schema = getPhaxConfigJsonSchema() as Record<string, unknown>;
    const properties = schema["properties"] as Record<string, unknown>;
    const planAuditor = properties["planAuditor"] as Record<string, unknown>;
    expect(planAuditor).toBeDefined();
    const required = (schema["required"] as string[] | undefined) ?? [];
    expect(required).not.toContain("planAuditor");
    const planAuditorDefs = planAuditor["properties"] as Record<string, unknown> | undefined;
    const command = (planAuditorDefs?.["command"] ?? planAuditor) as Record<string, unknown>;
    const planAuditorRequired = (planAuditor["required"] as string[] | undefined) ?? [];
    expect(planAuditorRequired).toContain("command");
    const desc = command["description"] as string | undefined;
    expect(typeof desc).toBe("string");
    expect(desc).toContain("findings");
  });

  it("has a description on gate step output naming the gate report shape and verdict rules", () => {
    const schema = getPhaxConfigJsonSchema() as Record<string, unknown>;
    const stepSchema = findGateStepSchema(schema);
    expect(stepSchema).toBeDefined();
    const properties = stepSchema?.["properties"] as Record<string, unknown>;
    const output = properties["output"] as Record<string, unknown>;
    const desc = output["description"] as string | undefined;
    expect(typeof desc).toBe("string");
    for (const token of [
      "gate-report",
      "$schema",
      "https://docs.phax.run/schemas/gate-report/",
      "outcome",
      "checked",
      "findings",
      "review",
      "checks-attempt-NN.report-SS.json",
      "Any finding fails the step whatever the exit code",
      "empty list passes on exit 0",
      "broken step",
    ]) {
      expect(desc, `missing token: ${token}`).toContain(token);
    }
    for (const token of ["diagnostics", "scope", "closed", "pending"]) {
      expect(desc, `unexpected token: ${token}`).not.toContain(token);
    }
  });
});

// Effect 4 writes the editor schemas in another form than Effect 3 did (inline
// definitions, no generated descriptions, keys reordered). Their contract is
// 0.35.0's: the same once each `$ref` is written in place, annotations are
// dropped and `required` is read as a set.
function contract(schema: unknown): unknown {
  const document = schema as Record<string, unknown>;
  const defs = (document["$defs"] ?? {}) as Record<string, unknown>;
  const inline = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(inline);
    if (node === null || typeof node !== "object") return node;
    const { $ref, ...rest } = node as Record<string, unknown>;
    const entries = Object.entries(rest)
      .filter(
        ([key, value]) =>
          key !== "$defs" && !(key === "required" && Array.isArray(value) && value.length === 0),
      )
      .map(([key, value]) => [
        key,
        key === "required" && Array.isArray(value) ? value.toSorted() : inline(value),
      ]);
    const own = Object.fromEntries(entries) as Record<string, unknown>;
    return typeof $ref === "string"
      ? { ...(inline(defs[$ref.slice("#/$defs/".length)]) as object), ...own }
      : own;
  };
  return withoutAnnotations(inline(document));
}

// A key of a JSON object, read without asserting its type; undefined off an object.
function jsonKey(node: unknown, key: string): unknown {
  return typeof node === "object" && node !== null && !Array.isArray(node)
    ? Object.entries(node).find(([k]) => k === key)?.[1]
    : undefined;
}

function entriesOf(node: unknown): [string, unknown][] {
  return typeof node === "object" && node !== null ? Object.entries(node) : [];
}

// The contract with the top-level `beforeGate` dropped and every `gateProfiles`
// entry (top level and in workspace entries) replaced by its `steps` schema.
function asArrayProfiles(schema: unknown): unknown {
  const walk = (node: unknown, key: string | undefined): unknown => {
    if (Array.isArray(node)) return node.map((item) => walk(item, undefined));
    if (node === null || typeof node !== "object") return node;
    if (key === "gateProfiles") {
      const steps = jsonKey(
        jsonKey(jsonKey(jsonKey(node, "patternProperties"), ""), "properties"),
        "steps",
      );
      return { ...node, patternProperties: { "": walk(steps, undefined) } };
    }
    return Object.fromEntries(entriesOf(node).map(([k, v]) => [k, walk(v, k)]));
  };
  const lifted = walk(schema, undefined);
  const properties = Object.fromEntries(
    entriesOf(jsonKey(lifted, "properties")).filter(([key]) => key !== "beforeGate"),
  );
  const required = jsonKey(lifted, "required");
  return {
    ...Object.fromEntries(entriesOf(lifted)),
    properties,
    ...(Array.isArray(required)
      ? { required: required.filter((key) => key !== "beforeGate") }
      : {}),
  };
}

// A pipe variant of a step command: an object whose properties hold `pipe`.
const isPipeVariant = (node: unknown): boolean =>
  jsonKey(jsonKey(node, "properties"), "pipe") !== undefined;

// The contract with every pipe variant of a step command dropped: an `anyOf`
// left with one member is that member.
function withoutPipes(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(withoutPipes);
  if (node === null || typeof node !== "object") return node;
  const entries = entriesOf(node).map(([key, value]): [string, unknown] => [
    key,
    key === "anyOf" && Array.isArray(value)
      ? value.filter((member) => !isPipeVariant(member)).map(withoutPipes)
      : withoutPipes(value),
  ]);
  const own = Object.fromEntries(entries);
  const members = jsonKey(own, "anyOf");
  if (Array.isArray(members) && members.length === 1) {
    const { anyOf: _anyOf, ...rest } = own;
    return { ...Object.fromEntries(entriesOf(members[0])), ...rest };
  }
  return own;
}

describe("a pipe in the editor schemas", () => {
  it.each([
    ["phax.schema.json", getPhaxConfigJsonSchema],
    ["phax.user.schema.json", getPhaxUserOverlayJsonSchema],
  ] as const)(
    "%s offers a gate step a command string or a closed pipe of two",
    (_file, generate) => {
      const command = jsonKey(
        jsonKey(findGateStepSchema(contract(generate())), "properties"),
        "command",
      );
      expect(command).toEqual({
        anyOf: [
          { type: "string", minLength: 1 },
          {
            type: "object",
            properties: {
              pipe: {
                type: "array",
                minItems: 2,
                maxItems: 2,
                items: [
                  { type: "string", minLength: 1 },
                  { type: "string", minLength: 1 },
                ],
              },
              exit: { type: "string", enum: ["last", "first-failure"] },
            },
            required: ["exit", "pipe"],
            additionalProperties: false,
          },
        ],
      });
    },
  );
});

// The schema without the records remote's pattern, which phax states since 0.48.0.
function withoutRemotePattern(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(withoutRemotePattern);
  if (node === null || typeof node !== "object") return node;
  return Object.fromEntries(
    entriesOf(node)
      .filter(([key, value]) => !(key === "pattern" && value === SAFE_RECORDS_REMOTE))
      .map(([key, value]) => [key, withoutRemotePattern(value)]),
  );
}

// An editor schema without its `$schema` and `version` properties or their `required` entries
// (`contract` then drops a `required` list left empty, as the overlay's is).
function withoutStampKeys(schema: unknown): unknown {
  const properties = Object.fromEntries(
    entriesOf(jsonKey(schema, "properties")).filter(
      ([key]) => key !== "$schema" && key !== "version",
    ),
  );
  const required = jsonKey(schema, "required");
  return {
    ...Object.fromEntries(entriesOf(schema)),
    properties,
    ...(Array.isArray(required)
      ? { required: required.filter((key) => key !== "$schema" && key !== "version") }
      : {}),
  };
}

describe("the editor schemas against 0.35.0's", () => {
  const fixtures = join(import.meta.dirname, "../fixtures/editorSchemas/0.35.0");

  it.each([
    ["phax.schema.json", getPhaxConfigJsonSchema],
    ["phax.user.schema.json", getPhaxUserOverlayJsonSchema],
  ] as const)("%s states 0.35.0's contract", (file, generate) => {
    const released = JSON.parse(readFileSync(join(fixtures, file), "utf8"));
    const generated = JSON.parse(JSON.stringify(generate()));
    // 0.35.0 predates `code` (spec code-repository): leave it out of the generated schema.
    delete generated.properties?.code;
    // 0.35.0 predates the stamp (spec stamped-phax-json): phax.json's `$schema` and `version`,
    // and the overlay's `$schema`, are set aside on both sides.
    // 0.35.0 stated no rule for a records remote: the decoder's pattern is set aside.
    const unstamped = (schema: unknown): unknown => withoutStampKeys(withoutRemotePattern(schema));
    // 0.35.0 predates profile objects and before-gate steps (spec gate-tolerances): the
    // generated schema is compared with each profile read as its `steps` list, and
    // without the top-level `beforeGate`.
    // 0.35.0 predates pipes (spec piped-writers): a step command is compared as its string variant.
    const compared = asArrayProfiles(withoutPipes(contract(unstamped(generated))));
    expect(compared).toEqual(contract(unstamped(released)));
  });
});

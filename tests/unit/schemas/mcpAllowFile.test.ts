/**
 * An `mcp.allow` file as a Codex session reads it (spec run-state-truth §5.22): text that is no
 * JSON object with an `mcpServers` object is undecodable; otherwise every server is a local
 * command Codex can be given, or one it cannot take, by name. The fuzz feeds the decoder any text,
 * any JSON and server-shaped JSON (fixed seed) and checks it never throws and classifies every
 * server as an oracle written from the spec does.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { CodexMcpServer } from "../../../src/domain/session/codexMcp.js";
import { decodeMcpAllowFile } from "../../../src/schemas/mcpAllowFile.js";
import { anyJson } from "../../helpers/property/jsonInputs.js";
import { checkProperty, propertyTimeout } from "../../helpers/property/harness.js";

// ── The oracle ─────────────────────────────────────────────────────────────

const LOCAL_KEYS = new Set(["command", "args", "env", "type"]);

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const wellFormed = (text: string): boolean => !/\p{Cs}/u.test(text);

const isStringArray = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const isStringMap = (value: unknown): value is Readonly<Record<string, string>> =>
  isObject(value) && Object.values(value).every((item) => typeof item === "string");

/** The server Codex can be given for `value` under `name`, or null when it cannot take it. */
function expectedLocal(name: string, value: unknown): CodexMcpServer | null {
  if (!isObject(value) || !Object.keys(value).every((key) => LOCAL_KEYS.has(key))) return null;
  const own = (key: string): unknown => (Object.hasOwn(value, key) ? value[key] : undefined);
  const command = own("command");
  const args = own("args") ?? [];
  const env = own("env") ?? {};
  const type = own("type") ?? "stdio";
  if (
    typeof command !== "string" ||
    !isStringArray(args) ||
    !isStringMap(env) ||
    type !== "stdio" ||
    !/^[A-Za-z0-9_-]+$/.test(name) ||
    ![command, ...args, ...Object.entries(env).flat()].every(wellFormed)
  ) {
    return null;
  }
  return { name, command, args, env };
}

const byName = ([a]: readonly [string, unknown], [b]: readonly [string, unknown]): number =>
  a < b ? -1 : a > b ? 1 : 0;

const sameServer = (read: CodexMcpServer, want: CodexMcpServer): boolean =>
  read.name === want.name &&
  read.command === want.command &&
  JSON.stringify(read.args) === JSON.stringify(want.args) &&
  JSON.stringify(Object.entries(read.env).toSorted(byName)) ===
    JSON.stringify(Object.entries(want.env).toSorted(byName));

/** Whether the decoder's answer for `text` is the one the spec gives. */
function decodesAsSpecified(text: string): boolean {
  const decoded = decodeMcpAllowFile(text);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return decoded.kind === "undecodable" && decoded.reason.length > 0;
  }
  if (!isObject(parsed) || !isObject(parsed["mcpServers"])) {
    return decoded.kind === "undecodable" && decoded.reason.length > 0;
  }
  if (decoded.kind !== "servers") return false;
  const wanted = Object.entries(parsed["mcpServers"]).toSorted(byName);
  return (
    decoded.servers.length === wanted.length &&
    decoded.servers.every((server, at) => {
      const [name, value] = wanted[at] ?? ["", undefined];
      const local = expectedLocal(name, value);
      return server.kind === "local"
        ? local !== null && sameServer(server.server, local)
        : server.name === name && local === null;
    })
  );
}

// ── Generators ─────────────────────────────────────────────────────────────

const tricky = fc.constantFrom("nx", "my.server", "a b", "__proto__", "", "x_1-Y", "\u007f", "é");
const anyName = fc.oneof(tricky, fc.string({ maxLength: 8 }));
const anyString = fc.oneof(fc.string({ maxLength: 8 }), fc.constant("\ud800"));
// fast-check builds an object with a null prototype; JSON.stringify writes it as any other.
const stringMap = fc.dictionary(anyName, anyString, { maxKeys: 3 });

/** Server-shaped values: mostly local keys, sometimes a value of the wrong type or another key. */
const serverValue: fc.Arbitrary<unknown> = fc.oneof(
  fc.record(
    {
      command: fc.oneof(anyString, anyJson()),
      args: fc.oneof(fc.array(anyString, { maxLength: 3 }), anyJson()),
      env: fc.oneof(stringMap, anyJson()),
      type: fc.oneof(fc.constantFrom("stdio", "http", "sse"), anyJson()),
      url: fc.constant("https://mcp.example.com/sse"),
      cwd: fc.constant("/tmp"),
    },
    { requiredKeys: [] },
  ),
  fc.record(
    {
      command: anyString,
      args: fc.array(anyString, { maxLength: 3 }),
      env: stringMap,
      type: fc.constant("stdio"),
    },
    { requiredKeys: ["command"] },
  ),
  anyJson(),
);

const serversFile = fc.record(
  {
    mcpServers: fc.oneof(fc.dictionary(anyName, serverValue, { maxKeys: 4 }), anyJson()),
    other: anyJson(),
  },
  { requiredKeys: [] },
);

const anyText = fc.oneof(
  fc.string({ unit: "binary", maxLength: 40 }),
  anyJson().map((value) => JSON.stringify(value)),
  serversFile.map((value) => JSON.stringify(value)),
  // JSON.stringify writes an own `__proto__` key; written by hand here so the file holds one.
  serverValue.map((value) => `{"mcpServers":{"__proto__":${JSON.stringify(value) ?? "null"}}}`),
);

// ── Tests ──────────────────────────────────────────────────────────────────

describe("decodeMcpAllowFile", () => {
  it(
    "never throws, and answers every text, every JSON value and every server as specified",
    () => {
      checkProperty(anyText, decodesAsSpecified);
    },
    propertyTimeout(),
  );

  it("reads a local server with its command, arguments and environment", () => {
    expect(
      decodeMcpAllowFile(
        JSON.stringify({
          mcpServers: {
            nx: { command: "npx", args: ["-y", "nx-mcp"], env: { NX_DAEMON: "false" } },
            stdio: { type: "stdio", command: "/opt/srv" },
          },
        }),
      ),
    ).toEqual({
      kind: "servers",
      servers: [
        {
          kind: "local",
          server: {
            name: "nx",
            command: "npx",
            args: ["-y", "nx-mcp"],
            env: { NX_DAEMON: "false" },
          },
        },
        { kind: "local", server: { name: "stdio", command: "/opt/srv", args: [], env: {} } },
      ],
    });
  });

  it("answers the servers sorted by name and ignores every other top-level key", () => {
    const decoded = decodeMcpAllowFile(
      JSON.stringify({ version: 2, mcpServers: { b: { command: "b" }, a: { command: "a" } } }),
    );
    expect(
      decoded.kind === "servers" &&
        decoded.servers.map((s) => (s.kind === "local" ? s.server.name : s.name)),
    ).toEqual(["a", "b"]);
  });

  it.each([
    ["a remote server", { url: "https://mcp.example.com/sse" }],
    ["an http server", { type: "http", url: "https://mcp.example.com/mcp" }],
    ["a command with a url", { command: "npx", url: "https://mcp.example.com/sse" }],
    ["a command with another type", { command: "npx", type: "sse" }],
    ["a command with another option", { command: "npx", cwd: "/tmp" }],
    ["a command that is no string", { command: ["npx"] }],
    ["an argument that is no string", { command: "npx", args: [1] }],
    ["an environment value that is no string", { command: "npx", env: { A: 1 } }],
    ["a server that is no object", "npx"],
  ])("classifies %s as a server Codex cannot take, by name", (_case, value) => {
    expect(decodeMcpAllowFile(JSON.stringify({ mcpServers: { docs: value } }))).toEqual({
      kind: "servers",
      servers: [{ kind: "unsupported", name: "docs" }],
    });
  });

  it.each(["my.server", "a b", "", "é"])(
    "classifies a local server named %j, which is no TOML bare key, as one Codex cannot take",
    (name) => {
      expect(
        decodeMcpAllowFile(JSON.stringify({ mcpServers: { [name]: { command: "x" } } })),
      ).toEqual({
        kind: "servers",
        servers: [{ kind: "unsupported", name }],
      });
    },
  );

  it.each([
    ["text that is not JSON", "mcpServers: {}"],
    ["an empty file", ""],
    ["a JSON array", "[]"],
    ["an object with no mcpServers", "{}"],
    ["an mcpServers that is null", '{"mcpServers":null}'],
    ["an mcpServers that is a string", '{"mcpServers":"nx"}'],
  ])("answers %s as undecodable, with a reason", (_case, text) => {
    const decoded = decodeMcpAllowFile(text);
    expect(decoded.kind).toBe("undecodable");
    expect(decoded.kind === "undecodable" && decoded.reason).not.toBe("");
  });
});

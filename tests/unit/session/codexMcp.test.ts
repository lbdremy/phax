/**
 * The MCP part of a Codex session's argv (spec run-state-truth §5.21, §5.23): nothing under
 * provider-default, `--ignore-user-config` under disabled and local-only, and under allowlist one
 * `-c mcp_servers.<name>={command=…,args=[…],env={…}}` per server. Every string is JSON-quoted,
 * which TOML reads as a basic string: the property reads each `-c` value back with the small TOML
 * inline-table reader below (TOML 1.0's basic strings, bare and quoted keys, arrays and inline
 * tables, no whitespace) and finds every server unchanged.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SecurityEnforcementError } from "../../../src/domain/errors.js";
import {
  type CodexMcpServer,
  codexMcpFlags,
  codexMcpServerRefusal,
} from "../../../src/domain/session/codexMcp.js";
import { checkProperty, propertyTimeout } from "../../helpers/property/harness.js";

// ── A TOML reader for what codexMcpFlags writes ────────────────────────────

type TomlValue = string | readonly TomlValue[] | TomlTable;
/** A table as its entries, in order, so a `__proto__` key reads back like any other. */
interface TomlTable {
  readonly entries: readonly (readonly [string, TomlValue])[];
}

const ESCAPES: Readonly<Record<string, string>> = {
  b: "\b",
  t: "\t",
  n: "\n",
  f: "\f",
  r: "\r",
  '"': '"',
  "\\": "\\",
};

/** Reads TOML 1.0 values with no whitespace; throws at the first thing TOML would refuse. */
class TomlReader {
  private at = 0;
  constructor(private readonly text: string) {}

  done(): boolean {
    return this.at === this.text.length;
  }

  expect(literal: string): void {
    if (!this.text.startsWith(literal, this.at)) {
      throw new Error(`expected ${JSON.stringify(literal)} at ${this.at} of ${this.text}`);
    }
    this.at += literal.length;
  }

  private peek(): string | undefined {
    return this.text[this.at];
  }

  key(): string {
    if (this.peek() === '"') return this.basicString();
    const bare = /^[A-Za-z0-9_-]+/.exec(this.text.slice(this.at));
    if (bare === null) throw new Error(`no key at ${this.at} of ${this.text}`);
    this.at += bare[0].length;
    return bare[0];
  }

  value(): TomlValue {
    switch (this.peek()) {
      case '"':
        return this.basicString();
      case "[":
        return this.list("[", "]", () => this.value());
      case "{":
        return { entries: this.table() };
      default:
        throw new Error(`no value at ${this.at} of ${this.text}`);
    }
  }

  table(): readonly (readonly [string, TomlValue])[] {
    return this.list("{", "}", () => {
      const key = this.key();
      this.expect("=");
      return [key, this.value()] as const;
    });
  }

  private list<T>(open: string, close: string, item: () => T): readonly T[] {
    this.expect(open);
    const items: T[] = [];
    if (this.peek() === close) {
      this.at += 1;
      return items;
    }
    for (;;) {
      items.push(item());
      if (this.peek() === close) {
        this.at += 1;
        return items;
      }
      this.expect(",");
    }
  }

  private basicString(): string {
    this.expect('"');
    let out = "";
    for (;;) {
      const code = this.text.codePointAt(this.at);
      if (code === undefined) throw new Error(`unterminated string in ${this.text}`);
      const char = String.fromCodePoint(code);
      this.at += char.length;
      if (char === '"') return out;
      if (char === "\\") {
        out += this.escape();
        continue;
      }
      // TOML: no control character but tab, and no DEL, unescaped in a basic string.
      if ((code < 0x20 && code !== 0x09) || code === 0x7f) {
        throw new Error(`unescaped control U+${code.toString(16)} in ${JSON.stringify(this.text)}`);
      }
      if (code >= 0xd800 && code <= 0xdfff) throw new Error("lone surrogate in a string");
      out += char;
    }
  }

  private escape(): string {
    const letter = this.text[this.at] ?? "";
    this.at += 1;
    const simple = ESCAPES[letter];
    if (simple !== undefined) return simple;
    const width = letter === "u" ? 4 : letter === "U" ? 8 : 0;
    const hex = this.text.slice(this.at, this.at + width);
    if (width === 0 || !new RegExp(`^[0-9A-Fa-f]{${width}}$`).test(hex)) {
      throw new Error(`invalid escape \\${letter} in ${this.text}`);
    }
    this.at += width;
    const code = Number.parseInt(hex, 16);
    // A TOML escape names a Unicode scalar value: no surrogate, nothing past U+10FFFF.
    if ((code >= 0xd800 && code <= 0xdfff) || code > 0x10ffff) {
      throw new Error(`escape \\${letter}${hex} is not a Unicode scalar value`);
    }
    return String.fromCodePoint(code);
  }
}

/** The server a `-c mcp_servers.<name>={…}` value defines, read back as TOML. */
function readServerValue(value: string): CodexMcpServer {
  const reader = new TomlReader(value);
  reader.expect("mcp_servers.");
  const name = reader.key();
  reader.expect("=");
  const table = reader.table();
  if (!reader.done()) throw new Error(`trailing text in ${value}`);
  const field = (key: string): TomlValue | undefined =>
    table.find(([candidate]) => candidate === key)?.[1];
  const command = field("command");
  const args = field("args");
  const env = field("env");
  const envEntries = isTable(env) ? env.entries.filter(isStringEntry) : [];
  if (
    table.length !== 3 ||
    typeof command !== "string" ||
    !isList(args) ||
    !args.every((arg) => typeof arg === "string") ||
    !isTable(env) ||
    envEntries.length !== env.entries.length
  ) {
    throw new Error(`not a server definition: ${value}`);
  }
  return { name, command, args, env: Object.fromEntries(envEntries) };
}

function isList(value: TomlValue | undefined): value is readonly TomlValue[] {
  return Array.isArray(value);
}

function isTable(value: TomlValue | undefined): value is TomlTable {
  return typeof value === "object" && !Array.isArray(value);
}

function isStringEntry(entry: readonly [string, TomlValue]): entry is readonly [string, string] {
  return typeof entry[1] === "string";
}

/** The `-c` values of an argv, in order. */
const configValues = (argv: readonly string[]): readonly string[] =>
  argv.flatMap((arg, at) => (arg === "-c" ? [argv[at + 1] ?? ""] : []));

// ── Generators ─────────────────────────────────────────────────────────────

/** Characters a quoting would get wrong first: quotes, backslashes, controls, DEL, astral ones. */
const TRICKY = fc.constantFrom(
  '"',
  "\\",
  "\u0000",
  "\b",
  "\t",
  "\n",
  "\r",
  "\u001f",
  "\u007f",
  "\u0080",
  " ",
  "=",
  ",",
  "{",
  "}",
  "[",
  "]",
  "'",
  "😀",
);

/** Any well-formed string: any code point (no lone surrogate), tricky ones often. */
const anyText = fc.string({
  unit: fc.oneof(TRICKY, fc.string({ unit: "binary", minLength: 1, maxLength: 1 })),
  maxLength: 12,
});

const serverName = fc.stringMatching(/^[A-Za-z0-9_-]+$/, { maxLength: 16 });

// fast-check builds a dictionary with a null prototype; rebuilt as JSON.parse would build it.
const envArb = fc
  .dictionary(anyText, anyText, { maxKeys: 4 })
  .map((env) => Object.fromEntries(Object.entries(env)));

const serverArb: fc.Arbitrary<CodexMcpServer> = fc.record({
  name: serverName,
  command: anyText,
  args: fc.array(anyText, { maxLength: 4 }),
  env: envArb,
});

// ── Tests ──────────────────────────────────────────────────────────────────

const NX: CodexMcpServer = { name: "nx", command: "npx", args: ["-y", "nx-mcp"], env: {} };

describe("codexMcpFlags", () => {
  it("tells Codex nothing under provider-default, whatever the servers", () => {
    expect(codexMcpFlags("provider-default", [NX])).toEqual([]);
  });

  it.each(["disabled", "local-only"] as const)(
    "tells Codex --ignore-user-config alone under %s, whatever the servers",
    (mode) => {
      expect(codexMcpFlags(mode, [NX])).toEqual(["--ignore-user-config"]);
    },
  );

  it("tells Codex under allowlist --ignore-user-config, then one -c per server in the order given", () => {
    const zed: CodexMcpServer = {
      name: "zed_2",
      command: "/opt/zed",
      args: [],
      env: { TOKEN_FILE: "/run/t", "MY VAR": 'a"b' },
    };
    expect(codexMcpFlags("allowlist", [NX, zed])).toEqual([
      "--ignore-user-config",
      "-c",
      'mcp_servers.nx={command="npx",args=["-y","nx-mcp"],env={}}',
      "-c",
      'mcp_servers.zed_2={command="/opt/zed",args=[],env={"TOKEN_FILE"="/run/t","MY VAR"="a\\"b"}}',
    ]);
  });

  it("tells Codex under an allowlist with no server --ignore-user-config alone, never mcp_servers={}", () => {
    expect(codexMcpFlags("allowlist", [])).toEqual(["--ignore-user-config"]);
  });

  it("escapes DEL, which TOML wants escaped and JSON leaves as it is", () => {
    const [, , value] = codexMcpFlags("allowlist", [{ ...NX, command: "a\u007fb" }]);
    expect(value).toBe('mcp_servers.nx={command="a\\u007fb",args=["-y","nx-mcp"],env={}}');
  });

  it(
    "writes every server so that TOML reads it back unchanged",
    () => {
      checkProperty(fc.array(serverArb, { maxLength: 3 }), (servers) => {
        const argv = codexMcpFlags("allowlist", servers);
        const values = configValues(argv);
        return (
          argv[0] === "--ignore-user-config" &&
          argv.length === 1 + 2 * servers.length &&
          values.length === servers.length &&
          values.every((value, at) => {
            const read = readServerValue(value);
            const server = servers[at];
            return (
              server !== undefined &&
              read.name === server.name &&
              read.command === server.command &&
              JSON.stringify(read.args) === JSON.stringify(server.args) &&
              JSON.stringify(Object.entries(read.env)) ===
                JSON.stringify(Object.entries(server.env))
            );
          })
        );
      });
    },
    propertyTimeout(),
  );

  it(
    "refuses a server name that is no TOML bare key",
    () => {
      const badName = anyText.filter((name) => !/^[A-Za-z0-9_-]+$/.test(name));
      checkProperty(fc.tuple(serverArb, badName), ([server, name]) => {
        const named = { ...server, name };
        try {
          codexMcpFlags("allowlist", [named]);
          return false;
        } catch (err) {
          return (
            err instanceof SecurityEnforcementError &&
            err.provider === "codex-cli" &&
            codexMcpServerRefusal(named) === err.message
          );
        }
      });
    },
    propertyTimeout(),
  );

  it.each([
    ["the command", { command: "a\ud800" }],
    ["an argument", { args: ["\udc00"] }],
    ["an environment name", { env: { "\ud83d": "x" } }],
    ["an environment value", { env: { X: "\udfff" } }],
  ])(
    "refuses a server whose %s holds a lone surrogate, which no TOML string holds",
    (_part, change) => {
      const server = { ...NX, ...change };
      expect(codexMcpServerRefusal(server)).toBe(
        'MCP server "nx" holds a string that is not valid Unicode, so Codex cannot be given it',
      );
      expect(() => codexMcpFlags("allowlist", [server])).toThrow(SecurityEnforcementError);
      expect(codexMcpFlags("disabled", [server])).toEqual(["--ignore-user-config"]);
    },
  );

  it("names the server in its refusal", () => {
    expect(codexMcpServerRefusal({ ...NX, name: "my.server" })).toBe(
      'MCP server name "my.server" is not a TOML bare key (^[A-Za-z0-9_-]+$), so Codex cannot be given it',
    );
    expect(codexMcpServerRefusal(NX)).toBeNull();
  });
});

describe("the TOML reader the property relies on", () => {
  it.each([
    ['mcp_servers.x={command="a\u007f",args=[],env={}}', /unescaped control U\+7f/],
    ['mcp_servers.x={command="a\nb",args=[],env={}}', /unescaped control U\+a/],
    ['mcp_servers.x={command="\\ud800",args=[],env={}}', /not a Unicode scalar value/],
    ['mcp_servers.x={command="\\x41",args=[],env={}}', /invalid escape/],
    ['mcp_servers.a.b={command="",args=[],env={}}', /expected "="/],
  ])("refuses what TOML refuses: %j", (value, message) => {
    expect(() => readServerValue(value)).toThrow(message);
  });

  it("reads a quoted key, escapes and nested values", () => {
    expect(
      readServerValue('mcp_servers.x={command="\\u00e9\\t",args=["\\"",""],env={"a b"="\\\\"}}'),
    ).toEqual({ name: "x", command: "é\t", args: ['"', ""], env: { "a b": "\\" } });
  });
});

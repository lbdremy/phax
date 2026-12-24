import { describe, expect, it } from "vitest";
import {
  vibeAgentPathsOf,
  type VibeAgentPaths,
} from "../../../src/domain/session/vibeAgentPaths.js";

const paths = (...list: string[]): VibeAgentPaths => ({ kind: "paths", paths: list });
const none: VibeAgentPaths = { kind: "none" };
const unreadable: VibeAgentPaths = { kind: "unreadable" };

const CASES: ReadonlyArray<readonly [string, string, VibeAgentPaths]> = [
  ["an absent key", 'active_model = "x"\n', none],
  ["an empty text", "", none],
  ["a single-line array", 'agent_paths = ["/a", "rel/b"]\n', paths("/a", "rel/b")],
  [
    "a multi-line array with comments and a trailing comma",
    'agent_paths = [\n  "/a", # first\n  # between\n  "/b",\n]\n',
    paths("/a", "/b"),
  ],
  ["literal strings", "agent_paths = ['/a\\b', '~/c']\n", paths("/a\\b", "~/c")],
  ["an escaped quote", 'agent_paths = ["/a\\"b"]\n', paths('/a"b')],
  ["a comment after the array", 'agent_paths = ["/a"] # mine\n', paths("/a")],
  ["a key inside a [section]", '[tools]\nagent_paths = ["/a"]\n', none],
  ["the key after other top-level keys", 'x = 1\nagent_paths = ["/a"]\n[t]\ny = 2\n', paths("/a")],
  ["a string value instead of an array", 'agent_paths = "/a"\n', unreadable],
  ["an inline table", 'agent_paths = { a = "/a" }\n', unreadable],
  ["an array holding a non-string", "agent_paths = [1, 2]\n", unreadable],
  ["an unclosed array", 'agent_paths = ["/a"\n', unreadable],
  ["a trailing token after the array", 'agent_paths = ["/a"] junk\n', unreadable],
  // A line inside another key's multi-line value is not a table header, so agent_paths after it
  // is still read at the top level.
  [
    "the key after a nested multi-line array whose element line starts with [",
    'extra = [\n  ["a"],\n  ["b"],\n]\nagent_paths = ["/a"]\n',
    paths("/a"),
  ],
  [
    'the key after a """ string with a line that starts with [',
    'note = """\n[not a table]\n"""\nagent_paths = ["/a"]\n',
    paths("/a"),
  ],
  [
    "the key after a ''' string with a line that starts with [",
    "note = '''\n[not a table]\n'''\nagent_paths = [\"/a\"]\n",
    paths("/a"),
  ],
  [
    'the key after a """ string holding an escaped quote and ending in four quotes',
    'note = """\n\\"""\n[x]""""\nagent_paths = ["/a"]\n',
    paths("/a"),
  ],
  [
    "the key after a multi-line inline table",
    'tbl = {\n  a = [\n    ["x"],\n  ],\n}\nagent_paths = ["/a"]\n',
    paths("/a"),
  ],
  ["a key after a real table header", 'x = 1\n[t]\nagent_paths = ["/a"]\n', none],
  [
    "an unclosed multi-line array before the key",
    'extra = [\n  ["a"],\n[t]\nagent_paths = ["/a"]\n',
    unreadable,
  ],
  ['an unclosed """ string before the key', 'note = """\n[t]\nagent_paths = ["/a"]\n', unreadable],
  ["a top-level line that is no key, table or comment", 'what\nagent_paths = ["/a"]\n', unreadable],
  ["a key with no value", 'x =\nagent_paths = ["/a"]\n', unreadable],
];

describe("vibeAgentPathsOf", () => {
  it.each(CASES)("reads %s", (_name, text, expected) => {
    expect(vibeAgentPathsOf(text)).toEqual(expected);
  });
});
